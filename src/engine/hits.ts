/**
 * Where are the drums? Finds the sharp onsets in a recording, offers each hit as a fragment, and
 * guesses what kind of drum it is. The counterpart of endings.ts for things that are struck.
 */
import { fft } from './dsp/fft';
import type { Fragment } from './schedule';
import type { Audio } from './voice';

export type Drum = 'kick' | 'snare' | 'hat';
export interface Hit extends Fragment {
  drum: Drum;
}

const HOP = 0.003;
/** a hit starts this much early, so that the shortest fade-in is over before the stick lands */
const PRE = 0.002;
const LONGEST = 0.4;
const SHORTEST = 0.03;
/** two onsets closer than this are one hit */
const APART = 0.05;

const toDb = (e: number): number => 10 * Math.log10(e + 1e-10);

export function findHits(audio: Audio): Hit[] {
  const { sampleRate: sr, channels } = audio;
  const frames = channels[0]!.length;
  const hop = Math.max(1, Math.round(HOP * sr));
  const count = Math.floor(frames / hop);
  if (count < 8) return [];
  const at = (i: number): number => {
    let v = 0;
    for (const c of channels) v += c[i] ?? 0;
    return v / channels.length;
  };
  // level, and level of the top end only: a hat over a ringing kick shows in the second
  const full = new Float32Array(count);
  const top = new Float32Array(count);
  let last = 0;
  let last2 = 0;
  for (let f = 0; f < count; f++) {
    let e = 0;
    let h = 0;
    for (let i = f * hop; i < (f + 1) * hop; i++) {
      const v = at(i);
      e += v * v;
      h += (v - 2 * last + last2) ** 2 / 16;
      last2 = last;
      last = v;
    }
    full[f] = toDb(e / hop);
    top[f] = toDb(h / hop);
  }
  const loudest = (x: Float32Array): number => x.reduce((m, v) => Math.max(m, v), -100);
  const peak = loudest(full);
  if (peak < -60) return [];
  const gates = [peak - 36, loudest(top) - 32];

  const onsets: number[] = [];
  const apart = Math.round(APART / HOP);
  /** loudest of the hops before, floored at the gate so that noise near silence is never an onset */
  const rise = (x: Float32Array, f: number, gate: number): number => {
    let before = -Infinity;
    for (let k = 2; k <= 6; k++) before = Math.max(before, x[f - k] ?? -100);
    return Math.max(x[f]!, x[f + 1] ?? -100) > gate ? Math.max(x[f]!, x[f + 1] ?? -100) - Math.max(before, gate - 12) : 0;
  };
  for (let f = 0; f < count; f++) {
    if (onsets.length && f - onsets.at(-1)! < apart) continue;
    if (rise(full, f, gates[0]!) > 9 || rise(top, f, gates[1]!) > 11) onsets.push(f);
  }

  // to the sample: where it first reaches a good part of what it is about to
  const starts = onsets.map((f) => {
    const from = Math.max(0, (f - 1) * hop);
    const to = Math.min(frames, (f + 3) * hop);
    let step = 0;
    for (let i = from + 1; i < to; i++) step = Math.max(step, Math.abs(at(i) - at(i - 1)));
    let i = from + 1;
    while (i < to - 1 && Math.abs(at(i) - at(i - 1)) < 0.25 * step) i++;
    return Math.max(0, i - Math.round(PRE * sr));
  });

  const out: Hit[] = [];
  starts.forEach((start, n) => {
    const limit = Math.min(frames, start + Math.round(LONGEST * sr), (starts[n + 1] ?? Infinity) - 1);
    let loud = -100;
    const first = Math.floor(start / hop);
    let end = first;
    for (let f = first; f < Math.floor(limit / hop); f++) {
      loud = Math.max(loud, full[f]!);
      if (full[f]! > loud - 34) end = f + 1;
      // quiet for 30 ms: over
      else if (f - end > 10) break;
    }
    const stop = Math.min(limit, end * hop);
    if (stop - start < SHORTEST * sr) return;
    out.push({ start, end: stop, drum: classify(at, start, Math.min(stop, start + Math.round(0.09 * sr)), sr) });
  });
  return out;
}

/** Mostly low: a kick (or a low tom). Hardly anything but high: a hat or cymbal. Otherwise a snare, clap or rim. */
function classify(at: (i: number) => number, from: number, to: number, sr: number): Drum {
  let n = 256;
  while (n < to - from) n *= 2;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = from; i < to; i++) re[i - from] = at(i);
  fft(re, im);
  let low = 0;
  let mid = 0;
  let high = 0;
  for (let k = 1; k < n / 2; k++) {
    const hz = (k * sr) / n;
    const e = re[k]! ** 2 + im[k]! ** 2;
    if (hz < 160) low += e;
    else if (hz < 3500) mid += e;
    else high += e;
  }
  const all = low + mid + high + 1e-12;
  if (low / all > 0.6) return 'kick';
  return high / all > 0.85 ? 'hat' : 'snare';
}
