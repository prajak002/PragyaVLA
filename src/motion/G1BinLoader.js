/**
 * G1BinLoader — plays the corpus's own retargeted G1 joint streams.
 *
 * This is the real thing: 995 clips of AMASS/HumanML3D motion retargeted to the
 * Unitree G1, packed by tools/build_motion_dataset.py into a compact block
 * format. Everything the synthesiser used to approximate is now recorded.
 *
 * FORMAT (little-endian, structure-of-arrays so each block decodes in one pass)
 *   'PG1M'  u16 version  u16 joints(29)  u32 frames  f32 fps  f32 quantum
 *   int16   [frames*29]  joint angles, radians = value / quantum
 *   float32 [frames*3]   pelvis position, metres, Z-up, as recorded
 *   int16   [frames*4]   base orientation (w,x,y,z), value / 32767
 *
 * The recording is 29-DoF and this application's G1 is the 23-DoF variant, so
 * six columns have no joint to drive. They are not discarded quietly:
 *   waist_roll / waist_pitch   -> whole-body lean, which is the only way a
 *                                 23-DoF torso can express them
 *   wrist_pitch / wrist_yaw    -> unmapped, and reported as such
 *
 * Frames are interpolated, not snapped, so a 30 fps recording is smooth at 60.
 */
import { makePose } from './Pose.js';

/** Canonical Unitree G1 29-DoF order. Verified in tools/verify_joint_order.py. */
export const JOINTS29 = [
  'left_hip_pitch_joint', 'left_hip_roll_joint', 'left_hip_yaw_joint',
  'left_knee_joint', 'left_ankle_pitch_joint', 'left_ankle_roll_joint',
  'right_hip_pitch_joint', 'right_hip_roll_joint', 'right_hip_yaw_joint',
  'right_knee_joint', 'right_ankle_pitch_joint', 'right_ankle_roll_joint',
  'waist_yaw_joint', 'waist_roll_joint', 'waist_pitch_joint',
  'left_shoulder_pitch_joint', 'left_shoulder_roll_joint', 'left_shoulder_yaw_joint',
  'left_elbow_joint', 'left_wrist_roll_joint', 'left_wrist_pitch_joint', 'left_wrist_yaw_joint',
  'right_shoulder_pitch_joint', 'right_shoulder_roll_joint', 'right_shoulder_yaw_joint',
  'right_elbow_joint', 'right_wrist_roll_joint', 'right_wrist_pitch_joint', 'right_wrist_yaw_joint',
];

const WAIST_ROLL = 13, WAIST_PITCH = 14;
export const UNMAPPED = [
  'waist_roll_joint', 'waist_pitch_joint',
  'left_wrist_pitch_joint', 'left_wrist_yaw_joint',
  'right_wrist_pitch_joint', 'right_wrist_yaw_joint',
];

const lerp = (a, b, t) => a + (b - a) * t;

export class G1BinMotion {
  constructor(buffer, clip) {
    const dv = new DataView(buffer);
    const magic = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
    if (magic !== 'PG1M') throw new Error(`not a G1 motion block (magic "${magic}")`);
    const version = dv.getUint16(4, true);
    if (version !== 1) throw new Error(`unsupported motion block version ${version}`);
    this.joints = dv.getUint16(6, true);
    this.frames = dv.getUint32(8, true);
    this.fps = dv.getFloat32(12, true);
    const quantum = dv.getFloat32(16, true);
    if (this.joints !== JOINTS29.length) {
      throw new Error(`block declares ${this.joints} joints, expected ${JOINTS29.length}`);
    }

    let o = 20;
    this.angles = new Int16Array(buffer, o, this.frames * this.joints);
    o += this.frames * this.joints * 2;
    // float32 needs 4-byte alignment; the header plus an even int16 block keeps it.
    this.rootPos = new Float32Array(buffer.slice(o, o + this.frames * 3 * 4));
    o += this.frames * 3 * 4;
    this.rootQ = new Int16Array(buffer, o, this.frames * 4);

    this.scale = 1 / quantum;
    this.duration = this.frames / this.fps;
    this.clip = clip;
    this.provenance = 'g1-bin';
    this.behaviour = 'recorded';
    this.approximation = null;
    /** Recorded data is not second-guessed by the natural-limit envelope. */
    this.trusted = true;
    /** The root follows its recorded path rather than a stage loop. */
    this.trajectory = 'planar';

    // The clip is CENTRED on its humanoid's stage, not started there. Taking
    // frame 0 as the origin makes a walk drift off its bay and across the hall;
    // taking the trajectory's midpoint keeps the whole recorded path on the
    // pad. Net displacement across this corpus is 0.2 m at the median and under
    // 8 m at the extreme, so nothing needs scaling — only re-centring, which
    // moves the motion without altering it.
    let sx = 0, sy = 0;
    for (let f = 0; f < this.frames; f++) { sx += this.rootPos[f * 3]; sy += this.rootPos[f * 3 + 1]; }
    this.x0 = sx / this.frames;
    this.y0 = sy / this.frames;
    this.yaw0 = this._yaw(0);

    // Stance height: the 10th percentile of recorded pelvis height, which is
    // where the body sits when it is carrying its own weight.
    //
    // Height has to be handled as a hybrid. Planting the lowest sole every
    // frame ("contact") is right for walking and kills every jump; driving the
    // root purely from the recording preserves jumps but makes a walk bob and
    // float, because the pelvis rises and falls in stance too. So: stay in
    // contact until the pelvis is clearly higher than stance, and only then let
    // the robot leave the floor.
    const zs = [];
    for (let f = 0; f < this.frames; f++) zs.push(this.rootPos[f * 3 + 2]);
    zs.sort((a, b) => a - b);
    this.stanceHeight = zs[Math.floor(zs.length * 0.10)];
    this.peakHeight = zs[zs.length - 1];
    /** Above this much pelvis rise, the clip is treated as airborne. */
    this.airborneThreshold = 0.06;
  }

  /** Base yaw about the recording's up axis (Z), from the stored quaternion. */
  _yaw(f) {
    const b = f * 4;
    const w = this.rootQ[b] / 32767, x = this.rootQ[b + 1] / 32767;
    const y = this.rootQ[b + 2] / 32767, z = this.rootQ[b + 3] / 32767;
    return Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z));
  }

  /** Base pitch and roll, for the lean a 23-DoF torso has to carry bodily. */
  _tilt(f) {
    const b = f * 4;
    const w = this.rootQ[b] / 32767, x = this.rootQ[b + 1] / 32767;
    const y = this.rootQ[b + 2] / 32767, z = this.rootQ[b + 3] / 32767;
    const sp = Math.max(-1, Math.min(1, 2 * (w * y - z * x)));
    return {
      pitch: Math.asin(sp),
      roll: Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y)),
    };
  }

  sample(t, p = makePose()) {
    const F = this.frames;
    const raw = t * this.fps;
    const f0 = Math.min(F - 1, Math.max(0, Math.floor(raw)));
    const f1 = Math.min(F - 1, f0 + 1);
    const k = raw - f0;

    const a0 = f0 * this.joints, a1 = f1 * this.joints;
    for (let j = 0; j < this.joints; j++) {
      const name = JOINTS29[j];
      const v = lerp(this.angles[a0 + j], this.angles[a1 + j], k) * this.scale;
      if (j === WAIST_ROLL || j === WAIST_PITCH) continue;   // handled as lean
      if (name in p.j) p.j[name] = v;                        // 23-DoF subset
    }

    const waistRoll = lerp(this.angles[a0 + WAIST_ROLL], this.angles[a1 + WAIST_ROLL], k) * this.scale;
    const waistPitch = lerp(this.angles[a0 + WAIST_PITCH], this.angles[a1 + WAIST_PITCH], k) * this.scale;

    // Root. The recording is Z-up: X/Y are the floor, Z is height.
    const r0 = f0 * 3, r1 = f1 * 3;
    const x = lerp(this.rootPos[r0], this.rootPos[r1], k) - this.x0;
    const y = lerp(this.rootPos[r0 + 1], this.rootPos[r1 + 1], k) - this.y0;
    const z = lerp(this.rootPos[r0 + 2], this.rootPos[r1 + 2], k);

    p.travel = x;
    p.strafe = -y;                       // Z-up +Y maps to scene -Z
    p.yaw = this._yaw(f0) - this.yaw0;

    const tilt = this._tilt(f0);
    p.pitch = tilt.pitch + waistPitch;
    p.roll = tilt.roll + waistRoll;

    // Height: contact while the pelvis is at or below stance, ballistic above
    // it, so a walk stays planted and a jump actually leaves the ground.
    const rise = z - this.stanceHeight;
    if (rise > this.airborneThreshold) {
      p.mode = 'ballistic';
      p.lift = rise - this.airborneThreshold;
    } else {
      p.mode = 'contact';
      p.lift = 0;
    }
    return p;
  }
}

export async function loadG1Bin(url, clip) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`G1 motion block unavailable: ${url} (${res.status})`);
  return new G1BinMotion(await res.arrayBuffer(), clip);
}
