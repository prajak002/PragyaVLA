/**
 * Textures — every surface in the facility is generated here, at runtime.
 *
 * No image files. A research demo that has to be handed to someone else should
 * not depend on a texture pack, and procedural sources let the floor markings,
 * the carpet weave and the fence mesh all derive from the same palette and the
 * same physical scale (one canvas pixel = one millimetre unless stated).
 */
import {
  CanvasTexture, RepeatWrapping, SRGBColorSpace, LinearFilter, LinearMipmapLinearFilter,
} from 'three';
import { BRAND, wordmarkAlpha } from './Brand.js';

export const PALETTE = {
  ink: '#0b0d10',
  floor: '#475569',
  floorLine: '#7b8794',
  floorMark: '#c8b273',
  wall: '#d0d3d7',
  panel: '#171a1f',
  carpet: '#16232b',
  carpetInk: '#e8eef2',
  accent: '#5fd0c4',
  accentWarm: '#e0a44f',
  steel: '#8d949c',
};

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

function finish(c, { repeat = 1, srgb = true, aniso = 8 } = {}) {
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.repeat.set(repeat, repeat);
  if (srgb) t.colorSpace = SRGBColorSpace;
  t.anisotropy = aniso;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** Deterministic value noise — the same floor every run. */
function grain(ctx, w, h, amount, seed = 1) {
  const img = ctx.getImageData(0, 0, w, h);
  let s = seed >>> 0 || 1;
  for (let i = 0; i < img.data.length; i += 4) {
    s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0;
    const n = ((s / 4294967296) - 0.5) * amount;
    img.data[i] = Math.max(0, Math.min(255, img.data[i] + n));
    img.data[i + 1] = Math.max(0, Math.min(255, img.data[i + 1] + n));
    img.data[i + 2] = Math.max(0, Math.min(255, img.data[i + 2] + n));
  }
  ctx.putImageData(img, 0, 0);
}

/** Industrial epoxy floor: 2 m tile, sealed joints, a worn traffic sheen. */
export function floorTextures(size = 1024) {
  const [c, x] = canvas(size, size);
  x.fillStyle = PALETTE.floor; x.fillRect(0, 0, size, size);
  // Sealed slab joints every half-canvas => 1 m at a 2 m repeat.
  x.strokeStyle = 'rgba(0,0,0,0.42)'; x.lineWidth = 3;
  for (let i = 0; i <= 2; i++) {
    const p = (i * size) / 2;
    x.beginPath(); x.moveTo(p, 0); x.lineTo(p, size); x.stroke();
    x.beginPath(); x.moveTo(0, p); x.lineTo(size, p); x.stroke();
  }
  x.strokeStyle = 'rgba(255,255,255,0.10)'; x.lineWidth = 1;
  for (let i = 0; i <= 2; i++) {
    const p = (i * size) / 2 + 2;
    x.beginPath(); x.moveTo(p, 0); x.lineTo(p, size); x.stroke();
    x.beginPath(); x.moveTo(0, p); x.lineTo(size, p); x.stroke();
  }
  grain(x, size, size, 22, 7);

  // Roughness map. A sealed epoxy floor is satin, never a mirror: the whole map
  // stays inside 0.55-0.95. Letting the worn patches fall to ~0.16 turned the
  // key light into a single blown specular band across the hall.
  const [r, rx] = canvas(size, size);
  rx.fillStyle = '#c4c4c4'; rx.fillRect(0, 0, size, size);        // 0.77 satin
  for (let i = 0; i < 90; i++) {
    const g = rx.createRadialGradient(
      (i * 97) % size, (i * 173) % size, 0, (i * 97) % size, (i * 173) % size, 60 + (i % 7) * 22);
    g.addColorStop(0, 'rgba(142,142,142,0.55)');                  // 0.56 polished
    g.addColorStop(1, 'rgba(142,142,142,0)');
    rx.fillStyle = g; rx.fillRect(0, 0, size, size);
  }
  rx.strokeStyle = '#f0f0f0'; rx.lineWidth = 4;                   // 0.94 matte joints
  for (let i = 0; i <= 2; i++) {
    const p = (i * size) / 2;
    rx.beginPath(); rx.moveTo(p, 0); rx.lineTo(p, size); rx.stroke();
    rx.beginPath(); rx.moveTo(0, p); rx.lineTo(size, p); rx.stroke();
  }
  grain(rx, size, size, 18, 11);

  return { map: finish(c, { repeat: 1 }), roughnessMap: finish(r, { repeat: 1, srgb: false }) };
}

/** Painted technical wall panel with a shadow gap every 1.2 m. */
export function wallTexture(size = 512) {
  const [c, x] = canvas(size, size);
  x.fillStyle = PALETTE.wall; x.fillRect(0, 0, size, size);
  x.fillStyle = 'rgba(0,0,0,0.5)';
  for (let i = 0; i < 4; i++) x.fillRect(0, (i * size) / 4, size, 3);
  x.fillStyle = 'rgba(255,255,255,0.035)';
  for (let i = 0; i < 4; i++) x.fillRect(0, (i * size) / 4 + 3, size, 2);
  grain(x, size, size, 16, 3);
  return finish(c);
}

/** Welded-wire safety mesh: an alpha map, so the fence is see-through. */
export function meshAlphaTexture(size = 256, cell = 32, wire = 3) {
  const [c, x] = canvas(size, size);
  x.clearRect(0, 0, size, size);
  x.fillStyle = '#ffffff';
  for (let p = 0; p <= size; p += cell) {
    x.fillRect(p - wire / 2, 0, wire, size);
    x.fillRect(0, p - wire / 2, size, wire);
  }
  const t = finish(c, { srgb: false });
  return t;
}

/**
 * The PRAGYA arena carpet. Woven, not printed: the weave is drawn at the
 * physical scale of the mat so the roughness map has something real to vary.
 */
export function carpetTextures(size = 2048, { title = 'PRAGYA', sub = 'VISION · LANGUAGE · ACTION', footer = '', mark: mark0 = null, base = null } = {}) {
  const [c, x] = canvas(size, size);
  x.fillStyle = base || PALETTE.carpet; x.fillRect(0, 0, size, size);

  // Weave: alternating warp/weft blocks, 6 px ~ 1 cm at a 14 m mat.
  x.globalAlpha = 0.06;
  for (let y = 0; y < size; y += 6) {
    for (let xx = 0; xx < size; xx += 6) {
      x.fillStyle = ((xx / 6 + y / 6) & 1) ? '#ffffff' : '#000000';
      x.fillRect(xx, y, 6, 6);
    }
  }
  x.globalAlpha = 1;

  const cx = size / 2, cy = size / 2;
  // Concentric technical rings.
  x.strokeStyle = 'rgba(232,238,242,0.16)';
  for (const r of [0.30, 0.40, 0.455, 0.475]) {
    x.lineWidth = r > 0.45 ? 3 : 6;
    x.beginPath(); x.arc(cx, cy, size * r, 0, Math.PI * 2); x.stroke();
  }
  // Radial ticks every 15 degrees, longer every 90.
  for (let a = 0; a < 360; a += 15) {
    const rad = (a * Math.PI) / 180;
    const long = a % 90 === 0;
    x.strokeStyle = long ? 'rgba(95,208,196,0.55)' : 'rgba(232,238,242,0.20)';
    x.lineWidth = long ? 6 : 3;
    x.beginPath();
    x.moveTo(cx + Math.cos(rad) * size * 0.455, cy + Math.sin(rad) * size * 0.455);
    x.lineTo(cx + Math.cos(rad) * size * (long ? 0.415 : 0.435), cy + Math.sin(rad) * size * (long ? 0.415 : 0.435));
    x.stroke();
  }

  // Type on an arena floor has to be readable from every side, and the centre
  // of this one is occupied by the VLA core. So: four wordmarks set out on the
  // field where they are never occluded, each turned to face the zone it
  // addresses, plus the corpus's own numbers running round the outer band.
  //
  // The mark itself is the supplied artwork, keyed out of its purple plate so
  // it lies on the mat as printed fabric rather than as a pasted rectangle.
  const mark = mark0 ? wordmarkAlpha(mark0, 1200) : null;
  const wordmark = (angle, r, w, alpha = 0.92) => {
    const ratio = mark ? mark.height / mark.width : 627 / 1600;
    x.save();
    x.translate(cx + Math.cos(angle) * r, cy + Math.sin(angle) * r);
    x.rotate(angle + Math.PI / 2);
    x.globalAlpha = alpha;
    if (mark) x.drawImage(mark, -w / 2, -(w * ratio) / 2, w, w * ratio);
    else {
      x.fillStyle = PALETTE.carpetInk;
      x.textAlign = 'center'; x.textBaseline = 'middle';
      x.font = `700 ${w * 0.22}px "Helvetica Neue", Helvetica, Arial, sans-serif`;
      x.fillText(title, 0, 0);
    }
    x.globalAlpha = 1;
    x.restore();
  };
  const subline = (angle, r, size2) => {
    x.save();
    x.translate(cx + Math.cos(angle) * r, cy + Math.sin(angle) * r);
    x.rotate(angle + Math.PI / 2);
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = `500 ${size2}px ui-monospace, Menlo, monospace`;
    x.letterSpacing = `${size2 * 0.34}px`;
    x.fillStyle = PALETTE.accent;
    x.fillText(sub, 0, 0);
    x.letterSpacing = '0px';
    x.restore();
  };
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    wordmark(a, size * 0.272, size * 0.190);
    subline(a, size * 0.335, size * 0.0145);
  }

  /** Text set along a circle, letter by letter, so it stays on the arc. */
  const arcText = (text, r, startAngle, size2, color, track = 1.55) => {
    x.save();
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.font = `600 ${size2}px ui-monospace, Menlo, monospace`;
    x.fillStyle = color;
    // Advance by each glyph's own width so proportional spacing stays even.
    let a = startAngle;
    for (const ch of text) {
      const wch = x.measureText(ch).width * track;
      const step = wch / r;
      a += step / 2;
      x.save();
      x.translate(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      x.rotate(a + Math.PI / 2);
      x.fillText(ch, 0, 0);
      x.restore();
      a += step / 2;
    }
    x.restore();
  };
  if (footer) {
    const band = `  ${footer}  ·`;
    // Repeat until the band closes on itself.
    x.font = `600 ${size * 0.0165}px ui-monospace, Menlo, monospace`;
    const unit = x.measureText(band).width * 1.55;
    const reps = Math.max(1, Math.round((Math.PI * 2 * size * 0.417) / unit));
    for (let i = 0; i < reps; i++) {
      arcText(band, size * 0.417, (i / reps) * Math.PI * 2, size * 0.0165,
        'rgba(232,238,242,0.40)');
    }
  }

  // Centre emblem. Mostly hidden by the core dais, which is the point: what is
  // under the machine is a target, not a logo you were meant to read.
  x.save();
  x.strokeStyle = 'rgba(95,208,196,0.42)';
  x.lineWidth = 4;
  for (const r of [0.055, 0.085]) { x.beginPath(); x.arc(cx, cy, size * r, 0, Math.PI * 2); x.stroke(); }
  x.fillStyle = 'rgba(95,208,196,0.30)';
  x.beginPath(); x.arc(cx, cy, size * 0.012, 0, Math.PI * 2); x.fill();
  x.restore();

  // Wear: footfall polishes the middle of the mat and the entry arc.
  x.globalCompositeOperation = 'overlay';
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2, r = size * (0.18 + 0.22 * ((i * 7) % 5) / 5);
    const g = x.createRadialGradient(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 0,
      cx + Math.cos(a) * r, cy + Math.sin(a) * r, size * 0.12);
    g.addColorStop(0, 'rgba(255,255,255,0.05)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, size, size);
  }
  x.globalCompositeOperation = 'source-over';
  grain(x, size, size, 14, 5);

  // Roughness: fibre is matte; the printed ink and worn centre are less so.
  const [r, rx] = canvas(size / 2, size / 2);
  rx.fillStyle = '#e2e2e2'; rx.fillRect(0, 0, size / 2, size / 2);
  const wg = rx.createRadialGradient(size / 4, size / 4, 0, size / 4, size / 4, size * 0.24);
  wg.addColorStop(0, 'rgba(120,120,120,0.85)');
  wg.addColorStop(1, 'rgba(120,120,120,0)');
  rx.fillStyle = wg; rx.fillRect(0, 0, size / 2, size / 2);
  grain(rx, size / 2, size / 2, 40, 13);

  return { map: finish(c, { repeat: 1 }), roughnessMap: finish(r, { repeat: 1, srgb: false }) };
}

/** Rubber training mat, used in the zones that need a soft floor. */
export function matTexture(color = '#23303a', size = 512) {
  const [c, x] = canvas(size, size);
  x.fillStyle = color; x.fillRect(0, 0, size, size);
  x.strokeStyle = 'rgba(0,0,0,0.35)'; x.lineWidth = 4;
  for (let p = 0; p <= size; p += size / 4) {
    x.beginPath(); x.moveTo(p, 0); x.lineTo(p, size); x.stroke();
    x.beginPath(); x.moveTo(0, p); x.lineTo(size, p); x.stroke();
  }
  x.globalAlpha = 0.16; x.fillStyle = '#ffffff';
  for (let i = 0; i < 900; i++) x.fillRect((i * 61) % size, (i * 137) % size, 2, 2);
  x.globalAlpha = 1;
  grain(x, size, size, 18, 17);
  return finish(c);
}


/**
 * A zone's mat: PRAGYA brand purple, the wordmark printed at the arena-facing
 * end, the package name and count set in the bay's own accent, and technical
 * registration marks. Each bay is instantly identifiable from across the hall,
 * which is what makes the eight of them navigable.
 *
 * Canvas +Y maps to the pad's far edge, so the mark is drawn toward the TOP of
 * the canvas to land at the back of the pad, behind the performers.
 */
export function zonePadTextures(size, { name, count, categories = [], accent, index, mark: mark0 }) {
  const [c, x] = canvas(size, Math.round(size * 0.86));
  const W = c.width, H = c.height;

  // Darker than the flat brand purple: this is dyed pile under stage light,
  // and the sampled #421442 renders two stops brighter once lit and tone-mapped.
  x.fillStyle = BRAND.purpleDeep;
  x.fillRect(0, 0, W, H);

  // Woven pile: two-directional, so the mat catches light like fabric.
  x.globalAlpha = 0.05;
  for (let y = 0; y < H; y += 6) {
    for (let xx = 0; xx < W; xx += 6) {
      x.fillStyle = ((xx / 6 + y / 6) & 1) ? '#ffffff' : '#000000';
      x.fillRect(xx, y, 6, 6);
    }
  }
  x.globalAlpha = 1;

  // Inset keyline in the bay's accent.
  const m = W * 0.028;
  x.strokeStyle = accent;
  x.lineWidth = W * 0.006;
  x.globalAlpha = 0.62;
  x.strokeRect(m, m, W - m * 2, H - m * 2);
  x.globalAlpha = 0.30;
  x.lineWidth = W * 0.002;
  x.strokeRect(m * 1.9, m * 1.9, W - m * 3.8, H - m * 3.8);
  x.globalAlpha = 1;

  // Corner registration marks, as on a real calibrated capture floor.
  x.strokeStyle = BRAND.creamDim;
  x.lineWidth = W * 0.003;
  const t = W * 0.045;
  for (const [sx, sy, dx, dy] of [[m * 3, m * 3, 1, 1], [W - m * 3, m * 3, -1, 1],
    [m * 3, H - m * 3, 1, -1], [W - m * 3, H - m * 3, -1, -1]]) {
    x.beginPath();
    x.moveTo(sx + dx * t, sy); x.lineTo(sx, sy); x.lineTo(sx, sy + dy * t);
    x.stroke();
  }

  // The wordmark and the bay's identity print as a header band across the top
  // third of the mat. Any larger and it reads as a football pitch; the
  // performers need clear pile to stand on.
  const mark = mark0 ? wordmarkAlpha(mark0, 1024) : null;
  const mw = W * 0.24;
  if (mark) {
    x.globalAlpha = 0.92;
    x.drawImage(mark, (W - mw) / 2, H * 0.085, mw, mw * (mark.height / mark.width));
    x.globalAlpha = 1;
  }

  x.textAlign = 'center';
  x.fillStyle = accent;
  x.font = `700 ${H * 0.030}px ui-monospace, Menlo, monospace`;
  x.letterSpacing = `${H * 0.014}px`;
  x.fillText(`BAY ${String(index + 1).padStart(2, '0')}`, W / 2, H * 0.215);

  x.fillStyle = BRAND.cream;
  x.font = `700 ${H * 0.052}px "Helvetica Neue", Helvetica, Arial, sans-serif`;
  x.letterSpacing = `${H * 0.008}px`;
  x.fillText(name.toUpperCase(), W / 2, H * 0.280);

  x.fillStyle = BRAND.creamDim;
  x.font = `500 ${H * 0.022}px ui-monospace, Menlo, monospace`;
  x.letterSpacing = `${H * 0.008}px`;
  x.fillText(`${count.toLocaleString('en-US')} MOTION CLIPS`, W / 2, H * 0.322);
  if (categories.length) {
    x.font = `400 ${H * 0.017}px ui-monospace, Menlo, monospace`;
    x.fillText(categories.slice(0, 3).map((k) => k.name.toUpperCase()).join('  ·  '), W / 2, H * 0.356);
  }
  x.letterSpacing = '0px';

  x.strokeStyle = 'rgba(245,228,200,0.14)';
  x.lineWidth = W * 0.0018;
  x.beginPath(); x.moveTo(W * 0.24, H * 0.390); x.lineTo(W * 0.76, H * 0.390); x.stroke();

  // A working floor is worn where the performers stand.
  x.globalCompositeOperation = 'overlay';
  for (let i = 0; i < 18; i++) {
    const gx = W * (0.18 + ((i * 37) % 64) / 100);
    const gy = H * (0.58 + ((i * 53) % 36) / 100);
    const g = x.createRadialGradient(gx, gy, 0, gx, gy, W * 0.12);
    g.addColorStop(0, 'rgba(255,255,255,0.028)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, W, H);
  }
  x.globalCompositeOperation = 'source-over';
  grain(x, W, H, 12, 23 + index);

  // Roughness: pile is matte; the printed areas and the worn centre less so.
  const [r, rx] = canvas(Math.round(W / 2), Math.round(H / 2));
  rx.fillStyle = '#e6e6e6';
  rx.fillRect(0, 0, r.width, r.height);
  const wg = rx.createRadialGradient(r.width / 2, r.height * 0.68, 0, r.width / 2, r.height * 0.68, r.width * 0.42);
  wg.addColorStop(0, 'rgba(150,150,150,0.8)');
  wg.addColorStop(1, 'rgba(150,150,150,0)');
  rx.fillStyle = wg;
  rx.fillRect(0, 0, r.width, r.height);
  grain(rx, r.width, r.height, 30, 41);

  return { map: finish(c, { repeat: 1 }), roughnessMap: finish(r, { repeat: 1, srgb: false }) };
}
