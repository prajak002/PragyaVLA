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
    this.bayKeys = app.layout.zones.length > 9 ? '1-9, 0' : `1-${app.layout.zones.length}`;
    this.ctx = this.canvas.getContext('2d');
    // World half-extent the map covers, with a margin past the outermost signs.
    this.span = app.layout.hallHalf * 0.92;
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
    return [((px / s) * 2 - 1) * this.span, ((py / s) * 2 - 1) * this.span];
  }
  /** world XZ -> canvas pixel */
  _toMap(x, z) {
    const s = this.canvas.width;
    return [((x / this.span) * 0.5 + 0.5) * s, ((z / this.span) * 0.5 + 0.5) * s];
  }

  _pick(e) {
    const r = this.canvas.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * this.canvas.width;
    const py = ((e.clientY - r.top) / r.height) * this.canvas.height;
    const [wx, wz] = this._toWorld(px, py);
    // Nearest zone whose pad actually contains the point.
    for (const z of this.app.layout.zones) {
      const dx = wx - z.center.x, dz = wz - z.center.z;
      const c = Math.cos(-z.groupYaw), s = Math.sin(-z.groupYaw);
      const lx = dx * c + dz * s, lz = -dx * s + dz * c;
      if (Math.abs(lx) <= z.width / 2 && Math.abs(lz) <= z.depth / 2) return { zone: z, wx, wz };
    }
    return { zone: null, wx, wz };
  }

  _hover(e) {
    const { zone } = this._pick(e);
    if (zone !== this.hovered) {
      this.hovered = zone;
      this.canvas.style.cursor = 'pointer';
      if (zone) this.onHint(`${zone.name} — ${zone.count.toLocaleString('en-US')} clips, ${zone.humanoids} humanoids`);
    }
  }

  _click(e) {
    const { zone, wx, wz } = this._pick(e);
    const app = this.app;
    if (zone) { app.focusZone(zone); return; }
    // Empty floor: travel there, keeping the present viewing angle.
    const off = this._off.copy(app.camera.position).sub(app.director.controls.target);
    off.setLength(Math.min(Math.max(off.length() * 0.7, 8), 30));
    if (off.y < 3) off.y = 3;
    app.director.flyTo({
      position: new Vector3(wx + off.x, off.y, wz + off.z),
      target: new Vector3(wx, 1.1, wz),
      fov: app.camera.fov,
    }, { duration: 1.6 });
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

    const scale = (s / 2) / this.span;

    // Arena: carpet, fence line.
    const [cx, cy] = this._toMap(0, 0);
    ctx.strokeStyle = 'rgba(95,208,196,0.30)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx, cy, app.layout.arenaRadius * scale, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(200,178,115,0.42)';
    ctx.beginPath(); ctx.arc(cx, cy, app.layout.fenceRadius * scale, 0, Math.PI * 2); ctx.stroke();

    // Zone pads, at their real size and bearing.
    for (const z of app.layout.zones) {
      const [zx, zy] = this._toMap(z.center.x, z.center.z);
      ctx.save();
      ctx.translate(zx, zy);
      ctx.rotate(z.groupYaw);
      const w = z.width * scale, d = z.depth * scale;
      const active = app.activeZone?.name === z.name;
      ctx.fillStyle = active ? `${z.accent}44` : 'rgba(255,255,255,0.045)';
      ctx.fillRect(-w / 2, -d / 2, w, d);
      ctx.strokeStyle = active ? z.accent : `${z.accent}88`;
      ctx.lineWidth = active ? 3 : 1.6;
      ctx.strokeRect(-w / 2, -d / 2, w, d);
      ctx.restore();

      // Bay number, always upright.
      ctx.fillStyle = active ? z.accent : 'rgba(190,206,216,0.72)';
      ctx.font = `700 ${active ? 20 : 17}px ui-monospace, Menlo, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(z.index + 1).padStart(2, '0'), zx, zy);
    }

    // Humanoids.
    for (const h of app.troupe.humanoids) {
      const [hx, hy] = this._toMap(h.root.position.x, h.root.position.z);
      const sel = app.selected === h;
      ctx.fillStyle = sel ? '#ffffff' : 'rgba(150,205,200,0.70)';
      ctx.beginPath(); ctx.arc(hx, hy, sel ? 4.5 : 2.4, 0, Math.PI * 2); ctx.fill();
    }

    // Camera and its view cone.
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

    ctx.fillStyle = 'rgba(150,166,180,0.75)';
    ctx.font = '600 15px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('PLAN', 14, 26);
  }
}
