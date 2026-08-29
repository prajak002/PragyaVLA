/**
 * FloorPlan — the hand-picked floor, read from public/data/floor.json.
 *
 * The corpus holds a thousand instruction/video pairs and the floor holds a few
 * dozen, so SOMETHING has to choose. Every automatic rule tried here chose
 * badly: dealing in file order put calibration takes beside kicks, and ranking
 * by the build-time motion score filled the floor from one corner of the corpus
 * — big, fast, whole-body takes that are numerically distinct and read as a
 * crowd doing the same thing.
 *
 * So the choice is no longer made by the application. `floor.json` names the
 * exact rows of the instruction→video map that belong on each platform, in
 * order, and this module resolves each one to that video's own retargeted G1
 * joint stream. Nothing else reaches the floor.
 *
 * An entry that does not resolve is a FAILURE, not a gap to be quietly filled
 * with some other clip: a curated floor that silently substitutes is worse than
 * one that refuses to start, because you cannot see the substitution.
 */

export class FloorPlanError extends Error {}

/**
 * @param {import('./Dataset.js').Dataset} dataset
 * @returns {{ order: string[], byLanguage: Map<string, object[]>, total: number, source: string }}
 */
export async function loadFloorPlan(dataset, url = 'data/floor.json') {
  const res = await fetch(url);
  if (!res.ok) throw new FloorPlanError(`floor.json unavailable (${res.status})`);
  const doc = await res.json();
  const cols = doc.columns || {};

  const byLanguage = new Map();
  const missing = [];
  const misfiled = [];
  const seen = new Set();
  const duplicated = [];

  for (const [langId, videos] of Object.entries(cols)) {
    const clips = [];
    for (const video of videos) {
      const clip = dataset.clipByVideo(video);
      if (!clip) { missing.push(`${langId}: ${video}`); continue; }
      // The map says which language each row was captioned in. A row filed under
      // the wrong platform would put an instruction on a platform whose sign
      // says otherwise, which is the one claim this floor exists to make.
      const captioned = dataset.primaryLanguage(clip);
      if (captioned !== langId) misfiled.push(`${video} is captioned ${captioned}, listed under ${langId}`);
      if (seen.has(clip.id)) duplicated.push(`${video} appears more than once`);
      seen.add(clip.id);
      clips.push(clip);
    }
    if (clips.length) byLanguage.set(langId, clips);
  }

  const faults = [
    ...missing.map((m) => `no motion block for ${m}`),
    ...misfiled, ...duplicated,
  ];
  if (faults.length) {
    throw new FloorPlanError(
      `floor.json does not resolve (${faults.length}):\n  ${faults.join('\n  ')}`);
  }

  return {
    byLanguage,
    order: [...byLanguage.keys()],
    total: [...byLanguage.values()].reduce((n, c) => n + c.length, 0),
    source: doc.source || 'floor.json',
  };
}
