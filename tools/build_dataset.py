#!/usr/bin/env python3
"""
build_dataset.py — BONE-SEED (translated) -> public/data/atlas.json

SOURCE OF TRUTH. Nothing in the web app invents a category, a language, a clip,
a duration or a translation; every one of those comes out of this file, and this
file only ever reads what is in the CSV.

The CSV is ~600 MB / 142k rows, so it is never shipped to the browser. This
builder streams it once and emits:

  * the real package/category taxonomy, with real counts
  * the real language set, with real per-language coverage
  * a deterministic, diversity-maximising sample of clips carrying their full
    metadata and all five language descriptions
  * facet histograms (movement type, body position, props) for the zone HUDs

Run:  python3 tools/build_dataset.py [--csv PATH] [--per-package N]
"""
import argparse, collections, csv, json, os, re, sys, unicodedata

csv.field_size_limit(10 ** 9)

DEFAULT_CSV = os.path.expanduser("~/Downloads/bones-seed-translated.csv")
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                   "public", "data", "atlas.json")

# The four translation suffixes actually present as columns in the CSV. English
# is the source language and carries no suffix. Discovered, not assumed: see
# _discover_languages().
LANG_NAMES = {
    "en": ("English", "English"),
    "hi": ("Hindi", "हिन्दी"),
    "bn": ("Bengali", "বাংলা"),
    "ta": ("Tamil", "தமிழ்"),
    "te": ("Telugu", "తెలుగు"),
}

def slug(s):
    s = unicodedata.normalize("NFKD", (s or "").strip().lower())
    out = "".join(c if c.isalnum() else "-" for c in s)
    while "--" in out:
        out = out.replace("--", "-")
    return out.strip("-") or "unknown"


def _discover_languages(header):
    """Language ids come from the column names, never from a hard-coded list."""
    langs = ["en"]
    for col in header:
        if col.startswith("content_natural_desc_1_"):
            langs.append(col[len("content_natural_desc_1_"):])
    return langs


ACTION_TRAIL = re.compile(r"(?:__[A-Za-z]\d+)?(?:_\d+)?$")


def semantic_action(row, g):
    """
    The ACTION token for a clip.

    Taken from the dataset's own `move_name` (e.g. "touch_toes_standing_R_001__A533"
    -> TOUCH_TOES_STANDING_R) with the take index and actor id stripped. This is
    the corpus's label for the behaviour, not a model's interpretation of it, and
    the UI says so. `content_horizontal_move` / `content_vertical_move` are 0/1
    flags in this corpus, so they are carried separately as `translates` /
    `elevates` rather than folded into the token.
    """
    name = (g(row, "move_name") or g(row, "filename") or "").strip()
    tok = ACTION_TRAIL.sub("", name)
    tok = ACTION_TRAIL.sub("", tok)          # take index sits behind the actor id
    return (tok or "unspecified").upper()[:64]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--csv", default=DEFAULT_CSV)
    ap.add_argument("--per-package", type=int, default=48)
    a = ap.parse_args()

    if not os.path.exists(a.csv):
        sys.exit(f"source CSV not found: {a.csv}")
    size = os.path.getsize(a.csv)

    f = open(a.csv, newline="", encoding="utf-8", errors="replace")
    r = csv.reader(f)
    header = next(r)
    idx = {c: i for i, c in enumerate(header)}
    def g(row, col, default=""):
        i = idx.get(col)
        return row[i] if i is not None and i < len(row) else default

    langs = _discover_languages(header)
    tr_langs = [L for L in langs if L != "en"]

    pkg_count = collections.Counter()
    cat_count = collections.Counter()
    pkg_cats = collections.defaultdict(collections.Counter)
    lang_cov = collections.Counter()
    facet_move = collections.defaultdict(collections.Counter)
    facet_body = collections.defaultdict(collections.Counter)
    facet_props = collections.defaultdict(collections.Counter)
    pkg_frames = collections.Counter()
    actors = {}
    # candidate pool: package -> movement-type -> [rows]
    pool = collections.defaultdict(lambda: collections.defaultdict(list))
    rows = malformed = 0

    for row in r:
        if len(row) != len(header):
            malformed += 1
            continue
        rows += 1
        pkg = g(row, "package").strip() or "Other"
        cat = g(row, "category").strip() or "Other"
        pkg_count[pkg] += 1
        cat_count[cat] += 1
        pkg_cats[pkg][cat] += 1
        mv = (g(row, "content_type_of_movement") or "unspecified").strip().lower()
        facet_move[pkg][mv] += 1
        facet_body[pkg][(g(row, "content_body_position") or "unspecified").strip().lower()] += 1
        p = (g(row, "content_props") or "0").strip()
        if p and p != "0":
            facet_props[pkg][p] += 1
        try:
            dur = int(float(g(row, "move_duration_frames") or 0))
        except ValueError:
            dur = 0
        pkg_frames[pkg] += dur

        if g(row, "content_natural_desc_1").strip():
            lang_cov["en"] += 1
        for L in tr_langs:
            if g(row, "content_natural_desc_1_" + L).strip():
                lang_cov[L] += 1

        uid = g(row, "actor_uid").strip()
        if uid and uid not in actors:
            def num(c):
                try:
                    return float(g(row, c))
                except ValueError:
                    return None
            actors[uid] = {
                "uid": uid,
                "heightCm": num("actor_height_cm"),
                "hipsHeightCm": num("actor_hips_height_cm"),
                "kneeHeightCm": num("actor_knee_height_cm"),
                "ankleHeightCm": num("actor_ankle_height_cm"),
                "collarboneHeightCm": num("actor_collarbone_height_cm"),
                "shoulderSpanCm": num("actor_shoulder_span_cm"),
                "elbowSpanCm": num("actor_elbow_span_cm"),
                "wristSpanCm": num("actor_wrist_span_cm"),
                "footCm": num("actor_foot_cm"),
                "weightKg": num("actor_weight_kg"),
                "gender": g(row, "actor_gender").strip(),
            }

        # Sampling filter: real, unmirrored, all languages present, and a length
        # a viewer can actually read as one behaviour.
        if g(row, "is_mirror").strip().lower() == "true":
            continue
        if not (120 <= dur <= 1600):
            continue
        if not all(g(row, "content_natural_desc_1_" + L).strip() for L in tr_langs):
            continue
        bucket = pool[pkg][mv]
        if len(bucket) < 24:
            bucket.append(row)

    f.close()

    # ---- deterministic diversity sampling: round-robin over movement types --
    clips = []
    for pkg in sorted(pkg_count, key=lambda k: -pkg_count[k]):
        buckets = pool[pkg]
        # widest movement types first, so a zone's headline behaviour is present
        order = sorted(buckets, key=lambda m: (-facet_move[pkg][m], m))
        picked, i = [], 0
        while len(picked) < a.per_package and order:
            progressed = False
            for m in order:
                if i < len(buckets[m]):
                    picked.append(buckets[m][i])
                    progressed = True
                    if len(picked) >= a.per_package:
                        break
            if not progressed:
                break
            i += 1
        for row in picked:
            descs = {"en": [g(row, f"content_natural_desc_{k}").strip() for k in (1, 2, 3, 4)]}
            for L in tr_langs:
                descs[L] = [g(row, f"content_natural_desc_{k}_{L}").strip() for k in (1, 2, 3, 4)]
            descs = {k: [d for d in v if d] for k, v in descs.items()}
            try:
                dur = int(float(g(row, "move_duration_frames")))
            except ValueError:
                dur = 0
            clips.append({
                "id": g(row, "filename").strip(),
                "name": g(row, "move_name").strip(),
                "package": g(row, "package").strip(),
                "category": g(row, "category").strip(),
                "durationFrames": dur,
                "isNeutral": g(row, "is_neutral").strip() in ("1.0", "1", "True", "true"),
                "movement": (g(row, "content_type_of_movement") or "").strip().lower(),
                "bodyPosition": (g(row, "content_body_position") or "").strip().lower(),
                "horizontalMove": g(row, "content_horizontal_move").strip(),
                "verticalMove": g(row, "content_vertical_move").strip(),
                "props": g(row, "content_props").strip(),
                "complexAction": g(row, "content_complex_action").strip(),
                "repeatedAction": g(row, "content_repeated_action").strip(),
                "style": g(row, "content_uniform_style").strip(),
                "shortDescription": g(row, "content_short_description").strip(),
                "technicalDescription": g(row, "content_technical_description").strip(),
                "semanticAction": semantic_action(row, g),
                "translates": g(row, "content_horizontal_move").strip() == "1",
                "elevates": g(row, "content_vertical_move").strip() == "1",
                "actorUid": g(row, "actor_uid").strip(),
                "take": {
                    "name": g(row, "take_name").strip(),
                    "date": g(row, "take_date").strip(),
                    "org": g(row, "take_org_name").strip(),
                },
                # Paths AS WRITTEN IN THE CSV. The app probes these under
                # public/motion/ and reports ASSET UNAVAILABLE when absent.
                "sources": {
                    "g1Csv": g(row, "move_g1_path").strip(),
                    "somaUniformBvh": g(row, "move_soma_uniform_path").strip(),
                    "somaProportionalBvh": g(row, "move_soma_proportional_path").strip(),
                    "somaShapeNpz": g(row, "move_soma_uniform_shape_path").strip(),
                },
                "descriptions": descs,
            })

    packages = []
    for p, n in pkg_count.most_common():
        packages.append({
            "id": slug(p), "name": p, "count": n,
            "totalFrames": pkg_frames[p],
            "categories": [{"id": slug(c), "name": c, "count": k}
                           for c, k in pkg_cats[p].most_common()],
            "facets": {
                "movement": [{"value": v, "count": k} for v, k in facet_move[p].most_common(12)],
                "bodyPosition": [{"value": v, "count": k} for v, k in facet_body[p].most_common(8)],
                "props": [{"value": v, "count": k} for v, k in facet_props[p].most_common(8)],
            },
            "sampled": sum(1 for c in clips if c["package"] == p),
        })

    doc = {
        "meta": {
            "dataset": "BONE-SEED (translated) / MotionLang",
            "sourceFile": os.path.basename(a.csv),
            "sourceBytes": size,
            "sourceColumns": len(header),
            "rows": rows,
            "malformedRows": malformed,
            "sampledClips": len(clips),
            "note": ("Taxonomy, counts, languages and every instruction string are read "
                     "from the source CSV. Joint-level motion files referenced by "
                     "`sources` are not resident in this workspace."),
        },
        "languages": [
            {"id": L, "name": LANG_NAMES.get(L, (L.upper(), L.upper()))[0],
             "nativeName": LANG_NAMES.get(L, (L.upper(), L.upper()))[1],
             "isSource": L == "en", "coverage": lang_cov[L],
             "coverageRatio": round(lang_cov[L] / rows, 6) if rows else 0}
            for L in langs
        ],
        "packages": packages,
        "categories": [{"id": slug(c), "name": c, "count": n} for c, n in cat_count.most_common()],
        "actors": sorted(actors.values(), key=lambda x: x["uid"])[:64],
        "clips": clips,
    }

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as o:
        json.dump(doc, o, ensure_ascii=False, separators=(",", ":"))

    print(f"rows={rows} malformed={malformed} packages={len(packages)} "
          f"categories={len(doc['categories'])} languages={len(langs)} "
          f"clips={len(clips)} actors={len(doc['actors'])}")
    print(f"wrote {OUT} ({os.path.getsize(OUT)/1e6:.2f} MB)")
    for p in packages:
        print(f"  {p['count']:7d}  {p['name']:<16} sampled={p['sampled']:<4} "
              f"cats={len(p['categories'])}")


if __name__ == "__main__":
    main()
