/**
 * Troupe — the humanoids on the floor, and the language each one is working in.
 *
 * WHAT STANDS HERE IS CHOSEN BY HAND. `public/data/floor.json` names the exact
 * rows of the instruction->video map that belong on each platform, in order,
 * and this class puts them there and nothing else. It does not rank, sample or
 * substitute: every automatic rule tried in this seat chose badly, and a floor
 * that quietly swaps one clip for another cannot be checked by looking at it.
 *
 * What survives from the old rules is the part that was never the problem:
 *   * one platform per language, each holding only clips captioned in it
 *   * one humanoid per chosen row, in the order the plan lists them
 *   * a clip used twice is a fault in the plan, caught when the plan loads
 */
import { Group } from 'three';
import { Humanoid } from './Humanoid.js';
import { stageForSlot } from '../world/LanguageLayout.js';
import { rng } from '../motion/Pose.js';
import { InstancedField } from './InstancedField.js';
import { ContactShadows } from '../render/ContactShadows.js';

export class Troupe {
  constructor({ layout, dataset, library, model, plan }) {
    this.layout = layout;
    this.dataset = dataset;
    this.library = library;
    this.model = model;
    /** The hand-picked floor: language id -> the clips that stand on it, in order. */
    this.plan = plan;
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
      const clips = this.plan.byLanguage.get(column.id) || [];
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
