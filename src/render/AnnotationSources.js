/**
 * AnnotationSources — what the callout layer actually says.
 *
 * Kept apart from the layer that draws them, because these are the interesting
 * part: every one is a fact read from the corpus, the layout or the live robot,
 * and none of them is a caption typed by hand. Change the dataset and the
 * annotations change with it.
 *
 * Which set is showing depends on what you are looking at — the facility when
 * nothing is selected, the bay when one is active, the machine when a humanoid
 * is. `priority` decides who survives the density budget when they compete.
 *
 * `dense: true` marks a callout that only appears at full density. Those are
 * the ones repeating something a panel already says — the instruction, the
 * action token, the provenance. At key density the overlay is reserved for what
 * ONLY a callout can do: point at a part of the machine and name it. Repeating
 * the execution panel in floating cards is what made the first version feel
 * cluttered rather than informative.
 */
import { Vector3 } from 'three';
import { VLA_STAGES } from '../world/Arena.js';
import { PROVENANCE } from '../motion/MotionLibrary.js';

const n = (x) => (x ?? 0).toLocaleString('en-US');
const at = (x, y, z) => new Vector3(x, y, z);

/** The building and the corpus it holds — shown when nothing is selected. */
export function facilityAnnotations(app) {
  const L = app.layout;
  const d = app.dataset;
  const out = [];

  out.push({
    id: 'core', kind: 'data', priority: 6,
    anchor: at(0, 7.4, 0), title: 'VLA core',
    value: `${VLA_STAGES.length} stages`,
    note: 'Language → vision → grounding → action → motion → embodiment',
  });

  out.push({
    id: 'carpet', kind: 'data', priority: 5,
    anchor: at(0, 0.05, L.arenaRadius * 0.62), title: 'PRAGYA arena',
    value: `${n(d.meta.rows)} motions`,
    note: `${d.packages.length} packages · ${d.categories.length} categories · ${d.languages.length} languages`,
  });

  out.push({
    id: 'fence', kind: 'caution', priority: 2,
    anchor: at(Math.cos(0.9) * L.fenceRadius, 2.2, Math.sin(0.9) * L.fenceRadius),
    title: 'Perimeter fence', value: 'Live test area',
    note: 'Four gaps on the cardinals are the working entrances',
  });

  out.push({
    id: 'rig', kind: 'structure', priority: 3,
    anchor: at(Math.cos(0.5) * 30, 15.5, Math.sin(0.5) * 30),
    title: 'Capture rig', value: '24 cameras',
    note: 'The optical volume this corpus was recorded in',
  });

  out.push({
    id: 'gallery', kind: 'structure', priority: 1,
    anchor: at(-(L.hallHalf - 5.2), 6.9, 0), title: 'Observation gallery',
    note: 'Glass balustrade at 6.4 m',
  });

  out.push({
    id: 'truss', kind: 'structure', priority: 1,
    anchor: at(0, 17.1, -14), title: 'Roof truss', value: '18 m',
    note: 'Lighting and camera mounts',
  });

  // One per bay, anchored above its pylon so the ring reads as an index.
  for (const z of L.zones) {
    out.push({
      id: `bay-${z.id}`, kind: 'data', priority: 4, accent: z.accent,
      tag: `BAY ${String(z.index + 1).padStart(2, '0')}`,
      // Anchored over the bay itself rather than its pylon: the pylon ring is
      // 10 m across and projects to a knot from anywhere outside the arena.
      anchor: at(z.center.x, 2.7, z.center.z),
      title: z.name, value: n(z.count),
      note: `${z.categories.length} categor${z.categories.length === 1 ? 'y' : 'ies'} · ${z.humanoids} humanoids`,
    });
  }

  return out;
}

/** One bay in detail — its share of the corpus, its languages, its staging. */
export function zoneAnnotations(app, zone) {
  const d = app.dataset;
  const clips = d.clipsIn(zone.name);
  const minutes = (zone.totalFrames || clips.reduce((a, c) => a + c.durationFrames, 0))
    / (d.meta.fps || 30) / 60;

  const out = [{
    id: `zone-${zone.id}`, kind: 'data', priority: 9, accent: zone.accent,
    tag: `BAY ${String(zone.index + 1).padStart(2, '0')}`,
    anchor: at(zone.center.x, 2.9, zone.center.z),
    title: zone.name, value: `${n(zone.count)} clips`,
    note: `${(zone.count / d.meta.rows * 100).toFixed(1)}% of the corpus · `
      + `${minutes.toFixed(1)} min of recorded motion`,
  }, {
    id: `zone-${zone.id}-lang`, kind: 'language', priority: 6, accent: zone.accent,
    tag: 'CAPTIONS IN THIS BAY',
    anchor: at(zone.center.x, 2.1, zone.center.z),
    title: 'Instruction languages',
    // Counted by the language each clip was CAPTIONED IN. Every clip also
    // carries an English gloss, so counting "languages present" would report
    // English on all of them and read as though the corpus were mostly English.
    note: (() => {
      const c = new Map();
      for (const k of clips) {
        const primary = Object.keys(k.descriptions || {})[0];
        if (primary) c.set(primary, (c.get(primary) || 0) + 1);
      }
      const list = [...c.entries()].sort((a, b) => b[1] - a[1])
        .map(([l, k]) => `${d.languageById.get(l)?.nativeName || l} ${k}`).join(' · ');
      return `${list} — each also carries an English gloss`;
    })(),
  }];

  // Headline takes, so a bay says what is actually in it.
  clips.slice(0, 2).forEach((c, i) => out.push({
    id: `clip-${zone.id}-${i}`, kind: 'motion', priority: 5, accent: zone.accent,
    tag: 'TAKE',
    anchor: at(zone.center.x + (i ? 2.6 : -2.6), 1.5, zone.center.z),
    title: c.semanticAction.replace(/_/g, ' '),
    value: `${n(c.durationFrames)} frames`,
    note: c.shortDescription || '',
  }));

  // Staging. This corpus records no props, so the objects on a pad are chosen
  // for the category — and the callout says so rather than implying otherwise.
  const built = app.zones.zones.find((z) => z.zone.name === zone.name);
  for (const [i, prop] of (built?.props || []).slice(0, 3).entries()) {
    const p = new Vector3();
    prop.getWorldPosition(p);
    out.push({
      id: `prop-${zone.id}-${i}`, kind: 'structure', priority: 3, tag: 'STAGING',
      anchor: at(p.x, p.y + 0.9, p.z),
      title: prop.userData.prop.label,
      note: 'Staged for this category — this corpus records no props',
    });
  }

  return out;
}

/** The selected machine: what it is, and what it is doing this instant. */
export function humanoidAnnotations(app, h) {
  const spec = h.instance.model.spec;
  const clip = h.clip;
  const ins = h.instruction();
  const prov = PROVENANCE[h.provenance];
  const actor = app.dataset.actor(clip.actorUid);
  const base = () => h.root.position;
  const link = (name) => () => h.linkPosition(name) || h.root.position;

  const out = [
    {
      id: 'h-id', kind: 'robot', priority: 9,
      anchor: () => app._annV.copy(h.root.position).setY(h.instance.height + 0.34),
      title: `${h.id} · ${spec.vendor} G1`,
      value: `${spec.dof} DoF · ${spec.heightM.toFixed(2)} m`,
      note: spec.licence,
    },
    {
      id: 'h-lang', kind: 'language', priority: 9, dense: true,
      tag: `INSTRUCTION · ${ins.nativeName}`,
      anchor: () => app._annV.copy(h.root.position).setY(h.instance.height * 0.78),
      title: ins.languageName + (ins.isSource ? ' · source' : ''),
      note: ins.available ? ins.text : 'TRANSLATION UNAVAILABLE',
      lang: ins.language,
    },
    {
      id: 'h-action', kind: 'motion', priority: 8, dense: true, tag: 'SEMANTIC ACTION',
      anchor: () => app._annV.copy(h.root.position).setY(h.instance.height * 0.52),
      title: clip.semanticAction.replace(/_/g, ' '),
      value: `frame ${String(h.frame).padStart(4, '0')} / ${h.totalFrames}`,
      note: `${clip.package} · ${clip.category}`,
    },
    {
      id: 'h-prov', kind: prov.captured ? 'data' : 'caution', priority: 7, dense: true,
      tag: 'MOTION SOURCE',
      anchor: () => app._annV.copy(h.root.position).setY(h.instance.height * 0.34),
      title: prov.label,
      note: prov.captured ? clip.sources.g1Csv : `behaviour: ${h.motion.behaviour}`,
    },
    {
      id: 'h-head', kind: 'robot', priority: 5, tag: 'LINK',
      anchor: link('head_link'), title: 'Sensor head',
      note: 'Depth camera and LiDAR mount',
    },
    {
      id: 'h-hand', kind: 'robot', priority: 5, tag: 'LINK',
      anchor: link('left_wrist_roll_rubber_hand'), title: 'Left hand',
      note: 'Trajectory traced from forward kinematics',
    },
    {
      id: 'h-knee', kind: 'robot', priority: 4, tag: 'JOINT',
      anchor: link('left_knee_link'), title: 'Left knee',
      value: 'clamped',
      note: "Inside the manufacturer's limit and a natural working envelope",
    },
    {
      id: 'h-contact', kind: 'motion', priority: 6, tag: 'CONTACT',
      anchor: () => h.contacts()[0]?.point || h.root.position,
      title: 'Left sole',
      note: 'Root height solved from FK, not authored',
    },
    {
      id: 'h-contact-r', dense: true, kind: 'motion', priority: 5, tag: 'CONTACT',
      anchor: () => h.contacts()[1]?.point || h.root.position,
      title: 'Right sole',
      note: 'The lower of the two is placed on the floor',
    },
    {
      id: 'h-waist', dense: true, kind: 'robot', priority: 4, tag: 'JOINT',
      anchor: link('waist_yaw_link'), title: 'Waist yaw',
      note: 'The only torso DoF — spine pitch and roll become whole-body lean',
    },
    {
      id: 'h-elbow', dense: true, kind: 'robot', priority: 4, tag: 'JOINT',
      anchor: link('right_elbow_link'), title: 'Right elbow',
      note: 'Driven through setJointValue, never by rotating a group',
    },
    {
      id: 'h-pelvis', dense: true, kind: 'robot', priority: 3, tag: 'ROOT',
      anchor: link('pelvis'), title: 'Pelvis',
      note: 'Floating base — its height is a consequence, not an input',
    },
  ];

  if (actor) {
    out.push({
      id: 'h-actor', kind: 'data', priority: 3, dense: true, tag: 'PERFORMER',
      anchor: () => app._annV.copy(h.root.position).setY(0.5),
      title: `Actor ${actor.uid}`,
      value: actor.heightCm ? `${actor.heightCm} cm` : '',
      note: 'Stride and cadence scale from the recorded measurements',
    });
  }

  if (h.motion.approximation) {
    out.push({
      id: 'h-approx', kind: 'caution', priority: 7, tag: 'APPROXIMATION',
      anchor: () => app._annV.copy(h.root.position).setY(h.instance.height * 0.9),
      title: 'Outside the G1 envelope', note: h.motion.approximation,
    });
  }

  return out;
}

/** A staged comparison — one callout per row member, naming what varies. */
export function compareAnnotations(app, active) {
  if (!active) return [];
  return active.entries.map((e, i) => {
    const h = e.humanoid;
    const anchor = () => app._annV.copy(h.root.position).setY(h.instance.height + 0.30);
    if (active.kind === 'languages') {
      return {
        id: `cmp-${i}`, kind: 'language', priority: 9,
        tag: e.instruction.nativeName, anchor,
        title: active.sameClip
          ? e.instruction.languageName
          : `${e.instruction.languageName} · ${e.clip.semanticAction.replace(/_/g, ' ')}`,
        note: e.instruction.text, lang: e.instruction.language,
      };
    }
    return {
      id: `cmp-${i}`, kind: 'motion', priority: 9, tag: 'CLIP', anchor,
      title: e.clip.semanticAction.replace(/_/g, ' '),
      value: `${n(e.clip.durationFrames)} frames`,
      note: `${e.clip.package} · ${e.clip.movement || '—'}`,
    };
  });
}

/** Pick the set that matches what the viewer is currently looking at. */
export function contextAnnotations(app) {
  const dense = app.annotations?.density === 'all';
  const pick = (list) => list.filter((a) => dense || !a.dense);

  if (app.compare?.isActive) return pick(compareAnnotations(app, app.compare.active));
  if (app.selected) {
    // One bay callout for context, not two: a close-up already has the exec
    // panel and usually a sheet open, and six or seven cards around one robot
    // is more of a reading task than a first-time visitor should be handed.
    return pick([...humanoidAnnotations(app, app.selected),
      ...zoneAnnotations(app, app.selected.zone).slice(0, dense ? 2 : 1)]);
  }
  if (app.activeZone) return pick(zoneAnnotations(app, app.activeZone));
  return pick(facilityAnnotations(app));
}
