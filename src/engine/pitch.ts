/** Pitch: ratios, keys, note names and the melodic patterns. The arithmetic is the engine's. */
import { clamp, MAX_REPEATS, MAX_SEMITONES, SCALES, KEYS, type EchoParams, type Key, type Scale } from './params';
import { doubles, engine, ints, scratch } from './wasm';

type Tuning = Pick<EchoParams, 'scale' | 'key'>;
const SCALE_IDS = Object.keys(SCALES) as Scale[];

export const semitonesToRatio = (st: number): number => engine().ratioOf!(st);

const mod = (a: number, n: number): number => ((a % n) + n) % n;
export const isMinor = (key: Key): boolean => key.endsWith('m');

/** The scale in use: with a key set, the key says major or minor and `scale` only how many notes. */
export const scaleOf = ({ scale, key }: Tuning): Scale => SCALE_IDS[engine().scaleUsed!(SCALE_IDS.indexOf(scale), KEYS.indexOf(key))]!;

/**
 * Every note of the scale within reach, as semitones from the fragment, lowest first; null for
 * chromatic. `sung` is the fragment's own note (MIDI). Without a key, or when the fragment has no
 * clear note, the scale is built on the fragment itself.
 */
export function scaleNotes({ scale, key }: Tuning, sung: number | null): number[] | null {
  return scratch((s) => {
    const out = s.ints(2 * MAX_SEMITONES + 1);
    const n = engine().notesOf!(SCALE_IDS.indexOf(scale), KEYS.indexOf(key), sung ?? NaN, out);
    return n < 0 ? null : [...ints(out, n)];
  });
}

/** The nearest of `notes` (null: any). A tie goes away from the fragment. */
export function snapToNotes(st: number, notes: readonly number[] | null): number {
  return notes ? scratch((s) => engine().snap!(st, s.ints(notes.length, notes), notes.length)) : st;
}

/** The pitch of the first `count` repetitions (the original itself is always 0 semitones). */
export function patternOffsets(p: EchoParams, count: number, sung: number | null = null): number[] {
  return scratch((s) => {
    const out = s.doubles(count);
    engine().pattern!(s.params(p), count, sung ?? NaN, out);
    return Array.from(doubles(out, count), (v) => v + 0);
  });
}

/** The current pattern as an editable custom sequence (what you hear, then continued to full length). */
export const toCustom = (p: EchoParams, sung: number | null = null): number[] => patternOffsets(p, MAX_REPEATS, sung);

const SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const FLAT_KEYS: readonly Key[] = ['F', 'Bb', 'Eb', 'Ab', 'Db', 'Dm', 'Gm', 'Cm', 'Fm', 'Bbm', 'Ebm'];

/** "C#4" for a MIDI note, spelled for the key; "C#4+30" when it is 30 cents above one. */
export function noteName(midi: number, key: Key = 'sung'): string {
  const n = Math.round(midi);
  const cents = Math.round((midi - n) * 100);
  return `${(FLAT_KEYS.includes(key) ? FLATS : SHARPS)[mod(n, 12)]}${Math.floor(n / 12) - 1}${cents ? (cents > 0 ? '+' : '') + cents : ''}`;
}

/**
 * Settings saved by the first version, whose STEP was always semitones, rounded to the scale. They
 * must sound as they did, so a melody that would now differ becomes a CUSTOM one.
 */
export function migrateMelody(p: EchoParams): EchoParams {
  const degrees = p.scale === 'chromatic' || p.interval === 0 ? p.interval : Math.max(1, Math.round((p.interval * SCALES[p.scale].length) / 12));
  const next = { ...p, interval: degrees };
  if (p.pattern === 'custom') return next;
  const notes = scaleNotes({ scale: p.scale, key: 'sung' }, null);
  const old = Array.from({ length: MAX_REPEATS }, (_, i) => {
    const st = p.pattern === 'alternate' ? (i % 2 ? -p.interval : p.interval) : (p.pattern === 'up' ? 1 : -1) * p.interval * (i + 1);
    return snapToNotes(clamp(st, -MAX_SEMITONES, MAX_SEMITONES), notes) + 0;
  });
  const now = patternOffsets(next, p.repeats);
  return now.every((st, i) => Math.abs(st - old[i]!) < 1e-9) ? next : { ...next, pattern: 'custom', custom: old };
}
