/**
 * bench.mjs — one measurement per browser.
 *
 * Measuring several cases in one session is misleading on a laptop: sustained
 * rendering drops the GPU clock and every case after the first reads low
 * regardless of what it is doing. One cold browser per case is the only fair
 * comparison between framings.
 *
 *   node tools/bench.mjs            all cases
 *   node tools/bench.mjs wide       one case
 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';

const CASES = {
  wide:    `a.select(null);a.director.flyToPreset('GLOBAL_OVERVIEW',{duration:0.01});`,
  arena:   `a.select(null);a.director.flyToPreset('ARENA',{duration:0.01});`,
  column:  `const c=a.layout.columns[1];a.setActiveZone(c);a.director.flyToPreset('LANG_'+c.id.toUpperCase(),{duration:0.01});`,
  closeup: `const h=a.troupe.humanoids[4];a.select(h);a.director.flyTo(a.director.humanoidFraming(h),{duration:0.01});`,
  compare: `a.compare.languagesBest(null).then(()=>a.director.flyTo(a.compare.framing(),{duration:0.01}));`,
  wideHigh:`a.select(a.troupe.humanoids[4]);a.director.flyToPreset('WIDE',{duration:0.01});`,
  // The _LOW presets stand near the floor looking ACROSS the hall rather than
  // down into a bay, so they see much further and were not represented here.
  low:     `a.select(null);a.director.flyToPreset('LOW',{duration:0.01});`,
  across:  `a.select(null);a.director.flyToPreset('ACROSS',{duration:0.01});`,
  behind:  `a.select(null);a.director.flyToPreset('BEHIND',{duration:0.01});`,
  carpet:  `a.select(null);a.director.flyToPreset('CARPET',{duration:0.01});`,
};
const only = process.argv[2];
const names = only ? [only] : Object.keys(CASES);
const PORT = 4196;
const server = spawn('npx',['vite','preview','--port',String(PORT),'--strictPort'],{stdio:['ignore','pipe','pipe']});
await new Promise(r=>setTimeout(r,3000));

for (const name of names) {
  const b = await chromium.launch({args:['--use-angle=metal','--enable-gpu','--ignore-gpu-blocklist']});
  const p = await b.newPage({viewport:{width:1760,height:990}});
  await p.addInitScript(() => { try { localStorage.setItem('pragya.seen','1'); } catch {} });
await p.goto(`http://localhost:${PORT}/`,{waitUntil:'load'});
  await p.waitForFunction(()=>window.__pragya,null,{timeout:90000});
  await p.evaluate(()=>{const q=window.__pragya.quality;q.index=0;q.apply();q.locked=true;});
  await p.evaluate(`(async()=>{const a=window.__pragya;a.__ui.closeSheet();${CASES[name]}})()`);
  await p.waitForTimeout(6000);
  const r = await p.evaluate(()=>{
    const a = window.__pragya;
    a.renderer.render(a.scene, a.camera);
    return { fps: a.fps, calls: a.renderer.info.render.calls,
             tris: a.renderer.info.render.triangles, tier: a.quality.tier.name,
             vis: a.troupe.field.drawn?.visible ?? 0, tot: a.troupe.field.drawn?.total ?? 0,
             camY: +a.camera.position.y.toFixed(1) };
  });
  console.log(`${name.padEnd(8)} fps=${String(r.fps).padStart(2)}  tier=${r.tier}  `
    + `calls=${String(r.calls).padStart(4)}  tris=${(r.tris/1e6).toFixed(2)}M  `
    + `visible=${r.vis}/${r.tot}  camY=${r.camY}`);
  await b.close();
}
server.kill();
