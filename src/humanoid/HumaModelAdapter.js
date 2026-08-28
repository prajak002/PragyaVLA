/**
 * HumaModelAdapter — SOMA Huma as a second embodiment.
 *
 * The corpus is retargeted to two bodies: the G1, and the SOMA body whose shape
 * parameters the CSV references (`soma_shapes/…npz`, `soma_uniform/…bvh`). A
 * renderable Huma model is not present in this workspace, so this adapter
 * reports itself unavailable and the comparison view says exactly that. It does
 * not fall back to a G1 wearing a different colour and call it a second
 * embodiment.
 *
 * The interface below is the whole contract. Supply a URDF or glTF at
 * public/robots/huma/ and implement `prepare()`/`instantiate()` against it, and
 * the same semantic action drives both bodies — no change anywhere else.
 */
import { HumanoidModel } from './HumanoidModel.js';

const ASSET_PATH = 'robots/huma/';

export class HumaModelAdapter extends HumanoidModel {
  constructor() {
    super();
    this._manifest = null;
    this._error = 'no renderable SOMA Huma asset at public/robots/huma/ — '
      + 'the corpus references SOMA shape parameters (soma_shapes/*.npz) and SOMA '
      + 'BVH, but carries no mesh or URDF for the body';
  }

  get id() { return 'soma-huma'; }
  get name() { return 'SOMA Huma'; }
  get spec() {
    return {
      dof: null,
      heightM: null,
      vendor: 'SOMA',
      licence: 'unknown — asset not present',
      source: 'soma_shapes/soma_base_fit_mhr_params.npz (referenced by the corpus)',
    };
  }
  get available() { return !!this._manifest; }
  get unavailableReason() { return this._manifest ? null : this._error; }

  async prepare() {
    try {
      const res = await fetch(`${ASSET_PATH}manifest.json`);
      if (res.ok) this._manifest = await res.json();
    } catch { /* absent, as expected */ }
    if (!this._manifest) throw new Error(this._error);
    return this;
  }

  instantiate() { throw new Error(this._error); }
}
