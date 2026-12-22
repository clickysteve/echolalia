/**
 * The VOICE stretcher: time-domain pitch-synchronous overlap-add (Moulines and Charpentier, 1990).
 *
 * The fragment is cut into two-period grains, one per vocal cycle, and laid down again closer
 * together (higher) or further apart (lower), repeating or skipping cycles so that the length
 * stays the same. Each grain can also be resampled: by the pitch ratio, the formants move with
 * the pitch (a smaller or larger mouth); by 1, they stay where they were; anything between.
 *
 * With `fixedPeriod` the grains ignore the voice's cycles: a deliberately rough, buzzing texture.
 */
import { periodAt, type PeriodTrack } from './period';
import { sincReader } from './sinc';

/** One mark per cycle, found by following the waveform outwards from its loudest point. */
export function pitchMarks(x: Float32Array, track: PeriodTrack): number[] {
  const n = x.length;
  let peak = 0;
  for (let i = 1; i < n; i++) if (Math.abs(x[i]!) > Math.abs(x[peak]!)) peak = i;
  const similarity = (a: number, b: number, half: number): number => {
    let ab = 0;
    let aa = 0;
    let bb = 0;
    for (let k = -half; k <= half; k++) {
      const p = x[a + k] ?? 0;
      const q = x[b + k] ?? 0;
      ab += p * q;
      aa += p * p;
      bb += q * q;
    }
    return aa > 0 && bb > 0 ? ab / Math.sqrt(aa * bb) : 0;
  };
  const follow = (dir: 1 | -1): number[] => {
    const out: number[] = [];
    let m = peak;
    for (;;) {
      const T = periodAt(track, m);
      const at = Math.round(m);
      const guess = Math.round(m + dir * T);
      if (guess < 0 || guess >= n) return out;
      const reach = Math.max(2, Math.round(T * 0.15));
      const half = Math.round(T * 0.5);
      const s = new Float32Array(2 * reach + 1);
      let best = reach;
      for (let k = 0; k < s.length; k++) {
        s[k] = similarity(at, guess - reach + k, half);
        if (s[k]! > s[best]!) best = k;
      }
      let frac = 0;
      if (best > 0 && best < s.length - 1) {
        const den = s[best - 1]! - 2 * s[best]! + s[best + 1]!;
        if (den < -1e-9) frac = (s[best - 1]! - s[best + 1]!) / (2 * den);
      }
      // silence or noise: keep the expected spacing. (m - at) carries the fraction along.
      m = s[best]! > 0.3 ? guess - reach + best + frac + (m - at) : m + dir * T;
      out.push(m);
    }
  };
  return [...follow(-1).reverse(), peak, ...follow(1)];
}

export interface PsolaOptions {
  ratio: number;
  /** grain resampling: 1 = formants stay, `ratio` = they follow the pitch */
  formantRatio: number;
  track: PeriodTrack;
  marks: readonly number[];
  /** which frame of the fragment to sing at a frame of the output (default: the same one) */
  at?: (frame: number) => number;
}

/** `length` frames from `start` of every channel, shifted by `ratio`. The duration is `length`, whatever `at` reads. */
export function psola(channels: readonly Float32Array[], start: number, length: number, o: PsolaOptions): Float32Array[] {
  const { ratio, formantRatio: fr, track, marks, at } = o;
  const out = channels.map(() => new Float32Array(length));
  const read = sincReader(fr, 8);
  let near = 0;
  // begin a couple of cycles early, exactly on a mark, so the first cycles are already whole
  let from = 0;
  while (from < marks.length - 1 && marks[from + 1]! < start) from++;
  let t = marks[from] ?? start;
  while (t > start - 2 * periodAt(track, start)) t -= periodAt(track, t) / ratio;
  const end = start + length;
  for (;;) {
    // where in the source: the same place, unless the note is held
    const s = at ? start + at(t - start) : t;
    const T = periodAt(track, s);
    const half = T / fr;
    if (t - half >= end) break;
    while (near < marks.length - 1 && Math.abs(marks[near + 1]! - s) <= Math.abs(marks[near]! - s)) near++;
    while (near > 0 && Math.abs(marks[near - 1]! - s) < Math.abs(marks[near]! - s)) near--;
    const mark = marks[near]!;
    const a = Math.max(start, Math.ceil(t - half));
    const b = Math.min(end - 1, Math.floor(t + half));
    for (let i = a; i <= b; i++) {
      const u = i - t;
      const w = 0.5 + 0.5 * Math.cos((Math.PI * u) / half);
      for (let c = 0; c < channels.length; c++) out[c]![i - start]! += w * read(channels[c]!, mark + u * fr);
    }
    t += T / ratio;
  }
  return out;
}

/** Evenly spaced marks that take no notice of the signal (the GRAIN texture). */
export function fixedGrid(frames: number, period: number): { track: PeriodTrack; marks: number[] } {
  const marks: number[] = [];
  for (let m = 0; m < frames; m += period) marks.push(m);
  return { track: { hop: frames, periods: new Float32Array([period, period]), voiced: 0 }, marks };
}
