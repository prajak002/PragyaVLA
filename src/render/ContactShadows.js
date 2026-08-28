/**
 * ContactShadows — the dark patch directly under each robot.
 *
 * A shadow-mapped directional light gives a cast shadow with a direction, which
 * is correct but does nothing for the contact itself: the small, very dark
 * region right where a sole meets the floor. That gradient is most of what
 * tells the eye an object is standing on something rather than hovering over
 * it, and without it 48 machined robots read as decals.
 *
 * One instanced quad per humanoid, one draw call for the troupe, no extra
 * geometry pass — which is the whole reason to do it this way rather than with
 * screen-space ambient occlusion.
 */
import {
  CanvasTexture, Color, DoubleSide, InstancedMesh, Matrix4, MeshBasicMaterial,
  NormalBlending, PlaneGeometry, Quaternion, SRGBColorSpace, Vector3,
} from 'three';

const FLAT = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);

function blobTexture(size = 128) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  // Tight, dark core with a long soft tail — a contact patch, not a drop shadow.
  g.addColorStop(0, 'rgba(0,0,0,0.62)');
  g.addColorStop(0.28, 'rgba(0,0,0,0.34)');
  g.addColorStop(0.60, 'rgba(0,0,0,0.11)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, size, size);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

export class ContactShadows {
  constructor(capacity) {
    this.capacity = capacity;
    this.mesh = new InstancedMesh(
      new PlaneGeometry(1, 1),
      new MeshBasicMaterial({
        map: blobTexture(), transparent: true, opacity: 0.72,
        depthWrite: false, blending: NormalBlending, color: 0x000000,
        side: DoubleSide,
      }),
      capacity);
    this.mesh.name = 'contact-shadows';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.count = 0;
    this._m = new Matrix4();
    this._p = new Vector3();
    this._s = new Vector3();
  }

  get object() { return this.mesh; }

  /**
   * @param {Humanoid[]} humanoids
   * Sized and darkened by how far the body is off the floor, so a jump lifts
   * and spreads its own contact patch rather than dragging a fixed disc around.
   */
  update(humanoids) {
    let n = 0;
    for (const h of humanoids) {
      if (n >= this.capacity) break;
      const contacts = h.instance.solver.contacts();
      if (!contacts.length) continue;
      // Midpoint of the two soles, and the lower one's height above the floor.
      const base = h.groundY || 0;
      let cx = 0, cz = 0, lift = Infinity;
      for (const c of contacts) {
        cx += c.point.x; cz += c.point.z;
        lift = Math.min(lift, Math.max(0, c.point.y - base));
      }
      cx /= contacts.length; cz /= contacts.length;

      const spread = 1.15 + lift * 2.2;          // airborne: wider and fainter
      const fade = Math.max(0.06, 1 - lift * 1.9);
      this._p.set(cx, (h.groundY || 0) + 0.016, cz);
      this._s.set(spread, spread * fade, spread);   // scale.y is unused on a flat quad
      this._m.compose(this._p, FLAT, this._s.set(spread, spread, 1));
      this.mesh.setMatrixAt(n, this._m);
      this.mesh.setColorAt(n, this._col || (this._col = new Color()));
      this.mesh.instanceColor.setXYZ(n, fade, fade, fade);
      n++;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
