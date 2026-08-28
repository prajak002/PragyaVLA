/**
 * UI — the persistent chrome and the sheets.
 *
 * Deliberately thin. Anything that describes something IN the facility is drawn
 * in the facility (render/Surface.js), so the 3D view stays the application
 * rather than a backdrop for a dashboard. What lives here is what has no
 * position in space: the corpus totals, the package index, the comparison
 * pickers, the transport, and the disclosures.
 */
import { PROVENANCE } from '../motion/MotionLibrary.js';
import { PLAYBACK_FPS } from '../data/Dataset.js';
import { AutoTour } from '../camera/AutoTour.js';
import { Minimap } from './Minimap.js';

const el = (tag, props = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') n.className = v;
    else if (k === 'html') n.innerHTML = v;
    else if (k === 'text') n.textContent = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v !== null && v !== undefined && v !== false) n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c) n.append(c);
  return n;
};
const num = (n) => (n ?? 0).toLocaleString('en-US');

const row = (k, v, cls) => el('div', { class: 'row' },
  el('div', { class: 'k', text: k }), el('div', { class: `v ${cls || ''}`, text: v }));

const section = (t) => el('div', { class: 'section', text: t });

export class UI {
  constructor(app, root) {
    this.app = app;
    this.root = root;
    this.sheet = null;
    this.tour = new AutoTour(app);
    this.minimap = new Minimap(app, { onHint: (t) => this.hint(t) });
    this._acc = 0;
    this._mapAcc = 0;
  }

  mount() {
    const app = this.app;
    this.root.append(this._brand(), this._stats(), this._bar(), this._sheetEl(), this._timeline(),
      this._tourCaption(), this._bars(), this._minimapEl(), this._hintBar(), this._help());

    app.on('select', (h) => {
      this.renderSheet(); this.renderTimeline();
      this.hint(h ? `${h.id} · ${h.clip.semanticAction.replace(/_/g, ' ')} — F frames it, G follows it`
        : 'Click a humanoid or a bay · press ? for controls');
    });
    app.on('zone', () => this.renderSheet());
    app.on('compare', () => this.renderSheet());
    app.on('hover', (t) => {
      if (!t) return;
      this.hint(t.id
        ? `${t.id} · ${t.clip?.semanticAction.replace(/_/g, ' ') || ''} — click to inspect`
        : `${t.name} — ${t.count.toLocaleString('en-US')} clips · click to enter`);
    });
    app.on('frame', (dt) => this._frame(dt));
    app.navigator.onHint = (t) => this.hint(t);

    addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      if (e.key === '?' || (e.key === '/' && e.shiftKey)) { this.toggleHelp(); e.preventDefault(); }
      else if (e.code === 'KeyH') this.toggleHelp();
      else if (e.code === 'KeyM') this.mapEl.classList.toggle('hidden');
      else if (e.code === 'KeyN') this.cycleAnnotations();
      else if (e.code === 'Tab') { this.stepSheet(e.shiftKey ? -1 : 1); e.preventDefault(); }
    });

    // Any hand on the camera ends the tour — see CameraDirector's cancel hook.
    app.director.onUserTakeover = () => { if (this.tour.running) this.stopTour(); };

    this.tour.onShot = (s, i, n) => this._showCaption(s, i, n);
    this.tour.onEnd = () => this.stopTour();

    this.barButtons.notes.setAttribute('aria-pressed', 'true');
    this.barButtons.notes.textContent = 'Notes ·';
    this.hint(`${this.app.troupe.humanoids.length} motions · ${this.app.dataset.languages.length} languages `
      + '· click any robot to read its instruction · ? for controls');
    return this;
  }

  // -------------------------------------------------------------- minimap
  _minimapEl() {
    this.mapEl = el('div', { class: 'map' },
      this.minimap.element,
      el('div', { class: 'map-legend',
        text: `click a bay · ${this.minimap.bayKeys} · [ ]` }));
    return this.mapEl;
  }

  // ------------------------------------------------------------- hint bar
  _hintBar() {
    this.hintEl = el('div', { class: 'hint' });
    return this.hintEl;
  }

  hint(text) {
    if (!this.hintEl || !text) return;
    this.hintEl.textContent = text;
    this.hintEl.classList.remove('fade');
    clearTimeout(this._hintT);
    this._hintT = setTimeout(() => this.hintEl.classList.add('fade'), 5200);
  }

  // ----------------------------------------------------------------- help
  _help() {
    const keys = [
      ['Drag', 'Orbit'], ['Right-drag', 'Pan across the floor'], ['Scroll', 'Zoom to pointer'],
      ['W A S D', 'Fly'], ['Q / E', 'Down / up'], ['Shift', 'Sprint'],
      ['Double-click floor', 'Travel there'], ['Click robot', 'Inspect'],
      [this.minimap.bayKeys.replace('-', ' – '), 'Go to bay'], ['[ / ]', 'Previous / next bay'],
      ['F', 'Frame selection'], ['G', 'Follow selection'], ['C', 'VLA core'],
      ['R', 'Reset to overview'], ['Esc', 'Clear selection'],
      ['Tab / ⇧Tab', 'Next / previous panel'],
      ['M', 'Toggle plan'], ['N', 'Annotation density'], ['?', 'This panel'],
    ];
    this.helpEl = el('div', { class: 'modal', hidden: true,
      onclick: (e) => { if (e.target === this.helpEl) this.toggleHelp(); } },
      el('div', { class: 'modal-box' },
        el('h3', { text: 'Controls' }),
        el('div', { class: 'keys' },
          ...keys.flatMap(([k, v]) => [el('kbd', { text: k }), el('span', { text: v })])),
        el('button', { class: 'primary', type: 'button', text: 'Close', onclick: () => this.toggleHelp() })));
    return this.helpEl;
  }

  toggleHelp() { this.helpEl.hidden = !this.helpEl.hidden; }

  /** Off → key callouts → everything. Reported, so the state is never a mystery. */
  cycleAnnotations() {
    const d = this.app.annotations.cycleDensity();
    const label = { off: 'Annotations off', key: 'Key annotations', all: 'All annotations' }[d];
    this.barButtons.notes.setAttribute('aria-pressed', String(d !== 'off'));
    this.barButtons.notes.textContent = d === 'off' ? 'Notes' : d === 'key' ? 'Notes ·' : 'Notes ··';
    this.hint(`${label} — press N to cycle`);
  }


  // ------------------------------------------------------------- chrome
  _brand() {
    return el('div', { class: 'brand' },
      el('div', { class: 'name', html: 'PRAGYA <span>VLA</span>' }),
      el('div', { class: 'sub', text: 'MULTILINGUAL HUMANOID MOTION' }));
  }

  _stats() {
    const t = this.app.dataset.totals;
    const dl = el('dl', {},
      el('dt', { text: 'languages' }), el('dd', { text: String(t.languages) }),
      el('dt', { text: 'humanoids' }), el('dd', { text: String(this.app.troupe.humanoids.length) }),
      el('dt', { text: 'motions' }), el('dd', { text: String(this.app.troupe.humanoids.length) }));
    this.fpsEl = el('div', { class: 'fps', text: '— fps' });
    return el('div', { class: 'stats' }, dl, this.fpsEl);
  }

  _bar() {
    const mk = (key, label, fn) => {
      const b = el('button', { type: 'button', text: label, 'data-key': key, onclick: fn });
      return b;
    };
    this.barButtons = {};
    const bar = el('div', { class: 'bar' });
    const defs = [
      ['explore', 'Floor', () => { this.app.select(null); this.app.setActiveZone(null); this.app.compare.end(); this.app.director.flyToPreset('GLOBAL_OVERVIEW'); this.closeSheet(); }],
      ['language', 'Languages', () => this.openSheet('language')],
      ['inspect', 'Inspect', () => this.openSheet('inspect')],
      ['compare', 'Compare', () => this.openSheet('compare')],
      ['skeleton', 'Skeleton', () => this.toggleSkeleton()],
      ['notes', 'Notes', () => this.cycleAnnotations()],
      ['tour', 'Auto Tour', () => (this.tour.running ? this.stopTour() : this.startTour())],
    ];

    for (const [k, l, fn] of defs) {
      const b = mk(k, l, fn);
      this.barButtons[k] = b;
      bar.append(b);
    }
    return bar;
  }

  _sheetEl() {
    this.sheetTitle = el('span', { text: '' });
    this.sheetBody = el('div', { class: 'body' });
    this.sheetEl = el('aside', { class: 'sheet right', hidden: true },
      el('h2', {}, this.sheetTitle, el('button', { type: 'button', text: '✕', title: 'Close', onclick: () => this.closeSheet() })),
      this.sheetBody);
    return this.sheetEl;
  }

  /**
   * The execution panel: what the selected humanoid is doing, said in words.
   *
   * The instruction is the whole point of the corpus, so it is set here as real
   * DOM text — vector, selectable, and crisp at any zoom, which canvas-in-scene
   * type can never be. The language chips switch the humanoid's conditioning
   * live, so you can read the same action in Devanagari, Bengali, Tamil, Telugu
   * and English without leaving the view.
   */
  _timeline() {
    this.tlId = el('span', { class: 'id', text: '' });
    this.tlAction = el('span', { class: 'action', text: '' });
    this.tlFrames = el('span', { class: 'frames', text: '' });
    this.tlLangs = el('div', { class: 'langs' });
    this.tlNative = el('div', { class: 'native-line', lang: 'en' });
    this.tlGloss = el('div', { class: 'gloss-line' });
    this.tlFill = el('i');
    this.tlHead = el('b');
    this.tlTrack = el('div', { class: 'track', onclick: (e) => this._scrub(e) }, this.tlFill, this.tlHead);
    this.tlCtl = el('div', { class: 'ctl' });
    this.tlEl = el('div', { class: 'exec', hidden: true },
      el('div', { class: 'exec-head' },
        el('div', {}, el('span', { class: 'k', text: 'NOW EXECUTING' }), this.tlId, this.tlAction),
        this.tlFrames),
      this.tlLangs,
      this.tlNative,
      this.tlGloss,
      this.tlTrack,
      this.tlCtl);
    return this.tlEl;
  }

  /** Language chips: the corpus's real languages, disabled where text is absent. */
  _renderLangs(h) {
    const app = this.app;
    const clip = h.clip;
    this.tlLangs.replaceChildren(...app.dataset.languages.map((l) => {
      const ins = app.dataset.instruction(clip, l.id);
      return el('button', {
        class: `lang${ins.available ? '' : ' off'}`,
        type: 'button',
        'aria-pressed': String(h.language === l.id),
        title: ins.available ? `${l.name}${l.isSource ? ' (source)' : ''}` : 'No text in this language for this clip',
        onclick: () => {
          if (!ins.available) return;
          h.setLanguage(l.id);
          this.renderTimeline();
          this.renderSheet();
          this.hint(`${h.id} conditioned on ${l.name}`);
        },
      },
        el('span', { class: 'native', text: l.nativeName }),
        el('span', { class: 'latin', text: l.name }));
    }));
  }

  _tourCaption() {
    this.capShot = el('div', { class: 'shot' });
    this.capLine = el('div', { class: 'line' });
    this.capSub = el('div', { class: 'sub' });
    this.capEl = el('div', { class: 'tour-caption', hidden: true }, this.capShot, this.capLine, this.capSub);
    return this.capEl;
  }

  _bars() {
    this.barTop = el('div', { class: 'bars top hidden' });
    this.barBottom = el('div', { class: 'bars bottom hidden' });
    return el('div', {}, this.barTop, this.barBottom);
  }

  // -------------------------------------------------------------- sheets
  openSheet(name) {
    this.sheet = name;
    this.sheetEl.hidden = false;
    for (const [k, b] of Object.entries(this.barButtons)) {
      b.setAttribute('aria-pressed', String(k === name));
    }
    this.renderSheet();
  }

  /**
   * Step through the panels with Tab / Shift-Tab.
   *
   * Only the four that open a panel are in the ring — Floor, Skeleton, Notes
   * and Auto Tour are modes and toggles, not tabs, and cycling into them would
   * reset the camera or start a film rather than show you something.
   */
  get sheetOrder() { return ['language', 'inspect', 'compare']; }

  stepSheet(dir) {
    const order = this.sheetOrder;
    const at = order.indexOf(this.sheet);
    if (at === -1) { this.openSheet(order[dir > 0 ? 0 : order.length - 1]); return; }
    const next = at + dir;
    // Past either end, close — so Tab can also get you back to a clear view.
    if (next < 0 || next >= order.length) { this.closeSheet(); this.hint('Panels closed — Tab to reopen'); return; }
    this.openSheet(order[next]);
  }

  closeSheet() {
    this.sheet = null;
    this.sheetEl.hidden = true;
    for (const b of Object.values(this.barButtons)) b.setAttribute('aria-pressed', 'false');
  }

  renderSheet() {
    if (!this.sheet) return;
    const fn = {
      inspect: () => this._inspect(), language: () => this._language(),
      compare: () => this._compare(),
    }[this.sheet];
    if (!fn) return;
    this.sheetBody.replaceChildren();
    fn();
    this.renderTimeline();
  }

  // ---- language index --------------------------------------------------
  /** The five columns. Clicking one flies down its lane. */
  _columnIndex(b) {
    const app = this.app;
    for (const c of app.layout.columns) {
      const item = el('button', {
        class: 'item', type: 'button',
        'aria-current': String(app.activeZone === c),
        onclick: () => { app.focusZone(c); this.renderSheet(); },
      },
        el('span', { class: 'n', text: String(c.count) }),
        el('div', { class: 't', lang: c.id, text: `${c.nativeName} · ${c.name}` }),
        el('div', { class: 'm', text: c.isSource ? 'source language' : 'recorded instructions' }));
      item.style.borderLeftColor = c.accent;
      b.append(item);
    }
  }

  async _playClipInZone(zone, clip) {
    const app = this.app;
    const h = app.troupe.inZone(zone.name).filter((x) => !x.displaced)[0];
    if (!h) return;
    await app.troupe.assign(h, clip);
    app.select(h);
    app.director.flyTo(app.director.humanoidFraming(h), { duration: 2.0 });
    this.openSheet('inspect');
  }

  // ---- Inspect ---------------------------------------------------------
  _inspect() {
    const h = this.app.selected;
    this.sheetTitle.textContent = h ? `${h.id} · ${h.instance.model.name}` : 'Inspect';
    const b = this.sheetBody;
    if (!h) {
      b.append(el('div', { class: 'note info', text: 'Click any humanoid on the floor, or any zone pad, to inspect it.' }));
      return;
    }
    const c = h.clip;
    const ins = h.instruction();
    const prov = PROVENANCE[h.provenance];
    const actor = this.app.dataset.actor(c.actorUid);

    b.append(section('instruction'));
    b.append(el('div', { class: 'chips' },
      el('span', { class: `tag ${ins.isSource ? 'ok' : 'dim'}`, text: `${ins.nativeName} · ${ins.languageName}` })));
    b.append(ins.available
      ? el('div', { class: 'native', text: ins.text })
      : el('div', { class: 'note', text: 'TRANSLATION UNAVAILABLE — this row carries no text in this language.' }));
    if (ins.available && !ins.isSource) {
      const en = this.app.dataset.instruction(c, 'en');
      if (en.available) b.append(el('div', { class: 'gloss', text: `EN · ${en.text}` }));
    }

    b.append(section('action'));
    b.append(row('semantic action', c.semanticAction));
    b.append(row('source of token', 'move_name (corpus label)'));
    b.append(row('movement type', c.movement || '—'));
    b.append(row('body position', c.bodyPosition || '—'));
    b.append(row('translates', c.translates ? 'yes' : 'no'));
    b.append(row('changes height', c.elevates ? 'yes' : 'no'));
    if (c.props && c.props !== '0') b.append(row('prop recorded', c.props));
    if (c.style && c.style !== 'neutral') b.append(row('style', c.style));

    b.append(section('clip'));
    b.append(row('id', c.id));
    b.append(row('package', c.package));
    b.append(row('category', c.category));
    b.append(row('duration', `${num(c.durationFrames)} frames`));
    b.append(row('take', `${c.take.date} · ${c.take.name}`));

    b.append(section('motion source'));
    b.append(el('div', { class: 'chips' },
      el('span', { class: `tag ${prov.captured ? 'ok' : 'warn'}`, text: prov.label })));
    if (!prov.captured) {
      b.append(el('div', { class: 'note' },
        'The joint-level file this row names is not resident in this workspace, so the pose is '
        + 'derived from the clip\'s recorded descriptors. It is not the captured motion.'));
      b.append(row('behaviour', h.motion.behaviour));
      b.append(row('would load', c.sources.g1Csv || '—'));
    }
    if (h.motion.approximation) {
      b.append(el('div', { class: 'note', text: `APPROXIMATION — ${h.motion.approximation}` }));
    }

    if (actor) {
      b.append(section('performer'));
      b.append(row('actor', actor.uid));
      b.append(row('height', actor.heightCm ? `${actor.heightCm} cm` : '—'));
      b.append(row('hip height', actor.hipsHeightCm ? `${actor.hipsHeightCm} cm` : '—'));
      b.append(row('shoulder span', actor.shoulderSpanCm ? `${actor.shoulderSpanCm} cm` : '—'));
      b.append(el('div', { class: 'gloss', text: 'Stride and cadence are scaled from these measurements.' }));
    }

    b.append(section('embodiment'));
    for (const m of this.app.embodiments.list()) {
      b.append(el('div', { class: 'chips' },
        el('span', { class: `tag ${m.available ? 'ok' : 'bad'}`, text: `${m.name} · ${m.available ? 'loaded' : 'unavailable'}` })));
      if (!m.available) b.append(el('div', { class: 'gloss', text: m.unavailableReason }));
      else b.append(el('div', { class: 'gloss', text: `${m.spec.dof} DoF · ${m.spec.heightM.toFixed(2)} m · ${m.spec.licence}` }));
    }

    b.append(section('overlays'));
    const flags = [['skeleton', 'Skeleton'], ['rootPath', 'Root path'], ['hands', 'Hand paths'],
      ['contacts', 'Foot contacts'], ['panel', 'In-world panel']];
    const chips = el('div', { class: 'chips' });
    for (const [key, label] of flags) {
      const c2 = el('button', {
        class: 'chip', type: 'button', text: label,
        'aria-pressed': String(!!this.app.overlays.flags[key]),
        onclick: () => {
          this.app.overlays.setFlag(key, !this.app.overlays.flags[key]);
          c2.setAttribute('aria-pressed', String(!!this.app.overlays.flags[key]));
        },
      });
      chips.append(c2);
    }
    b.append(chips);
    b.append(el('div', { class: 'gloss', text: `Profile for ${c.package}: ${Object.entries(this.app.overlays.profile).filter(([, v]) => v).map(([k]) => k).join(', ')}` }));

    b.append(section('camera'));
    const cam = el('div', { class: 'chips' },
      el('button', { class: 'chip', type: 'button', text: 'Close-up', onclick: () => this.app.director.flyTo(this.app.director.humanoidFraming(h, { panelSide: this.app.overlays.flags.panel }), { duration: 1.8 }) }),
      el('button', { class: 'chip', type: 'button', text: 'Follow', onclick: () => this.app.director.followHumanoid(h) }),
      el('button', { class: 'chip', type: 'button', text: 'Skeleton view', onclick: () => { this.app.overlays.setFlag('skeleton', true); this.app.director.flyTo(this.app.director.humanoidFraming(h, { distance: 2.2, azimuth: 1.9 }), { duration: 1.8 }); } }),
      el('button', { class: 'chip', type: 'button', text: 'Release', onclick: () => this.app.director.release() }));
    b.append(cam);
  }

  // ---- Language --------------------------------------------------------
  _language() {
    const app = this.app;
    const h = app.selected;
    this.sheetTitle.textContent = `Languages · ${app.layout.columns.length} columns`;
    const b = this.sheetBody;
    this._columnIndex(b);
    b.append(section('coverage'));
    const multi = app.dataset.multilingualClip();
    b.append(el('div', { class: 'note info' },
      `The corpus carries ${app.dataset.languages.length} languages: `
      + `${app.dataset.languages.map((l) => `${l.name} (${l.nativeName})`).join(', ')}.`));
    b.append(el('div', { class: multi ? 'note info' : 'note' },
      multi
        ? 'Clips in this corpus carry several translations, so the same motion can be '
          + 'compared across languages directly.'
        : 'Each clip here is captioned in exactly ONE language, plus an English gloss. '
          + 'No clip carries all five, so the same motion cannot be compared across '
          + 'languages — what can be compared is one take per language from the same '
          + 'category. The staging button below does that, and says so.'));

    for (const l of app.dataset.languages) {
      b.append(row(`${l.nativeName} · ${l.name}`,
        `${num(l.coverage)} / ${num(app.dataset.meta.rows)}  ${(l.coverageRatio * 100).toFixed(2)}%`));
    }

    if (!h?.clip) {
      b.append(el('div', { class: 'note', text: 'Select a humanoid to see every language for its clip.' }));
      return;
    }
    const clip = h.clip;
    b.append(section(`instructions for ${clip.semanticAction}`));
    for (const ins of app.dataset.instructionsFor(clip)) {
      const card = el('div', { style: 'margin-bottom:14px' });
      card.append(el('div', { class: 'chips' },
        el('span', { class: `tag ${ins.available ? (ins.isSource ? 'ok' : 'dim') : 'bad'}`,
          text: `${ins.nativeName} · ${ins.languageName}${ins.isSource ? ' · source' : ''}` })));
      card.append(ins.available
        ? el('div', { class: 'native', text: ins.text })
        : el('div', { class: 'note', text: 'TRANSLATION UNAVAILABLE' }));
      b.append(card);
    }

    b.append(section('shared semantic action'));
    b.append(row('action token', clip.semanticAction));
    b.append(row('clip', clip.id));
    b.append(row('motion source', PROVENANCE[h.provenance].label));

    b.append(el('div', { class: 'chips', style: 'margin-top:14px' },
      el('button', {
        class: 'chip', type: 'button',
        text: multi ? 'Stage this clip in every language' : 'Stage one take per language',
        onclick: async () => {
          await app.compare.languagesBest(clip.package);
          app.director.flyTo(app.compare.framing(), { duration: 2.4 });
          this.openSheet('compare');
        },
      })));
  }

  // ---- Compare ---------------------------------------------------------
  _compare() {
    const app = this.app;
    this.sheetTitle.textContent = 'Compare';
    const b = this.sheetBody;
    const active = app.compare.active;

    if (active) {
      b.append(el('div', { class: 'chips' },
        el('span', { class: 'tag ok', text: active.kind === 'languages' ? 'language comparison' : 'motion comparison' }),
        active.kind === 'languages'
          ? el('span', { class: `tag ${active.sameClip ? 'ok' : 'warn'}`,
            text: active.sameClip ? 'same clip' : 'different takes' })
          : null));
      if (active.kind === 'languages') {
        b.append(active.sameClip
          ? el('div', { class: 'note info', text: 'One clip, one humanoid per available translation, on a shared clock.' })
          : el('div', { class: 'note', text:
            `No clip in this corpus is captioned in more than one language, so these are `
            + `${active.entries.length} different takes from ${active.category || 'the corpus'}, `
            + `one per language. Their clocks are independent — the clips are different lengths.` }));
        b.append(section(active.sameClip ? active.clip.semanticAction : `${active.category || 'corpus'} · one take per language`));
        for (const e of active.entries) {
          b.append(el('div', { class: 'chips' },
            el('span', { class: 'tag dim', text: `${e.instruction.nativeName} · ${e.humanoid.id}` })));
          if (!active.sameClip && e.clip) {
            b.append(el('div', { class: 'm', style: 'font-family:var(--mono);font-size:9.5px;letter-spacing:.13em;color:var(--dim);text-transform:uppercase;margin-bottom:4px',
              text: `${e.clip.semanticAction.replace(/_/g, ' ')} · ${e.clip.durationFrames} frames` }));
          }
          b.append(el('div', { class: 'native', lang: e.instruction.language, text: e.instruction.text }));
        }
        if (active.missing.length) {
          b.append(el('div', { class: 'note', text:
            `Not staged: ${active.missing.map((m) => m.languageName).join(', ')} — `
            + (active.sameClip ? 'no text in this row' : 'no take in this category') }));
        }
      } else {
        for (const e of active.entries) {
          b.append(row(e.clip.semanticAction.replace(/_/g, ' '), `${e.clip.durationFrames} f · ${e.clip.package}`));
        }
      }
      b.append(el('div', { class: 'chips', style: 'margin-top:14px' },
        el('button', { class: 'chip', type: 'button', text: 'Re-sync clocks', onclick: () => app.compare.sync() }),
        el('button', { class: 'chip', type: 'button', text: 'Orbit', onclick: () => app.director.orbitAround(app.compare.framing().target, { radius: 8.2, height: 2.4, speed: 0.11, fov: 42 }) }),
        el('button', { class: 'chip', type: 'button', text: 'Frame', onclick: () => app.director.flyTo(app.compare.framing(), { duration: 1.6 }) }),
        el('button', { class: 'chip', type: 'button', text: 'End comparison', onclick: () => { app.compare.end(); app.director.release(); this.renderSheet(); } })));
      return;
    }

    b.append(el('div', { class: 'note info', text: 'Pick 2–4 clips and they are staged side by side on the carpet, on one clock.' }));
    this._picked = this._picked || [];

    const pkgSel = el('div', { class: 'chips' });
    this._comparePkg = this._comparePkg || app.dataset.packages[0].name;
    for (const p of app.dataset.packages) {
      pkgSel.append(el('button', {
        class: 'chip', type: 'button', text: p.name,
        'aria-pressed': String(this._comparePkg === p.name),
        onclick: () => { this._comparePkg = p.name; this.renderSheet(); },
      }));
    }
    b.append(section('package'), pkgSel);

    b.append(section(`selected · ${this._picked.length} / 4`));
    for (const c of this._picked) {
      b.append(el('button', {
        class: 'item', type: 'button',
        onclick: () => { this._picked = this._picked.filter((x) => x !== c); this.renderSheet(); },
      },
        el('div', { class: 't', text: c.semanticAction.replace(/_/g, ' ') }),
        el('div', { class: 'm', text: `${c.package} · tap to remove` })));
    }
    b.append(el('div', { class: 'chips', style: 'margin:10px 0 4px' },
      el('button', {
        class: 'chip', type: 'button', text: 'Compare these',
        onclick: async () => {
          if (this._picked.length < 2) return;
          await app.compare.motions(this._picked.slice(0, 4));
          app.director.flyTo(app.compare.framing(), { duration: 2.4 });
          this.renderSheet();
        },
      }),
      el('button', { class: 'chip', type: 'button', text: 'Clear', onclick: () => { this._picked = []; this.renderSheet(); } })));

    b.append(section('clips'));
    for (const c of app.dataset.clipsIn(this._comparePkg).slice(0, 24)) {
      b.append(el('button', {
        class: 'item', type: 'button',
        'aria-current': String(this._picked.includes(c)),
        onclick: () => {
          if (this._picked.includes(c)) this._picked = this._picked.filter((x) => x !== c);
          else if (this._picked.length < 4) this._picked.push(c);
          this.renderSheet();
        },
      },
        el('div', { class: 't', text: c.semanticAction.replace(/_/g, ' ') }),
        el('div', { class: 'm', text: `${c.movement || '—'} · ${c.durationFrames} frames · ${c.category}` })));
    }
  }

  /**
   * The execution panel: what the selected humanoid is doing, said in words.
   *
   * The instruction is the whole point of the corpus, so it is set here as real
   * DOM text — vector, selectable, and crisp at any zoom, which canvas-in-scene
   * type can never be. The language chips switch the humanoid's conditioning
   * live, so you can read the same action in Devanagari, Bengali, Tamil, Telugu
   * and English without leaving the view.
   */
  _timeline() {
    this.tlId = el('span', { class: 'id', text: '' });
    this.tlAction = el('span', { class: 'action', text: '' });
    this.tlFrames = el('span', { class: 'frames', text: '' });
    this.tlLangs = el('div', { class: 'langs' });
    this.tlNative = el('div', { class: 'native-line', lang: 'en' });
    this.tlGloss = el('div', { class: 'gloss-line' });
    this.tlFill = el('i');
    this.tlHead = el('b');
    this.tlTrack = el('div', { class: 'track', onclick: (e) => this._scrub(e) }, this.tlFill, this.tlHead);
    this.tlCtl = el('div', { class: 'ctl' });
    this.tlEl = el('div', { class: 'exec', hidden: true },
      el('div', { class: 'exec-head' },
        el('div', {}, el('span', { class: 'k', text: 'NOW EXECUTING' }), this.tlId, this.tlAction),
        this.tlFrames),
      this.tlLangs,
      this.tlNative,
      this.tlGloss,
      this.tlTrack,
      this.tlCtl);
    return this.tlEl;
  }

  /** Language chips: the corpus's real languages, disabled where text is absent. */
  _renderLangs(h) {
    const app = this.app;
    const clip = h.clip;
    this.tlLangs.replaceChildren(...app.dataset.languages.map((l) => {
      const ins = app.dataset.instruction(clip, l.id);
      return el('button', {
        class: `lang${ins.available ? '' : ' off'}`,
        type: 'button',
        'aria-pressed': String(h.language === l.id),
        title: ins.available ? `${l.name}${l.isSource ? ' (source)' : ''}` : 'No text in this language for this clip',
        onclick: () => {
          if (!ins.available) return;
          h.setLanguage(l.id);
          this.renderTimeline();
          this.renderSheet();
          this.hint(`${h.id} conditioned on ${l.name}`);
        },
      },
        el('span', { class: 'native', text: l.nativeName }),
        el('span', { class: 'latin', text: l.name }));
    }));
  }

  _tourCaption() {
    this.capShot = el('div', { class: 'shot' });
    this.capLine = el('div', { class: 'line' });
    this.capSub = el('div', { class: 'sub' });
    this.capEl = el('div', { class: 'tour-caption', hidden: true }, this.capShot, this.capLine, this.capSub);
    return this.capEl;
  }

  _bars() {
    this.barTop = el('div', { class: 'bars top hidden' });
    this.barBottom = el('div', { class: 'bars bottom hidden' });
    return el('div', {}, this.barTop, this.barBottom);
  }

  // -------------------------------------------------------------- sheets
  openSheet(name) {
    this.sheet = name;
    this.sheetEl.hidden = false;
    for (const [k, b] of Object.entries(this.barButtons)) {
      b.setAttribute('aria-pressed', String(k === name));
    }
    this.renderSheet();
  }

  /**
   * Step through the panels with Tab / Shift-Tab.
   *
   * Only the four that open a panel are in the ring — Floor, Skeleton, Notes
   * and Auto Tour are modes and toggles, not tabs, and cycling into them would
   * reset the camera or start a film rather than show you something.
   */
  get sheetOrder() { return ['language', 'inspect', 'compare']; }

  stepSheet(dir) {
    const order = this.sheetOrder;
    const at = order.indexOf(this.sheet);
    if (at === -1) { this.openSheet(order[dir > 0 ? 0 : order.length - 1]); return; }
    const next = at + dir;
    // Past either end, close — so Tab can also get you back to a clear view.
    if (next < 0 || next >= order.length) { this.closeSheet(); this.hint('Panels closed — Tab to reopen'); return; }
    this.openSheet(order[next]);
  }

  closeSheet() {
    this.sheet = null;
    this.sheetEl.hidden = true;
    for (const b of Object.values(this.barButtons)) b.setAttribute('aria-pressed', 'false');
  }

  renderSheet() {
    if (!this.sheet) return;
    const fn = {
      inspect: () => this._inspect(), language: () => this._language(),
      compare: () => this._compare(),
    }[this.sheet];
    if (!fn) return;
    this.sheetBody.replaceChildren();
    fn();
    this.renderTimeline();
  }

  // ---- language index --------------------------------------------------
  /** The five columns. Clicking one flies down its lane. */
  _columnIndex(b) {
    const app = this.app;
    for (const c of app.layout.columns) {
      const item = el('button', {
        class: 'item', type: 'button',
        'aria-current': String(app.activeZone === c),
        onclick: () => { app.focusZone(c); this.renderSheet(); },
      },
        el('span', { class: 'n', text: String(c.count) }),
        el('div', { class: 't', lang: c.id, text: `${c.nativeName} · ${c.name}` }),
        el('div', { class: 'm', text: c.isSource ? 'source language' : 'recorded instructions' }));
      item.style.borderLeftColor = c.accent;
      b.append(item);
    }
  }

  async _playClipInZone(zone, clip) {
    const app = this.app;
    const h = app.troupe.inZone(zone.name).filter((x) => !x.displaced)[0];
    if (!h) return;
    await app.troupe.assign(h, clip);
    app.select(h);
    app.director.flyTo(app.director.humanoidFraming(h), { duration: 2.0 });
    this.openSheet('inspect');
  }

  // ---- Inspect ---------------------------------------------------------
  _inspect() {
    const h = this.app.selected;
    this.sheetTitle.textContent = h ? `${h.id} · ${h.instance.model.name}` : 'Inspect';
    const b = this.sheetBody;
    if (!h) {
      b.append(el('div', { class: 'note info', text: 'Click any humanoid on the floor, or any zone pad, to inspect it.' }));
      return;
    }
    const c = h.clip;
    const ins = h.instruction();
    const prov = PROVENANCE[h.provenance];
    const actor = this.app.dataset.actor(c.actorUid);

    b.append(section('instruction'));
    b.append(el('div', { class: 'chips' },
      el('span', { class: `tag ${ins.isSource ? 'ok' : 'dim'}`, text: `${ins.nativeName} · ${ins.languageName}` })));
    b.append(ins.available
      ? el('div', { class: 'native', text: ins.text })
      : el('div', { class: 'note', text: 'TRANSLATION UNAVAILABLE — this row carries no text in this language.' }));
    if (ins.available && !ins.isSource) {
      const en = this.app.dataset.instruction(c, 'en');
      if (en.available) b.append(el('div', { class: 'gloss', text: `EN · ${en.text}` }));
    }

    b.append(section('action'));
    b.append(row('semantic action', c.semanticAction));
    b.append(row('source of token', 'move_name (corpus label)'));
    b.append(row('movement type', c.movement || '—'));
    b.append(row('body position', c.bodyPosition || '—'));
    b.append(row('translates', c.translates ? 'yes' : 'no'));
    b.append(row('changes height', c.elevates ? 'yes' : 'no'));
    if (c.props && c.props !== '0') b.append(row('prop recorded', c.props));
    if (c.style && c.style !== 'neutral') b.append(row('style', c.style));

    b.append(section('clip'));
    b.append(row('id', c.id));
    b.append(row('package', c.package));
    b.append(row('category', c.category));
    b.append(row('duration', `${num(c.durationFrames)} frames`));
    b.append(row('take', `${c.take.date} · ${c.take.name}`));

    b.append(section('motion source'));
    b.append(el('div', { class: 'chips' },
      el('span', { class: `tag ${prov.captured ? 'ok' : 'warn'}`, text: prov.label })));
    if (!prov.captured) {
      b.append(el('div', { class: 'note' },
        'The joint-level file this row names is not resident in this workspace, so the pose is '
        + 'derived from the clip\'s recorded descriptors. It is not the captured motion.'));
      b.append(row('behaviour', h.motion.behaviour));
      b.append(row('would load', c.sources.g1Csv || '—'));
    }
    if (h.motion.approximation) {
      b.append(el('div', { class: 'note', text: `APPROXIMATION — ${h.motion.approximation}` }));
    }

    if (actor) {
      b.append(section('performer'));
      b.append(row('actor', actor.uid));
      b.append(row('height', actor.heightCm ? `${actor.heightCm} cm` : '—'));
      b.append(row('hip height', actor.hipsHeightCm ? `${actor.hipsHeightCm} cm` : '—'));
      b.append(row('shoulder span', actor.shoulderSpanCm ? `${actor.shoulderSpanCm} cm` : '—'));
      b.append(el('div', { class: 'gloss', text: 'Stride and cadence are scaled from these measurements.' }));
    }

    b.append(section('embodiment'));
    for (const m of this.app.embodiments.list()) {
      b.append(el('div', { class: 'chips' },
        el('span', { class: `tag ${m.available ? 'ok' : 'bad'}`, text: `${m.name} · ${m.available ? 'loaded' : 'unavailable'}` })));
      if (!m.available) b.append(el('div', { class: 'gloss', text: m.unavailableReason }));
      else b.append(el('div', { class: 'gloss', text: `${m.spec.dof} DoF · ${m.spec.heightM.toFixed(2)} m · ${m.spec.licence}` }));
    }

    b.append(section('overlays'));
    const flags = [['skeleton', 'Skeleton'], ['rootPath', 'Root path'], ['hands', 'Hand paths'],
      ['contacts', 'Foot contacts'], ['panel', 'In-world panel']];
    const chips = el('div', { class: 'chips' });
    for (const [key, label] of flags) {
      const c2 = el('button', {
        class: 'chip', type: 'button', text: label,
        'aria-pressed': String(!!this.app.overlays.flags[key]),
        onclick: () => {
          this.app.overlays.setFlag(key, !this.app.overlays.flags[key]);
          c2.setAttribute('aria-pressed', String(!!this.app.overlays.flags[key]));
        },
      });
      chips.append(c2);
    }
    b.append(chips);
    b.append(el('div', { class: 'gloss', text: `Profile for ${c.package}: ${Object.entries(this.app.overlays.profile).filter(([, v]) => v).map(([k]) => k).join(', ')}` }));

    b.append(section('camera'));
    const cam = el('div', { class: 'chips' },
      el('button', { class: 'chip', type: 'button', text: 'Close-up', onclick: () => this.app.director.flyTo(this.app.director.humanoidFraming(h, { panelSide: this.app.overlays.flags.panel }), { duration: 1.8 }) }),
      el('button', { class: 'chip', type: 'button', text: 'Follow', onclick: () => this.app.director.followHumanoid(h) }),
      el('button', { class: 'chip', type: 'button', text: 'Skeleton view', onclick: () => { this.app.overlays.setFlag('skeleton', true); this.app.director.flyTo(this.app.director.humanoidFraming(h, { distance: 2.2, azimuth: 1.9 }), { duration: 1.8 }); } }),
      el('button', { class: 'chip', type: 'button', text: 'Release', onclick: () => this.app.director.release() }));
    b.append(cam);
  }

  // ---- Language --------------------------------------------------------
  _language() {
    const app = this.app;
    const h = app.selected;
    this.sheetTitle.textContent = `Languages · ${app.layout.columns.length} columns`;
    const b = this.sheetBody;
    this._columnIndex(b);
    b.append(section('coverage'));
    const multi = app.dataset.multilingualClip();
    b.append(el('div', { class: 'note info' },
      `The corpus carries ${app.dataset.languages.length} languages: `
      + `${app.dataset.languages.map((l) => `${l.name} (${l.nativeName})`).join(', ')}.`));
    b.append(el('div', { class: multi ? 'note info' : 'note' },
      multi
        ? 'Clips in this corpus carry several translations, so the same motion can be '
          + 'compared across languages directly.'
        : 'Each clip here is captioned in exactly ONE language, plus an English gloss. '
          + 'No clip carries all five, so the same motion cannot be compared across '
          + 'languages — what can be compared is one take per language from the same '
          + 'category. The staging button below does that, and says so.'));

    for (const l of app.dataset.languages) {
      b.append(row(`${l.nativeName} · ${l.name}`,
        `${num(l.coverage)} / ${num(app.dataset.meta.rows)}  ${(l.coverageRatio * 100).toFixed(2)}%`));
    }

    if (!h?.clip) {
      b.append(el('div', { class: 'note', text: 'Select a humanoid to see every language for its clip.' }));
      return;
    }
    const clip = h.clip;
    b.append(section(`instructions for ${clip.semanticAction}`));
    for (const ins of app.dataset.instructionsFor(clip)) {
      const card = el('div', { style: 'margin-bottom:14px' });
      card.append(el('div', { class: 'chips' },
        el('span', { class: `tag ${ins.available ? (ins.isSource ? 'ok' : 'dim') : 'bad'}`,
          text: `${ins.nativeName} · ${ins.languageName}${ins.isSource ? ' · source' : ''}` })));
      card.append(ins.available
        ? el('div', { class: 'native', text: ins.text })
        : el('div', { class: 'note', text: 'TRANSLATION UNAVAILABLE' }));
      b.append(card);
    }

    b.append(section('shared semantic action'));
    b.append(row('action token', clip.semanticAction));
    b.append(row('clip', clip.id));
    b.append(row('motion source', PROVENANCE[h.provenance].label));

    b.append(el('div', { class: 'chips', style: 'margin-top:14px' },
      el('button', {
        class: 'chip', type: 'button',
        text: multi ? 'Stage this clip in every language' : 'Stage one take per language',
        onclick: async () => {
          await app.compare.languagesBest(clip.package);
          app.director.flyTo(app.compare.framing(), { duration: 2.4 });
          this.openSheet('compare');
        },
      })));
  }

  // ---- Compare ---------------------------------------------------------
  _compare() {
    const app = this.app;
    this.sheetTitle.textContent = 'Compare';
    const b = this.sheetBody;
    const active = app.compare.active;

    if (active) {
      b.append(el('div', { class: 'chips' },
        el('span', { class: 'tag ok', text: active.kind === 'languages' ? 'language comparison' : 'motion comparison' }),
        active.kind === 'languages'
          ? el('span', { class: `tag ${active.sameClip ? 'ok' : 'warn'}`,
            text: active.sameClip ? 'same clip' : 'different takes' })
          : null));
      if (active.kind === 'languages') {
        b.append(active.sameClip
          ? el('div', { class: 'note info', text: 'One clip, one humanoid per available translation, on a shared clock.' })
          : el('div', { class: 'note', text:
            `No clip in this corpus is captioned in more than one language, so these are `
            + `${active.entries.length} different takes from ${active.category || 'the corpus'}, `
            + `one per language. Their clocks are independent — the clips are different lengths.` }));
        b.append(section(active.sameClip ? active.clip.semanticAction : `${active.category || 'corpus'} · one take per language`));
        for (const e of active.entries) {
          b.append(el('div', { class: 'chips' },
            el('span', { class: 'tag dim', text: `${e.instruction.nativeName} · ${e.humanoid.id}` })));
          if (!active.sameClip && e.clip) {
            b.append(el('div', { class: 'm', style: 'font-family:var(--mono);font-size:9.5px;letter-spacing:.13em;color:var(--dim);text-transform:uppercase;margin-bottom:4px',
              text: `${e.clip.semanticAction.replace(/_/g, ' ')} · ${e.clip.durationFrames} frames` }));
          }
          b.append(el('div', { class: 'native', lang: e.instruction.language, text: e.instruction.text }));
        }
        if (active.missing.length) {
          b.append(el('div', { class: 'note', text:
            `Not staged: ${active.missing.map((m) => m.languageName).join(', ')} — `
            + (active.sameClip ? 'no text in this row' : 'no take in this category') }));
        }
      } else {
        for (const e of active.entries) {
          b.append(row(e.clip.semanticAction.replace(/_/g, ' '), `${e.clip.durationFrames} f · ${e.clip.package}`));
        }
      }
      b.append(el('div', { class: 'chips', style: 'margin-top:14px' },
        el('button', { class: 'chip', type: 'button', text: 'Re-sync clocks', onclick: () => app.compare.sync() }),
        el('button', { class: 'chip', type: 'button', text: 'Orbit', onclick: () => app.director.orbitAround(app.compare.framing().target, { radius: 8.2, height: 2.4, speed: 0.11, fov: 42 }) }),
        el('button', { class: 'chip', type: 'button', text: 'Frame', onclick: () => app.director.flyTo(app.compare.framing(), { duration: 1.6 }) }),
        el('button', { class: 'chip', type: 'button', text: 'End comparison', onclick: () => { app.compare.end(); app.director.release(); this.renderSheet(); } })));
      return;
    }

    b.append(el('div', { class: 'note info', text: 'Pick 2–4 clips and they are staged side by side on the carpet, on one clock.' }));
    this._picked = this._picked || [];

    const pkgSel = el('div', { class: 'chips' });
    this._comparePkg = this._comparePkg || app.dataset.packages[0].name;
    for (const p of app.dataset.packages) {
      pkgSel.append(el('button', {
        class: 'chip', type: 'button', text: p.name,
        'aria-pressed': String(this._comparePkg === p.name),
        onclick: () => { this._comparePkg = p.name; this.renderSheet(); },
      }));
    }
    b.append(section('package'), pkgSel);

    b.append(section(`selected · ${this._picked.length} / 4`));
    for (const c of this._picked) {
      b.append(el('button', {
        class: 'item', type: 'button',
        onclick: () => { this._picked = this._picked.filter((x) => x !== c); this.renderSheet(); },
      },
        el('div', { class: 't', text: c.semanticAction.replace(/_/g, ' ') }),
        el('div', { class: 'm', text: `${c.package} · tap to remove` })));
    }
    b.append(el('div', { class: 'chips', style: 'margin:10px 0 4px' },
      el('button', {
        class: 'chip', type: 'button', text: 'Compare these',
        onclick: async () => {
          if (this._picked.length < 2) return;
          await app.compare.motions(this._picked.slice(0, 4));
          app.director.flyTo(app.compare.framing(), { duration: 2.4 });
          this.renderSheet();
        },
      }),
      el('button', { class: 'chip', type: 'button', text: 'Clear', onclick: () => { this._picked = []; this.renderSheet(); } })));

    b.append(section('clips'));
    for (const c of app.dataset.clipsIn(this._comparePkg).slice(0, 24)) {
      b.append(el('button', {
        class: 'item', type: 'button',
        'aria-current': String(this._picked.includes(c)),
        onclick: () => {
          if (this._picked.includes(c)) this._picked = this._picked.filter((x) => x !== c);
          else if (this._picked.length < 4) this._picked.push(c);
          this.renderSheet();
        },
      },
        el('div', { class: 't', text: c.semanticAction.replace(/_/g, ' ') }),
        el('div', { class: 'm', text: `${c.movement || '—'} · ${c.durationFrames} frames · ${c.category}` })));
    }
  }

  // ---- Data ------------------------------------------------------------
  _data() {
    const app = this.app;
    const m = app.dataset.meta;
    const res = app.library.residencySummary();
    this.sheetTitle.textContent = 'Corpus & provenance';
    const b = this.sheetBody;

    b.append(section('source'));
    b.append(row('dataset', m.dataset));
    b.append(row('file', m.sourceFile));
    b.append(row('size', `${(m.sourceBytes / 1e6).toFixed(0)} MB`));
    b.append(row('columns', String(m.sourceColumns)));
    b.append(row('rows', num(m.rows)));
    b.append(row('malformed rows', String(m.malformedRows)));
    b.append(row('sampled into app', num(m.sampledClips)));

    b.append(section('taxonomy, as found'));
    for (const p of app.dataset.packages) b.append(row(p.name, num(p.count)));
    b.append(el('div', { class: 'note' },
      'This corpus organises into 8 packages and 20 categories. It has no Combat, '
      + 'Exercise, Posture, Affective or Mimicry package, so the facility has no zone '
      + 'for one. Zones are generated from whatever packages the atlas contains.'));

    b.append(section('languages, as found'));
    for (const l of app.dataset.languages) {
      b.append(row(`${l.nativeName} · ${l.name}`, `${(l.coverageRatio * 100).toFixed(2)}%`));
    }

    b.append(section('motion residency'));
    b.append(row('recorded G1 streams', num(res.g1Bin)));
    b.append(row('G1 joint CSV', num(res.g1Csv)));
    b.append(row('SOMA BVH', num(res.somaBvh)));
    b.append(row('metadata synthesis', num(res.synthesized)));
    b.append(row('resident files', num(res.residentFiles)));
    if (res.g1Bin) {
      b.append(el('div', { class: 'note info' },
        `${num(res.g1Bin)} clips play their recorded G1 joint stream directly — `
        + 'the angles are the retarget\'s, interpolated between frames, and not '
        + 'clamped by this application.'));
    }
    if (!res.residentFiles) {
      b.append(el('div', { class: 'note' },
        'No joint-level motion files are present. The corpus names one per clip '
        + '(g1/csv/…, soma_uniform/bvh/…); drop those trees under public/motion/ with an '
        + 'index.json listing them and every humanoid switches to captured motion. Until '
        + 'then poses are synthesised from recorded descriptors and badged as such.'));
    }
    if (app.library.errors.length) {
      b.append(section('load failures'));
      for (const e of app.library.errors.slice(0, 8)) b.append(row(e.clip, e.error));
    }

    b.append(section('on the floor now'));
    for (const [k, v] of app.troupe.provenanceCensus()) b.append(row(PROVENANCE[k].label, String(v)));
    for (const [k, v] of app.troupe.languageCensus()) {
      b.append(row(app.dataset.languageById.get(k)?.name || k, `${v} humanoids`));
    }

    b.append(section('playback'));
    b.append(row('rate', `${m.fps || PLAYBACK_FPS} fps`));
    b.append(el('div', { class: 'gloss', text: m.fpsSource
      || 'application-side playback rate; the source states none' }));
    if (m.jointsRecorded) {
      b.append(section('joint mapping'));
      b.append(row('recorded', `${m.jointsRecorded} DoF`));
      b.append(row('driven', `${m.jointsDriven} DoF`));
      b.append(el('div', { class: 'gloss', text:
        `Unmapped on the 23-DoF G1: ${(m.unmappedJoints || []).join(', ')}. `
        + 'Waist roll and pitch are carried as whole-body lean; wrist pitch and yaw have no counterpart.' }));
    }
  }

  // ----------------------------------------------------------- timeline
  renderTimeline() {
    const h = this.app.selected;
    this.tlEl.hidden = !h || this.tour.running;
    if (!h) return;
    const clip = h.clip;
    const ins = h.instruction();

    this.tlId.textContent = h.id;
    this.tlAction.textContent = clip.semanticAction.replace(/_/g, ' ');
    this._renderLangs(h);

    // The instruction, in the humanoid's own language, at reading size.
    this.tlNative.lang = ins.language;
    this.tlNative.classList.toggle('missing', !ins.available);
    this.tlNative.textContent = ins.available ? ins.text : 'TRANSLATION UNAVAILABLE';

    // An English gloss underneath, unless English is already what is shown.
    const en = this.app.dataset.instruction(clip, 'en');
    this.tlGloss.hidden = ins.isSource || !en.available;
    this.tlGloss.textContent = en.available ? `EN · ${en.text}` : '';

    this.tlCtl.replaceChildren();
    const mk = (label, fn, pressed) => el('button', {
      type: 'button', text: label, onclick: () => { fn(); this.renderTimeline(); },
      'aria-pressed': pressed === undefined ? null : String(pressed),
    });
    this.tlCtl.append(
      mk(h.playing ? 'Pause' : 'Play', () => { h.playing = !h.playing; }),
      mk('Reset', () => { h.t = 0; h.trail.length = 0; }),
      el('span', { class: 'spacer' }),
      el('span', { class: 'prov', text: PROVENANCE[h.provenance].short }),
      ...[0.25, 0.5, 1, 2].map((r) => mk(`${r}×`, () => { h.rate = r; }, h.rate === r)));
  }

  _scrub(e) {
    const h = this.app.selected;
    if (!h?.motion) return;
    const r = this.tlTrack.getBoundingClientRect();
    h.t = ((e.clientX - r.left) / r.width) * h.motion.duration;
    h.trail.length = 0;
  }

  // --------------------------------------------------------------- tour
  startTour() {
    this.closeSheet();
    this.app.compare.end();
    // Cinematic: the transport and the corpus readout are the operator's tools,
    // not part of the film.
    document.body.classList.add('cinematic');
    this.tour.start();
    this.barTop.classList.remove('hidden');
    this.barBottom.classList.remove('hidden');
    this.capEl.hidden = false;
    this.barButtons.tour.setAttribute('aria-pressed', 'true');
    this.barButtons.tour.textContent = 'Stop tour';
  }

  stopTour() {
    document.body.classList.remove('cinematic');
    this.tour.running = false;
    this.barTop.classList.add('hidden');
    this.barBottom.classList.add('hidden');
    this.capEl.hidden = true;
    this.barButtons.tour.setAttribute('aria-pressed', 'false');
    this.barButtons.tour.textContent = 'Auto Tour';
  }

  _showCaption(s, i, n) {
    this.capShot.textContent = `${s.shot}   ${i + 1} / ${n}`;
    this.capLine.textContent = s.line;
    this.capSub.textContent = s.sub || '';
  }

  // -------------------------------------------------------------- frame
  toggleSkeleton() {
    const on = !this.app.overlays.flags.skeleton;
    this.app.overlays.setFlag('skeleton', on);
    this.barButtons.skeleton.setAttribute('aria-pressed', String(on));
    if (on && this.app.selected) {
      this.app.director.flyTo(
        this.app.director.humanoidFraming(this.app.selected, { distance: 2.4, azimuth: 1.8 }),
        { duration: 1.8 });
    }
  }

  _frame(dt) {
    this.tour.update(dt);
    const h = this.app.selected;

    // Keep nameplates square to the viewer.
    for (const e of this.app.compare.active?.entries || []) e.humanoid.facePlate(this.app.camera);

    this._acc += dt;
    if (this._acc < 0.12) return;
    this._acc = 0;

    this.fpsEl.textContent = `${this.app.fps} fps · ${this.app.troupe.humanoids.length} humanoids`;
    this.minimap.draw();

    if (this.tour.running && !this.tlEl.hidden) this.tlEl.hidden = true;
    if (h?.motion) {
      const f = h.frame, t = h.totalFrames;
      this.tlFrames.textContent = `FRAME ${String(f).padStart(4, '0')} / ${t}  ·  ${h.motion.duration.toFixed(1)}s`;
      const k = t ? f / t : 0;
      this.tlFill.style.width = `${k * 100}%`;
      this.tlHead.style.left = `${k * 100}%`;
      if (this.app.overlays.flags.panel) this._drawWorldPanel(h);
      // The VLA trace is live, but rebuilding its DOM at 8 Hz fights the
      // scrollbar under the pointer. Twice a second is plenty for a frame
      // counter and keeps the sheet usable.
      this._vlaAcc = (this._vlaAcc || 0) + 0.12;
      if (this.sheet === 'vla' && this._vlaAcc >= 0.5) {
        this._vlaAcc = 0;
        const scroll = this.sheetBody.scrollTop;
        this.sheetBody.replaceChildren(); this._vla(); this.sheetBody.scrollTop = scroll;
      }
    }
  }

  /** The panel that floats beside the selected humanoid, in the scene. */
  _drawWorldPanel(h) {
    const c = h.clip;
    const ins = h.instruction();
    const prov = PROVENANCE[h.provenance];
    this.app.overlays.drawPanel({
      title: h.id,
      tag: h.instance.model.name,
      rows: [
        { k: 'package / category', v: `${c.package} · ${c.category}` },
        { k: `instruction · ${ins.nativeName}`, v: ins.available ? ins.text : 'TRANSLATION UNAVAILABLE',
          color: ins.available ? '#e9f1f6' : '#dd8080', maxLines: 3 },
        { k: 'semantic action', v: c.semanticAction.replace(/_/g, ' '), mono: true },
        { k: 'motion', v: `${c.id}`, mono: true, maxLines: 1 },
        { k: 'frame', v: `${String(h.frame).padStart(4, '0')} / ${h.totalFrames}`, mono: true, big: true },
        { pill: prov.short, color: prov.captured ? '#5fd0c4' : '#e0a44f' },
      ],
    });
  }
}
