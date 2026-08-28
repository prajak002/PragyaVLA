/**
 * Pose — the single value every motion source produces and the G1 rig consumes.
 *
 * A pose is joint angles in the MANUFACTURER'S frame (URDF joint axes, Z-up,
 * +X forward) plus a root term. Nothing downstream re-interprets the angles;
 * they go straight into `robot.joints[name].setJointValue()`, which clamps to
 * the URDF's own limits. Sign conventions, read off g1_23dof.urdf:
 *
 *   hip_pitch   +Y   positive = thigh swings BACK        (-2.531 .. 2.880)
 *   knee        +Y   positive = flexion                  (-0.087 .. 2.880)
 *   ankle_pitch +Y   positive = toe down (plantarflexion) (-0.873 .. 0.524)
 *   hip_roll    +X   positive = abduct LEFT   (mirror for the right leg)
 *   shoulder_pitch +Y positive = arm swings BACK
 *   shoulder_roll  +X positive = abduct LEFT  (mirror for the right arm)
 *   waist_yaw   +Z   positive = turn left
 */

export const LEG_JOINTS = [
  'hip_pitch', 'hip_roll', 'hip_yaw', 'knee', 'ankle_pitch', 'ankle_roll',
];
export const ARM_JOINTS = [
  'shoulder_pitch', 'shoulder_roll', 'shoulder_yaw', 'elbow', 'wrist_roll',
];

/** Every actuated joint of the 23-DoF G1, in URDF order. */
export const G1_JOINTS = [
  ...LEG_JOINTS.map((j) => `left_${j}_joint`),
  ...LEG_JOINTS.map((j) => `right_${j}_joint`),
  'waist_yaw_joint',
  ...ARM_JOINTS.map((j) => `left_${j}_joint`),
  ...ARM_JOINTS.map((j) => `right_${j}_joint`),
];

/** Side multiplier for the roll axes, which mirror between left and right. */
export const SIDE = { left: 1, right: -1 };

export function makePose() {
  const j = {};
  for (const n of G1_JOINTS) j[n] = 0;
  return {
    j,
    /** Heading about world up, radians, relative to the actor's stage forward. */
    yaw: 0,
    /** Whole-body lean, radians. */
    pitch: 0,
    roll: 0,
    /** Metres advanced along the actor's stage path since t=0. */
    travel: 0,
    /** Lateral offset from the stage path, metres. */
    strafe: 0,
    /**
     * Root height handling. 'contact' lets the ground solver drop the robot
     * until its lowest sole touches the floor. 'ballistic' means the pose is
     * airborne and `lift` is the height of that sole ABOVE the floor.
     */
    mode: 'contact',
    lift: 0,
  };
}

export function resetPose(p) {
  for (const n of G1_JOINTS) p.j[n] = 0;
  p.yaw = p.pitch = p.roll = p.strafe = p.lift = 0;
  p.travel = 0;
  p.mode = 'contact';
  return p;
}

/** Relaxed standing baseline — the G1's zero pose is rigidly straight-legged. */
export function stance(p, k = 1) {
  p.j.left_hip_pitch_joint = p.j.right_hip_pitch_joint = -0.12 * k;
  p.j.left_knee_joint = p.j.right_knee_joint = 0.26 * k;
  p.j.left_ankle_pitch_joint = p.j.right_ankle_pitch_joint = -0.14 * k;
  p.j.left_hip_roll_joint = 0.02 * k;
  p.j.right_hip_roll_joint = -0.02 * k;
  p.j.left_shoulder_pitch_joint = p.j.right_shoulder_pitch_joint = 0.14 * k;
  p.j.left_shoulder_roll_joint = 0.20 * k;
  p.j.right_shoulder_roll_joint = -0.20 * k;
  p.j.left_elbow_joint = p.j.right_elbow_joint = 0.34 * k;
  return p;
}

export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const smooth = (t) => t * t * (3 - 2 * t);
export const TAU = Math.PI * 2;

/** Blend pose `b` into `a` in place, `t` in [0,1]. Root terms blend too. */
export function blendInto(a, b, t) {
  if (t <= 0) return a;
  if (t >= 1) { Object.assign(a.j, b.j); a.yaw = b.yaw; a.pitch = b.pitch; a.roll = b.roll; a.travel = b.travel; a.strafe = b.strafe; a.lift = b.lift; a.mode = b.mode; return a; }
  for (const n of G1_JOINTS) a.j[n] = lerp(a.j[n], b.j[n], t);
  a.yaw = lerp(a.yaw, b.yaw, t);
  a.pitch = lerp(a.pitch, b.pitch, t);
  a.roll = lerp(a.roll, b.roll, t);
  a.travel = lerp(a.travel, b.travel, t);
  a.strafe = lerp(a.strafe, b.strafe, t);
  a.lift = lerp(a.lift, b.lift, t);
  if (t > 0.5) a.mode = b.mode;
  return a;
}

/** Deterministic 32-bit hash — every per-clip variation is seeded from the id. */
export function hash(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/** Seeded [0,1) stream, so a clip looks the same on every reload. */
export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}


/**
 * NATURAL_LIMITS — a working envelope inside the URDF's mechanical limits.
 *
 * The manufacturer's limits are what the machine CAN reach, not what it looks
 * right doing. A knee will legally flex to 2.88 rad and an elbow to 2.09, and a
 * pose that parks them there reads as a broken robot rather than a crouching
 * one. These are the angles a G1 actually works through, so nothing on the
 * floor ever folds through itself.
 *
 * Clamping happens in the adapter, after the pose source and before
 * setJointValue, so it applies equally to synthesis, to a retargeted BVH and to
 * a recorded joint stream — anything that would visibly break the robot is
 * caught in one place.
 */
export const NATURAL_LIMITS = {
  left_hip_pitch_joint: [-1.95, 0.75], right_hip_pitch_joint: [-1.95, 0.75],
  left_hip_roll_joint: [-0.32, 0.62], right_hip_roll_joint: [-0.62, 0.32],
  left_hip_yaw_joint: [-0.70, 0.70], right_hip_yaw_joint: [-0.70, 0.70],
  left_knee_joint: [0.00, 2.30], right_knee_joint: [0.00, 2.30],
  left_ankle_pitch_joint: [-0.78, 0.46], right_ankle_pitch_joint: [-0.78, 0.46],
  left_ankle_roll_joint: [-0.20, 0.20], right_ankle_roll_joint: [-0.20, 0.20],
  waist_yaw_joint: [-1.25, 1.25],
  left_shoulder_pitch_joint: [-2.70, 1.85], right_shoulder_pitch_joint: [-2.70, 1.85],
  left_shoulder_roll_joint: [-0.30, 1.95], right_shoulder_roll_joint: [-1.95, 0.30],
  left_shoulder_yaw_joint: [-1.55, 1.55], right_shoulder_yaw_joint: [-1.55, 1.55],
  left_elbow_joint: [-0.20, 1.90], right_elbow_joint: [-0.20, 1.90],
  left_wrist_roll_joint: [-1.40, 1.40], right_wrist_roll_joint: [-1.40, 1.40],
};

/** Whole-body lean the torso can carry without the pose reading as a fall. */
export const NATURAL_ROOT = { pitch: [-0.45, 1.05], roll: [-0.40, 0.40] };
