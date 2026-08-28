/**
 * Troupe — the humanoids on the floor, and the language each one is working in.
 *
 * Assignment rules, all data-driven:
 *   * one column per language the corpus records
 *   * every humanoid in a column carries a clip CAPTIONED IN THAT LANGUAGE,
 *     and no clip is used twice anywhere on the floor — with forty per column
 *     that is two hundred distinct motions running at once
 *   * clips are dealt across motion categories so a column is not forty
 *     variations of one thing, which is what made the old floor read as though
 *     every robot were doing the same move
 */
import { Group } from 'three';
import { Humanoid } from './Humanoid.js';
import { stageForSlot } from '../world/LanguageLayout.js';
import { rng } from '../motion/Pose.js';
import { InstancedField } from './InstancedField.js';
import { ContactShadows } from '../render/ContactShadows.js';

export class Troupe {
  constructor({ layout, dataset, library, model }) {
    this.layout = layout;
    this.dataset = dataset;
    this.library = library;
    this.model = model;
    this.group = new Group();
    this.group.name = 'troupe';
    this.humanoids = [];
    this.byZone = new Map();
    this.field = null;
  }

  async build() {
    const capacity = this.layout.total;
    this.field = new InstancedField(this.model.templateMeshes(), capacity);
    this.group.add(this.field.group);
    this.contacts = new ContactShadows(capacity);
    this.group.add(this.contacts.object);
    let n = 0;
    for (const column of this.layout.columns) {
      const rnd = rng(0x9e37 + column.index * 7919);
      const clips = this._clipsFor(column.id, column.count);
      const list = [];
      for (let i = 0; i < column.count; i++) {
        const clip = clips[i];
        if (!clip) continue;
        const instance = this.model.instantiate();
        const h = new Humanoid({
          id: `G1-${String(++n).padStart(3, '0')}`,
          index: n - 1,
          zone: column,
          stage: stageForSlot(column, column.slots[i], i, rnd),
          instance,
          dataset: this.dataset,
          language: column.id,
        });
        h.setMotion(await this.library.load(clip));
        h.fieldIndex = this.field.add(instance.meshes);
        this.group.add(h.root);
        this.humanoids.push(h);
        list.push(h);
      }
      this.byZone.set(column.name, list);
    }
    return this;
  }

  /**
   * The `count` most active clips captioned in `langId`, spread across motion
   * categories, never repeating one already handed out.
   *
   * Two things are balanced here, and both matter:
   *
   *   LIVELINESS — each category's clips are taken best-first by the motion
   *     score computed at build time (angular excursion, how many joints move,
   *     pace, root travel). A quarter of this corpus barely moves: calibration
   *     takes, held poses, near-static conversation clips, some with ZERO
   *     joints above threshold. Dealing in file order put those on the floor
   *     alongside kicks and dances, which is why the troupe read as though
   *     every robot were doing the same thing.
   *
   *   VARIETY — the pick still round-robins across categories, so a column is
   *     not twenty dances just because dances score highest.
   */
  _clipsFor(langId, count) {
    this._used = this._used || new Set();
    const pool = this.dataset.clips.filter((c) => this.dataset.primaryLanguage(c) === langId);
    const byCat = new Map();
    for (const c of pool) {
      if (!byCat.has(c.package)) byCat.set(c.package, []);
      byCat.get(c.package).push(c);
    }
    // Liveliest first inside every category.
    for (const list of byCat.values()) list.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));

    const cats = [...byCat.keys()].sort();
    const out = [];
    for (let round = 0; out.length < count && round < 64; round++) {
      let progressed = false;
      for (const cat of cats) {
        const list = byCat.get(cat);
        if (round >= list.length) continue;
        const c = list[round];
        if (this._used.has(c.id)) continue;
        this._used.add(c.id);
        out.push(c);
        progressed = true;
        if (out.length >= count) break;
      }
      if (!progressed) break;
    }
    return out;
  }

  get pickables() { return this.humanoids.map((h) => h.proxy); }

  find(id) { return this.humanoids.find((h) => h.id === id) || null; }
  inZone(name) { return this.byZone.get(name) || []; }

  /** Give one humanoid a different clip — used by Compare and the atlas UI. */
  async assign(humanoid, clip) {
    humanoid.setMotion(await this.library.load(clip));
    return humanoid;
  }

  update(dt, camera = null) {
    for (const h of this.humanoids) h.update(dt);
    // One pass each, after every humanoid's FK is settled for this frame.
    this.field.update(camera);
    this.contacts.update(this.humanoids);
  }

  /**
   * Put the selected humanoid in focus and push every other one back.
   *
   * Not a highlight on the subject — a de-emphasis on everything else. The
   * troupe is dimmed toward the background value so the robot you are reading
   * separates from ninety-nine others behind it, which is what a shallow depth
   * of field would do without costing a post-processing pass.
   */
  setSelected(humanoid) {
    this.field.clearTints();
    if (humanoid) {
      for (const h of this.humanoids) {
        if (h !== humanoid) this.field.setTint(h.fieldIndex, 0x2b323c);
      }
    }
    // A gentle lift, not a repaint: the rings, the panel and the overlays
    // already say which robot is selected, and a saturated tint made a
    // white composite shell look like a different machine.
    if (humanoid) this.field.setTint(humanoid.fieldIndex, 0xd8ece8);
  }

  /**
   * With the troupe instanced, shadow casting is a property of the field rather
   * than of individual robots — a handful of instanced draws instead of
   * hundreds. Quality can still switch the whole troupe's casting off.
   */
  setShadows(on) {
    for (const s of this.field.allSlots) { s.castShadow = on; s.receiveShadow = on; }
  }

  /** Every language actually being executed right now, with counts. */
  languageCensus() {
    const m = new Map();
    for (const h of this.humanoids) m.set(h.language, (m.get(h.language) || 0) + 1);
    return m;
  }

  /** Where each motion on the floor is really coming from. */
  provenanceCensus() {
    const m = new Map();
    for (const h of this.humanoids) m.set(h.provenance, (m.get(h.provenance) || 0) + 1);
    return m;
  }
}
