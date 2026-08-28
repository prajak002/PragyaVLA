/**
 * HumanoidModel — the embodiment interface.
 *
 * The point of this file is that NOTHING above it knows what a Unitree G1 is.
 * Language conditions an instruction; the instruction resolves to a semantic
 * action; the action selects a motion; the motion produces a Pose in joint
 * space. Only an adapter turns that pose into a particular machine:
 *
 *      LANGUAGE -> SEMANTIC ACTION -> MOTION -> POSE -> [adapter] -> G1 | HUMA
 *
 * Adding a humanoid means adding one file that implements this interface. It
 * means changing nothing in src/motion, src/vla or src/data.
 */
export class HumanoidModel {
  /** Stable id used in the UI and in humanoid records. */
  get id() { throw new Error('HumanoidModel.id not implemented'); }
  get name() { throw new Error('HumanoidModel.name not implemented'); }

  /** Manufacturer, DoF count, standing height — shown in the embodiment panel. */
  get spec() { return { dof: 0, heightM: 0, vendor: '', licence: '' }; }

  /** True once the underlying assets are in hand. */
  get available() { return false; }
  /** Why not, if not. Surfaced verbatim; never silently swapped for another model. */
  get unavailableReason() { return null; }

  /** Load shared assets once. Resolves when `available` is true, or throws. */
  async prepare() { throw new Error('HumanoidModel.prepare not implemented'); }

  /**
   * A new independent instance sharing the prepared geometry.
   * @returns {{root: Object3D, applyPose(pose): void, solver: object, dispose(): void}}
   */
  instantiate() { throw new Error('HumanoidModel.instantiate not implemented'); }
}

/** Registry so the UI can list embodiments, including ones not yet available. */
export class EmbodimentRegistry {
  constructor() { this.models = new Map(); }
  register(model) { this.models.set(model.id, model); return model; }
  get(id) { return this.models.get(id) || null; }
  list() { return [...this.models.values()]; }
  get primary() { return this.list().find((m) => m.available) || null; }
}
