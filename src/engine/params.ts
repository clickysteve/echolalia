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
} as const;
export type Division = keyof typeof DIVISIONS;

/** Scales the generated patterns can walk through, in semitones above the tonic. */
export const SCALES = {
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  majorPentatonic: [0, 2, 4, 7, 9],
  minorPentatonic: [0, 3, 5, 7, 10],
} as const;
export type Scale = keyof typeof SCALES;

/** The song's key, or `sung`: not known, so the note of the fragment itself is the tonic. */
export const KEYS = [
  'sung',
  ...(['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'] as const),
  ...(['Cm', 'C#m', 'Dm', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m', 'Am', 'Bbm', 'Bm'] as const),
] as const;
export type Key = (typeof KEYS)[number];

/** CHARACTER: finishes for the repetitions, as Slop Factory Core has them. */
export const CHARACTER_IDS = ['clean', '12bit', 'bitcrush', 'rate', 'drive', 'cassette', 'vinyl', 'radio'] as const;

export const ENUMS = {
  /** what the first gap is measured from: the fragment's start (keeps the rhythm) or its end */
  anchor: ['start', 'end'],
  pattern: ['down', 'up', 'alternate', 'custom'],
  key: KEYS,
  mode: ['tape', 'stretch'],
  /** STRETCH algorithm; auto = voice when the fragment has a clear single pitch, else chord */
  method: ['auto', 'voice', 'chord', 'grain'],
  /** ring: repetitions overlap; cut: each one stops when the next begins */
  tails: ['ring', 'cut'],
  reverse: ['off', 'alternate', 'all'],
  spreadShape: ['pingpong', 'sweep', 'widen'],
  /** what the original does under the cascade */
  original: ['mix', 'duck', 'cut', 'insert'],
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
  anchor: Enum<'anchor'>;
  pattern: Enum<'pattern'>;
  /** from one step to the next: notes of the scale, or semitones when the scale is chromatic */
  interval: number;
  scale: Scale;
  /** belongs to the recording, like the tempo: when set, it decides between major and minor */
  key: Key;
  /** MAX_REPEATS semitone offsets, used when pattern is custom */
  custom: number[];
  mode: Enum<'mode'>;
  method: Enum<'method'>;
  /** STRETCH: 0 = formants move with the pitch, 100 = they stay (the same mouth sings) */
  formant: number;
  /** % quieter each repetition is than the last */
  decay: number;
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
  anchor: 'start',
  pattern: 'down',
  interval: 1,
  scale: 'major',
  key: 'sung',
  custom: new Array<number>(MAX_REPEATS).fill(0),
  mode: 'stretch',
  method: 'auto',
  formant: 60,
  decay: 14,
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
  const out = { ...base, custom: [...base.custom] } as EchoParams & Record<string, unknown>;
  for (const [id, p] of Object.entries(NUMERIC) as [NumericId, NumericParam][]) {
    const v = src[id];
    if (typeof v === 'number' && Number.isFinite(v)) out[id] = clamp(p.int ? Math.round(v) : v, p.min, p.max);
  }
  for (const [id, values] of Object.entries(ENUMS)) if ((values as readonly unknown[]).includes(src[id])) (out as Record<string, unknown>)[id] = src[id];
  if (typeof src.sync === 'boolean') out.sync = src.sync;
  if (typeof src.division === 'string' && Object.hasOwn(DIVISIONS, src.division)) out.division = src.division as Division;
  if (typeof src.scale === 'string' && Object.hasOwn(SCALES, src.scale)) out.scale = src.scale as Scale;
  if (typeof src.character === 'string') out.character = src.character;
  if (Array.isArray(src.custom)) out.custom = expandSequence(src.custom);
  return out;
}

/** A full-length custom sequence: the given steps, repeated to fill it. */
export function expandSequence(steps: readonly unknown[]): number[] {
  const ok = steps.map((v) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, -MAX_SEMITONES, MAX_SEMITONES) : 0));
  return Array.from({ length: MAX_REPEATS }, (_, i) => (ok.length ? ok[i % ok.length]! : 0));
}
