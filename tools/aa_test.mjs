/**
 * aa_test.mjs — render one deterministic frame at 4K and crop near / mid / far
 * robots for a like-for-like comparison.
 *
 * The point of this harness is that frame rate is NOT the measure here. The
 * question is whether a robot forty metres away still has a coherent
 * silhouette, and that can only be answered by looking at the pixels at 100%.
 *
 * The frame is made deterministic by pausing every humanoid and pinning its
 * clock, so before/after crops differ only by render settings.
 *
 *   node tools/aa_test.mjs before
 *   node tools/aa_test.mjs after
 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const TAG = process.argv[2] || 'shot';
const OUT = 'shots/aa';
mkdirSync(OUT, { recursive: true });
const PORT = 4220;

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'],
  { stdio: ['ignore', 'pipe', 'pipe'] });
await new Promise((r) => setTimeout(r, 3000));

const browser = await chromium.launch({
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--force-device-scale-factor=2'],
});
// 1920x1080 CSS at DPR 2 = a true 3840x2160 render, not an upscale.
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 });
await page.addInitScript(() => { try { localStorage.setItem('pragya.seen', '1'); } catch {} });
await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__pragya, null, { timeout: 90000 });
await page.waitForSelector('#boot.done');

const info = await page.evaluate(() => {
  const a = window.__pragya;
  // Full render scale, no adaptive downscale, so we measure the real pipeline.
  a.quality.index = 0; a.quality.apply(); a.quality.locked = true;
  a.renderer.setPixelRatio(window.devicePixelRatio);
  // Deterministic pose: pin every clock.
  a.troupe.humanoids.forEach((h, i) => { h.playing = false; h.t = 1.2 + (i % 7) * 0.31; });
  a.select(null);
  a.__ui.closeSheet();
  a.annotations.setDensity('off');
  a.director.parallax.on = false;
  // A framing that holds near, middle and far robots at once.
  const V = a.camera.position.constructor;
  a.director.flyTo({
    position: new V(0, 2.6, -7.5),
    target: new V(0, 1.1, 26),
    fov: 42,
  }, { duration: 0.01 });
  return {
    dpr: window.devicePixelRatio,
    lod: !!a.troupe.field.slotsLo,
    samples: a.composer.renderTarget1?.samples ?? 0,
    passes: a.composer.passes.map((p) => p.constructor.name + (p.enabled ? '' : ' (off)')),
  };
});
await page.waitForTimeout(2500);

// Distances of the robots under each crop, so the comparison is labelled.
const dist = await page.evaluate(() => {
  const a = window.__pragya;
  const out = [];
  for (const h of a.troupe.humanoids) {
    const v = h.root.position.clone(); v.y += 0.9; v.project(a.camera);
    if (v.z > 1) continue;
    out.push({
      x: (v.x * 0.5 + 0.5) * innerWidth,
      y: (-v.y * 0.5 + 0.5) * innerHeight,
      d: h.root.position.distanceTo(a.camera.position),
    });
  }
  return out.sort((p, q) => p.d - q.d);
});

const pick = (frac) => dist[Math.floor(dist.length * frac)];
const bands = [['near', pick(0.02)], ['mid', pick(0.35)], ['far', pick(0.88)]];

console.log(`dpr=${info.dpr}  render=${1920 * info.dpr}x${1080 * info.dpr}`);
console.log(`LOD active: ${info.lod}   composer samples: ${info.samples}`);
console.log(`passes: ${info.passes.join(' -> ')}`);

await page.screenshot({ path: `${OUT}/${TAG}-full.png` });
for (const [name, p] of bands) {
  if (!p) continue;
  const w = 520, h = 520;
  await page.screenshot({
    path: `${OUT}/${TAG}-${name}.png`,
    clip: {
      x: Math.max(0, Math.min(1920 - w / 2, p.x - w / 4)),
      y: Math.max(0, Math.min(1080 - h / 2, p.y - h / 4)),
      width: w / 2, height: h / 2,
    },
  });
  console.log(`crop ${name.padEnd(5)} robot at ${p.d.toFixed(1)} m`);
}
await browser.close();
server.kill();
