/**
 * Brand — the PRAGYA wordmark, loaded from the supplied artwork.
 *
 * This is the one image asset in the project. Everything else is generated, but
 * a logotype is a drawn thing with a specific letterform (the प्र ligature reading
 * as "PRA"), and redrawing it procedurally would just be getting it wrong.
 *
 * The palette below is sampled from the artwork itself, not eyeballed, so the
 * mats and the mark are the same two colours.
 */
import wordmarkUrl from '../assets/brand/pragya-wordmark.jpg?url';

/** Sampled from pragya-wordmark.jpg. */
export const BRAND = {
  purple: '#421442',
  purpleDeep: '#2c0d2c',
  purpleLift: '#5a2159',
  cream: '#f5e4c8',
  creamDim: 'rgba(245,228,200,0.55)',
};

let cached = null;

/** Resolves to the decoded wordmark, or null if it cannot be loaded. */
export async function loadBrand() {
  if (cached !== null) return cached;
  cached = await new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => {
      console.warn('PRAGYA wordmark failed to load; falling back to type');
      resolve(null);
    };
    img.src = wordmarkUrl;
  });
  return cached;
}

/**
 * Draw the wordmark centred at (cx, cy), rotated, scaled to `width` metres of
 * canvas. Falls back to set type if the artwork is missing, so a broken asset
 * costs the letterform and nothing else.
 */
export function drawWordmark(ctx, img, cx, cy, width, angle = 0, alpha = 1) {
  const ratio = img ? img.height / img.width : 627 / 1600;
  const h = width * ratio;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.globalAlpha = alpha;
  if (img) {
    ctx.drawImage(img, -width / 2, -h / 2, width, h);
  } else {
    ctx.fillStyle = BRAND.cream;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${h * 0.72}px "Helvetica Neue", Helvetica, Arial, sans-serif`;
    ctx.letterSpacing = `${h * 0.06}px`;
    ctx.fillText('PRAGYA', 0, 0);
    ctx.letterSpacing = '0px';
  }
  ctx.restore();
  ctx.globalAlpha = 1;
}

/**
 * Cut the wordmark out of its purple plate so it can sit on any ground.
 * The artwork ships as cream-on-purple; on a dark mat the plate would read as a
 * sticker, so the purple is keyed out to alpha.
 */
export function wordmarkAlpha(img, targetWidth = 1024) {
  const c = document.createElement('canvas');
  const ratio = img ? img.height / img.width : 627 / 1600;
  c.width = targetWidth;
  c.height = Math.round(targetWidth * ratio);
  const x = c.getContext('2d');
  if (!img) return c;
  x.drawImage(img, 0, 0, c.width, c.height);
  const d = x.getImageData(0, 0, c.width, c.height);
  const p = d.data;
  for (let i = 0; i < p.length; i += 4) {
    // Luminance keys the mark: cream is bright, the plate is dark purple.
    const lum = (p[i] * 0.299 + p[i + 1] * 0.587 + p[i + 2] * 0.114) / 255;
    const a = Math.max(0, Math.min(1, (lum - 0.22) / 0.42));
    p[i] = 245; p[i + 1] = 228; p[i + 2] = 200;
    p[i + 3] = Math.round(a * 255);
  }
  x.putImageData(d, 0, 0);
  return c;
}
