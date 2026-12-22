/** Pitch arithmetic: semitones, ratios, keys, note names and the melodic patterns. */
import { clamp, KEYS, MAX_REPEATS, MAX_SEMITONES, SCALES, type EchoParams, type Key, type Scale } from './params';

export const semitonesToRatio = (st: number): number => Math.pow(2, st / 12);
export const hzToMidi = (hz: number): number => 69 + 12 * Math.log2(hz / 440);

type Tuning = Pick<EchoParams, 'scale' | 'key'>;
type Melody = Tuning & Pick<EchoParams, 'pattern' | 'interval' | 'custom'>;

const mod = (a: number, n: number): number => ((a % n) + n) % n;
/** KEYS is `sung`, then twelve majors and twelve minors, each from C upwards. */
const tonicOf = (key: Exclude<Key, 'sung'>): number => (KEYS.indexOf(key) - 1) % 12;
export const isMinor = (key: Key): boolean => key.endsWith('m');

/** The scale in use: with a key set, the key says major or minor and `scale` only how many notes. */
export function scaleOf({ scale, key }: Tuning): Scale {
  if (scale === 'chromatic' || key === 'sung') return scale;
  const five = scale === 'majorPentatonic' || scale === 'minorPentatonic';
  return isMinor(key) ? (five ? 'minorPentatonic' : 'minor') : five ? 'majorPentatonic' : 'major';
}

/**
 * Every note of the scale within reach, as semitones from the fragment, lowest first; null for
 * chromatic. `sung` is the fragment's own note (MIDI). Without a key, or when the fragment has no
 * clear note, the scale is built on the fragment itself.
 */
export function scaleNotes(p: Tuning, sung: number | null): number[] | null {
  const scale = scaleOf(p);
  if (scale === 'chromatic') return null;
  const tones: readonly number[] = SCALES[scale];
  const above = p.key === 'sung' || sung === null ? 0 : Math.round(sung) - tonicOf(p.key);
  const out: number[] = [];
  for (let st = -MAX_SEMITONES; st <= MAX_SEMITONES; st++) if (tones.includes(mod(st + above, 12))) out.push(st);
  return out;
}

/** The nearest of `notes` (null: any). A tie goes away from the fragment. */
export function snapToNotes(st: number, notes: readonly number[] | null): number {
  if (!notes) return st;
  let best = 0;
  let bestD = Infinity;
  for (const n of notes) {
    const d = Math.abs(n - st);
    if (d < bestD - 1e-9 || (Math.abs(d - bestD) <= 1e-9 && Math.abs(n) > Math.abs(best))) {
      best = n;
      bestD = d;
    }
  }
  return best;
}

/**
 * low, low + 1 … top … low + 1, low, low + 1 …: a run that reaches the limit turns round instead of
 * sticking there. `n` counts from `low`.
 */
function bounce(n: number, low: number, top: number): number {
  const span = top - low;
  if (span <= 0) return top;
  const k = (n - low) % (2 * span);
  return low + (k <= span ? k : 2 * span - k);
}

/**
 * `n` steps away from the fragment, up (1) or down (-1). After turning round it comes back as far as
 * step `low`: 0 is the fragment's own note.
 */
function walk(n: number, dir: 1 | -1, low: 0 | 1, interval: number, notes: readonly number[] | null): number {
  if (interval <= 0) return 0;
  if (!notes) return dir * interval * bounce(n, low, Math.floor(MAX_SEMITONES / interval)) + 0;
  const way = notes.filter((st) => st * dir > 0).sort((a, b) => dir * (a - b));
  const size = Math.min(way.length, Math.max(1, Math.round(interval)));
  const k = size * bounce(n, low, Math.floor(way.length / size));
  return k ? way[k - 1]! : 0;
}

/** The pitch of the first `count` repetitions (the original itself is always 0 semitones). */
export function patternOffsets(p: Melody, count: number, sung: number | null = null): number[] {
  const notes = scaleNotes(p, sung);
  return Array.from({ length: count }, (_, i) => {
    switch (p.pattern) {
      case 'custom':
        return clamp(p.custom[i] ?? 0, -MAX_SEMITONES, MAX_SEMITONES);
      case 'up':
        return walk(i + 1, 1, 0, p.interval, notes);
      case 'alternate':
        return walk((i >> 1) + 1, i % 2 ? -1 : 1, 1, p.interval, notes);
      default:
        return walk(i + 1, -1, 0, p.interval, notes);
    }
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
