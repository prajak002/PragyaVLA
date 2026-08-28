/**
 * Minimap — a plan of the facility you can click.
 *
 * The hard part of a hall this size is not looking at things, it is knowing
 * where you are and what else there is. This draws the real layout (arena,
 * fence, every zone pad at its real size and bearing), the live camera with its
 * view cone, and every humanoid as a dot. Clicking a pad flies there; clicking
 * anywhere else travels to that point on the floor.
 *
 * Everything is derived from Layout, so it matches whatever the corpus produced.
 */
import { Vector3 } from 'three';

const SIZE = 188;

export class Minimap {
  constructor(app, { onHint = () => {} } = {}) {
    this.app = app;
    this.onHint = onHint;
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = SIZE * 2;    // 2x for crispness
    this.canvas.className = 'minimap';
    this.canvas.title = 'Click a bay to fly there · double-click the floor to travel';
    this.bayKeys = `1-${app.layout.columns.length}`;
    this.ctx = this.canvas.getContext('2d');
    // World half-extent the map covers, with a margin past the outermost signs.
    this.spanX = app.layout.spanX * 0.62;
    this.spanZ = app.layout.spanZ * 0.62;
    this.midZ = app.layout.spanZ * 0.42;
    this.canvas.addEventListener('click', (e) => this._click(e));
    this.canvas.addEventListener('mousemove', (e) => this._hover(e));
    this.canvas.addEventListener('mouseleave', () => { this.hovered = null; });
    this.hovered = null;
    this._dir = new Vector3();
    this._off = new Vector3();
  }

  get element() { return this.canvas; }

  /** map pixel (in canvas space) -> world XZ */
  _toWorld(px, py) {
    const s = this.canvas.width;
    return [((px / s) * 2 - 1) * this.spanX, ((py / s) * 2 - 1) * this.spanZ + this.midZ];
  }
  /** world XZ -> canvas pixel */
  _toMap(x, z) {
    const s = this.canvas.width;
    return [((x / this.spanX) * 0.5 + 0.5) * s, (((z - this.midZ) / this.spanZ) * 0.5 + 0.5) * s];
  }

  _pick(e) {
    const r = this.canvas.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * this.canvas.width;
    const py = ((e.clientY - r.top) / r.height) * this.canvas.height;
    const [wx, wz] = this._toWorld(px, py);
    for (const c of this.app.layout.columns) {
      if (Math.abs(wx - c.centerX) <= c.width / 2 + 1.2
        && wz >= c.slots[0].z - 2 && wz <= c.slots[0].z + c.depth + 2) return { zone: c, wx, wz };
    }
    return { zone: null, wx, wz };
  }

  _hover(e) {
    const { zone } = this._pick(e);
    if (zone !== this.hovered) {
      this.hovered = zone;
      this.canvas.style.cursor = 'pointer';
      if (zone) this.onHint(`${zone.nativeName} · ${zone.name} — ${zone.count} motions`);
    }
  }

  _click(e) {
    const { zone, wx, wz } = this._pick(e);
    const app = this.app;
    if (zone) { app.focusZone(zone); return; }
    const off = this._off.copy(app.camera.position).sub(app.director.controls.target);
    off.setLength(Math.min(Math.max(off.length() * 0.7, 7), 26));
    if (off.y < 2.4) off.y = 2.4;
    app.director.flyTo({
      position: new Vector3(wx + off.x, off.y, wz + off.z),
      target: new Vector3(wx, 1.1, wz),
      fov: app.camera.fov,
    }, { duration: 1.5 });
  }

  draw() {
    const { ctx, canvas } = this;
    const app = this.app;
    const s = canvas.width;
    ctx.clearRect(0, 0, s, s);
    ctx.fillStyle = 'rgba(6,10,14,0.80)';
    ctx.fillRect(0, 0, s, s);
    ctx.strokeStyle = 'rgba(120,160,180,0.28)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, s - 2, s - 2);

    const scaleX = (s / 2) / this.spanX;

    // The carpet.
    const [cx, cy] = this._toMap(0, 0);
    ctx.strokeStyle = 'rgba(200,178,115,0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, app.layout.carpetRadius * scaleX, 0, Math.PI * 2);
    ctx.stroke();

    // One lane per language.
    for (const c of app.layout.columns) {
      const [x0, y0] = this._toMap(c.centerX - c.width / 2 - 0.9, c.slots[0].z - 1.4);
      const [x1, y1] = this._toMap(c.centerX + c.width / 2 + 0.9, c.slots[0].z + c.depth + 1.4);
      const active = app.activeZone === c;
      ctx.fillStyle = active ? `${c.accent}55` : 'rgba(255,255,255,0.05)';
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
      ctx.strokeStyle = active ? c.accent : `${c.accent}99`;
      ctx.lineWidth = active ? 3 : 1.6;
      ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
      ctx.fillStyle = active ? c.accent : 'rgba(200,214,224,0.8)';
      ctx.font = `700 ${active ? 17 : 15}px ui-monospace, Menlo, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(c.id.toUpperCase(), (x0 + x1) / 2, y0 - 12);
    }

    for (const h of app.troupe.humanoids) {
      const [hx, hy] = this._toMap(h.root.position.x, h.root.position.z);
      const sel = app.selected === h;
      ctx.fillStyle = sel ? '#ffffff' : 'rgba(150,205,200,0.62)';
      ctx.beginPath(); ctx.arc(hx, hy, sel ? 4.5 : 1.9, 0, Math.PI * 2); ctx.fill();
    }

    const cam = app.camera;
    const [px, py] = this._toMap(cam.position.x, cam.position.z);
    cam.getWorldDirection(this._dir);
    const yaw = Math.atan2(this._dir.x, this._dir.z);
    const half = (cam.fov * Math.PI / 180) * cam.aspect * 0.5;
    ctx.fillStyle = 'rgba(95,208,196,0.16)';
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.arc(px, py, 40, Math.PI / 2 - yaw - half, Math.PI / 2 - yaw + half);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#5fd0c4';
    ctx.beginPath(); ctx.arc(px, py, 5, 0, Math.PI * 2); ctx.fill();
  }
}
