/**
 * The same interface inside the plugin. There, the engine runs natively in the host's audio
 * thread, and this file stands in for the browser's worker, worklet and storage. The other end of
 * every message is plugin/Source/PluginEditor.cpp.
 */
import type { PlaybackSide, RenderSide } from '../audio/sides';
import type { RenderReply } from '../audio/protocol';
import { decodeKey, MAX_REPEATS, planCascade, RESOLVED, SHAPE_BINS, type Audio, type EchoParams, type Fragment, type Loop, type Program } from '../engine';
import { decodeParams, encodeParams, PARAM_IDS, VALUE_COUNT } from '../engine/wasm';

interface JuceBackend {
  emitEvent(id: string, payload: unknown): void;
  addEventListener(id: string, f: (payload: never) => void): void;
}
declare global {
  interface Window {
    __JUCE__?: { backend: JuceBackend };
  }
}

/** The plugin's own settings that are one of a few, in its order (engine/src/triggers.h). */
export const EXTRA_CHOICES = {
  /** what is caught: the held end of the last word, the last drum hit, or whatever came just before */
  find: ['word', 'hit', 'now'],
  /** what sets it off by itself */
  when: ['phrases', 'hits', 'bars', 'hand'],
  source: ['track', 'side'],
  which: ['any', 'kick', 'snare', 'hat'],
  bars: ['1/4', '1/2', '1', '2', '4', '8'],
  lasts: ['set', 'fill', 'sung'],
  fill: ['1/4', '1/2', '1', '2', '4'],
} as const;
type Choice<K extends keyof typeof EXTRA_CHOICES> = (typeof EXTRA_CHOICES)[K][number];
/** The plugin's own settings. */
export interface Extras {
  /** say the caught word again every time, instead of catching a new one */
  hold: boolean;
  find: Choice<'find'>;
  /** ms: the longest catch */
  longest: number;
  /** the first repetition waits for the beat */
  beat: boolean;
  /** catch by itself */
  listen: boolean;
  when: Choice<'when'>;
  source: Choice<'source'>;
  /** ms of quiet that end a phrase */
  gap: number;
  /** % */
  sens: number;
  which: Choice<'which'>;
  /** only every so many phrases or hits */
  every: number;
  /** how often BARS does it, in bars */
  bars: Choice<'bars'>;
  onBeat: number;
  /** % */
  chance: number;
  lasts: Choice<'lasts'>;
  fill: Choice<'fill'>;
  overlap: boolean;
}
/** As they are until the plugin says otherwise, and in its order. */
const START: Extras = { hold: false, find: 'word', longest: 240, beat: false, listen: true, when: 'bars', source: 'track', gap: 200, sens: 50, which: 'any', every: 1, bars: '1', onBeat: 1, chance: 100, lasts: 'sung', fill: '1', overlap: false };
const EXTRAS = Object.keys(START) as (keyof Extras)[];
const encodeExtra = (id: keyof Extras, v: Extras[keyof Extras]): number => (typeof v === 'string' ? (EXTRA_CHOICES[id as keyof typeof EXTRA_CHOICES] as readonly string[]).indexOf(v) : Number(v));
function decodeExtra(id: keyof Extras, v: number): Extras[keyof Extras] {
  if (typeof START[id] === 'boolean') return v === 1;
  return (EXTRA_CHOICES as Record<string, readonly string[]>)[id]?.[v] as Extras[keyof Extras] ?? v;
}
const MELODY = PARAM_IDS.length;
const LEVELS = MELODY + MAX_REPEATS;
const STEPS = LEVELS + MAX_REPEATS;
const EXTRA = VALUE_COUNT;
const HOST_TEMPO = EXTRA + EXTRAS.length;
const SIDECHAIN = HOST_TEMPO + 1;

interface FromHost {
  /** once, at the start */
  store?: Record<string, string>;
  version?: string;
  session?: string;
  monitor?: number;
  /** settings that changed, by number */
  set?: [number, number | boolean][];
  take?: { id: number; name: string; sampleRate: number; channels: number; start: number; end: number; place?: [number, number, number, number] };
  picture?: { take: number; serial: number; method: number; start: number; end: number; note: number | null; song: number; shapes: number[] };
  /** playing, position, level, position of what sounds on the track, whether it hears something, where the song is in the take */
  transport?: [boolean, number, number, number, boolean, number];
}

export interface HostEvents {
  params(p: EchoParams): void;
  take(audio: Audio, name: string, selection: Fragment): void;
  extras(): void;
  session(id: string): void;
}

/** In quarter notes: where in a bar the take begins, how long bars and beats are; and frames per quarter note. */
export interface Place {
  from: number;
  bar: number;
  beat: number;
  perBeat: number;
}

export class Host implements PlaybackSide, RenderSide {
  readonly extras: Extras = { ...START };
  /** the host sets the tempo */
  hostTempo = false;
  /** the host sends something to the sidechain input */
  sidechain = false;
  /** a phrase, a hit or a bar line, just now */
  hears = false;
  /** BARS: where the song is in the loop that is shown, in frames, or -1 */
  around = -1;
  /** where in the bars of the song the take begins */
  place: Place | null = null;
  version = '';
  session = '';

  playing = false;
  position = 0;
  level = 0;
  /** where the cascade on the track is, in frames of the picture, or -1 */
  sounding = -1;
  busy = false;

  onPlayback: () => void = () => {};
  onRender: (r: RenderReply) => void = () => {};
  private events: HostEvents | null = null;
  /** what came before anybody was there to hear it */
  private early: FromHost[] = [];

  private volume = 0.8;
  /** everything by number, as the plugin has it */
  private readonly state: number[] = Array.from({ length: SIDECHAIN + 1 }, () => NaN);
  private take: { id: number; audio: Audio } | null = null;
  private serial = 0;
  private asking = 0;
  private asked: { selection: Fragment; params: EchoParams } | null = null;
  private program: Program | null = null;

  private constructor(private readonly backend: JuceBackend) {}

  /** Null on a web page. In the plugin: once it has said how things stand. */
  static async connect(): Promise<Host | null> {
    const backend = window.__JUCE__?.backend;
    if (!backend) return null;
    const host = new Host(backend);
    await new Promise<void>((resolve) => {
      backend.addEventListener('host', (m: FromHost) => {
        if (m.store) {
          host.keepStorage(m.store);
          host.version = m.version ?? '';
          resolve();
        }
        if (host.events) host.receive(m);
        else host.early.push(m);
      });
      host.send({ type: 'ready' });
    });
    return host;
  }

  /** The interface is ready to be told. */
  start(events: HostEvents): void {
    this.events = events;
    for (const m of this.early.splice(0)) this.receive(m);
  }

  private send(m: object): void {
    this.backend.emitEvent('ui', m);
  }

  /** Presets and colours: this browser's storage is not the user's, so the plugin keeps a copy. */
  private keepStorage(store: Record<string, string>): void {
    localStorage.clear();
    for (const [key, value] of Object.entries(store)) localStorage.setItem(key, value);
    const { setItem, removeItem } = Storage.prototype;
    const send = (key: string, value: string | null): void => this.send({ type: 'store', key, value });
    Storage.prototype.setItem = function (key, value) {
      setItem.call(this, key, value);
      if (this === localStorage) send(key, String(value));
    };
    Storage.prototype.removeItem = function (key) {
      removeItem.call(this, key);
      if (this === localStorage) send(key, null);
    };
  }

  private receive(m: FromHost): void {
    if (m.monitor !== undefined) this.volume = m.monitor;
    if (m.session !== undefined) {
      this.session = m.session;
      this.events?.session(m.session);
    }
    if (m.set) this.changed(m.set);
    if (m.take) void this.load(m.take);
    if (m.picture) this.draw(m.picture);
    if (m.transport) {
      const { playing } = this;
      [this.playing, this.position, this.level, this.sounding, this.hears, this.around] = m.transport;
      if (playing !== this.playing) this.onPlayback();
    }
  }

  // ---------------------------------------------------------------- settings

  private changed(set: [number, number | boolean][]): void {
    let settings = false;
    let others = false;
    for (const [i, v] of set) {
      this.state[i] = Number(v);
      if (i < EXTRA) settings = true;
      else others = true;
    }
    if (others) {
      EXTRAS.forEach((id, i) => Object.assign(this.extras, { [id]: decodeExtra(id, this.state[EXTRA + i]!) }));
      this.hostTempo = this.state[HOST_TEMPO] === 1;
      this.sidechain = this.state[SIDECHAIN] === 1;
      this.events?.extras();
    }
    if (!settings) return;
    // the picture that follows is made with these
    if (this.asked) this.asked.params = this.params;
    this.events?.params(this.params);
  }

  get params(): EchoParams {
    return decodeParams(this.state);
  }

  setExtra<K extends keyof Extras>(id: K, value: Extras[K]): void {
    this.extras[id] = value;
    const index = EXTRA + EXTRAS.indexOf(id);
    const number = encodeExtra(id, value);
    this.state[index] = number;
    this.send({ type: 'set', index, value: number });
    this.events?.extras();
  }
  catch(down: boolean): void {
    this.send({ type: 'catch', down });
  }
  /** The window takes these proportions. */
  shape(width: number, height: number): void {
    this.send({ type: 'shape', width, height });
  }
  keep(session: string): void {
    if (session === this.session) return;
    this.session = session;
    this.send({ type: 'session', value: session });
  }

  // ---------------------------------------------------------------- what was caught

  private async load(t: NonNullable<FromHost['take']>): Promise<void> {
    const mine = ++this.asking;
    const all = new Float32Array(await (await fetch(`take/${t.id}`)).arrayBuffer());
    const frames = all.length / t.channels;
    // another one may have come meanwhile
    if (mine !== this.asking) return;
    const audio: Audio = { sampleRate: t.sampleRate, channels: Array.from({ length: t.channels }, (_, c) => all.slice(c * frames, (c + 1) * frames)) };
    this.take = { id: t.id, audio };
    this.place = t.place ? { from: t.place[0], bar: t.place[1], beat: t.place[2], perBeat: t.place[3] } : null;
    this.events?.take(audio, t.name, { start: t.start, end: t.end });
  }

  // ---------------------------------------------------------------- the renderer's part

  setSource(): void {
    if (this.playing) this.stop();
    this.program = null;
  }

  render(selection: Fragment, params: EchoParams): void {
    if (!this.take) return;
    this.busy = true;
    this.asked = { selection, params };
    const next = encodeParams(params);
    const set: [number, number][] = [];
    next.forEach((v, i) => {
      // a melody or a volume of one's own only counts, and is only written, while it is in use
      const used = i < MELODY || i >= STEPS || (i < LEVELS ? params.pattern === 'custom' : params.volume === 'draw');
      if (v !== this.state[i] && used) set.push([i, (this.state[i] = v)]);
    });
    this.send({ type: 'render', serial: ++this.serial, take: this.take.id, start: selection.start, end: selection.end, set });
  }

  private draw(m: NonNullable<FromHost['picture']>): void {
    if (!this.take || m.take !== this.take.id || !this.asked) return;
    const { audio } = this.take;
    const { start, end } = this.asked.selection;
    // made from an older selection: the right one is on its way
    if (m.start !== start || m.end !== end) return;
    if (m.serial >= this.serial) this.busy = false;
    const tuning = { note: m.note, song: decodeKey(m.song) };
    const plan = planCascade(audio.channels[0]!.length, audio.sampleRate, { start, end }, this.asked.params, tuning);
    const shapes = Array.from({ length: m.shapes.length / SHAPE_BINS }, (_, i) => Float32Array.from(m.shapes.slice(i * SHAPE_BINS, (i + 1) * SHAPE_BINS), (v) => v / 1000));
    if (shapes.length !== plan.reps.length + 1) return;
    // only told apart by which one it is: the sound stays on the other side
    this.program = { sampleRate: audio.sampleRate, total: plan.total, dry: plan.dry, duck: plan.duck, dryGain: 1, wetGain: 1, wetAt: plan.wetStart, wet: [new Float32Array(0), new Float32Array(0)] };
    this.onRender({ type: 'rendered', id: m.serial, plan, program: this.program, method: RESOLVED[m.method]!, tuning, shapes });
  }

  export(): Promise<never> {
    return Promise.reject(new Error('The host does the exporting here.'));
  }

  /** The host knows it better. */
  tempo(): Promise<null> {
    return Promise.resolve(null);
  }

  // ---------------------------------------------------------------- the player's part

  async play(program: Program, from: number, loop: Loop | null): Promise<void> {
    const piece = program.dry[0]!;
    this.position = from;
    this.send({ type: 'play', cascade: program === this.program, src: piece.src, length: piece.length, fade: piece.fadeIn, from: Math.round(from), loopStart: loop?.start ?? 0, loopEnd: loop?.end ?? 0 });
  }
  update(_: Program, loop: Loop | null): void {
    this.send({ type: 'update', cascade: true, loopStart: loop?.start ?? 0, loopEnd: loop?.end ?? 0 });
  }
  setLoop(loop: Loop | null): void {
    this.send({ type: 'loop', loopStart: loop?.start ?? 0, loopEnd: loop?.end ?? 0 });
  }
  stop(): void {
    this.send({ type: 'stop' });
  }
  get gain(): number {
    return this.volume;
  }
  set gain(v: number) {
    this.volume = v;
    this.send({ type: 'monitor', value: v });
  }
}
