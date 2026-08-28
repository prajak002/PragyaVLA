/**
 * Stage — a clean, bright, endless floor. No building.
 *
 * The previous world was an enclosed research facility: walls, truss,
 * observation gallery, safety fence, per-category bays, signage. All of it was
 * scenery, and scenery is exactly what competes with the thing this is about —
 * two hundred humanoids each moving differently because each was told something
 * different, in one of five languages.
 *
 * So: a pale checkerboard that dissolves into white at the horizon, soft even
 * light, contact shadows rather than a shadow map, and one piece of built
 * geometry — the PRAGYA carpet. Nothing else to read.
 */
import {
  AmbientLight, CanvasTexture, CircleGeometry, Color, CylinderGeometry,
  DirectionalLight, DoubleSide, Group, HemisphereLight, LinearMipmapLinearFilter,
  Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, RepeatWrapping,
  RingGeometry, SRGBColorSpace,
} from 'three';
import { carpetTextures } from '../render/Textures.js';
import { BRAND } from '../render/Brand.js';
import { Surface, MONO, FONT } from '../render/Surface.js';

export const GROUND_HALF = 160;      // metres; well past the fog, so no edge shows
export const TILE = 2.0;             // checker square, metres

/** Two near-whites. Any more contrast and the floor starts competing. */
function checkerTexture(px = 512) {
  const c = document.createElement('canvas');
  c.width = c.height = px;
  const x = c.getContext('2d');
  x.fillStyle = '#f2f2f0';
  x.fillRect(0, 0, px, px);
  x.fillStyle = '#e4e4e1';
  x.fillRect(0, 0, px / 2, px / 2);
  x.fillRect(px / 2, px / 2, px / 2, px / 2);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.minFilter = LinearMipmapLinearFilter;
  t.anisotropy = 16;
  // Two squares per texture, so one repeat is 2 x TILE metres.
  t.repeat.set(GROUND_HALF / TILE, GROUND_HALF / TILE);
  return t;
}

export class Stage {
  constructor(layout, dataset, brand = null) {
    this.layout = layout;
    this.dataset = dataset;
    this.brand = brand;
    this.group = new Group();
    this.group.name = 'stage';
    this.lights = {};
    this.labels = [];
    this._build();
  }

  _build() {
    // ---- ground ---------------------------------------------------------
    const ground = new Mesh(
      new PlaneGeometry(GROUND_HALF * 2, GROUND_HALF * 2),
      new MeshStandardMaterial({
        map: checkerTexture(),
        // Slightly darker than the reference's paper-white: the G1's shell is
        // itself near-white, and on a paper-white floor the robots disappear.
        color: 0xd8d8d4,
        roughness: 0.94, metalness: 0.0,
        // The floor is the brightest thing in frame and must not also be shiny;
        // any specular on it reads as wet, which the reference is not.
        envMapIntensity: 0.35,
      }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = false;
    ground.name = 'ground';
    this.group.add(ground);
    this.ground = ground;

    // ---- the PRAGYA carpet, the one built object -------------------------
    const R = this.layout.carpetRadius;
    const tex = carpetTextures(2048, {
      title: 'PRAGYA',
      sub: 'VISION · LANGUAGE · ACTION',
      footer: `${this.dataset.meta.rows.toLocaleString('en-US')} MOTIONS · `
        + `${this.dataset.languages.length} LANGUAGES`,
      mark: this.brand,
      // Brand purple, not the old facility navy: on a near-white floor the
      // mat is the only dark shape, and it should be the brand's own colour.
      base: BRAND.purple,
    });
    const carpet = new Mesh(new CircleGeometry(R, 128), new MeshStandardMaterial({
      map: tex.map, roughnessMap: tex.roughnessMap,
      color: 0x9a9a9a, roughness: 1, metalness: 0, envMapIntensity: 0.25,
      polygonOffset: true, polygonOffsetFactor: -2,
    }));
    carpet.rotation.x = -Math.PI / 2;
    carpet.position.y = 0.012;
    carpet.name = 'pragya-carpet';
    this.group.add(carpet);
    this.carpet = carpet;

    const edge = new Mesh(
      new CylinderGeometry(R, R, 0.024, 128, 1, true),
      new MeshStandardMaterial({ color: 0x101a20, roughness: 0.9, side: DoubleSide }));
    edge.position.y = 0.006;
    this.group.add(edge);

    // ---- one floor rule per language column ------------------------------
    // A painted lane on the floor, so the grouping is legible from any angle
    // without a single panel or sign in the air.
    for (const col of this.layout.columns) {
      const lane = new Mesh(
        new PlaneGeometry(col.width + 1.4, col.depth + 2.4),
        new MeshBasicMaterial({
          color: new Color(col.accent), transparent: true, opacity: 0.055,
          depthWrite: false,
        }));
      lane.rotation.x = -Math.PI / 2;
      lane.position.set(col.centerX, 0.014, col.slots[0].z + col.depth / 2);
      lane.renderOrder = 1;
      this.group.add(lane);

      const stripe = new Mesh(
        new PlaneGeometry(col.width + 1.4, 0.05),
        new MeshBasicMaterial({ color: new Color(col.accent), transparent: true, opacity: 0.5 }));
      stripe.rotation.x = -Math.PI / 2;
      stripe.position.set(col.centerX, 0.016, col.slots[0].z - 1.5);
      this.group.add(stripe);

      this.labels.push(this._label(col));
    }

    // ---- light ------------------------------------------------------------
    // Bright, almost shadowless, like a product shot. Grounding is done by the
    // contact shadows under each robot, not by a shadow map — which is both
    // what the reference looks like and what makes 200 humanoids affordable.
    // Bright but not flat. Filling the scene with ambient washed the robots out
    // completely against a white floor — they need a dominant key to give the
    // shell form, and only enough fill to keep the shadow side from going black.
    this.group.add(new HemisphereLight(0xf4f7ff, 0xd0d0cc, 0.62));
    this.group.add(new AmbientLight(0xffffff, 0.14));

    const key = new DirectionalLight(0xfffaf2, 2.35);
    key.position.set(16, 30, 22);
    key.castShadow = false;
    this.group.add(key, key.target);
    this.lights.key = key;

    const rim = new DirectionalLight(0xdfe8ff, 0.55);
    rim.position.set(-20, 12, -22);
    this.group.add(rim);
    this.lights.rim = rim;
  }

  /** The column's name, standing on the floor at the head of its lane. */
  _label(col) {
    const s = new Surface(2.1, 0.62, { ppm: 380 });
    s.draw((ctx, w, h) => {
      ctx.textAlign = 'center';
      ctx.font = `600 ${h * 0.46}px ${FONT}`;
      ctx.fillStyle = col.accent;
      ctx.fillText(col.nativeName, w / 2, h * 0.46);
      ctx.font = `600 ${h * 0.14}px ${MONO}`;
      ctx.letterSpacing = `${h * 0.09}px`;
      ctx.fillStyle = 'rgba(34,42,52,0.82)';
      ctx.fillText(col.name.toUpperCase(), w / 2, h * 0.72);
      ctx.font = `500 ${h * 0.10}px ${MONO}`;
      ctx.letterSpacing = `${h * 0.05}px`;
      ctx.fillStyle = 'rgba(34,42,52,0.58)';
      ctx.fillText(`${col.count} MOTIONS`, w / 2, h * 0.90);
    });
    s.group.position.copy(col.label);
    this.group.add(s.group);
    return { column: col, surface: s };
  }

  /** Column labels always square to the viewer, upright. */
  update(camera) {
    for (const l of this.labels) {
      const p = l.surface.group.position;
      l.surface.group.rotation.set(0,
        Math.atan2(camera.position.x - p.x, camera.position.z - p.z), 0);
    }
  }

  /** Kept so Quality can call it; there is no shadow map on this stage. */
  setShadowQuality() {}
  focusShadows() {}
}
