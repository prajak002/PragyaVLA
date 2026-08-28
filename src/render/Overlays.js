/**
 * Overlays — what you see once you look closely at one humanoid.
 *
 * All of it is measured off the live robot rather than off the pose: the
 * skeleton is drawn between the URDF's own link frames, the contacts are the
 * ground solver's actual sole points, the trajectories are sampled world
 * positions. If the retargeting is wrong, these show it, which is the point.
 *
 * Which overlays a clip gets depends on its package, because a locomotion take
 * and a manipulation take are read through different things (§ per-category
 * visualisation): a walk wants its path and foot contacts, a manipulation wants
 * its hand trajectory and the prop it was recorded against.
 */
import {
  BufferAttribute, BufferGeometry, Group, Line, LineBasicMaterial, LineSegments,
  Mesh, MeshBasicMaterial, Points, PointsMaterial, RingGeometry, SphereGeometry,
  Vector3, DoubleSide,
} from 'three';
import { Surface, frame, field, pill, rule, MONO } from './Surface.js';

const ACCENT = 0x5fd0c4;
const WARM = 0xe0a44f;

/** Overlay set per package — the corpus's own packages, not invented ones. */
export const OVERLAY_PROFILES = {
  Locomotion: { skeleton: true, rootPath: true, contacts: true, velocity: true, hands: false },
  Dances: { skeleton: true, rootPath: true, contacts: false, velocity: false, hands: true },
  Interactions: { skeleton: true, rootPath: false, contacts: true, velocity: false, hands: true },
  Communication: { skeleton: true, rootPath: false, contacts: false, velocity: false, hands: true },
  Sport: { skeleton: true, rootPath: true, contacts: true, velocity: true, hands: true },
  Gaming: { skeleton: true, rootPath: true, contacts: true, velocity: false, hands: true },
  Everyday: { skeleton: true, rootPath: false, contacts: true, velocity: false, hands: true },
  Other: { skeleton: true, rootPath: true, contacts: true, velocity: false, hands: false },
};
const DEFAULT_PROFILE = OVERLAY_PROFILES.Other;

const MAX_TRAIL = 300;

export class Overlays {
  constructor() {
    this.group = new Group();
    this.group.name = 'overlays';
    this.humanoid = null;
    this.profile = { ...DEFAULT_PROFILE };
    // The in-world panel is OFF by default. It said the same thing as the
    // execution panel and the callouts, in lower-fidelity canvas type, and it
    // occupied the clearest space beside the subject — which is the space the
    // annotation layer needs. Still available under Inspect -> overlays.
    this.flags = { skeleton: true, rootPath: true, contacts: true, hands: true, panel: false };
    this._v = new Vector3();
    this._a = new Vector3();
    this._b = new Vector3();
    this._build();
  }

  _build() {
    // Selection ring on the floor.
    this.ring = new Mesh(new RingGeometry(0.62, 0.74, 64), new MeshBasicMaterial({
      color: ACCENT, transparent: true, opacity: 0.85, side: DoubleSide, depthWrite: false,
    }));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.renderOrder = 2;
    this.group.add(this.ring);

    this.ring2 = new Mesh(new RingGeometry(0.98, 1.02, 64), new MeshBasicMaterial({
      color: ACCENT, transparent: true, opacity: 0.32, side: DoubleSide, depthWrite: false,
    }));
    this.ring2.rotation.x = -Math.PI / 2;
    this.group.add(this.ring2);

    // Skeleton: segments between link frames, plus a dot at every joint.
    this.skelGeo = new BufferGeometry();
    this.skelGeo.setAttribute('position', new BufferAttribute(new Float32Array(64 * 6), 3));
    this.skeleton = new LineSegments(this.skelGeo, new LineBasicMaterial({
      color: ACCENT, transparent: true, opacity: 0.95, depthTest: false,
    }));
    this.skeleton.renderOrder = 6;
    this.group.add(this.skeleton);

    this.jointGeo = new BufferGeometry();
    this.jointGeo.setAttribute('position', new BufferAttribute(new Float32Array(64 * 3), 3));
    this.joints = new Points(this.jointGeo, new PointsMaterial({
      color: 0xffffff, size: 6, sizeAttenuation: false, transparent: true,
      opacity: 0.9, depthTest: false,
    }));
    this.joints.renderOrder = 7;
    this.group.add(this.joints);

    // Root trajectory.
    this.pathGeo = new BufferGeometry();
    this.pathGeo.setAttribute('position', new BufferAttribute(new Float32Array(MAX_TRAIL * 3), 3));
    this.path = new Line(this.pathGeo, new LineBasicMaterial({
      color: ACCENT, transparent: true, opacity: 0.55,
    }));
    this.path.frustumCulled = false;
    this.group.add(this.path);

    // Hand trajectories, one per side.
    this.hands = ['left', 'right'].map((side) => {
      const geo = new BufferGeometry();
      geo.setAttribute('position', new BufferAttribute(new Float32Array(MAX_TRAIL * 3), 3));
      const line = new Line(geo, new LineBasicMaterial({
        color: side === 'left' ? 0x7ea6e0 : WARM, transparent: true, opacity: 0.7,
      }));
      line.frustumCulled = false;
      this.group.add(line);
      return { side, geo, line, buf: [], link: `${side}_wrist_roll_rubber_hand` };
    });

    // Foot contact markers.
    this.contacts = [0, 1].map(() => {
      const m = new Mesh(new SphereGeometry(0.055, 12, 10), new MeshBasicMaterial({
        color: WARM, transparent: true, opacity: 0.9, depthTest: false,
      }));
      m.renderOrder = 8;
      this.group.add(m);
      return m;
    });
    this.contactRings = [0, 1].map(() => {
      const m = new Mesh(new RingGeometry(0.11, 0.15, 28), new MeshBasicMaterial({
        color: WARM, transparent: true, opacity: 0.6, side: DoubleSide, depthWrite: false,
      }));
      m.rotation.x = -Math.PI / 2;
      m.renderOrder = 3;
      this.group.add(m);
      return m;
    });

    // Velocity / facing vector.
    this.facingGeo = new BufferGeometry();
    this.facingGeo.setAttribute('position', new BufferAttribute(new Float32Array(6), 3));
    this.facing = new Line(this.facingGeo, new LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5 }));
    this.group.add(this.facing);

    // SELECTION PIN. A ring on the floor is not enough to find one robot among
    // a hundred: it is a metre wide, at ankle height, and behind whatever is in
    // front of it. A vertical stem with a labelled head, drawn on top of the
    // scene, is findable at any distance and from any angle.
    this.pinGeo = new BufferGeometry();
    this.pinGeo.setAttribute('position', new BufferAttribute(new Float32Array(6), 3));
    this.pin = new Line(this.pinGeo, new LineBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.85, depthTest: false,
    }));
    this.pin.renderOrder = 10;
    this.pin.frustumCulled = false;
    this.group.add(this.pin);

    this.pinHead = new Mesh(new SphereGeometry(0.055, 14, 12), new MeshBasicMaterial({
      color: ACCENT, depthTest: false,
    }));
    this.pinHead.renderOrder = 11;
    this.group.add(this.pinHead);

    this.pinLabel = new Surface(1.15, 0.30, { ppm: 460 });
    this.pinLabel.mesh.material.depthTest = false;
    this.pinLabel.group.renderOrder = 12;
    this.group.add(this.pinLabel.group);

    // The spatial readout that follows the selected humanoid.
    // Sized to sit BESIDE a 1.32 m robot in a close-up, not to replace it.
    this.panel = new Surface(1.02, 0.90, { ppm: 620, backing: true });
    this.panel.group.renderOrder = 9;
    this.group.add(this.panel.group);

    this.setVisible(false);
  }

  setVisible(v) {
    for (const o of [this.ring, this.ring2, this.skeleton, this.joints, this.path,
      this.facing, this.pin, this.pinHead, ...this.contacts, ...this.contactRings,
      ...this.hands.map((h) => h.line)]) {
      o.visible = v;
    }
    this.pinLabel.group.visible = v;
    this.panel.group.visible = v;
    this._on = v;
  }

  attach(humanoid) {
    this.humanoid = humanoid;
    this.pinLabel.draw((ctx, w, h) => {
      ctx.fillStyle = 'rgba(6,10,14,0.94)';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#5fd0c4';
      ctx.fillRect(0, h - 3, w, 3);
      ctx.textAlign = 'center';
      ctx.font = `700 ${h * 0.46}px ${MONO}`;
      ctx.letterSpacing = `${h * 0.06}px`;
      ctx.fillStyle = '#eaf6f4';
      ctx.fillText(humanoid.id, w / 2, h * 0.52);
      ctx.letterSpacing = '0px';
      ctx.font = `500 ${h * 0.20}px ${MONO}`;
      ctx.fillStyle = 'rgba(150,200,196,0.9)';
      ctx.fillText('SELECTED', w / 2, h * 0.84);
    });
    this.profile = OVERLAY_PROFILES[humanoid.clip?.package] || DEFAULT_PROFILE;
    for (const h of this.hands) h.buf.length = 0;
    this._pairs = this._skeletonPairs(humanoid.instance.robot);
    this.setVisible(true);
  }

  clearSelection() {
    this.humanoid = null;
    this.setVisible(false);
  }

  setFlag(name, value) {
    this.flags[name] = value;
  }

  /** Parent-link -> child-link segments, taken from the URDF's own tree. */
  _skeletonPairs(robot) {
    const pairs = [];
    robot.traverse((o) => {
      if (!o.isURDFLink) return;
      let p = o.parent;
      while (p && !p.isURDFLink) p = p.parent;
      if (p) pairs.push([p, o]);
    });
    return pairs;
  }

  /** Content is supplied by the caller so Overlays stays free of app state. */
  drawPanel(lines) {
    this.panel.draw((ctx, w, h) => {
      ctx.fillStyle = 'rgba(6,10,14,0.90)';
      ctx.fillRect(0, 0, w, h);
      frame(ctx, w, h, { accent: '#5fd0c4', title: lines.title, tag: lines.tag });
      let y = 104;
      for (const row of lines.rows) {
        if (row.rule) { rule(ctx, 22, y - 12, w - 44); continue; }
        if (row.pill) { pill(ctx, 22, y, row.pill, { color: row.color || '#5fd0c4', size: 15 }); y += 40; continue; }
        y = field(ctx, 22, y, w - 44, row.k, row.v, {
          valueSize: row.big ? 26 : 21, keySize: 12, gap: 24,
          mono: row.mono, maxLines: row.maxLines || 2,
          valueColor: row.color || '#e9f1f6',
        });
      }
    });
  }

  update(dt, camera) {
    const h = this.humanoid;
    if (!h || !this._on) return;
    const p = h.root.position;

    this.ring.position.set(p.x, 0.02, p.z);
    this.ring2.position.set(p.x, 0.02, p.z);
    this.ring2.rotation.z += dt * 0.4;

    // ---- skeleton --------------------------------------------------------
    const wantSkel = this.flags.skeleton && this.profile.skeleton;
    this.skeleton.visible = wantSkel;
    this.joints.visible = wantSkel;
    if (wantSkel) {
      const seg = this.skelGeo.attributes.position;
      const jt = this.jointGeo.attributes.position;
      let i = 0, j = 0;
      for (const [a, b] of this._pairs) {
        if (i + 6 > seg.array.length) break;
        this._a.setFromMatrixPosition(a.matrixWorld);
        this._b.setFromMatrixPosition(b.matrixWorld);
        seg.array[i++] = this._a.x; seg.array[i++] = this._a.y; seg.array[i++] = this._a.z;
        seg.array[i++] = this._b.x; seg.array[i++] = this._b.y; seg.array[i++] = this._b.z;
        if (j + 3 <= jt.array.length) {
          jt.array[j++] = this._b.x; jt.array[j++] = this._b.y; jt.array[j++] = this._b.z;
        }
      }
      this.skelGeo.setDrawRange(0, i / 3);
      this.jointGeo.setDrawRange(0, j / 3);
      seg.needsUpdate = true; jt.needsUpdate = true;
    }

    // ---- root path -------------------------------------------------------
    const wantPath = this.flags.rootPath && this.profile.rootPath && h.trail.length >= 6;
    this.path.visible = wantPath;
    if (wantPath) {
      const arr = this.pathGeo.attributes.position.array;
      const n = Math.min(h.trail.length / 3, MAX_TRAIL);
      const off = h.trail.length - n * 3;
      arr.set(h.trail.slice(off), 0);
      this.pathGeo.setDrawRange(0, n);
      this.pathGeo.attributes.position.needsUpdate = true;
    }

    // ---- hand paths ------------------------------------------------------
    const wantHands = this.flags.hands && this.profile.hands;
    for (const hd of this.hands) {
      hd.line.visible = wantHands;
      if (!wantHands) continue;
      const pos = h.linkPosition(hd.link, this._v);
      if (!pos) { hd.line.visible = false; continue; }
      hd.buf.push(pos.x, pos.y, pos.z);
      if (hd.buf.length > MAX_TRAIL * 3) hd.buf.splice(0, 3);
      const arr = hd.geo.attributes.position.array;
      arr.set(hd.buf, 0);
      hd.geo.setDrawRange(0, hd.buf.length / 3);
      hd.geo.attributes.position.needsUpdate = true;
    }

    // ---- contacts --------------------------------------------------------
    const wantContacts = this.flags.contacts && this.profile.contacts;
    const cs = h.contacts();
    this.contacts.forEach((m, i) => {
      const c = cs[i];
      m.visible = wantContacts && !!c;
      this.contactRings[i].visible = m.visible;
      if (!c) return;
      m.position.copy(c.point);
      m.material.color.setHex(c.grounded ? WARM : 0x6a7a86);
      m.material.opacity = c.grounded ? 0.95 : 0.35;
      this.contactRings[i].position.set(c.point.x, 0.015, c.point.z);
      this.contactRings[i].material.opacity = c.grounded ? 0.65 : 0.18;
    });

    // ---- facing ----------------------------------------------------------
    const wantFacing = this.profile.velocity && this.flags.rootPath;
    this.facing.visible = wantFacing;
    if (wantFacing) {
      const a = this.facingGeo.attributes.position.array;
      const dir = -h.root.rotation.y;
      a[0] = p.x; a[1] = 0.03; a[2] = p.z;
      a[3] = p.x + Math.cos(dir) * 1.5; a[4] = 0.03; a[5] = p.z + Math.sin(dir) * 1.5;
      this.facingGeo.attributes.position.needsUpdate = true;
    }

    // ---- selection pin ---------------------------------------------------
    const top = p.y + h.instance.height + 0.12;
    const a = this.pinGeo.attributes.position.array;
    a[0] = p.x; a[1] = p.y + h.instance.height * 0.55; a[2] = p.z;
    a[3] = p.x; a[4] = top + 0.32; a[5] = p.z;
    this.pinGeo.attributes.position.needsUpdate = true;
    this.pinHead.position.set(p.x, top + 0.32, p.z);
    // The head and its label hold a constant apparent size, so the pin is as
    // findable from across the hall as it is from two metres away.
    const camD = this._v.copy(camera.position).distanceTo(p);
    const k = Math.max(0.8, camD * 0.05);
    this.pinHead.scale.setScalar(k);
    this.pinLabel.group.position.set(p.x, top + 0.32 + 0.22 * k, p.z);
    this.pinLabel.group.scale.setScalar(k);
    this.pinLabel.group.rotation.set(0,
      Math.atan2(camera.position.x - p.x, camera.position.z - p.z), 0);

    // ---- panel -----------------------------------------------------------
    this.panel.group.visible = this.flags.panel;
    if (this.flags.panel) {
      // Beside the robot at chest height, always square to the viewer.
      this.panel.group.position.set(p.x, 1.12, p.z);
      const away = this._v.copy(camera.position).sub(p).setY(0).normalize();
      const side = this._a.set(-away.z, 0, away.x).multiplyScalar(1.36);
      this.panel.group.position.add(side).add(this._b.copy(away).multiplyScalar(0.18));
      this.panel.group.lookAt(camera.position);
    }
  }
}
