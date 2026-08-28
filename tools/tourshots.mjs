/**
 * tourshots.mjs — photograph the Auto Tour PLAYED FROM THE TOP.
 *
 * shot.mjs can jump straight to a tour shot, but that catches the camera
 * mid-dolly with the wrong starting position, which photographs a transition
 * rather than a shot. This runs the tour normally and samples it on the clock.
 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
const PORT=4197;
const server=spawn('npx',['vite','preview','--port',String(PORT),'--strictPort'],{stdio:['ignore','pipe','pipe']});
await new Promise(r=>setTimeout(r,3000));
const b=await chromium.launch({args:['--use-angle=metal','--enable-gpu','--ignore-gpu-blocklist']});
const p=await b.newPage({viewport:{width:1760,height:990}});
const errs=[]; p.on('pageerror',e=>errs.push(e.message)); p.on('console',m=>{if(m.type()==='error')errs.push(m.text());});
await p.addInitScript(() => { try { localStorage.setItem('pragya.seen','1'); } catch {} });
await p.goto(`http://localhost:${PORT}/`,{waitUntil:'load'});
await p.waitForFunction(()=>window.__pragya,null,{timeout:90000});
await p.evaluate(()=>window.__pragya.__ui.startTour());
const AT=[2,8,16,26,40,56,72,84];
let last=0;
for (const t of AT){
  await p.waitForTimeout((t-last)*1000); last=t;
  const s=await p.evaluate(()=>{const u=window.__pragya.__ui.tour;return{i:u.index,shot:u.shot?.shot||'-'};});
  await p.screenshot({path:`shots/TOURPLAY-${String(t).padStart(2,'0')}s.png`});
  console.log(`t=${String(t).padStart(2)}s  shot ${String(s.i+1).padStart(2)}  ${s.shot}`);
}
console.log(errs.length?('ERRORS: '+errs.slice(0,5).join(' | ')):'no console errors');
await b.close(); server.kill();
