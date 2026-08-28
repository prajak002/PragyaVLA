/**
 * Entry point. Boots the facility, wires the interface, and reports failure
 * loudly — a demo that half-loads and says nothing is worse than one that stops.
 */
import { App } from './core/App.js';
import { UI } from './ui/UI.js';

const boot = document.getElementById('boot');
const bar = boot.querySelector('.boot-bar i');
const status = boot.querySelector('.boot-status');

function progress(v, text) {
  bar.style.width = `${Math.round(v * 100)}%`;
  if (text) status.textContent = text;
}

function fatal(err) {
  const el = document.getElementById('fatal');
  el.hidden = false;
  el.innerHTML = '';
  const box = document.createElement('div');
  box.className = 'box';
  const h = document.createElement('h1');
  h.textContent = 'PRAGYA VLA — FAILED TO START';
  const pre = document.createElement('pre');
  pre.textContent = `${err?.message || err}\n\n${err?.stack || ''}`.trim();
  box.append(h, pre);
  el.append(box);
  boot.classList.add('done');
  console.error(err);
}

(async () => {
  try {
    const app = new App(document.getElementById('stage'), { onProgress: progress });
    await app.start();
    const ui = new UI(app, document.getElementById('ui')).mount();
    app.__ui = ui;
    window.__pragya = app;             // handy for inspection and for shot.mjs
    setTimeout(() => boot.classList.add('done'), 240);
  } catch (err) {
    fatal(err);
  }
})();
