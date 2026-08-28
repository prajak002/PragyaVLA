/**
 * CompareStage — the two comparisons the corpus can actually support.
 *
 * COMPARE MOTIONS   several clips, side by side on the carpet, on a common
 *                   clock, so their timing and travel can be read against
 *                   each other.
 * COMPARE LANGUAGES one clip, one humanoid per language, each carrying the
 *                   instruction as that language records it. This is only ever
 *                   built from translations that EXIST in the row: a language
 *                   with no text for the clip gets no humanoid and is listed as
 *                   unavailable instead. Nothing here invents a mapping.
 */
import { Vector3 } from 'three';

const ROW_R = 5.8;          // distance from the core to the row
const SPACING = 2.35;

export class CompareStage {
  constructor(app) {
    this.app = app;
    this.active = null;      // { kind, entries }
    this._borrowed = [];
  }

  get isActive() { return !!this.active; }

  /** Take N humanoids without disturbing the zones more than necessary. */
  _borrow(n) {
    // Prefer humanoids from different zones, so no single bay empties out.
    const byZone = new Map();
    for (const h of this.app.troupe.humanoids) {
      if (!byZone.has(h.zone.name)) byZone.set(h.zone.name, []);
      byZone.get(h.zone.name).push(h);
    }
    const lists = [...byZone.values()];
    const out = [];
    for (let i = 0; out.length < n; i++) {
      let progressed = false;
      for (const l of lists) {
        if (i < l.length && out.length < n) { out.push(l[i]); progressed = true; }
      }
      if (!progressed) break;
    }
    return out;
  }

  /**
   * The row's bearing is chosen to sit in the widest gap between atlas pylons.
   * Putting it on a pylon bearing photographs the pylon: at the distance the
   * row needs, one stands exactly between the camera and the robots.
   */
  get bearing() {
    const zones = this.app.layout.zones;
    return zones[0].angle + Math.PI / zones.length;
  }

  _place(list) {
    const b = this.bearing;
    const dir = new Vector3(Math.cos(b), 0, Math.sin(b));
    const perp = new Vector3(-Math.sin(b), 0, Math.cos(b));
    const span = (list.length - 1) * SPACING;
    list.forEach((h, i) => {
      const p = dir.clone().multiplyScalar(ROW_R)
        .addScaledVector(perp, -span / 2 + i * SPACING);
      // Facing outward along the bearing — square to the comparison camera.
      h.overrideStage(p, b);
      h.t = 0;
    });
    this._borrowed = list;
  }

  async motions(clips) {
    this.end();
    const list = this._borrow(clips.length);
    this._place(list);
    const entries = [];
    for (let i = 0; i < list.length; i++) {
      const h = list[i];
      await this.app.troupe.assign(h, clips[i]);
      h.t = 0;
      h.setPlate(clips[i].semanticAction.replace(/_/g, ' '), clips[i].package,
        this.app.layout.zones.find((z) => z.name === clips[i].package)?.accent);
      entries.push({ humanoid: h, clip: clips[i] });
    }
    this.active = { kind: 'motions', entries, clips };
    this.app.refreshAnnotations();
    this.app.emit('compare', this.active);
    return this.active;
  }

  async languages(clip) {
    this.end();
    const available = this.app.dataset.instructionsFor(clip).filter((i) => i.available);
    const missing = this.app.dataset.instructionsFor(clip).filter((i) => !i.available);
    const list = this._borrow(available.length);
    this._place(list);
    const entries = [];
    for (let i = 0; i < list.length; i++) {
      const h = list[i];
      await this.app.troupe.assign(h, clip);
      h.setLanguage(available[i].language);
      h.t = 0;                                  // one clock: the point of the view
      h.setPlate(available[i].nativeName, available[i].languageName);
      entries.push({ humanoid: h, instruction: available[i] });
    }
    this.active = { kind: 'languages', clip, entries, missing };
    this.app.refreshAnnotations();
    this.app.emit('compare', this.active);
    return this.active;
  }

  /** Re-zero every clock, so a comparison can be restarted in step. */
  sync() {
    for (const e of this.active?.entries || []) e.humanoid.t = 0;
  }

  end() {
    for (const h of this._borrowed) {
      h.restoreStage();
      h.hidePlate();
    }
    this._borrowed = [];
    if (this.active) {
      this.active = null;
      this.app.refreshAnnotations();
      this.app.emit('compare', null);
    }
  }

  /**
   * Framing that fits however many are on the row.
   *
   * Solved against the HORIZONTAL field of view, not the vertical one: a row is
   * wide, and sizing it off the vertical fov pushed the camera back through the
   * perimeter fence, which then photographed the mesh instead of the robots.
   */
  framing() {
    const n = Math.max(1, this._borrowed.length);
    const span = (n - 1) * SPACING + 2.4;
    const fov = 42;
    const aspect = this.app.camera.aspect || 16 / 9;
    const halfH = Math.atan(Math.tan((fov * Math.PI) / 360) * aspect);
    const dist = Math.min(13.2, Math.max(4.6, (span / 2) / Math.tan(halfH) * 1.26));
    const b = this.bearing;
    const dir = new Vector3(Math.cos(b), 0, Math.sin(b));
    return {
      position: dir.clone().multiplyScalar(ROW_R + dist).setY(2.05),
      target: dir.clone().multiplyScalar(ROW_R).setY(1.02),
      fov,
    };
  }
}
