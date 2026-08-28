/**
 * G1ModelAdapter — the Unitree G1, loaded from the manufacturer's own URDF.
 *
 * There is no procedural stand-in and there must never be one. If the URDF or a
 * mesh fails, this throws and the app says so: a robot that is not a G1,
 * presented as a G1 to a robotics audience, is worse than no robot at all.
 *
 * Asset: unitree_ros / robots/g1_description, g1_23dof.urdf with its 29 STL
 * meshes (BSD-3, src/assets/g1/LICENSE). Joint axes, origins and travel limits
 * are the manufacturer's; every angle goes through `setJointValue`, so a pose
 * that would over-rotate a joint is clamped by the robot's own limits rather
 * than by anything invented here.
 *
 * One URDF is parsed. Every humanoid in the troupe is a `clone()` of it,
 * sharing geometry and (by default) material, so 20-30 G1s cost one parse.
 */
import { Group, Mesh, MeshStandardMaterial, Box3, Color, LoadingManager } from 'three';
import URDFLoader from 'urdf-loader';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { HumanoidModel } from './HumanoidModel.js';
import { GroundContactSolver } from '../motion/GroundContactSolver.js';
import { G1_URDF_TEXT, G1_MESH_URLS, G1_MESH_LOD_URLS, G1_MESH_COUNT } from '../assets/g1/index.js';
import { G1_JOINTS, NATURAL_LIMITS, NATURAL_ROOT, clamp } from '../motion/Pose.js';

/** Every joint a pose may drive. A rename upstream fails at load, not on screen. */
const REQUIRED_JOINTS = G1_JOINTS;

/**
 * Three materials, because a G1 is made of three things: painted composite
 * shell panels, a gloss-black sensor head and rubber hands, and exposed
 * machined actuator housings at every joint. Giving all 29 links one grey
 * material is most of why the robot read as a toy.
 */
function shellMaterial() {
  return new MeshStandardMaterial({
    // Off-white painted composite: barely metallic, satin, and strongly lit by
    // the environment, which is what gives the panels their soft falloff.
    // A mid slate-blue, not the showroom white. On a near-white floor under a
    // white sky a white shell has no silhouette, which is why the reference
    // renders its figures in a single mid value rather than in their own
    // colours — you are meant to read POSE, not paintwork.
    color: new Color(0x8794a4), metalness: 0.10, roughness: 0.42, envMapIntensity: 0.65,
  });
}

function visorMaterial() {
  return new MeshStandardMaterial({
    // Head shell and hands: near-black, glossy, high environment response so
    // the head reads as a lens rather than a black blob.
    color: new Color(0x2b323c), metalness: 0.25, roughness: 0.22, envMapIntensity: 0.8,
  });
}

function jointMaterial() {
  return new MeshStandardMaterial({
    // Machined aluminium actuator housings.
    color: new Color(0x5d6672), metalness: 0.55, roughness: 0.38, envMapIntensity: 0.7,
  });
}

/** Gloss black: the sensor head, the branding plate and the rubber hands. */
const VISOR_LINKS = /head_link|logo_link|rubber_hand/;
/** Exposed actuator housings — every joint the shell does not cover. */
const JOINT_LINKS = /(hip|knee|ankle|shoulder|elbow|wrist)_[a-z]*_?link|waist_yaw_link|waist_support/;

export class G1ModelAdapter extends HumanoidModel {
  constructor() {
    super();
    this._robot = null;
    this._error = null;
    this._height = 0;
    this.shell = shellMaterial();
    this.visor = visorMaterial();
    this.joint = jointMaterial();
  }

  get id() { return 'unitree-g1'; }
  get name() { return 'Unitree G1'; }
  get spec() {
    return {
      dof: REQUIRED_JOINTS.length,
      heightM: this._height,
      vendor: 'Unitree Robotics',
      licence: 'BSD-3-Clause (unitree_ros / g1_description)',
      source: 'g1_23dof.urdf',
      meshes: G1_MESH_COUNT,
    };
  }
  get available() { return !!this._robot; }
  get unavailableReason() { return this._error; }

  async prepare() {
    if (this._robot) return this;
    // Fetch every STL up front, then hand the URDF parser geometry from cache.
    // Doing it this way means the robot is complete the instant parse() returns
    // — no bounding box measured on a half-populated skeleton.
    const stl = new STLLoader();
    const load = (urls, into, required) => Promise.all(Object.entries(urls).map(([base, url]) =>
      new Promise((res, rej) => stl.load(url, (g) => {
        g.computeVertexNormals();
        into.set(base, g);
        res();
      }, undefined, () => (required
        ? rej(new Error(`G1 mesh failed to load: ${base}`))
        : res())))));

    const geometries = new Map();
    const lodGeometries = new Map();
    await load(G1_MESH_URLS, geometries, true);
    // The decimated set is an optimisation, not a dependency: if it is missing
    // the troupe simply draws at full resolution everywhere.
    try { await load(G1_MESH_LOD_URLS, lodGeometries, false); } catch { /* optional */ }
    this._lodGeometries = lodGeometries;

    const loader = new URDFLoader(new LoadingManager());
    loader.packages = { g1_description: 'robots/g1' };
    loader.loadMeshCb = (path, manager, urdfMaterial, done) => {
      const base = path.split(/[\\/]/).pop().toLowerCase();
      const geo = geometries.get(base);
      if (!geo) { done(null, new Error(`no geometry for ${base}`)); return; }
      const mat = VISOR_LINKS.test(base) ? this.visor
        : JOINT_LINKS.test(base) ? this.joint : this.shell;
      const mesh = new Mesh(geo, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.meshBase = base;      // lets the LOD set match link for link
      done(mesh);
    };

    const robot = loader.parse(G1_URDF_TEXT);
    const missing = REQUIRED_JOINTS.filter((n) => !robot.joints[n]);
    if (missing.length) {
      this._error = `URDF is missing joints: ${missing.join(', ')}`;
      throw new Error(`G1ModelAdapter: ${this._error}`);
    }

    // Measure the real standing height from the loaded geometry, in the Y-up
    // frame the scene uses — not from a number typed in here.
    const holder = new Group();
    const yUp = new Group();
    yUp.rotation.x = -Math.PI / 2;      // URDF Z-up -> scene Y-up, +X stays forward
    yUp.add(robot);
    holder.add(yUp);
    holder.updateMatrixWorld(true);
    const box = new Box3().setFromObject(holder);
    this._height = box.max.y - box.min.y;
    this._footY = box.min.y;
    this._robot = robot;
    this._template = holder;
    return this;
  }

  /** The template's meshes, in the same order every clone produces. */
  templateMeshes() {
    if (!this._robot) throw new Error('G1ModelAdapter.templateMeshes before prepare()');
    const out = [];
    this._robot.traverse((o) => { if (o.isMesh) out.push(o); });
    return out;
  }

  /**
   * The same links at reduced resolution, in the SAME order, so an instanced
   * field can swap level per robot by writing the same matrix to a different
   * slot. Returns null if the decimated set is not present.
   */
  templateMeshesLod() {
    const lod = this._lodGeometries;
    if (!lod || !lod.size) return null;
    const out = [];
    let missing = 0;
    this._robot.traverse((o) => {
      if (!o.isMesh) return;
      const base = o.userData.meshBase;
      const geo = base && lod.get(base);
      if (!geo) missing++;
      out.push(new Mesh(geo || o.geometry, o.material));
    });
    if (missing) {
      console.warn(`G1 LOD: ${missing} links have no decimated geometry; using full resolution for those`);
    }
    return out;
  }

  instantiate() {
    if (!this._robot) throw new Error('G1ModelAdapter.instantiate before prepare()');
    const holder = new Group();
    const lean = new Group();
    const yUp = new Group();
    yUp.rotation.x = -Math.PI / 2;
    const robot = this._robot.clone();
    yUp.add(robot);
    lean.add(yUp);
    holder.add(lean);
    holder.updateMatrixWorld(true);

    const solver = new GroundContactSolver(robot);
    const joints = robot.joints;
    // Filtered joint state, so applyPose eases rather than snaps.
    const filtered = {};
    for (const n of REQUIRED_JOINTS) filtered[n] = 0;
    let smoothing = true;
    // Stable, clone-invariant mesh order: URDF clones traverse identically, and
    // InstancedField relies on index k meaning the same link on every humanoid.
    const meshes = [];
    robot.traverse((o) => { if (o.isMesh) meshes.push(o); });

    return {
      model: this,
      root: holder,
      lean,
      robot,
      joints,
      solver,
      meshes,
      height: this._height,

      /**
       * Joint angles first, then the whole-body lean the G1's torso cannot take.
       *
       * Two guards sit here, and they apply to EVERY pose source:
       *  - the natural envelope, so no pose folds the robot through itself even
       *    when the mechanical limits would allow it;
       *  - a first-order filter, so a pose stream that jumps (a scrub, a clip
       *    loop, a retarget glitch) eases instead of snapping.
       */
      applyPose(pose, dt = 1 / 60, envelope = true) {
        // A RECORDED stream is not second-guessed. The natural envelope exists
        // to stop synthesis folding the robot through itself; applying it to a
        // real retarget would quietly rewrite the capture, which is a different
        // and worse kind of wrong. The URDF's own limits still apply, inside
        // setJointValue, for both.
        //
        // ~35 ms filter: fast enough that a 30 fps recording stays crisp at 60,
        // slow enough that a loop wrap or a scrub does not pop.
        const k = smoothing ? 1 - Math.exp(-dt / (envelope ? 0.055 : 0.035)) : 1;
        for (const name of REQUIRED_JOINTS) {
          const lim = envelope ? NATURAL_LIMITS[name] : null;
          const want = lim ? clamp(pose.j[name], lim[0], lim[1]) : pose.j[name];
          filtered[name] += (want - filtered[name]) * k;
          joints[name].setJointValue(filtered[name]);
        }
        // Facing is +X after the Y-up wrap, so a forward lean is a rotation
        // about -Z and a sideways lean is a rotation about +X.
        lean.rotation.set(
          envelope ? clamp(pose.roll, NATURAL_ROOT.roll[0], NATURAL_ROOT.roll[1]) : pose.roll,
          0,
          envelope ? -clamp(pose.pitch, NATURAL_ROOT.pitch[0], NATURAL_ROOT.pitch[1]) : -pose.pitch);
      },

      /** Drop the filter, so a jump-cut (scrub, reassign) lands immediately. */
      resetFilter(pose) {
        for (const name of REQUIRED_JOINTS) filtered[name] = pose ? pose.j[name] : 0;
      },

      setSmoothing(on) { smoothing = on; },

      dispose() { holder.removeFromParent(); },
    };
  }
}
