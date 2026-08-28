/** End-to-end check: run the whole Auto Tour and fail on any console error. */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
const PORT = 4179;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: ['ignore','pipe','pipe'] });
await new Promise(r => setTimeout(r, 3000));
const browser = await chromium.launch({ args: ['--use-angle=metal','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 1760, height: 990 } });
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
await page.addInitScript(() => { try { localStorage.setItem('pragya.seen','1'); } catch {} });
await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__pragya, null, { timeout: 90000 });

// Onboarding, help, and every story chapter.
await page.evaluate(() => { const u = window.__pragya.__ui; u.onboardEl.hidden = false; });
await page.waitForTimeout(200);
await page.evaluate(() => window.__pragya.__ui.startStory(0));
const chapters = await page.evaluate(() => window.__pragya.__ui.story.chapters.length);
for (let i = 0; i < chapters; i++) {
  await page.evaluate((k) => window.__pragya.__ui.story.go(k), i);
  await page.waitForTimeout(280);
}
await page.evaluate(() => window.__pragya.__ui.stopStory());
console.log(`story: ${chapters} chapters ok`);

// Navigation: keys, minimap, double-click travel.
await page.evaluate(() => window.__pragya.__ui.toggleHelp());
await page.waitForTimeout(150);
await page.evaluate(() => window.__pragya.__ui.toggleHelp());
for (const code of ['Digit3', 'BracketRight', 'BracketLeft', 'KeyC', 'KeyR', 'KeyF', 'KeyG', 'Escape']) {
  await page.evaluate((c) => dispatchEvent(new KeyboardEvent('keydown', { code: c })), code);
  await page.waitForTimeout(160);
}
for (const code of ['KeyW', 'KeyA', 'KeyQ']) {
  await page.evaluate((c) => dispatchEvent(new KeyboardEvent('keydown', { code: c })), code);
  await page.waitForTimeout(220);
  await page.evaluate((c) => dispatchEvent(new KeyboardEvent('keyup', { code: c })), code);
}
const camOk = await page.evaluate(() => {
  const p = window.__pragya.camera.position;
  return Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z) && p.y > 0.5;
});
console.log('navigation: camera finite and above the floor:', camOk);

// Language switching on the execution panel.
await page.evaluate(() => {
  const a = window.__pragya;
  a.select(a.troupe.humanoids[4]);
});
await page.waitForTimeout(300);
const langs = await page.evaluate(() => {
  const btns = [...document.querySelectorAll('.lang')];
  btns.filter((b) => !b.classList.contains('off')).forEach((b) => b.click());
  return { chips: btns.length, text: document.querySelector('.native-line')?.textContent?.slice(0, 40) };
});
console.log(`language chips: ${langs.chips}, instruction renders: ${JSON.stringify(langs.text)}`);

// Annotation layer: every context, every density, nothing buried.
{
  const a = [];
  const probe = async (label) => {
    // Long enough for the camera move to finish: probing mid-flight measures a
    // framing the user never sees, and reported a bay as under-populated when
    // it was simply still arriving.
    await page.waitForTimeout(3200);
    a.push({ label, ...(await page.evaluate(() => window.__pragya.annotations.stats)) });
  };
  await page.evaluate(() => { const x = window.__pragya; x.select(null); x.setActiveZone(null); });
  await probe('facility');
  await page.evaluate(() => window.__pragya.focusZone(window.__pragya.layout.zones[2]));
  await probe('bay');
  await page.evaluate(() => {
    const x = window.__pragya, h = x.troupe.humanoids[9];
    x.select(h); x.director.flyTo(x.director.humanoidFraming(h), { duration: 0.01 });
  });
  await probe('humanoid');
  await page.evaluate(() => window.__pragya.annotations.setDensity('all'));
  await probe('humanoid/all');
  await page.evaluate(() => window.__pragya.annotations.setDensity('key'));
  for (const r of a) {
    console.log(`annotations ${r.label.padEnd(13)} items=${r.items} drawn=${r.drawn} `
      + `overflow=${r.overflow} buried=${r.buried} mode=${r.mode}`);
  }
  // Buried = unreadable under chrome, which is a defect. Overflow = ranked out
  // for lack of room, which is the design working.
  const bad = a.filter((r) => r.buried > 0 || r.drawn === 0);
  console.log(bad.length
    ? `ANNOTATION FAILURES: ${bad.map((b) => b.label).join(', ')}`
    : 'annotations: nothing buried, every context populated');
}

// Exercise every sheet and every control path.
for (const s of ['atlas','inspect','language','compare','vla','data']) {
  await page.evaluate((n) => { window.__pragya.select(window.__pragya.troupe.humanoids[4]); window.__pragya.__ui.openSheet(n); }, s);
  await page.waitForTimeout(320);
}
await page.evaluate(() => window.__pragya.__ui.toggleSkeleton());
await page.evaluate(() => { const a = window.__pragya; a.director.followHumanoid(a.selected); });
await page.waitForTimeout(1200);
await page.evaluate(async () => {
  const a = window.__pragya;
  await a.compare.motions(a.dataset.clipsIn('Dances').slice(0, 4));
});
await page.waitForTimeout(1500);
await page.evaluate(() => window.__pragya.compare.end());

// Full tour, from the top.
await page.evaluate(() => window.__pragya.__ui.startTour());
const total = await page.evaluate(() => window.__pragya.__ui.tour.total);
console.log(`tour: ${total}s, ${await page.evaluate(() => window.__pragya.__ui.tour.shots.length)} shots`);
const marks = [];
const t0 = Date.now();
while ((Date.now() - t0) / 1000 < total + 4) {
  await page.waitForTimeout(3000);
  const s = await page.evaluate(() => ({ i: window.__pragya.__ui.tour.index, run: window.__pragya.__ui.tour.running, fps: window.__pragya.fps, tier: window.__pragya.quality.tier.name }));
  marks.push(`${s.i}:${s.fps}fps/${s.tier}`);
  if (!s.run) break;
}
console.log('shot:fps ->', marks.join(' '));
const end = await page.evaluate(() => ({ running: window.__pragya.__ui.tour.running, cinematic: document.body.classList.contains('cinematic') }));
console.log('tour ended cleanly:', !end.running && !end.cinematic);
await page.screenshot({ path: 'shots/FINAL.png' });
console.log(errors.length ? 'CONSOLE ERRORS:\n' + errors.slice(0,12).join('\n') : 'no console errors');
await browser.close(); server.kill();
process.exit(errors.length ? 1 : 0);
