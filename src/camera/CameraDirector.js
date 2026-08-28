/**
 * CameraDirector — the camera is how this thing is read, so it is a system, not
 * an afterthought.
 *
 * Three behaviours, in priority order:
 *   TRANSITION  a timed dolly between two framings. Position, target and FOV
 *               all interpolate, with an arc so the camera rises over the fence
 *               instead of shearing through it. Never a cut.
 *   FOLLOW      a spring-damped chase on a moving humanoid, with lead so it
 *               anticipates rather than trails.
 *   FREE        the user's own orbit / pan / zoom.
 *
 * Any user input during a transition cancels it: the camera is never fighting
 * the person holding it.
 */
import { Vector3, MathUtils } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { easeInOutCubic, easeInOutQuart, springStep } from './easing.js';

const EASINGS = { cubic: easeInOutCubic, quart: easeInOutQuart };

export class CameraDirector {
  constructor(camera, domElement, layout) {
    this.camera = camera;
    this.layout = layout;
    this.controls = new OrbitControls(camera, domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.065;
    this.controls.maxPolarAngle = Math.PI * 0.495;   // never under the floor
    this.controls.minDistance = 1.2;
    this.controls.maxDistance = 120;
    // Screen-space panning: right-drag slides the view across the floor plane
    // instead of climbing the orbit sphere, which is the motion you want when
    // moving from one bay to the next.
    this.controls.screenSpacePanning = true;
    this.controls.panSpeed = 1.15;
    this.controls.rotateSpeed = 0.85;
    // Zoom toward the pointer, so the wheel doubles as "go over there".
    this.controls.zoomToCursor = true;
    this.controls.zoomSpeed = 1.1;
    // Left = orbit, right/two-finger = pan, middle = dolly. Touch: one finger
    // rotates, two pan and pinch.
    this.controls.mouseButtons = { LEFT: 0, MIDDLE: 1, RIGHT: 2 };

    this.mode = 'free';
    this.transition = null;
    this.follow = null;
    this._v = new Vector3();
    this._targetVel = new Vector3();
    this._posVel = new Vector3();
    this.presets = this._buildPresets(layout);
    // Idle parallax. A perfectly static camera makes a rendered room look like
    // a photograph; a slow, sub-degree drift keeps the depth alive without ever
    // reading as movement. It runs only in free mode, only while the user is
    // not touching anything, and is applied as a temporary offset so it never
    // accumulates into the real camera position.
    this.parallax = { on: true, t: 0, amp: 1, idle: 0, off: new Vector3() };

    // Any hand on the controls wins.
    const cancel = () => {
      this.parallax.idle = 0;
      if (this.transition) this._endTransition(true);
      this.follow = null;
      this.orbit = null;
      this.controls.enabled = true;
      this.mode = 'free';
      this.onUserTakeover?.();
    };
    domElement.addEventListener('pointerdown', cancel);
    domElement.addEventListener('wheel', cancel, { passive: true });
    domElement.addEventListener('pointermove', () => { this.parallax.idle = 0; });
  }

  _buildPresets(layout) {
    const p = {};
    const put = (key, pos, tgt, fov = 42, label = key) => {
      p[key] = { key, label, position: new Vector3(...pos), target: new Vector3(...tgt), fov };
    };
    const R = layout.ringRadius;

    // The opening frame is from above and behind: high enough to read the ring
    // of five platforms and the strand at once, angled enough to still be a
    // view into a room rather than a plan.
    put('GLOBAL_OVERVIEW', [0, 22, 55], [0, 2.6, 0], 46, 'Overview');
    put('TOP', [0, 25, 20], [0, 2.0, 0], 54, 'From above');
    put('ARENA', [0, 9.5, 30], [0, 2.8, 0], 46, 'Arena');
    put('STRAND', [8.0, 7.2, 15.0], [0, 5.0, 0], 42, 'VLA strand');
    put('CARPET', [0, 24, 0.01], [0, 0.2, 0], 52, 'PRAGYA carpet');
    put('LOW', [0, 1.7, 38], [0, 1.3, 10], 50, 'Floor level');

    // One per language platform, standing off it on the arena side.
    for (const c of layout.columns) {
      const near = c.center.clone().multiplyScalar(0.52);
      put(`LANG_${c.id.toUpperCase()}`,
        [near.x, 6.2, near.z],
        [c.center.x, 1.4, c.center.z], 42, c.name);
      const low = c.center.clone().multiplyScalar(0.72);
      put(`LANG_${c.id.toUpperCase()}_LOW`,
        [low.x, 1.9, low.z],
        [c.center.x, 1.15, c.center.z], 50, `${c.name} · floor`);
    }
    return p;
  }

  preset(key) { return this.presets[key] || null; }

  /** Frame a humanoid: a three-quarter view at chest height, from its open side. */
  /**
   * @param {Humanoid} h
   * @param {{panelSide?: boolean}} [opts] offset the frame to make room for the
   *   in-world readout. Only when that overlay is actually on — it is off by
   *   default now, and the offset left the subject jammed against the open
   *   sheet with nowhere for its callouts to go.
   */
  humanoidFraming(h, { distance = 3.6, height = 1.28, azimuth = 0.95, bias = 0.0 } = {}) {
    const pos = h.root.position;
    const a = -h.root.rotation.y + azimuth;
    // The subject is pushed to the RIGHT of frame, which leaves the left third
    // clear for its callouts. Centring it meant the cards had nowhere to sit
    // except on top of the machine, or exiled to a gutter with no visible
    // connection to it.
    const px = -Math.sin(a) * bias, pz = Math.cos(a) * bias;
    const base = h.groundY || 0;
    // Aimed high enough that the selection pin and the top callout stay in
    // frame: aiming at mid-torso pushed both off the top edge.
    const eye = new Vector3(pos.x + Math.cos(a) * distance, base + h.instance.height * 0.95,
      pos.z + Math.sin(a) * distance);
    return {
      position: eye,
      target: new Vector3(pos.x + px, base + h.instance.height * 0.82, pos.z + pz),
      fov: 40,
    };
  }

  /**
   * Dolly to a framing.
   * @param {{position:Vector3,target:Vector3,fov?:number}} to
   */
  flyTo(to, { duration = 2.4, easing = 'cubic', arc = null, onDone = null } = {}) {
    this.orbit = null;
    const from = {
      position: this.camera.position.clone(),
      target: this.controls.target.clone(),
      fov: this.camera.fov,
    };
    const dist = from.position.distanceTo(to.position);
    this.transition = {
      from,
      to: { position: to.position.clone(), target: to.target.clone(), fov: to.fov ?? this.camera.fov },
      t: 0,
      // Long moves take longer, but never so long the viewer waits.
      duration: duration ?? MathUtils.clamp(dist / 22, 1.2, 4.2),
      ease: EASINGS[easing] || easeInOutCubic,
      // Rise over the obstacles between here and there rather than through them.
      arc: arc ?? Math.min(9, dist * 0.11),
      onDone,
    };
    this.follow = null;
    this.mode = 'transition';
    this.controls.enabled = false;
    return this;
  }

  flyToPreset(key, opts) {
    const p = this.preset(key);
    if (!p) return this;
    return this.flyTo(p, opts);
  }

  /**
   * Slow orbit about a point — the tour's resting state, and how a comparison
   * row is read. Held at a fixed radius and height so the move is legible.
   */
  orbitAround(target, { radius = 14, height = 4.5, speed = 0.06, fov = 42, from = null } = {}) {
    this.transition = null;
    this.follow = null;
    this.controls.enabled = false;
    this.mode = 'orbit';
    const start = from ?? Math.atan2(this.camera.position.z - target.z, this.camera.position.x - target.x);
    this.orbit = { target: target.clone(), radius, height, speed, angle: start };
    if (Math.abs(this.camera.fov - fov) > 1e-4) {
      this.camera.fov = fov; this.camera.updateProjectionMatrix();
    }
    return this;
  }

  /** Chase a humanoid without bolting the camera to it. */
  followHumanoid(h, { distance = 4.4, height = 1.9, azimuth = 2.2, lead = 0.55 } = {}) {
    this.transition = null;
    this.controls.enabled = false;
    this.orbit = null;
    this.mode = 'follow';
    this.follow = { h, distance, height, azimuth, lead, last: h.root.position.clone(), vel: new Vector3() };
    return this;
  }

  release() {
    this.follow = null;
    this.transition = null;
    this.orbit = null;
    this.mode = 'free';
    this.controls.enabled = true;
  }

  _endTransition(cancelled) {
    const done = this.transition?.onDone;
    this.transition = null;
    this.mode = 'free';
    this.controls.enabled = true;
    this.controls.update();
    if (!cancelled && done) done();
  }

  update(dt) {
    if (this.transition) {
      const tr = this.transition;
      tr.t = Math.min(1, tr.t + dt / tr.duration);
      const k = tr.ease(tr.t);
      this.camera.position.lerpVectors(tr.from.position, tr.to.position, k);
      // The arc: a half-sine lift that peaks mid-move.
      this.camera.position.y += Math.sin(Math.PI * k) * tr.arc;
      this.controls.target.lerpVectors(tr.from.target, tr.to.target, k);
      const fov = tr.from.fov + (tr.to.fov - tr.from.fov) * k;
      if (Math.abs(this.camera.fov - fov) > 1e-4) {
        this.camera.fov = fov;
        this.camera.updateProjectionMatrix();
      }
      this.camera.lookAt(this.controls.target);
      if (tr.t >= 1) this._endTransition(false);
      return;
    }

    if (this.orbit) {
      const o = this.orbit;
      o.angle += dt * o.speed;
      this.camera.position.set(
        o.target.x + Math.cos(o.angle) * o.radius,
        o.target.y + o.height,
        o.target.z + Math.sin(o.angle) * o.radius);
      this.controls.target.copy(o.target);
      this.camera.lookAt(o.target);
      return;
    }

    if (this.follow) {
      const f = this.follow;
      const p = f.h.root.position;
      // Where it is GOING, so the camera arrives with it.
      const v = this._v.copy(p).sub(f.last).multiplyScalar(1 / Math.max(dt, 1e-4));
      f.last.copy(p);
      f.vel.lerp(v, 0.18);
      const ahead = this._v.copy(f.vel).multiplyScalar(f.lead);
      const a = -f.h.root.rotation.y + f.azimuth;
      const base = f.h.groundY || 0;
      // Same off-centre bias as the static framing, so the callouts keep the
      // left third of frame to themselves while the camera tracks.
      const bias = 0.0;
      const bx = -Math.sin(a) * bias, bz = Math.cos(a) * bias;
      const want = new Vector3(
        p.x + ahead.x + Math.cos(a) * f.distance,
        base + f.height,
        p.z + ahead.z + Math.sin(a) * f.distance);
      const look = new Vector3(
        p.x + ahead.x * 0.5 + bx,
        base + f.h.instance.height * 0.82,
        p.z + ahead.z * 0.5 + bz);

      for (const axis of ['x', 'y', 'z']) {
        const [np, nv] = springStep(this.camera.position[axis], want[axis], this._posVel[axis], dt, 0.42);
        this.camera.position[axis] = np; this._posVel[axis] = nv;
        const [nt, ntv] = springStep(this.controls.target[axis], look[axis], this._targetVel[axis], dt, 0.30);
        this.controls.target[axis] = nt; this._targetVel[axis] = ntv;
      }
      this.camera.lookAt(this.controls.target);
      return;
    }

    this.controls.update();
    this._parallax(dt);
  }

  /**
   * Applied and removed each frame around controls.update(), so the drift is
   * purely a viewing offset — the orbit state, and anything that reads the
   * camera position, sees the un-drifted value.
   */
  _parallax(dt) {
    const p = this.parallax;
    // Undo last frame's offset before anything else looks at the camera.
    this.camera.position.sub(p.off);
    if (!p.on || this.mode !== 'free') { p.off.set(0, 0, 0); return; }

    p.idle += dt;
    p.t += dt;
    // Two seconds of stillness before it starts, then eased in over two more.
    const gate = Math.max(0, Math.min(1, (p.idle - 2) / 2));
    if (gate <= 0) { p.off.set(0, 0, 0); return; }

    // Amplitude scales with viewing distance, so it is always the same angular
    // sweep whether you are across the hall or beside one robot.
    const dist = this.camera.position.distanceTo(this.controls.target);
    const a = Math.min(0.55, dist * 0.006) * gate * p.amp;
    p.off.set(
      Math.sin(p.t * 0.21) * a,
      Math.sin(p.t * 0.13 + 1.2) * a * 0.45,
      Math.cos(p.t * 0.17 + 0.6) * a);
    this.camera.position.add(p.off);
    this.camera.lookAt(this.controls.target);
  }
}
