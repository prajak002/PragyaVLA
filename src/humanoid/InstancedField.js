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
 * Instancing normally gives up per-robot frustum culling, because the whole
 * field is one object. That is given back here explicitly: each member is
 * tested against the camera frustum as a bounding sphere, and only the visible
 * ones are packed into the instance buffer. It changes no geometry — an
 * off-screen robot simply is not submitted — which matters now that every robot
 * draws the full 160k-triangle mesh at every distance.
 *
 * ONE MESH, EVERY DISTANCE. There was a two-level LOD here that swapped robots
 * beyond 16 m onto a decimated copy. It has been removed, for two reasons:
 *
 *   1. It was visibly wrong. The decimated set was produced by running
 *      SimplifyModifier over STL, which is triangle soup with no shared
 *      vertices; the weld-then-collapse pass tore thin features apart, and
 *      distant robots rendered as black shards instead of silhouettes.
 *   2. It bought nothing. Halving the triangle budget moved the frame rate by
 *      one frame per second — this scene is CPU-bound on forward kinematics,
 *      not on geometry. There was no bottleneck to relieve.
 *
 * Every robot now draws the manufacturer's mesh at every distance.
 */
import { Color, Frustum, InstancedMesh, Matrix4, Object3D, Sphere, Vector3 } from 'three';

const HIDDEN = new Matrix4().makeScale(0, 0, 0);

export class InstancedField {
  /**
   * @param {Mesh[]} template the prepared robot's meshes, in traversal order
   * @param {number} capacity how many humanoids this field can hold
   */
  constructor(template, capacity) {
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

    this.slots = build(template, 'g1');
    this.group = new Object3D();
    this.group.name = 'g1-field';
    this.group.add(...this.slots);
    this._tint = new Color();
    this._white = new Color(1, 1, 1);
    // Per-robot tint, applied at the packed slot each frame. Allocated up front
    // so the instancing-colour shader variant never changes mid-session.
    this.tints = new Array(capacity).fill(null);
    // Per-member world position + radius, for the frustum test.
    this.centres = Array.from({ length: capacity }, () => new Vector3());
    this._frustum = new Frustum();
    this._m = new Matrix4();
    this._sphere = new Sphere(new Vector3(), 1.35);   // a G1 plus its stride
    for (const s of this.allSlots) {
      for (let i = 0; i < capacity; i++) s.setColorAt(i, this._white);
      s.instanceColor.needsUpdate = true;
    }
  }

  get allSlots() { return this.slots; }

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
   * only the robots the camera can actually see into a contiguous prefix.
   *
   * @param {PerspectiveCamera} [camera] omit to submit everything
   */
  update(camera) {
    const nLinks = this.slots.length;
    const total = this.members.length;
    let frustum = null;
    if (camera) {
      camera.updateMatrixWorld();
      this._m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum = this._frustum.setFromProjectionMatrix(this._m);
    }

    let n = 0;
    for (let i = 0; i < total; i++) {
      if (frustum) {
        // The pelvis mesh is index 0 in traversal order; its world translation
        // is a good enough centre for a 1.35 m sphere around the machine.
        this._sphere.center.setFromMatrixPosition(this.members[i][0].matrixWorld);
        if (!frustum.intersectsSphere(this._sphere)) continue;
      }
      const meshes = this.members[i];
      const tint = this.tints[i] || this._white;
      for (let k = 0; k < nLinks; k++) {
        this.slots[k].setMatrixAt(n, meshes[k].matrixWorld);
        this.slots[k].setColorAt(n, tint);
      }
      n++;
    }

    for (const s of this.slots) {
      s.count = n;
      s.instanceMatrix.needsUpdate = true;
      s.instanceColor.needsUpdate = true;
    }
    this.drawn = { visible: n, total };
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
