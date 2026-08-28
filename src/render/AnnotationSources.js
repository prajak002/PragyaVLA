/**
 * AnnotationSources — what the callout layer says, on a floor organised by
 * language rather than by category.
 *
 * Deliberately spare. The point of this scene is that two hundred machines are
 * moving differently because each was told something different, and that reads
 * on its own; a paragraph floating beside every robot argues with it. So there
 * are two small sets — one naming the language columns, one naming what the
 * selected robot was told — and annotations are OFF until asked for.
 */
import { Vector3 } from 'three';
import { PROVENANCE } from '../motion/MotionLibrary.js';

const at = (x, y, z) => new Vector3(x, y, z);

/** The five columns, named where they stand. */
export function floorAnnotations(app) {
  return app.layout.columns.map((c) => ({
    id: `col-${c.id}`, kind: 'language', priority: 5, accent: c.accent,
    tag: c.nativeName,
    anchor: at(c.centerX, 2.0, c.slots[0].z - 1.0),
    title: c.name,
    value: `${c.count} motions`,
    note: c.isSource ? 'source language of the corpus' : 'instructions recorded in this language',
  }));
}

/** One column in detail. */
export function zoneAnnotations(app, column) {
  const clips = app.troupe.inZone(column.name).map((h) => h.clip).filter(Boolean);
  const cats = new Map();
  for (const c of clips) cats.set(c.package, (cats.get(c.package) || 0) + 1);
  return [{
    id: `col-${column.id}`, kind: 'language', priority: 9, accent: column.accent,
    tag: column.nativeName,
    anchor: at(column.centerX, 2.2, column.slots[0].z - 1.0),
    title: column.name,
    value: `${clips.length} distinct motions`,
    note: [...cats.entries()].sort((a, b) => b[1] - a[1])
      .slice(0, 5).map(([k, v]) => `${k} ${v}`).join(' · '),
  }];
}

/** The selected machine: what it was told, and what it is doing about it. */
export function humanoidAnnotations(app, h) {
  const clip = h.clip;
  const ins = h.instruction();
  const prov = PROVENANCE[h.provenance];
  const link = (name) => () => h.linkPosition(name) || h.root.position;

  return [
    {
      id: 'h-lang', kind: 'language', priority: 9, tag: ins.nativeName,
      anchor: () => app._annV.copy(h.root.position).setY(h.instance.height + 0.30),
      title: ins.languageName,
      note: ins.available ? ins.text : 'TRANSLATION UNAVAILABLE',
      lang: ins.language,
    },
    {
      id: 'h-action', kind: 'motion', priority: 8, dense: true, tag: 'MOTION',
      anchor: () => app._annV.copy(h.root.position).setY(h.instance.height * 0.6),
      title: clip.semanticAction.replace(/_/g, ' '),
      value: `${clip.package} · frame ${String(h.frame).padStart(4, '0')} / ${h.totalFrames}`,
      note: prov.label,
    },
    {
      id: 'h-id', kind: 'robot', priority: 6, dense: true, tag: 'EMBODIMENT',
      anchor: link('head_link'),
      title: `${h.id} · Unitree G1`,
      value: `${h.instance.model.spec.dof} DoF`,
    },
    {
      id: 'h-contact', kind: 'motion', priority: 4, dense: true, tag: 'CONTACT',
      anchor: () => h.contacts()[0]?.point || h.root.position,
      title: 'Ground contact',
      note: 'Root height solved from FK, not authored',
    },
  ];
}

/** A staged comparison — one callout per row member. */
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
      value: `${e.clip.durationFrames} frames`,
      note: e.clip.shortDescription || '',
    };
  });
}

export function contextAnnotations(app) {
  const dense = app.annotations?.density === 'all';
  const pick = (list) => list.filter((a) => dense || !a.dense);
  if (app.compare?.isActive) return pick(compareAnnotations(app, app.compare.active));
  if (app.selected) return pick(humanoidAnnotations(app, app.selected));
  if (app.activeZone) return pick(zoneAnnotations(app, app.activeZone));
  return pick(floorAnnotations(app));
}
