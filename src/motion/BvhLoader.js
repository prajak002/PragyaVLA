/**
 * BvhLoader — parses the SOMA BVH files the corpus references
 * (`soma_uniform/bvh/<date>/<clip>.bvh`).
 *
 * Those files are NOT resident in this workspace, so this code path is dormant:
 * MotionLibrary probes for them, reports ASSET UNAVAILABLE when they are
 * missing, and never substitutes something else. The parser is here, complete
 * and reachable, so that dropping the BVH tree into public/motion/ is the only
 * step needed to drive the troupe from captured joint angles.
 *
 * It reads the real header — joint names, hierarchy, offsets, channel order and
 * frame time — and asserts nothing about them.
 */
export class BvhSkeleton {
  constructor(root, joints, frameTime, frames, channelCount) {
    this.root = root;
    this.joints = joints;              // flat list, parse order == channel order
    this.byName = new Map(joints.map((j) => [j.name, j]));
    this.frameTime = frameTime;
    this.frames = frames;              // Float32Array, frames * channelCount
    this.channelCount = channelCount;
    this.frameCount = frames.length / channelCount;
    this.duration = this.frameCount * frameTime;
  }

  /** Channel values for one frame, keyed by joint name. */
  frame(i) {
    const f = Math.max(0, Math.min(this.frameCount - 1, i | 0));
    const base = f * this.channelCount;
    const out = new Map();
    for (const j of this.joints) {
      const v = {};
      for (let c = 0; c < j.channels.length; c++) v[j.channels[c]] = this.frames[base + j.channelOffset + c];
      out.set(j.name, v);
    }
    return out;
  }
}

export function parseBvh(text) {
  const tok = text.split(/\s+/).filter(Boolean);
  let i = 0;
  const next = () => tok[i++];
  const expect = (w) => {
    const t = next();
    if (t !== w) throw new Error(`BVH: expected "${w}" at token ${i - 1}, found "${t}"`);
  };

  if (next() !== 'HIERARCHY') throw new Error('BVH: file does not start with HIERARCHY');
  const joints = [];
  let channelOffset = 0;

  function parseJoint(parent) {
    const kind = next();                       // ROOT | JOINT | End
    const name = kind === 'End' ? `${parent.name}_End` : next();
    if (kind === 'End') next();                // "Site"
    expect('{');
    expect('OFFSET');
    const offset = [+next(), +next(), +next()];
    const node = { name, parent, offset, channels: [], channelOffset: 0, children: [], isEnd: kind === 'End' };
    if (parent) parent.children.push(node);
    if (tok[i] === 'CHANNELS') {
      next();
      const n = +next();
      for (let c = 0; c < n; c++) node.channels.push(next());
      node.channelOffset = channelOffset;
      channelOffset += n;
    }
    joints.push(node);
    while (tok[i] !== '}') parseJoint(node);
    expect('}');
    return node;
  }

  const root = parseJoint(null);
  expect('MOTION');
  expect('Frames:');
  const frameCount = +next();
  expect('Frame'); expect('Time:');
  const frameTime = +next();

  const data = new Float32Array(frameCount * channelOffset);
  for (let f = 0; f < data.length; f++) {
    const v = tok[i++];
    if (v === undefined) throw new Error(`BVH: motion block ended early at value ${f} of ${data.length}`);
    data[f] = +v;
  }
  return new BvhSkeleton(root, joints.filter((j) => j.channels.length), frameTime, data, channelOffset);
}

export async function loadBvh(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`BVH unavailable: ${url} (${res.status})`);
  return parseBvh(await res.text());
}
