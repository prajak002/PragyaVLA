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
    this.field = new InstancedField(this.model.templateMeshes(), this.model.templateMeshesLod(), capacity);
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
   * `count` clips captioned in `langId`, spread across motion categories and
   * never repeating one already handed out. Dealing them in file order would
   * put forty takes of the same category side by side.
   */
  _clipsFor(langId, count) {
    this._used = this._used || new Set();
    const pool = this.dataset.clips.filter((c) => this.dataset.primaryLanguage(c) === langId);
    const byCat = new Map();
    for (const c of pool) {
      if (!byCat.has(c.package)) byCat.set(c.package, []);
      byCat.get(c.package).push(c);
    }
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

  update(dt) {
    for (const h of this.humanoids) h.update(dt);
    // One pass each, after every humanoid's FK is settled for this frame.
    this.field.update();
    this.contacts.update(this.humanoids);
  }

  /** Lift the selected humanoid out of the troupe with a per-instance tint. */
  setSelected(humanoid) {
    this.field.clearTints();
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

  /**
   * Level of detail. The nearest `near` humanoids (and always the selected one)
   * draw at full resolution; everything else drops to the decimated set, which
   * is ~19% of the triangles and indistinguishable past about fifteen metres.
   */
  updateLod(cameraPos, near = 6, selected = null) {
    if (!this.field.slotsLo) return;
    const ranked = this.humanoids
      .map((h) => ({ h, d: h.root.position.distanceTo(cameraPos) }))
      .sort((a, b) => a.d - b.d);
    ranked.forEach(({ h, d }, i) => {
      this.field.setLevel(h.fieldIndex, h === selected || (i < near && d < 16));
    });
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
