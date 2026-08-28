#!/usr/bin/env python3
"""
verify_joint_order.py — confirm the NPZ joint column order before trusting it.

The 29 columns of `joint_angles` are unlabelled. The canonical Unitree G1 order
is known, and g1_29dof.urdf on this machine lists it, but assuming a column
layout is exactly the mistake that produces a robot which moves wrongly while
looking fine. So this checks the assumption against motions whose content is
named in the filename: a left kick must excite the LEFT LEG columns, a right
kick the RIGHT LEG, a wave the ARM columns. If the mapping were wrong, or
mirrored, these would not line up.
"""
import ast, glob, os, struct, sys, zipfile

JOINTS = [
    'left_hip_pitch', 'left_hip_roll', 'left_hip_yaw', 'left_knee',
    'left_ankle_pitch', 'left_ankle_roll',
    'right_hip_pitch', 'right_hip_roll', 'right_hip_yaw', 'right_knee',
    'right_ankle_pitch', 'right_ankle_roll',
    'waist_yaw', 'waist_roll', 'waist_pitch',
    'left_shoulder_pitch', 'left_shoulder_roll', 'left_shoulder_yaw',
    'left_elbow', 'left_wrist_roll', 'left_wrist_pitch', 'left_wrist_yaw',
    'right_shoulder_pitch', 'right_shoulder_roll', 'right_shoulder_yaw',
    'right_elbow', 'right_wrist_roll', 'right_wrist_pitch', 'right_wrist_yaw',
]
GROUP = {**{i: 'LEFT LEG' for i in range(0, 6)},
         **{i: 'RIGHT LEG' for i in range(6, 12)},
         **{i: 'WAIST' for i in range(12, 15)},
         **{i: 'LEFT ARM' for i in range(15, 22)},
         **{i: 'RIGHT ARM' for i in range(22, 29)}}


def read_npy(raw):
    major = raw[6]
    if major == 1:
        (hlen,) = struct.unpack('<H', raw[8:10]); off = 10
    else:
        (hlen,) = struct.unpack('<I', raw[8:12]); off = 12
    h = ast.literal_eval(raw[off:off + hlen].decode('latin1'))
    return h, raw[off + hlen:]


def load(path):
    z = zipfile.ZipFile(path)
    out = {}
    for n in z.namelist():
        h, blob = read_npy(z.read(n))
        cnt = 1
        for d in h['shape']:
            cnt *= d
        vals = struct.unpack('<' + 'f' * cnt, blob[:cnt * 4])
        out[n.replace('.npy', '')] = (h['shape'], vals)
    return out


def ranges(path):
    d = load(path)
    shape, vals = d['joint_angles']
    T, J = shape
    out = []
    for j in range(J):
        col = vals[j::J]
        out.append(max(col) - min(col))
    return out, T


def main(root):
    probes = [
        ('kick_high_left', 'LEFT LEG'),
        ('kick_high_right', 'RIGHT LEG'),
        ('_wave', 'ARM'),
        ('walk', 'LEG'),
    ]
    files = glob.glob(os.path.join(root, '*.npz'))
    print(f'{len(files)} npz files\n')
    ok = True
    for needle, expect in probes:
        hits = [f for f in files if needle in os.path.basename(f).lower()]
        if not hits:
            print(f'{needle:18s} no clip matched — skipped')
            continue
        f = sorted(hits)[0]
        rng, T = ranges(f)
        top = sorted(range(len(rng)), key=lambda i: -rng[i])[:5]
        groups = [GROUP[i] for i in top]
        good = any(expect in g for g in groups[:3])
        ok = ok and good
        print(f'{needle:18s} {"OK " if good else "MISMATCH"}  {T:4d} frames  '
              f'{os.path.basename(f)[:52]}')
        for i in top:
            print(f'      {rng[i]:6.3f} rad  [{i:2d}] {JOINTS[i]:22s} {GROUP[i]}')
        print()
    print('joint order consistent with the canonical Unitree G1 layout'
          if ok else 'JOINT ORDER DOES NOT MATCH — do not ship this mapping')
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1
                  else os.path.expanduser('~/Downloads/motionlang_1000_check')))
