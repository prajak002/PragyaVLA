/**
 * Surface — a canvas that lives in the 3D scene.
 *
 * Every readable thing in the facility (zone signage, the instruction panels,
 * the atlas pylons, the core readout) is one of these rather than a DOM overlay,
 * so text sits IN the space: it takes the scene's perspective, occludes, and
 * moves with the thing it describes.
 *
 * Canvas text also gets the corpus's scripts right. The instructions are in
 * Devanagari, Bengali, Tamil and Telugu, and canvas hands them to the platform
 * shaper, so conjuncts and matras render correctly with no font bundle.
 */
import {
  CanvasTexture, DoubleSide, FrontSide, LinearFilter, Mesh, MeshBasicMaterial, PlaneGeometry,
  SRGBColorSpace, Group, MeshStandardMaterial,
} from 'three';

export const FONT = '"Helvetica Neue", "Inter", Helvetica, Arial, sans-serif';
export { FrontSide, DoubleSide };
export const MONO = 'ui-monospace, "SF Mono", Menlo, monospace';

export class Surface {
  /**
   * @param {number} width  metres
   * @param {number} height metres
   * @param {number} ppm    canvas pixels per metre
   */
  constructor(width, height, { ppm = 190, backing = false, opacity = 1, side = DoubleSide } = {}) {
    this.width = width; this.height = height; this.ppm = ppm;
    this.canvas = document.createElement('canvas');
    this.canvas.width = Math.max(2, Math.round(width * ppm));
    this.canvas.height = Math.max(2, Math.round(height * ppm));
    this.ctx = this.canvas.getContext('2d');
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.minFilter = LinearFilter;
    this.texture.anisotropy = 8;

    this.group = new Group();
    if (backing) {
      // Glass slab behind the type: gives the panel depth and a real edge
      // highlight instead of floating text.
      const glass = new Mesh(new PlaneGeometry(width, height), new MeshStandardMaterial({
        color: 0x0a1016, transparent: true, opacity: 0.72, roughness: 0.16,
        metalness: 0.1, side, depthWrite: false,
      }));
      glass.position.z = -0.012;
      this.group.add(glass);
      this.glass = glass;
    }
    // Signage defaults to DoubleSide, but anything mounted on a structure
    // should be FrontSide: a back face renders the type mirrored, which reads
    // as a bug from every seat on the far side of the hall.
    this.mesh = new Mesh(new PlaneGeometry(width, height), new MeshBasicMaterial({
      map: this.texture, transparent: true, side, depthWrite: false,
      opacity,
    }));
    this.mesh.renderOrder = 3;
    this.group.add(this.mesh);
  }

  /** Canvas-space size, for draw callbacks. */
  get w() { return this.canvas.width; }
  get h() { return this.canvas.height; }

  clear() { this.ctx.clearRect(0, 0, this.w, this.h); }

  /** @param {(ctx: CanvasRenderingContext2D, w:number, h:number) => void} fn */
  draw(fn) {
    this.clear();
    fn(this.ctx, this.w, this.h);
    this.texture.needsUpdate = true;
    return this;
  }

  setOpacity(v) {
    this.mesh.material.opacity = v;
    if (this.glass) this.glass.material.opacity = 0.72 * v;
    this.group.visible = v > 0.004;
  }

  dispose() {
    this.texture.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    if (this.glass) { this.glass.geometry.dispose(); this.glass.material.dispose(); }
  }
}

// ------------------------------------------------------------------ drawing

/** Word-wrapped paragraph. Returns the y the next line would start at. */
export function wrapText(ctx, text, x, y, maxWidth, lineHeight, maxLines = 99) {
  const words = String(text).split(/\s+/).filter(Boolean);
  let line = '', lines = 0;
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, y); y += lineHeight; line = word;
      if (++lines >= maxLines) { ctx.fillText('…', x, y); return y + lineHeight; }
    } else line = test;
  }
  if (line) { ctx.fillText(line, x, y); y += lineHeight; }
  return y;
}

/** A labelled field: small caps key over a value. The panel's basic unit. */
export function field(ctx, x, y, w, key, value, {
  keyColor = 'rgba(150,166,180,0.85)', valueColor = '#e9f1f6',
  keySize = 15, valueSize = 26, mono = false, maxLines = 2, gap = 30,
} = {}) {
  ctx.font = `600 ${keySize}px ${MONO}`;
  ctx.fillStyle = keyColor;
  ctx.letterSpacing = `${keySize * 0.14}px`;
  ctx.fillText(key.toUpperCase(), x, y);
  ctx.letterSpacing = '0px';
  ctx.font = `${mono ? '500' : '400'} ${valueSize}px ${mono ? MONO : FONT}`;
  ctx.fillStyle = valueColor;
  const end = wrapText(ctx, value ?? '—', x, y + gap, w, valueSize * 1.28, maxLines);
  return end + 12;
}

export function rule(ctx, x, y, w, color = 'rgba(120,150,168,0.22)') {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, 1.5);
}

/** Panel chrome: bracketed corners, a hairline frame, a tinted header strip. */
export function frame(ctx, w, h, { accent = '#5fd0c4', title = '', tag = '' } = {}) {
  ctx.strokeStyle = 'rgba(120,160,180,0.28)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, w - 2, h - 2);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 4;
  const c = Math.min(w, h) * 0.06;
  for (const [sx, sy, dx, dy] of [[0, 0, 1, 1], [w, 0, -1, 1], [0, h, 1, -1], [w, h, -1, -1]]) {
    ctx.beginPath();
    ctx.moveTo(sx + dx * c, sy + dy * 2);
    ctx.lineTo(sx + dx * 2, sy + dy * 2);
    ctx.lineTo(sx + dx * 2, sy + dy * c);
    ctx.stroke();
  }
  if (title) {
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, w, 3);
    ctx.font = `700 ${Math.max(13, w * 0.036)}px ${MONO}`;
    ctx.letterSpacing = '3px';
    ctx.fillStyle = accent;
    ctx.fillText(title.toUpperCase(), 24, 42);
    if (tag) {
      ctx.font = `500 ${Math.max(11, w * 0.030)}px ${MONO}`;
      ctx.fillStyle = 'rgba(150,166,180,0.8)';
      ctx.textAlign = 'right';
      ctx.fillText(tag.toUpperCase(), w - 24, 42);
      ctx.textAlign = 'left';
    }
    ctx.letterSpacing = '0px';
    rule(ctx, 24, 58, w - 48);
  }
}

/** Status pill — the badge that tells you where a motion actually came from. */
export function pill(ctx, x, y, text, { color = '#5fd0c4', size = 17 } = {}) {
  ctx.font = `700 ${size}px ${MONO}`;
  ctx.letterSpacing = '2px';
  const w = ctx.measureText(text.toUpperCase()).width + size * 1.6;
  const h = size * 2;
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.16;
  ctx.fillRect(x, y - h * 0.72, w, h);
  ctx.globalAlpha = 1;
  ctx.fillStyle = color;
  ctx.fillRect(x, y - h * 0.72, 3, h);
  ctx.fillText(text.toUpperCase(), x + size * 0.8, y);
  ctx.letterSpacing = '0px';
  return w;
}
