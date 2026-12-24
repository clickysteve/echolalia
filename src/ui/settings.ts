/**
 * What every setting is called, what it does and what it can be, for whichever look shows it.
 * The words are here once; each look only decides where they go.
 */
import type { App } from '../app/app';
import { CHARACTER_IDS, clamp, DIVISIONS, homeOffset, keyName, MAX_REPEATS, NOTE_NAMES, noteName, NUMERIC, RHYTHMS, SCALES, snapToScale, type EchoParams, type NumericId, type NumericParam } from '../engine';

/** The settings that are one of a few named values (`stepIn` only says how old settings count). */
export type ChoiceId = Exclude<{ [K in keyof EchoParams]: EchoParams[K] extends string ? K : never }[keyof EchoParams], 'stepIn'>;

export interface Option {
  value: string;
  label: string;
  tip?: string;
}
export interface Choice {
  name: string;
  tip: string;
  options: Option[];
}

const SCALE_NAMES: Record<keyof typeof SCALES, string> = { chromatic: 'EXACT SEMITONES', major: 'MAJOR SCALE', minor: 'MINOR SCALE', majorPentatonic: 'MAJOR PENTATONIC', minorPentatonic: 'MINOR PENTATONIC', blues: 'BLUES SCALE', harmonicMinor: 'HARMONIC MINOR', majorChord: 'MAJOR CHORD', minorChord: 'MINOR CHORD', seventhChord: 'SEVENTH CHORD' };
const RHYTHM_NAMES: Record<keyof typeof RHYTHMS, string> = { straight: 'STRAIGHT', gallop: 'GALLOP', tresillo: 'TRESILLO', cinquillo: 'CINQUILLO', clave: 'SON CLAVE', charleston: 'CHARLESTON', skip: 'SKIP' };
const CHARACTER_NAMES: Record<(typeof CHARACTER_IDS)[number], string> = { clean: 'CLEAN', '12bit': '12-BIT', bitcrush: 'BITCRUSH', rate: 'RATE REDUCE', drive: 'DRIVE', cassette: 'CASSETTE', vinyl: 'VINYL', radio: 'AM RADIO' };

const named = (names: Record<string, string>): Option[] => Object.entries(names).map(([value, label]) => ({ value, label }));

/** What was heard in the recording is part of the choice. */
export function keyOptions(app: App): Option[] {
  const { note, song } = app.tuning;
  return [
    { value: 'song', label: note === null || !song ? 'SONG: NOT SURE' : `SONG: ${keyName(song)}` },
    { value: 'sung', label: note === null ? 'FROM THE FRAGMENT' : `FROM THE NOTE ${noteName(note)}` },
    ...NOTE_NAMES.map((n) => ({ value: n, label: `KEY OF ${n}` })),
  ];
}
/** With exact semitones and one voice, the key has nothing to say. */
export const keyMatters = ({ scale, pattern, harmony }: EchoParams): boolean => scale !== 'chromatic' || pattern === 'custom' || harmony !== 'none';

export const CHOICES: Record<ChoiceId, Choice> = {
  mode: {
    name: 'Tape or stretch',
    tip: 'TAPE: pitch and speed move together. STRETCH: pitch moves alone.',
    options: [
      { value: 'tape', label: 'TAPE', tip: 'Pitch and speed move together, like a tape machine: lower is longer and darker, higher is shorter and brighter. The one for drums.' },
      { value: 'stretch', label: 'STRETCH', tip: 'Pitch moves alone: every repetition stays as long as the fragment.' },
    ],
  },
  method: {
    name: 'Stretch method',
    tip: 'How STRETCH works. AUTO listens to the fragment and chooses VOICE (one voice or instrument: cleanest) or CHORD (several notes at once). GRAIN is rough on purpose: it buzzes and flutters.',
    options: [
      { value: 'auto', label: 'AUTO' },
      { value: 'voice', label: 'VOICE' },
      { value: 'chord', label: 'CHORD' },
      { value: 'grain', label: 'GRAIN' },
    ],
  },
  pattern: {
    name: 'Pattern',
    tip: 'Which way the melody goes. CUSTOM is your own: draw it.',
    options: [
      { value: 'down', label: 'DOWN', tip: 'Each repetition is lower than the last.' },
      { value: 'up', label: 'UP', tip: 'Each repetition is higher than the last.' },
      { value: 'alternate', label: 'ALTERNATE', tip: 'Above, below, above, below, moving further out.' },
      { value: 'custom', label: 'CUSTOM', tip: 'Your own melody: draw it. Starts from the pattern you were on.' },
    ],
  },
  scale: { name: 'Scale', tip: 'Keeps generated notes in a scale, or makes an arpeggio of a chord. KEY says where it starts. EXACT SEMITONES: no correction.', options: named(SCALE_NAMES) },
  // its options depend on the recording: see keyOptions
  key: { name: 'Key', tip: 'Where the scale starts. SONG: ECHOLALIA listens for the key of the recording, so the notes fit it (not sure: the fragment itself). FROM THE NOTE: on the one that was sung. Or name the key.', options: [] },
  harmony: {
    name: 'Harmony',
    tip: 'More voices on every repetition, in the scale.',
    options: named({ none: 'ONE VOICE', third: '+ THIRD', fifth: '+ FIFTH', octave: '+ OCTAVE', triad: '+ TRIAD' }),
  },
  rhythm: { name: 'Rhythm', tip: 'Which steps the repetitions fall on. STRAIGHT: every one. TRESILLO: 3 + 3 + 2. SON CLAVE: 3 + 3 + 4 + 2 + 4. Try them on sixteenths.', options: named(RHYTHM_NAMES) },
  volume: {
    name: 'Volume shape',
    tip: 'FADES: quieter each time. GROWS: louder each time. SWELLS: up and then down. DIPS: down and then up. ACCENTS: strong beats and weak ones. DRAWN: your own; choose DRAW VOLUME and drag the repetitions.',
    options: named({ fade: 'FADES', grow: 'GROWS', swell: 'SWELLS', dip: 'DIPS', accent: 'ACCENTS', draw: 'DRAWN' }),
  },
  division: { name: 'Note length', tip: 'The time from one repetition to the next. T: triplet. A dot: half as long again.', options: Object.keys(DIVISIONS).map((value) => ({ value, label: value.replace('T', ' TRIPLET').replace('.', ' DOTTED') })) },
  anchor: {
    name: 'Count from',
    tip: 'Where the first gap is measured from.',
    options: [
      { value: 'start', label: 'ITS START', tip: 'The first repetition comes one step after the fragment begins: the cascade keeps the rhythm of the syllable.' },
      { value: 'end', label: 'ITS END', tip: 'The first repetition comes when the fragment has finished.' },
    ],
  },
  spreadShape: {
    name: 'Spread shape',
    tip: 'PING-PONG: left, right, left. SWEEP: across from left to right. WIDEN: further out each time.',
    options: [
      { value: 'pingpong', label: 'PING-PONG' },
      { value: 'sweep', label: 'SWEEP' },
      { value: 'widen', label: 'WIDEN' },
    ],
  },
  tails: {
    name: 'Tails',
    tip: 'RING: repetitions overlap. CUT: each one stops when the next one starts.',
    options: [
      { value: 'ring', label: 'RING', tip: 'Repetitions overlap each other.' },
      { value: 'cut', label: 'CUT', tip: 'Each repetition stops when the next one starts.' },
    ],
  },
  reverse: {
    name: 'Reverse',
    tip: 'Play repetitions backwards.',
    options: [
      { value: 'off', label: 'FORWARDS' },
      { value: 'alternate', label: 'ODD ONES BACK' },
      { value: 'all', label: 'BACKWARDS' },
    ],
  },
  original: {
    name: 'The original under the cascade',
    tip: 'What the recording does while the cascade plays. GOES ON: nothing changes. DUCKS: quieter. STOPS: silent until the cascade is over.',
    options: [
      { value: 'mix', label: 'GOES ON' },
      { value: 'duck', label: 'DUCKS' },
      { value: 'cut', label: 'STOPS' },
      { value: 'insert', label: 'WAITS' },
    ],
  },
  character: { name: 'Character', tip: 'A finish for the repetitions only: leave it clean, or age it, crush it, or put it down a telephone.', options: CHARACTER_IDS.map((value) => ({ value, label: CHARACTER_NAMES[value] })) },
};
/** The original can only wait for the cascade where nothing else is running. */
export const originalChoice = (waits: boolean): Choice => {
  const c = CHOICES.original;
  return waits ? { ...c, tip: `${c.tip} WAITS: the recording pauses and carries on after it.` } : { ...c, options: c.options.filter((o) => o.value !== 'insert') };
};

export interface Amount {
  name: string;
  /** what is written next to it where there is little room */
  label: string;
  tip: string;
  /** short times get as much room as long ones */
  log?: boolean;
  /** where nothing happens, for the ones that go both ways (0..1) */
  origin?: number;
  /** in few words */
  short: (v: number) => string;
}
const percent = (v: number): string => `${Math.round(v)}%`;
const millis = (v: number): string => `${v} ms`;
const plain = (v: number): string => String(Math.round(v * 10) / 10);

export const AMOUNTS: Record<NumericId, Amount> = {
  repeats: { name: 'Repeats', label: 'REPEATS', tip: `How many repetitions, 1 to ${MAX_REPEATS}.`, short: plain },
  bpm: { name: 'Tempo', label: 'BPM', tip: 'Beats per minute. Drag, type, or tap it in.', short: plain },
  ms: { name: 'Spacing', label: 'EVERY', tip: 'The time from one repetition to the next.', log: true, short: millis },
  swing: { name: 'Swing', label: 'SWING', tip: 'How late every second step comes. 67% is triplet swing.', short: (v) => (v === 0 ? 'none' : percent(v)) },
  human: { name: 'Human', label: 'HUMAN', tip: 'A little unevenness of time, level and pitch, as if somebody were doing it. The same every time you play it.', short: (v) => (v === 0 ? 'machine' : `${v}% loose`) },
  rush: { name: 'Rush', label: 'RUSH', tip: 'Right: every gap is shorter than the last, so the cascade speeds up. Left: it slows down.', origin: 0.5, short: (v) => (v === 0 ? 'steady' : `${v > 0 ? '+' : '−'}${Math.abs(v)}%`) },
  interval: { name: 'Step', label: 'STEP', tip: 'How many notes of the scale (or of the chord) from each repetition to the next. With EXACT SEMITONES, how many semitones. A run that gets two octaves away turns round.', short: plain },
  formant: { name: 'Mouth size held', label: 'MOUTH', tip: 'STRETCH only. 100%: the same mouth sings every note. 0%: the mouth shrinks for high notes and grows for low ones, like tape without the change of speed.', short: (v) => `${v}% held` },
  decay: { name: 'Volume change', label: 'VOLUME', tip: 'How much the level changes from one repetition to the next, or how strong the accents are.', short: (v) => (v === 0 ? 'no change' : percent(v)) },
  spread: { name: 'Stereo spread', label: 'SPREAD', tip: 'How far the repetitions move from the centre.', short: percent },
  attack: { name: 'Attack', label: 'ATTACK', tip: 'Fade-in of each repetition. Short keeps the edge (1 ms for drums); long hides the cut.', log: true, short: millis },
  release: { name: 'Release', label: 'RELEASE', tip: 'Fade-out of each repetition.', log: true, short: millis },
  mix: { name: 'Dry / wet mix', label: 'MIX', tip: 'Left: only the original. Middle: both at full level. Right: only the repetitions.', origin: 0.5, short: (v) => (v === 50 ? 'both' : v === 0 ? 'word' : v === 100 ? 'echo' : v < 50 ? `echo ${v * 2}%` : `word ${(100 - v) * 2}%`) },
};

/** A setting as a position from 0 to 1, and back. */
export function travel(id: NumericId): { p: NumericParam; to: (v: number) => number; from: (t: number) => number; parse: (text: string) => number | null } {
  const p: NumericParam = NUMERIC[id];
  const { log } = AMOUNTS[id];
  const to = (v: number): number => (log ? Math.log(v / p.min) / Math.log(p.max / p.min) : (v - p.min) / (p.max - p.min));
  return {
    p,
    to,
    from: (t) => {
      const v = log ? p.min * (p.max / p.min) ** t : p.min + t * (p.max - p.min);
      return log && v < 20 ? Math.round(v * 10) / 10 : Math.round(v);
    },
    parse: (text) => {
      const v = Number(text);
      return Number.isFinite(v) ? to(clamp(v, p.min, p.max)) : null;
    },
  };
}

// ------------------------------------------------------------------ what can be done to a melody

const edit = (app: App, f: (custom: number[]) => number[]): void => app.set({ pattern: 'custom', custom: f(app.melody()) });

function inKey(app: App): void {
  const { params, tuning } = app;
  // after EXACT SEMITONES: all seven notes of the key
  const scale = params.scale === 'chromatic' ? 'major' : params.scale;
  const home = homeOffset({ ...params, scale }, tuning);
  edit(app, (c) => c.map((v) => snapToScale(v, scale, home)));
}
/** Small steps mostly, a leap now and then, and never the same note twice running. */
function dice(app: App): void {
  const { scale } = app.params;
  const home = homeOffset(app.params, app.tuning);
  let at = 0;
  edit(app, (c) =>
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

export const MELODY_TOOLS: { id: 'flip' | 'dice' | 'zero' | 'key'; label: string; tip: string; run: (app: App) => void }[] = [
  { id: 'flip', label: 'FLIP', tip: 'Turn the melody upside down.', run: (app) => edit(app, (c) => c.map((v) => -v || 0)) },
  { id: 'dice', label: 'DICE', tip: 'A random melody from the scale last chosen.', run: dice },
  { id: 'zero', label: 'ZERO', tip: 'Every repetition back to the original pitch.', run: (app) => edit(app, (c) => c.map(() => 0)) },
  { id: 'key', label: 'IN KEY', tip: 'Move every note that is outside the scale last chosen, in the KEY, to the nearest one inside it.', run: inKey },
];

/** Tap four or more times and it is the tempo. */
export class Tapper {
  private taps: number[] = [];
  constructor(
    private readonly app: App,
    /** somebody else sets the tempo (the host of the plugin) */
    readonly hostTempo: () => boolean,
  ) {}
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

/** How the cascade was made and how long it is, or that it is still being made. */
export class Facts {
  private idleAt = 0;
  constructor(private readonly app: App) {}
  get text(): string {
    const { app } = this;
    if (!app.busy) this.idleAt = performance.now();
    else if (performance.now() - this.idleAt > 300) return 'WORKING IT OUT…';
    const r = app.rendered;
    if (!r) return '';
    const { plan } = r;
    const over = (plan.wetEnd - app.frames) / plan.sampleRate;
    const how = { tape: 'TAPE', voice: 'STRETCH: VOICE', chord: 'STRETCH: CHORD', grain: 'STRETCH: GRAIN' }[r.method];
    return [how, `${((plan.wetEnd - plan.wetStart) / plan.sampleRate).toFixed(2)} S`, ...(plan.dry.length === 1 && over > 0.005 ? [`${over.toFixed(2)} S PAST THE END`] : [])].join(' · ');
  }
}
