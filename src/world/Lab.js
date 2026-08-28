/**
 * Lab — the dark facility: hall, arena, five language platforms, VLA strand.
 *
 * This is the phase-one look restored deliberately. The white infinite-floor
 * version read as a product shot: bright, weightless, and with no contrast for
 * a light-shelled robot to sit against. A dark hall gives the G1s a silhouette,
 * lets the teal/amber signal colours carry meaning instead of decoration, and
 * makes the central strand legible as the thing everything else refers to.
 *
 * Three pieces of built geometry, and nothing else competing:
 *   the arena     PRAGYA carpet + safety fence
 *   the strand    the VLA pipeline, standing up, at the centre
 *   five platforms one per language, in a ring, each branded and lit
 */
import {
  AmbientLight, BoxGeometry, CircleGeometry, Color, CylinderGeometry,
  DirectionalLight, DoubleSide, Group, HemisphereLight, IcosahedronGeometry,
  InstancedMesh, Line, LineBasicMaterial, BufferGeometry, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, Object3D, PlaneGeometry, RingGeometry, SpotLight,
  TorusGeometry, Vector3, BackSide,
} from 'three';
import { floorTextures, wallTexture, carpetTextures, meshAlphaTexture, PALETTE } from '../render/Textures.js';
import { WALL_HEIGHT } from './LanguageLayout.js';
import { BRAND } from '../render/Brand.js';
import { Surface, frame, MONO, FONT, FrontSide } from '../render/Surface.js';

const dummy = new Object3D();

/**
 * The mechanism the central strand spells out, read TOP DOWN: a sentence enters
 * at the top and leaves as movement at the bottom. Each stage says what it
 * hands to the next, so the strand is a flow diagram standing up rather than a
 * stack of labels.
 */
export const VLA_STAGES = [
  { key: 'embodiment', label: 'EMBODIMENT', note: 'joint angles → the machine moves' },
  { key: 'motion', label: 'MOTION', note: 'trajectory → joint angles' },
  { key: 'action', label: 'ACTION', note: 'intent → a motion to execute' },
  { key: 'grounding', label: 'GROUNDING', note: 'words → things in the scene' },
  { key: 'vision', label: 'VISION', note: 'the scene → what is there' },
  { key: 'language', label: 'LANGUAGE', note: 'a sentence, in any of five' },
];

/** The same chain as one line, for the plate at the foot of the strand. */
export const VLA_CHAIN = VLA_STAGES.map((v) => v.label).reverse().join('  →  ');

export class Lab {
  constructor(layout, dataset, brand = null) {
    this.layout = layout;
    this.dataset = dataset;
    this.brand = brand;
    this.group = new Group();
    this.group.name = 'lab';
    this.lights = {};
    this.platforms = [];
    this.stageRings = [];
    this.t = 0;
    this._buildHall();
    this._buildArena();
    this._buildStrand();
    this._buildPlatforms();
    this._buildLight();
  }

  // ------------------------------------------------------------------ hall
  _buildHall() {
    const H = this.layout.hallHalf;
    const W = WALL_HEIGHT;

    const ft = floorTextures();
    ft.map.repeat.set(H, H);
    ft.roughnessMap.repeat.set(H, H);
    const floor = new Mesh(new PlaneGeometry(H * 2, H * 2), new MeshStandardMaterial({
      map: ft.map, roughnessMap: ft.roughnessMap,
      roughness: 1, metalness: 0.03, envMapIntensity: 0.22,
    }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    floor.name = 'floor';
    this.group.add(floor);
    this.floor = floor;

    const wt = wallTexture();
    wt.repeat.set(H / 3, W / 6);
    const wallMat = new MeshStandardMaterial({
      map: wt, roughness: 0.9, metalness: 0.03, side: DoubleSide, envMapIntensity: 0.22,
    });
    for (let i = 0; i < 4; i++) {
      const w = new Mesh(new PlaneGeometry(H * 2, W), wallMat);
      const a = (i * Math.PI) / 2;
      w.position.set(Math.sin(a) * H, W / 2, Math.cos(a) * H);
      w.rotation.y = a + Math.PI;
      w.receiveShadow = true;
      this.group.add(w);
    }

    const roof = new Mesh(new PlaneGeometry(H * 2, H * 2), new MeshStandardMaterial({
      color: 0x2a2d32, roughness: 0.96, side: BackSide,
    }));
    roof.rotation.x = -Math.PI / 2;
    roof.position.y = W;
    this.group.add(roof);

    // Roof truss and its light strips — the ceiling detail that made the first
    // version read as a building rather than a backdrop.
    const steel = new MeshStandardMaterial({ color: 0x474d55, roughness: 0.55, metalness: 0.8 });
    const BAYS = 9, span = (H * 2) / BAYS;
    const beams = new InstancedMesh(new BoxGeometry(H * 2, 0.42, 0.42), steel, BAYS * 2);
    let n = 0;
    for (let i = 0; i < BAYS; i++) {
      const p = -H + span / 2 + i * span;
      dummy.position.set(0, W - 0.9, p); dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix(); beams.setMatrixAt(n++, dummy.matrix);
      dummy.position.set(p, W - 1.5, 0); dummy.rotation.set(0, Math.PI / 2, 0);
      dummy.updateMatrix(); beams.setMatrixAt(n++, dummy.matrix);
    }
    beams.instanceMatrix.needsUpdate = true;
    this.group.add(beams);

    const strips = new InstancedMesh(new BoxGeometry(H * 1.7, 0.10, 0.5),
      new MeshBasicMaterial({ color: 0xd8e6ef }), 6);
    for (let i = 0; i < 6; i++) {
      dummy.position.set(0, W - 1.35, -H * 0.72 + (i / 5) * H * 1.44);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix(); strips.setMatrixAt(i, dummy.matrix);
    }
    strips.instanceMatrix.needsUpdate = true;
    this.group.add(strips);

    // Overhead capture rig — motion capture is what this corpus IS.
    const rig = new Group();
    const camMat = new MeshStandardMaterial({ color: 0x1a1d21, roughness: 0.5, metalness: 0.6 });
    const lensMat = new MeshStandardMaterial({
      color: 0x0a0c0e, roughness: 0.15, metalness: 0.9,
      emissive: new Color(PALETTE.accent), emissiveIntensity: 0.4,
    });
    const N = 24, R = 34;
    const bodies = new InstancedMesh(new BoxGeometry(0.34, 0.22, 0.24), camMat, N);
    const lenses = new InstancedMesh(new CylinderGeometry(0.085, 0.10, 0.16, 12), lensMat, N);
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      dummy.position.set(Math.cos(a) * R, W - 2.2, Math.sin(a) * R);
      dummy.lookAt(0, 1.2, 0);
      dummy.updateMatrix(); bodies.setMatrixAt(i, dummy.matrix);
      dummy.translateZ(0.2); dummy.rotateX(Math.PI / 2);
      dummy.updateMatrix(); lenses.setMatrixAt(i, dummy.matrix);
    }
    bodies.instanceMatrix.needsUpdate = true;
    lenses.instanceMatrix.needsUpdate = true;
    rig.add(bodies, lenses);
    this.group.add(rig);
  }

  // ----------------------------------------------------------------- arena
  _buildArena() {
    const R = this.layout.arenaRadius;
    const d = this.dataset;
    const tex = carpetTextures(2048, {
      title: 'PRAGYA',
      sub: 'VISION · LANGUAGE · ACTION',
      footer: `LANGUAGE  →  ACTION  →  MOTION  →  EMBODIMENT`,
      mark: this.brand,
    });
    const carpet = new Mesh(new CircleGeometry(R, 128), new MeshStandardMaterial({
      map: tex.map, roughnessMap: tex.roughnessMap,
      roughness: 1, metalness: 0, envMapIntensity: 0.22,
      polygonOffset: true, polygonOffsetFactor: -2,
    }));
    carpet.rotation.x = -Math.PI / 2;
    carpet.position.y = 0.012;
    carpet.receiveShadow = true;
    carpet.name = 'pragya-carpet';
    this.group.add(carpet);
    this.carpet = carpet;

    const edge = new Mesh(new CylinderGeometry(R, R, 0.024, 128, 1, true),
      new MeshStandardMaterial({ color: 0x101a20, roughness: 0.9, side: DoubleSide }));
    edge.position.y = 0.006;
    this.group.add(edge);

    // Safety fence, with gaps on the cardinals as working entrances.
    const FR = this.layout.fenceRadius;
    const steel = new MeshStandardMaterial({ color: 0x767d86, roughness: 0.42, metalness: 0.85 });
    const alpha = meshAlphaTexture(256, 26, 3.2);
    alpha.repeat.set(48, 4);
    const meshMat = new MeshStandardMaterial({
      color: 0x9aa3ad, alphaMap: alpha, transparent: true, side: DoubleSide,
      roughness: 0.45, metalness: 0.8, alphaTest: 0.32,
    });
    const FH = 2.35, GAP = 0.14;
    for (let i = 0; i < 4; i++) {
      const start = i * (Math.PI / 2) + GAP / 2;
      const len = Math.PI / 2 - GAP;
      const panel = new Mesh(
        new CylinderGeometry(FR, FR, FH, 96, 1, true, start, len), meshMat);
      panel.position.y = FH / 2;
      this.group.add(panel);
      for (const y of [0.09, FH - 0.06]) {
        const rail = new Mesh(new TorusGeometry(FR, 0.05, 8, 96, len), steel);
        rail.rotation.x = Math.PI / 2;
        rail.rotation.z = -start;
        rail.position.y = y;
        this.group.add(rail);
      }
    }
    const POSTS = 36;
    const posts = new InstancedMesh(new CylinderGeometry(0.062, 0.075, FH + 0.12, 10), steel, POSTS);
    posts.castShadow = true;
    for (let i = 0; i < POSTS; i++) {
      const a = (i / POSTS) * Math.PI * 2;
      dummy.position.set(Math.cos(a) * FR, (FH + 0.12) / 2, Math.sin(a) * FR);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix(); posts.setMatrixAt(i, dummy.matrix);
    }
    posts.instanceMatrix.needsUpdate = true;
    this.group.add(posts);

    const ring = new Mesh(new RingGeometry(FR + 0.5, FR + 0.8, 128),
      new MeshBasicMaterial({ color: PALETTE.floorMark, transparent: true, opacity: 0.5 }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.006;
    this.group.add(ring);
  }

  // ---------------------------------------------------------------- strand
  _buildStrand() {
    const core = new Group();
    core.name = 'vla-strand';

    const dais = new Mesh(new CylinderGeometry(3.2, 3.45, 0.34, 64),
      new MeshStandardMaterial({ color: 0x161b21, roughness: 0.55, metalness: 0.45 }));
    dais.position.y = 0.17;
    dais.receiveShadow = true; dais.castShadow = true;
    core.add(dais);

    const inlay = new Mesh(new RingGeometry(2.7, 2.95, 96), new MeshBasicMaterial({
      color: PALETTE.accent, transparent: true, opacity: 0.5, side: DoubleSide }));
    inlay.rotation.x = -Math.PI / 2;
    inlay.position.y = 0.345;
    core.add(inlay);

    const column = new Group();
    column.position.y = 0.34;
    const labels = new Group();
    labels.position.y = 0.34;
    const BASE = 1.4, STEP = 1.55;

    VLA_STAGES.forEach((stage, i) => {
      const y = BASE + i * STEP;
      const r = 2.25 - i * 0.14;
      const mat = new MeshStandardMaterial({
        color: new Color(PALETTE.accent), emissive: new Color(PALETTE.accent),
        emissiveIntensity: 0.4, roughness: 0.3, metalness: 0.5,
        transparent: true, opacity: 0.88,
      });
      const ring = new Mesh(new TorusGeometry(r, 0.055, 10, 80), mat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = y;
      column.add(ring);

      const label = new Surface(2.6, 0.40, { ppm: 380 });
      label.draw((ctx, w, h) => {
        // A downward arrow on every stage but the last: the chain flows from
        // the sentence at the top to the moving machine at the bottom.
        const last = i === 0;
        ctx.font = `700 ${h * 0.44}px ${MONO}`;
        ctx.letterSpacing = `${h * 0.10}px`;
        ctx.fillStyle = '#dff2ef';
        ctx.fillText(stage.label, 0, h * 0.44);
        ctx.letterSpacing = '0px';
        ctx.font = `400 ${h * 0.23}px ${FONT}`;
        ctx.fillStyle = 'rgba(150,178,190,0.92)';
        ctx.fillText(stage.note, 0, h * 0.80);
        if (!last) {
          ctx.font = `700 ${h * 0.40}px ${MONO}`;
          ctx.fillStyle = 'rgba(95,208,196,0.85)';
          ctx.fillText('↓', w - h * 0.5, h * 0.60);
        }
      });
      labels.add(label.group);
      this.stageRings.push({ ...stage, ring, mat, label, y, radius: r, index: i });
    });

    const H = BASE + VLA_STAGES.length * STEP;
    const spine = new Mesh(new CylinderGeometry(0.10, 0.15, H, 16), new MeshStandardMaterial({
      color: 0x0d1418, emissive: new Color(PALETTE.accent), emissiveIntensity: 0.3,
      roughness: 0.25, metalness: 0.7,
    }));
    spine.position.y = H / 2;
    column.add(spine);

    // Chevrons on the spine between each pair of rings, pointing DOWN — the
    // direction the sentence travels to become movement.
    const arrowMat = new MeshBasicMaterial({
      color: new Color(PALETTE.accent), transparent: true, opacity: 0.7 });
    for (let i = 0; i < VLA_STAGES.length - 1; i++) {
      const a = new Mesh(new CylinderGeometry(0, 0.16, 0.34, 4), arrowMat);
      a.position.y = BASE + i * STEP + STEP * 0.5;
      // Apex DOWN: the chain runs from the sentence at the top to the moving
      // machine at the bottom, and the arrow has to say which way that is.
      a.rotation.set(Math.PI, Math.PI / 4, 0);
      column.add(a);
    }

    const cap = new Mesh(new IcosahedronGeometry(0.4, 2), new MeshBasicMaterial({
      color: new Color(PALETTE.accent), transparent: true, opacity: 0.55, wireframe: true }));
    cap.position.y = H + 0.1;
    column.add(cap);
    this.cap = cap;

    // The whole chain on one plate at the foot of the strand.
    const chain = new Surface(7.0, 0.5, { ppm: 300 });
    chain.draw((ctx, w, h) => {
      ctx.textAlign = 'center';
      ctx.font = `700 ${h * 0.34}px ${MONO}`;
      ctx.letterSpacing = `${h * 0.06}px`;
      ctx.fillStyle = 'rgba(95,208,196,0.92)';
      ctx.fillText(VLA_CHAIN, w / 2, h * 0.46);
      ctx.letterSpacing = '0px';
      ctx.font = `400 ${h * 0.20}px ${FONT}`;
      ctx.fillStyle = 'rgba(150,178,190,0.85)';
      ctx.fillText('a sentence enters at the top and leaves as movement', w / 2, h * 0.82);
    });
    chain.group.position.set(0, 0.75, 0);
    this.chainPlate = chain;
    core.add(chain.group);

    core.add(column, labels);
    this.column = column;
    this.group.add(core);
    this.core = core;
  }

  // -------------------------------------------------------------- platforms
  _buildPlatforms() {
    for (const col of this.layout.columns) {
      const g = new Group();
      g.position.copy(col.center);
      g.rotation.y = col.groupYaw;
      const accent = new Color(col.accent);
      const S = col.size;

      // The platform slab, raised so it reads as a stage rather than paint.
      const slab = new Mesh(new BoxGeometry(S, 0.22, S), new MeshStandardMaterial({
        color: 0x1c2128, roughness: 0.72, metalness: 0.18, envMapIntensity: 0.4,
      }));
      slab.position.y = 0.11;
      slab.receiveShadow = true;
      slab.castShadow = true;
      slab.name = `platform:${col.id}`;
      slab.userData.zone = col;
      g.add(slab);
      
      // PRAGYA floor map, printed large on the platform and clearly readable.
      const tex = carpetTextures(1600, {
        title: 'PRAGYA',
        sub: col.nativeName,
        footer: `${col.name.toUpperCase()}`,
        mark: this.brand,
        base: BRAND.purpleDeep,
      });
      // Turn the print in its own plane so it reads from the arena side;
      // rotating the mesh about Y instead would mirror the wordmark.
      for (const t of [tex.map, tex.roughnessMap]) { t.center.set(0.5, 0.5); t.rotation = Math.PI; }
      const top = new Mesh(new PlaneGeometry(S - 0.5, S - 0.5), new MeshStandardMaterial({
        map: tex.map, roughnessMap: tex.roughnessMap,
        color: 0xb0b0b0, roughness: 1, metalness: 0, envMapIntensity: 0.25,
      }));
      top.rotation.x = -Math.PI / 2;
      top.position.y = 0.222;
      top.receiveShadow = true;
      g.add(top);

      // Accent keyline round the edge.
      const border = new MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.8 });
      for (const [w, d, x, z] of [
        [S, 0.11, 0, -S / 2 + 0.05], [S, 0.11, 0, S / 2 - 0.05],
        [0.11, S, -S / 2 + 0.05, 0], [0.11, S, S / 2 - 0.05, 0],
      ]) {
        const b = new Mesh(new PlaneGeometry(w, d), border);
        b.rotation.x = -Math.PI / 2;
        b.position.set(x, 0.228, z);
        g.add(b);
      }

      this.group.add(g);

      // Standing sign at the outer edge, facing out of the ring.
      const sign = new Surface(5.0, 1.9, { ppm: 210, backing: true, side: FrontSide });
      sign.draw((ctx, w, h) => {
        ctx.fillStyle = 'rgba(9,13,17,0.92)';
        ctx.fillRect(0, 0, w, h);
        frame(ctx, w, h, { accent: col.accent, title: `language ${String(col.index + 1).padStart(2, '0')}`,
          tag: col.isSource ? 'source' : 'translated' });
        ctx.font = `700 ${h * 0.30}px ${FONT}`;
        ctx.fillStyle = '#f0f6f9';
        ctx.fillText(col.nativeName, 30, h * 0.52);
        ctx.font = `600 ${h * 0.11}px ${MONO}`;
        ctx.letterSpacing = `${h * 0.05}px`;
        ctx.fillStyle = col.accent;
        ctx.fillText(col.name.toUpperCase(), 32, h * 0.70);
        ctx.letterSpacing = '0px';
        ctx.font = `400 ${h * 0.085}px ${MONO}`;
        ctx.fillStyle = 'rgba(158,176,190,0.9)';
        ctx.fillText(`${col.count} MOTIONS · ONE INSTRUCTION EACH`, 32, h * 0.86);
      });
      sign.group.position.copy(col.sign);
      sign.group.rotation.y = -col.angle + Math.PI / 2;
      this.group.add(sign.group);

      // Wire from the platform back to the strand: the taxonomy as a graph.
      const wire = new Line(
        new BufferGeometry().setFromPoints([
          new Vector3(col.center.x, 0.6, col.center.z), new Vector3(0, 2.4, 0)]),
        new LineBasicMaterial({ color: accent, transparent: true, opacity: 0.16 }));
      this.group.add(wire);

      // One spot per platform, neutral white — the colour identity is paint.
      const spot = new SpotLight(0xfff3e4, 900, 46, 0.55, 0.5, 2);
      spot.position.set(col.center.x * 0.66, 14, col.center.z * 0.66);
      spot.target.position.copy(col.center);
      spot.castShadow = false;
      this.group.add(spot, spot.target);

      this.platforms.push({ column: col, group: g, slab, sign, wire, spot, accent });
    }
  }

  _buildLight() {
    this.group.add(new HemisphereLight(0xdce6ef, 0x9aa0a6, 0.34));
    this.group.add(new AmbientLight(0xbcc8d2, 0.12));

    const key = new DirectionalLight(0xfff2df, 1.6);
    key.position.set(24, 32, 16);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    const S = 34;
    key.shadow.camera.left = -S; key.shadow.camera.right = S;
    key.shadow.camera.top = S; key.shadow.camera.bottom = -S;
    key.shadow.camera.near = 4; key.shadow.camera.far = 110;
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.022;
    this.group.add(key, key.target);
    this.lights.key = key;
    this._focus = new Vector3();

    const fill = new DirectionalLight(0xc8dcf0, 0.4);
    fill.position.set(-28, 20, -22);
    this.group.add(fill);
  }

  /** Light the active language and dim the rest. */
  setActive(id) {
    for (const p of this.platforms) {
      const on = p.column.id === id;
      p.spot.intensity = on ? 1700 : 820;
      p.wire.material.opacity = on ? 0.55 : 0.14;
      p.sign.setOpacity(on ? 1 : 0.8);
    }
  }

  /** Move the shadow frustum to what the viewer is looking at. */
  focusShadows(target) {
    const key = this.lights.key;
    const q = 2;
    const x = Math.round(target.x / q) * q;
    const z = Math.round(target.z / q) * q;
    if (this._focus.x === x && this._focus.z === z) return;
    this._focus.set(x, 0, z);
    key.position.set(x + 24, 32, z + 16);
    key.target.position.set(x, 0, z);
    key.target.updateMatrixWorld();
  }

  setShadowQuality(level) {
    const key = this.lights.key;
    key.castShadow = level !== 'off';
    const size = level === 'high' ? 2048 : 1024;
    if (key.shadow.mapSize.x !== size) {
      key.shadow.mapSize.set(size, size);
      key.shadow.map?.dispose();
      key.shadow.map = null;
    }
  }

  get pickables() { return this.platforms.map((p) => p.slab); }

  /**
   * @param {number} dt
   * @param {{camera:Camera, activeStages:number, energy:number}} opts
   * The strand lights bottom-up as a selection resolves, so the pipeline reads
   * as a flow rather than as six lamps switching on together.
   */
  update(dt, { camera = null, activeStages = 0, energy = 0.3 } = {}) {
    this.t += dt;
    this.column.rotation.y += dt * 0.05;
    this.cap.rotation.y -= dt * 0.2;
    this.cap.rotation.x += dt * 0.1;

    if (camera) {
      const len = Math.hypot(camera.position.x, camera.position.z) || 1;
      const ux = camera.position.x / len, uz = camera.position.z / len;
      const yaw = Math.atan2(ux, uz);
      for (const s of this.stageRings) {
        s.label.group.position.set(ux * (s.radius + 1.45), s.y + 0.28, uz * (s.radius + 1.45));
        s.label.group.rotation.set(0, yaw, 0);
      }
      this.chainPlate.group.position.set(ux * 4.2, 0.75, uz * 4.2);
      this.chainPlate.group.rotation.set(0, yaw, 0);
    }
    this.stageRings.forEach((s, i) => {
      const lit = i < activeStages;
      const pulse = 0.5 + 0.5 * Math.sin(this.t * 2.1 - i * 0.6);
      s.mat.emissiveIntensity = lit ? 0.55 + pulse * 0.75 * energy : 0.2;
      s.ring.rotation.z = this.t * (0.11 + i * 0.03) * (i % 2 ? -1 : 1);
      s.label.setOpacity(lit ? 1 : 0.45);
    });
  }
}
