/**
 * Humanoid — one robot on the floor: an embodiment instance, a clip, a language
 * and its own small patch of the zone to work on.
 *
 * The per-frame chain is deliberately one-directional and identical for every
 * motion source:
 *
 *   motion.sample(t) -> Pose -> adapter.applyPose -> stage placement
 *                            -> GroundContactSolver -> world
 *
 * The solver runs LAST and owns the root height, which is why a synthesised
 * pose, a retargeted BVH and a recorded G1 stream all stand on the same floor.
 */
import { CylinderGeometry, Mesh, MeshBasicMaterial, Vector3 } from 'three';
import { Surface, MONO, FONT } from '../render/Surface.js';
import { makePose } from '../motion/Pose.js';
import { PROVENANCE } from '../motion/MotionLibrary.js';
import { PLAYBACK_FPS } from '../data/Dataset.js';

const TAU = Math.PI * 2;

export class Humanoid {
  constructor({ id, index, zone, stage, instance, dataset, language }) {
    this.id = id;
    this.index = index;
    this.zone = zone;
    this.stage = stage;
    this.instance = instance;
    this.dataset = dataset;
    this.language = language;

    this.root = instance.root;
    this.root.name = `humanoid:${id}`;
    this.pose = makePose();
    this.t = 0;
    this.rate = 1;
    this.playing = true;
    this.motion = null;
    this.clip = null;
    this.selected = false;

    // Picking proxy: one cylinder instead of 29 meshes per robot per click.
    const proxy = new Mesh(
      new CylinderGeometry(0.48, 0.52, instance.height, 8),
      new MeshBasicMaterial({ visible: false }));
    proxy.position.y = instance.height / 2;
    proxy.name = `pick:${id}`;
    proxy.userData.humanoid = this;
    this.root.add(proxy);
    this.proxy = proxy;

    this._precomputePath();

    /** Height of the surface this humanoid stands on — a platform, not the hall floor. */
    this.groundY = stage.groundY ?? 0;

    // Root trajectory, world space, for the path overlay.
    this.trail = [];
    this.trailMax = 260;
    this._trailAcc = 0;
    this._v = new Vector3();
  }

  /**
   * The stage path is an ellipse re-framed so that the humanoid's start point
   * is the origin and its start tangent is the stage heading. A clip that does
   * not translate simply never leaves that origin.
   */
  _precomputePath() {
    const a = this.stage.pathWidth, b = this.stage.pathLength * 0.5;
    this.pathA = a; this.pathB = b;
    // Ramanujan's approximation — good to ~1e-5 for these eccentricities.
    this.perimeter = Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
    this.u0 = this.stage.phase * TAU;
    this.p0 = { x: a * Math.cos(this.u0), z: b * Math.sin(this.u0) };
    this.t0 = Math.atan2(b * Math.cos(this.u0), -a * Math.sin(this.u0));
  }

  _pathAt(travel) {
    const u = this.u0 + (travel / this.perimeter) * TAU;
    const ex = this.pathA * Math.cos(u) - this.p0.x;
    const ez = this.pathB * Math.sin(u) - this.p0.z;
    // Rotate into the stage frame (start tangent -> +X), then into world.
    const r = this.stage.heading - this.t0;
    const c = Math.cos(r), s = Math.sin(r);
    const tangent = Math.atan2(this.pathB * Math.cos(u), -this.pathA * Math.sin(u));
    return {
      x: this.stage.position.x + ex * c - ez * s,
      z: this.stage.position.z + ex * s + ez * c,
      heading: this.stage.heading + (tangent - this.t0),
    };
  }

  setMotion(motion) {
    this.motion = motion;
    this.clip = motion.clip;
    this.t = (this.stage.phase * (motion.duration || 1)) % (motion.duration || 1);
    this.trail.length = 0;
    // A new clip is a cut, not a movement: land on its first pose rather than
    // easing across from whatever the last one ended on.
    this.instance.resetFilter?.(motion.sample(this.t, this.pose));
    return this;
  }

  setLanguage(langId) { this.language = langId; }

  /** The instruction this humanoid is executing, in its own language. */
  instruction() {
    return this.clip ? this.dataset.instruction(this.clip, this.language) : null;
  }

  get provenance() { return this.motion?.provenance || 'unavailable'; }
  get provenanceLabel() { return PROVENANCE[this.provenance]?.label || 'UNKNOWN'; }
  get frame() {
    return this.motion ? Math.floor(this.t * PLAYBACK_FPS) % Math.max(1, this.motion.frames) : 0;
  }
  get totalFrames() { return this.motion?.frames || 0; }

  update(dt) {
    if (!this.motion) return;
    if (this.playing) this.t += dt * this.rate;
    const d = this.motion.duration || 1;
    if (this.t >= d) this.t -= d * Math.floor(this.t / d);
    if (this.t < 0) this.t += d * Math.ceil(-this.t / d);

    const pose = this.motion.sample(this.t, this.pose);
    // Recorded streams are trusted; only synthesis is held to the natural envelope.
    this.instance.applyPose(pose, dt, !this.motion.trusted);

    // A recorded clip carries its own root trajectory, so it is laid down in
    // the stage's frame rather than wrapped onto the stage's loop. The loop is
    // only for motion that states a travel distance but no path.
    let at;
    if (this.motion.trajectory === 'planar') {
      const c = Math.cos(this.stage.heading), sn = Math.sin(this.stage.heading);
      at = {
        x: this.stage.position.x + pose.travel * c - pose.strafe * sn,
        z: this.stage.position.z + pose.travel * sn + pose.strafe * c,
        heading: this.stage.heading,
      };
      const heading = at.heading + pose.yaw;
      this.root.position.x = at.x;
      this.root.position.z = at.z;
      this.root.rotation.y = -heading;
      this.instance.solver.solve(this.root, this.groundY, pose.mode, pose.lift);
      this._trail(dt);
      return;
    }
    at = this._pathAt(pose.travel);
    const heading = at.heading + pose.yaw;
    // Strafe is lateral in the humanoid's own frame.
    this.root.position.x = at.x + Math.cos(heading + Math.PI / 2) * pose.strafe;
    this.root.position.z = at.z + Math.sin(heading + Math.PI / 2) * pose.strafe;
    // Scene forward for the robot is +X, so a heading of 0 must face +X.
    this.root.rotation.y = -heading;

    this.instance.solver.solve(this.root, this.groundY, pose.mode, pose.lift);
    this._trail(dt);
  }

  _trail(dt) {
    this._trailAcc += dt;
    if (this._trailAcc > 0.06) {
      this._trailAcc = 0;
      this.trail.push(this.root.position.x, this.root.position.y + 0.9, this.root.position.z);
      if (this.trail.length > this.trailMax * 3) this.trail.splice(0, 3);
    }
  }

  /**
   * Temporarily move this humanoid somewhere else — a comparison row on the
   * carpet, say — and remember where it belongs so it can go back.
   */
  overrideStage(position, heading, groundY = 0) {
    if (!this._homeStage) this._homeStage = this.stage;
    this.stage = { ...this.stage, position: position.clone(), heading, groundY, pathWidth: 0.6, pathLength: 1.4 };
    this.groundY = groundY;
    this._precomputePath();
    this.trail.length = 0;
  }

  restoreStage() {
    if (!this._homeStage) return;
    this.stage = this._homeStage;
    this.groundY = this.stage.groundY ?? 0;
    this._homeStage = null;
    this._precomputePath();
    this.trail.length = 0;
  }

  get displaced() { return !!this._homeStage; }

  /** A nameplate above the head — used when several humanoids are compared. */
  setPlate(title, sub, accent = '#5fd0c4') {
    if (!this.plate) {
      this.plate = new Surface(1.34, 0.36, { ppm: 360 });
      this.plate.group.position.y = this.instance.height + 0.30;
      this.root.add(this.plate.group);
    }
    this.plate.group.visible = true;
    this.plate.draw((ctx, w, h) => {
      ctx.fillStyle = 'rgba(6,10,14,0.9)';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = accent;
      ctx.fillRect(0, h - 3, w, 3);
      ctx.textAlign = 'center';
      // Fit the title to the plate rather than clipping it: an action token can
      // be four characters or forty, and both have to stay readable.
      const pad = w * 0.06;
      let size = h * 0.46;
      do {
        ctx.font = `700 ${size}px ${FONT}`;
        if (ctx.measureText(title).width <= w - pad * 2) break;
        size -= 1;
      } while (size > h * 0.16);
      ctx.fillStyle = '#eaf3f6';
      ctx.fillText(title, w / 2, h * 0.48);
      if (sub) {
        ctx.font = `500 ${h * 0.19}px ${MONO}`;
        ctx.letterSpacing = `${h * 0.04}px`;
        ctx.fillStyle = accent;
        ctx.fillText(sub, w / 2, h * 0.80);
        ctx.letterSpacing = '0px';
      }
    });
  }

  hidePlate() { if (this.plate) this.plate.group.visible = false; }

  /**
   * Keep the plate square to the viewer, and UPRIGHT.
   *
   * lookAt() would tip it toward the camera's height and, because the plate is
   * a child of a yawed root, leave a residual roll. A nameplate only ever needs
   * to turn about Y, so solve that one angle directly in the parent's frame.
   */
  facePlate(camera) {
    if (!this.plate?.group.visible) return;
    const p = this.root.position;
    const worldYaw = Math.atan2(camera.position.x - p.x, camera.position.z - p.z);
    this.plate.group.rotation.set(0, worldYaw - this.root.rotation.y, 0);
  }

  /** World-space sole points, from FK — used by the contact overlay. */
  contacts() { return this.instance.solver.contacts(); }

  /** World position of a named link, for the hand/limb trajectory overlays. */
  linkPosition(name, out = new Vector3()) {
    const link = this.instance.robot.links?.[name];
    if (!link) return null;
    return out.setFromMatrixPosition(link.matrixWorld);
  }

  worldPosition(out = new Vector3()) {
    return out.copy(this.root.position);
  }

  headPosition(out = new Vector3()) {
    return this.linkPosition('head_link', out) || out.copy(this.root.position).setY(1.3);
  }
}
