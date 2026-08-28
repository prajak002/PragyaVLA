/**
 * Navigator — how you actually get around the facility.
 *
 * Orbiting a 112 m hall around a single pivot is miserable: the target sits
 * wherever the last camera move left it, so pushing from one bay to the next
 * means fighting a lever arm forty metres long. This adds the three things that
 * make a space this size navigable, and tells the user they exist:
 *
 *   FLY        W/A/S/D (or arrows) walk the camera in its own frame, Q/E for
 *              height, Shift to sprint. Speed scales with altitude, so the same
 *              keys work for a wide survey and for stepping around one robot.
 *   JUMP       double-click any floor point to travel there; 1-8 go straight to
 *              a bay; [ and ] step around the ring; F frames the selection.
 *   RESET      R returns to the overview, Esc drops the selection.
 *
 * Everything here hands control back to CameraDirector's free mode first, so a
 * keypress during a scripted move takes over rather than fighting it.
 */
import { Vector3, Plane, Raycaster, Vector2 } from 'three';

const KEYMAP = {
  KeyW: 'fwd', ArrowUp: 'fwd',
  KeyS: 'back', ArrowDown: 'back',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
  KeyQ: 'down', KeyE: 'up',
};

export class Navigator {
  constructor(app) {
    this.app = app;
    this.keys = new Set();
    this.vel = new Vector3();
    this.plane = new Plane(new Vector3(0, 1, 0), 0);
    this.ray = new Raycaster();
    this.ndc = new Vector2();
    this._v = new Vector3();
    this._fwd = new Vector3();
    this._right = new Vector3();
    this.onHint = null;
    this.enabled = true;
    this._bind();
  }

  _bind() {
    const dom = this.app.renderer.domElement;

    addEventListener('keydown', (e) => {
      if (e.repeat) return;
      // Never swallow typing in a field, and never fight browser shortcuts.
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;

      if (KEYMAP[e.code]) {
        this.keys.add(KEYMAP[e.code]);
        this._takeOver();
        e.preventDefault();
        return;
      }
      this._shortcut(e);
    });

    addEventListener('keyup', (e) => {
      if (KEYMAP[e.code]) this.keys.delete(KEYMAP[e.code]);
    });
    // A lost focus must not leave the camera coasting forever.
    addEventListener('blur', () => this.keys.clear());

    dom.addEventListener('dblclick', (e) => this._flyToPointer(e));
  }

  _shortcut(e) {
    const app = this.app;
    const zones = app.layout.columns;
    const n = zones.length;

    // 1-8 (and 9/0 if a corpus ever has that many) go straight to a bay.
    if (/^Digit[1-9]$/.test(e.code)) {
      const i = +e.code.slice(5) - 1;
      if (i < n) { app.focusZone(zones[i]); this.hint(`${zones[i].nativeName} · ${zones[i].name}`); }
      return;
    }
    switch (e.code) {
      case 'BracketLeft':
      case 'BracketRight': {
        const dir = e.code === 'BracketRight' ? 1 : -1;
        const cur = app.activeZone ? zones.indexOf(app.activeZone) : -1;
        const next = zones[(cur + dir + n * 2) % n];
        app.focusZone(next);
        this.hint(`${next.nativeName} · ${next.name} — ${next.count} motions`);
        break;
      }
      case 'KeyF':
        if (app.selected) {
          app.director.flyTo(app.director.humanoidFraming(app.selected), { duration: 1.6 });
          this.hint(`Framing ${app.selected.id}`);
        }
        break;
      case 'KeyG':
        if (app.selected) {
          app.director.followHumanoid(app.selected);
          this.hint(`Following ${app.selected.id} — click or press R to release`);
        }
        break;
      case 'KeyR':
        app.select(null);
        app.setActiveZone(null);
        app.director.flyToPreset('GLOBAL_OVERVIEW', { duration: 2.2 });
        this.hint('Overview');
        break;
      case 'KeyC':
        app.director.flyToPreset('VLA_CORE', { duration: 2.2 });
        this.hint('VLA core');
        break;
      case 'Escape':
        app.select(null);
        app.compare.end();
        app.director.release();
        this.hint('Selection cleared');
        break;
      default: break;
    }
  }

  hint(text) { this.onHint?.(text); }

  /** Give the user the camera, cancelling whatever the app was doing with it. */
  _takeOver() {
    const d = this.app.director;
    if (d.mode !== 'free') d.release();
  }

  /** Double-click the floor: travel there, keeping the current viewing angle. */
  _flyToPointer(e) {
    const app = this.app;
    this.ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    this.ray.setFromCamera(this.ndc, app.camera);
    const hit = new Vector3();
    if (!this.ray.ray.intersectPlane(this.plane, hit)) return;

    // Keep the current offset direction and a sensible standing distance, so a
    // double-click reads as "walk over there" rather than "teleport somewhere".
    const off = this._v.copy(app.camera.position).sub(app.director.controls.target);
    const dist = Math.min(Math.max(off.length() * 0.55, 6), 26);
    off.setLength(dist);
    if (off.y < 2.4) off.y = 2.4;

    app.director.flyTo({
      position: hit.clone().add(off),
      target: hit.clone().setY(1.1),
      fov: app.camera.fov,
    }, { duration: 1.5 });
    this.hint('Travelling');
  }

  update(dt) {
    if (!this.enabled || !this.keys.size) {
      this.vel.multiplyScalar(Math.max(0, 1 - dt * 9));
      if (this.vel.lengthSq() > 1e-6) this._apply(dt);
      return;
    }
    const cam = this.app.camera;
    // Move faster the higher you are: 3 m/s at head height, ~20 m/s from the
    // truss, which keeps one set of keys usable at every scale.
    const speed = (4 + Math.max(0, cam.position.y) * 1.1) * (this._shift ? 2.4 : 1);

    cam.getWorldDirection(this._fwd);
    this._fwd.y = 0;
    if (this._fwd.lengthSq() < 1e-6) this._fwd.set(0, 0, -1);
    this._fwd.normalize();
    this._right.set(-this._fwd.z, 0, this._fwd.x);

    const want = this._v.set(0, 0, 0);
    if (this.keys.has('fwd')) want.add(this._fwd);
    if (this.keys.has('back')) want.sub(this._fwd);
    if (this.keys.has('right')) want.add(this._right);
    if (this.keys.has('left')) want.sub(this._right);
    if (this.keys.has('up')) want.y += 1;
    if (this.keys.has('down')) want.y -= 1;
    if (want.lengthSq() > 0) want.normalize().multiplyScalar(speed);

    this.vel.lerp(want, Math.min(1, dt * 8));
    this._apply(dt);
  }

  _apply(dt) {
    const app = this.app;
    const step = this._v.copy(this.vel).multiplyScalar(dt);
    app.camera.position.add(step);
    // The orbit pivot travels with the camera, so orbiting after a walk turns
    // about what is in front of you instead of about the world origin.
    app.director.controls.target.add(step);
    // There is no building now, so the bounds are the populated floor plus a
    // margin — far enough to frame everything, close enough that you cannot
    // wander into empty white.
    // Inside the hall, above the floor, below the truss.
    const H = app.layout.hallHalf - 3;
    app.camera.position.x = Math.max(-H, Math.min(H, app.camera.position.x));
    app.camera.position.z = Math.max(-H, Math.min(H, app.camera.position.z));
    app.camera.position.y = Math.max(0.9, Math.min(24, app.camera.position.y));
  }

  get shift() { return this._shift; }
}

// Track Shift globally: it is a modifier, not a movement key.
addEventListener('keydown', (e) => { if (e.key === 'Shift') Navigator.prototype._shift = true; });
addEventListener('keyup', (e) => { if (e.key === 'Shift') Navigator.prototype._shift = false; });
