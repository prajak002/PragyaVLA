/**
 * GroundContactSolver — keeps the G1's soles on the floor, from forward
 * kinematics rather than from a guessed root height.
 *
 * Whatever produces the pose (synthesis now, a real joint stream later) only
 * ever states joint angles. Where the pelvis has to sit for the feet to touch
 * is a consequence of the manufacturer's link lengths, so it is computed, not
 * authored: each frame the solver transforms a sole reference point on each
 * ankle_roll link into world space and drops (or lifts) the root so the LOWER
 * of the two rests on the floor plane.
 *
 * Two modes:
 *   contact   — the lower sole is placed exactly on the floor.
 *   ballistic — the pose is airborne; the lower sole is placed at `lift` above
 *               the floor, and never allowed to sink below it.
 *
 * This is why nothing in the scene floats and nothing sinks, including poses
 * the synthesiser has never seen.
 */
import { Box3, Vector3 } from 'three';

const FOOT_LINKS = ['left_ankle_roll_link', 'right_ankle_roll_link'];

export class GroundContactSolver {
  /** @param {object} robot the URDFRobot returned by the loader */
  constructor(robot) {
    this.feet = [];
    const box = new Box3(), v = new Vector3();
    for (const name of FOOT_LINKS) {
      const link = robot.links?.[name];
      if (!link) throw new Error(`GroundContactSolver: link ${name} not in URDF`);
      // Sole point in the LINK's own frame (URDF links are Z-up, so the sole is
      // the minimum Z of the link's visual geometry).
      box.makeEmpty();
      link.traverse((o) => { if (o.isMesh) { o.geometry.computeBoundingBox(); box.expandByPoint(v.copy(o.geometry.boundingBox.min).applyMatrix4(o.matrix)); box.expandByPoint(v.copy(o.geometry.boundingBox.max).applyMatrix4(o.matrix)); } });
      const sole = box.isEmpty()
        ? new Vector3()
        : new Vector3((box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2, box.min.z);
      this.feet.push({ name, link, sole, world: new Vector3() });
    }
    this._contactY = 0;
    this._grounded = null;
  }

  /**
   * @param {Object3D} root the group whose Y is the robot's world height
   * @param {number} floorY world height of the surface under this humanoid
   * @param {'contact'|'ballistic'} mode
   * @param {number} lift clearance above `floorY` when ballistic
   * @returns {number} the applied root Y
   */
  solve(root, floorY = 0, mode = 'contact', lift = 0) {
    root.updateWorldMatrix(true, true);
    let lowest = Infinity, which = null;
    for (const f of this.feet) {
      f.world.copy(f.sole).applyMatrix4(f.link.matrixWorld);
      if (f.world.y < lowest) { lowest = f.world.y; which = f; }
    }
    const target = mode === 'ballistic' ? floorY + Math.max(0, lift) : floorY;
    root.position.y += target - lowest;
    this._contactY = target;
    this._grounded = mode === 'ballistic' && lift > 1e-3 ? null : which;
    root.updateWorldMatrix(true, true);
    return root.position.y;
  }

  /** World-space sole points — used by the foot-contact overlay. */
  contacts() {
    return this.feet.map((f) => ({
      name: f.name,
      point: f.world,
      grounded: f === this._grounded,
    }));
  }
}
