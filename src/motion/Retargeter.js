/**
 * Retargeter — SOMA/BVH skeleton -> Unitree G1 joints.
 *
 * Not a coordinate scale. Retargeting between a 24-joint SMPL-family skeleton
 * and a 23-DoF machine is a correspondence problem, and each of these has to be
 * handled explicitly:
 *
 *   joint correspondence   which BVH joint drives which G1 joint
 *   axis convention        BVH is Y-up with ZXY Euler channels; the URDF is
 *                          Z-up with per-joint axes. Angles are extracted per
 *                          DoF onto the URDF's own axis, never copied wholesale.
 *   redundancy             the BVH spine has three joints, the G1 has one
 *                          waist_yaw — the spine's yaw is summed, its pitch and
 *                          roll go to the root lean, which the G1 cannot take
 *                          in its torso.
 *   missing DoF            BVH wrists/hands have no G1 counterpart on the
 *                          23-DoF variant beyond wrist_roll; they are dropped,
 *                          and that is reported rather than faked.
 *   root                   translation is metres in the BVH's own units;
 *                          HEIGHT IS NOT COPIED — GroundContactSolver derives
 *                          it from the G1's link lengths, which differ from
 *                          the performer's.
 *
 * The BVH files are not resident in this workspace, so this runs only once they
 * are. `map()` throws, listing the skeleton's actual joint names, rather than
 * proceeding on a partial correspondence.
 */
import { makePose, clamp } from './Pose.js';

/** SMPL-family joint names, in the spellings SOMA exports use. */
const CORRESPONDENCE = [
  // [bvh joint aliases, g1 joint, channel -> sign]
  [['LeftUpLeg', 'L_Hip', 'left_hip'], 'left_hip_pitch_joint', { Zrotation: 0, Xrotation: -1, Yrotation: 0 }],
  [['LeftUpLeg', 'L_Hip', 'left_hip'], 'left_hip_roll_joint', { Zrotation: 1, Xrotation: 0, Yrotation: 0 }],
  [['LeftUpLeg', 'L_Hip', 'left_hip'], 'left_hip_yaw_joint', { Yrotation: 1 }],
  [['LeftLeg', 'L_Knee', 'left_knee'], 'left_knee_joint', { Xrotation: -1 }],
  [['LeftFoot', 'L_Ankle', 'left_ankle'], 'left_ankle_pitch_joint', { Xrotation: -1 }],
  [['LeftFoot', 'L_Ankle', 'left_ankle'], 'left_ankle_roll_joint', { Zrotation: 1 }],
  [['RightUpLeg', 'R_Hip', 'right_hip'], 'right_hip_pitch_joint', { Xrotation: -1 }],
  [['RightUpLeg', 'R_Hip', 'right_hip'], 'right_hip_roll_joint', { Zrotation: 1 }],
  [['RightUpLeg', 'R_Hip', 'right_hip'], 'right_hip_yaw_joint', { Yrotation: 1 }],
  [['RightLeg', 'R_Knee', 'right_knee'], 'right_knee_joint', { Xrotation: -1 }],
  [['RightFoot', 'R_Ankle', 'right_ankle'], 'right_ankle_pitch_joint', { Xrotation: -1 }],
  [['RightFoot', 'R_Ankle', 'right_ankle'], 'right_ankle_roll_joint', { Zrotation: 1 }],
  [['LeftArm', 'L_Shoulder', 'left_shoulder'], 'left_shoulder_pitch_joint', { Xrotation: -1 }],
  [['LeftArm', 'L_Shoulder', 'left_shoulder'], 'left_shoulder_roll_joint', { Zrotation: 1 }],
  [['LeftArm', 'L_Shoulder', 'left_shoulder'], 'left_shoulder_yaw_joint', { Yrotation: 1 }],
  [['LeftForeArm', 'L_Elbow', 'left_elbow'], 'left_elbow_joint', { Xrotation: -1 }],
  [['LeftHand', 'L_Wrist', 'left_wrist'], 'left_wrist_roll_joint', { Yrotation: 1 }],
  [['RightArm', 'R_Shoulder', 'right_shoulder'], 'right_shoulder_pitch_joint', { Xrotation: -1 }],
  [['RightArm', 'R_Shoulder', 'right_shoulder'], 'right_shoulder_roll_joint', { Zrotation: 1 }],
  [['RightArm', 'R_Shoulder', 'right_shoulder'], 'right_shoulder_yaw_joint', { Yrotation: 1 }],
  [['RightForeArm', 'R_Elbow', 'right_elbow'], 'right_elbow_joint', { Xrotation: -1 }],
  [['RightHand', 'R_Wrist', 'right_wrist'], 'right_wrist_roll_joint', { Yrotation: 1 }],
];

/** Spine chain: several BVH joints collapse onto the G1's single waist_yaw. */
const SPINE = ['Spine', 'Spine1', 'Spine2', 'Spine3', 'Chest', 'Torso'];
const ROOT = ['Hips', 'Pelvis', 'root', 'm_avg_Pelvis'];
const DEG = Math.PI / 180;

export class MotionRetargeter {
  /** @param {BvhSkeleton} skeleton */
  constructor(skeleton, { units = 'auto' } = {}) {
    this.skeleton = skeleton;
    this.resolved = [];
    this.unmapped = [];

    const find = (aliases) => aliases
      .map((a) => [...skeleton.byName.keys()].find((n) => n.toLowerCase() === a.toLowerCase()
        || n.toLowerCase().endsWith(a.toLowerCase())))
      .find(Boolean);

    for (const [aliases, g1, signs] of CORRESPONDENCE) {
      const src = find(aliases);
      if (src) this.resolved.push({ src, g1, signs });
      else this.unmapped.push(g1);
    }
    if (this.resolved.length < 16) {
      throw new Error(
        `Retargeter: only ${this.resolved.length}/${CORRESPONDENCE.length} G1 joints have a ` +
        `correspondence in this skeleton. Its joints are: ` +
        `${[...skeleton.byName.keys()].join(', ')}. Refusing to retarget on a partial map.`
      );
    }
    this.spine = SPINE.map((s) => find([s])).filter(Boolean);
    this.root = find(ROOT);
    // BVH offsets are usually centimetres; a 1.7 m performer whose hips sit at
    // ~95 units is centimetres, at ~0.95 is metres.
    const hip = this.root ? Math.abs(skeleton.byName.get(this.root)?.offset[1] || 0) : 0;
    this.unitScale = units === 'auto' ? (hip > 10 ? 0.01 : 1) : units;
    this.provenance = 'soma-bvh';
    this.behaviour = 'recorded';
    this.approximation = this.unmapped.length
      ? `no source joint for: ${this.unmapped.join(', ')} — held at the neutral angle`
      : null;
    this.duration = skeleton.duration;
    this.frames = skeleton.frameCount;
  }

  sample(t, p = makePose()) {
    const frame = this.skeleton.frame(Math.floor(t / this.skeleton.frameTime));
    for (const { src, g1, signs } of this.resolved) {
      const ch = frame.get(src);
      if (!ch) continue;
      let a = 0;
      for (const [channel, sign] of Object.entries(signs)) {
        if (sign && ch[channel] !== undefined) a += sign * ch[channel] * DEG;
      }
      p.j[g1] = a;
    }
    // Spine yaw sums onto waist_yaw; spine pitch/roll become whole-body lean,
    // because the G1's torso has no pitch or roll DoF.
    let yaw = 0, pitch = 0, roll = 0;
    for (const s of this.spine) {
      const ch = frame.get(s);
      if (!ch) continue;
      yaw += (ch.Yrotation || 0) * DEG;
      pitch += (ch.Xrotation || 0) * DEG;
      roll += (ch.Zrotation || 0) * DEG;
    }
    p.j.waist_yaw_joint = clamp(yaw, -2.618, 2.618);
    p.pitch = clamp(pitch, -0.6, 0.9);
    p.roll = clamp(roll, -0.4, 0.4);

    const r = this.root ? frame.get(this.root) : null;
    if (r) {
      p.travel = (r.Xposition || 0) * this.unitScale;
      p.strafe = (r.Zposition || 0) * this.unitScale;
      p.yaw += (r.Yrotation || 0) * DEG;
    }
    p.mode = 'contact';    // height comes from the G1's own links, never the BVH's
    return p;
  }
}
