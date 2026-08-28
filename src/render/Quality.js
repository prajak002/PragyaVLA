/**
 * Quality — holds the frame rate, by giving things up in a fixed order.
 *
 * 26 articulated G1s is a lot of draw calls, and the wide establishing shot
 * shows all of them at once. Rather than tune for one machine, the renderer
 * watches its own frame time and steps down a ladder: render scale first
 * (cheapest to give up, least visible on a 4K panel), then bloom, then shadow
 * resolution, then how many humanoids cast shadows at all.
 *
 * Hysteresis is deliberate and asymmetric — drop fast, recover slowly — so the
 * image never oscillates while the camera is moving.
 */
const TIERS = [
  // `scale` never drops below 0.8: render scale is the one setting that
  // directly destroys distant silhouettes, which is the artefact this whole
  // pass exists to remove. Give up SMAA and shadows first.
  { name: 'high', scale: 1.00, bloom: false, ao: true, smaa: true, shadow: 'high', troupeShadows: true },
  { name: 'medium', scale: 0.94, bloom: false, ao: false, smaa: true, shadow: 'med', troupeShadows: true },
  { name: 'low', scale: 0.86, bloom: false, ao: false, smaa: false, shadow: 'med', troupeShadows: false },
  { name: 'minimum', scale: 0.80, bloom: false, ao: false, smaa: false, shadow: 'off', troupeShadows: false },
];

export class Quality {
  constructor({ renderer, composer, bloom, gtao, smaa, facility, app, target = 58, floor = 46 }) {
    this.renderer = renderer;
    this.composer = composer;
    this.bloom = bloom;
    this.gtao = gtao;
    this.smaa = smaa;
    this.facility = facility;
    this.app = app;
    this.target = target;
    this.floor = floor;
    this.maxPixelRatio = Math.min(devicePixelRatio || 1, 2);
    this.index = 0;
    this.badFor = 0;
    this.goodFor = 0;
    this.cooldown = 0;
    this.locked = false;         // set true to pin a tier from the console
    this.apply();
  }

  get tier() { return TIERS[this.index]; }

  apply() {
    const t = this.tier;
    this.renderer.setPixelRatio(this.maxPixelRatio * t.scale);
    this.composer.setSize(innerWidth, innerHeight);
    // Bloom stays off on the white stage regardless of tier; see App.
    if (t.bloom === false) this.bloom.enabled = false;
    // AO is user-controlled, not tier-controlled — but a low tier turns it off
    // regardless, because a machine that cannot hold 46 fps cannot afford it.
    if (this.gtao && !t.ao) this.gtao.enabled = false;
    if (this.smaa) this.smaa.enabled = t.smaa !== false;
    this.facility.setShadowQuality(t.shadow);
    this.renderer.shadowMap.enabled = t.shadow !== 'off';
    this.app.troupe?.setShadows(t.troupeShadows);
  }

  /**
   * Called once a second with the measured rate.
   *
   * A cooldown after every change, and a recovery threshold much longer than
   * the descent, because a cheap shot (one humanoid, close in) will hit 60 on
   * hardware that cannot hold the wide shot — and stepping back up on that
   * evidence makes the resolution visibly pump for the rest of the session.
   */
  sample(fps) {
    if (this.locked || !fps) return;
    if (this.cooldown > 0) { this.cooldown--; return; }

    if (fps < this.floor) { this.badFor++; this.goodFor = 0; }
    else if (fps > this.target) { this.goodFor++; this.badFor = 0; }
    else { this.badFor = Math.max(0, this.badFor - 1); this.goodFor = 0; }

    if (this.badFor >= 3 && this.index < TIERS.length - 1) {
      this.index++; this.badFor = 0; this.cooldown = 5; this.apply();
      console.info(`[quality] down to ${this.tier.name} (${fps} fps)`);
    } else if (this.goodFor >= 18 && this.index > 0) {
      this.index--; this.goodFor = 0; this.cooldown = 8; this.apply();
      console.info(`[quality] up to ${this.tier.name} (${fps} fps)`);
    }
  }
}
