/**
 * MotionLibrary — decides what actually drives a humanoid, and says so.
 *
 * Resolution order, highest fidelity first:
 *   1. motion/g1/*.bin     the corpus's retargeted G1 joint stream, resident
 *   2. g1/csv/…            a per-clip CSV joint stream, if one is supplied
 *   3. soma_uniform/bvh/…  a captured skeleton, retargeted here
 *   4. metadata synthesis  derived from the clip's recorded descriptors
 *
 * A clip whose stream is missing is reported per clip and shown in the UI —
 * never papered over, and never resolved by playing some other clip's motion.
 *
 * Residency is read from public/motion/index.json (a flat list of the relative
 * paths present) so a missing corpus costs one request, not 384 failures. Drop
 * the trees under public/motion/ with an index.json beside them and the whole
 * troupe switches to captured motion with no code change.
 */
import { SynthesizedMotion } from './Synthesizer.js';
import { loadG1Bin } from './G1BinLoader.js';
import { loadG1Csv } from './G1CsvLoader.js';
import { loadBvh } from './BvhLoader.js';
import { MotionRetargeter } from './Retargeter.js';
import { PLAYBACK_FPS } from '../data/Dataset.js';

export const PROVENANCE = {
  'g1-bin': { label: 'RECORDED G1 JOINT STREAM', short: 'RECORDED', captured: true },
  'g1-csv': { label: 'G1 JOINT STREAM', short: 'RECORDED', captured: true },
  'soma-bvh': { label: 'SOMA BVH → G1 RETARGET', short: 'RETARGETED', captured: true },
  synthesized: { label: 'POSE SYNTHESIS FROM METADATA', short: 'SYNTHESIZED', captured: false },
  unavailable: { label: 'ASSET UNAVAILABLE', short: 'UNAVAILABLE', captured: false },
};

export class MotionLibrary {
  constructor(dataset, { root = 'motion/', maxCached = 96 } = {}) {
    this.dataset = dataset;
    this.root = root;
    this.maxCached = maxCached;
    this.cache = new Map();
    this.resident = null;              // Set of relative paths, or null if none
    this.residencyChecked = false;
    this.errors = [];
  }

  /** One request. A missing index means: no captured motion is present. */
  async checkResidency() {
    if (this.residencyChecked) return this.resident;
    this.residencyChecked = true;
    try {
      const res = await fetch(`${this.root}index.json`);
      if (res.ok) {
        const doc = await res.json();
        const paths = Array.isArray(doc) ? doc : doc.files || [];
        this.resident = new Set(paths);
      }
    } catch { /* no captured corpus present — synthesis it is */ }
    return this.resident;
  }

  has(path) { return !!path && !!this.resident?.has(path); }

  /** What WOULD drive this clip, without loading anything. For the HUD. */
  provenanceOf(clip) {
    if (this.has(clip.sources?.g1Bin)) return 'g1-bin';
    if (this.has(clip.sources?.g1Csv)) return 'g1-csv';
    if (this.has(clip.sources?.somaUniformBvh)) return 'soma-bvh';
    return 'synthesized';
  }

  /** Corpus-wide residency summary, shown verbatim in the data panel. */
  residencySummary() {
    const clips = this.dataset.clips;
    let bin = 0, g1 = 0, bvh = 0;
    for (const c of clips) {
      if (this.has(c.sources?.g1Bin)) bin++;
      else if (this.has(c.sources?.g1Csv)) g1++;
      else if (this.has(c.sources?.somaUniformBvh)) bvh++;
    }
    return {
      sampled: clips.length,
      g1Bin: bin,
      g1Csv: g1,
      somaBvh: bvh,
      synthesized: clips.length - bin - g1 - bvh,
      residentFiles: this.resident ? this.resident.size : 0,
    };
  }

  async load(clip) {
    if (this.cache.has(clip.id)) return this.cache.get(clip.id);
    await this.checkResidency();
    const actor = this.dataset.actor(clip.actorUid);
    let motion = null;

    const binPath = clip.sources?.g1Bin;
    if (this.has(binPath)) {
      // A RESIDENT RECORDING IS NEVER SUBSTITUTED. Synthesis exists for corpora
      // that ship no joint data; when the joint stream is right there and the
      // fetch merely failed, quietly inventing a motion is the worst outcome
      // available — the panel goes on showing a real instruction while the
      // robot performs something nobody recorded, and nothing on screen says
      // so. One retry for a dropped request, then fail and say which clip.
      for (let attempt = 0; attempt < 2 && !motion; attempt++) {
        try {
          motion = await loadG1Bin(this.root + binPath, clip);
        } catch (e) {
          this.errors.push({ clip: clip.id, path: binPath, error: e.message, attempt });
          if (attempt === 1) {
            throw new Error(
              `recorded motion for clip ${clip.id} (${binPath}) is resident but did not load: `
              + `${e.message}. Refusing to substitute a synthesized motion under its instruction.`);
          }
        }
      }
    }

    const g1Path = clip.sources?.g1Csv;
    if (!motion && this.has(g1Path)) {
      try {
        motion = await loadG1Csv(this.root + g1Path, { fps: PLAYBACK_FPS, clip });
      } catch (e) { this.errors.push({ clip: clip.id, path: g1Path, error: e.message }); }
    }
    if (!motion) {
      const bvhPath = clip.sources?.somaUniformBvh;
      if (this.has(bvhPath)) {
        try {
          motion = new MotionRetargeter(await loadBvh(this.root + bvhPath));
        } catch (e) { this.errors.push({ clip: clip.id, path: bvhPath, error: e.message }); }
      }
    }
    if (!motion) motion = new SynthesizedMotion(clip, actor);

    motion.clip = clip;
    motion.actor = actor;
    if (this.cache.size >= this.maxCached) this.cache.delete(this.cache.keys().next().value);
    this.cache.set(clip.id, motion);
    return motion;
  }
}
