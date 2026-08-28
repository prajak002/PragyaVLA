/**
 * AutoTour — a scripted ~90-second read of the facility.
 *
 * The shot list is built from the corpus at run time, not typed out: the zone
 * shots are whichever packages exist, largest first. Every caption states
 * something true about the data on screen, including the awkward parts (which
 * languages are present, where the motion is coming from, that the second
 * embodiment has no asset).
 *
 * Touching the mouse ends the tour. Nothing about it is modal.
 */
import { Vector3 } from 'three';

const CORE = new Vector3(0, 3.4, 0);

export class AutoTour {
  constructor(app) {
    this.app = app;
    this.running = false;
    this.index = -1;
    this.elapsed = 0;
    this.shots = [];
    this.onShot = null;
    this.onEnd = null;
  }

  get shot() { return this.shots[this.index] || null; }
  get total() { return this.shots.reduce((a, s) => a + s.duration, 0); }

  _build() {
    const app = this.app;
    const d = app.dataset;
    const cols = app.layout.columns;
    const fmt = (n) => n.toLocaleString('en-US');

    const columnShot = (c, seconds) => ({
      duration: seconds,
      shot: `${c.nativeName.toUpperCase()} · ${c.name.toUpperCase()}`,
      line: `${c.count} motions, every instruction recorded in ${c.name}.`,
      sub: 'no two robots in this column are doing the same thing',
      enter() {
        app.setActiveZone(c);
        app.director.flyToPreset(`LANG_${c.id.toUpperCase()}`, { duration: 2.8 });
      },
    });

    this.shots = [
      {
        duration: 7,
        shot: 'PRAGYA VLA',
        line: `${app.troupe.humanoids.length} Unitree G1 humanoids. ${d.languages.length} languages.`,
        sub: `${fmt(d.meta.rows)} recorded motions · ${app.troupe.humanoids.length} of them running at once`,
        enter() {
          app.select(null); app.setActiveZone(null);
          app.director.flyToPreset('CARPET', { duration: 0.01 });
        },
      },
      {
        duration: 8,
        shot: 'THE FLOOR',
        line: 'One column per language. Each robot carries a different instruction.',
        sub: cols.map((c) => `${c.nativeName} ${c.name}`).join('  ·  '),
        enter() { app.director.flyToPreset('WIDE', { duration: 5.0 }); },
      },
      ...cols.map((c) => columnShot(c, 6)),
      {
        duration: 8,
        shot: 'ONE INSTRUCTION',
        line: 'Every motion here was produced from a sentence.',
        sub: 'recorded G1 joint streams, played as retargeted',
        enter() {
          const h = app.troupe.humanoids[Math.floor(app.troupe.humanoids.length * 0.3)];
          app.select(h);
          app.director.flyTo(app.director.humanoidFraming(h, { distance: 3.4 }), { duration: 2.6 });
        },
      },
      {
        duration: 9,
        shot: 'FIVE LANGUAGES',
        line: 'The same kind of action, told five different ways.',
        sub: 'one take per language — this corpus captions each clip exactly once',
        async enter() {
          app.select(null);
          await app.compare.languagesBest(null);
          app.director.flyTo(app.compare.framing(), { duration: 2.8 });
        },
      },
      {
        duration: 8,
        shot: 'PRAGYA VLA',
        line: 'PRAGYA VLA — MULTILINGUAL MOTION INTELLIGENCE',
        sub: `${fmt(d.meta.rows)} motions · ${d.languages.length} languages · Unitree G1`,
        enter() {
          app.compare.end(); app.select(null); app.setActiveZone(null);
          app.director.flyToPreset('WIDE', { duration: 4.4 });
        },
      },
    ];
  }

  start() {
    this._build();
    this.running = true;
    this.index = -1;
    this.elapsed = 0;
    this._next();
    return this;
  }

  _next() {
    this.index++;
    this.elapsed = 0;
    if (this.index >= this.shots.length) { this.stop(); return; }
    const s = this.shot;
    try { s.enter?.(); } catch (e) { console.warn('tour shot failed', e); }
    this.onShot?.(s, this.index, this.shots.length);
  }

  update(dt) {
    if (!this.running) return;
    this.elapsed += dt;
    this.shot?.tick?.(this.elapsed);
    if (this.elapsed >= this.shot.duration) this._next();
  }

  stop() {
    if (!this.running) return;
    this.running = false;
    this.app.director.release();
    this.onEnd?.();
  }
}
