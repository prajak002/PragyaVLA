# PRAGYA VLA — Multilingual Motion Atlas

An interactive 3D visualisation of the **BONE-SEED / MotionLang** motion corpus,
rendered as a humanoid robotics facility populated by **Unitree G1** robots.

The thing it is built to show, without anyone having to read documentation:

```
LANGUAGE → INSTRUCTION → SEMANTIC GROUNDING → ACTION → MOTION CLIP → HUMANOID EMBODIMENT
```

Three.js / WebGL2. Vanilla ES modules. No backend.

```bash
npm install
npm run data      # build public/data/atlas.json from the source CSV
npm run dev       # http://localhost:5173
npm run build && npm run preview
npm run shot      # build, serve headless, photograph each framing
npm run bench     # cold fps per framing, one browser each
npm run verify    # drive every sheet + the full tour, fail on any console error
npm run tourshots # photograph the Auto Tour played from the top
```

---

## What is real, and what is not

This project is about a research corpus, so the distinction between *recorded*,
*derived* and *inferred* is enforced in the code and surfaced in the UI. In
short:

| Thing | Status |
|---|---|
| Taxonomy, counts, categories, languages, instructions, clip durations, actor anthropometry, prop lists | **Read from the CSV.** Nothing is typed in. |
| Semantic action tokens | **Derived** from the corpus's own `move_name`, and labelled as such. |
| The Unitree G1 | **The manufacturer's URDF** (`g1_23dof.urdf`) and its 29 meshes, BSD-3. Joint axes, origins and limits are Unitree's. |
| Joint-level motion (`g1/csv/…`, `soma_uniform/bvh/…`) | **Not resident in this workspace.** Reported per clip; never silently substituted. |
| Poses on screen | **Synthesised from recorded descriptors** while the joint files are absent, badged `POSE SYNTHESIS` everywhere they appear. |
| The VLA pipeline | **A dataset-driven demonstration.** No model runs. The header says so permanently. |
| SOMA Huma | **Adapter present, asset absent.** Reported as unavailable rather than faked with a recoloured G1. |

### Corpus, as found

`bones-seed-translated.csv` — 602 MB, 67 columns, **142,220 rows, 0 malformed**.

- **8 packages**: Locomotion 74,488 · Communication 21,493 · Interactions 14,643
  · Dances 11,006 · Gaming 8,700 · Everyday 5,816 · Sport 3,993 · Other 2,081
- **20 categories** (Basic Locomotion Neutral, Gestures, Object Manipulation,
  Dancing, Object Interaction, …)
- **5 languages**: English (source, 100%), Hindi, Bengali, Tamil (99.99% each),
  Telugu (100%)

> **This differs from the brief**, which assumed a 10 × 20 taxonomy (Locomotion,
> Gesture, Object Manipulation, Sports, Combat, Dance, Exercise, Posture,
> Affective, Mimicry — 20 clips each, 200 total) and 7 languages. The data has
> no Combat, Exercise, Posture, Affective or Mimicry package, and 5 languages,
> so the facility has 8 zones and 5 languages. Zones, humanoid allocation, props
> and signage are all generated from whatever `atlas.json` contains — rebuild it
> from a different CSV and the building rearranges itself.

### Playback rate

The CSV carries `move_duration_frames` but **no frame-rate column**, so
`PLAYBACK_FPS = 30` in `src/data/Dataset.js` is an application-side playback
rate, not a dataset value. The Data sheet says this on screen.

---

## Dropping in the real motion

Every clip names its joint files. The loaders for both are written, complete and
reachable — they are simply dormant because the files are not here.

```
public/motion/
  index.json                 # ["g1/csv/240918/xxx.csv", "soma_uniform/bvh/…", …]
  g1/csv/<date>/<clip>.csv
  soma_uniform/bvh/<date>/<clip>.bvh
```

`MotionLibrary` reads `index.json` once (one request, not 384 failures) and then
resolves each clip highest-fidelity-first:

1. `g1/csv/…` → `G1CsvLoader` — driven entirely by the file's own header row.
   If the header does not name G1 joints it **throws, listing what it found**,
   rather than guessing a column order.
2. `soma_uniform/bvh/…` → `BvhLoader` + `MotionRetargeter` — joint
   correspondence, per-DoF axis extraction onto the URDF's own axes, spine
   collapse onto `waist_yaw`, unit detection. Root height is **never** copied;
   it is solved from the G1's own link lengths.
3. otherwise → `Synthesizer`, badged.

No code change is needed. The provenance badges, the Data sheet and the census
all switch by themselves.

---

## Architecture

```
src/
  data/Dataset.js            the only door to the corpus
  motion/
    Pose.js                  the value every motion source produces (URDF frame)
    Synthesizer.js           pose stream derived from recorded descriptors
    G1CsvLoader.js           header-driven, fails loudly
    BvhLoader.js             full HIERARCHY/MOTION parser
    Retargeter.js            SOMA/BVH → G1, explicitly not a coordinate scale
    GroundContactSolver.js   root height from forward kinematics
    MotionLibrary.js         resolution + provenance
  humanoid/
    HumanoidModel.js         the embodiment interface
    G1ModelAdapter.js        the manufacturer's URDF, one parse, N clones
    HumaModelAdapter.js      second embodiment; reports its own absence
    InstancedField.js        26 articulated robots in 29 draw calls
    Humanoid.js  Troupe.js
  vla/VLAEngine.js           interface + DemoVLAEngine (dataset-driven)
  world/                     Layout, Facility, Arena, Zones, CompareStage
  camera/                    CameraDirector, AutoTour, easing
  render/                    Textures, Surface, Overlays, Quality
  ui/UI.js                   chrome and sheets only
tools/
  build_dataset.py           CSV → atlas.json (source of truth)
  gen_g1_registry.mjs        regenerates the G1 asset registry
  shot.mjs                   build → serve → photograph → report
```

### The seam that matters

`HumanoidModel` is why nothing above `src/humanoid` knows what a G1 is:

```
LANGUAGE → SEMANTIC ACTION → MOTION → POSE → [adapter] → G1 | HUMA | anything
```

Adding an embodiment is one file. `VLAEngine` is the same idea for inference:
implement `processInstruction` / `groundInstruction` / `resolveAction` /
`selectMotion` / `executeMotion` against a live endpoint and every view switches
to real inference with no other change.

### Keeping the robot looking like a G1

Two guards sit in `G1ModelAdapter.applyPose`, so they apply to synthesis, to a
retargeted BVH and to a recorded joint stream alike:

- **A natural envelope** (`NATURAL_LIMITS` in `src/motion/Pose.js`) inside the
  URDF's mechanical limits. The manufacturer's numbers say what the machine
  *can* reach — a knee legally flexes to 2.88 rad — not what it looks right
  doing. Parking joints at their mechanical extremes reads as a broken robot.
- **A first-order filter** (~55 ms), so a pose stream that jumps — a scrub, a
  clip loop, a retarget glitch — eases instead of snapping. `resetFilter()`
  makes a deliberate cut land immediately.

The shell is three materials, not one, because a G1 is three things: painted
composite panels, a gloss-black sensor head and rubber hands, and exposed
machined actuator housings at every joint.

### Ground contact

Whatever produces a pose only ever states joint angles. Where the pelvis has to
sit for the soles to touch is a consequence of the manufacturer's link lengths,
so it is **computed, not authored**: each frame the solver transforms a sole
reference point on each `ankle_roll` link into world space and drops the root so
the lower of the two rests on the floor. A `ballistic` mode handles airborne
poses. This is why nothing floats and nothing sinks, including poses the
synthesiser has never seen.

---

## Performance

Measured on an Apple-silicon laptop at 1760×990, **48 humanoids**, top quality
tier, one cold browser per framing (`npm run bench`):

| framing | fps | draw calls | triangles (colour + shadow) |
|---|---|---|---|
| wide establishing | 60 | 365 | 3.01 M |
| arena | 60 | 374 | 4.31 M |
| bay | 60 | 228 | 4.55 M |
| humanoid close-up | 60 | 209 | 4.54 M |
| language comparison | 60 | 346 | 4.57 M |
| VLA core | 60 | 361 | 3.79 M |

The full 88 s Auto Tour holds 60 fps throughout (`npm run verify` prints it shot
by shot). **Measure cold, one case per browser** — sustained rendering drops this
laptop's GPU clock and every case after the first in a shared session reads low
regardless of what it is doing.

Five things got 48 articulated robots to 60 fps, in order of size:

- **Instanced troupe.** Every humanoid is a clone of one URDF, so link *N*
  shares geometry and material across all of them. The URDF trees still run the
  forward kinematics (and still feed the ground solver and the skeleton
  overlay); their meshes are hidden and their world matrices are copied into one
  `InstancedMesh` per link. **1436 → ~200 draw calls.**
- **Two-level LOD, packed.** `tools/gen_g1_lod.mjs` decimates every link offline
  to 19% of its triangles (161k → 31k per robot); only the nearest six draw at
  full resolution. Hiding an instance by scaling it to zero is *not* enough — a
  degenerate triangle still runs the vertex shader, and the first attempt made
  things worse (18.4 M triangles). Each level is packed into a contiguous prefix
  of its buffer every frame with `count` set to match: **18.4 M → 3.0 M.**
- **View-tracking shadow frustum.** A 46 m shadow box put the whole troupe into
  every shadow pass. A 26 m box snapped to the camera's look-at culls the far
  bays out of it — invisible at that distance, ~9 fps.
- **One spot instead of eight.** Forward rendering pays for every light on every
  mesh; the pads are flat, so each bay's pool of light is an additive decal and
  a single real spot moves to the active bay.
- **Contact shadows instead of SSAO.** `GTAOPass` renders its own depth+normal
  G-buffer — a second full geometry pass — and measured 60 → 34 fps in a
  close-up. One instanced quad per robot, sized and faded by how far its soles
  are off the floor, buys most of the grounding for one draw call. AO remains
  available (`__pragya.gtao.enabled = true`) for stills.

`Quality` (`src/render/Quality.js`) watches the frame rate and steps down a
ladder — render scale, then bloom, then shadow resolution, then troupe shadows —
dropping fast and recovering slowly so the image never oscillates. Set
`__pragya.quality.locked = true` from the console to pin a tier while measuring.

---

## Getting around

A 112 m hall orbited around one pivot is unusable, so navigation is a system:

| | |
|---|---|
| Drag / right-drag / scroll | Orbit · pan across the floor · zoom to pointer |
| `W A S D` `Q` `E` `Shift` | Fly, descend/ascend, sprint — speed scales with altitude |
| Double-click the floor | Travel there, keeping your viewing angle |
| Plan (bottom left) | Click any bay to fly to it, or any floor point to travel |
| `1`–`8` · `[` `]` | Jump to a bay · step around the ring |
| `F` `G` `C` `R` `Esc` | Frame · follow · core · overview · clear |
| `?` `M` `N` `Space` | Controls · plan · annotation density · next chapter |

Hovering names what is under the pointer; the hint line says what to do next.

## Telling the story

Three ways in, for three kinds of visitor:

- **Onboarding** (first visit) — what this is, how to move, what to click.
- **Story** — eight chapters, self-paced. Each one moves the camera, lights the
  relevant part of the facility, and explains it in plain words. Every number in
  the text is read from the corpus, so the narration cannot drift from the data.
- **Auto Tour** — the 88-second cinematic version, 15 shots, letterboxed.

## Reading the instruction

The execution panel under the selection is the point of the whole exercise, so
it is real DOM type — vector, selectable, crisp at any zoom, never a canvas
texture. It carries a chip per language in the corpus (disabled where that clip
has no text), the instruction set large in the humanoid's own script, an English
gloss, the action token, transport, and where the motion came from. Clicking a
chip re-conditions that humanoid live.

Indic scripts are given a real font stack (Noto / Kohinoor / Sangam faces) so
conjuncts and matras shape correctly; nothing is fetched from a CDN.

## Annotations

Callouts are a **projected layer**, not scene geometry: the anchors live in 3D,
everything you read is DOM and SVG. That is what makes the type vector at any
zoom, and — more importantly — it is what makes de-overlap possible at all.

```
anchor (Vector3) → project → cull → rank → de-overlap → DOM card + SVG leader
```

Six things make it legible rather than merely present:

- **Kinds.** `structure` · `data` · `robot` · `motion` · `language` · `caution`,
  each with its own accent and weight. Everything sharing one colour is what
  made the first version unreadable.
- **Radial placement.** Cards are pushed outward from the centre of frame along
  their own anchor's bearing. Offsetting everything up-and-right — the obvious
  thing — piles every callout into one column the moment several anchors
  project near each other.
- **Two-axis relaxation.** Colliding pairs separate along whichever axis needs
  the smaller move, iterated until clear.
- **Chrome as obstacles.** The open sheet, the execution panel, the plan, the
  bar and the brand are read as live rectangles each pass and steered around.
  So is **the subject itself** — annotating a robot by covering it with the
  annotations is this overlay's classic failure.
- **Gutter mode.** When three or more cards cannot sit near their anchors (a
  close-up fills the middle; the panels take the rest), they all move to one
  column **ordered by anchor height**, which is what makes the leaders run
  parallel instead of crossing in a starburst. The stack is fitted to the
  tallest chrome-free band in that column.
- **Ranked, never silently squashed.** What survives a full column is chosen by
  priority, then ordered by height. `npm run verify` reports `drawn`,
  `overflow` (ranked out for lack of room — a decision) and `buried` (sitting
  under chrome — a defect), and fails on the latter.

Density cycles Off → key → all with **N**. *Key* is reserved for what only a
callout can do: point at a part of the machine and name it. Facts the execution
panel already states — the instruction, the action token, the provenance — are
marked `dense` and appear only at full density, which is why the overlay reads
as information rather than as a second copy of the UI.

Sources live in `src/render/AnnotationSources.js` and are entirely data-driven:
the facility set (core, carpet, fence, capture rig, gallery, truss, and one per
bay with real counts), the bay set (its categories, its movement vocabulary, and
each prop with the number of takes that recorded it), the humanoid set (head,
hands, elbow, waist, knee, both soles, pelvis, plus instruction/action/
provenance at full density) and the comparison set.

The camera carries a slow idle parallax: after two seconds of stillness a
sub-degree drift eases in, scaled to viewing distance, applied and removed
around `controls.update()` each frame so it never accumulates into the camera's
real position.

## Interaction

- **Click** any humanoid or bay pad.
- **Motion Atlas** — the package index; expand one for its real categories and
  sampled clips, click a clip to load it onto a humanoid in that bay.
- **Inspect** — instruction, action, clip, motion source, performer
  anthropometry, embodiment status, overlay toggles, camera actions.
- **Language** — corpus-wide coverage, then every language for the selected
  clip; `Stage on the carpet` puts one humanoid per available translation in a
  row on one clock.
- **Compare** — pick 2–4 clips; staged side by side, synchronised.
- **Skeleton** — skeleton, joint frames, root path, hand trajectories, foot
  contacts and facing vector, chosen per package.
- **VLA** — the pipeline trace for the selected humanoid, plus the disclosure.
- **Data** — corpus provenance, taxonomy as found, language coverage, motion
  residency, what is on the floor right now.

## Assets and licences

- Unitree G1: `unitree_ros` / `g1_description`, BSD-3-Clause —
  `src/assets/g1/LICENSE`. Decimated STL set, joint data unmodified.
- PRAGYA wordmark: supplied artwork, `src/assets/brand/pragya-wordmark.jpg`.
  It is keyed out of its purple plate at runtime so it lies on the mats as
  printed fabric, and the brand palette (`#421442` / `#f5e4c8`) is sampled from
  the file rather than eyeballed. It appears four times on the arena carpet and
  once on every bay mat.
- Everything else — floor, walls, carpet field, fence mesh, light pools, bay
  mats, all signage and panels — is generated procedurally at runtime. The
  wordmark is the only image file in this repository.
