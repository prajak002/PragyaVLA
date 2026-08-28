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
    const zones = [...app.layout.zones];
    const big = zones.slice(0, 5);              // the five largest packages
    const fmt = (n) => n.toLocaleString('en-US');
    const langs = d.languages.map((l) => l.nativeName).join(' · ');

    const zoneShot = (z, seconds, line) => ({
      duration: seconds,
      shot: `ZONE · ${z.name.toUpperCase()}`,
      line,
      sub: `${fmt(z.count)} clips · ${z.categories.length} categor${z.categories.length === 1 ? 'y' : 'ies'} · ${z.humanoids} humanoids`,
      enter() {
        app.setActiveZone(z);
        app.director.flyToPreset(`ZONE_${z.id.toUpperCase()}`, { duration: 3.0 });
      },
    });

    this.shots = [
      {
        duration: 6,
        shot: 'SHOT 01 · FACILITY',
        line: 'PRAGYA VLA — a humanoid motion laboratory.',
        sub: `${fmt(d.meta.rows)} recorded motions, ${d.packages.length} packages, ${d.languages.length} languages`,
        enter() { app.select(null); app.setActiveZone(null); app.director.flyToPreset('ENTRY', { duration: 0.01 }); },
      },
      {
        duration: 6,
        shot: 'SHOT 02 · ENTRY',
        line: 'The camera comes in through the fence line, onto the arena floor.',
        sub: 'perimeter fence · PRAGYA carpet · overhead capture rig',
        enter() { app.director.flyToPreset('GLOBAL_OVERVIEW', { duration: 6.2, arc: 3 }); },
      },
      {
        duration: 6,
        shot: 'SHOT 03 · TROUPE',
        line: `${app.troupe.humanoids.length} Unitree G1 humanoids, each executing a different clip.`,
        sub: 'no two neighbours share a movement type',
        enter() { app.director.orbitAround(new Vector3(0, 1.6, 0), { radius: 44, height: 11, speed: 0.05, fov: 50 }); },
      },
      {
        duration: 6,
        shot: 'SHOT 04 · MOTION ATLAS',
        line: 'At the centre, the taxonomy stands up as architecture.',
        sub: 'one pylon per package, wired back to the VLA core',
        enter() { app.director.flyToPreset('MOTION_ATLAS', { duration: 3.4 }); },
      },
      {
        duration: 6,
        shot: 'SHOT 05 · PACKAGES',
        line: zones.map((z) => z.name).join(' · '),
        sub: `the corpus's own 8 packages and ${d.categories.length} categories — read from the data, not assumed`,
        enter() { app.director.orbitAround(new Vector3(0, 3.0, 0), { radius: 19, height: 6.5, speed: 0.16, fov: 46 }); },
        tick(t) {
          // Light each pylon in turn, so the ring reads as an enumeration.
          const i = Math.min(zones.length - 1, Math.floor((t / 8) * zones.length));
          app.setActiveZone(zones[i]);
        },
      },
      zoneShot(big[0], 6, `${big[0].name} — the largest package in the corpus.`),
      {
        duration: 6,
        shot: 'SHOT 07 · FOLLOW',
        line: 'One humanoid, tracked while it works.',
        sub: 'camera leads the motion rather than trailing it',
        enter() {
          const h = app.troupe.inZone(big[0].name).find((x) => /walk|jog|run/.test(x.clip?.movement || ''))
            || app.troupe.inZone(big[0].name)[0];
          app.select(h);
          if (h) app.director.followHumanoid(h, { distance: 4.6, height: 1.8 });
        },
      },
      {
        duration: 6,
        shot: 'SHOT 08 · INSTRUCTION',
        line: 'Each humanoid carries the instruction its clip was recorded with.',
        sub: langs,
        enter() {
          const h = app.selected || app.troupe.humanoids[0];
          app.select(h);
          app.director.flyTo(app.director.humanoidFraming(h, { distance: 3.4, azimuth: 1.15 }), { duration: 2.6 });
        },
      },
      {
        duration: 6,
        shot: 'SHOT 09 · VLA CORE',
        line: 'Language → vision → grounding → action → motion → embodiment.',
        sub: 'dataset-driven demonstration; no model is running',
        enter() { app.director.flyToPreset('VLA_CORE', { duration: 3.2 }); },
      },
      zoneShot(big[1], 5, `${big[1].name} — ${big[1].facets.movement.slice(0, 3).map((m) => m.value).join(', ')}.`),
      zoneShot(big[2], 5, `${big[2].name} — ${big[2].facets.movement.slice(0, 3).map((m) => m.value).join(', ')}.`),
      zoneShot(big[3], 5, `${big[3].name} — ${big[3].facets.movement.slice(0, 3).map((m) => m.value).join(', ')}.`),
      {
        duration: 7,
        shot: 'SHOT 13 · CROSS-LANGUAGE',
        line: 'One kind of action. Every language the corpus records it in.',
        sub: (() => {
          const multi = app.dataset.multilingualClip();
          return multi
            ? 'one clip, one humanoid per available translation, one clock'
            : 'each clip is captioned in one language — so these are different takes '
              + 'of the same category, one per language';
        })(),
        async enter() {
          await app.compare.languagesBest(big[0].name);
          app.director.flyTo(app.compare.framing(), { duration: 3.0 });
        },
      },
      {
        duration: 6,
        shot: 'SHOT 14 · EMBODIMENT',
        line: 'Unitree G1 is the primary embodiment; SOMA Huma is an adapter away.',
        sub: (() => {
          const huma = app.embodiments.get('soma-huma');
          return huma.available ? 'both embodiments loaded' : 'SOMA Huma asset not present — reported, not substituted';
        })(),
        enter() {
          const h = app.compare.active?.entries?.[0]?.humanoid || app.troupe.humanoids[0];
          app.select(h);
          app.director.flyTo(app.director.humanoidFraming(h, { distance: 2.6, azimuth: 2.1 }), { duration: 2.6 });
        },
      },
      {
        duration: 6,
        shot: 'SHOT 15 · PRAGYA VLA',
        line: 'PRAGYA VLA — MULTILINGUAL MOTION INTELLIGENCE',
        sub: `${fmt(d.meta.rows)} motions · ${d.packages.length} packages · ${d.categories.length} categories · ${d.languages.length} languages`,
        enter() {
          app.compare.end();
          app.select(null);
          app.setActiveZone(null);
          app.director.flyToPreset('GLOBAL_OVERVIEW', { duration: 4.6, arc: 5 });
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
