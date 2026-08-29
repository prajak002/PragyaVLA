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

// ---------------------------------------------------------------- input
// REAL pointer and keyboard input, not API calls.
//
// Everything else in this file drives the app through its own methods, which is
// exactly how a full-screen overlay with pointer-events:auto shipped unnoticed:
// it swallowed every click meant for a robot or the bar, and no test noticed
// because no test clicked. These do.
{
  let fail = 0;

  // The splash is dismissed a beat after the app object exists, and a user
  // cannot click through it while it is up either. Wait for it, then assert
  // that NOTHING else is in the way.
  await page.waitForSelector('#boot.done', { timeout: 15000 });

  // 1. Nothing invisible may cover the middle of the canvas.
  const atCentre = await page.evaluate(() => {
    const el = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
    return { tag: el?.tagName, cls: el?.className?.toString?.() || '' };
  });
  const centreOk = atCentre.tag === 'CANVAS';
  if (!centreOk) fail++;
  console.log(`input  canvas reachable at centre: ${centreOk ? 'yes' : `NO — blocked by <${atCentre.tag} class="${atCentre.cls}">`}`);

  // 2. Clicking a bar button must open its panel.
  await page.evaluate(() => window.__pragya.__ui.closeSheet());
  await page.click('.bar button[data-key="language"]');
  await page.waitForTimeout(250);
  const sheetAfterClick = await page.evaluate(() => window.__pragya.__ui.sheet);
  if (sheetAfterClick !== 'language') fail++;
  console.log(`input  bar click opens its panel: ${sheetAfterClick === 'language' ? 'yes' : `NO (sheet=${sheetAfterClick})`}`);

  // 3. Tab / Shift-Tab must step the panels.
  await page.keyboard.press('Tab');
  await page.waitForTimeout(180);
  const afterTab = await page.evaluate(() => window.__pragya.__ui.sheet);
  await page.keyboard.press('Shift+Tab');
  await page.waitForTimeout(180);
  const afterShiftTab = await page.evaluate(() => window.__pragya.__ui.sheet);
  const tabOk = afterTab !== 'language' && afterShiftTab === 'language';
  if (!tabOk) fail++;
  console.log(`input  Tab steps panels: ${tabOk ? 'yes' : `NO (${sheetAfterClick} -> ${afterTab} -> ${afterShiftTab})`}`);

  // 4. Clicking a humanoid on screen must select it.
  await page.evaluate(() => {
    const a = window.__pragya;
    a.__ui.closeSheet();
    a.select(null);
    const h = a.troupe.humanoids[4];
    a.director.flyTo(a.director.humanoidFraming(h), { duration: 0.01 });
  });
  await page.waitForTimeout(1800);
  const pt = await page.evaluate(() => {
    const a = window.__pragya, h = a.troupe.humanoids[4];
    const v = a._annV.clone().copy(h.root.position);
    v.y += h.instance.height * 0.5;
    v.project(a.camera);
    return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight, id: h.id };
  });
  await page.mouse.click(pt.x, pt.y);
  await page.waitForTimeout(350);
  const picked = await page.evaluate(() => window.__pragya.selected?.id || null);
  const clickOk = picked === pt.id;
  if (!clickOk) fail++;
  console.log(`input  click selects a humanoid: ${clickOk ? `yes (${picked})` : `NO (expected ${pt.id}, got ${picked})`}`);

  console.log(fail ? `INPUT FAILURES: ${fail}` : 'input: pointer and keyboard reach the scene and the chrome');
  await page.evaluate(() => window.__pragya.select(null));
}

// Onboarding, help, and every story chapter.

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

// Cross-language comparison must stage what it claims. This corpus captions
// each clip once, so a "same clip, five languages" row is impossible here and
// the app has to say so rather than quietly staging two robots.
{
  const r = await page.evaluate(async () => {
    const a = window.__pragya;
    const multi = a.dataset.multilingualClip();
    const active = await a.compare.languagesBest(null);
    const out = {
      multilingualClipExists: !!multi,
      sameClip: active?.sameClip,
      staged: active?.entries.length,
      languages: active?.entries.map((e) => e.instruction.language),
      distinctClips: new Set(active?.entries.map((e) => e.clip?.id)).size,
      missing: (active?.missing || []).length,
    };
    a.compare.end();
    return out;
  });
  const claimsOk = r.sameClip === !!r.multilingualClipExists;
  const honest = r.sameClip ? r.distinctClips === 1 : r.distinctClips === r.staged;
  console.log(`compare-languages staged=${r.staged} languages=${r.languages.join(',')} `
    + `sameClip=${r.sameClip} distinctClips=${r.distinctClips} missing=${r.missing}`);
  console.log(claimsOk && honest
    ? 'compare-languages: the mode matches what the corpus supports'
    : 'COMPARE-LANGUAGES FAILURE: the staged row does not match its own claim');
}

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
  // Put the camera back where the facility set is actually visible; probing
  // from a close-up measures a framing in which none of it projects.
  await page.evaluate(() => {
    const x = window.__pragya;
    x.select(null); x.setActiveZone(null);
    x.director.flyToPreset('GLOBAL_OVERVIEW', { duration: 0.01 });
  });
  await probe('facility');
  await page.evaluate(() => window.__pragya.focusZone(window.__pragya.layout.columns[2]));
  await probe('bay');
  await page.evaluate(() => {
    const x = window.__pragya, h = x.troupe.humanoids[9];
    x.select(h);
    x.director.flyTo(x.director.humanoidFraming(h), { duration: 0.01 });
    // FOLLOW it, do not just frame it. The probe waits 3.2s for the overlay to
    // settle, and a humanoid whose clip travels walks clean out of a fixed
    // framing in that time — every anchor culls and the probe reports drawn=0
    // for a layout that is working. Which humanoid this is depends on the floor
    // plan, so the check was passing or failing on whether slot 9 happened to
    // hold a stationary clip.
    x.director.followHumanoid(h);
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
for (const s of ['language','inspect','compare']) {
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
