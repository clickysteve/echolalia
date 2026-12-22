/** Pitch arithmetic: semitones, ratios and the melodic patterns. */
import { clamp, MAX_REPEATS, MAX_SEMITONES, SCALES, type EchoParams, type Scale } from './params';

export const semitonesToRatio = (st: number): number => Math.pow(2, st / 12);

/**
 * The nearest note of a scale rooted on the fragment's own pitch. A tie goes away from the root,
 * so a run of whole tones keeps moving instead of sticking on a note.
 */
export function snapToScale(st: number, scale: Scale): number {
  if (scale === 'chromatic') return st;
  const tones: readonly number[] = SCALES[scale];
  const octave = Math.floor(st / 12) * 12;
  let best = 0;
  let bestD = Infinity;
  for (const o of [octave - 12, octave, octave + 12]) {
    for (const t of tones) {
      const n = o + t;
      const d = Math.abs(n - st);
      if (d < bestD - 1e-9 || (Math.abs(d - bestD) <= 1e-9 && Math.abs(n) > Math.abs(best))) {
        best = n;
        bestD = d;
      }
    }
  }
  return best;
}

/** The pitch of repetition `i` (0 = the first repetition; the original itself is always 0 semitones). */
export function offsetAt(p: Pick<EchoParams, 'pattern' | 'interval' | 'scale' | 'custom'>, i: number): number {
  let st: number;
  switch (p.pattern) {
    case 'custom':
      return clamp(p.custom[i] ?? 0, -MAX_SEMITONES, MAX_SEMITONES);
    case 'up':
      st = p.interval * (i + 1);
      break;
    case 'alternate':
      st = i % 2 ? -p.interval : p.interval;
      break;
    default:
      st = -p.interval * (i + 1);
  }
  const lim = clamp(st, -MAX_SEMITONES, MAX_SEMITONES);
  return clamp(snapToScale(lim, p.scale), -MAX_SEMITONES, MAX_SEMITONES) + 0;
}

export const patternOffsets = (p: Pick<EchoParams, 'pattern' | 'interval' | 'scale' | 'custom'>, count: number): number[] => Array.from({ length: count }, (_, i) => offsetAt(p, i));

/** The current pattern as an editable custom sequence (what you hear, then continued to full length). */
export const toCustom = (p: EchoParams): number[] => patternOffsets(p, MAX_REPEATS);
