/** Pitch arithmetic: semitones, ratios, keys and the melodic patterns. */
import { CHORDS, clamp, MAX_REPEATS, MAX_SEMITONES, NOTE_NAMES, SCALES, type EchoParams, type Scale } from './params';

export const semitonesToRatio = (st: number): number => Math.pow(2, st / 12);

export interface Key {
  /** 0 = C .. 11 = B */
  root: number;
  minor: boolean;
}
/** What was heard in the recording: the fragment's note and the song's key, when they are clear. */
export interface Tuning {
  /** MIDI note number, with its fraction */
  note: number | null;
  song: Key | null;
}
export const UNTUNED: Tuning = { note: null, song: null };

const mod12 = (n: number): number => ((n % 12) + 12) % 12;
export const noteName = (midi: number): string => `${NOTE_NAMES[mod12(Math.round(midi))]}${Math.floor(Math.round(midi) / 12) - 1}`;
export const keyName = (k: Key): string => `${NOTE_NAMES[k.root]} ${k.minor ? 'MINOR' : 'MAJOR'}`;

const MINORISH: readonly Scale[] = ['minor', 'minorPentatonic', 'blues', 'harmonicMinor', 'minorChord'];
const MAJORISH: readonly Scale[] = ['major', 'majorPentatonic', 'majorChord'];

/**
 * The scale's first note, in semitones above the fragment's own (0..11). A minor scale on a song
 * in a major key starts on its relative minor (and the other way round), so it still fits.
 */
export function homeOffset(p: Pick<EchoParams, 'key' | 'scale'>, t: Tuning): number {
  if (p.key === 'sung' || t.note === null) return 0;
  let root: number;
  if (p.key === 'song') {
    if (!t.song) return 0;
    root = t.song.root;
    if (t.song.minor && MAJORISH.includes(p.scale)) root += 3;
    else if (!t.song.minor && MINORISH.includes(p.scale)) root -= 3;
  } else root = NOTE_NAMES.indexOf(p.key);
  return mod12(root - Math.round(t.note));
}

/** Every note of the scale within the pitch limits, low to high. */
function scaleNotes(scale: Scale, home: number): number[] {
  const tones: readonly number[] = SCALES[scale];
  const out: number[] = [];
  for (let n = -MAX_SEMITONES; n <= MAX_SEMITONES; n++) if (tones.includes(mod12(n - home))) out.push(n);
  return out;
}

/**
 * The nearest note of a scale that starts `home` semitones above the fragment's pitch. A tie goes
 * away from the fragment, so a run of whole tones keeps moving instead of sticking on a note.
 */
export function snapToScale(st: number, scale: Scale, home = 0): number {
  if (scale === 'chromatic') return st;
  let best = 0;
  let bestD = Infinity;
  for (const n of scaleNotes(scale, home)) {
    const d = Math.abs(n - st);
    if (d < bestD - 1e-9 || (Math.abs(d - bestD) <= 1e-9 && Math.abs(n) > Math.abs(best))) {
      best = n;
      bestD = d;
    }
  }
  return best;
}

type Melody = Pick<EchoParams, 'pattern' | 'interval' | 'stepIn' | 'scale' | 'custom' | 'key'>;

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
 * `n` steps from the fragment, up (1) or down (-1), in notes of the scale. After turning round it
 * comes back as far as step `low`: 0 is the fragment's own note.
 */
function walk(p: Melody, home: number, n: number, dir: 1 | -1, low: 0 | 1): number {
  if (p.interval <= 0) return 0;
  if (p.scale === 'chromatic') return dir * p.interval * bounce(n, low, Math.floor(MAX_SEMITONES / p.interval)) + 0;
  const way = scaleNotes(p.scale, home).filter((st) => st * dir > 0).sort((a, b) => dir * (a - b));
  const size = Math.min(way.length, Math.max(1, Math.round(p.interval)));
  const k = size * bounce(n, low, Math.floor(way.length / size));
  return k ? way[k - 1]! : 0;
}

/**
 * Settings counted in semitones keep doing so, so that what was saved sounds as it did, until the
 * pattern, its step or its scale is changed: then the step becomes about as many notes.
 */
export function countInNotes(now: EchoParams, patch: Partial<EchoParams>): Partial<EchoParams> {
  const touched = patch.interval !== undefined || patch.scale !== undefined || (patch.pattern !== undefined && patch.pattern !== 'custom');
  if (now.stepIn === 'notes' || patch.stepIn || !touched) return patch;
  const scale = patch.scale ?? now.scale;
  const interval = patch.interval ?? (scale === 'chromatic' || !now.interval ? now.interval : Math.max(1, Math.round((now.interval * SCALES[scale].length) / 12)));
  return { ...patch, stepIn: 'notes', interval };
}

/** An arpeggio in semitones: the chord tone nearest to one step further on, always a new one; it turns round at the limits. */
function arpeggio(p: Melody, home: number, count: number): number[] {
  const notes = scaleNotes(p.scale, home);
  let dir = p.pattern === 'up' ? 1 : -1;
  let at = 0;
  return Array.from({ length: count }, () => {
    if (p.interval === 0) return 0;
    let ahead = notes.filter((n) => dir * (n - at) > 0);
    if (!ahead.length) {
      dir = -dir;
      ahead = notes.filter((n) => dir * (n - at) > 0);
    }
    const want = at + dir * p.interval;
    at = ahead.reduce((best, n) => (Math.abs(n - want) < Math.abs(best - want) || (Math.abs(n - want) === Math.abs(best - want) && dir * (n - best) > 0) ? n : best));
    return at;
  });
}

/** The pitch of each repetition (0 = the first; the original itself is always 0 semitones). */
export function patternOffsets(p: Melody, count: number, t: Tuning = UNTUNED): number[] {
  if (p.pattern === 'custom') return Array.from({ length: count }, (_, i) => clamp(p.custom[i] ?? 0, -MAX_SEMITONES, MAX_SEMITONES));
  const home = homeOffset(p, t);
  if (p.stepIn === 'notes')
    return Array.from({ length: count }, (_, i) => (p.pattern === 'alternate' ? walk(p, home, (i >> 1) + 1, i % 2 ? -1 : 1, 1) : walk(p, home, i + 1, p.pattern === 'up' ? 1 : -1, 0)));
  if (p.pattern !== 'alternate' && CHORDS.includes(p.scale)) return arpeggio(p, home, count);
  return Array.from({ length: count }, (_, i) => {
    const st = p.pattern === 'alternate' ? (i % 2 ? -p.interval : p.interval) : (p.pattern === 'up' ? 1 : -1) * p.interval * (i + 1);
    return snapToScale(clamp(st, -MAX_SEMITONES, MAX_SEMITONES), p.scale, home) + 0;
  });
}

export const offsetAt = (p: Melody, i: number, t: Tuning = UNTUNED): number => patternOffsets(p, i + 1, t)[i]!;

/** The current pattern as an editable custom sequence (what you hear, then continued to full length). */
export const toCustom = (p: EchoParams, t: Tuning = UNTUNED): number[] => patternOffsets(p, MAX_REPEATS, t);

/** The notes sung along with a repetition at `st`, in semitones from the fragment. */
export function harmonyNotes(p: Pick<EchoParams, 'harmony' | 'scale' | 'key'>, st: number, t: Tuning = UNTUNED): number[] {
  if (p.harmony === 'none') return [];
  const fits = (n: number): boolean => n <= MAX_SEMITONES;
  if (p.harmony === 'octave') return [st + 12].filter(fits);
  // chords and pentatonics have no third on every note: harmonise in the seven-note scale around them
  const { scale } = p;
  const seven: Scale = scale === 'harmonicMinor' ? scale : MINORISH.includes(scale) ? 'minor' : 'major';
  const notes = scaleNotes(seven, homeOffset(p, t));
  const here = notes.indexOf(snapToScale(st, seven, homeOffset(p, t)));
  // a note drawn between two of the scale keeps its distance from its neighbour
  const above = (degrees: number): number | undefined => {
    const n = notes[here + degrees];
    return n === undefined ? undefined : st + n - notes[here]!;
  };
  return (p.harmony === 'third' ? [above(2)] : p.harmony === 'fifth' ? [above(4)] : [above(2), above(4)]).filter((n): n is number => n !== undefined && fits(n));
}
