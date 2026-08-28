# PRAGYA VLA — Multilingual Humanoid Motion

Two hundred Unitree G1 humanoids on an open floor. Each one is executing a
different recorded motion, and each was given its instruction in one of five
languages. The floor is cut into five columns — one per language — because that
is the claim: **language is what drives the movement.**

Nobody instructs a robot by choosing a category from a menu. They speak to it.
So motion category is a property of a clip here, not a place you stand in.

Three.js / WebGL2. Vanilla ES modules. No backend.

```bash
npm install
npm run data      # convert the .npz corpus into motion blocks + atlas.json
npm run verify:joints   # re-check the npz joint column order against known motions
npm run dev       # http://localhost:5173
npm run build && npm run preview
npm run shot      # build, serve headless, photograph each framing
npm run bench     # cold fps per framing, one browser each
npm run verify    # drive every sheet + the full tour, fail on any console error
npm run tourshots # photograph the Auto Tour played from the top
```

---

## What is real, and what is not

| Thing | Status |
|---|---|
| Motion on screen | **Recorded.** 995 clips of AMASS / HumanML3D capture retargeted to the Unitree G1, played from their own joint streams. |
| Taxonomy, counts, captions, clip durations | **Read from the corpus.** Nothing is typed in. |
| Frame rate | **Measured**, not assumed — see below. |
| Joint column order | **Verified**, not assumed — see below. |
| The Unitree G1 | **The manufacturer's URDF** (`g1_23dof.urdf`) and its 29 meshes, BSD-3. Joint axes, origins and limits are Unitree's. |
| Six recorded DoF | **Reported, not dropped quietly.** See *29 in, 23 out*. |
| Props on the bay mats | **Staging**, chosen per category, and labelled as such — this corpus records no props. |
| The VLA pipeline | **A dataset-driven demonstration.** No model runs. |
| SOMA Huma | **Adapter present, asset absent.** Reported as unavailable, never faked with a recoloured G1. |

### Corpus, as found

`~/Downloads/motionlang_1000_check` — 1000 `.npz` (25 MB), 1000 preview `.mp4`,
`manifest.csv`. The PragyaVLA G1 motions dataset.

- **5 languages**, 200 clips each: English, Hindi, Bengali, Tamil, Telugu.
  Each clip is captioned in **one** of them and carries an English gloss.
- **10 motion categories** (combat, sports, dance, exercise, mimicry, affect,
  gesture, manipulation, posture, locomotion) — carried as a property of each
  clip, and dealt across every column so a language is not forty variations of
  one thing.
- **995 clips / 181,705 frames** survive; five are 2–19 frames long and are
  skipped as too short to read as a motion, listed by name at build time.

### On the floor

| | |
|---|---|
| Columns | 5 — one per language, 5 wide × 8 deep |
| Humanoids | 200 |
| Distinct motions | 200 — no clip is used twice anywhere |
| Motion source | recorded G1 joint streams, played as retargeted |

### Two things established by measurement, not assumption

**Frame rate is 30 fps.** The `.npz` files carry no rate. Each paired preview
video is 60 fps and holds *exactly twice* the frame count of its joint stream,
so the motion is half that. `tools/build_motion_dataset.py` records both the
number and how it was obtained, and the Data sheet shows it.

**Joint column order is the canonical Unitree G1 layout.** The 29 columns of
`joint_angles` are unlabelled, and guessing a column order is precisely how you
get a robot that moves wrongly while looking fine. `tools/verify_joint_order.py`
checks the assumption against motions whose content is named in the filename:

```
kick_high_left     OK   1.961 rad [ 3] left_knee       LEFT LEG
                        1.900 rad [ 0] left_hip_pitch  LEFT LEG
wave_both          OK   1.682 rad [16] left_shoulder_roll  LEFT ARM
                        1.555 rad [22] right_shoulder_pitch RIGHT ARM
```

A left kick excites the left leg, a two-handed wave both shoulders. The order
also matches `g1_29dof.urdf` verbatim.

### 29 in, 23 out

The recording is 29-DoF; this application's G1 is the 23-DoF variant. Six
columns have no joint to drive, and none of them is discarded silently:

| Recorded | Handling |
|---|---|
| `waist_roll`, `waist_pitch` | Become **whole-body lean** — the only way a 23-DoF torso can express them |
| `left/right_wrist_pitch`, `..._yaw` | **Unmapped**, and reported in the Data sheet |

Recorded angles are **not** clamped by this application's natural envelope —
that guard exists to stop *synthesis* folding the robot through itself, and
applying it to a real retarget would quietly rewrite the capture. The URDF's own
limits still apply inside `setJointValue`.

### Root height: contact or airborne

Planting the lowest sole every frame is right for walking and kills every jump.
Driving the root purely from the recording preserves jumps but makes a walk bob,
because the pelvis rises and falls in stance too. So the loader takes the 10th
percentile of recorded pelvis height as *stance*, stays in contact at or below
it, and goes ballistic above it. Trajectories are **centred** on each humanoid's
stage rather than started there — net displacement is 0.20 m at the median and
7.95 m at the extreme, so the motion needs re-centring, never scaling.

## The stage

No building. The previous version was an enclosed research facility — walls,
truss, observation gallery, safety fence, per-category bays, signage — and all
of it was scenery competing with the thing the scene is about. What is left:

- an endless pale checkerboard dissolving into white at the horizon
- soft, key-dominant light and per-robot contact shadows, no shadow map
- the PRAGYA carpet, the one piece of built geometry
- one floor lane and one floating label per language

**Bloom is off, and the reason is worth recording.** `UnrealBloomPass` thresholds
on *luminance*. At 0.95 it caught only genuine emitters in the old dark
facility; on a white floor under a white sky almost every pixel clears 0.95, so
the pass bloomed the entire frame and flattened two hundred robots into pale
smudges. There are no emitters on this stage to justify keeping it.

The G1's shell is rendered a mid slate rather than its showroom white for the
same reason the reference renders its figures in a single mid value: against a
white ground a white robot has no silhouette, and you are meant to read pose.

## Motion pipeline

```
manifest.csv + 995 .npz
   └─ tools/build_motion_dataset.py
        ├─ public/motion/g1/<id>.bin    packed joint stream, 14.2 MB total
        ├─ public/motion/index.json     residency list
        └─ public/data/atlas.json       taxonomy, captions, clip index
```

Block format, little-endian, structure-of-arrays so each block decodes in one
pass:

```
'PG1M'  u16 version  u16 joints(29)  u32 frames  f32 fps  f32 quantum
int16   [frames*29]  joint angles, radians = value / quantum
float32 [frames*3]   pelvis position, metres, Z-up, as recorded
int16   [frames*4]   base orientation (w,x,y,z), value / 32767
```

`MotionLibrary` resolves highest-fidelity-first — recorded block, then a
per-clip CSV stream, then a SOMA BVH retarget, then metadata synthesis — and
loads lazily, so only the clips actually on the floor are ever fetched. The
synthesiser and the BVH retargeter remain in place as fallbacks for corpora that
ship no joint data.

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

Measured on an Apple-silicon laptop at 1760×990, **200 humanoids**, top quality
tier, one cold browser per framing (`npm run bench`):

| framing | fps | draw calls | triangles | LOD hi/lo |
|---|---|---|---|---|
| wide | 55 | 54 | 6.20 M | 0 / 200 |
| overview | 56 | 54 | 6.20 M | 0 / 200 |
| one column | 53 | 72 | 6.98 M | 6 / 194 |
| humanoid close-up | 55 | 80 | 7.11 M | 7 / 193 |
| comparison | 54 | 93 | 6.85 M | 5 / 195 |
| floor level | 54 | 81 | 6.72 M | 4 / 196 |

**53–56 fps, not 60, and it is CPU-bound.** Halving the triangle budget (a
harder LOD, 6.2 M → 2.7 M) moved the frame rate by one frame per second, which
rules out fill and geometry. The cost is two hundred forward-kinematics passes
per frame — `motion.sample` → `applyPose` → `GroundContactSolver.solve`, the
last of which walks the whole URDF tree twice per robot. That is the thing to
attack if it needs to go faster; the LOD is already generous because it is free.

Four things made 200 articulated robots affordable at all:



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
| `Tab` / `⇧Tab` | Next / previous panel (Motion Atlas → Inspect → Language → Compare → VLA → Data, then closed) |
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
  clip. **This corpus captions each clip exactly once** (a native caption plus
  an English gloss), so "the same motion in five languages" does not exist in
  it. The staging button puts one take *per language from a single category* on
  the carpet instead — five different clips — and every surface says which of
  the two comparisons you are looking at:
  `sameClip: true` one clip several ways, shared clock;
  `sameClip: false` different takes, independent clocks.
  `npm run verify` asserts the staged row matches its own claim.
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
