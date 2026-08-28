/**
 * Zones — one working pad per package in the corpus.
 *
 * The props on a pad are not set dressing. They come from that package's real
 * `content_props` histogram: the Interactions floor gets shelving and crates
 * because 'shelves (scaffolding)' and 'crate' are what its takes were recorded
 * with, and Dances gets an empty floor because its takes list no props at all.
 * A package whose data names no prop gets none.
 */
import {
  AdditiveBlending, BoxGeometry, CanvasTexture, CylinderGeometry, Group, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, SpotLight, Color,
  SRGBColorSpace,
} from 'three';
import { zonePadTextures } from '../render/Textures.js';
import { Surface, frame, MONO, FONT, rule, FrontSide } from '../render/Surface.js';

/** The soft-edged pool a truss fixture would throw. Built once, shared by all. */
let _pool = null;
function poolTexture() {
  if (_pool) return _pool;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d');
  // Rounded-rectangular falloff: a bay is a rectangle, not a circle.
  const g = x.createRadialGradient(128, 128, 8, 128, 128, 122);
  g.addColorStop(0, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.38, 'rgba(255,255,255,0.34)');
  g.addColorStop(0.70, 'rgba(255,255,255,0.11)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 256, 256);
  _pool = new CanvasTexture(c);
  _pool.colorSpace = SRGBColorSpace;
  return _pool;
}

const wood = new MeshStandardMaterial({ color: 0x8a6a44, roughness: 0.78, metalness: 0.05 });
const steel = new MeshStandardMaterial({ color: 0x6e757e, roughness: 0.42, metalness: 0.82 });
const rubber = new MeshStandardMaterial({ color: 0x2a2f35, roughness: 0.92, metalness: 0.02 });

/** prop string (from the corpus) -> how to build it, in metres. */
const PROP_BUILDERS = [
  [/50\s*cm box/i, 'box50', (g) => {
    const m = new Mesh(new BoxGeometry(0.5, 0.5, 0.5), new MeshStandardMaterial({
      color: 0x7c6a52, roughness: 0.8, metalness: 0.03 }));
    m.position.y = 0.25; m.castShadow = true; m.receiveShadow = true; g.add(m);
    const trim = new Mesh(new BoxGeometry(0.52, 0.03, 0.52), steel);
    trim.position.y = 0.5; g.add(trim);
  }],
  [/crate/i, 'crate', (g) => {
    const m = new Mesh(new BoxGeometry(0.62, 0.44, 0.42), wood);
    m.position.y = 0.22; m.castShadow = true; m.receiveShadow = true; g.add(m);
    for (const z of [-0.215, 0.215]) {
      const s = new Mesh(new BoxGeometry(0.64, 0.05, 0.02), steel);
      s.position.set(0, 0.36, z); g.add(s);
    }
  }],
  [/shel(f|ves)|scaffold/i, 'shelving', (g) => {
    const H = 2.0, W = 1.6, D = 0.5;
    for (const x of [-W / 2, W / 2]) for (const z of [-D / 2, D / 2]) {
      const post = new Mesh(new CylinderGeometry(0.035, 0.035, H, 8), steel);
      post.position.set(x, H / 2, z); post.castShadow = true; g.add(post);
    }
    for (let i = 0; i < 4; i++) {
      const shelf = new Mesh(new BoxGeometry(W, 0.04, D), steel);
      shelf.position.y = 0.35 + i * 0.52; shelf.castShadow = true; shelf.receiveShadow = true;
      g.add(shelf);
      // A couple of the "light/heavy object" items the takes reference.
      if (i < 3) {
        const box = new Mesh(new BoxGeometry(0.28, 0.2, 0.24), new MeshStandardMaterial({
          color: i % 2 ? 0x9a8464 : 0x5d6a74, roughness: 0.8 }));
        box.position.set(-0.35 + i * 0.35, 0.47 + i * 0.52, 0);
        box.castShadow = true; g.add(box);
      }
    }
  }],
  [/chair/i, 'chair', (g) => {
    const seat = new Mesh(new BoxGeometry(0.46, 0.05, 0.46), new MeshStandardMaterial({
      color: 0x2f3740, roughness: 0.6, metalness: 0.2 }));
    seat.position.y = 0.46; seat.castShadow = true; g.add(seat);
    const back = new Mesh(new BoxGeometry(0.46, 0.5, 0.05), seat.material);
    back.position.set(0, 0.72, -0.2); back.castShadow = true; g.add(back);
    for (const [x, z] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]]) {
      const leg = new Mesh(new CylinderGeometry(0.022, 0.022, 0.46, 6), steel);
      leg.position.set(x, 0.23, z); g.add(leg);
    }
  }],
  [/door/i, 'door', (g) => {
    const jamb = new MeshStandardMaterial({ color: 0x3d444c, roughness: 0.65, metalness: 0.3 });
    for (const x of [-0.52, 0.52]) {
      const p = new Mesh(new BoxGeometry(0.12, 2.1, 0.16), jamb);
      p.position.set(x, 1.05, 0); p.castShadow = true; g.add(p);
    }
    const head = new Mesh(new BoxGeometry(1.16, 0.12, 0.16), jamb);
    head.position.y = 2.16; g.add(head);
    const leaf = new Mesh(new BoxGeometry(0.92, 2.02, 0.05), new MeshStandardMaterial({
      color: 0x54606b, roughness: 0.7, metalness: 0.15 }));
    leaf.position.set(0.30, 1.05, 0.06); leaf.rotation.y = 0.55;
    leaf.castShadow = true; g.add(leaf);
  }],
  [/wall/i, 'wall', (g) => {
    const w = new Mesh(new BoxGeometry(2.6, 2.3, 0.18), new MeshStandardMaterial({
      color: 0x39404a, roughness: 0.85 }));
    w.position.y = 1.15; w.castShadow = true; w.receiveShadow = true; g.add(w);
  }],
  [/ladder/i, 'ladder', (g) => {
    for (const x of [-0.25, 0.25]) {
      const r = new Mesh(new CylinderGeometry(0.03, 0.03, 2.4, 6), steel);
      r.position.set(x, 1.2, 0); g.add(r);
    }
    for (let i = 0; i < 7; i++) {
      const s = new Mesh(new CylinderGeometry(0.022, 0.022, 0.5, 6), steel);
      s.rotation.z = Math.PI / 2; s.position.y = 0.25 + i * 0.32; g.add(s);
    }
  }],
  [/ball|small item|object/i, 'item', (g) => {
    const m = new Mesh(new BoxGeometry(0.2, 0.16, 0.18), new MeshStandardMaterial({
      color: 0x8e9aa4, roughness: 0.6, metalness: 0.2 }));
    m.position.y = 0.08; m.castShadow = true; g.add(m);
  }],
];

function buildProp(label) {
  for (const [re, kind, make] of PROP_BUILDERS) {
    if (re.test(label)) {
      const g = new Group();
      make(g);
      g.userData.prop = { kind, label };
      return g;
    }
  }
  return null;
}

export class ZoneBuilder {
  constructor(layout, dataset, brand = null) {
    this.layout = layout;
    this.dataset = dataset;
    this.brand = brand;
    this.group = new Group();
    this.group.name = 'zones';
    this.zones = [];
    this._buildActiveSpot();
    for (const zone of layout.zones) this.zones.push(this._build(zone));
  }

  _build(zone) {
    const g = new Group();
    g.position.copy(zone.center);
    g.rotation.y = zone.groupYaw;
    const accent = new Color(zone.accent);

    // ---- pad: a branded PRAGYA mat, one per bay --------------------------
    const tex = zonePadTextures(1024, {
      name: zone.name, count: zone.count, categories: zone.categories,
      accent: zone.accent, index: zone.index, mark: this.brand,
    });
    // The mat is laid so its print reads from the arena side. Rotating the
    // TEXTURE (rather than the mesh about Y) turns the artwork in its own plane
    // instead of mirroring it.
    for (const t of [tex.map, tex.roughnessMap]) {
      t.center.set(0.5, 0.5);
      t.rotation = Math.PI;
    }
    const pad = new Mesh(new PlaneGeometry(zone.width, zone.depth), new MeshStandardMaterial({
      map: tex.map, roughnessMap: tex.roughnessMap,
      // The map is scaled down rather than authored darker: dyed pile under a
      // 1.7-intensity key with ACES tone mapping lifts two stops, and a mat
      // that reads mauve on screen stops looking like a mat.
      color: 0x6f6f6f,
      roughness: 1, metalness: 0.02, envMapIntensity: 0.20,
      polygonOffset: true, polygonOffsetFactor: -1,
    }));
    pad.rotation.x = -Math.PI / 2;
    pad.position.y = 0.008;
    pad.receiveShadow = true;
    pad.name = `pad:${zone.id}`;
    pad.userData.zone = zone;
    g.add(pad);

    // Painted border in the zone's colour — how you tell the pads apart.
    const border = new MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.78 });
    for (const [w, d, x, z] of [
      [zone.width, 0.10, 0, -zone.depth / 2], [zone.width, 0.10, 0, zone.depth / 2],
      [0.10, zone.depth, -zone.width / 2, 0], [0.10, zone.depth, zone.width / 2, 0],
    ]) {
      const b = new Mesh(new PlaneGeometry(w, d), border);
      b.rotation.x = -Math.PI / 2;
      b.position.set(x, 0.014, z);
      g.add(b);
    }

    // ---- signage ---------------------------------------------------------
    const sign = new Surface(6.4, 2.6, { ppm: 190, backing: true, side: FrontSide });
    sign.draw((ctx, w, h) => {
      ctx.fillStyle = 'rgba(9,13,17,0.90)';
      ctx.fillRect(0, 0, w, h);
      frame(ctx, w, h, {
        accent: zone.accent,
        title: `zone ${String(zone.index + 1).padStart(2, '0')} · package`,
        tag: `${zone.humanoids} humanoids`,
      });
      ctx.font = `700 ${h * 0.20}px ${FONT}`;
      ctx.fillStyle = '#f0f6f9';
      ctx.letterSpacing = `${h * 0.010}px`;
      ctx.fillText(zone.name.toUpperCase(), 30, h * 0.40);
      ctx.letterSpacing = '0px';

      ctx.font = `600 ${h * 0.135}px ${MONO}`;
      ctx.fillStyle = zone.accent;
      const n = zone.count.toLocaleString('en-US');
      ctx.fillText(n, 32, h * 0.60);
      // Measure with the font that drew it, not the next one.
      const nw = ctx.measureText(n).width;
      ctx.font = `500 ${h * 0.058}px ${MONO}`;
      ctx.fillStyle = 'rgba(158,176,190,0.9)';
      ctx.fillText('MOTION CLIPS', 32 + nw + 14, h * 0.60);

      rule(ctx, 30, h * 0.66, w - 60);
      // Real categories, real counts.
      let x = 30;
      ctx.font = `500 ${h * 0.052}px ${MONO}`;
      for (const c of zone.categories.slice(0, 4)) {
        const t = `${c.name.toUpperCase()}  ${c.count.toLocaleString('en-US')}`;
        ctx.fillStyle = 'rgba(196,212,222,0.9)';
        ctx.fillText(t, x, h * 0.76);
        x += ctx.measureText(t).width + 34;
      }
      // Real movement vocabulary.
      const mv = (zone.facets?.movement || []).slice(0, 5)
        .map((m) => m.value).join(' · ');
      ctx.font = `400 ${h * 0.050}px ${MONO}`;
      ctx.fillStyle = 'rgba(140,158,172,0.75)';
      ctx.fillText(mv.toUpperCase(), 30, h * 0.88);
    });
    // Behind the performers as seen from the arena (the pad's forward is -Z),
    // turned to face back across the pad.
    const signZ = zone.depth / 2 + 0.35;
    sign.group.position.set(0, 2.55, signZ);
    sign.group.rotation.y = Math.PI;
    g.add(sign.group);

    for (const x of [-2.9, 2.9]) {
      const post = new Mesh(new CylinderGeometry(0.06, 0.075, 2.6, 8), steel);
      post.position.set(x, 1.3, signZ);
      post.castShadow = true;
      g.add(post);
    }

    // ---- props, from this package's own histogram -------------------------
    const props = [];
    const facet = zone.facets?.props || [];
    const seen = new Set();
    let slot = 0;
    for (const p of facet) {
      const built = buildProp(p.value);
      if (!built || seen.has(built.userData.prop.kind)) continue;
      seen.add(built.userData.prop.kind);
      // Along the back and sides of the pad, out of the performers' way.
      const lane = slot % 2 ? 1 : -1;
      built.position.set(
        lane * (zone.width / 2 - 1.5),
        0,
        zone.depth / 2 - 1.6 - Math.floor(slot / 2) * 2.6,
      );
      built.rotation.y = lane * 0.35;
      built.userData.prop.count = p.count;
      g.add(built);
      props.push(built);
      if (++slot >= 6) break;
    }

    // ---- zone light ------------------------------------------------------
    // A real SpotLight per bay is the single most expensive thing this scene
    // can do: forward rendering pays for every light on every one of the ~750
    // robot meshes, and eight of them cost about seven frames a second. The
    // pads are flat, so the pool of light on the floor is drawn as an additive
    // decal, and ONE spot (owned by ZoneBuilder) moves to whichever bay is
    // active — which is the only place the extra shaping is actually read.
    const pool = new Mesh(new PlaneGeometry(zone.width * 1.06, zone.depth * 1.06),
      new MeshBasicMaterial({
        map: poolTexture(), transparent: true, opacity: 0.30, depthWrite: false,
        blending: AdditiveBlending, color: 0xfff1de,
      }));
    pool.rotation.x = -Math.PI / 2;
    pool.position.y = 0.02;
    pool.renderOrder = 1;
    g.add(pool);

    this.group.add(g);
    return { zone, group: g, pad, sign, props, pool };
  }

  /** Pads the camera can hit-test against, for click-to-fly. */
  get pickables() { return this.zones.map((z) => z.pad); }

  /** The one real spot in the zone ring, parked over whichever bay is active. */
  _buildActiveSpot() {
    const spot = new SpotLight(0xfff3e4, 0, 42, 0.60, 0.5, 2);
    spot.castShadow = false;
    this.group.add(spot, spot.target);
    this.activeSpot = spot;
  }

  setActive(name) {
    const spot = this.activeSpot;
    let found = null;
    for (const z of this.zones) {
      const on = z.zone.name === name;
      if (on) found = z;
      z.pool.material.opacity = on ? 0.62 : 0.34;
      z.sign.setOpacity(on ? 1 : 0.82);
    }
    if (found) {
      spot.position.set(found.zone.center.x * 0.74, 13.5, found.zone.center.z * 0.74);
      spot.target.position.copy(found.zone.center);
      spot.target.updateMatrixWorld();
      spot.intensity = 1500;
    } else {
      spot.intensity = 0;
    }
  }
}
