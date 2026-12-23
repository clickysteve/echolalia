/** The four windows of controls under the picture: PITCH, TIME, SHAPE and OUT LOUD. */
import type { App } from '../app/app';
import { CHARACTER_IDS, clamp, DIVISIONS, homeOffset, keyName, MAX_REPEATS, NOTE_NAMES, noteName, NUMERIC, RHYTHMS, SCALES, snapToScale, type EchoParams, type NumericId, type NumericParam } from '../engine';
import { label } from './dom';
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

const SCALE_NAMES: Record<keyof typeof SCALES, string> = { chromatic: 'EXACT SEMITONES', major: 'MAJOR SCALE', minor: 'MINOR SCALE', majorPentatonic: 'MAJOR PENTATONIC', minorPentatonic: 'MINOR PENTATONIC', blues: 'BLUES SCALE', harmonicMinor: 'HARMONIC MINOR', majorChord: 'MAJOR CHORD', minorChord: 'MINOR CHORD', seventhChord: 'SEVENTH CHORD' };
const RHYTHM_NAMES: Record<keyof typeof RHYTHMS, string> = { straight: 'STRAIGHT', gallop: 'GALLOP', tresillo: 'TRESILLO', cinquillo: 'CINQUILLO', clave: 'SON CLAVE', charleston: 'CHARLESTON', skip: 'SKIP' };
const CHARACTER_NAMES: Record<(typeof CHARACTER_IDS)[number], string> = { clean: 'CLEAN', '12bit': '12-BIT', bitcrush: 'BITCRUSH', rate: 'RATE REDUCE', drive: 'DRIVE', cassette: 'CASSETTE', vinyl: 'VINYL', radio: 'AM RADIO' };

export class PitchPanel extends Panel {
  constructor(screen: HTMLElement, rect: Rect, app: App) {
    super(new MWindow(screen, { title: 'PITCH', role: 'pitch', x: rect[0], y: rect[1], w: rect[2], h: rect[3] }), app);
    this.choice('mode', 5, 5, 52, [
      ['tape', 'TAPE', 'Pitch and speed move together, like a tape machine: lower is longer and darker, higher is shorter and brighter. The one for drums.'],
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
    const interval = this.number('interval', [32, 46, 30, 15], 'Step', 'How many notes of the scale (or of the chord) from each repetition to the next. With EXACT SEMITONES, how many semitones. A run that gets two octaves away turns round. Drag up or down, or click and type.', 8);
    const scale = this.select('scale', [66, 46, 142, 15], 'Scale', 'Keeps generated notes in a scale, or makes an arpeggio of a chord. KEY, below, says where it starts. EXACT SEMITONES: no correction.', Object.entries(SCALE_NAMES).map(([value, l]) => ({ value, label: l })));
    const tools = [
      this.button([5, 46, 51, 15], 'FLIP', 'Turn the melody upside down.', () => this.edit((c) => c.map((v) => -v || 0))),
      this.button([56, 46, 51, 15], 'DICE', 'A random melody from the scale last chosen.', () => this.dice()),
      this.button([107, 46, 51, 15], 'ZERO', 'Every repetition back to the original pitch.', () => this.edit((c) => c.map(() => 0))),
      this.button([158, 46, 50, 15], 'IN KEY', 'Move every note that is outside the scale last chosen, in the KEY below, to the nearest one inside it.', () => this.inKey()),
    ];
    const mouth = this.label(5, 70, 'MOUTH');
    const formant = this.bar('formant', [40, 67, 168, 14], 'Mouth size held', 'STRETCH only. 100%: the same mouth sings every note. 0%: the mouth shrinks for high notes and grows for low ones, like tape without the change of speed.', { format: (v) => (v === 100 ? 'STAYS THE SAME' : v === 0 ? 'MOVES WITH PITCH' : `${v}% HELD`) });
    const keyLabel = this.label(5, 91, 'KEY');
    const keys = (): { value: string; label: string }[] => {
      const { note, song } = app.tuning;
      return [
        { value: 'song', label: note === null || !song ? 'SONG: NOT SURE' : `SONG: ${keyName(song)}` },
        { value: 'sung', label: note === null ? 'FROM THE FRAGMENT' : `FROM THE NOTE ${noteName(note)}` },
        ...NOTE_NAMES.map((n) => ({ value: n, label: `KEY OF ${n}` })),
      ];
    };
    const key = this.select('key', [32, 88, 96, 15], 'Key', 'Where the scale starts. SONG: ECHOLALIA listens for the key of the recording, so the notes fit it (not sure: the fragment itself). FROM THE NOTE: on the one that was sung. Or name the key.', keys());
    this.retune = () => {
      key.setOptions(keys());
      key.value = app.params.key;
    };
    this.select('harmony', [132, 88, 76, 15], 'Harmony', 'More voices on every repetition, in the scale.', [
      { value: 'none', label: 'ONE VOICE' },
      { value: 'third', label: '+ THIRD' },
      { value: 'fifth', label: '+ FIFTH' },
      { value: 'octave', label: '+ OCTAVE' },
      { value: 'triad', label: '+ TRIAD' },
    ]);
    this.updates.push(() => {
      const { mode, pattern, method: m } = app.params;
      const custom = pattern === 'custom';
      for (const e of [step, interval.el, scale.el]) e.classList.toggle('hidden', custom);
      for (const t of tools) t.el.classList.toggle('hidden', !custom);
      method.el.classList.toggle('off', mode === 'tape');
      for (const e of [mouth, formant.el]) e.classList.toggle('off', mode === 'tape' || m === 'grain');
      const exact = app.params.scale === 'chromatic';
      for (const e of [keyLabel, key.el]) e.classList.toggle('off', exact && !custom && app.params.harmony === 'none');
    });
  }

  /** What was heard in the recording may have changed: say so in the KEY menu. */
  retune: () => void = () => {};

  private edit(f: (custom: number[]) => number[]): void {
    this.app.set({ pattern: 'custom', custom: f(this.app.melody()) });
  }
  private inKey(): void {
    const { params, tuning } = this.app;
    // after EXACT SEMITONES: all seven notes of the key
    const scale = params.scale === 'chromatic' ? 'major' : params.scale;
    const home = homeOffset({ ...params, scale }, tuning);
    this.edit((c) => c.map((v) => snapToScale(v, scale, home)));
  }
  /** Small steps mostly, a leap now and then, and never the same note twice running. */
  private dice(): void {
    const { scale } = this.app.params;
    const home = homeOffset(this.app.params, this.app.tuning);
    let at = 0;
    this.edit((c) =>
      c.map(() => {
        const before = at;
        while (at === before) {
          const reach = Math.random() < 0.25 ? 9 : 4;
          at = snapToScale(clamp(before + Math.round((Math.random() * 2 - 1) * reach), -12, 12), scale, home);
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
    private readonly cb: { findTempo: (() => void) | null; hostTempo: () => boolean },
  ) {
    super(new MWindow(screen, { title: 'TIME', role: 'time', x: rect[0], y: rect[1], w: rect[2], h: rect[3] }), app);
    this.label(5, 9, 'REPEATS');
    this.number('repeats', [48, 5, 34, 15], 'Repeats', `How many repetitions, 1 to ${MAX_REPEATS}. Drag up or down, or click and type.`, 6);
    const [sync, free] = [
      this.button([97, 5, 52, 15], 'SYNC', 'Spacing in note lengths at a tempo.', () => app.set({ sync: true })),
      this.button([148, 5, 52, 15], 'FREE', 'Spacing in milliseconds.', () => app.set({ sync: false })),
    ];
    const bpmLabel = this.label(5, 28, 'BPM');
    const bpm = this.number('bpm', [26, 24, 34, 15], 'Tempo', 'Beats per minute. Drag, type, or tap it in.', 3);
    const find = this.button([92, 24, 32, 15], 'FIND', 'Listen to the recording and set its tempo. Best with drums.', () => cb.findTempo?.());
    const tap = this.button([63, 24, 30, 15], 'TAP', 'Tap four or more times in time with the recording. Key: T', () => this.tap());
    const division = this.select('division', [128, 24, 72, 15], 'Note length', 'The time from one repetition to the next. T: triplet. A dot: half as long again.', Object.keys(DIVISIONS).map((value) => ({ value, label: value.replace('T', ' TRIPLET').replace('.', ' DOTTED') })));
    const theirs = this.label(64, 28, 'FROM HOST');
    const msLabel = this.label(5, 28, 'EVERY');
    const ms = this.bar('ms', [48, 24, 152, 15], 'Spacing', 'The time from one repetition to the next.', { log: true });
    this.label(5, 47, 'RHYTHM');
    this.select('rhythm', [48, 43, 74, 15], 'Rhythm', 'Which steps the repetitions fall on. STRAIGHT: every one. TRESILLO: 3 + 3 + 2. SON CLAVE: 3 + 3 + 4 + 2 + 4. Try them on sixteenths.', Object.entries(RHYTHM_NAMES).map(([value, l]) => ({ value, label: l })));
    this.bar('swing', [126, 43, 74, 15], 'Swing', 'How late every second step comes. 67% is triplet swing.', { format: (v) => (v === 0 ? 'NO SWING' : `SWING ${v}%`) });
    this.label(5, 66, 'RUSH');
    this.bar('rush', [48, 62, 152, 14], 'Rush', 'Right: every gap is shorter than the last, so the cascade speeds up. Left: it slows down.', { origin: 0.5, format: (v) => (v === 0 ? 'STEADY' : v > 0 ? `${v}% FASTER EACH TIME` : `${-v}% SLOWER`) });
    this.label(5, 85, 'COUNT FROM');
    this.choice('anchor', 68, 81, 67, [
      ['start', 'ITS START', 'The first repetition comes one step after the fragment begins: the cascade keeps the rhythm of the syllable.'],
      ['end', 'ITS END', 'The first repetition comes when the fragment has finished.'],
    ]);
    const note = this.label(5, 102, '');
    note.classList.add('tiny');
    this.updates.push(() => {
      const on = app.params.sync;
      sync!.on = on;
      free!.on = !on;
      const host = cb.hostTempo();
      for (const e of [bpmLabel, bpm.el, division.el]) e.classList.toggle('hidden', !on);
      tap.el.classList.toggle('hidden', !on || host);
      find.el.classList.toggle('hidden', !on || host || !cb.findTempo);
      theirs.classList.toggle('hidden', !on || !host);
      bpm.el.classList.toggle('off', host);
      for (const e of [msLabel, ms.el]) e.classList.toggle('hidden', on);
      const step = on ? (60000 / app.params.bpm) * DIVISIONS[app.params.division] : app.params.ms;
      note.textContent = on ? `= ${Math.round(step)} MS` : `= ${Math.round(60000 / step)} A MINUTE`;
    });
  }

  tap(): void {
    if (this.cb.hostTempo()) return;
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
    super(new MWindow(screen, { title: 'SHAPE', role: 'shape', x: rect[0], y: rect[1], w: rect[2], h: rect[3] }), app);
    this.label(5, 8, 'VOLUME');
    const amount = this.bar('decay', [46, 5, 84, 14], 'Volume change', 'How much the level changes from one repetition to the next, or how strong the accents are.', { format: (v) => (v === 0 ? 'NO CHANGE' : app.params.volume === 'accent' ? `${v}%` : `${v}% EACH`) });
    this.select('volume', [133, 5, 73, 14], 'Volume shape', 'FADES: quieter each time. GROWS: louder each time. SWELLS: up and then down. DIPS: down and then up. ACCENTS: strong beats and weak ones. DRAWN: your own, dragged in ECHO.', [
      { value: 'fade', label: 'FADES' },
      { value: 'grow', label: 'GROWS' },
      { value: 'swell', label: 'SWELLS' },
      { value: 'dip', label: 'DIPS' },
      { value: 'accent', label: 'ACCENTS' },
      { value: 'draw', label: 'DRAWN' },
    ]);
    this.updates.push(() => amount.el.classList.toggle('off', app.params.volume === 'draw'));
    this.label(5, 25, 'SPREAD');
    this.bar('spread', [46, 22, 84, 14], 'Stereo spread', 'How far the repetitions move from the centre.');
    this.select('spreadShape', [133, 22, 73, 14], 'Spread shape', 'PING-PONG: left, right, left. SWEEP: across from left to right. WIDEN: further out each time.', [
      { value: 'pingpong', label: 'PING-PONG' },
      { value: 'sweep', label: 'SWEEP' },
      { value: 'widen', label: 'WIDEN' },
    ]);
    this.label(5, 42, 'ATTACK');
    this.bar('attack', [46, 39, 160, 14], 'Attack', 'Fade-in of each repetition. Short keeps the edge (1 ms for drums); long hides the cut.', { log: true });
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
    this.label(5, 97, 'HUMAN');
    this.bar('human', [46, 94, 160, 14], 'Human', 'A little unevenness of time, level and pitch, as if somebody were doing it. The same every time you play it.', { format: (v) => (v === 0 ? 'MACHINE' : `${v}% LOOSE`) });
  }
}

export class OutPanel extends Panel {
  private readonly play: Button;
  private readonly loop: Button;
  private readonly mouth: Mouth;
  constructor(screen: HTMLElement, rect: Rect, app: App, cb: { exportDialog: (() => void) | null }) {
    super(new MWindow(screen, { title: 'OUT LOUD', role: 'out', x: rect[0], y: rect[1], w: rect[2], h: rect[3] }), app);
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
