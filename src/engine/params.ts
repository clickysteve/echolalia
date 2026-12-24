/**
 * Every setting of the effect, as one flat, serialisable object, plus a table describing the
 * continuous ones (range, unit, default). Flat primitives on purpose: a plugin or a MIDI map can
 * address each by id, and a preset is plain JSON. The engine has the same table (engine/src/params.cpp),
 * and test/engine.test.ts fails if the two ever disagree.
 */
export const MAX_REPEATS = 32;
/** Pitch limit either way, in semitones (tape at -24 is quarter speed). */
export const MAX_SEMITONES = 24;
export const MIN_FRAGMENT_SECONDS = 0.01;
export const MAX_FRAGMENT_SECONDS = 10;

/** Rhythmic divisions, in quarter-note beats. */
export const DIVISIONS = {
  '1/2': 2,
  '1/4.': 1.5,
  '1/4': 1,
  '1/4T': 2 / 3,
  '1/8.': 0.75,
  '1/8': 0.5,
  '1/8T': 1 / 3,
  '1/16.': 0.375,
  '1/16': 0.25,
  '1/16T': 1 / 6,
  '1/32': 0.125,
  '1/32T': 1 / 12,
  '1/64': 0.0625,
} as const;
export type Division = keyof typeof DIVISIONS;

/** Scales and chords the generated patterns can be snapped to (semitones above the home note: see KEY). */
export const SCALES = {
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  majorPentatonic: [0, 2, 4, 7, 9],
  minorPentatonic: [0, 3, 5, 7, 10],
  blues: [0, 3, 5, 6, 7, 10],
  harmonicMinor: [0, 2, 3, 5, 7, 8, 11],
  majorChord: [0, 4, 7],
  minorChord: [0, 3, 7],
  seventhChord: [0, 4, 7, 10],
} as const;
export type Scale = keyof typeof SCALES;
/** On these, UP and DOWN walk from chord tone to chord tone: an arpeggio. */
export const CHORDS: readonly Scale[] = ['majorChord', 'minorChord', 'seventhChord'];

/** Rhythms: the gaps between repetitions, in steps, round and round. */
export const RHYTHMS = {
  straight: [1],
  gallop: [2, 1, 1],
  tresillo: [3, 3, 2],
  cinquillo: [2, 1, 2, 1, 2],
  clave: [3, 3, 4, 2, 4],
  charleston: [3, 5],
  skip: [1, 1, 2],
} as const;
export type Rhythm = keyof typeof RHYTHMS;

/** What a repetition does: sounds, lets the note before it go on instead, or keeps quiet. */
export const STEPS = ['note', 'hold', 'rest'] as const;
export type Step = (typeof STEPS)[number];

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

/** CHARACTER: finishes for the repetitions, as Slop Factory Core has them. */
export const CHARACTER_IDS = ['clean', '12bit', 'bitcrush', 'rate', 'drive', 'cassette', 'vinyl', 'radio'] as const;

export const ENUMS = {
  /** what the first gap is measured from: the fragment's start (keeps the rhythm) or its end */
  anchor: ['start', 'end'],
  pattern: ['down', 'up', 'alternate', 'custom'],
  /** what `interval` counts: notes of the scale, or (as the first versions did) semitones, rounded to it */
  stepIn: ['notes', 'semitones'],
  mode: ['tape', 'stretch'],
  /** STRETCH algorithm; auto = voice when the fragment has a clear single pitch, else chord */
  method: ['auto', 'voice', 'chord', 'grain'],
  /** ring: repetitions overlap; cut: each one stops when the next begins */
  tails: ['ring', 'cut'],
  reverse: ['off', 'alternate', 'all'],
  spreadShape: ['pingpong', 'sweep', 'widen'],
  /** what the original does under the cascade */
  original: ['mix', 'duck', 'cut', 'insert'],
  /** where the scale starts: the fragment's own note, the key of the recording, or a named key */
  key: ['sung', 'song', ...NOTE_NAMES],
  /** a second (and third) voice on every repetition, in the scale */
  harmony: ['none', 'third', 'fifth', 'octave', 'triad'],
  /** how the level moves over the cascade; draw = `levels` */
  volume: ['fade', 'grow', 'swell', 'dip', 'accent', 'draw'],
} as const;
type Enum<K extends keyof typeof ENUMS> = (typeof ENUMS)[K][number];

export interface EchoParams {
  repeats: number;
  sync: boolean;
  bpm: number;
  division: Division;
  /** free spacing, ms */
  ms: number;
  /** each gap is this % shorter (+) or longer (-) than the last */
  rush: number;
  rhythm: Rhythm;
  /** MAX_REPEATS steps: which repetitions sound, are held over, or rest */
  steps: Step[];
  /** how late every second step comes: 0 = even, 67 = triplets, 100 = dotted */
  swing: number;
  /** 0..100: small, repeatable unevenness of time, level and pitch */
  human: number;
  anchor: Enum<'anchor'>;
  pattern: Enum<'pattern'>;
  /** from one repetition to the next, in `stepIn`; a chromatic scale's notes are semitones */
  interval: number;
  stepIn: Enum<'stepIn'>;
  scale: Scale;
  key: Enum<'key'>;
  harmony: Enum<'harmony'>;
  /** MAX_REPEATS semitone offsets, used when pattern is custom */
  custom: number[];
  mode: Enum<'mode'>;
  method: Enum<'method'>;
  /** STRETCH: 0 = formants move with the pitch, 100 = they stay (the same mouth sings) */
  formant: number;
  volume: Enum<'volume'>;
  /** % of level between one repetition and the next (how strong the accents are, for accent) */
  decay: number;
  /** MAX_REPEATS levels in %, used when volume is draw; 0 is a rest */
  levels: number[];
  spread: number;
  spreadShape: Enum<'spreadShape'>;
  attack: number;
  release: number;
  tails: Enum<'tails'>;
  reverse: Enum<'reverse'>;
  /** 0 = original only, 50 = both at full level, 100 = cascade only */
  mix: number;
  original: Enum<'original'>;
  /** one of CHARACTER_IDS, applied to the cascade only */
  character: string;
}

export interface NumericParam {
  min: number;
  max: number;
  def: number;
  /** integers only */
  int?: boolean;
  unit: string;
}

export const NUMERIC = {
  repeats: { min: 1, max: MAX_REPEATS, def: 6, int: true, unit: '' },
  bpm: { min: 30, max: 300, def: 120, unit: 'BPM' },
  ms: { min: 20, max: 2000, def: 250, unit: 'ms' },
  rush: { min: -40, max: 40, def: 0, unit: '%' },
  swing: { min: 0, max: 100, def: 0, unit: '%' },
  human: { min: 0, max: 100, def: 0, unit: '%' },
  interval: { min: 0, max: 12, def: 1, unit: '' },
  formant: { min: 0, max: 100, def: 60, unit: '%' },
  decay: { min: 0, max: 60, def: 14, unit: '%' },
  spread: { min: 0, max: 100, def: 40, unit: '%' },
  attack: { min: 1, max: 300, def: 6, unit: 'ms' },
  release: { min: 1, max: 1000, def: 60, unit: 'ms' },
  mix: { min: 0, max: 100, def: 50, unit: '%' },
} as const satisfies Record<string, NumericParam>;
export type NumericId = keyof typeof NUMERIC;

export const DEFAULT_PARAMS: EchoParams = {
  repeats: 6,
  sync: true,
  bpm: 120,
  division: '1/8',
  ms: 250,
  rush: 0,
  rhythm: 'straight',
  steps: new Array<Step>(MAX_REPEATS).fill('note'),
  swing: 0,
  human: 0,
  anchor: 'start',
  pattern: 'down',
  interval: 1,
  stepIn: 'notes',
  scale: 'major',
  key: 'song',
  harmony: 'none',
  custom: new Array<number>(MAX_REPEATS).fill(0),
  mode: 'stretch',
  method: 'auto',
  formant: 60,
  volume: 'fade',
  decay: 14,
  levels: new Array<number>(MAX_REPEATS).fill(100),
  spread: 40,
  spreadShape: 'pingpong',
  attack: 6,
  release: 60,
  tails: 'ring',
  reverse: 'off',
  mix: 50,
  original: 'mix',
  character: 'clean',
};

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** A complete, valid parameter set from anything (a saved preset, an old version, damaged JSON). */
export function repairParams(raw: unknown, base: EchoParams = DEFAULT_PARAMS): EchoParams {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out = { ...base, custom: [...base.custom], levels: [...base.levels], steps: [...base.steps] } as EchoParams & Record<string, unknown>;
  for (const [id, p] of Object.entries(NUMERIC) as [NumericId, NumericParam][]) {
    const v = src[id];
    if (typeof v === 'number' && Number.isFinite(v)) out[id] = clamp(p.int ? Math.round(v) : v, p.min, p.max);
  }
  for (const [id, values] of Object.entries(ENUMS)) if ((values as readonly unknown[]).includes(src[id])) (out as Record<string, unknown>)[id] = src[id];
  if (typeof src.sync === 'boolean') out.sync = src.sync;
  if (typeof src.division === 'string' && Object.hasOwn(DIVISIONS, src.division)) out.division = src.division as Division;
  if (typeof src.scale === 'string' && Object.hasOwn(SCALES, src.scale)) out.scale = src.scale as Scale;
  if (typeof src.rhythm === 'string' && Object.hasOwn(RHYTHMS, src.rhythm)) out.rhythm = src.rhythm as Rhythm;
  if (typeof src.character === 'string') out.character = src.character;
  if (Array.isArray(src.custom)) out.custom = expandSequence(src.custom);
  if (Array.isArray(src.steps)) out.steps = expandSteps(src.steps);
  if (Array.isArray(src.levels)) out.levels = expandLevels(src.levels);
  return out;
}

const expand = (steps: readonly unknown[], lo: number, hi: number, empty: number): number[] => {
  const ok = steps.map((v) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : empty));
  return Array.from({ length: MAX_REPEATS }, (_, i) => (ok.length ? ok[i % ok.length]! : empty));
};
/** A full-length custom sequence: the given steps, repeated to fill it. */
export const expandSequence = (steps: readonly unknown[]): number[] => expand(steps, -MAX_SEMITONES, MAX_SEMITONES, 0);
/** The same for drawn levels, in %. */
export const expandLevels = (steps: readonly unknown[]): number[] => expand(steps, 0, 100, 100);
/** The same for steps. */
export const expandSteps = (steps: readonly unknown[]): Step[] => Array.from({ length: MAX_REPEATS }, (_, i) => STEPS.find((s) => s === steps[i % Math.max(1, steps.length)]) ?? 'note');
