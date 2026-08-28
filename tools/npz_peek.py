#!/usr/bin/env python3
"""
npz_peek.py — read .npz without numpy.

An .npz is a zip of .npy members, and a .npy is a short header followed by raw
little-endian data. numpy is not installed here and this project should not
require it just to look at a file, so the format is parsed directly.
"""
import ast, struct, sys, zipfile


def read_npy(raw):
    assert raw[:6] == b'\x93NUMPY', 'not a .npy member'
    major = raw[6]
    if major == 1:
        (hlen,) = struct.unpack('<H', raw[8:10]); off = 10
    else:
        (hlen,) = struct.unpack('<I', raw[8:12]); off = 12
    header = ast.literal_eval(raw[off:off + hlen].decode('latin1'))
    return header, raw[off + hlen:]


FMT = {'<f4': ('f', 4), '<f8': ('d', 8), '<i4': ('i', 4), '<i8': ('q', 8),
       '<u4': ('I', 4), '<u1': ('B', 1), '|b1': ('?', 1)}


def values(header, blob, limit=None):
    d = header['descr']
    if d not in FMT:
        return None
    code, size = FMT[d]
    n = len(blob) // size
    if limit:
        n = min(n, limit)
    return struct.unpack('<' + code * n, blob[:n * size])


def peek(path, dump=0):
    z = zipfile.ZipFile(path)
    print(f'{path}')
    for name in z.namelist():
        raw = z.read(name)
        try:
            h, blob = read_npy(raw)
        except Exception as e:
            print(f'  {name}: unreadable ({e})'); continue
        shape = h['shape']
        print(f'  {name:28s} shape={str(shape):18s} dtype={h["descr"]:6s} '
              f'fortran={h["fortran_order"]}')
        v = values(h, blob, limit=max(dump, 12))
        if v is None:
            print(f'      (object/str array) first bytes: {blob[:80]!r}')
        else:
            lo, hi = (min(v), max(v)) if v else (0, 0)
            print(f'      first: {[round(x, 4) for x in v[:8]]}')
            print(f'      range over sample: {lo:.4f} .. {hi:.4f}')


if __name__ == '__main__':
    for p in sys.argv[1:] or []:
        peek(p)
        print()
