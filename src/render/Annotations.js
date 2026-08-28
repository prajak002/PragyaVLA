/**
 * Annotations — a projected callout layer.
 *
 * The first version drew each callout as a canvas card inside the scene. That
 * put the type at the mercy of perspective, gave no way to stop two callouts
 * landing on top of each other, and capped the whole thing at whatever a
 * texture could resolve. This version keeps the ANCHORS in 3D and moves the
 * PRESENTATION to the document:
 *
 *   anchor (Vector3)  ->  project to screen  ->  cull  ->  rank  ->  de-overlap
 *                     ->  absolutely-positioned DOM card + SVG leader
 *
 * What that buys, in order of why it matters here:
 *   - type is vector at every distance and zoom, never resampled;
 *   - cards can be pushed apart until none of them overlap, which is the whole
 *     difference between "annotated" and "legible";
 *   - each callout can carry a kind, a value and a note with real typography
 *     instead of three lines of fitted canvas text;
 *   - a dozen of them cost a handful of style writes, not a dozen draw calls.
 *
 * Anchors may be a Vector3 or a function returning one, so a callout can follow
 * a moving hand or a foot contact without any bookkeeping at the call site.
 */
import { Vector3 } from 'three';

/** Visual weight per kind. Everything sharing one colour is what made the first pass unreadable. */
export const KINDS = {
  structure: { accent: '#8fa3b0', label: 'STRUCTURE' },
  data: { accent: '#5fd0c4', label: 'DATA' },
  robot: { accent: '#7ea6e0', label: 'EMBODIMENT' },
  motion: { accent: '#d59a5c', label: 'MOTION' },
  language: { accent: '#b98ed0', label: 'LANGUAGE' },
  caution: { accent: '#e0a44f', label: 'SAFETY' },
};

const MARGIN = 12;          // px from the viewport edge before a callout is culled
const CARD_GAP = 8;         // px kept between cards during de-overlap
const MAX_DIST = 92;        // metres past which a callout is not worth drawing

/**
 * Chrome the callouts must not land on. Cards that collide with an open sheet
 * or the transport are unreadable, and the layout has no way to know that
 * unless it is told — so it reads the live geometry of these elements every
 * pass and treats them as solid.
 */
const OBSTACLES = [
  '.sheet:not([hidden])', '.story:not([hidden])', '.exec:not([hidden])',
  '.bar', '.map:not(.hidden)', '.stats', '.brand', '.hint', '.tour-caption:not([hidden])',
];
const OBSTACLE_PAD = 10;

export class Annotations {
  /**
   * @param {App} app
   * @param {HTMLElement} root the UI layer; the overlay is appended to it
   */
  constructor(app, root) {
    this.app = app;
    this.items = [];
    this.slots = [];
    this.enabled = true;
    // OFF by default. The floor argues for itself; callouts are opt-in (N).
    this.density = 'off';               // 'off' | 'key' | 'all'
    /** World-space regions the cards must not cover — see _layout(). */
    this.keepClear = [];
    this._v = new Vector3();
    this._acc = 0;

    this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.svg.setAttribute('class', 'ann-leaders');
    this.layer = document.createElement('div');
    this.layer.className = 'ann-layer';
    this.layer.append(this.svg);
    root.append(this.layer);
  }

  /**
   * How many callouts to draw. Deliberately tighter when a humanoid is
   * selected: that framing already carries the execution panel and usually an
   * open sheet, so the overlay has to earn every card rather than fill the
   * space it can find.
   */
  get budget() {
    if (this.density === 'off') return 0;
    if (this.density === 'all') return 14;
    return this.app.selected ? 5 : 7;
  }

  setDensity(d) {
    this.density = d;
    // The compact modifier is applied when the set is built, so a density
    // change has to rebuild rather than merely re-lay-out.
    // Density selects which callouts exist, not merely how many are drawn, so
    // the set is rebuilt rather than re-filtered at layout time.
    this.app.refreshAnnotations?.();
    this._layout(true);
  }

  cycleDensity() {
    const order = ['off', 'key', 'all'];
    this.setDensity(order[(order.indexOf(this.density) + 1) % order.length]);
    return this.density;
  }

  /** Replace the current set. Slots are pooled, so this is cheap to call often. */
  set(items) {
    this.items = (items || []).filter(Boolean);
    // Grow the pool if this set is larger than any before it.
    while (this.slots.length < this.items.length) this.slots.push(this._makeSlot());
    this.slots.forEach((s, i) => {
      const it = this.items[i];
      if (!it) { s.el.hidden = true; s.line.setAttribute('opacity', '0'); s.dot.setAttribute('opacity', '0'); return; }
      const kind = KINDS[it.kind] || KINDS.data;
      const accent = it.accent || kind.accent;
      s.el.className = `ann k-${it.kind || 'data'}${this.density === 'all' ? ' compact' : ''}`;
      s.el.style.setProperty('--ann', accent);
      s.kindEl.textContent = it.tag || kind.label;
      s.titleEl.textContent = it.title;
      s.valueEl.textContent = it.value ?? '';
      s.valueEl.hidden = it.value === undefined || it.value === null || it.value === '';
      s.noteEl.textContent = it.note ?? '';
      s.noteEl.hidden = !it.note;
      s.noteEl.lang = it.lang || 'en';
      s.noteEl.classList.toggle('script', !!it.lang && it.lang !== 'en');
      s.line.setAttribute('stroke', accent);
      s.dot.setAttribute('stroke', accent);
      s.el.hidden = false;
    });
    // Measure once, here, right after the content is written. Reading
    // offsetWidth inside the 30 Hz layout forces a synchronous reflow every
    // pass, on a page that already has forty positioned elements.
    for (const s of this.slots) {
      s.w = s.el.offsetWidth || 200;
      s.h = s.el.offsetHeight || 56;
    }
    this._layout(true);
  }

  clear() { this.set([]); }

  /**
   * @param {Array<{center:Vector3|Function, radius:number, height?:number}>} regions
   * World-space spheres/capsules that callouts must route around.
   */
  setKeepClear(regions) { this.keepClear = regions || []; }

  _makeSlot() {
    const el = document.createElement('div');
    el.className = 'ann';
    const kindEl = document.createElement('span');
    kindEl.className = 'ann-kind';
    const titleEl = document.createElement('span');
    titleEl.className = 'ann-title';
    const valueEl = document.createElement('span');
    valueEl.className = 'ann-value';
    const noteEl = document.createElement('span');
    noteEl.className = 'ann-note';
    el.append(kindEl, titleEl, valueEl, noteEl);
    this.layer.append(el);

    const ns = 'http://www.w3.org/2000/svg';
    const line = document.createElementNS(ns, 'polyline');
    line.setAttribute('fill', 'none');
    line.setAttribute('stroke-width', '1.4');
    const dot = document.createElementNS(ns, 'circle');
    dot.setAttribute('r', '3.2');
    dot.setAttribute('fill', 'none');
    dot.setAttribute('stroke-width', '1.6');
    this.svg.append(line, dot);

    return { el, kindEl, titleEl, valueEl, noteEl, line, dot, box: null };
  }

  /** @returns {Array<{x:number,y:number,w:number,h:number}>} */
  _readChrome() {
    const out = [];
    for (const sel of OBSTACLES) {
      for (const node of document.querySelectorAll(sel)) {
        const r = node.getBoundingClientRect();
        if (r.width < 4 || r.height < 4) continue;
        out.push({
          x: r.left - OBSTACLE_PAD, y: r.top - OBSTACLE_PAD,
          w: r.width + OBSTACLE_PAD * 2, h: r.height + OBSTACLE_PAD * 2,
        });
      }
    }
    return out;
  }

  update(dt) {
    // 30 Hz is well past the point where label motion reads as continuous, and
    // it keeps layout off the critical path of a 60 fps frame.
    this._acc += dt;
    if (this._acc < 1 / 30) return;
    this._acc = 0;
    this._layout(false);
  }

  _layout(force) {
    const on = this.enabled && this.density !== 'off' && this.items.length > 0;
    this.layer.hidden = !on;
    if (!on) return;

    const cam = this.app.camera;
    const W = innerWidth, H = innerHeight;
    if (this.svg.getAttribute('width') !== String(W)) {
      this.svg.setAttribute('width', W);
      this.svg.setAttribute('height', H);
      this.svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    }

    // ---- project, cull, rank -------------------------------------------
    const live = [];
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      const slot = this.slots[i];
      const anchor = typeof it.anchor === 'function' ? it.anchor() : it.anchor;
      if (!anchor) { this._hide(slot); continue; }

      const p = this._v.copy(anchor);
      const dist = p.distanceTo(cam.position);
      p.project(cam);
      // Behind the camera, off screen, or too far to be worth a leader.
      if (p.z > 1 || dist > MAX_DIST) { this._hide(slot); continue; }
      const sx = (p.x * 0.5 + 0.5) * W;
      const sy = (-p.y * 0.5 + 0.5) * H;
      if (sx < MARGIN || sx > W - MARGIN || sy < MARGIN || sy > H - MARGIN) { this._hide(slot); continue; }

      // Nearer and higher-priority wins the limited budget.
      const score = (it.priority ?? 1) * 100 - dist;
      live.push({ it, slot, sx, sy, dist, score });
    }

    // `buried` means unreadable — sitting under chrome, which is a bug.
    // `overflow` means ranked out for lack of room, which is a decision.
    this.stats = { items: this.items.length, projected: live.length, budget: this.budget,
      buried: 0, overflow: 0, drawn: 0 };
    live.sort((a, b) => b.score - a.score);
    const shown = live.slice(0, this.budget);
    this.stats.overflow += Math.max(0, live.length - shown.length);
    for (const rest of live.slice(this.budget)) this._hide(rest.slot);

    // ---- place, then push apart -----------------------------------------
    // Cards are pushed OUTWARD from the centre of frame along the direction of
    // their own anchor. Offsetting everything up-and-right instead (the obvious
    // thing) piles every callout into one column the moment several anchors
    // project near each other, which is exactly what happens when you look at
    // the arena from across the hall.
    // Live chrome geometry, as rectangles to steer around. Re-read a few times
    // a second rather than every pass: getBoundingClientRect on nine selectors
    // is a forced layout, and panels do not move at 30 Hz.
    this._blockAge = (this._blockAge || 0) + 1;
    if (!this._blockers || force || this._blockAge > 5) {
      this._blockAge = 0;
      this._blockers = this._readChrome();
    }
    const blockers = this._blockers.slice();

    /**
     * The subject is a blocker too. Annotating a robot by covering it with the
     * annotations is the classic failure of this kind of overlay: the callouts
     * pile between the machine and whatever panel is open, and hide the thing
     * you selected. Anything registered through `keepClear` gets projected to a
     * screen box and treated exactly like a UI panel.
     */
    for (const k of this.keepClear) {
      const c = typeof k.center === 'function' ? k.center() : k.center;
      if (!c) continue;
      const p2 = this._v.copy(c);
      const d = p2.distanceTo(cam.position);
      p2.project(cam);
      if (p2.z > 1) continue;
      // Project the radius by comparing a point offset along the camera's right.
      const scale = (H * 0.5) / (Math.tan((cam.fov * Math.PI) / 360) * Math.max(0.2, d));
      const rx = k.radius * scale, ry = (k.height ?? k.radius) * scale;
      const bx = (p2.x * 0.5 + 0.5) * W, by = (-p2.y * 0.5 + 0.5) * H;
      blockers.push({ x: bx - rx, y: by - ry, w: rx * 2, h: ry * 2 });
    }


    /**
     * Slide a card out of anything it overlaps, by the cheapest axis.
     *
     * Iterated: pushing a card clear of one blocker routinely drops it into the
     * next, and a single pass left cards sitting on the chrome, which the
     * burial test then threw away. Three passes settles every arrangement the
     * layout actually produces.
     */
    const evadeOnce = (P) => {
      let moved = false;
      for (const b of blockers) {
        const ox = Math.min(P.x + P.w, b.x + b.w) - Math.max(P.x, b.x);
        const oy = Math.min(P.y + P.h, b.y + b.h) - Math.max(P.y, b.y);
        if (ox <= 0 || oy <= 0) continue;
        // Push toward whichever side of the blocker is nearer, preferring the
        // axis that needs the smaller move.
        const leftRoom = b.x - MARGIN;
        const rightRoom = W - (b.x + b.w) - MARGIN;
        if (ox <= oy) {
          const goLeft = (P.x + P.w / 2) < (b.x + b.w / 2);
          if (goLeft && leftRoom >= P.w) P.x = b.x - P.w - CARD_GAP;
          else if (!goLeft && rightRoom >= P.w) P.x = b.x + b.w + CARD_GAP;
          else P.y = (P.y + P.h / 2 < b.y + b.h / 2) ? b.y - P.h - CARD_GAP : b.y + b.h + CARD_GAP;
        } else {
          P.y = (P.y + P.h / 2 < b.y + b.h / 2) ? b.y - P.h - CARD_GAP : b.y + b.h + CARD_GAP;
        }
        P.x = Math.max(MARGIN, Math.min(W - P.w - MARGIN, P.x));
        P.y = Math.max(MARGIN, Math.min(H - P.h - MARGIN, P.y));
        moved = true;
      }
      return moved;
    };
    const evade = (P) => {
      let moved = false;
      for (let i = 0; i < 3; i++) if (!evadeOnce(P)) break; else moved = true;
      return moved;
    };

    const cx = W / 2, cy = H * 0.52;
    const placed = [];
    for (const s of shown) {
      const w = s.slot.w || 200;
      const h = s.slot.h || 56;

      let dx = s.sx - cx, dy = s.sy - cy;
      const len = Math.hypot(dx, dy);
      if (len < 40) {
        // Dead centre has no outward direction; fan by index instead so a
        // cluster at the middle still separates.
        const a = (placed.length / Math.max(1, shown.length)) * Math.PI * 2;
        dx = Math.cos(a); dy = Math.sin(a);
      } else {
        dx /= len; dy /= len;
      }
      // Bias upward: a card above its anchor reads more naturally than below.
      dy = dy * 0.72 - 0.28;

      const reach = 46 + Math.min(70, s.dist * 0.9);
      let x = s.sx + dx * reach - w / 2;
      let y = s.sy + dy * reach - h / 2;
      x = Math.max(MARGIN, Math.min(W - w - MARGIN, x));
      y = Math.max(MARGIN, Math.min(H - h - MARGIN, y));
      const P = { ...s, x, y, w, h, dx, dy };
      evade(P);
      placed.push(P);
    }

    // Relaxation on BOTH axes, along the line between colliding pairs, so cards
    // slide apart in whatever direction has room rather than only stacking.
    for (let pass = 0; pass < 12; pass++) {
      let moved = false;
      for (let a = 0; a < placed.length; a++) {
        for (let b = a + 1; b < placed.length; b++) {
          const A = placed[a], B = placed[b];
          const ox = Math.min(A.x + A.w, B.x + B.w) - Math.max(A.x, B.x) + CARD_GAP;
          const oy = Math.min(A.y + A.h, B.y + B.h) - Math.max(A.y, B.y) + CARD_GAP;
          if (ox <= 0 || oy <= 0) continue;
          // Resolve along the cheaper axis — the smaller overlap.
          if (oy < ox) {
            const push = oy / 2;
            if (A.y <= B.y) { A.y -= push; B.y += push; } else { A.y += push; B.y -= push; }
          } else {
            const push = ox / 2;
            if (A.x <= B.x) { A.x -= push; B.x += push; } else { A.x += push; B.x -= push; }
          }
          moved = true;
        }
      }
      for (const P of placed) {
        P.x = Math.max(MARGIN, Math.min(W - P.w - MARGIN, P.x));
        P.y = Math.max(MARGIN, Math.min(H - P.h - MARGIN, P.y));
        // An evade counts as movement: stopping the moment cards no longer
        // collide with EACH OTHER left them parked on the chrome.
        if (evade(P)) moved = true;
      }
      if (!moved) break;
    }

    // ---- gutter fallback --------------------------------------------------
    // A close-up puts every anchor on one robot inside a few hundred pixels,
    // right where the execution panel sits, so relaxation alone cannot find
    // room and cards were being thrown away. Anything still buried is parked in
    // a vertical gutter at whichever screen edge has space, and keeps its
    // leader — so it is displaced rather than lost, which is how a technical
    // drawing handles a crowded subject.
    // AREA-based, and strict. A per-axis test needing >50% on BOTH axes let a
    // card clip the corner of the open sheet by 40% and still count as clear,
    // which is exactly the case that looks broken.
    const overlaps = (P) => blockers.some((b) => {
      const ox = Math.min(P.x + P.w, b.x + b.w) - Math.max(P.x, b.x);
      const oy = Math.min(P.y + P.h, b.y + b.h) - Math.max(P.y, b.y);
      if (ox <= 0 || oy <= 0) return false;
      return (ox * oy) > (P.w * P.h) * 0.14;
    });
    const collides = (P, list) => list.some((Q) => Q !== P
      && Math.min(P.x + P.w, Q.x + Q.w) - Math.max(P.x, Q.x) > 0
      && Math.min(P.y + P.h, Q.y + Q.h) - Math.max(P.y, Q.y) > 0);

    const gutter = (P, others) => {
      // Prefer the side the anchor already leans toward, then the other.
      const sides = P.sx > W / 2 ? ['right', 'left'] : ['left', 'right'];
      for (const side of sides) {
        const x = side === 'left' ? MARGIN : W - P.w - MARGIN;
        for (let y = MARGIN; y <= H - P.h - MARGIN; y += 14) {
          const t = { ...P, x, y };
          if (!overlaps(t) && !collides(t, others)) { P.x = x; P.y = y; return true; }
        }
      }
      return false;
    };

    // How many cards cannot sit near their own anchor?
    const crowded = placed.filter((P) => overlaps(P)).length;

    if (crowded >= 3) {
      // GUTTER MODE. When the subject fills the middle and the panels take the
      // rest, scattering the survivors produces a starburst of crossing
      // leaders. Instead every card goes to one column, ORDERED BY ANCHOR
      // HEIGHT — which is what makes the leaders run roughly parallel and never
      // cross each other, the way an exploded technical drawing is laid out.
      const leftFree = Math.min(...blockers.map((b) => b.x), W) - MARGIN;
      const rightFree = W - Math.max(...blockers.map((b) => b.x + b.w), 0) - MARGIN;
      const cardW = Math.max(...placed.map((P) => P.w));
      // Favour the side away from the subject, but only if it can hold a card.
      const anchorMid = placed.reduce((a, P) => a + P.sx, 0) / Math.max(1, placed.length);
      let side = anchorMid > W / 2 ? 'left' : 'right';
      if (side === 'left' && leftFree < cardW + MARGIN) side = 'right';
      if (side === 'right' && rightFree < cardW + MARGIN) side = 'left';

      const colX = side === 'left' ? MARGIN : W - cardW - MARGIN;

      // The tallest run of the column that no chrome reaches into. Stacking
      // blind and nudging afterwards drove the last cards into the plan view.
      const spans = blockers
        .filter((b) => b.x < colX + cardW && b.x + b.w > colX)
        .map((b) => [b.y, b.y + b.h])
        .sort((a, b) => a[0] - b[0]);
      let bands = [[MARGIN, H - MARGIN]];
      for (const [y0, y1] of spans) {
        const next = [];
        for (const [a0, a1] of bands) {
          if (y1 <= a0 || y0 >= a1) { next.push([a0, a1]); continue; }
          if (y0 > a0) next.push([a0, y0 - CARD_GAP]);
          if (y1 < a1) next.push([y1 + CARD_GAP, a1]);
        }
        bands = next.filter(([a0, a1]) => a1 - a0 > 40);
      }
      const band = bands.sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]))[0] || [MARGIN, H - MARGIN];
      const room = band[1] - band[0];

      // Choose WHAT to keep by importance, then order what survives by anchor
      // height. Doing it the other way round — sorting by screen position and
      // dropping the tail — threw away high-priority callouts purely because
      // their anchor happened to sit low in frame.
      let used = -CARD_GAP;
      const kept = [];
      for (const P of placed) {           // already ranked by score
        if (used + P.h + CARD_GAP > room) { this.stats.overflow++; this._hide(P.slot); P.dropped = true; continue; }
        used += P.h + CARD_GAP;
        kept.push(P);
      }
      kept.sort((a, b) => a.sy - b.sy);
      let y = band[0] + Math.max(0, (room - used) / 2);
      for (const P of kept) {
        P.x = colX + (side === 'left' ? 0 : cardW - P.w);
        P.y = y;
        y += P.h + CARD_GAP;
      }
      this.stats.mode = 'gutter';
    } else {
      const settled = [];
      for (const P of placed) {
        if (overlaps(P) || collides(P, settled)) gutter(P, settled);
        settled.push(P);
      }
      this.stats.mode = 'local';
    }

    // ---- write ------------------------------------------------------------
    for (const P of placed) {
      if (P.dropped) continue;
      // Only if even the gutters are full is a callout dropped: an unreadable
      // one is worse than a missing one.
      if (overlaps(P)) { this.stats.buried++; this._hide(P.slot); continue; }
      const { slot, it } = P;
      slot.el.hidden = false;
      // Fade the far end of the range rather than popping.
      const alpha = P.dist > MAX_DIST * 0.8
        ? Math.max(0, (MAX_DIST - P.dist) / (MAX_DIST * 0.2)) : 1;
      slot.el.style.opacity = alpha;
      slot.el.style.transform = `translate3d(${Math.round(P.x)}px, ${Math.round(P.y)}px, 0)`;

      // Leader: anchor -> elbow -> whichever card edge faces the anchor, so the
      // line always terminates ON the card and never crosses it.
      const midX = P.x + P.w / 2, midY = P.y + P.h / 2;
      const left = P.sx < P.x, right = P.sx > P.x + P.w;
      const edgeX = left ? P.x : right ? P.x + P.w : midX;
      const edgeY = Math.max(P.y + 6, Math.min(P.y + P.h - 6, P.sy));
      const elbowX = left ? edgeX - 16 : right ? edgeX + 16 : midX;
      const elbowY = (left || right) ? edgeY : (P.sy < midY ? P.y - 14 : P.y + P.h + 14);
      slot.line.setAttribute('points',
        `${P.sx.toFixed(1)},${P.sy.toFixed(1)} ${elbowX.toFixed(1)},${elbowY.toFixed(1)} ${edgeX.toFixed(1)},${(left || right) ? edgeY : elbowY}`);
      // A leader that crosses the frame should not compete with one that spans
      // ten pixels: opacity falls off with length.
      const run = Math.hypot(edgeX - P.sx, edgeY - P.sy);
      const lead = Math.max(0.16, 0.72 - run / 1500);
      slot.line.setAttribute('opacity', (lead * alpha).toFixed(3));
      slot.dot.setAttribute('cx', P.sx);
      slot.dot.setAttribute('cy', P.sy);
      slot.dot.setAttribute('opacity', 0.95 * alpha);
      this.stats.drawn++;
    }
  }

  _hide(slot) {
    slot.el.hidden = true;
    slot.line.setAttribute('opacity', '0');
    slot.dot.setAttribute('opacity', '0');
  }
}
