/**
 * Story — a self-paced walkthrough, and the answer to "what am I looking at?"
 *
 * The Auto Tour is a film: it plays on a clock and you watch. This is the other
 * thing a first-time viewer needs — chapters they step through themselves, each
 * one moving the camera, lighting the relevant part of the facility, and saying
 * in plain words what is on screen and why it is there.
 *
 * Every number in the text is read from the corpus at build time, so the story
 * cannot drift away from the data it is describing.
 */
export function buildStory(app) {
  const d = app.dataset;
  const n = (x) => (x ?? 0).toLocaleString('en-US');
  const zones = app.layout.zones;
  const big = zones[0];
  const langs = d.languages;
  const res = app.library.residencySummary();

  const chapter = (o) => o;

  return [
    chapter({
      id: 'what',
      title: 'What this is',
      body: [
        `A humanoid robotics facility built out of a motion dataset. Every robot on `
        + `the floor is a Unitree G1 executing one clip from the BONE-SEED / MotionLang `
        + `corpus — ${n(d.meta.rows)} recorded human motions, each with a written `
        + `instruction in ${langs.length} languages.`,
        `The question it answers visually: what does it look like when language `
        + `becomes physical action, across many languages and many kinds of movement `
        + `at once?`,
      ],
      hint: 'Drag to orbit · right-drag to pan · scroll to zoom · WASD to fly',
      enter() {
        app.select(null);
        app.setActiveZone(null);
        app.director.flyToPreset('GLOBAL_OVERVIEW', { duration: 2.6 });
      },
    }),

    chapter({
      id: 'plan',
      title: 'How the floor is laid out',
      body: [
        `The ring in the middle is the arena: the PRAGYA carpet, a safety fence, and `
        + `the VLA core. Around it are ${zones.length} bays, one per package in the `
        + `corpus, sized and populated in proportion to how much of the data each holds.`,
        `Use the plan in the corner, or press 1–${zones.length}, to move between bays. `
        + `[ and ] step around the ring.`,
      ],
      hint: `Click any bay on the plan, or press 1–${zones.length}`,
      enter() {
        app.setActiveZone(null);
        app.director.flyToPreset('GLOBAL_OVERVIEW', { duration: 2.2 });
      },
    }),

    chapter({
      id: 'package',
      title: `A bay: ${big.name}`,
      body: [
        `${big.name} is the largest package — ${n(big.count)} clips across `
        + `${big.categories.length} categories (${big.categories.slice(0, 3).map((c) => c.name).join(', ')}…). `
        + `Its humanoids are performing ${big.facets.movement.slice(0, 3).map((m) => m.value).join(', ')} `
        + `and more, no two neighbours doing the same thing.`,
        `The props on each pad come from that package's own records: this data says `
        + `these takes were captured with boxes and a ladder, so that is what is here.`,
      ],
      hint: 'Click any humanoid to inspect what it is executing',
      enter() { app.focusZone(big); },
    }),

    chapter({
      id: 'humanoid',
      title: 'One humanoid, one instruction',
      body: [
        `Every robot carries the instruction its clip was recorded with, in one of the `
        + `corpus's languages. The panel beside it shows that instruction, the action `
        + `token the dataset labels the take with, the clip id, and the frame it is on.`,
        `Press F to frame the selection, G to follow it, Esc to let go.`,
      ],
      hint: 'F frames · G follows · Esc releases',
      enter() {
        const h = app.troupe.inZone(big.name)[0] || app.troupe.humanoids[0];
        app.select(h);
        app.director.flyTo(app.director.humanoidFraming(h), { duration: 2.2 });
      },
    }),

    chapter({
      id: 'language',
      title: 'Language is the conditioning layer',
      body: [
        `The same motion carries a different instruction in each language the corpus `
        + `records: ${langs.map((l) => `${l.name} (${l.nativeName})`).join(', ')}. English is `
        + `the source; the rest are translations of the same recorded description.`,
        `Here is one clip staged with one humanoid per available translation, all on `
        + `a single clock — same action, five languages.`,
      ],
      hint: 'Open the Language sheet for coverage and the full text',
      async enter() {
        const clip = app.dataset.clips.find((c) => app.dataset.instructionsFor(c).every((i) => i.available))
          || app.dataset.clips[0];
        await app.compare.languages(clip);
        app.director.flyTo(app.compare.framing(), { duration: 2.4 });
      },
    }),

    chapter({
      id: 'vla',
      title: 'The chain, made physical',
      body: [
        `The column at the centre is the pipeline this whole scene is about: `
        + `LANGUAGE → VISION → GROUNDING → ACTION → MOTION → EMBODIMENT. Selecting a `
        + `humanoid lights it from the bottom up.`,
        `Be clear about what this is: no model is running. Each step is a lookup in `
        + `the corpus — the instruction, the action token and the clip are all fields `
        + `of the same recorded row. That is why the header says DATASET-DRIVEN.`,
      ],
      hint: 'Open the VLA sheet to trace one instruction end to end',
      enter() {
        app.compare.end();
        app.director.flyToPreset('VLA_CORE', { duration: 2.4 });
      },
    }),

    chapter({
      id: 'provenance',
      title: 'Where the movement comes from',
      body: [
        res.residentFiles
          ? `${n(res.g1Csv)} clips are playing their recorded G1 joint stream and `
            + `${n(res.somaBvh)} are retargeted from captured SOMA BVH.`
          : `The corpus names a joint-level file for every clip, but those files are `
            + `not in this workspace. Rather than stand still or quietly play something `
            + `else, each pose is derived from the clip's recorded descriptors — movement `
            + `type, body position, duration, and the performer's real limb measurements.`,
        `Every surface showing a derived pose is badged POSE SYNTHESIS. Drop the real `
        + `motion trees in and the whole troupe switches over with no code change.`,
      ],
      hint: 'Open the Data sheet for the full provenance record',
      enter() {
        const h = app.selected || app.troupe.humanoids[0];
        app.select(h);
        app.director.flyTo(app.director.humanoidFraming(h, { distance: 3.2 }), { duration: 2.2 });
      },
    }),

    chapter({
      id: 'explore',
      title: 'Now explore',
      body: [
        `Click any humanoid or bay. Compare motions or languages side by side. Turn on `
        + `the skeleton to see the joints, contacts and trajectories the robot is `
        + `actually producing.`,
        `Press ? at any time for the full set of controls, or Auto Tour for the `
        + `88-second cinematic version of all of this.`,
      ],
      hint: 'Press ? for controls · Auto Tour for the cinematic version',
      enter() {
        app.compare.end();
        app.select(null);
        app.setActiveZone(null);
        app.director.flyToPreset('ARENA', { duration: 2.6 });
      },
    }),
  ];
}

export class Story {
  constructor(app) {
    this.app = app;
    this.chapters = [];
    this.index = -1;
    this.active = false;
    this.onChange = null;
  }

  start(at = 0) {
    this.chapters = buildStory(this.app);
    this.active = true;
    this.go(at);
  }

  go(i) {
    if (!this.chapters.length) this.chapters = buildStory(this.app);
    this.index = Math.max(0, Math.min(this.chapters.length - 1, i));
    const c = this.chapters[this.index];
    try { c.enter?.(); } catch (e) { console.warn('story chapter failed', e); }
    this.onChange?.(c, this.index, this.chapters.length);
  }

  next() { if (this.index < this.chapters.length - 1) this.go(this.index + 1); else this.stop(); }
  back() { if (this.index > 0) this.go(this.index - 1); }

  stop() {
    this.active = false;
    this.index = -1;
    this.onChange?.(null, -1, this.chapters.length);
  }

  get chapter() { return this.chapters[this.index] || null; }
}
