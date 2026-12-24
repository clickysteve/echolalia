/** Pitch: ratios, keys, note names and the melodic patterns. The arithmetic is the engine's. */
import { ENUMS, MAX_REPEATS, NOTE_NAMES, SCALES, type EchoParams, type Scale } from './params';
import { doubles, engine, scratch } from './wasm';

const SCALE_IDS = Object.keys(SCALES) as Scale[];

export const semitonesToRatio = (st: number): number => engine().ratioOf!(st);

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

/** As they travel: a note is NaN for none; a key is 0..11 for C to B major, 12..23 for minor, -1 for none. */
export const encodeKey = (k: Key | null): number => (k ? k.root + (k.minor ? 12 : 0) : -1);
export const decodeKey = (v: number): Key | null => (v < 0 ? null : { root: v % 12, minor: v >= 12 });
export const encodeTuning = (t: Tuning): [number, number] => [t.note ?? NaN, encodeKey(t.song)];

export const noteName = (midi: number): string => `${NOTE_NAMES[((Math.round(midi) % 12) + 12) % 12]}${Math.floor(Math.round(midi) / 12) - 1}`;
export const keyName = (k: Key): string => `${NOTE_NAMES[k.root]} ${k.minor ? 'MINOR' : 'MAJOR'}`;

/**
 * The scale's first note, in semitones above the fragment's own (0..11). A minor scale on a song
 * in a major key starts on its relative minor (and the other way round), so it still fits.
 */
export const homeOffset = (p: Pick<EchoParams, 'key' | 'scale'>, t: Tuning): number => engine().home!(ENUMS.key.indexOf(p.key), SCALE_IDS.indexOf(p.scale), ...encodeTuning(t));

/** The nearest note of a scale that starts `home` semitones above the fragment's pitch. A tie goes away from the fragment. */
export const snapToScale = (st: number, scale: Scale, home = 0): number => engine().snap!(st, SCALE_IDS.indexOf(scale), home);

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

/** The pitch of the first `count` repetitions (the original itself is always 0 semitones). */
export function patternOffsets(p: EchoParams, count: number, t: Tuning = UNTUNED): number[] {
  return scratch((s) => {
    const out = s.doubles(count);
    engine().pattern!(s.params(p), count, ...encodeTuning(t), out);
    // (no negative zeros)
    return Array.from(doubles(out, count), (v) => v + 0);
  });
}
export const offsetAt = (p: EchoParams, i: number, t: Tuning = UNTUNED): number => patternOffsets(p, i + 1, t)[i]!;

/** The current pattern as an editable custom sequence (what you hear, then continued to full length). */
export const toCustom = (p: EchoParams, t: Tuning = UNTUNED): number[] => patternOffsets(p, MAX_REPEATS, t);

/** The notes sung along with a repetition at `st`, in semitones from the fragment. */
export function harmonyNotes(p: EchoParams, st: number, t: Tuning = UNTUNED): number[] {
  return scratch((s) => {
    const out = s.doubles(2);
    const n = engine().harmony!(s.params(p), st, ...encodeTuning(t), out);
    return [...doubles(out, n)];
  });
}
