/**
 * CompareStage — the two comparisons the corpus can actually support.
 *
 * COMPARE MOTIONS   several clips, side by side on the carpet, on a common
 *                   clock, so their timing and travel can be read against
 *                   each other.
 * COMPARE LANGUAGES one humanoid per language, each carrying the instruction as
 *                   that language records it. Two forms, and the difference is
 *                   stated on screen rather than glossed over:
 *
 *                     sameClip: true   one clip captioned in several languages.
 *                     sameClip: false  one clip PER language from a single
 *                                      category — different takes of the same
 *                                      kind of action.
 *
 *                   Which one you get depends on the corpus. The resident G1
 *                   corpus captions every clip exactly once, so it can only
 *                   support the second, and saying "same motion, five
 *                   languages" over it would be false.
 */
import { Vector3 } from 'three';

const ROW_R = 5.8;          // distance from the core to the row
const SPACING = 2.35;

export class CompareStage {
  constructor(app) {
    this.app = app;
    this.active = null;      // { kind, entries }
    this._borrowed = [];
    /** humanoid -> the clip it was executing before it was borrowed. */
    this._homeClips = new Map();
  }

  get isActive() { return !!this.active; }

  /** Take N humanoids without disturbing the zones more than necessary. */
  /**
   * Remember what a borrowed humanoid was executing, so it can be given back.
   *
   * A comparison REASSIGNS the clip, not just the position. `end()` used to
   * restore only the stage, so every humanoid pulled onto the carpet went home
   * still carrying whatever clip the comparison had handed it — permanently off
   * the curated floor plan, and off it silently, because clip and instruction
   * move together and the panel looks perfectly consistent afterwards.
   */
  _remember(h) {
    if (!this._homeClips.has(h)) this._homeClips.set(h, h.clip);
  }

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
  /** The row stands on the carpet, facing the default camera. */
  get bearing() { return -Math.PI / 2; }

  _place(list) {
    const b = this.bearing;
    const dir = new Vector3(Math.cos(b), 0, Math.sin(b));
    const perp = new Vector3(-Math.sin(b), 0, Math.cos(b));
    const span = (list.length - 1) * SPACING;
    list.forEach((h, i) => {
      const p = dir.clone().multiplyScalar(ROW_R)
        .addScaledVector(perp, -span / 2 + i * SPACING);
      // Facing outward along the bearing — square to the comparison camera.
      h.overrideStage(p, b, 0);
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
      this._remember(h);
      await this.app.troupe.assign(h, clips[i]);
      h.t = 0;
      h.setPlate(clips[i].semanticAction.replace(/_/g, ' '), clips[i].package,
        this.app.layout.columns.find((c) => c.id === this.app.dataset.primaryLanguage(clips[i]))?.accent);
      entries.push({ humanoid: h, clip: clips[i] });
    }
    this.active = { kind: 'motions', entries, clips };
    this.app.refreshAnnotations();
    this.app.emit('compare', this.active);
    return this.active;
  }

  async languages(clip) {
    this.end();
    const d = this.app.dataset;
    const available = d.instructionsFor(clip).filter((i) => i.available);
    const missing = d.instructionsFor(clip).filter((i) => !i.available);
    const list = this._borrow(available.length);
    this._place(list);
    const entries = [];
    for (let i = 0; i < list.length; i++) {
      const h = list[i];
      this._remember(h);
      await this.app.troupe.assign(h, clip);
      h.setLanguage(available[i].language);
      h.t = 0;                                  // one clock: the point of the view
      h.setPlate(available[i].nativeName, available[i].languageName);
      entries.push({ humanoid: h, instruction: available[i], clip });
    }
    this.active = { kind: 'languages', sameClip: true, clip, entries, missing };
    this.app.refreshAnnotations();
    this.app.emit('compare', this.active);
    return this.active;
  }

  /**
   * One clip per language from a single category. Clocks are NOT synchronised
   * here — these are different takes of different lengths, and running them on
   * one clock would imply a correspondence that does not exist.
   */
  async languagesAcross(categoryName) {
    this.end();
    const d = this.app.dataset;
    const set = d.languageSet(categoryName);
    if (!set.length) return null;
    const list = this._borrow(set.length);
    this._place(list);
    const entries = [];
    for (let i = 0; i < list.length && i < set.length; i++) {
      const h = list[i];
      const { language, clip } = set[i];
      this._remember(h);
      await this.app.troupe.assign(h, clip);
      h.setLanguage(language);
      const ins = d.instruction(clip, language);
      h.setPlate(ins.nativeName, ins.languageName);
      entries.push({ humanoid: h, instruction: ins, clip });
    }
    const shown = new Set(entries.map((e) => e.instruction.language));
    this.active = {
      kind: 'languages',
      sameClip: false,
      category: categoryName,
      entries,
      missing: d.languages.filter((l) => !shown.has(l.id))
        .map((l) => ({ languageName: l.name, nativeName: l.nativeName })),
    };
    this.app.refreshAnnotations();
    this.app.emit('compare', this.active);
    return this.active;
  }

  /** Whichever language comparison this corpus can actually support. */
  async languagesBest(categoryName = null) {
    const multi = this.app.dataset.multilingualClip();
    return multi ? this.languages(multi) : this.languagesAcross(categoryName);
  }

  /**
   * Re-zero every clock. Meaningful when the row is one clip several ways;
   * across different takes it only aligns their starts, which is why the sheet
   * labels the control rather than implying a shared timeline.
   */
  sync() {
    for (const e of this.active?.entries || []) e.humanoid.t = 0;
  }

  end() {
    for (const h of this._borrowed) {
      h.restoreStage();
      h.hidePlate();
    }
    // Give every borrowed humanoid its own clip back, not just its own patch of
    // floor. Done after the stages so a failed reload cannot strand a humanoid
    // on the carpet.
    for (const [h, clip] of this._homeClips) {
      if (clip && h.clip !== clip) this.app.troupe.assign(h, clip);
    }
    this._homeClips.clear();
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
    // A narrow lens on a wide row. The camera has to stand far enough back to
    // hold five robots, and a wide field at that distance drags a neighbouring
    // bay's signage into the edge of frame; a longer lens crops the periphery
    // and leaves the core as the backdrop, which is what the shot is about.
    const fov = 34;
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
