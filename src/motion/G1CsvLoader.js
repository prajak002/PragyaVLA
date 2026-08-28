/**
 * G1CsvLoader — reads the per-clip G1 joint files the corpus references
 * (`g1/csv/<date>/<clip>.csv`), the retargeted-to-G1 stream that is the most
 * direct source this application could play.
 *
 * Those files are not resident here. Rather than guess a column layout, this
 * loader is driven entirely by the file's own header row and FAILS LOUDLY,
 * naming what it found, if the header does not carry recognisable G1 joints.
 * A silently mis-mapped column is a robot that moves wrongly while looking fine.
 */
import { G1_JOINTS, makePose } from './Pose.js';

/** Accepts `left_knee_joint`, `left_knee`, `leftKnee`, `l_knee`, with any case. */
function normalise(col) {
  return col.trim().toLowerCase()
    .replace(/[\s-]+/g, '_')
    .replace(/^l_/, 'left_').replace(/^r_/, 'right_')
    .replace(/_joint$/, '')
    .replace(/([a-z])([A-Z])/g, '$1_$2');
}

const CANON = new Map(G1_JOINTS.map((j) => [normalise(j), j]));

/** Root columns, if the file carries them. All optional. */
const ROOT_KEYS = {
  x: ['root_x', 'base_x', 'pos_x', 'px'],
  y: ['root_y', 'base_y', 'pos_y', 'py'],
  z: ['root_z', 'base_z', 'pos_z', 'pz'],
  yaw: ['root_yaw', 'base_yaw', 'yaw'],
  pitch: ['root_pitch', 'base_pitch', 'pitch'],
  roll: ['root_roll', 'base_roll', 'roll'],
};

export class G1CsvMotion {
  constructor({ columns, rows, jointColumns, rootColumns, fps, clip }) {
    this.columns = columns;
    this.rows = rows;                       // Float32Array[frames][cols], flat
    this.jointColumns = jointColumns;       // g1 joint name -> column index
    this.rootColumns = rootColumns;
    this.stride = columns.length;
    this.frameCount = rows.length / this.stride;
    this.fps = fps;
    this.duration = this.frameCount / fps;
    this.frames = this.frameCount;
    this.clip = clip;
    this.provenance = 'g1-csv';
    this.behaviour = 'recorded';
    this.approximation = null;
  }

  sample(t, p = makePose()) {
    const f = Math.min(this.frameCount - 1, Math.max(0, Math.floor(t * this.fps)));
    const b = f * this.stride;
    for (const [joint, col] of this.jointColumns) p.j[joint] = this.rows[b + col];
    const r = this.rootColumns;
    // The URDF frame is Z-up: the file's Z is height, its X/Y are the floor.
    if (r.x !== undefined) p.travel = this.rows[b + r.x];
    if (r.y !== undefined) p.strafe = this.rows[b + r.y];
    if (r.yaw !== undefined) p.yaw = this.rows[b + r.yaw];
    if (r.pitch !== undefined) p.pitch = this.rows[b + r.pitch];
    if (r.roll !== undefined) p.roll = this.rows[b + r.roll];
    // Height is still solved from forward kinematics, so a file recorded on a
    // differently-calibrated floor cannot bury or float the robot.
    p.mode = 'contact';
    return p;
  }
}

export function parseG1Csv(text, { fps, clip }) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length);
  if (!lines.length) throw new Error('G1 CSV: file is empty');
  const columns = lines[0].split(',').map((c) => c.trim());

  const jointColumns = new Map();
  columns.forEach((c, i) => {
    const g1 = CANON.get(normalise(c));
    if (g1 && !jointColumns.has(g1)) jointColumns.set(g1, i);
  });
  if (jointColumns.size < 12) {
    throw new Error(
      `G1 CSV: header does not name G1 joints — matched ${jointColumns.size} of ${G1_JOINTS.length}. ` +
      `Header was: ${columns.slice(0, 12).join(', ')}${columns.length > 12 ? ', …' : ''}. ` +
      'Refusing to guess a column order.'
    );
  }

  const rootColumns = {};
  for (const [key, names] of Object.entries(ROOT_KEYS)) {
    const i = columns.findIndex((c) => names.includes(normalise(c)));
    if (i >= 0) rootColumns[key] = i;
  }

  const stride = columns.length;
  const rows = new Float32Array((lines.length - 1) * stride);
  for (let r = 1; r < lines.length; r++) {
    const parts = lines[r].split(',');
    for (let c = 0; c < stride; c++) rows[(r - 1) * stride + c] = parseFloat(parts[c]);
  }
  return new G1CsvMotion({ columns, rows, jointColumns, rootColumns, fps, clip });
}

export async function loadG1Csv(url, opts) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`G1 CSV unavailable: ${url} (${res.status})`);
  return parseG1Csv(await res.text(), opts);
}
