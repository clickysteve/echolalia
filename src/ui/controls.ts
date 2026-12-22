/** The four windows of controls under the picture: PITCH, TIME, SHAPE and OUT LOUD. */
import type { App } from '../app/app';
import { CHARACTER_IDS, clamp, DIVISIONS, isMinor, KEYS, MAX_REPEATS, noteName, NUMERIC, SCALES, scaleNotes, scaleOf, snapToNotes, toCustom, type EchoParams, type NumericId, type NumericParam } from '../engine';
import { label, setTip } from './dom';
import { GemSelect } from './gemSelect';
import { Mouth } from './mouth';
import { Button, MWindow, NumBox, RangeBar } from './widgets';

type Rect = [number, number, number, number];

/** The settings that are one of a few named values. */
type ChoiceId = { [K in keyof EchoParams]: EchoParams[K] extends string ? K : never }[keyof EchoParams];

/** Things on the panels that follow the parameters. */
class Panel {
  protected updates: (() => void)[] = [];
  constructor(
    readonly win: MWindow,
    protected app: App,
  ) {}
  update(): void {
    for (const u of this.updates) u();
  }

  /** A row of buttons, one of them on. */
  protected choice<K extends ChoiceId>(id: K, x: number, y: number, w: number, options: [EchoParams[K], string, string][]): void {
    options.forEach(([value, text, tip], i) => {
      const b = new Button(this.win.body, [x + i * (w - 1), y, w, 15], text, { tip, cls: 'small', onPress: () => this.app.set({ [id]: value }) });
      this.updates.push(() => (b.on = this.app.params[id] === value));
    });
  }

  protected select<K extends ChoiceId>(id: K, rect: Rect, name: string, tip: string, options: { value: string; label: string }[]): GemSelect {
    const s = new GemSelect(this.win.body, rect, { label: name, tip, options, onChange: (value) => this.app.set({ [id]: value }) });
    this.updates.push(() => (s.value = this.app.params[id] as string));
    return s;
  }

  /** A bar for a continuous setting; `log` gives short times as much room as long ones. */
  protected bar(id: NumericId, rect: Rect, name: string, tip: string, o: { log?: boolean; format?: (v: number) => string; origin?: number } = {}): RangeBar {
    const p: NumericParam = NUMERIC[id];
    const toBar = (v: number): number => (o.log ? Math.log(v / p.min) / Math.log(p.max / p.min) : (v - p.min) / (p.max - p.min));
    const fromBar = (t: number): number => (o.log ? p.min * (p.max / p.min) ** t : p.min + t * (p.max - p.min));
    const tidy = (v: number): number => (o.log && v < 20 ? Math.round(v * 10) / 10 : Math.round(v));
    const get = (): number => this.app.params[id];
    const bar = new RangeBar(this.win.body, rect, {
      label: name,
      tip,
      get: () => toBar(get()),
      set: (t) => this.app.set({ [id]: tidy(fromBar(t)) }),
      format: () => (o.format ? o.format(get()) : `${Math.round(get() * 10) / 10}${p.unit === '%' ? '%' : ' ' + p.unit}`),
      editText: () => String(get()),
      parse: (text) => {
        const v = Number(text);
        return Number.isFinite(v) ? toBar(clamp(v, p.min, p.max)) : null;
      },
      ...(o.origin === undefined ? {} : { origin: o.origin }),
    });
    this.updates.push(() => bar.update());
    return bar;
  }

  protected number(id: NumericId, rect: Rect, name: string, tip: string, pxPerUnit = 3): NumBox {
    const p = NUMERIC[id];
    const n = new NumBox(this.win.body, rect, { label: name, tip, min: p.min, max: p.max, pxPerUnit, get: () => this.app.params[id], set: (v) => this.app.set({ [id]: v }), format: (v) => String(Math.round(v * 10) / 10) });
    this.updates.push(() => n.update());
    return n;
  }

  protected button(rect: Rect, text: string, tip: string, onPress: () => void, cls = 'small'): Button {
    return new Button(this.win.body, rect, text, { tip, cls, onPress });
  }
  protected label(x: number, y: number, text: string): HTMLDivElement {
    return label(this.win.body, x, y, text);
  }
}

const SCALE_NAMES: Record<keyof typeof SCALES, string> = { chromatic: 'EXACT SEMITONES', major: 'MAJOR SCALE', minor: 'MINOR SCALE', majorPentatonic: 'MAJOR PENTATONIC', minorPentatonic: 'MINOR PENTATONIC' };

const CHARACTER_NAMES: Record<(typeof CHARACTER_IDS)[number], string> = { clean: 'CLEAN', '12bit': '12-BIT', bitcrush: 'BITCRUSH', rate: 'RATE REDUCE', drive: 'DRIVE', cassette: 'CASSETTE', vinyl: 'VINYL', radio: 'AM RADIO' };

const keyName = (key: EchoParams['key']): string => (key === 'sung' ? 'NOT SET' : `${key.replace('m', '')} ${isMinor(key) ? 'MINOR' : 'MAJOR'}`);
/** With a key set, the key says major or minor: only the choice of how many notes is left. */
const scaleOptions = (key: EchoParams['key']): { value: string; label: string }[] =>
  (Object.entries(SCALE_NAMES) as [keyof typeof SCALES, string][])
    .filter(([value]) => scaleOf({ scale: value, key }) === value)
    .map(([value, text]) => ({ value, label: key === 'sung' || value === 'chromatic' ? text : `${keyName(key)}${value.endsWith('Pentatonic') ? ' PENTATONIC' : ''}` }));

export class PitchPanel extends Panel {
  constructor(screen: HTMLElement, rect: Rect, app: App) {
    super(new MWindow(screen, { title: 'PITCH', x: rect[0], y: rect[1], w: rect[2], h: rect[3] }), app);
    this.choice('mode', 5, 5, 52, [
      ['tape', 'TAPE', 'Pitch and speed move together, like a tape machine: lower is longer and darker, higher is shorter and brighter.'],
      ['stretch', 'STRETCH', 'Pitch moves alone: every repetition stays as long as the fragment.'],
    ]);
    const method = this.select('method', [112, 5, 96, 15], 'Stretch method', 'How STRETCH works. AUTO listens to the fragment and chooses VOICE (one voice or instrument: cleanest) or CHORD (several notes at once). GRAIN is rough on purpose: it buzzes and flutters.', [
      { value: 'auto', label: 'AUTO' },
      { value: 'voice', label: 'VOICE' },
      { value: 'chord', label: 'CHORD' },
      { value: 'grain', label: 'GRAIN' },
    ]);
    this.choice('pattern', 5, 26, 51, [
      ['down', 'DOWN', 'Each repetition is lower than the last.'],
      ['up', 'UP', 'Each repetition is higher than the last.'],
      ['alternate', 'ALTERNATE', 'Above, below, above, below, moving further out.'],
      ['custom', 'CUSTOM', 'Your own melody: draw it in ECHO above. Starts from the pattern you were on.'],
    ]);
    const step = this.label(5, 49, 'STEP');
    const interval = this.number('interval', [32, 46, 30, 15], 'Step', 'How far from each repetition to the next: in notes of the scale, or in semitones with EXACT SEMITONES. Drag up or down, or click and type. A run that gets two octaves away turns round.', 8);
    const scale = this.select('scale', [66, 46, 142, 15], 'Scale', 'The notes that DOWN, UP, ALTERNATE and DICE walk through. Without a KEY the scale is built on the note of the fragment. EXACT SEMITONES: no scale.', scaleOptions('sung'));
    const inKey = this.button([158, 46, 50, 15], 'IN KEY', 'Move every note that is outside the key to the nearest one inside it. Without a KEY: the scale last chosen, on the note of the fragment.', () => this.edit((c) => c.map((v) => snapToNotes(v, this.notes()))));
    const tools = [
      this.button([5, 46, 51, 15], 'FLIP', 'Turn the melody upside down.', () => this.edit((c) => c.map((v) => -v || 0))),
      this.button([56, 46, 51, 15], 'DICE', 'A random melody from the scale last chosen.', () => this.dice()),
      this.button([107, 46, 51, 15], 'ZERO', 'Every repetition back to the original pitch.', () => this.edit((c) => c.map(() => 0))),
      inKey,
    ];
    const mouth = this.label(5, 70, 'MOUTH');
    const formant = this.bar('formant', [40, 67, 168, 14], 'Mouth size held', 'STRETCH only. 100%: the same mouth sings every note. 0%: the mouth shrinks for high notes and grows for low ones, like tape without the change of speed.', { format: (v) => (v === 100 ? 'STAYS THE SAME' : v === 0 ? 'MOVES WITH PITCH' : `${v}% HELD`) });
    this.label(5, 91, 'KEY');
    this.select('key', [40, 88, 84, 15], 'Key of the song', 'The key of the song, so that the cascade stays in it whichever note was sung. It belongs to the recording: presets do not change it. NOT SET: the fragment counts as the first note of the scale.', KEYS.map((value) => ({ value, label: keyName(value) })));
    const note = this.label(129, 91, '');
    note.style.width = '80px';
    this.updates.push(() => {
      const { mode, pattern, method: m, key } = app.params;
      const custom = pattern === 'custom';
      for (const e of [step, interval.el, scale.el]) e.classList.toggle('hidden', custom);
      for (const t of tools) t.el.classList.toggle('hidden', !custom);
      method.el.classList.toggle('off', mode === 'tape');
      for (const e of [mouth, formant.el]) e.classList.toggle('off', mode === 'tape' || m === 'grain');
      scale.setOptions(scaleOptions(key));
      scale.value = scaleOf(app.params);
      inKey.disabled = !this.notes();
      note.textContent = !app.rendered ? '' : app.sung === null ? 'NO CLEAR NOTE' : `SUNG: ${noteName(Math.round(app.sung), key)}`;
      setTip(note, app.rendered && app.sung === null ? 'The fragment has no single clear pitch, so KEY cannot place it: the scale is built on the fragment itself.' : 'The note the fragment is on.');
    });
  }

  /** The notes to keep to, or null for all of them. A key means its whole scale, even after EXACT SEMITONES. */
  private notes(): number[] | null {
    const { params, sung } = this.app;
    if (params.key !== 'sung' && sung === null) return null;
    return scaleNotes(params.key !== 'sung' && params.scale === 'chromatic' ? { ...params, scale: 'major' } : params, sung);
  }
  private edit(f: (custom: number[]) => number[]): void {
    this.app.set({ pattern: 'custom', custom: f(toCustom(this.app.params, this.app.sung)) });
  }
  /** Small steps mostly, a leap now and then, and never the same note twice running. */
  private dice(): void {
    const notes = scaleNotes(this.app.params, this.app.sung);
    let at = 0;
    this.edit((c) =>
      c.map(() => {
        const before = at;
        while (at === before) {
          const reach = Math.random() < 0.25 ? 9 : 4;
          at = snapToNotes(clamp(before + Math.round((Math.random() * 2 - 1) * reach), -12, 12), notes);
        }
        return at;
      }),
    );
  }
}

export class TimePanel extends Panel {
  private taps: number[] = [];
  /** `hostTempo`: whether somebody else sets the tempo (the host of the plugin). */
  constructor(
    screen: HTMLElement,
    rect: Rect,
    app: App,
    private readonly hostTempo = (): boolean => false,
  ) {
    super(new MWindow(screen, { title: 'TIME', x: rect[0], y: rect[1], w: rect[2], h: rect[3] }), app);
    this.label(5, 9, 'REPEATS');
    this.number('repeats', [48, 5, 34, 15], 'Repeats', `How many repetitions, 1 to ${MAX_REPEATS}. Drag up or down, or click and type.`, 6);
    const [sync, free] = [
      this.button([97, 5, 52, 15], 'SYNC', 'Spacing in note lengths at a tempo.', () => app.set({ sync: true })),
      this.button([148, 5, 52, 15], 'FREE', 'Spacing in milliseconds.', () => app.set({ sync: false })),
    ];
    const bpmLabel = this.label(5, 30, 'BPM');
    const bpm = this.number('bpm', [48, 26, 34, 15], 'Tempo', 'Beats per minute. Drag, type, or tap it in.', 3);
    const tap = this.button([85, 26, 34, 15], 'TAP', 'Tap four or more times in time with the recording. Key: T', () => this.tap());
    const division = this.select('division', [132, 26, 68, 15], 'Note length', 'The time from one repetition to the next. T: triplet. A dot: half as long again.', Object.keys(DIVISIONS).map((value) => ({ value, label: value.replace('T', ' TRIPLET').replace('.', ' DOTTED') })));
    const theirs = this.label(86, 30, 'HOST');
    const msLabel = this.label(5, 30, 'EVERY');
    const ms = this.bar('ms', [48, 26, 152, 15], 'Spacing', 'The time from one repetition to the next.', { log: true });
    this.label(5, 51, 'RUSH');
    this.bar('rush', [48, 47, 152, 14], 'Rush', 'Right: every gap is shorter than the last, so the cascade speeds up. Left: it slows down.', { origin: 0.5, format: (v) => (v === 0 ? 'STEADY' : v > 0 ? `${v}% FASTER EACH TIME` : `${-v}% SLOWER`) });
    this.label(5, 71, 'COUNT FROM');
    this.choice('anchor', 68, 67, 67, [
      ['start', 'ITS START', 'The first repetition comes one step after the fragment begins: the cascade keeps the rhythm of the syllable.'],
      ['end', 'ITS END', 'The first repetition comes when the fragment has finished.'],
    ]);
    const note = this.label(5, 91, '');
    note.classList.add('tiny');
    this.updates.push(() => {
      const on = app.params.sync;
      sync!.on = on;
      free!.on = !on;
      const host = hostTempo();
      for (const e of [bpmLabel, bpm.el, division.el]) e.classList.toggle('hidden', !on);
      tap.el.classList.toggle('hidden', !on || host);
      theirs.classList.toggle('hidden', !on || !host);
      bpm.el.classList.toggle('off', host);
      for (const e of [msLabel, ms.el]) e.classList.toggle('hidden', on);
      const step = on ? (60000 / app.params.bpm) * DIVISIONS[app.params.division] : app.params.ms;
      note.textContent = on ? `= ${Math.round(step)} MS` : `= ${Math.round(60000 / step)} A MINUTE`;
    });
  }

  tap(): void {
    if (this.hostTempo()) return;
    const now = performance.now();
    if (now - (this.taps.at(-1) ?? 0) > 2500) this.taps = [];
    this.taps.push(now);
    this.taps = this.taps.slice(-9);
    const n = this.taps.length - 1;
    if (n >= 2) this.app.set({ sync: true, bpm: Math.round(600000 / ((now - this.taps[0]!) / n)) / 10 });
  }
}

export class ShapePanel extends Panel {
  constructor(screen: HTMLElement, rect: Rect, app: App) {
    super(new MWindow(screen, { title: 'SHAPE', x: rect[0], y: rect[1], w: rect[2], h: rect[3] }), app);
    this.label(5, 8, 'DECAY');
    this.bar('decay', [46, 5, 160, 14], 'Decay', 'How much quieter each repetition is than the one before.', { format: (v) => (v === 0 ? 'NONE' : `${v}% EACH TIME`) });
    this.label(5, 25, 'SPREAD');
    this.bar('spread', [46, 22, 84, 14], 'Stereo spread', 'How far the repetitions move from the centre.');
    this.select('spreadShape', [133, 22, 73, 14], 'Spread shape', 'PING-PONG: left, right, left. SWEEP: across from left to right. WIDEN: further out each time.', [
      { value: 'pingpong', label: 'PING-PONG' },
      { value: 'sweep', label: 'SWEEP' },
      { value: 'widen', label: 'WIDEN' },
    ]);
    this.label(5, 42, 'ATTACK');
    this.bar('attack', [46, 39, 160, 14], 'Attack', 'Fade-in of each repetition. Short keeps the edge; long hides the cut.', { log: true });
    this.label(5, 59, 'RELEASE');
    this.bar('release', [46, 56, 160, 14], 'Release', 'Fade-out of each repetition.', { log: true });
    this.label(5, 79, 'TAILS');
    this.choice('tails', 46, 75, 34, [
      ['ring', 'RING', 'Repetitions overlap each other.'],
      ['cut', 'CUT', 'Each repetition stops when the next one starts.'],
    ]);
    this.select('reverse', [120, 75, 86, 15], 'Reverse', 'Play repetitions backwards.', [
      { value: 'off', label: 'FORWARDS' },
      { value: 'alternate', label: 'ODD ONES BACK' },
      { value: 'all', label: 'BACKWARDS' },
    ]);
  }
}

export class OutPanel extends Panel {
  private readonly play: Button;
  private readonly loop: Button;
  private readonly mouth: Mouth;
  constructor(screen: HTMLElement, rect: Rect, app: App, cb: { exportDialog: (() => void) | null }) {
    super(new MWindow(screen, { title: 'OUT LOUD', x: rect[0], y: rect[1], w: rect[2], h: rect[3] }), app);
    this.play = this.button([5, 5, 92, 33], 'PLAY', 'Play. Key: Space', () => app.toggle(), 'bigbtn');
    const { exportDialog } = cb;
    // in the plugin the host exports, and the recording is a track that nothing can pause
    this.loop = this.button([101, 5, 62, exportDialog ? 16 : 33], 'LOOP', 'Round and round the cascade while you change things. Off: play the whole recording from the dotted line. Key: L', () => app.setLooping(!app.looping));
    if (exportDialog) this.button([101, 22, 62, 16], 'EXPORT…', 'Save the result as a WAV file. Key: E', exportDialog);
    this.mouth = new Mouth(this.win.body, 172, 5);
    this.label(5, 46, 'MIX');
    this.bar('mix', [36, 43, 186, 14], 'Dry / wet mix', 'Left: only the original. Middle: both at full level. Right: only the repetitions.', { origin: 0.5, format: (v) => (v === 50 ? 'BOTH' : v === 0 ? 'ORIGINAL ONLY' : v === 100 ? 'REPEATS ONLY' : v < 50 ? `REPEATS ${v * 2}%` : `ORIGINAL ${(100 - v) * 2}%`) });
    this.label(5, 63, 'UNDER');
    this.select('original', [36, 60, 72, 14], 'The original under the cascade', 'What the recording does while the cascade plays. GOES ON: nothing changes. DUCKS: quieter. STOPS: silent until the cascade is over.' + (exportDialog ? ' WAITS: the recording pauses and carries on after it.' : ''), [
      { value: 'mix', label: 'GOES ON' },
      { value: 'duck', label: 'DUCKS' },
      { value: 'cut', label: 'STOPS' },
      ...(exportDialog ? [{ value: 'insert', label: 'WAITS' }] : []),
    ]);
    this.select('character', [112, 60, 110, 14], 'Character', 'A finish for the repetitions only: leave it clean, or age it, crush it, or put it down a telephone.', CHARACTER_IDS.map((value) => ({ value, label: CHARACTER_NAMES[value] })));
    this.label(5, 80, 'LEVEL');
    const level = new RangeBar(this.win.body, [36, 77, 186, 14], { label: 'Monitor level', tip: exportDialog ? 'How loud you hear it. Does not change the export.' : 'How loud PLAY and HEAR IT are. Does not change the track.', get: () => app.live.gain, set: (v) => (app.live.gain = v), format: (v) => `${Math.round(v * 100)}%` });
    this.updates.push(() => level.update());
  }
  transport(): void {
    const on = this.app.live.playing && !this.app.auditioning;
    this.play.on = on;
    this.play.text = on ? 'STOP' : 'PLAY';
    this.loop.on = this.app.looping;
  }
  draw(): void {
    this.mouth.draw(this.app.live.playing ? this.app.live.level : 0);
  }
  repaint(): void {
    this.mouth.repaint();
  }
}
