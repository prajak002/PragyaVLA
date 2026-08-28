/**
 * Synthesizer — a G1 pose stream derived from a clip's RECORDED METADATA.
 *
 * WHAT THIS IS NOT: it is not the captured motion. The corpus references a
 * joint-level file per clip (`g1/csv/...`, `soma_uniform/bvh/...`); those files
 * are not resident in this workspace, and MotionLibrary reports that fact.
 * Rather than leave 30 robots standing still — or, worse, quietly play an
 * unrelated clip — this module reads the fields the corpus DOES carry:
 *
 *     content_type_of_movement   -> which behaviour
 *     content_body_position      -> the base configuration
 *     content_horizontal_move    -> whether the root translates
 *     content_vertical_move      -> whether the root changes height
 *     move_duration_frames       -> the clip's real length
 *     actor_height_cm and limb spans -> cadence and stride, per performer
 *     content_uniform_style      -> asymmetry (e.g. "injured leg")
 *
 * and drives the manufacturer's joints from them. Every surface that shows a
 * synthesized humanoid is badged POSE SYNTHESIS, and the moment a real joint
 * file appears under public/motion/ the loaders take precedence over this.
 */
import {
  SIDE, TAU, makePose, resetPose, stance, lerp, clamp, smooth, hash, rng,
} from './Pose.js';
import { PLAYBACK_FPS } from '../data/Dataset.js';

/** Body configurations a 23-DoF biped cannot reach. Approximated, and said so. */
const UNSUPPORTED = [
  'lying', 'handstand', 'on all fours', 'crawling', 'somersault', 'roll',
];

/** movement token -> behaviour key. Tokens are the corpus's own vocabulary. */
const MOVEMENT_MAP = [
  [/^running|sprint/, 'run'],
  [/^jogging/, 'jog'],
  [/^walking|^stepping|^marching/, 'walk'],
  [/^jumping|^hopping|^leap/, 'jump'],
  [/^turning|^rotating/, 'turn'],
  [/^sitting|^sit/, 'sit'],
  [/^kneeling/, 'kneel'],
  [/^crouch|^squat/, 'crouch'],
  [/^crawling|^on hands and knees/, 'allFours'],
  [/^climbing|^stepping up|^vault/, 'climb'],
  [/^gesture|^signal|^pointing|^looking/, 'gesture'],
  [/^dancing|^dance/, 'dance'],
  [/^object manipulation|^carrying|^lifting|^grasp/, 'manipulate'],
  [/^throwing|^catching|^kicking|^striking|^punch/, 'ballistic'],
  [/^standing idle|^idle/, 'idle'],
  [/^standing/, 'idle'],
  [/^transition/, 'transition'],
  [/^action/, 'action'],
];

function classify(clip) {
  const tokens = (clip.movement || '').split(',').map((s) => s.trim()).filter(Boolean);
  const primary = tokens[0] || '';
  const body = (clip.bodyPosition || '').toLowerCase();

  let kind = 'action';
  for (const [re, k] of MOVEMENT_MAP) { if (re.test(primary)) { kind = k; break; } }

  // A body position the movement token does not already imply wins for statics.
  if (kind === 'action' || kind === 'idle') {
    if (/sitting/.test(body)) kind = 'sit';
    else if (/kneel/.test(body)) kind = 'kneel';
    else if (/crouch|croach/.test(body)) kind = 'crouch';
  }

  const unsupported = UNSUPPORTED.find((u) => body.includes(u) || primary.includes(u)) || null;
  if (unsupported) kind = 'crouch';

  return {
    kind,
    turning: tokens.some((t) => /turn/.test(t)),
    dancing: tokens.some((t) => /danc/.test(t)),
    unsupported,
    tokens,
  };
}

/** Per-clip constants: seeded, so the same clip always looks the same. */
function parameters(clip, actor, cls) {
  const seed = hash(clip.id);
  const rnd = rng(seed);
  // Real anthropometry drives stride and cadence. 171 cm is the corpus median
  // actor height; a taller performer takes longer, slower strides.
  const h = actor?.heightCm || 171;
  const scale = h / 171;
  const legScale = (actor?.hipsHeightCm || 98) / 98;

  const base = {
    run:  { speed: 2.5, cadence: 1.55, hip: 0.78, knee: 1.30, ankle: 0.34, arm: 0.75, elbow: 1.05, lean: 0.16 },
    jog:  { speed: 1.90, cadence: 1.35, hip: 0.58, knee: 1.00, ankle: 0.29, arm: 0.55, elbow: 0.80, lean: 0.10 },
    walk: { speed: 1.05, cadence: 0.92, hip: 0.42, knee: 0.62, ankle: 0.22, arm: 0.30, elbow: 0.38, lean: 0.03 },
  }[cls.kind] || { speed: 0, cadence: 0.85, hip: 0.34, knee: 0.50, ankle: 0.18, arm: 0.24, elbow: 0.35, lean: 0.02 };

  const injuredLeg = /injured leg/.test(clip.style || '');
  const injuredTorso = /injured torso/.test(clip.style || '');

  return {
    seed, rnd, scale, legScale,
    speed: base.speed * legScale * (injuredLeg ? 0.62 : 1),
    cadence: base.cadence / Math.sqrt(scale) * (injuredLeg ? 0.78 : 1),
    amp: { hip: base.hip * legScale, knee: base.knee, ankle: base.ankle, arm: base.arm, elbow: base.elbow, torso: injuredTorso ? 0.35 : 1 },
    lean: base.lean + (injuredTorso ? 0.10 : 0),
    // A stable phase offset per clip: no two humanoids in a zone step together.
    phase: rnd() * TAU,
    variant: Math.floor(rnd() * 6),
    // "injured leg" is a real style tag in the corpus — favour one side.
    limp: injuredLeg ? 1 : 0,
    turnRate: cls.turning ? (rnd() < 0.5 ? -1 : 1) * (0.5 + rnd() * 0.5) : 0,
    travels: !!clip.translates,
    elevates: !!clip.elevates,
  };
}

// ---------------------------------------------------------------- behaviours

function breathe(p, t, s) {
  const b = Math.sin(t * 1.5 + s.phase) * 0.012;
  p.j.left_shoulder_pitch_joint -= b;
  p.j.right_shoulder_pitch_joint -= b;
  p.j.waist_yaw_joint += Math.sin(t * 0.31 + s.phase) * 0.05;
}

function gait(t, p, s) {
  stance(p, 0.55);
  const ph = TAU * s.cadence * t + s.phase;
  for (const side of ['left', 'right']) {
    const a = ph + (side === 'left' ? 0 : Math.PI);
    const sw = Math.sin(a);
    // "injured leg" shortens the right stride; the corpus tags such takes.
    const g = side === 'right' ? 1 - 0.45 * s.limp : 1;
    p.j[`${side}_hip_pitch_joint`] = -s.amp.hip * sw * g - 0.06;
    const swing = Math.max(0, Math.sin(a - 0.35)) ** 1.4;
    const load = Math.max(0, -Math.sin(a));
    p.j[`${side}_knee_joint`] = 0.14 + s.amp.knee * swing * g + s.amp.knee * 0.16 * load;
    p.j[`${side}_ankle_pitch_joint`] = -0.10 + s.amp.ankle * Math.sin(a + 1.15);
    p.j[`${side}_hip_roll_joint`] = SIDE[side] * (0.025 + 0.03 * Math.cos(ph));
    p.j[`${side}_ankle_roll_joint`] = SIDE[side] * 0.02 * Math.cos(ph);
    p.j[`${side}_shoulder_pitch_joint`] = s.amp.arm * sw + 0.10;
    p.j[`${side}_shoulder_roll_joint`] = SIDE[side] * (0.15 + 0.04 * Math.abs(sw));
    p.j[`${side}_elbow_joint`] = s.amp.elbow * 0.5 + 0.22 * Math.max(0, -sw);
  }
  p.j.waist_yaw_joint = -0.11 * s.amp.torso * Math.sin(ph);
  p.pitch = s.lean;
  p.travel = s.speed * t;
  p.yaw = s.turnRate * t * 0.35;
}

function idle(t, p, s) {
  stance(p, 1);
  // Weight shifts, not a statue: the corpus's idle takes are minutes long.
  const w = Math.sin(t * 0.42 + s.phase);
  p.j.left_hip_roll_joint += 0.05 * w;
  p.j.right_hip_roll_joint += 0.05 * w;
  p.j.left_knee_joint += 0.08 * Math.max(0, w);
  p.j.right_knee_joint += 0.08 * Math.max(0, -w);
  p.j.left_ankle_roll_joint = 0.03 * w;
  p.j.right_ankle_roll_joint = 0.03 * w;
  breathe(p, t, s);
  // Every few seconds, a look-around.
  const g = Math.sin(t * 0.23 + s.seed % 3);
  p.j.waist_yaw_joint += 0.22 * g * Math.max(0, g);
}

function turn(t, p, s) {
  // Stepping on the spot while the heading advances.
  const marching = { ...s, speed: 0.10, amp: { ...s.amp, hip: s.amp.hip * 0.55, knee: s.amp.knee * 0.7 } };
  gait(t, p, marching);
  const rate = s.turnRate || 0.8;
  p.yaw = rate * t;
  p.j.waist_yaw_joint = clamp(rate * 0.35, -0.6, 0.6);
}

function jump(t, p, s) {
  const T = 1.55;
  const u = (t % T) / T;
  stance(p, 0.5);
  const set = (hip, knee, ank, sh, el) => {
    p.j.left_hip_pitch_joint = p.j.right_hip_pitch_joint = hip;
    p.j.left_knee_joint = p.j.right_knee_joint = knee;
    p.j.left_ankle_pitch_joint = p.j.right_ankle_pitch_joint = ank;
    p.j.left_shoulder_pitch_joint = p.j.right_shoulder_pitch_joint = sh;
    p.j.left_elbow_joint = p.j.right_elbow_joint = el;
  };
  if (u < 0.30) {                       // load
    const k = smooth(u / 0.30);
    set(lerp(-0.12, -0.95, k), lerp(0.26, 1.55, k), lerp(-0.14, -0.62, k), lerp(0.14, 0.85, k), lerp(0.34, 0.55, k));
    p.pitch = 0.22 * k;
  } else if (u < 0.42) {                // extend
    const k = smooth((u - 0.30) / 0.12);
    set(lerp(-0.95, 0.05, k), lerp(1.55, 0.05, k), lerp(-0.62, 0.42, k), lerp(0.85, -1.25, k), lerp(0.55, 0.15, k));
    p.pitch = 0.22 * (1 - k);
  } else if (u < 0.74) {                // airborne
    const k = (u - 0.42) / 0.32;
    p.mode = 'ballistic';
    p.lift = 0.42 * Math.sin(Math.PI * k);
    set(lerp(0.05, -0.55, Math.sin(Math.PI * k)), lerp(0.05, 0.95, Math.sin(Math.PI * k)),
        lerp(0.42, -0.20, k), lerp(-1.25, -0.35, k), 0.30);
  } else if (u < 0.88) {                // absorb
    const k = smooth((u - 0.74) / 0.14);
    set(lerp(-0.20, -0.80, k), lerp(0.55, 1.35, k), lerp(-0.20, -0.55, k), lerp(-0.35, 0.55, k), 0.40);
    p.pitch = 0.18 * k;
  } else {                              // recover
    const k = smooth((u - 0.88) / 0.12);
    set(lerp(-0.80, -0.12, k), lerp(1.35, 0.26, k), lerp(-0.55, -0.14, k), lerp(0.55, 0.14, k), 0.34);
    p.pitch = 0.18 * (1 - k);
  }
  p.j.left_shoulder_roll_joint = 0.22; p.j.right_shoulder_roll_joint = -0.22;
  if (s.travels) p.travel = s.speed * 0.55 * t + 0.55 * Math.floor(t / T);
  p.yaw = s.turnRate * t;
}

function sit(t, p, s) {
  // Deep hip and knee flexion; the ground solver then rests the soles flat, so
  // the pelvis ends at a real seat height rather than a guessed one.
  p.j.left_hip_pitch_joint = p.j.right_hip_pitch_joint = -1.42;
  p.j.left_knee_joint = p.j.right_knee_joint = 1.85;
  p.j.left_ankle_pitch_joint = p.j.right_ankle_pitch_joint = -0.48;
  p.j.left_hip_roll_joint = 0.16; p.j.right_hip_roll_joint = -0.16;
  p.j.left_shoulder_pitch_joint = p.j.right_shoulder_pitch_joint = -0.30;
  p.j.left_shoulder_roll_joint = 0.26; p.j.right_shoulder_roll_joint = -0.26;
  p.j.left_elbow_joint = p.j.right_elbow_joint = 0.95;
  p.pitch = 0.14 + 0.03 * Math.sin(t * 0.9 + s.phase);
  breathe(p, t, s);
}

function crouch(t, p, s) {
  const d = 0.62 + 0.18 * Math.sin(t * 0.8 + s.phase);
  p.j.left_hip_pitch_joint = p.j.right_hip_pitch_joint = -1.55 * d;
  p.j.left_knee_joint = p.j.right_knee_joint = 2.30 * d;
  p.j.left_ankle_pitch_joint = p.j.right_ankle_pitch_joint = -0.80 * d;
  p.j.left_hip_roll_joint = 0.22 * d; p.j.right_hip_roll_joint = -0.22 * d;
  p.j.left_shoulder_pitch_joint = p.j.right_shoulder_pitch_joint = -0.55 * d;
  p.j.left_elbow_joint = p.j.right_elbow_joint = 0.85;
  p.j.left_shoulder_roll_joint = 0.30; p.j.right_shoulder_roll_joint = -0.30;
  p.pitch = 0.30 * d;
}

function kneel(t, p, s) {
  // A 23-DoF G1 has no knee-contact configuration; this is the deepest
  // asymmetric squat it can hold, and MotionLibrary flags the approximation.
  p.j.left_hip_pitch_joint = -1.85; p.j.left_knee_joint = 2.55; p.j.left_ankle_pitch_joint = -0.80;
  p.j.right_hip_pitch_joint = -0.95; p.j.right_knee_joint = 1.30; p.j.right_ankle_pitch_joint = -0.40;
  p.j.left_hip_roll_joint = 0.14; p.j.right_hip_roll_joint = -0.20;
  p.j.left_shoulder_pitch_joint = p.j.right_shoulder_pitch_joint = -0.20;
  p.j.left_elbow_joint = p.j.right_elbow_joint = 0.70;
  p.pitch = 0.24;
  breathe(p, t, s);
}

function allFours(t, p, s) { crouch(t, p, s); p.pitch = 0.62; }

function climb(t, p, s) {
  // The corpus's climbing takes are all "50cm box"; the zone places one.
  const T = 2.6, u = (t % T) / T, STEP = 0.50;
  stance(p, 0.5);
  if (u < 0.35) {                       // lead leg up and over the lip
    const k = smooth(u / 0.35);
    p.j.left_hip_pitch_joint = lerp(-0.12, -1.45, k);
    p.j.left_knee_joint = lerp(0.26, 2.05, k);
    p.j.left_ankle_pitch_joint = lerp(-0.14, -0.45, k);
    p.j.right_knee_joint = lerp(0.26, 0.55, k);
    p.pitch = 0.20 * k;
  } else if (u < 0.62) {                // rise onto it
    const k = smooth((u - 0.35) / 0.27);
    p.mode = 'ballistic'; p.lift = STEP * k;
    p.j.left_hip_pitch_joint = lerp(-1.45, -0.30, k);
    p.j.left_knee_joint = lerp(2.05, 0.40, k);
    p.j.right_hip_pitch_joint = lerp(-0.12, -0.90, k);
    p.j.right_knee_joint = lerp(0.55, 1.55, k);
    p.pitch = 0.20 * (1 - k * 0.4);
    p.travel = 0.42 * k;
  } else if (u < 0.80) {                // stand on top
    const k = smooth((u - 0.62) / 0.18);
    p.mode = 'ballistic'; p.lift = STEP;
    p.j.right_hip_pitch_joint = lerp(-0.90, -0.14, k);
    p.j.right_knee_joint = lerp(1.55, 0.28, k);
    p.travel = 0.42;
  } else {                              // step back down
    const k = smooth((u - 0.80) / 0.20);
    p.mode = 'ballistic'; p.lift = STEP * (1 - k);
    p.j.left_knee_joint = lerp(0.40, 0.90, k);
    p.j.right_knee_joint = lerp(0.28, 0.85, k);
    p.pitch = 0.16 * k;
    p.travel = 0.42 * (1 - k);
  }
  p.j.left_shoulder_pitch_joint = -0.30; p.j.right_shoulder_pitch_joint = -0.30;
  p.j.left_shoulder_roll_joint = 0.30; p.j.right_shoulder_roll_joint = -0.30;
  p.j.left_elbow_joint = p.j.right_elbow_joint = 0.60;
}

/** Six arm figures; which one a clip gets is seeded from its id. */
function gesture(t, p, s) {
  idle(t, p, { ...s, phase: s.phase * 0.5 });
  const f = 1.15, a = t * TAU * f + s.phase;
  const L = 'left_', R = 'right_';
  const set = (pre, sp, sr, sy, el) => {
    p.j[pre + 'shoulder_pitch_joint'] = sp;
    p.j[pre + 'shoulder_roll_joint'] = sr;
    p.j[pre + 'shoulder_yaw_joint'] = sy;
    p.j[pre + 'elbow_joint'] = el;
  };
  switch (s.variant) {
    case 0:  // wave
      set(R, -1.55, -0.62, -0.30, 1.05 + 0.55 * Math.sin(a * 2));
      p.j.right_wrist_roll_joint = 0.7 * Math.sin(a * 2);
      break;
    case 1:  // point ahead
      set(R, -1.35 + 0.05 * Math.sin(a), -0.18, 0, 0.12);
      p.j.waist_yaw_joint -= 0.18;
      break;
    case 2:  // beckon, both hands
      set(L, -0.95, 0.55, 0.25, 1.35 + 0.45 * Math.sin(a));
      set(R, -0.95, -0.55, -0.25, 1.35 + 0.45 * Math.sin(a + 0.4));
      break;
    case 3:  // present / open palms
      set(L, -0.75, 0.85, 0.55, 0.55 + 0.10 * Math.sin(a * 0.6));
      set(R, -0.75, -0.85, -0.55, 0.55 + 0.10 * Math.sin(a * 0.6 + 1));
      break;
    case 4:  // applaud
      { const c = 0.30 * Math.max(0, Math.sin(a * 2.4));
        set(L, -1.15, 0.30 - c, 0.75, 1.55); set(R, -1.15, -0.30 + c, -0.75, 1.55); }
      break;
    default: // raise a hand overhead
      set(R, -2.35 + 0.12 * Math.sin(a * 0.8), -0.45, -0.20, 0.35);
      break;
  }
}

function dance(t, p, s) {
  const f = 1.05 + (s.variant % 3) * 0.22;
  const a = t * TAU * f + s.phase;
  stance(p, 0.5);
  const bounce = Math.abs(Math.sin(a));
  p.j.left_knee_joint = 0.28 + 0.42 * bounce;
  p.j.right_knee_joint = 0.28 + 0.42 * Math.abs(Math.sin(a + Math.PI));
  p.j.left_hip_pitch_joint = -0.18 - 0.22 * Math.sin(a);
  p.j.right_hip_pitch_joint = -0.18 + 0.22 * Math.sin(a);
  p.j.left_hip_roll_joint = 0.10 + 0.14 * Math.sin(a * 0.5);
  p.j.right_hip_roll_joint = -0.10 + 0.14 * Math.sin(a * 0.5);
  p.j.left_ankle_pitch_joint = -0.16 - 0.10 * Math.sin(a);
  p.j.right_ankle_pitch_joint = -0.16 + 0.10 * Math.sin(a);
  p.j.waist_yaw_joint = 0.42 * Math.sin(a * 0.5) * s.amp.torso;
  // Arms trace a circle, offset per side and per clip.
  const arm = (pre, sgn, off) => {
    p.j[pre + 'shoulder_pitch_joint'] = -0.85 + 0.85 * Math.sin(a + off);
    p.j[pre + 'shoulder_roll_joint'] = sgn * (0.65 + 0.45 * Math.cos(a + off));
    p.j[pre + 'shoulder_yaw_joint'] = sgn * 0.35 * Math.sin(a * 0.5 + off);
    p.j[pre + 'elbow_joint'] = 0.65 + 0.55 * Math.cos(a * 0.5 + off);
    p.j[pre + 'wrist_roll_joint'] = sgn * 0.8 * Math.sin(a + off);
  };
  arm('left_', 1, 0);
  arm('right_', -1, Math.PI * (0.5 + (s.variant % 2)));
  p.roll = 0.06 * Math.sin(a * 0.5);
  if (s.travels) {
    p.travel = 0.55 * t;
    p.strafe = 0.35 * Math.sin(a * 0.25);
  }
}

function manipulate(t, p, s) {
  // reach -> close -> lift -> carry -> place -> return, on a real prop.
  const T = 3.4, u = (t % T) / T;
  const low = /box|crate|floor/.test(s.props || '') ? 1 : 0.45;
  stance(p, 0.4);
  const reach = (k, depth) => {
    p.j.left_shoulder_pitch_joint = lerp(0.14, -1.05, k);
    p.j.right_shoulder_pitch_joint = lerp(0.14, -1.05, k);
    p.j.left_shoulder_roll_joint = lerp(0.20, 0.28, k);
    p.j.right_shoulder_roll_joint = lerp(-0.20, -0.28, k);
    p.j.left_elbow_joint = lerp(0.34, 0.55, k);
    p.j.right_elbow_joint = lerp(0.34, 0.55, k);
    p.j.left_hip_pitch_joint = p.j.right_hip_pitch_joint = lerp(-0.12, -1.05 * depth, k);
    p.j.left_knee_joint = p.j.right_knee_joint = lerp(0.26, 1.60 * depth, k);
    p.j.left_ankle_pitch_joint = p.j.right_ankle_pitch_joint = lerp(-0.14, -0.58 * depth, k);
    p.pitch = lerp(0.02, 0.34 * depth, k);
  };
  if (u < 0.26) reach(smooth(u / 0.26), low);
  else if (u < 0.38) reach(1, low);
  else if (u < 0.58) reach(1 - smooth((u - 0.38) / 0.20), low);
  else if (u < 0.76) {                     // carry: object held at the chest
    reach(0, low);
    p.j.left_shoulder_pitch_joint = p.j.right_shoulder_pitch_joint = -0.62;
    p.j.left_elbow_joint = p.j.right_elbow_joint = 1.45;
    p.j.left_shoulder_roll_joint = 0.18; p.j.right_shoulder_roll_joint = -0.18;
    p.pitch = -0.06;
    if (s.travels) p.travel = 0.9 * (u - 0.58) / 0.18;
  } else {
    const k = smooth((u - 0.76) / 0.24);
    reach(k * 0.85, low);
    if (s.travels) p.travel = 0.9 * (1 - k);
  }
  p.j.waist_yaw_joint = 0.10 * Math.sin(t * 0.7 + s.phase);
}

/** Throwing / kicking / striking — a windup and a release, mirrored by seed. */
function ballistic(t, p, s) {
  const T = 2.2, u = (t % T) / T;
  const lead = s.variant % 2 ? 'left_' : 'right_';
  const off = lead === 'left_' ? 'right_' : 'left_';
  const sgn = lead === 'left_' ? 1 : -1;
  stance(p, 0.55);
  let k;
  if (u < 0.40) {                          // windup
    k = smooth(u / 0.40);
    p.j[lead + 'shoulder_pitch_joint'] = lerp(0.14, 1.65, k);
    p.j[lead + 'elbow_joint'] = lerp(0.34, 1.35, k);
    p.j.waist_yaw_joint = -sgn * 0.75 * k;
    p.j[lead + 'hip_pitch_joint'] = lerp(-0.12, -0.45, k);
    p.j[off + 'knee_joint'] = lerp(0.26, 0.75, k);
    p.pitch = -0.08 * k;
  } else if (u < 0.55) {                   // accelerate through release
    k = smooth((u - 0.40) / 0.15);
    p.j[lead + 'shoulder_pitch_joint'] = lerp(1.65, -1.75, k);
    p.j[lead + 'elbow_joint'] = lerp(1.35, 0.15, k);
    p.j.waist_yaw_joint = lerp(-sgn * 0.75, sgn * 0.55, k);
    p.j[lead + 'hip_pitch_joint'] = lerp(-0.45, -0.55, k);
    p.pitch = lerp(-0.08, 0.22, k);
  } else {                                 // follow-through and reset
    k = smooth((u - 0.55) / 0.45);
    p.j[lead + 'shoulder_pitch_joint'] = lerp(-1.75, 0.14, k);
    p.j[lead + 'elbow_joint'] = lerp(0.15, 0.34, k);
    p.j.waist_yaw_joint = sgn * 0.55 * (1 - k);
    p.pitch = 0.22 * (1 - k);
  }
  p.j[off + 'shoulder_pitch_joint'] = -0.45;
  p.j.left_shoulder_roll_joint = 0.24; p.j.right_shoulder_roll_joint = -0.24;
}

/** A recorded transition is a move BETWEEN two configurations; show both ends. */
function transition(t, p, s) {
  const T = 3.0, u = (t % T) / T;
  const k = u < 0.5 ? smooth(u / 0.5) : 1 - smooth((u - 0.5) / 0.5);
  const a = makePose(); stance(a, 1); idle(t, a, s);
  const b = makePose(); crouch(t, b, s);
  for (const n in p.j) p.j[n] = lerp(a.j[n], b.j[n], k);
  p.pitch = lerp(a.pitch, b.pitch, k);
}

/** Whole-body actions the corpus files under `action`: bends, reaches, twists. */
function action(t, p, s) {
  const T = 3.2, u = (t % T) / T;
  const k = u < 0.45 ? smooth(u / 0.45) : u < 0.60 ? 1 : 1 - smooth((u - 0.60) / 0.40);
  stance(p, 1);
  switch (s.variant % 4) {
    case 0:   // fold forward and reach the floor
      p.pitch = 0.95 * k;
      p.j.left_hip_pitch_joint = p.j.right_hip_pitch_joint = -0.12 - 0.55 * k;
      p.j.left_knee_joint = p.j.right_knee_joint = 0.26 + 0.35 * k;
      p.j.left_shoulder_pitch_joint = p.j.right_shoulder_pitch_joint = 0.14 - 0.85 * k;
      p.j.left_elbow_joint = p.j.right_elbow_joint = 0.34 * (1 - k);
      break;
    case 1:   // reach overhead
      p.j.left_shoulder_pitch_joint = p.j.right_shoulder_pitch_joint = 0.14 - 2.65 * k;
      p.j.left_shoulder_roll_joint = 0.20 + 0.22 * k;
      p.j.right_shoulder_roll_joint = -0.20 - 0.22 * k;
      p.j.left_elbow_joint = p.j.right_elbow_joint = 0.34 * (1 - k);
      p.pitch = -0.14 * k;
      break;
    case 2:   // torso twist and look behind
      p.j.waist_yaw_joint = 1.15 * k * (s.turnRate >= 0 ? 1 : -1);
      p.j.left_shoulder_pitch_joint = -0.55 * k + 0.14;
      p.j.right_shoulder_pitch_joint = -0.55 * k + 0.14;
      p.j.left_shoulder_roll_joint = 0.20 + 0.40 * k;
      p.j.right_shoulder_roll_joint = -0.20 - 0.40 * k;
      break;
    default:  // lateral bend, hands tracking down the flank
      p.roll = 0.34 * k * (s.variant % 2 ? 1 : -1);
      p.j.left_shoulder_roll_joint = 0.20 + 1.10 * k;
      p.j.right_shoulder_roll_joint = -0.20 - 0.20 * k;
      p.j.left_elbow_joint = 0.34 + 0.30 * k;
      break;
  }
  breathe(p, t, s);
}

const BEHAVIOURS = {
  walk: gait, jog: gait, run: gait, turn, jump, sit, crouch, kneel,
  allFours, climb, gesture, dance, manipulate, ballistic, transition,
  action, idle,
};

/**
 * A playable pose stream for one clip. Same interface as the real loaders:
 * `duration`, `frames`, `sample(t, pose)`, `provenance`.
 */
export class SynthesizedMotion {
  constructor(clip, actor) {
    this.clip = clip;
    this.cls = classify(clip);
    this.params = { ...parameters(clip, actor, this.cls), props: clip.props };
    this.fn = BEHAVIOURS[this.cls.kind] || idle;
    this.frames = clip.durationFrames || 300;
    this.duration = this.frames / PLAYBACK_FPS;
    this.provenance = 'synthesized';
    this.behaviour = this.cls.kind;
    this.approximation = this.cls.unsupported
      ? `body position "${clip.bodyPosition}" is outside the G1's 23-DoF kinematic range — shown as the nearest supported configuration`
      : this.cls.kind === 'kneel'
        ? 'the G1 has no knee-contact configuration — shown as the deepest supported squat'
        : null;
  }

  sample(t, p = makePose()) {
    resetPose(p);
    this.fn(t, p, this.params);
    if (!this.params.travels) p.travel = 0;
    return p;
  }
}

export { classify as classifyClip };
