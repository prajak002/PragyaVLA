/**
 * shot.mjs — build, serve, load, and photograph the facility.
 *
 * Headless Chromium on ANGLE/Metal, so the shots come off the real GPU rather
 * than a software rasteriser. Console errors are reported: a silent WebGL
 * failure is exactly the class of bug screenshots are here to catch.
 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const OUT = process.env.SHOT_DIR || 'shots';
const PORT = 4173;
const SHOTS = (process.env.SHOTS || 'GLOBAL_OVERVIEW,ARENA,MOTION_ATLAS,VLA_CORE').split(',');

mkdirSync(OUT, { recursive: true });

// Always build first: photographing a stale dist/ is how you "fix" a bug twice.
if (process.env.SKIP_BUILD !== '1') {
  await new Promise((res, rej) => {
    const b = spawn('npx', ['vite', 'build', '--logLevel', 'warn'], { stdio: 'inherit' });
    b.on('exit', (c) => (c === 0 ? res() : rej(new Error(`vite build exited ${c}`))));
  });
}

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], {
  stdio: ['ignore', 'pipe', 'pipe'],
});
await new Promise((r) => {
  const onData = (d) => { if (String(d).includes('localhost')) r(); };
  server.stdout.on('data', onData);
  setTimeout(r, 4000);
});

const browser = await chromium.launch({
  args: ['--use-angle=metal', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
         '--enable-gpu', '--hide-scrollbars'],
});
const page = await browser.newPage({ viewport: { width: 1760, height: 990 }, deviceScaleFactor: 1 });

const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));

await page.addInitScript(() => { try { localStorage.setItem('pragya.seen','1'); } catch {} });
await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
try {
  await page.waitForFunction(() => window.__pragya, null, { timeout: 90000 });
} catch {
  await page.screenshot({ path: `${OUT}/00-boot-failed.png` });
  console.error('app never reached window.__pragya');
  console.error(errors.join('\n'));
  await browser.close(); server.kill();
  process.exit(1);
}

const summary = await page.evaluate(() => {
  const a = window.__pragya;
  return {
    humanoids: a.troupe.humanoids.length,
    zones: a.layout.zones.map((z) => `${z.name}:${z.humanoids}`),
    corpus: a.dataset.totals,
    g1Height: +a.embodiments.get('unitree-g1').spec.heightM.toFixed(3),
    provenance: [...a.troupe.provenanceCensus()],
    languages: [...a.troupe.languageCensus()],
    residency: a.library.residencySummary(),
    drawCalls: a.renderer.info.render.calls,
    triangles: a.renderer.info.render.triangles,
  };
});
console.log(JSON.stringify(summary, null, 2));

for (const key of SHOTS) {
  const ok = await page.evaluate((k) => {
    const a = window.__pragya;
    if (k.startsWith('STORY:')) {
      a.__ui.startStory(+k.split(':')[1] || 0);
      return true;
    }
    if (k === 'ONBOARD') {
      a.__ui.onboardEl.hidden = false;
      return true;
    }
    if (k === 'HELP') {
      a.__ui.helpEl.hidden = false;
      return true;
    }
    if (k.startsWith('SHEET:')) {
      const [, name, sel] = k.split(':');
      if (sel !== undefined) a.select(a.troupe.humanoids[+sel]);
      a.__ui.openSheet(name);
      return true;
    }
    if (k === 'COMPARE_LANG') {
      const clip = a.dataset.clips.find((c) => a.dataset.instructionsFor(c).every((i) => i.available));
      return a.compare.languages(clip).then(() => {
        a.director.flyTo(a.compare.framing(), { duration: 0.01 });
        return true;
      });
    }
    if (k.startsWith('COMPARE_MOTIONS')) {
      const clips = a.dataset.clipsIn('Locomotion').slice(0, 4);
      return a.compare.motions(clips).then(() => {
        a.director.flyTo(a.compare.framing(), { duration: 0.01 });
        return true;
      });
    }
    if (k.startsWith('TOUR:')) {
      const n = +k.split(':')[1];
      const ui = a.__ui;
      if (!ui) return false;
      if (!ui.tour.running) ui.startTour();
      // Jump straight to the requested shot.
      ui.tour.index = n - 1;
      ui.tour._next();
      return true;
    }
    if (k.startsWith('SELECT:')) {
      const h = a.troupe.humanoids[+k.split(':')[1]];
      a.select(h);
      a.director.flyTo(a.director.humanoidFraming(h), { duration: 0.01 });
      return true;
    }
    if (!a.director.preset(k)) return false;
    // A ZONE_* preset is what clicking that bay does, so enter the bay properly
    // rather than only moving the camera — otherwise the shot shows the bay
    // with the facility's annotations still active.
    const m = /^ZONE_([A-Z]+)(_LOW)?$/.exec(k);
    if (m) {
      const zone = a.layout.zones.find((z) => z.id.toUpperCase() === m[1]);
      if (zone) a.setActiveZone(zone);
    }
    a.director.flyToPreset(k, { duration: 0.01 });
    return true;
  }, key);
  if (ok === false) { console.warn(`no preset ${key}`); continue; }
  await page.waitForTimeout(2200);
  await page.screenshot({ path: `${OUT}/${key.replace(/[:]/g, '-')}.png` });
  console.log(`shot ${key}`);
}

const fps = await page.evaluate(() => window.__pragya.fps);
console.log('fps', fps);
if (errors.length) {
  console.error('\nCONSOLE ERRORS:\n' + errors.slice(0, 20).join('\n'));
}
await browser.close();
server.kill();
process.exit(errors.length ? 2 : 0);
