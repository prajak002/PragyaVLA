#!/usr/bin/env python3
"""
build_motion_dataset.py — PragyaVLA G1 motion corpus -> the app's data.

SOURCE OF TRUTH. Reads `manifest.csv` and the 1000 retargeted `.npz` files and
emits everything the browser needs:

    public/motion/g1/<clip>.bin   packed joint stream, one per clip
    public/motion/index.json      residency list, so the app knows what is here
    public/data/atlas.json        taxonomy, captions, clip index

Facts established by measurement before anything was written, not assumed:

  * `joint_angles` is (T, 29) in the CANONICAL UNITREE G1 ORDER. Confirmed by
    tools/verify_joint_order.py, which checks that a clip named "kick_high_left"
    excites the left leg columns, "wave_both" the shoulder columns, and so on.
    The order also matches g1_29dof.urdf verbatim.
  * The stream is 30 fps. The paired preview videos are 60 fps and carry exactly
    twice the frame count of their npz, so the motion is half that.
  * `base_frame_pos` is the pelvis in metres, Z-up; `base_frame_wxyz` is the
    base orientation as (w, x, y, z).

The app's G1 is the 23-DoF variant, so six recorded DoF have no counterpart:
waist_roll/pitch and both wrist_pitch/yaw. They are NOT dropped silently — the
waist pair becomes whole-body lean (the 23-DoF torso cannot take it any other
way) and the wrist pair is reported in the manifest as unmapped.

    python3 tools/build_motion_dataset.py [--src DIR] [--min-frames N]
"""
import argparse, ast, csv, json, math, os, re, struct, sys, zipfile
from collections import Counter, defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DEFAULT_SRC = os.path.expanduser('~/Downloads/motionlang_1000_check')

# Canonical Unitree G1 29-DoF order, verified against g1_29dof.urdf.
JOINTS29 = [
    'left_hip_pitch_joint', 'left_hip_roll_joint', 'left_hip_yaw_joint',
    'left_knee_joint', 'left_ankle_pitch_joint', 'left_ankle_roll_joint',
    'right_hip_pitch_joint', 'right_hip_roll_joint', 'right_hip_yaw_joint',
    'right_knee_joint', 'right_ankle_pitch_joint', 'right_ankle_roll_joint',
    'waist_yaw_joint', 'waist_roll_joint', 'waist_pitch_joint',
    'left_shoulder_pitch_joint', 'left_shoulder_roll_joint', 'left_shoulder_yaw_joint',
    'left_elbow_joint', 'left_wrist_roll_joint', 'left_wrist_pitch_joint', 'left_wrist_yaw_joint',
    'right_shoulder_pitch_joint', 'right_shoulder_roll_joint', 'right_shoulder_yaw_joint',
    'right_elbow_joint', 'right_wrist_roll_joint', 'right_wrist_pitch_joint', 'right_wrist_yaw_joint',
]

FPS = 30.0                  # measured from the paired 60 fps previews
Q = 8192.0                  # int16 quantum for joint angles: +-4 rad at 1.2e-4 precision

LANG_NAMES = {
    'en': ('English', 'English'), 'hi': ('Hindi', 'हिन्दी'), 'bn': ('Bengali', 'বাংলা'),
    'ta': ('Tamil', 'தமிழ்'), 'te': ('Telugu', 'తెలుగు'),
}

# Display names for the corpus's own ten categories.
CATEGORY_NAMES = {
    'locomotion': 'Locomotion', 'gesture': 'Gesture', 'manipulation': 'Manipulation',
    'sports': 'Sports', 'combat': 'Combat', 'dance': 'Dance', 'exercise': 'Exercise',
    'posture': 'Posture', 'affect': 'Affective', 'mimicry': 'Mimicry',
}

# Which overlays and staging a category wants. Derived from the category, and
# labelled in the UI as staging rather than as recorded prop data.
CATEGORY_STAGING = {
    'manipulation': ['50cm box', 'crate', 'shelves (scaffolding)'],
    'sports': ['50cm box', 'small item'],
    'combat': ['wall'],
    'exercise': ['50cm box'],
    'posture': ['chair'],
    'locomotion': ['50cm box', 'ladder'],
    'gesture': [], 'dance': [], 'affect': [], 'mimicry': ['wall'],
}


def npy(raw):
    major = raw[6]
    if major == 1:
        (hlen,) = struct.unpack('<H', raw[8:10]); off = 10
    else:
        (hlen,) = struct.unpack('<I', raw[8:12]); off = 12
    h = ast.literal_eval(raw[off:off + hlen].decode('latin1'))
    body = raw[off + hlen:]
    count = 1
    for d in h['shape']:
        count *= d
    if h['descr'] != '<f4':
        raise ValueError(f'unexpected dtype {h["descr"]}')
    return h['shape'], struct.unpack('<' + 'f' * count, body[:count * 4])


def read_clip(path):
    z = zipfile.ZipFile(path)
    need = {'joint_angles.npy', 'base_frame_pos.npy', 'base_frame_wxyz.npy'}
    have = set(z.namelist())
    if not need <= have:
        raise ValueError(f'missing arrays: {sorted(need - have)}')
    ja_shape, ja = npy(z.read('joint_angles.npy'))
    bp_shape, bp = npy(z.read('base_frame_pos.npy'))
    bq_shape, bq = npy(z.read('base_frame_wxyz.npy'))
    T, J = ja_shape
    if J != 29:
        raise ValueError(f'expected 29 joints, found {J}')
    if bp_shape[0] != T or bq_shape[0] != T:
        raise ValueError('array lengths disagree')
    return T, ja, bp, bq


# Joints that carry a motion's readable content. Wrist roll and the waist
# contribute almost nothing to a silhouette at troupe scale.
EXPRESSIVE = list(range(0, 12)) + [12] + [15, 16, 17, 18, 22, 23, 24, 25]


def motion_score(T, ja, bp):
    """
    How much MOTION a clip actually contains, so the floor can be filled with
    the most distinctive takes rather than whatever came first in the file
    listing. Every term is measured off the recorded joint stream.

      excursion   total angular range summed over the expressive joints —
                  separates a kick from a stand
      activity    how many joints move at all; a clip that moves eighteen
                  joints reads as a whole-body action, one that moves three
                  reads as a fidget
      pace        mean absolute joint velocity, so slow drifts score below
                  something with attack
      travel      net root displacement and height variation, which is what
                  makes locomotion and jumps legible from a distance

    Returned as a dict so the report can show WHY a clip ranked where it did.
    """
    J = 29
    ranges, vel = [], 0.0
    for j in EXPRESSIVE:
        col = ja[j::J]
        lo = hi = col[0]
        prev = col[0]
        d = 0.0
        for v in col:
            if v < lo: lo = v
            if v > hi: hi = v
            d += abs(v - prev)
            prev = v
        ranges.append(hi - lo)
        vel += d
    excursion = sum(ranges)
    active = sum(1 for r in ranges if r > 0.20)
    pace = vel / max(1, T)

    xs, ys, zs = bp[0::3], bp[1::3], bp[2::3]
    travel = math.hypot(xs[-1] - xs[0], ys[-1] - ys[0])
    span = math.hypot(max(xs) - min(xs), max(ys) - min(ys))
    lift = max(zs) - min(zs)

    # Normalised and weighted. The constants are the corpus's own rough upper
    # quartiles, so a score near 1 means "as lively as the liveliest takes".
    score = (
        0.34 * min(1.0, excursion / 26.0)
        + 0.26 * min(1.0, active / 16.0)
        + 0.18 * min(1.0, pace / 0.85)
        + 0.14 * min(1.0, span / 4.0)
        + 0.08 * min(1.0, lift / 0.45)
    )
    return {
        'score': round(score, 4),
        'excursion': round(excursion, 2),
        'activeJoints': active,
        'pace': round(pace, 4),
        'travel': round(travel, 2),
        'span': round(span, 2),
        'lift': round(lift, 3),
    }


# The 23 columns the app's G1 can actually drive, in the 29-DoF order. The six
# it cannot (waist roll/pitch, both wrist pitch/yaw) are left out of the pose
# signature for the same reason they are left out of the rig: they do not reach
# the machine, so they must not influence which motions are chosen for it.
DRIVEN = list(range(0, 13)) + [15, 16, 17, 18, 19] + [22, 23, 24, 25, 26]


def pose_signature(T, ja):
    """
    A compact description of WHAT A CLIP LOOKS LIKE, so the floor can be filled
    with motions that differ from each other rather than with whichever ones
    scored highest.

    Ranking by liveliness alone fills the floor from one corner of the corpus:
    every pick is a big, fast, whole-body motion, and a hundred of those read as
    a hundred robots doing the same thing even though no two streams are equal.
    The quiet takes that carry the clearest meaning — a wave, a bow, a punch —
    are exactly the ones a liveliness ranking never reaches.

    Two numbers per driven joint: where the joint SITS (its mean) and how far it
    TRAVELS (its range). Together they separate a kick from a wave from a
    crouch, which is all the selector needs, and they cost 46 floats per clip
    rather than a whole resampled stream.
    """
    J = 29
    sig = []
    for j in DRIVEN:
        col = ja[j::J]
        lo = hi = col[0]
        total = 0.0
        for v in col:
            if v < lo: lo = v
            if v > hi: hi = v
            total += v
        sig.append(round(total / max(1, T), 3))
        sig.append(round(hi - lo, 3))
    return sig


def pack(T, ja, bp, bq):
    """
    Structure-of-arrays so the browser can decode each block in one pass.

      header  magic 'PG1M', u16 version, u16 joints, u32 frames, f32 fps, f32 quantum
      int16   joints  T*29   angle = value / quantum
      float32 rootPos T*3    metres, Z-up, as recorded
      int16   rootQ   T*4    (w,x,y,z), value / 32767
    """
    out = bytearray()
    out += b'PG1M'
    out += struct.pack('<HHIff', 1, 29, T, FPS, Q)
    ang = bytearray()
    for v in ja:
        q = int(round(max(-4.0, min(4.0, v)) * Q))
        ang += struct.pack('<h', max(-32768, min(32767, q)))
    out += ang
    out += struct.pack('<' + 'f' * len(bp), *bp)
    qt = bytearray()
    for v in bq:
        q = int(round(max(-1.0, min(1.0, v)) * 32767))
        qt += struct.pack('<h', q)
    out += qt
    return bytes(out)


COLLECTIONS = ('KIT|CMU|ACCAD|BMLmovi|BMLhandball|Eyes_Japan_Dataset|MPI_HDM05|'
               'MPI_mosh|BioMotionLab_NTroje|EKUT|DFaust_67|Transitions_mocap|SFU|'
               'SSM_synced|TotalCapture|HumanEva')
STOP = {'a', 'an', 'the', 'robot', 'robots', 'his', 'her', 'their', 'its',
        'and', 'then', 'is', 'are', 'with', 'of', 'to', 'in', 'on'}
# Archive bookkeeping that survives the filename cleanup but names nothing:
# subject codes, capture-session markers, format tags.
NOISE = {'hdm', 'mm', 'subject', 'mosh', 'take', 'trial', 'gen', 'poses',
         'keypoints', 'retargeted', 'c3d', 'seq', 'rec', 'cap', 'session'}


def take_name(basename):
    """The source archive's own name for the take, cleaned up."""
    s = re.sub(r'\.npz$', '', basename)
    s = re.sub(r'^_D__HumanML3d_amass_data_', '', s)
    s = re.sub(r'_poses_keypoints_retargeted$', '', s)
    s = re.sub(rf'^({COLLECTIONS})_', '', s)
    s = re.sub(r'_c3d_', '_', s)
    s = re.sub(r'[^A-Za-z0-9]+', '_', s).strip('_')
    return re.sub(r'_+', '_', s)


def action_token(basename, english_caption):
    """
    A readable action label.

    Most takes are named for what they contain ("kick_high_left02"), and that
    name is the best label there is. But whole archives — CMU above all — name
    takes only by subject and trial ("144_144_08"), which tells a reader
    nothing. Those fall back to the take's own English caption, which is the
    only other description the corpus offers.
    """
    t = take_name(basename)
    words = [w for w in re.split(r'_+', t)
             if re.search(r'[A-Za-z]{3}', w) and w.lower() not in NOISE]
    if words:
        return '_'.join(words).upper()[:46]
    cap = re.sub(r'[^A-Za-z0-9 ]+', ' ', english_caption or '').split()
    keep = [w for w in cap if w.lower() not in STOP][:5]
    return ('_'.join(keep).upper()[:46]) or f'TAKE_{t.upper()[:24]}' or 'UNNAMED'


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--src', default=DEFAULT_SRC)
    ap.add_argument('--min-frames', type=int, default=20)
    a = ap.parse_args()

    manifest = os.path.join(a.src, 'manifest.csv')
    if not os.path.exists(manifest):
        sys.exit(f'manifest.csv not found in {a.src}')

    out_motion = os.path.join(ROOT, 'public', 'motion', 'g1')
    os.makedirs(out_motion, exist_ok=True)
    for f in os.listdir(out_motion):
        if f.endswith('.bin'):
            os.remove(os.path.join(out_motion, f))

    rows = list(csv.DictReader(open(manifest, encoding='utf-8')))
    clips, resident, skipped = [], [], []
    cat_count = Counter()
    lang_count = Counter()
    total_frames = 0
    unmapped = ['waist_roll_joint', 'waist_pitch_joint',
                'left_wrist_pitch_joint', 'left_wrist_yaw_joint',
                'right_wrist_pitch_joint', 'right_wrist_yaw_joint']

    for r in rows:
        base = os.path.basename(r['npz_repo_path'])
        src = os.path.join(a.src, base)
        if not os.path.exists(src):
            skipped.append((base, 'npz not present')); continue
        try:
            T, ja, bp, bq = read_clip(src)
        except Exception as e:
            skipped.append((base, str(e))); continue
        if T < a.min_frames:
            skipped.append((base, f'{T} frames — too short to read as a motion')); continue

        cid = f"{int(r['clip_id']):04d}"
        rel = f'g1/{cid}.bin'
        with open(os.path.join(ROOT, 'public', 'motion', f'{cid}.bin'.join(['g1/', '']) if False else os.path.join('g1', f'{cid}.bin')), 'wb') if False else open(os.path.join(out_motion, f'{cid}.bin'), 'wb') as fh:
            fh.write(pack(T, ja, bp, bq))
        resident.append(rel)

        cat = r['category']
        lang = r['language']
        cat_count[cat] += 1
        lang_count[lang] += 1
        total_frames += T

        descriptions = {lang: [r['caption']]}
        if lang != 'en' and r['english_caption']:
            descriptions['en'] = [r['english_caption']]

        # Root travel and height, straight from the recording.
        zs = bp[2::3]
        xs = bp[0::3]
        ys = bp[1::3]
        travel = math.hypot(xs[-1] - xs[0], ys[-1] - ys[0])
        metrics = motion_score(T, ja, bp)

        clips.append({
            'id': cid,
            'name': base,
            'package': CATEGORY_NAMES.get(cat, cat.title()),
            'category': CATEGORY_NAMES.get(cat, cat.title()),
            'durationFrames': T,
            'fps': FPS,
            'isNeutral': False,
            'movement': cat,
            'bodyPosition': '',
            'horizontalMove': '1' if travel > 0.35 else '0',
            'verticalMove': '1' if (max(zs) - min(zs)) > 0.12 else '0',
            'translates': travel > 0.35,
            'elevates': (max(zs) - min(zs)) > 0.12,
            'props': '0',
            'complexAction': '0',
            'repeatedAction': '0',
            'style': 'neutral',
            'shortDescription': r['english_caption'],
            'technicalDescription': '',
            'semanticAction': action_token(base, r['english_caption']),
            'takeName': take_name(base),
            'actorUid': '',
            'take': {'name': take_name(base)[:64], 'date': '',
                     'org': r['npz_repo_path'].split('/')[0]},
            'sources': {
                'g1Bin': rel,
                'g1Csv': '', 'somaUniformBvh': '', 'somaProportionalBvh': '', 'somaShapeNpz': '',
                'preview': r['video_basename'],
                'url': r['npz_url'],
            },
            'motion': metrics,
            'sig': pose_signature(T, ja),
            'score': metrics['score'],
            'travelM': round(travel, 3),
            'rootHeightM': [round(min(zs), 3), round(max(zs), 3)],
            'descriptions': descriptions,
        })

    # Rank within each caption language, so every column can be filled from the
    # liveliest takes that language actually has.
    by_lang = defaultdict(list)
    for c in clips:
        by_lang[list(c['descriptions'].keys())[0]].append(c)
    for group in by_lang.values():
        group.sort(key=lambda c: -c['score'])
        for i, c in enumerate(group):
            c['rank'] = i

    by_cat = defaultdict(list)
    for c in clips:
        by_cat[c['package']].append(c)

    packages = []
    for name, group in sorted(by_cat.items(), key=lambda kv: -len(kv[1])):
        key = next(k for k, v in CATEGORY_NAMES.items() if v == name)
        langs = Counter(list(c['descriptions'].keys())[0] for c in group)
        packages.append({
            'id': re.sub(r'[^a-z0-9]+', '-', name.lower()).strip('-'),
            'name': name,
            'count': len(group),
            'totalFrames': sum(c['durationFrames'] for c in group),
            'categories': [{'id': re.sub(r'[^a-z0-9]+', '-', name.lower()), 'name': name, 'count': len(group)}],
            'facets': {
                'movement': [{'value': key, 'count': len(group)}],
                'bodyPosition': [],
                'props': [{'value': p, 'count': 0} for p in CATEGORY_STAGING.get(key, [])],
            },
            'sampled': len(group),
            'staging': CATEGORY_STAGING.get(key, []),
        })

    doc = {
        'meta': {
            'dataset': 'PragyaVLA G1 motions (HumanML3D / AMASS, retargeted to Unitree G1)',
            'sourceFile': 'manifest.csv + 1000 retargeted .npz',
            'sourceBytes': sum(os.path.getsize(os.path.join(a.src, f))
                               for f in os.listdir(a.src) if f.endswith('.npz')),
            'sourceColumns': 8,
            'rows': len(rows),
            'malformedRows': len(skipped),
            'sampledClips': len(clips),
            'fps': FPS,
            'fpsSource': 'measured: paired previews are 60 fps with exactly twice the npz frame count',
            'totalFrames': total_frames,
            'jointsRecorded': 29,
            'jointsDriven': 23,
            'unmappedJoints': unmapped,
            'note': ('Joint streams are resident and play directly. Six recorded DoF have no '
                     'counterpart on the 23-DoF G1: waist roll/pitch become whole-body lean, '
                     'wrist pitch/yaw are unmapped.'),
        },
        'languages': [
            {'id': L, 'name': LANG_NAMES[L][0], 'nativeName': LANG_NAMES[L][1],
             'isSource': L == 'en', 'coverage': lang_count[L],
             'coverageRatio': round(lang_count[L] / max(1, len(clips)), 6)}
            for L in ['en', 'hi', 'bn', 'ta', 'te']
        ],
        'packages': packages,
        'categories': [{'id': p['id'], 'name': p['name'], 'count': p['count']} for p in packages],
        'actors': [],
        'clips': clips,
    }

    os.makedirs(os.path.join(ROOT, 'public', 'data'), exist_ok=True)
    with open(os.path.join(ROOT, 'public', 'data', 'atlas.json'), 'w', encoding='utf-8') as f:
        json.dump(doc, f, ensure_ascii=False, separators=(',', ':'))
    with open(os.path.join(ROOT, 'public', 'motion', 'index.json'), 'w', encoding='utf-8') as f:
        json.dump({'files': sorted(resident), 'fps': FPS, 'format': 'PG1M/1'}, f)

    size = sum(os.path.getsize(os.path.join(out_motion, f)) for f in os.listdir(out_motion))
    scores = sorted(c['score'] for c in clips)
    q = lambda f: scores[int(len(scores) * f)]
    print(f'clips {len(clips)} / {len(rows)}   skipped {len(skipped)}')
    print(f'motion score  min {scores[0]:.3f}  p25 {q(.25):.3f}  p50 {q(.5):.3f}  '
          f'p75 {q(.75):.3f}  max {scores[-1]:.3f}')
    top = sorted(clips, key=lambda c: -c['score'])[:6]
    print('liveliest takes:')
    for c in top:
        m = c['motion']
        print(f"  {c['score']:.3f}  {c['semanticAction'][:34]:<34} "
              f"exc={m['excursion']:6.1f} joints={m['activeJoints']:2d} "
              f"pace={m['pace']:.2f} span={m['span']:.1f}")
    dull = sorted(clips, key=lambda c: c['score'])[:4]
    print('dullest takes (ranked last, still available):')
    for c in dull:
        m = c['motion']
        print(f"  {c['score']:.3f}  {c['semanticAction'][:34]:<34} "
              f"exc={m['excursion']:6.1f} joints={m['activeJoints']:2d}")
    print(f'frames {total_frames:,}   motion payload {size/1e6:.1f} MB   '
          f'atlas {os.path.getsize(os.path.join(ROOT,"public","data","atlas.json"))/1e6:.2f} MB')
    for p in packages:
        print(f'  {p["count"]:4d}  {p["name"]:<14} {p["totalFrames"]:>7,} frames')
    print('languages:', dict(lang_count))
    if skipped:
        print(f'\nskipped {len(skipped)}:')
        for b, why in skipped[:8]:
            print(f'  {why:<48} {b[:60]}')


if __name__ == '__main__':
    main()
