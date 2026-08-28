/**
 * Troupe — the humanoids on the floor, and the language each one is working in.
 *
 * Assignment rules, all data-driven:
 *   * a zone gets as many humanoids as Layout allocated it, from its package
 *   * clips come from Dataset.spread(), which walks the package's movement-type
 *     buckets, so no two neighbours are doing the same thing
 *   * languages are dealt round-robin across the languages the corpus actually
 *     has, so every language is visibly in play at once
 */
import { Group } from 'three';
import { Humanoid } from './Humanoid.js';
import { stagesFor } from '../world/Layout.js';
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
    const langs = this.dataset.languages.map((l) => l.id);
    const capacity = this.layout.totalHumanoids;
    this.field = new InstancedField(this.model.templateMeshes(), this.model.templateMeshesLod(), capacity);
    this.group.add(this.field.group);
    this.contacts = new ContactShadows(capacity);
    this.group.add(this.contacts.object);
    let n = 0;
    for (const zone of this.layout.zones) {
      const rnd = rng(0x9e37 + zone.index * 7919);
      const stages = stagesFor(zone, zone.humanoids, rnd);
      const clips = this.dataset.spread(zone.name, zone.humanoids, zone.index);
      const list = [];
      for (let i = 0; i < zone.humanoids; i++) {
        const clip = clips[i % Math.max(1, clips.length)];
        if (!clip) continue;
        const instance = this.model.instantiate();
        const h = new Humanoid({
          id: `G1-${String(++n).padStart(2, '0')}`,
          index: n - 1,
          zone,
          stage: stages[i],
          instance,
          dataset: this.dataset,
          // A clip is captioned in ONE language; condition the humanoid on
          // that one rather than dealing languages round-robin and then
          // reporting most of them as unavailable.
          language: this.dataset.primaryLanguage(clip),
        });
        h.setMotion(await this.library.load(clip));
        h.fieldIndex = this.field.add(instance.meshes);
        this.group.add(h.root);
        this.humanoids.push(h);
        list.push(h);
      }
      this.byZone.set(zone.name, list);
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
