/**
 * VLAEngine — the vision-language-action stage the visualisation depicts.
 *
 * IMPORTANT, and stated in the UI as well as here: the engine shipped with this
 * app is DATASET-DRIVEN. It resolves an instruction to an action and an action
 * to a motion by looking them up in the corpus that produced them. No model
 * runs. Nothing is inferred. The pipeline drawn on screen is the corpus's own
 * provenance chain made visible, which is a true and useful thing to show, and
 * it is not real-time inference.
 *
 * `RealVLAEngine` is the seam for that: implement these five methods against an
 * actual VLA endpoint and every view in the app switches to live inference
 * without any other change.
 */

export class VLAEngine {
  get id() { return 'abstract'; }
  get label() { return 'VLA ENGINE'; }
  get isInference() { return false; }
  get disclosure() { return ''; }

  /** text + language -> a normalised instruction record. */
  processInstruction() { throw new Error('not implemented'); }
  /** instruction -> what in the scene it refers to. */
  groundInstruction() { throw new Error('not implemented'); }
  /** grounded instruction -> semantic action token. */
  resolveAction() { throw new Error('not implemented'); }
  /** action -> a motion clip. */
  selectMotion() { throw new Error('not implemented'); }
  /** motion -> a humanoid executing it. */
  executeMotion() { throw new Error('not implemented'); }
}

/** One step of the pipeline, as the core and the flow panel render it. */
const step = (stage, status, detail, extra = {}) => ({ stage, status, detail, ...extra });

export class DemoVLAEngine extends VLAEngine {
  constructor(dataset, library) {
    super();
    this.dataset = dataset;
    this.library = library;
  }

  get id() { return 'demo-dataset'; }
  get label() { return 'DATASET-DRIVEN VLA DEMONSTRATION'; }
  get isInference() { return false; }
  get disclosure() {
    return 'No model is running. Each step below is a lookup in the BONE-SEED '
      + 'corpus: the instruction, the action token and the clip are all recorded '
      + 'fields of the same row, shown in the order that row was produced.';
  }

  processInstruction(clip, languageId) {
    const ins = this.dataset.instruction(clip, languageId);
    return step('language', ins.available ? 'ok' : 'unavailable',
      ins.available ? ins.text : 'TRANSLATION UNAVAILABLE',
      { language: ins.languageName, nativeName: ins.nativeName, isSource: ins.isSource, instruction: ins });
  }

  /**
   * Grounding is conceptual here and labelled as such: it names the referent
   * the corpus recorded for the take — the body configuration and the props
   * actually present — rather than anything perceived.
   */
  groundInstruction(clip) {
    const props = clip.props && clip.props !== '0' ? clip.props : null;
    return step('grounding', 'conceptual',
      [clip.bodyPosition || 'unspecified', props ? `prop: ${props}` : 'no prop recorded']
        .filter(Boolean).join(' · '),
      { bodyPosition: clip.bodyPosition, props });
  }

  vision(clip) {
    return step('vision', 'conceptual',
      `${clip.take?.org || 'capture'} · ${clip.take?.date || '—'} · optical mocap volume`,
      { note: 'no vision model is attached; the capture rig is what actually observed this take' });
  }

  resolveAction(clip) {
    return step('action', 'ok', clip.semanticAction,
      { token: clip.semanticAction, movement: clip.movement, source: 'move_name (corpus label)' });
  }

  selectMotion(clip) {
    return step('motion', 'ok', clip.id,
      { frames: clip.durationFrames, category: clip.category, package: clip.package });
  }

  executeMotion(humanoid) {
    const prov = humanoid.provenance;
    return step('embodiment', prov === 'synthesized' ? 'synthesized' : 'ok',
      `${humanoid.instance.model.name} · ${humanoid.id}`,
      { provenance: prov, label: humanoid.provenanceLabel, frame: humanoid.frame, total: humanoid.totalFrames });
  }

  /** The whole chain for one humanoid, in display order. */
  trace(humanoid) {
    const clip = humanoid.clip;
    if (!clip) return [];
    return [
      this.processInstruction(clip, humanoid.language),
      this.vision(clip),
      this.groundInstruction(clip),
      this.resolveAction(clip),
      this.selectMotion(clip),
      this.executeMotion(humanoid),
    ];
  }
}
