/**
 * gen_g1_lod.mjs — build a reduced-triangle G1 for distant instances.
 *
 * The shipped meshes are ~8,000 triangles per link, 161k per robot. That is the
 * right budget for a robot filling the frame and far too much for one that is
 * forty metres away and forty pixels tall — and with a troupe of 48, most of
 * them are always the second kind.
 *
 * This decimates every link once, offline, so the runtime pays nothing. Link
 * ORIGINS ARE UNTOUCHED: only the triangle count of the visual shell changes,
 * so the kinematics, the joint limits and the ground solver all still read the
 * manufacturer's geometry.
 *
 *   node tools/gen_g1_lod.mjs [ratio]      default 0.22
 */
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { SimplifyModifier } from 'three/examples/jsm/modifiers/SimplifyModifier.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '..', 'src', 'assets', 'g1', 'meshes');
const out = join(here, '..', 'src', 'assets', 'g1', 'meshes-lod');
const RATIO = Number(process.argv[2] || 0.22);

mkdirSync(out, { recursive: true });
const loader = new STLLoader();
const simplify = new SimplifyModifier();

/** Binary STL writer — same format in, same format out, so nothing else changes. */
function writeStl(geo) {
  const pos = geo.getAttribute('position');
  const tris = pos.count / 3;
  const buf = Buffer.alloc(84 + tris * 50);
  buf.write('pragya g1 lod', 0);
  buf.writeUInt32LE(tris, 80);
  let o = 84;
  const ax = [0, 0, 0], bx = [0, 0, 0], cx = [0, 0, 0];
  for (let t = 0; t < tris; t++) {
    for (let k = 0; k < 3; k++) {
      ax[k] = pos.getX(t * 3) * (k === 0 ? 1 : 0) || 0;
    }
    const p = [];
    for (let v = 0; v < 3; v++) p.push([pos.getX(t * 3 + v), pos.getY(t * 3 + v), pos.getZ(t * 3 + v)]);
    // Face normal from the winding.
    const u = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]];
    const w = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
    let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const len = Math.hypot(n[0], n[1], n[2]) || 1;
    n = n.map((x) => x / len);
    for (const x of n) { buf.writeFloatLE(x, o); o += 4; }
    for (const v of p) for (const x of v) { buf.writeFloatLE(x, o); o += 4; }
    buf.writeUInt16LE(0, o); o += 2;
  }
  return buf;
}

let before = 0, after = 0;
for (const f of readdirSync(src).filter((n) => /\.stl$/i.test(n)).sort()) {
  const raw = readFileSync(join(src, f));
  const geo = loader.parse(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const tris = geo.getAttribute('position').count / 3;
  before += tris;

  // SimplifyModifier collapses edges, so the geometry has to be welded first —
  // STL is a triangle soup with every vertex duplicated, and without this the
  // modifier has no edges to collapse and returns the input unchanged.
  const welded = mergeVertices(geo.toNonIndexed(), 1e-5);
  const verts = welded.getAttribute('position').count;
  const remove = Math.max(0, Math.floor(verts * (1 - RATIO)));

  let low;
  try {
    low = simplify.modify(welded, remove).toNonIndexed();
  } catch (e) {
    console.warn(`  ${f}: simplify failed (${e.message}); keeping full resolution`);
    low = geo;
  }
  low.computeVertexNormals();
  const lowTris = low.getAttribute('position').count / 3;
  after += lowTris;
  writeFileSync(join(out, f), writeStl(low));
  console.log(`  ${f.padEnd(36)} ${String(tris).padStart(6)} -> ${String(lowTris).padStart(6)}`);
}
console.log(`\nper robot: ${before.toLocaleString()} -> ${after.toLocaleString()} triangles `
  + `(${(100 * after / before).toFixed(0)}%)`);
