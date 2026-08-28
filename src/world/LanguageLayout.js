/**
 * LanguageLayout — the floor plan, organised by LANGUAGE.
 *
 * This replaces the category-per-bay plan. The argument for the change is the
 * thesis of the whole piece: nobody instructs a humanoid by picking a category
 * from a menu. They speak to it, in their own language, and the machine has to
 * turn that into movement. So language is the axis the floor is cut along —
 * five columns, one per language the corpus records — and motion category is
 * demoted to a property of an individual clip rather than a place you stand in.
 *
 * Each column is a dense grid of humanoids, every one carrying a DIFFERENT clip
 * captioned in that column's language. With 40 per column that is 200 distinct
 * motions on the floor at once, and no two robots doing the same thing.
 */
import { Vector3 } from 'three';

/** Column geometry, in metres. */
// Narrow and deep, so each language reads as a COLUMN receding from the camera
// rather than a wide rank. Spacing is tight on purpose: the reference is a
// dense crowd, and spreading 200 robots over ninety metres forced the camera so
// far back that every one of them became a pale smudge.
export const COL_WIDTH = 5;        // humanoids across a column
export const CELL_X = 1.45;        // spacing across
export const CELL_Z = 1.95;        // spacing back
export const COLUMN_GAP = 3.4;     // clear aisle between languages
export const CARPET_RADIUS = 3.8;  // the PRAGYA mat, in front of the columns
export const FRONT_Z = 9.0;        // where the first row starts, beyond the mat

/**
 * One restrained hue per language, used only for the column label and the
 * nameplate rule. The robots themselves stay identical — the whole point is
 * that the same machine behaves differently because it was told something
 * different, so tinting them by language would argue the opposite.
 */
const LANG_ACCENT = {
  en: '#3f6f9f', hi: '#a4603f', bn: '#3f8f6f', ta: '#8f4f7f', te: '#7f6f3f',
};

export function buildLanguageLayout(dataset, { perColumn = 40, cols = COL_WIDTH } = {}) {
  const languages = dataset.languages;
  const n = languages.length;
  const rows = Math.ceil(perColumn / cols);
  const columnW = (cols - 1) * CELL_X;
  const pitch = columnW + COLUMN_GAP;
  const spanX = (n - 1) * pitch;

  const columns = languages.map((lang, i) => {
    const x0 = -spanX / 2 + i * pitch;
    const slots = [];
    for (let k = 0; k < perColumn; k++) {
      const c = k % cols;
      const r = Math.floor(k / cols);
      slots.push(new Vector3(
        x0 - columnW / 2 + c * CELL_X,
        0,
        FRONT_Z + r * CELL_Z,
      ));
    }
    return {
      index: i,
      id: lang.id,
      name: lang.name,
      nativeName: lang.nativeName,
      accent: LANG_ACCENT[lang.id] || '#5f7f8f',
      isSource: lang.isSource,
      centerX: x0,
      width: columnW,
      depth: (rows - 1) * CELL_Z,
      // Over the middle of the column, not its front edge — at the front it
      // stood a few metres from the camera and filled half the frame.
      label: new Vector3(x0, 3.05, FRONT_Z + ((rows - 1) * CELL_Z) * 0.5),
      slots,
      count: perColumn,
    };
  });

  return {
    columns,
    languages,
    perColumn,
    rows,
    total: perColumn * n,
    carpetRadius: CARPET_RADIUS,
    /** Extent of the populated floor, for camera framing and fog. */
    spanX: spanX + columnW + 4,
    spanZ: FRONT_Z + (rows - 1) * CELL_Z + 4,
  };
}

/**
 * Each humanoid stands on its slot and faces the viewer. Recorded clips carry
 * their own root path, which is laid down from the slot; the small deterministic
 * jitter keeps the grid from reading as a parade without losing the columns.
 */
export function stageForSlot(column, slot, k, rnd) {
  return {
    position: slot.clone().add(new Vector3((rnd() - 0.5) * 0.30, 0, (rnd() - 0.5) * 0.34)),
    // Facing -Z, toward the carpet and the camera, with a few degrees of scatter.
    heading: -Math.PI / 2 + (rnd() - 0.5) * 0.26,
    pathLength: 2.0,
    pathWidth: 0.7,
    phase: rnd(),
  };
}
