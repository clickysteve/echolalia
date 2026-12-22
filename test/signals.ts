/** Test signals and measurements. */
import type { Audio } from '../src/engine';

export const SR = 44100;

export function sine(hz: number, seconds: number, sr = SR, amp = 0.5): Float32Array {
  return Float32Array.from({ length: Math.round(seconds * sr) }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / sr));
}

/** A crude sung vowel: a pulse train through two resonances. */
export function vowel(hz: number, seconds: number, formants: [number, number] = [700, 1200], sr = SR): Float32Array {
  const n = Math.round(seconds * sr);
  const out = new Float32Array(n);
  for (const f of formants) {
    const r = Math.exp((-Math.PI * 90) / sr);
    const c = 2 * r * Math.cos((2 * Math.PI * f) / sr);
    let a = 0;
    let b = 0;
    let phase = 0;
    for (let i = 0; i < n; i++) {
      phase += hz / sr;
      let x = 0;
      if (phase >= 1) {
        phase -= 1;
        x = 1;
      }
      const y = x + c * a - r * r * b;
      b = a;
      a = y;
      out[i]! += y;
    }
  }
  let p = 0;
  for (const v of out) p = Math.max(p, Math.abs(v));
  return out.map((v) => (v / p) * 0.6);
}

export const audio = (...channels: Float32Array[]): Audio => ({ sampleRate: SR, channels });

/** Magnitude of one frequency (Hann-windowed DFT), over the middle of the signal. */
export function level(x: Float32Array, hz: number, sr = SR): number {
  let re = 0;
  let im = 0;
  let w = 0;
  for (let i = 0; i < x.length; i++) {
    const g = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / x.length);
    re += x[i]! * g * Math.cos((2 * Math.PI * hz * i) / sr);
    im += x[i]! * g * Math.sin((2 * Math.PI * hz * i) / sr);
    w += g;
  }
  return (2 * Math.hypot(re, im)) / w;
}

/** The strongest frequency near `around` (within +-`cents`). */
export function peakHz(x: Float32Array, around: number, cents = 120, sr = SR): number {
  let best = around;
  let m = -1;
  for (let c = -cents; c <= cents; c += 1) {
    const hz = around * Math.pow(2, c / 1200);
    const l = level(x, hz, sr);
    if (l > m) {
      m = l;
      best = hz;
    }
  }
  return best;
}
export const centsOff = (a: number, b: number): number => 1200 * Math.log2(a / b);
export const rmsOf = (x: Float32Array): number => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
export const middle = (x: Float32Array, trim = 0.15): Float32Array => x.subarray(Math.round(x.length * trim), Math.round(x.length * (1 - trim)));
