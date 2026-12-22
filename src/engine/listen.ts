/** Listening to the whole recording: what key it is in, and how fast it goes. Both may answer "not sure". */
import { fft } from './dsp/fft';
import { trackPeriods } from './dsp/period';
import { SCALES } from './params';
import type { Key } from './pitch';
import type { Audio } from './voice';

/** enough to know, and quick on a long recording */
const LISTEN = 60;

function monoAt(a: Audio, rate: number, seconds: number): { y: Float32Array; sr: number } {
  const dec = Math.max(1, Math.floor(a.sampleRate / rate));
  const n = Math.floor(Math.min(a.channels[0]!.length, seconds * a.sampleRate) / dec);
  const y = new Float32Array(n);
  for (const c of a.channels) {
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let k = 0; k < dec; k++) s += c[i * dec + k]!;
      y[i]! += s / dec / a.channels.length;
    }
  }
  return { y, sr: a.sampleRate / dec };
}

// how well each note belongs in a key (Krumhansl and Kessler, 1982)
const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function correlation(a: ArrayLike<number>, b: ArrayLike<number>, shift: number): number {
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < 12; i++) {
    ma += a[i]! / 12;
    mb += b[i]! / 12;
  }
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < 12; i++) {
    const x = a[(i + shift) % 12]! - ma;
    const y = b[i]! - mb;
    ab += x * y;
    aa += x * x;
    bb += y * y;
  }
  return ab / Math.sqrt(aa * bb + 1e-12);
}

/** Time spent on each note by a single voice or instrument, or null if there is more than one. */
function sungNotes(y: Float32Array, sr: number): Float64Array | null {
  const { hop, periods, voiced } = trackPeriods(y, sr);
  if (voiced < 0.6) return null;
  const out = new Float64Array(12);
  const loud = Float32Array.from(periods, (_, f) => {
    let e = 0;
    for (let i = f * hop; i < (f + 1) * hop; i++) e += (y[i] ?? 0) ** 2;
    return Math.sqrt(e / hop);
  });
  const gate = 0.04 * loud.reduce((m, v) => Math.max(m, v), 0);
  const midi = Float32Array.from(periods, (p) => 69 + 12 * Math.log2(sr / p / 440));
  for (let f = 5; f < periods.length - 5; f++) {
    // held notes only: a slide (or speech, which is all slides) passes through notes it does not mean
    if (loud[f]! > gate && Math.abs(midi[f - 5]! - midi[f]!) < 0.35 && Math.abs(midi[f + 5]! - midi[f]!) < 0.35) out[((Math.round(midi[f]!) % 12) + 12) % 12]!++;
  }
  // under half a second of held notes is not a tune
  return out.reduce((s, v) => s + v, 0) * hop > 0.5 * sr ? out : new Float64Array(12);
}

/** How much of each note there is in a mixture: spectral peaks, without the overtones. */
function heardNotes(y: Float32Array, sr: number): Float64Array {
  const N = 1024;
  const chroma = new Float64Array(12);
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  const mag = new Float64Array(N / 2);
  for (let at = 0; at + N <= y.length; at += N / 2) {
    let energy = 0;
    for (let i = 0; i < N; i++) {
      energy += y[at + i]! ** 2;
      re[i] = y[at + i]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
      im[i] = 0;
    }
    if (energy / N < 1e-7) continue;
    fft(re, im);
    for (let k = 0; k < N / 2; k++) mag[k] = Math.hypot(re[k]!, im[k]!);
    const here = new Float64Array(12);
    let sum = 0;
    // peaks only, placed between bins; a noise has them everywhere and so says nothing
    const peaks: { hz: number; m: number }[] = [];
    let top = 0;
    for (let k = Math.ceil((90 * N) / sr); k < (1300 * N) / sr && k < N / 2 - 1; k++) {
      const m = mag[k]!;
      if (m <= mag[k - 1]! || m < mag[k + 1]!) continue;
      const d = (mag[k + 1]! - mag[k - 1]!) / (2 * (2 * m - mag[k - 1]! - mag[k + 1]!) + 1e-12);
      peaks.push({ hz: ((k + d) * sr) / N, m });
      top = Math.max(top, m);
    }
    for (const { hz, m } of peaks) {
      // the third harmonic of a note is a fifth above it, and the fifth a third: not notes anybody sang
      const overtone = [2, 3, 4, 5, 6].some((h) => peaks.some((q) => q.m > 0.02 * top && Math.abs((q.hz * h) / hz - 1) < 0.02));
      const pc = Math.round(69 + 12 * Math.log2(hz / 440));
      const w = overtone ? 0.1 * m : m;
      here[((pc % 12) + 12) % 12]! += w;
      sum += w;
    }
    // a loud note counts for more, but not in proportion
    if (sum > 0) for (let i = 0; i < 12; i++) chroma[i]! += (here[i]! / sum) * Math.sqrt(sum);
  }
  return chroma;
}

/** The key, or null when there is no clear one (speech, drums). */
export function findKey(audio: Audio): Key | null {
  const voice = monoAt(audio, 11025, LISTEN / 2);
  const mix = monoAt(audio, 5500, LISTEN);
  const chroma = sungNotes(voice.y, voice.sr) ?? heardNotes(mix.y, mix.sr);
  if (chroma.every((v) => v === 0)) return null;
  // whether a note is there at all says more about the key than how long it was held
  for (let i = 0; i < 12; i++) chroma[i] = Math.sqrt(chroma[i]!);
  const total = chroma.reduce((x, v) => x + v, 0);
  let best: { key: Key; r: number; score: number } | null = null;
  for (let root = 0; root < 12; root++) {
    for (const minor of [false, true]) {
      const r = correlation(chroma, minor ? MINOR : MAJOR, root);
      // the profiles forgive a wrong note that is short; what matters here is that the notes fit
      const tones: readonly number[] = minor ? SCALES.minor : SCALES.major;
      let outside = 0;
      for (let i = 0; i < 12; i++) if (!tones.includes(i)) outside += chroma[(root + i) % 12]! / total;
      const score = r - 2 * outside;
      if (!best || score > best.score) best = { key: { root, minor }, r, score };
    }
  }
  return best && best.r > 0.5 && best.score > 0 ? best.key : null;
}

/** Beats per minute, 70 to 180, or null when nothing keeps time. */
export function findTempo(audio: Audio): number | null {
  const { y, sr } = monoAt(audio, 11025, LISTEN);
  const hop = Math.round(sr * 0.005);
  const rate = sr / hop;
  const n = Math.floor(y.length / hop);
  if (n < 3 * rate) return null;
  // how suddenly it gets louder, in the whole and in the top end
  const novelty = new Float32Array(n);
  let was = [0, 0];
  let last = 0;
  for (let f = 0; f < n; f++) {
    let e = 0;
    let h = 0;
    for (let i = f * hop; i < (f + 1) * hop; i++) {
      e += y[i]! ** 2;
      h += (y[i]! - last) ** 2;
      last = y[i]!;
    }
    const now = [Math.log(1e-4 + Math.sqrt(e / hop)), Math.log(1e-4 + Math.sqrt(h / hop))];
    if (f) novelty[f] = Math.max(0, now[0]! - was[0]!) + Math.max(0, now[1]! - was[1]!);
    was = now;
  }
  const mean = novelty.reduce((s, v) => s + v, 0) / n;
  // a little wider, so that a played beat still lines up with itself
  const x = Float32Array.from(novelty, (_, i) => ((novelty[i - 1] ?? 0) + 2 * novelty[i]! + (novelty[i + 1] ?? 0)) / 4 - mean);
  const reach = Math.min(n - 1, Math.ceil(rate * 8));
  const ac = new Float32Array(reach + 1);
  for (let lag = 0; lag <= reach; lag++) {
    let s = 0;
    for (let i = lag; i < n; i++) s += x[i]! * x[i - lag]!;
    ac[lag] = s / (n - lag);
  }
  if (ac[0]! <= 0) return null;
  const read = (lag: number): number => {
    const i = Math.floor(lag);
    return i + 1 > reach ? 0 : (ac[i]! + (ac[i + 1]! - ac[i]!) * (lag - i)) / ac[0]!;
  };
  /** how well beats at this tempo line up, over as many as fit in what was compared (at most 8) */
  const fit = (bpm: number): number => {
    const beat = (60 / bpm) * rate;
    const beats = Math.min(8, Math.floor((Math.min(reach, n * 0.75) - 1) / beat));
    let s = 0;
    for (let k = 1; k <= beats; k++) s += read(k * beat);
    return beats ? s / beats : 0;
  };
  let best = 0;
  let bestScore = 0;
  for (let bpm = 70; bpm <= 180; bpm += 0.1) {
    // people tap near 120 when either half or double would do
    const score = fit(bpm) * Math.exp(-0.5 * (Math.log2(bpm / 120) / 0.7) ** 2);
    if (score > bestScore) {
      bestScore = score;
      best = bpm;
    }
  }
  if (!best || fit(best) < 0.15) return null;
  // most music made to a click is at a whole number
  const whole = Math.round(best);
  return Math.abs(whole - best) < 0.35 && fit(whole) > 0.93 * fit(best) ? whole : Math.round(best * 10) / 10;
}
