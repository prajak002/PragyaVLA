/**
 * App — bootstraps the facility and owns the frame.
 *
 * Build order matters and is enforced here: the dataset is read first, the
 * layout is derived from it, the G1 is loaded and measured, and only then is a
 * troupe assembled. Nothing downstream ever has to cope with a half-known
 * corpus or a robot of unknown height.
 */
import {
  ACESFilmicToneMapping, Color, Fog, HalfFloatType, PCFSoftShadowMap,
  PerspectiveCamera, PMREMGenerator, Raycaster, Scene, SRGBColorSpace, Vector2,
  Vector3, WebGLRenderer, WebGLRenderTarget, Clock,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';

import { Dataset } from '../data/Dataset.js';
import { loadFloorPlan } from '../data/FloorPlan.js';
import { MotionLibrary } from '../motion/MotionLibrary.js';
import { buildLanguageLayout } from '../world/LanguageLayout.js';
import { Lab } from '../world/Lab.js';
import { G1ModelAdapter } from '../humanoid/G1ModelAdapter.js';
import { HumaModelAdapter } from '../humanoid/HumaModelAdapter.js';
import { EmbodimentRegistry } from '../humanoid/HumanoidModel.js';
import { Troupe } from '../humanoid/Troupe.js';
import { DemoVLAEngine } from '../vla/VLAEngine.js';
import { CameraDirector } from '../camera/CameraDirector.js';
import { Overlays } from '../render/Overlays.js';
import { CompareStage } from '../world/CompareStage.js';
import { Annotations } from '../render/Annotations.js';
import { contextAnnotations } from '../render/AnnotationSources.js';
import { Quality } from '../render/Quality.js';
import { Navigator } from '../camera/Navigator.js';
import { loadBrand } from '../render/Brand.js';

/** Troupe size. Instancing makes this a triangle-budget decision, not a draw-call one. */
/**
 * Humanoids per language column. Five columns of forty is two hundred distinct
 * motions on the floor at once — every robot a different clip, no repeats.
 */
/**
 * Humanoids per language platform. Twenty apiece is a hundred robots, each on a
 * distinct clip. It is the interim from RENDER_QUALITY_FIX.md §6: with the LOD
 * removed every robot draws the full 160k-triangle mesh, and 200 of those is
 * 32M triangles a frame. Raise it here if you want the bigger crowd and can
 * accept the frame rate.
 */
export const PER_PLATFORM = 20;

export class App {
  constructor(canvas, { onProgress = () => {} } = {}) {
    this.canvas = canvas;
    this.onProgress = onProgress;
    this.clock = new Clock();
    this.raycaster = new Raycaster();
    this.pointer = new Vector2();
    this.selected = null;
    this.activeZone = null;
    this.listeners = new Map();
    this.fps = 0;
    this._fpsAcc = 0; this._fpsN = 0;
  }

  on(event, fn) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event).add(fn);
    return () => this.listeners.get(event).delete(fn);
  }
  emit(event, payload) {
    for (const fn of this.listeners.get(event) || []) fn(payload);
  }

  async start() {
    const p = this.onProgress;

    // ---- renderer --------------------------------------------------------
    p(0.04, 'starting renderer');
    const renderer = new WebGLRenderer({
      canvas: this.canvas, antialias: true, powerPreference: 'high-performance',
    });
    renderer.setSize(innerWidth, innerHeight);
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFSoftShadowMap;
    this.renderer = renderer;

    // Dark hall. A light-shelled robot needs a dark ground to have a
    // silhouette at all, and the teal/amber signal colours only read as signal
    // against it.
    const scene = new Scene();
    // Background and fog track the WALL, not the old dark hall: with pale
    // surfaces a dark distance-fog would read as smoke rather than depth.
    scene.background = new Color(0xbfc3c8);
    scene.fog = new Fog(0xbfc3c8, 95, 240);
    this.scene = scene;

    // Opens on the same framing as the GLOBAL_OVERVIEW preset — inside the
    // hall, below the truss. Starting above the roof line looked like a
    // cutaway of the building rather than a room you are standing in.
    const camera = new PerspectiveCamera(44, innerWidth / innerHeight, 0.12, 460);
    camera.position.set(0, 22, 55);
    this.camera = camera;

    // Indoor IBL. A machined shell without an environment map reads as plastic.
    const pmrem = new PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.34;
    pmrem.dispose();

    // ---- data ------------------------------------------------------------
    p(0.12, 'reading motion corpus');
    this.dataset = await Dataset.load();
    this.library = new MotionLibrary(this.dataset);
    await this.library.checkResidency();
    this.vla = new DemoVLAEngine(this.dataset, this.library);

    p(0.20, 'loading brand artwork');
    this.brand = await loadBrand();

    p(0.24, 'laying out language columns');
    // The floor is the hand-picked plan, so the platforms are sized by it —
    // each language gets exactly as many humanoids as it has chosen motions.
    this.plan = await loadFloorPlan(this.dataset);
    const counts = new Map([...this.plan.byLanguage].map(([id, c]) => [id, c.length]));
    this.layout = buildLanguageLayout(this.dataset, { perPlatform: PER_PLATFORM, counts });

    // ---- world -----------------------------------------------------------
    p(0.34, 'building the lab');
    this.stage = new Lab(this.layout, this.dataset, this.brand);
    scene.add(this.stage.group);
    // Alias, so Quality and the shadow focus need no special-casing.
    this.facility = this.stage;

    // ---- embodiments -----------------------------------------------------
    p(0.54, 'loading Unitree G1 (URDF + 29 meshes)');
    this.embodiments = new EmbodimentRegistry();
    const g1 = this.embodiments.register(new G1ModelAdapter());
    const huma = this.embodiments.register(new HumaModelAdapter());
    await g1.prepare();
    // Huma is expected to be absent; the failure is recorded, not thrown.
    try { await huma.prepare(); } catch { /* reported through unavailableReason */ }

    p(0.72, `instancing ${this.layout.total} humanoids`);
    this.troupe = new Troupe({
      layout: this.layout, dataset: this.dataset, library: this.library, model: g1,
      plan: this.plan,
    });
    await this.troupe.build();
    scene.add(this.troupe.group);

    // ---- overlays, camera, post -----------------------------------------
    p(0.88, 'wiring camera and overlays');
    this.overlays = new Overlays();
    scene.add(this.overlays.group);
    // Callouts live in the document, not the scene: see render/Annotations.js.
    // The UI layer owns the element, so it is created there and handed here.
    this._annV = new Vector3();
    this.annotations = new Annotations(this, document.getElementById('ui'));
    this.director = new CameraDirector(camera, renderer.domElement, this.layout);
    this.director.controls.target.set(0, 2.6, 0);
    this.director.controls.update();
    this.compare = new CompareStage(this);
    this.navigator = new Navigator(this);

    // MULTISAMPLED COMPOSER TARGET.
    //
    // `antialias: true` on WebGLRenderer applies to the DEFAULT FRAMEBUFFER
    // only. The moment anything renders through an EffectComposer the output
    // goes to a WebGLRenderTarget instead, and three creates that target with
    // samples: 0 unless told otherwise — so the flag had been doing nothing,
    // and every edge in the scene was hard-aliased. Thin distant structures
    // (shins, forearms, the neck, panel edges) are exactly what that destroys.
    const size = renderer.getDrawingBufferSize(new Vector2());
    const target = new WebGLRenderTarget(size.x, size.y, {
      type: HalfFloatType,        // headroom for ACES tone mapping downstream
      samples: 4,                 // 4x MSAA, resolved before the post chain
    });
    const composer = new EffectComposer(renderer, target);
    composer.addPass(new RenderPass(scene, camera));

    // Ground-truth ambient occlusion. A machined shell is mostly concave detail
    // — panel gaps, actuator recesses, the seam where a limb meets its housing —
    // and none of it reads under a hemisphere light alone. This is what makes
    // the G1 look machined rather than moulded, and it darkens the contact
    // between foot and floor for free.
    this.gtao = new GTAOPass(scene, camera, innerWidth, innerHeight);
    this.gtao.output = GTAOPass.OUTPUT.Default;
    this.gtao.updateGtaoMaterial({
      radius: 0.22, distanceExponent: 1.4, thickness: 0.4,
      scale: 1.0, samples: 12, screenSpaceRadius: false,
    });
    // OFF by default, and measured: the pass renders its own depth+normal
    // G-buffer, which is a second full geometry pass over the troupe and costs
    // about 40% of the frame at 48 humanoids (60 -> 34 fps in a close-up).
    // Grounding is handled far more cheaply by ContactShadows; this stays as an
    // explicit toggle for stills, under Inspect -> render.
    this.gtao.enabled = false;
    composer.addPass(this.gtao);
    // High threshold: only genuine emitters bloom. The point is light fixtures
    // and the core, not a haze over the whole room.
    // Bloom is OFF on this stage, and the reason is worth writing down: its
    // threshold is a LUMINANCE cutoff. At 0.95 it caught only genuine emitters
    // in the old dark facility. On a white floor under a white sky almost every
    // pixel is above 0.95, so the pass bloomed the entire frame and flattened
    // two hundred robots into pale smudges. There are no emitters here to
    // justify keeping it.
    this.bloom = new UnrealBloomPass(new Vector2(innerWidth, innerHeight), 0.22, 0.6, 0.95);
    this.bloom.enabled = false;
    composer.addPass(this.bloom);
    composer.addPass(new OutputPass());

    // SMAA after tone mapping, as a second line on the edges MSAA cannot see —
    // MSAA is geometric only, so it does nothing for high-contrast shading
    // transitions across a face. Cheap, and it works in LDR after OutputPass.
    this.smaa = new SMAAPass();
    composer.addPass(this.smaa);
    this.composer = composer;

    this.quality = new Quality({
      renderer, composer, bloom: this.bloom, gtao: this.gtao, smaa: this.smaa,
      facility: this.facility, app: this,
    });

    addEventListener('resize', () => this._resize());
    this.canvas.addEventListener('pointerdown', (e) => this._pointerDown(e));
    this.canvas.addEventListener('pointerup', (e) => this._pointerUp(e));
    this.canvas.addEventListener('pointermove', (e) => this._pointerMove(e));

    p(1, 'ready');
    this.refreshAnnotations();
    this._loop();
    return this;
  }

  _resize() {
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(innerWidth, innerHeight);
    this.composer.setSize(innerWidth, innerHeight);
    this.bloom?.setSize(innerWidth, innerHeight);
    this.gtao?.setSize(innerWidth, innerHeight);
    this.smaa?.setSize(innerWidth, innerHeight);
    this.quality?.apply();
  }

  // ------------------------------------------------------------ selection
  _pointerDown(e) { this._down = { x: e.clientX, y: e.clientY, t: performance.now() }; }

  _pointerUp(e) {
    // Distinguish a click from the end of an orbit drag.
    if (!this._down) return;
    const moved = Math.hypot(e.clientX - this._down.x, e.clientY - this._down.y);
    this._down = null;
    if (moved > 5) return;

    this.pointer.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);

    const hitH = this.raycaster.intersectObjects(this.troupe.pickables, false)[0];
    if (hitH) { this.select(hitH.object.userData.humanoid); return; }
    const hitP = this.raycaster.intersectObjects(this.stage.pickables, false)[0];
    if (hitP) { this.focusZone(hitP.object.userData.zone); return; }
    this.select(null);
  }

  /** Hover: name what is under the pointer and change the cursor for it. */
  _pointerMove(e) {
    if (this._down) return;                       // dragging, not pointing
    this._hoverAcc = (this._hoverAcc || 0) + 1;
    if (this._hoverAcc % 3) return;               // 20 Hz is plenty
    this.pointer.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const h = this.raycaster.intersectObjects(this.troupe.pickables, false)[0];
    const z = h ? null : this.raycaster.intersectObjects(this.stage.pickables, false)[0];
    const target = h ? h.object.userData.humanoid : (z ? z.object.userData.zone : null);
    this.canvas.style.cursor = target ? 'pointer' : 'default';
    if (target !== this.hovered) {
      this.hovered = target;
      this.emit('hover', target);
    }
  }

  select(humanoid) {
    if (this.selected === humanoid) return;
    if (this.selected) this.overlays.clearSelection();
    this.selected = humanoid;
    this.troupe.setSelected(humanoid);
    // The core lights its stages in sequence when a humanoid is picked, so the
    // pipeline reads as a flow rather than switching on all at once.
    this._stageRamp = humanoid ? 0 : this._stageRamp;
    if (humanoid) {
      this.overlays.attach(humanoid);
      this.setActiveZone(humanoid.zone);
      // Go to it. Picking a robot out of a hundred and then leaving the camera
      // where it was is the reason it was hard to tell which one was selected.
      if (this.autoFrameOnSelect !== false) {
        // Fly in, then LOCK ON. A static framing loses the subject within a
        // second or two, because these are recorded clips that walk, spin and
        // travel — which is exactly why it was hard to tell which robot was
        // selected. Following keeps it in the same part of frame throughout.
        this.director.flyTo(this.director.humanoidFraming(humanoid), {
          duration: 1.4,
          onDone: () => {
            if (this.selected === humanoid) {
              this.director.followHumanoid(humanoid, {
                distance: 3.6, height: humanoid.instance.height * 0.95, azimuth: 0.95, lead: 0.35,
              });
            }
          },
        });
      }
    } else if (this.activeZone) {
      // Deselecting has to put the room back. Leaving the zone active left its
      // pylon lit and the roaming spotlight burning over an empty bay for the
      // rest of the session.
      this.setActiveZone(null);
    }
    this.refreshAnnotations();
    this.emit('select', humanoid);
  }

  /**
   * Rebuild the callout set for whatever is currently in focus. Cheap — the
   * layer pools its slots — so it is called on every context change rather
   * than being diffed.
   */
  refreshAnnotations() {
    this.annotations.set(contextAnnotations(this));
    // Whatever is in focus must not be covered by its own labels.
    const clear = [];
    if (this.selected) {
      const h = this.selected;
      // Half-extents, generous on purpose. A callout that covers the machine
      // it is describing is worse than no callout: the motion is the thing you
      // came to watch. The layer will route these to a gutter rather than
      // squeeze them alongside, which is the correct trade.
      // Tall enough to cover the head and the selection pin above it, so no
      // card lands over the machine or the marker that identifies it.
      clear.push({
        center: () => this._annV.copy(h.root.position)
          .setY((h.groundY || 0) + h.instance.height * 0.72),
        radius: 0.85, height: h.instance.height * 1.05,
      });
    }
    for (const e of this.compare.active?.entries || []) {
      const h = e.humanoid;
      clear.push({
        center: () => new Vector3(h.root.position.x, h.instance.height * 0.52, h.root.position.z),
        radius: 0.42, height: h.instance.height * 0.52,
      });
    }
    this.annotations.setKeepClear(clear);
  }

  /** The active language column, or null for the whole floor. */
  setActiveZone(column) {
    this.activeZone = column;
    this.stage.setActive(column?.id || null);
    this.refreshAnnotations();
    this.emit('zone', column);
  }

  focusZone(column, { low = false } = {}) {
    if (this.selected && this.selected.zone !== column) this.select(null);
    this.setActiveZone(column);
    this.director.flyToPreset(`LANG_${column.id.toUpperCase()}`, { duration: 2.4 });
  }

  // ---------------------------------------------------------------- frame
  _loop() {
    const tick = () => {
      this._raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, this.clock.getDelta());

      this.troupe.update(dt, this.camera);
      this.navigator.update(dt);
      this.director.update(dt);
      // The strand lights bottom-up as a selection resolves.
      this._strand = this.selected
        ? Math.min(6, (this._strand || 0) + dt * 4)
        : Math.max(0, (this._strand || 0) - dt * 7);
      this.stage.update(dt, {
        camera: this.camera,
        activeStages: Math.round(this._strand),
        energy: this.selected ? 1 : 0.35,
      });
      this.facility.focusShadows(this.director.controls.target);
      this.overlays.update(dt, this.camera);
      this.annotations.update(dt);

      this.emit('frame', dt);
      this.composer.render();

      this._fpsAcc += dt; this._fpsN++;
      if (this._fpsAcc > 1) {
        this.fps = Math.round(this._fpsN / this._fpsAcc);
        this._fpsAcc = 0; this._fpsN = 0;
        this.quality?.sample(this.fps);
      }
    };
    tick();
  }
}
