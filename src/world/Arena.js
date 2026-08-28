/**
 * Arena — the branded centre of the hall: the PRAGYA carpet, the safety fence
 * around it, the ring of MOTION ATLAS pylons, and the VLA CORE they orbit.
 *
 * The taxonomy is architecture here. Each package in the corpus gets one pylon,
 * standing on the bearing of its own zone, carrying its real name, its real
 * clip count and its real categories, and wired back to the core by a line that
 * lights when that package is active. Walking the ring IS reading the taxonomy.
 */
import {
  BufferGeometry, CircleGeometry, Color, CylinderGeometry, Group,
  IcosahedronGeometry, InstancedMesh, Line, LineBasicMaterial, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, Object3D, RingGeometry,
  TorusGeometry, Vector3, DoubleSide,
} from 'three';
import { carpetTextures, meshAlphaTexture, PALETTE } from '../render/Textures.js';
import { Surface, frame, MONO, FONT, FrontSide } from '../render/Surface.js';
import { ARENA_RADIUS, FENCE_RADIUS } from './Layout.js';

const dummy = new Object3D();

/** The pipeline the core visualises, top to bottom. */
export const VLA_STAGES = [
  { key: 'language', label: 'LANGUAGE', note: 'instruction, as recorded' },
  { key: 'vision', label: 'VISION', note: 'scene + body, conceptual' },
  { key: 'grounding', label: 'GROUNDING', note: 'instruction → referent' },
  { key: 'action', label: 'ACTION', note: 'semantic action token' },
  { key: 'motion', label: 'MOTION', note: 'clip + pose stream' },
  { key: 'embodiment', label: 'EMBODIMENT', note: 'Unitree G1 joints' },
];

export class Arena {
  constructor(layout, dataset, brand = null) {
    this.layout = layout;
    this.dataset = dataset;
    this.brand = brand;
    this.group = new Group();
    this.group.name = 'arena';
    this.pylons = [];
    this.flows = [];
    this.t = 0;
    this._buildCarpet();
    this._buildFence();
    this._buildCore();
    this._buildPylons();
  }

  // ------------------------------------------------------------- carpet
  _buildCarpet() {
    const m = this.dataset.meta;
    const tex = carpetTextures(2048, {
      title: 'PRAGYA',
      sub: 'VISION · LANGUAGE · ACTION',
      footer: `MOTIONLANG · ${m.rows.toLocaleString('en-US')} MOTIONS · `
        + `${this.dataset.packages.length} PACKAGES · ${this.dataset.languages.length} LANGUAGES`,
      mark: this.brand,
    });
    const carpet = new Mesh(
      new CircleGeometry(ARENA_RADIUS, 128),
      new MeshStandardMaterial({
        map: tex.map, roughnessMap: tex.roughnessMap,
        roughness: 1, metalness: 0, envMapIntensity: 0.25,
        // Fabric sits proud of the slab: a real, if shallow, physical edge.
        polygonOffset: true, polygonOffsetFactor: -2,
      }));
    carpet.rotation.x = -Math.PI / 2;
    carpet.position.y = 0.012;
    carpet.receiveShadow = true;
    carpet.name = 'pragya-carpet';
    this.group.add(carpet);

    // The mat's bound edge.
    const edge = new Mesh(
      new CylinderGeometry(ARENA_RADIUS, ARENA_RADIUS, 0.024, 128, 1, true),
      new MeshStandardMaterial({ color: 0x101a20, roughness: 0.9, side: DoubleSide }));
    edge.position.y = 0.006;
    this.group.add(edge);
    this.carpet = carpet;
  }

  // -------------------------------------------------------------- fence
  _buildFence() {
    const fence = new Group();
    const steel = new MeshStandardMaterial({ color: 0x767d86, roughness: 0.42, metalness: 0.85 });
    const alpha = meshAlphaTexture(256, 26, 3.2);
    alpha.repeat.set(56, 4);
    const meshMat = new MeshStandardMaterial({
      color: 0x9aa3ad, alphaMap: alpha, transparent: true, side: DoubleSide,
      roughness: 0.45, metalness: 0.8, alphaTest: 0.32, depthWrite: true,
    });

    const H = 2.45;
    // Four arcs with gaps: the gaps are the working entrances, and the camera
    // flies through one on the opening move.
    const GAP = 0.13;
    for (let i = 0; i < 4; i++) {
      const start = i * (Math.PI / 2) + GAP / 2;
      const len = Math.PI / 2 - GAP;
      const panel = new Mesh(
        new CylinderGeometry(FENCE_RADIUS, FENCE_RADIUS, H, 96, 1, true, start, len), meshMat);
      panel.position.y = H / 2;
      fence.add(panel);
      for (const y of [0.09, H - 0.06]) {
        const rail = new Mesh(
          new TorusGeometry(FENCE_RADIUS, 0.05, 8, 96, len), steel);
        rail.rotation.x = Math.PI / 2;
        rail.rotation.z = -start;
        rail.position.y = y;
        fence.add(rail);
      }
    }

    const POSTS = 40;
    const posts = new InstancedMesh(new CylinderGeometry(0.062, 0.075, H + 0.12, 10), steel, POSTS);
    posts.castShadow = true;
    for (let i = 0; i < POSTS; i++) {
      const a = (i / POSTS) * Math.PI * 2;
      dummy.position.set(Math.cos(a) * FENCE_RADIUS, (H + 0.12) / 2, Math.sin(a) * FENCE_RADIUS);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      posts.setMatrixAt(i, dummy.matrix);
    }
    posts.instanceMatrix.needsUpdate = true;
    fence.add(posts);

    // Branding and safety plates, bolted to the fence at eye height.
    const plates = [
      { a: -Math.PI / 2 + 0.42, title: 'PRAGYA', sub: 'MULTILINGUAL MOTION ATLAS' },
      { a: Math.PI / 2 + 0.42, title: 'MOTIONLANG', sub: 'BONE-SEED CORPUS' },
      { a: 0.42, title: 'CAUTION', sub: 'HUMANOID TEST AREA · KEEP CLEAR' },
      { a: Math.PI + 0.42, title: 'PRAGYA', sub: 'EMBODIED INTELLIGENCE LAB' },
    ];
    for (const p of plates) {
      const s = new Surface(3.0, 0.62, { ppm: 220, side: FrontSide });
      s.draw((ctx, w, h) => {
        ctx.fillStyle = 'rgba(10,14,18,0.94)';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = p.title === 'CAUTION' ? PALETTE.accentWarm : PALETTE.accent;
        ctx.fillRect(0, 0, 6, h);
        ctx.font = `700 ${h * 0.42}px ${FONT}`;
        ctx.letterSpacing = `${h * 0.07}px`;
        ctx.fillStyle = p.title === 'CAUTION' ? PALETTE.accentWarm : '#e9f1f6';
        ctx.fillText(p.title, 26, h * 0.50);
        ctx.font = `500 ${h * 0.19}px ${MONO}`;
        ctx.letterSpacing = `${h * 0.035}px`;
        ctx.fillStyle = 'rgba(160,178,192,0.9)';
        ctx.fillText(p.sub, 28, h * 0.80);
      });
      s.group.position.set(Math.cos(p.a) * (FENCE_RADIUS + 0.06), 1.62, Math.sin(p.a) * (FENCE_RADIUS + 0.06));
      s.group.rotation.y = -p.a + Math.PI / 2;
      fence.add(s.group);
    }

    this.group.add(fence);
    this.fence = fence;
  }

  // --------------------------------------------------------------- core
  _buildCore() {
    const core = new Group();
    core.name = 'vla-core';

    const dais = new Mesh(
      new CylinderGeometry(3.35, 3.6, 0.34, 64),
      new MeshStandardMaterial({ color: 0x161b21, roughness: 0.55, metalness: 0.45 }));
    dais.position.y = 0.17;
    dais.receiveShadow = true; dais.castShadow = true;
    core.add(dais);

    const inlay = new Mesh(new RingGeometry(2.80, 3.08, 96), new MeshBasicMaterial({
      color: PALETTE.accent, transparent: true, opacity: 0.5, side: DoubleSide,
    }));
    inlay.rotation.x = -Math.PI / 2;
    inlay.position.y = 0.345;
    core.add(inlay);

    // The column: one ring per pipeline stage, bottom = embodiment, top = language.
    const column = new Group();
    column.position.y = 0.34;
    const labels = new Group();
    labels.position.y = 0.34;
    this.stageRings = [];
    const BASE = 1.15, STEP = 1.28;
    VLA_STAGES.forEach((stage, i) => {
      const y = BASE + (VLA_STAGES.length - 1 - i) * STEP;
      const r = 2.30 - i * 0.09;
      const mat = new MeshStandardMaterial({
        color: new Color(PALETTE.accent), emissive: new Color(PALETTE.accent),
        emissiveIntensity: 0.35, roughness: 0.3, metalness: 0.5,
        transparent: true, opacity: 0.85,
      });
      const ring = new Mesh(new TorusGeometry(r, 0.055, 10, 80), mat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = y;
      column.add(ring);

      const label = new Surface(1.85, 0.30, { ppm: 360 });
      label.draw((ctx, w, h) => {
        ctx.font = `700 ${h * 0.50}px ${MONO}`;
        ctx.letterSpacing = `${h * 0.11}px`;
        ctx.fillStyle = '#dff2ef';
        ctx.fillText(stage.label, 0, h * 0.48);
        ctx.font = `400 ${h * 0.24}px ${FONT}`;
        ctx.letterSpacing = '0px';
        ctx.fillStyle = 'rgba(150,178,190,0.85)';
        ctx.fillText(stage.note, 0, h * 0.88);
      });
      // Labels are NOT parented to the rotating column: they are kept on the
      // camera's side of each ring and turned to face it, so the stage names
      // stay upright and never read mirrored from the back.
      label.group.position.set(r + 1.05, y + 0.30, 0);
      labels.add(label.group);

      this.stageRings.push({ ...stage, ring, mat, label, y, radius: r });
    });

    core.add(labels);
    this.stageLabels = labels;

    // Central spine and its glow.
    const spine = new Mesh(
      new CylinderGeometry(0.11, 0.16, BASE + VLA_STAGES.length * STEP, 16),
      new MeshStandardMaterial({
        color: 0x0d1418, emissive: new Color(PALETTE.accent), emissiveIntensity: 0.28,
        roughness: 0.25, metalness: 0.7,
      }));
    spine.position.y = (BASE + VLA_STAGES.length * STEP) / 2;
    column.add(spine);

    const cap = new Mesh(new IcosahedronGeometry(0.42, 2), new MeshBasicMaterial({
      color: new Color(PALETTE.accent), transparent: true, opacity: 0.55, wireframe: true,
    }));
    cap.position.y = BASE + VLA_STAGES.length * STEP + 0.1;
    column.add(cap);
    this.coreCap = cap;

    core.add(column);
    this.column = column;
    this.group.add(core);
    this.core = core;
    this.coreTop = new Vector3(0, cap.position.y, 0);
  }

  // ------------------------------------------------------------- pylons
  _buildPylons() {
    for (const zone of this.layout.zones) {
      const g = new Group();
      g.position.copy(zone.pylon);
      g.rotation.y = -zone.angle + Math.PI / 2;

      const accent = new Color(zone.accent);
      const body = new Mesh(
        new CylinderGeometry(0.30, 0.38, 3.1, 6),
        new MeshStandardMaterial({ color: 0x1a1f25, roughness: 0.42, metalness: 0.6 }));
      body.position.y = 1.55;
      body.castShadow = true;
      g.add(body);

      const node = new Mesh(new IcosahedronGeometry(0.34, 1), new MeshStandardMaterial({
        color: accent, emissive: accent, emissiveIntensity: 0.9,
        roughness: 0.25, metalness: 0.2,
      }));
      node.position.y = 3.42;
      g.add(node);

      const halo = new Mesh(new RingGeometry(0.52, 0.60, 48), new MeshBasicMaterial({
        color: accent, transparent: true, opacity: 0.55, side: DoubleSide,
      }));
      halo.position.y = 3.42;
      halo.rotation.x = -Math.PI / 2;
      g.add(halo);

      // The face plate: real package name, real counts, real categories.
      const face = new Surface(2.5, 1.55, { ppm: 235, backing: true, side: FrontSide });
      const draw = (active) => face.draw((ctx, w, h) => {
        ctx.fillStyle = 'rgba(8,12,16,0.86)';
        ctx.fillRect(0, 0, w, h);
        frame(ctx, w, h, { accent: zone.accent, title: `PKG ${String(zone.index + 1).padStart(2, '0')}`, tag: active ? 'ACTIVE' : '' });
        ctx.font = `700 ${h * 0.155}px ${FONT}`;
        ctx.letterSpacing = `${h * 0.012}px`;
        ctx.fillStyle = '#eef5f8';
        ctx.fillText(zone.name.toUpperCase(), 26, h * 0.33);
        ctx.letterSpacing = '0px';
        ctx.font = `600 ${h * 0.115}px ${MONO}`;
        ctx.fillStyle = zone.accent;
        const n = zone.count.toLocaleString('en-US');
        ctx.fillText(n, 26, h * 0.50);
        const nw = ctx.measureText(n).width;
        ctx.font = `500 ${h * 0.062}px ${MONO}`;
        ctx.fillStyle = 'rgba(150,168,182,0.9)';
        ctx.fillText('MOTIONS', 26 + nw + 10, h * 0.50);
        let y = h * 0.62;
        ctx.font = `400 ${h * 0.058}px ${MONO}`;
        for (const c of zone.categories.slice(0, 4)) {
          ctx.fillStyle = 'rgba(190,206,216,0.86)';
          ctx.fillText(c.name.toUpperCase(), 26, y);
          ctx.fillStyle = 'rgba(140,158,172,0.7)';
          ctx.textAlign = 'right';
          ctx.fillText(c.count.toLocaleString('en-US'), w - 26, y);
          ctx.textAlign = 'left';
          y += h * 0.083;
        }
        ctx.fillStyle = zone.accent;
        ctx.fillRect(26, h - 30, (w - 52) * Math.min(1, zone.count / 74488), 4);
      });
      draw(false);
      face.group.position.set(0, 1.95, 0.40);
      g.add(face.group);

      // Floor inlay under the pylon, keyed to the zone colour.
      const inlay = new Mesh(new RingGeometry(0.72, 0.92, 40), new MeshBasicMaterial({
        color: accent, transparent: true, opacity: 0.32, side: DoubleSide,
      }));
      inlay.rotation.x = -Math.PI / 2;
      inlay.position.y = 0.02;
      g.add(inlay);

      // Wire back to the core: the taxonomy as a graph you can see.
      const from = new Vector3(zone.pylon.x, 3.42, zone.pylon.z);
      const line = new Line(
        new BufferGeometry().setFromPoints([from, new Vector3(0, 3.0, 0)]),
        new LineBasicMaterial({ color: accent, transparent: true, opacity: 0.16 }));
      this.group.add(line);

      this.group.add(g);
      this.pylons.push({ zone, group: g, node, halo, face, draw, line, accent });
    }
  }

  /** Light one package's pylon and its wire; dim the rest. */
  setActivePackage(name) {
    this.active = name;
    for (const p of this.pylons) {
      const on = p.zone.name === name;
      // Capped: at 2.4 the active pylon's node blooms into a blown white disc
      // that swallows whatever chrome sits behind it.
      p.node.material.emissiveIntensity = on ? 1.35 : 0.75;
      p.halo.material.opacity = on ? 0.9 : 0.45;
      p.line.material.opacity = on ? 0.62 : 0.13;
      p.face.setOpacity(1);
      p.draw(on);
    }
  }

  /** Drive the core: `activeStages` is how far the pipeline has lit up, 0..6. */
  update(dt, { activeStages = 0, energy = 0.25, camera = null } = {}) {
    this.t += dt;
    this.column.rotation.y += dt * 0.06;
    this.coreCap.rotation.y -= dt * 0.22;
    this.coreCap.rotation.x += dt * 0.11;
    if (camera) {
      // Swing every stage label round to the near side of its ring.
      const dx = camera.position.x, dz = camera.position.z;
      const len = Math.hypot(dx, dz) || 1;
      const ux = dx / len, uz = dz / len;
      const yaw = Math.atan2(ux, uz);
      for (const s of this.stageRings) {
        s.label.group.position.set(ux * (s.radius + 1.05), s.y + 0.30, uz * (s.radius + 1.05));
        s.label.group.rotation.set(0, yaw, 0);
      }
    }
    this.stageRings.forEach((s, i) => {
      const lit = i < activeStages;
      // Bottom-up sweep so the pipeline reads as a flow, not a set of lamps.
      const pulse = 0.5 + 0.5 * Math.sin(this.t * 2.1 - i * 0.65);
      // Capped: the comparison camera stands close to the core, and a 2.4
      // intensity ring under bloom became a white bar across the frame.
      s.mat.emissiveIntensity = lit ? 0.55 + pulse * 0.7 * energy : 0.20;
      s.ring.rotation.z = this.t * (0.12 + i * 0.03) * (i % 2 ? -1 : 1);
      s.label.setOpacity(lit ? 1 : 0.45);
    });
    for (const p of this.pylons) {
      p.node.position.y = 3.42 + Math.sin(this.t * 0.9 + p.zone.index) * 0.045;
      p.halo.rotation.z += dt * 0.3;
    }
  }
}
