/**
 * Layout — where everything stands, computed from the corpus.
 *
 * The zones are NOT a fixed list. They are one per package actually present in
 * atlas.json, sized and populated in proportion to how much of the corpus each
 * package holds. Rebuild the atlas from a different CSV and the facility
 * rearranges itself.
 *
 * A note on the taxonomy, because it matters for reading the scene: the
 * BONE-SEED corpus organises into 8 packages / 20 categories — Locomotion,
 * Communication, Interactions, Dances, Gaming, Everyday, Sport, Other. There is
 * no Combat, Exercise, Posture, Affective or Mimicry package in this data, so
 * there is no zone for one.
 */
import { Vector3 } from 'three';

export const ARENA_RADIUS = 15;      // PRAGYA carpet
export const FENCE_RADIUS = 19.5;    // safety fence around the arena
export const ATLAS_RADIUS = 10.5;    // ring of atlas pylons
export const ZONE_RADIUS = 34;       // zone centres
export const HALL_HALF = 56;         // interior half-extent
export const WALL_HEIGHT = 18;
export const BALCONY_Y = 6.4;

/** Restrained, distinguishable, and legible against a dark floor. */
const ACCENTS = [
  '#5fd0c4', '#7ea6e0', '#d59a5c', '#b98ed0',
  '#6fbf7a', '#dd8f8f', '#c9c273', '#8fa3b0',
];

/** How many humanoids a zone gets. Share of corpus, damped, floor of 2. */
function allocate(packages, total, min = 2) {
  const w = packages.map((p) => Math.sqrt(p.count));
  const sum = w.reduce((a, b) => a + b, 0);
  const spare = total - min * packages.length;
  const raw = w.map((x) => (x / sum) * spare);
  const out = raw.map((r) => min + Math.floor(r));
  // Hand the rounding remainder to the largest fractional parts.
  let left = total - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i]).sort((a, b) => b[0] - a[0]);
  for (let i = 0; left > 0; i++, left--) out[order[i % order.length][1]]++;
  return out;
}

export function buildLayout(dataset, { humanoids = 26 } = {}) {
  const packages = dataset.packages;
  const n = packages.length;
  const counts = allocate(packages, humanoids);

  const zones = packages.map((p, i) => {
    // Start at "north" and go clockwise, so the largest package (first, since
    // the atlas is count-sorted) sits directly ahead on the opening shot.
    const angle = -Math.PI / 2 + (i / n) * Math.PI * 2;
    const center = new Vector3(Math.cos(angle) * ZONE_RADIUS, 0, Math.sin(angle) * ZONE_RADIUS);
    // Zone floor scales with corpus share, within readable bounds.
    const share = p.count / dataset.meta.rows;
    const width = 15 + Math.min(9, share * 26);
    const depth = 13 + Math.min(7, share * 20);
    return {
      index: i,
      id: p.id,
      name: p.name,
      count: p.count,
      categories: p.categories,
      facets: p.facets,
      accent: ACCENTS[i % ACCENTS.length],
      angle,
      center,
      /** Unit vector from the zone toward the arena — the "front" of the pad. */
      inward: new Vector3(-Math.cos(angle), 0, -Math.sin(angle)),
      // Two different things, and conflating them was a bug:
      //   heading  — a WORLD XZ angle, (cos h, sin h). Humanoids face along it.
      //   groupYaw — a three.js Object3D.rotation.y, whose forward is local -Z.
      // For a pad whose forward must point at the arena, groupYaw = pi/2 - angle.
      heading: angle + Math.PI,
      groupYaw: Math.PI / 2 - angle,
      width,
      depth,
      humanoids: counts[i],
      pylon: new Vector3(Math.cos(angle) * ATLAS_RADIUS, 0, Math.sin(angle) * ATLAS_RADIUS),
    };
  });

  return {
    zones,
    totalHumanoids: counts.reduce((a, b) => a + b, 0),
    arenaRadius: ARENA_RADIUS,
    fenceRadius: FENCE_RADIUS,
    hallHalf: HALL_HALF,
  };
}

/**
 * Each humanoid gets its own small stage inside its zone: an offset, a heading
 * and a closed path it travels along. Locomotion clips walk their path; static
 * clips ignore it. Positions are jittered deterministically so a zone reads as
 * a working floor, never a grid.
 */
export function stagesFor(zone, count, rnd) {
  const stages = [];
  const cols = Math.ceil(Math.sqrt(count));
  for (let i = 0; i < count; i++) {
    const col = i % cols, row = Math.floor(i / cols);
    const rows = Math.ceil(count / cols);
    const u = cols > 1 ? col / (cols - 1) - 0.5 : 0;
    const v = rows > 1 ? row / (rows - 1) - 0.5 : 0;
    const jx = (rnd() - 0.5) * 0.42, jz = (rnd() - 0.5) * 0.42;
    const local = new Vector3(
      (u + jx) * zone.width * 0.60,
      0,
      (v + jz) * zone.depth * 0.58,
    );
    // Pad-local -> world, using the SAME mapping three applies to the zone
    // group (rotation.y = groupYaw): x' = lx*cos + lz*sin, z' = -lx*sin + lz*cos.
    // Rotating by the wrong convention here puts humanoids off their own pads.
    const c = Math.cos(zone.groupYaw), s = Math.sin(zone.groupYaw);
    const pos = new Vector3(
      zone.center.x + local.x * c + local.z * s,
      0,
      zone.center.z - local.x * s + local.z * c,
    );
    stages.push({
      position: pos,
      // Mostly facing the arena, but never all the same way.
      heading: zone.heading + (rnd() - 0.5) * 1.5,
      // A closed lap, so travelling clips stay on their own patch of floor.
      pathLength: 3.4 + rnd() * 3.2,
      pathWidth: 1.1 + rnd() * 1.4,
      phase: rnd(),
    });
  }
  return stages;
}
