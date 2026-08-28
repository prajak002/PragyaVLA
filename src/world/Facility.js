/**
 * Facility — the PRAGYA hall: floor, walls, roof truss, observation gallery,
 * sensor rig and the lighting that has to make 26 machined-aluminium robots
 * readable from 60 m and from 2 m.
 *
 * Everything is metric and built around the layout constants, so the hall
 * always encloses whatever set of zones the corpus produced.
 */
import {
  AmbientLight, BoxGeometry, CylinderGeometry, DirectionalLight, DoubleSide,
  Group, HemisphereLight, InstancedMesh, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, Object3D, PlaneGeometry, RingGeometry,
  Color, BackSide, Vector3,
} from 'three';
import { floorTextures, wallTexture, PALETTE } from '../render/Textures.js';
import { HALL_HALF, WALL_HEIGHT, BALCONY_Y, FENCE_RADIUS } from './Layout.js';

const dummy = new Object3D();

export class Facility {
  constructor(layout) {
    this.layout = layout;
    this.group = new Group();
    this.group.name = 'facility';
    this.lights = {};
    this._build();
  }

  _build() {
    const H = HALL_HALF;

    // ---- floor ----------------------------------------------------------
    const ft = floorTextures();
    ft.map.repeat.set(H, H);            // one tile = 2 m
    ft.roughnessMap.repeat.set(H, H);
    const floor = new Mesh(
      new PlaneGeometry(H * 2, H * 2),
      new MeshStandardMaterial({
        map: ft.map, roughnessMap: ft.roughnessMap,
        roughness: 1, metalness: 0.04, envMapIntensity: 0.34,
      }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    floor.name = 'floor';
    this.group.add(floor);
    this.floor = floor;

    // Painted arena boundary and its keep-out hatching.
    const ring = new Mesh(
      new RingGeometry(FENCE_RADIUS + 0.55, FENCE_RADIUS + 0.85, 128),
      new MeshBasicMaterial({ color: PALETTE.floorMark, transparent: true, opacity: 0.55 }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.006;
    this.group.add(ring);

    // ---- walls ----------------------------------------------------------
    const wt = wallTexture();
    wt.repeat.set(H / 3, WALL_HEIGHT / 6);
    const wallMat = new MeshStandardMaterial({
      map: wt, roughness: 0.85, metalness: 0.05, side: DoubleSide, envMapIntensity: 0.4,
    });
    for (let i = 0; i < 4; i++) {
      const w = new Mesh(new PlaneGeometry(H * 2, WALL_HEIGHT), wallMat);
      const a = (i * Math.PI) / 2;
      w.position.set(Math.sin(a) * H, WALL_HEIGHT / 2, Math.cos(a) * H);
      w.rotation.y = a + Math.PI;
      w.receiveShadow = true;
      this.group.add(w);
    }

    // ---- roof and truss --------------------------------------------------
    const roof = new Mesh(new PlaneGeometry(H * 2, H * 2), new MeshStandardMaterial({
      color: 0x0c0e11, roughness: 0.95, metalness: 0, side: BackSide,
    }));
    roof.rotation.x = -Math.PI / 2;
    roof.position.y = WALL_HEIGHT;
    this.group.add(roof);

    const steel = new MeshStandardMaterial({ color: 0x4a5058, roughness: 0.55, metalness: 0.8 });
    const BAYS = 9, span = (H * 2) / BAYS;
    const beams = new InstancedMesh(new BoxGeometry(H * 2, 0.42, 0.42), steel, BAYS * 2);
    let n = 0;
    for (let i = 0; i < BAYS; i++) {
      const p = -H + span / 2 + i * span;
      dummy.position.set(0, WALL_HEIGHT - 0.9, p); dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix(); beams.setMatrixAt(n++, dummy.matrix);
      dummy.position.set(p, WALL_HEIGHT - 1.5, 0); dummy.rotation.set(0, Math.PI / 2, 0);
      dummy.updateMatrix(); beams.setMatrixAt(n++, dummy.matrix);
    }
    beams.instanceMatrix.needsUpdate = true;
    this.group.add(beams);

    // ---- observation gallery --------------------------------------------
    const gallery = new Group();
    const deck = new MeshStandardMaterial({ color: 0x24282e, roughness: 0.7, metalness: 0.3 });
    const DEPTH = 5.2;
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const slab = new Mesh(new BoxGeometry(H * 2, 0.35, DEPTH), deck);
      slab.position.set(Math.sin(a) * (H - DEPTH / 2), BALCONY_Y, Math.cos(a) * (H - DEPTH / 2));
      slab.rotation.y = a;
      slab.castShadow = true; slab.receiveShadow = true;
      gallery.add(slab);

      // Glass balustrade — the gallery reads as occupied space, not a ledge.
      const glass = new Mesh(new PlaneGeometry(H * 2, 1.15), new MeshStandardMaterial({
        color: 0x9fc6d4, transparent: true, opacity: 0.14, roughness: 0.05,
        metalness: 0, side: DoubleSide,
      }));
      const inward = H - DEPTH;
      glass.position.set(Math.sin(a) * inward, BALCONY_Y + 0.75, Math.cos(a) * inward);
      glass.rotation.y = a;
      gallery.add(glass);

      const rail = new Mesh(new CylinderGeometry(0.045, 0.045, H * 2, 8), steel);
      rail.rotation.z = Math.PI / 2;
      rail.rotation.y = a;
      rail.position.set(Math.sin(a) * inward, BALCONY_Y + 1.35, Math.cos(a) * inward);
      gallery.add(rail);
    }
    this.group.add(gallery);

    // ---- overhead capture rig -------------------------------------------
    // Motion capture is what this corpus IS, so the cameras that make it are
    // part of the room rather than decoration.
    const rig = new Group();
    const body = new BoxGeometry(0.34, 0.22, 0.24);
    const lensGeo = new CylinderGeometry(0.085, 0.10, 0.16, 12);
    const camMat = new MeshStandardMaterial({ color: 0x1a1d21, roughness: 0.5, metalness: 0.6 });
    const lensMat = new MeshStandardMaterial({
      color: 0x0a0c0e, roughness: 0.15, metalness: 0.9,
      emissive: new Color(0x5fd0c4), emissiveIntensity: 0.45,
    });
    const RIG_N = 24, RIG_R = 30;
    const bodies = new InstancedMesh(body, camMat, RIG_N);
    const lenses = new InstancedMesh(lensGeo, lensMat, RIG_N);
    for (let i = 0; i < RIG_N; i++) {
      const a = (i / RIG_N) * Math.PI * 2;
      const p = [Math.cos(a) * RIG_R, WALL_HEIGHT - 2.2, Math.sin(a) * RIG_R];
      dummy.position.set(...p);
      dummy.lookAt(0, 1.2, 0);
      dummy.updateMatrix(); bodies.setMatrixAt(i, dummy.matrix);
      dummy.translateZ(0.2);
      dummy.rotateX(Math.PI / 2);
      dummy.updateMatrix(); lenses.setMatrixAt(i, dummy.matrix);
    }
    bodies.instanceMatrix.needsUpdate = true;
    lenses.instanceMatrix.needsUpdate = true;
    rig.add(bodies, lenses);
    this.group.add(rig);
    this.rig = rig;

    // ---- lighting --------------------------------------------------------
    // A hall this size is lit from the truss. One directional light does the
    // shaping and the shadows; the rest is soft fill, because a research floor
    // is bright and even, not moody.
    const hemi = new HemisphereLight(0x9fb6c4, 0x14171b, 0.50);
    this.group.add(hemi);

    // The key light's SHADOW frustum follows the camera's look-at rather than
    // covering the whole hall. A 46 m box put all 26 humanoids — 4.2 M
    // triangles — into every shadow pass and cost about nine frames a second on
    // the wide shot; a 26 m box that tracks what you are looking at culls the
    // far bays out of the pass and is indistinguishable, because their shadows
    // are a few pixels across. Up close, everything that matters still casts.
    const key = new DirectionalLight(0xfff2df, 1.72);
    key.position.set(24, 30, 14);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    const S = 26;
    key.shadow.camera.left = -S; key.shadow.camera.right = S;
    key.shadow.camera.top = S; key.shadow.camera.bottom = -S;
    key.shadow.camera.near = 4; key.shadow.camera.far = 110;
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.022;
    this.group.add(key, key.target);
    this.lights.key = key;
    this._shadowFocus = new Vector3();

    const fill = new DirectionalLight(0xc8dcf0, 0.46);
    fill.position.set(-30, 22, -20);
    this.group.add(fill);
    this.lights.fill = fill;

    this.group.add(new AmbientLight(0x7f95a8, 0.22));

    // Truss light strips — visible fixtures, plus a little practical bounce.
    const stripMat = new MeshBasicMaterial({ color: 0xdfeaf2 });
    const STRIPS = 6;
    const strips = new InstancedMesh(new BoxGeometry(H * 1.7, 0.10, 0.5), stripMat, STRIPS);
    for (let i = 0; i < STRIPS; i++) {
      dummy.position.set(0, WALL_HEIGHT - 1.35, -H * 0.72 + (i / (STRIPS - 1)) * H * 1.44);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix(); strips.setMatrixAt(i, dummy.matrix);
    }
    strips.instanceMatrix.needsUpdate = true;
    this.group.add(strips);
  }

  /**
   * Move the shadow frustum to where the viewer is looking. Snapped to a grid
   * so the shadow texels do not swim as the camera moves.
   */
  focusShadows(target) {
    const key = this.lights.key;
    const q = 2;
    const x = Math.round(target.x / q) * q;
    const z = Math.round(target.z / q) * q;
    if (this._shadowFocus.x === x && this._shadowFocus.z === z) return;
    this._shadowFocus.set(x, 0, z);
    key.position.set(x + 24, 30, z + 14);
    key.target.position.set(x, 0, z);
    key.target.updateMatrixWorld();
  }

  /** Shadow work scales with the troupe; the tour can dial it back. */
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
}
