/**
 * LanguageLayout — five square platforms in a ring, one per language.
 *
 * Language is the axis the floor is cut along: nobody instructs a humanoid by
 * choosing a motion category, they speak to it. So each platform holds only
 * clips captioned in its own language, and motion category is a property of an
 * individual clip rather than a place you stand in.
 *
 * The five are arranged RADIALLY, not in a rank. A row reads as a chart; a ring
 * reads as a facility, keeps every platform the same distance from the central
 * VLA strand, and lets one camera move take you round all five.
 *
 * Spacing is a deliberate middle: wide enough that every robot is individually
 * legible, tight enough that a platform reads as one dense group rather than a
 * scatter with holes in it.
 */
import { Vector3 } from 'three';

/**
 * Fallback platform size, used only if no floor plan states one. The real
 * counts come from public/data/floor.json, which is picked by hand and gives
 * each language as many humanoids as it has chosen motions — they are not
 * equal, and padding them to equal would mean inventing motions.
 */
export const PER_PLATFORM = 20;    // humanoids per language
export const GRID_COLS = 5;        // across the platform
export const CELL = 2.55;          // spacing, metres — legible but still a group
export const PLATFORM = 15.5;      // square platform edge, metres
/**
 * Height of a platform's walking surface above the hall floor.
 *
 * This is not decoration: GroundContactSolver plants the lower sole on a plane,
 * and if that plane is the hall floor while the robot is standing on a raised
 * slab, every humanoid sinks into its platform up to the ankle. Each stage
 * carries this as its `groundY`.
 */
export const PLATFORM_TOP = 0.222;
export const RING_RADIUS = 25.5;   // platform centre from the arena centre
export const ARENA_RADIUS = 12.5;  // the PRAGYA carpet
export const FENCE_RADIUS = 16.0;
// The hall has to contain a top-down opening shot. With a 33 m outer radius and
// a 17 m ceiling the camera ended up above the roof, looking through the truss.
export const HALL_HALF = 62;
export const WALL_HEIGHT = 27;

/** One restrained hue per language — used on the platform edge and its sign. */
const LANG_ACCENT = {
  en: '#5fd0c4', hi: '#e0a44f', bn: '#7ea6e0', ta: '#b98ed0', te: '#6fbf7a',
};

/**
 * @param {object} dataset
 * @param {{perPlatform?: number, counts?: Map<string, number>}} opts
 *   `counts` gives each language its own platform size. A language absent from
 *   it gets no platform at all rather than an empty one — a signed platform
 *   with nothing standing on it reads as a loading failure.
 */
export function buildLanguageLayout(dataset, { perPlatform = PER_PLATFORM, counts = null } = {}) {
  const languages = counts
    ? dataset.languages.filter((l) => (counts.get(l.id) || 0) > 0)
    : dataset.languages;
  const n = languages.length;

  const columns = languages.map((lang, i) => {
    const size = counts ? counts.get(lang.id) : perPlatform;
    const rows = Math.ceil(size / GRID_COLS);
    // Start at the far side and go clockwise, so the opening top-down shot has
    // the source language ahead and the ring reads left-to-right beneath it.
    const angle = -Math.PI / 2 + (i / n) * Math.PI * 2;
    const center = new Vector3(Math.cos(angle) * RING_RADIUS, 0, Math.sin(angle) * RING_RADIUS);
    // three.js Object3D forward is -Z; this yaw points a platform at the arena.
    const groupYaw = Math.PI / 2 - angle;

    const slots = [];
    const spanX = (GRID_COLS - 1) * CELL;
    const spanZ = (rows - 1) * CELL;
    for (let k = 0; k < size; k++) {
      const c = k % GRID_COLS;
      const r = Math.floor(k / GRID_COLS);
      // Platform-local, then rotated into world with three's own convention.
      const lx = -spanX / 2 + c * CELL;
      const lz = -spanZ / 2 + r * CELL;
      const cs = Math.cos(groupYaw), sn = Math.sin(groupYaw);
      slots.push(new Vector3(
        center.x + lx * cs + lz * sn,
        0,
        center.z - lx * sn + lz * cs,
      ));
    }

    return {
      index: i,
      id: lang.id,
      name: lang.name,
      nativeName: lang.nativeName,
      accent: LANG_ACCENT[lang.id] || '#8fa3b0',
      isSource: lang.isSource,
      angle,
      groupYaw,
      center,
      /** World heading that faces the arena, for the humanoids. */
      heading: angle + Math.PI,
      size: PLATFORM,
      width: spanX,
      depth: spanZ,
      slots,
      count: size,
      /** Where the platform's sign stands, at its outer edge. */
      sign: new Vector3(
        Math.cos(angle) * (RING_RADIUS + PLATFORM / 2 + 0.6),
        2.6,
        Math.sin(angle) * (RING_RADIUS + PLATFORM / 2 + 0.6),
      ),
    };
  });

  return {
    columns,
    languages,
    perPlatform,
    total: columns.reduce((t, c) => t + c.count, 0),
    arenaRadius: ARENA_RADIUS,
    fenceRadius: FENCE_RADIUS,
    ringRadius: RING_RADIUS,
    platform: PLATFORM,
    hallHalf: HALL_HALF,
    spanX: (RING_RADIUS + PLATFORM) * 2,
    spanZ: (RING_RADIUS + PLATFORM) * 2,
  };
}

/**
 * Each humanoid stands on its slot facing the arena, with a small deterministic
 * scatter so a platform reads as a working floor rather than a parade.
 */
export function stageForSlot(column, slot, k, rnd) {
  return {
    groundY: PLATFORM_TOP,
    position: slot.clone().add(new Vector3((rnd() - 0.5) * 0.34, 0, (rnd() - 0.5) * 0.34)),
    heading: column.heading + (rnd() - 0.5) * 0.5,
    pathLength: 2.2,
    pathWidth: 0.8,
    phase: rnd(),
  };
}
