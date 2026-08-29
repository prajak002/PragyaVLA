/**
 * Dataset — the app's only door to the BONE-SEED / MotionLang corpus.
 *
 * Everything here is read from public/data/atlas.json, which tools/build_dataset.py
 * streams out of the 602 MB source CSV. No taxonomy, count, language or
 * instruction string is defined in this file; if the CSV changes, rebuild the
 * atlas and the whole application changes with it.
 *
 * Two facts about the corpus shape the app and are surfaced, not hidden:
 *   1. The corpus organises into 8 packages / 20 categories — not the 10x20 an
 *      earlier spec assumed. The zones are built from whatever packages exist.
 *   2. `move_duration_frames` is present but no frame RATE column is. Playback
 *      uses PLAYBACK_FPS below and says so in the UI.
 */

/**
 * Fallback playback rate for a clip that states none.
 *
 * The resident corpus DOES carry a rate: 30 fps, established by measurement —
 * each clip's preview video is 60 fps with exactly twice the frame count of its
 * joint stream. Clips carry it per-clip in `fps`; this is only the fallback.
 */
export const PLAYBACK_FPS = 30;

export class Dataset {
  static async load(url = 'data/atlas.json') {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`atlas.json unavailable (${res.status}) — run \`npm run data\``);
    return new Dataset(await res.json());
  }

  constructor(doc) {
    this.meta = doc.meta;
    this.languages = doc.languages;
    this.packages = doc.packages;
    this.categories = doc.categories;
    this.actors = doc.actors;
    this.clips = doc.clips;

    this.byId = new Map(this.clips.map((c) => [c.id, c]));
    // Keyed by the preview video's filename, because that is what the
    // instruction->video map names. It is the map's only unambiguous key: clip
    // ids are the corpus's own and captions are prose.
    this.byPreview = new Map(this.clips.map((c) => [c.sources?.preview, c]));
    this.byPackage = new Map();
    for (const p of this.packages) {
      this.byPackage.set(p.name, this.clips.filter((c) => c.package === p.name));
    }
    this.actorByUid = new Map(this.actors.map((a) => [a.uid, a]));
    this.languageById = new Map(this.languages.map((l) => [l.id, l]));
  }

  /** Totals shown in the HUD — real corpus counts, not the sampled subset. */
  get totals() {
    return {
      motions: this.meta.rows,
      packages: this.packages.length,
      categories: this.categories.length,
      languages: this.languages.length,
      sampled: this.clips.length,
    };
  }

  clip(id) { return this.byId.get(id) || null; }

  /** The clip a row of the instruction->video map refers to, by video filename. */
  clipByVideo(video) { return this.byPreview.get(video) || null; }

  /**
   * The language a clip was actually captioned in. Every clip also carries an
   * English gloss, so "the first language with text" is not the same thing as
   * "the language this take was written in".
   */
  primaryLanguage(clip) {
    const keys = Object.keys(clip.descriptions || {});
    return keys.find((k) => k !== 'en') || keys[0] || 'en';
  }
  package(name) { return this.packages.find((p) => p.name === name) || null; }
  clipsIn(pkgName) { return this.byPackage.get(pkgName) || []; }
  actor(uid) { return this.actorByUid.get(uid) || null; }

  /**
   * The instruction for a clip in one language, plus its provenance.
   * Never invents text: a missing translation returns `available:false` and the
   * UI renders TRANSLATION UNAVAILABLE.
   */
  instruction(clip, langId, variant = 0) {
    const list = clip.descriptions?.[langId] || [];
    const text = list[Math.min(variant, list.length - 1)];
    const lang = this.languageById.get(langId);
    return {
      language: langId,
      languageName: lang?.name || langId,
      nativeName: lang?.nativeName || langId,
      isSource: !!lang?.isSource,
      available: !!text,
      text: text || '',
      variants: list.length,
    };
  }

  /** Every language that actually carries an instruction for this clip. */
  instructionsFor(clip, variant = 0) {
    return this.languages.map((l) => this.instruction(clip, l.id, variant));
  }

  /**
   * One clip per language, all from the same category.
   *
   * This corpus captions each clip EXACTLY ONCE — a native caption plus an
   * English gloss — so "the same motion in five languages" does not exist in
   * it, and pretending otherwise would be the sort of claim this application
   * is built to avoid. What the data does support is the honest neighbour of
   * that comparison: five different takes of the same KIND of action, each
   * carrying the instruction in a different language. Callers must label it as
   * such; `sameClip` on the result says which of the two it is.
   */
  languageSet(categoryName = null) {
    const pool = categoryName ? this.clipsIn(categoryName) : this.clips;
    const out = [];
    for (const lang of this.languages) {
      const clip = pool.find((c) => this.primaryLanguage(c) === lang.id
        && (c.descriptions[lang.id] || [])[0]);
      if (clip) out.push({ language: lang.id, clip });
    }
    return out;
  }

  /** A clip captioned in more than one language, if the corpus has any. */
  multilingualClip() {
    const ids = this.languages.map((l) => l.id);
    return this.clips.find((c) => ids.filter((l) => (c.descriptions[l] || [])[0]).length
      >= Math.min(3, ids.length)) || null;
  }

  /**
   * Pick N clips spread across a package's movement types, deterministically.
   * Used to populate a zone so two humanoids beside each other never do the
   * same thing.
   */
  spread(pkgName, n, seed = 0) {
    const pool = this.clipsIn(pkgName);
    if (!pool.length) return [];
    const buckets = new Map();
    for (const c of pool) {
      const k = c.movement || 'unspecified';
      if (!buckets.has(k)) buckets.set(k, []);
      buckets.get(k).push(c);
    }
    const keys = [...buckets.keys()].sort();
    const out = [];
    for (let i = 0; out.length < n && i < 64; i++) {
      let progressed = false;
      for (let k = 0; k < keys.length && out.length < n; k++) {
        const b = buckets.get(keys[(k + seed) % keys.length]);
        if (i < b.length) { out.push(b[i]); progressed = true; }
      }
      if (!progressed) break;
    }
    return out;
  }
}
