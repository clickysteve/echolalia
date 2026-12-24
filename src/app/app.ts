/**
 * Application state: the source, the selection, the settings, undo, and what is rendered. No DOM.
 * The interface calls the methods and redraws on `onChange`.
 */
import { applyPreset, clampFragment, countInNotes, findEndings, findHits, fragmentProgram, repairParams, sourceToOutput, toCustom, toLevels, UNTUNED, type Audio, type EchoParams, type Fragment, type Step, type Hit, type Loop, type Tuning } from '../engine';
import type { ExportWhat, RenderReply } from '../audio/protocol';
import type { PlaybackSide, RenderSide, Sides } from '../audio/sides';
import { soundStart } from '../audio/trim';
import type { BitDepth } from '../audio/wav';

/** what the ◀ ▶ buttons step through */
export const LISTEN = ['words', 'hits', 'kick', 'snare', 'hat'] as const;
export type Listen = (typeof LISTEN)[number];

export type Change = 'source' | 'selection' | 'params' | 'rendered' | 'transport' | 'preset';

export interface PresetRef {
  id: string;
  name: string;
  params: unknown;
}

interface Snapshot {
  selection: Fragment;
  params: EchoParams;
  preset: PresetRef | null;
}

/** what LOOP plays: this much before the fragment, and this much after everything has died away */
const LEAD_IN = 1.2;
const LEAD_OUT = 0.4;
const UNDO = 200;

export class App {
  source: Audio | null = null;
  name = '';
  selection: Fragment = { start: 0, end: 1 };
  params: EchoParams;
  preset: PresetRef | null = null;
  /** suggested fragments: the held end of each syllable, or the drum hits */
  endings: Fragment[] = [];
  listen: Listen = 'words';
  private hits: Hit[] | null = null;
  /** WORDS found nothing, so it looks for hits: until the next recording */
  private fellBack = false;
  looping = true;
  /** LOOP and export start at the first sound, not on the silence before it */
  trim = false;
  /** where the sound of the recording begins, once it has been asked */
  private opening: number | null = null;
  /** source frame PLAY starts from when not looping */
  cursor = 0;
  rendered: RenderReply | null = null;
  readonly live: PlaybackSide;
  /** the selection is being played by itself */
  auditioning = false;
  onChange: (what: Change) => void = () => {};
  onError: (message: string) => void = () => {};
  /** somebody chose another piece of the sound */
  onSelect: () => void = () => {};

  private readonly renderer: RenderSide;
  private undos: Snapshot[] = [];
  private redos: Snapshot[] = [];
  private gesture = 0;
  private marked = false;
  /** play as soon as the first render arrives */
  private playWhenReady = false;

  /** `waits`: whether the recording can pause for the cascade (not on a running track). */
  constructor(
    params: EchoParams,
    sides: Sides,
    private readonly waits = true,
  ) {
    this.params = this.allowed(params);
    const { live, renderer } = sides(
      () => {
        if (!this.live.playing) this.auditioning = false;
        this.onChange('transport');
      },
      (r) => {
        this.rendered = r;
        if (this.playWhenReady) {
          this.playWhenReady = false;
          void this.play();
        } else if (this.live.playing && !this.auditioning) this.live.update(r.program, this.loop());
        this.onChange('rendered');
      },
      (m) => this.onError(m),
    );
    this.live = live;
    this.renderer = renderer;
  }

  private allowed(p: EchoParams): EchoParams {
    return this.waits || p.original !== 'insert' ? p : { ...p, original: 'cut' };
  }

  get sampleRate(): number {
    return this.source?.sampleRate ?? 44100;
  }
  get frames(): number {
    return this.source?.channels[0]!.length ?? 0;
  }

  // ---------------------------------------------------------------- source

  /** `goesOn`: the next catch from the same track, so the settings can still be undone. */
  load(audio: Audio, name: string, selection?: Fragment, goesOn = false): void {
    if (this.fellBack) this.listen = 'words';
    this.fellBack = false;
    this.source = audio;
    this.name = name;
    this.rendered = null;
    this.auditioning = false;
    this.playWhenReady = false;
    this.cursor = 0;
    this.hits = null;
    this.opening = null;
    this.endings = this.suggestions();
    // nobody sings on it, but something is struck
    if (!this.endings.length && this.listen === 'words' && this.allHits().length) {
      this.listen = 'hits';
      this.fellBack = true;
      this.endings = this.suggestions();
    }
    const held = this.likeliest();
    const quarter = Math.round(0.25 * audio.sampleRate);
    this.selection = clampFragment(selection ?? held ?? { start: this.frames - quarter, end: this.frames }, this.frames, audio.sampleRate);
    // what was selected in the last one means nothing in this one
    const settled = (list: Snapshot[]): Snapshot[] => {
      const next = (i: number): Snapshot => list[i + 1] ?? this.snapshot();
      return goesOn ? list.filter((u, i) => u.params !== next(i).params || u.preset !== next(i).preset).map((u) => ({ ...u, selection: this.selection })) : [];
    };
    this.undos = settled(this.undos);
    this.redos = settled(this.redos);
    this.live.setSource(audio);
    this.renderer.setSource(audio);
    this.render();
    this.onChange('source');
  }

  allHits(): Hit[] {
    return (this.hits ??= this.source ? findHits(this.source) : []);
  }
  private suggestions(): Fragment[] {
    const { listen, source } = this;
    if (!source) return [];
    if (listen === 'words') return findEndings(source);
    return this.allHits().filter((h) => listen === 'hits' || h.drum === listen).map(({ start, end }) => ({ start, end }));
  }
  /** The last long ending, usually the end of the line; or the last hit, where a fill would go. */
  private likeliest(): Fragment | undefined {
    const { endings, sampleRate } = this;
    if (this.listen !== 'words') return endings.at(-1);
    return [...endings].reverse().find((f) => f.end - f.start > 0.15 * sampleRate) ?? endings.at(-1);
  }

  /** Listen for something else, and pick the likeliest place. Returns how many there are. */
  setListen(listen: Listen): number {
    this.fellBack = false;
    this.listen = listen;
    this.endings = this.suggestions();
    const f = this.likeliest();
    if (f) this.select(f);
    this.onChange('selection');
    return this.endings.length;
  }

  private render(): void {
    if (this.source) this.renderer.render({ ...this.selection }, this.params);
  }

  // ---------------------------------------------------------------- edits and undo

  /** Everything until the matching endGesture is one undo step (a drag, a run of key presses). */
  beginGesture(): void {
    if (this.gesture++ === 0) this.marked = false;
  }
  endGesture(): void {
    this.gesture = Math.max(0, this.gesture - 1);
  }

  private snapshot(): Snapshot {
    return { selection: this.selection, params: this.params, preset: this.preset };
  }

  private mark(): void {
    if (this.gesture && this.marked) return;
    this.marked = true;
    this.undos.push(this.snapshot());
    if (this.undos.length > UNDO) this.undos.shift();
    this.redos = [];
  }

  private travel(from: Snapshot[], to: Snapshot[]): boolean {
    const s = from.pop();
    if (!s) return false;
    to.push(this.snapshot());
    Object.assign(this, s);
    this.marked = false;
    this.render();
    this.onChange('selection');
    this.onChange('params');
    this.onChange('preset');
    return true;
  }
  undo(): boolean {
    return this.travel(this.undos, this.redos);
  }
  redo(): boolean {
    return this.travel(this.redos, this.undos);
  }

  /** Is there a newer picture and sound on the way? */
  get busy(): boolean {
    return this.renderer.busy;
  }
  get canUndo(): boolean {
    return this.undos.length > 0;
  }
  get canRedo(): boolean {
    return this.redos.length > 0;
  }

  set(patch: Partial<EchoParams>): void {
    patch = countInNotes(this.params, patch);
    // CUSTOM and DRAWN, chosen with nothing drawn yet, start from what is sounding now
    if (patch.pattern === 'custom' && !patch.custom && this.params.custom.every((v) => v === 0)) patch = { ...patch, custom: this.melody() };
    if (patch.volume === 'draw' && !patch.levels && this.params.levels.every((v) => v === 100)) patch = { ...patch, levels: toLevels(this.params) };
    const next = this.allowed(repairParams({ ...this.params, ...patch }, this.params));
    if (JSON.stringify(next) === JSON.stringify(this.params)) return;
    this.mark();
    this.params = next;
    this.render();
    this.onChange('params');
  }

  /** Settings that somebody else changed (the host's automation): not an edit, so nothing to undo. */
  adopt(params: EchoParams): void {
    this.params = params;
    this.onChange('params');
  }

  get tuning(): Tuning {
    return this.rendered?.tuning ?? UNTUNED;
  }
  /** The melody as it is now, as a sequence to edit. */
  melody(): number[] {
    return toCustom(this.params, this.tuning);
  }

  /** Change one repetition's level (%): the volume becomes DRAWN, starting from what it was. */
  setLevel(index: number, percent: number): void {
    const levels = toLevels(this.params);
    levels[index] = percent;
    // turned up from nothing, a rest is a note again
    const wake = percent > 0 && this.params.steps[index] === 'rest';
    this.set({ volume: 'draw', levels, ...(wake && { steps: this.params.steps.map((s, i) => (i === index ? 'note' : s)) }) });
  }

  /** Make one repetition a note, a hold or a rest. Its pitch and its level stay for when it returns. */
  setStep(index: number, step: Step): void {
    const steps = [...this.params.steps];
    steps[index] = step;
    this.set({ steps });
  }

  /** Set the tempo from the recording. Returns it, or null if there is none to be heard. */
  async findTempo(): Promise<number | null> {
    const { source } = this;
    const bpm = await this.renderer.tempo();
    if (bpm !== null && source === this.source) this.set({ sync: true, bpm });
    return bpm;
  }

  /** Change one repetition's pitch: the pattern becomes CUSTOM, starting from what it was. */
  setPitch(index: number, semitones: number): void {
    const custom = this.melody();
    custom[index] = semitones;
    this.set({ pattern: 'custom', custom });
  }

  usePreset(p: PresetRef): void {
    this.mark();
    this.params = this.allowed(applyPreset(this.params, p));
    this.preset = p;
    this.render();
    this.onChange('params');
    this.onChange('preset');
  }

  select(f: Fragment): void {
    if (!this.source) return;
    const next = clampFragment(f, this.frames, this.sampleRate);
    if (next.start === this.selection.start && next.end === this.selection.end) return;
    this.mark();
    this.selection = next;
    this.render();
    this.onChange('selection');
    this.onSelect();
  }

  /** The next (1) or previous (-1) suggested ending. */
  stepEnding(dir: 1 | -1): boolean {
    const { start, end } = this.selection;
    const mid = (start + end) / 2;
    const list = dir > 0 ? this.endings : [...this.endings].reverse();
    const next = list.find((f) => (f.start !== start || f.end !== end) && dir * ((f.start + f.end) / 2 - mid) > 0.02 * this.sampleRate);
    if (!next) return false;
    this.select(next);
    return true;
  }

  // ---------------------------------------------------------------- transport

  loop(): Loop | null {
    const r = this.rendered;
    if (!this.looping || !r) return null;
    const { plan } = r;
    const sr = plan.sampleRate;
    let start = Math.max(0, plan.fragment.start - Math.round(LEAD_IN * sr));
    start = Math.max(start, this.trimStart);
    return { start, end: Math.max(plan.wetEnd, plan.fragment.end) + Math.round(LEAD_OUT * sr) };
  }

  async play(): Promise<void> {
    if (!this.source) return;
    const r = this.rendered;
    if (!r) {
      this.playWhenReady = true;
      return;
    }
    this.auditioning = false;
    const loop = this.loop();
    try {
      await this.live.play(r.program, loop ? loop.start : sourceToOutput(r.plan, Math.max(this.cursor, this.trimStart)), loop);
    } catch (e) {
      this.onError(e instanceof Error ? e.message : String(e));
    }
  }

  stop(): void {
    this.playWhenReady = false;
    this.live.stop();
  }

  toggle(): void {
    if (this.live.playing && !this.auditioning) this.stop();
    else void this.play();
  }

  /** Play the selection alone, once. */
  async audition(): Promise<void> {
    if (!this.source) return;
    this.auditioning = true;
    try {
      await this.live.play(fragmentProgram(this.selection, this.sampleRate), 0, null);
    } catch (e) {
      this.auditioning = false;
      this.onError(e instanceof Error ? e.message : String(e));
    }
  }

  setLooping(on: boolean): void {
    this.looping = on;
    if (this.live.playing && !this.auditioning) this.live.setLoop(this.loop());
    this.onChange('transport');
  }

  /** The first frame that is shown and played: after the opening silence, with TRIM. Never past the selection. */
  get trimStart(): number {
    if (!this.trim || !this.source) return 0;
    this.opening ??= soundStart(this.source.channels, 0, this.frames, this.sampleRate);
    return Math.min(this.opening, this.selection.start);
  }

  setTrim(on: boolean): void {
    this.trim = on;
    if (this.live.playing && !this.auditioning) this.live.setLoop(this.loop());
    this.onChange('transport');
  }

  /** A click in the waveform: PLAY starts here (and jumps here now, when not looping). */
  setCursor(sourceFrame: number): void {
    this.cursor = Math.max(0, Math.min(this.frames - 1, Math.round(sourceFrame)));
    if (this.live.playing && !this.auditioning && !this.looping) void this.play();
    this.onChange('transport');
  }

  export(what: ExportWhat, bits: BitDepth, bars = false): Promise<{ bytes: Uint8Array; seconds: number }> {
    return this.renderer.export({ ...this.selection }, this.params, what, bits, this.trim, bars);
  }
}
