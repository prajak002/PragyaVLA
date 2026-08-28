/**
 * InstancedField — 26 articulated G1s in 29 draw calls.
 *
 * Every humanoid is a clone of one URDF, so every humanoid's link N shares link
 * N's geometry and material with all the others. Drawn conventionally that is
 * 26 x 29 = 754 draw calls plus the same again for the shadow pass, and the
 * wide establishing shot — the one that has to sell the whole facility — was
 * the frame that could not hold 60.
 *
 * So the URDF trees stay, and keep doing what only they can do (joint limits,
 * forward kinematics, the link frames the ground solver and the skeleton
 * overlay read), but their meshes are hidden. Each frame their world matrices
 * are copied into one InstancedMesh per link. Nothing about the kinematics
 * changes; only how the triangles reach the GPU.
 *
 * The cost is per-robot frustum culling, which instancing gives up. That trade
 * is strongly positive here: the robots are small, numerous, and usually all
 * on screen at once in exactly the shot that was slowest.
 *
 * TWO LEVELS, PACKED. Distant robots draw from a decimated mesh set. Hiding an
 * instance by scaling it to zero is NOT enough — a degenerate triangle still
 * runs the vertex shader, so both levels were being processed for every robot
 * and the LOD made things worse, not better. Instead each level's instances are
 * packed into a contiguous prefix of its buffer every frame and `count` is set
 * to that prefix, so the GPU never sees the instances that are not drawn.
 */
import { Color, InstancedMesh, Matrix4, Object3D } from 'three';

const HIDDEN = new Matrix4().makeScale(0, 0, 0);

export class InstancedField {
  /**
   * @param {Mesh[]} template   full-resolution meshes of the prepared robot
   * @param {Mesh[]} templateLo the same links, decimated (may be null)
   * @param {number} capacity   how many humanoids this field can hold
   */
  constructor(template, templateLo, capacity) {
    this.capacity = capacity;
    this.count = 0;
    this.members = [];
    this.levels = [];

    const build = (tmpl, tag) => tmpl.map((m) => {
      const im = new InstancedMesh(m.geometry, m.material, capacity);
      im.castShadow = true;
      im.receiveShadow = true;
      // Instances are spread across the whole hall, so a single bounding sphere
      // would cover everything anyway; culling it as one object is wrong.
      im.frustumCulled = false;
      im.name = `field:${tag}:${m.name || 'link'}`;
      for (let i = 0; i < capacity; i++) im.setMatrixAt(i, HIDDEN);
      im.instanceMatrix.needsUpdate = true;
      return im;
    });

    this.slots = build(template, 'hi');
    this.slotsLo = templateLo ? build(templateLo, 'lo') : null;
    // Which level each instance is currently drawn at. Both sets share the
    // same transforms, so switching is a matrix write, not a rebuild.
    this.level = new Uint8Array(capacity);
    this.group = new Object3D();
    this.group.name = 'g1-field';
    this.group.add(...this.slots);
    if (this.slotsLo) this.group.add(...this.slotsLo);
    this._tint = new Color();
    this._white = new Color(1, 1, 1);
    // Per-robot tint, applied at the packed slot each frame. Allocated up front
    // so the instancing-colour shader variant never changes mid-session.
    this.tints = new Array(capacity).fill(null);
    for (const s of this.allSlots) {
      for (let i = 0; i < capacity; i++) s.setColorAt(i, this._white);
      s.instanceColor.needsUpdate = true;
    }
  }

  /** @param {number} index @param {boolean} hi draw at full resolution */
  setLevel(index, hi) {
    if (!this.slotsLo) return;
    this.level[index] = hi ? 0 : 1;
  }

  get allSlots() { return this.slotsLo ? [...this.slots, ...this.slotsLo] : this.slots; }

  /**
   * @param {Mesh[]} meshes the same ordered meshes, on one clone
   * @returns {number} the instance index
   */
  add(meshes) {
    if (meshes.length !== this.slots.length) {
      throw new Error(
        `InstancedField: clone has ${meshes.length} meshes, template has ${this.slots.length}`);
    }
    if (this.count >= this.capacity) throw new Error('InstancedField: over capacity');
    const index = this.count++;
    for (const m of meshes) m.visible = false;
    this.members.push(meshes);
    return index;
  }

  /**
   * Copy this frame's forward kinematics into the instance buffers, packing
   * each level into a contiguous prefix and setting its draw count to match.
   */
  update() {
    const lo = this.slotsLo;
    const nLinks = this.slots.length;
    let hiN = 0, loN = 0;

    for (let i = 0; i < this.members.length; i++) {
      const meshes = this.members[i];
      const useHi = !lo || this.level[i] === 0;
      const dst = useHi ? this.slots : lo;
      const at = useHi ? hiN++ : loN++;
      const tint = this.tints[i] || this._white;
      for (let k = 0; k < nLinks; k++) {
        dst[k].setMatrixAt(at, meshes[k].matrixWorld);
        dst[k].setColorAt(at, tint);
      }
    }

    for (const s of this.slots) {
      s.count = hiN;
      s.instanceMatrix.needsUpdate = true;
      s.instanceColor.needsUpdate = true;
    }
    if (lo) {
      for (const s of lo) {
        s.count = loN;
        s.instanceMatrix.needsUpdate = true;
        s.instanceColor.needsUpdate = true;
      }
    }
    this.drawn = { hi: hiN, lo: loN };
  }

  /**
   * Per-instance tint — how a selected humanoid is lifted out of the troupe.
   * Recorded against the ROBOT index; update() writes it at whatever packed
   * slot that robot lands in this frame.
   */
  setTint(index, hex) {
    this.tints[index] = hex === null ? null : new Color(hex);
  }

  clearTints() { this.tints.fill(null); }
}
