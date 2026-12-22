/**
 * The built-in demo: a small synthetic singer (a glottal pulse through five formants) singing
 * "to-day-ay" twice, so there is something to repeat before anything has been loaded. Generated,
 * so there is no recording to license.
 */
import type { Audio } from './voice';

interface Vowel {
  f: number[];
  a: number[];
}
const OO: Vowel = { f: [320, 870, 2240, 3200, 4100], a: [1, 0.32, 0.1, 0.05, 0.02] };
const EH: Vowel = { f: [560, 1840, 2480, 3350, 4200], a: [1, 0.5, 0.35, 0.16, 0.06] };
const EE: Vowel = { f: [330, 2150, 2850, 3500, 4300], a: [1, 0.4, 0.34, 0.18, 0.06] };
const AH: Vowel = { f: [740, 1180, 2560, 3300, 4200], a: [1, 0.62, 0.22, 0.12, 0.05] };
const BW = [70, 95, 130, 190, 260];

interface Note {
  t: number;
  dur: number;
  midi: number;
  from: Vowel;
  to: Vowel;
  /** when in the note (0..1) the vowel reaches `to` */
  glide: number;
  /** consonant burst before it: loudness and brightness (Hz) */
  burst?: [number, number];
}

const PHRASE: Note[] = [
  { t: 0.1, dur: 0.2, midi: 57, from: OO, to: OO, glide: 1, burst: [0.5, 5200] },
  { t: 0.36, dur: 0.62, midi: 64, from: EH, to: EE, glide: 0.75, burst: [0.3, 3600] },
  { t: 1.6, dur: 0.2, midi: 57, from: OO, to: OO, glide: 1, burst: [0.5, 5200] },
  { t: 1.86, dur: 0.2, midi: 62, from: AH, to: AH, glide: 1, burst: [0.3, 3600] },
  { t: 2.12, dur: 0.78, midi: 61, from: EH, to: EE, glide: 0.8, burst: [0.3, 3600] },
];
const SECONDS = 4;

export function demoVoice(sampleRate = 44100): Audio {
  const n = Math.round(SECONDS * sampleRate);
  const out = new Float32Array(n);
  let seed = 0x1a2b3c;
  const noise = (): number => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 0x80000000 - 1;
  };
  for (const note of PHRASE) {
    const at = Math.round(note.t * sampleRate);
    const len = Math.round(note.dur * sampleRate);
    const y1 = new Float64Array(5);
    const y2 = new Float64Array(5);
    let phase = 0;
    let lp = 0;
    const tail = Math.round(0.05 * sampleRate);
    for (let i = 0; i < len + tail; i++) {
      const s = i / sampleRate;
      const x = Math.min(1, i / len / note.glide);
      const k = x * x * (3 - 2 * x);
      // a scoop into the note, then a vibrato that takes a moment to arrive
      const cents = -90 * Math.exp(-s / 0.035) + 22 * Math.min(1, Math.max(0, (s - 0.18) / 0.25)) * Math.sin(2 * Math.PI * 5.4 * s);
      const f0 = 440 * Math.pow(2, (note.midi - 69) / 12 + cents / 1200);
      phase += f0 / sampleRate;
      if (phase >= 1) phase -= 1;
      // Rosenberg-style glottal flow, differentiated, plus a little breath
      const flow = phase < 0.42 ? 0.5 - 0.5 * Math.cos((Math.PI * phase) / 0.42) : phase < 0.6 ? Math.cos((Math.PI * (phase - 0.42)) / 0.36) : 0;
      const env = Math.min(1, s / 0.02) * Math.min(1, Math.max(0, (len + tail - i) / (0.09 * sampleRate)));
      const breath = noise() * 0.012 * (0.4 + flow);
      const pulse = flow - lp + breath;
      lp = flow;
      let v = 0;
      for (let j = 0; j < 5; j++) {
        const f = note.from.f[j]! + (note.to.f[j]! - note.from.f[j]!) * k;
        const a = note.from.a[j]! + (note.to.a[j]! - note.from.a[j]!) * k;
        const r = Math.exp((-Math.PI * BW[j]!) / sampleRate);
        const w = (2 * Math.PI * f) / sampleRate;
        const y = pulse * (1 - r) * 4 + 2 * r * Math.cos(w) * y1[j]! - r * r * y2[j]!;
        y2[j] = y1[j]!;
        y1[j] = y;
        v += y * a * (j % 2 ? -1 : 1);
      }
      if (at + i < n) out[at + i]! += v * env;
    }
    if (note.burst) {
      const [level, hz] = note.burst;
      const m = Math.round(0.035 * sampleRate);
      let b1 = 0;
      let b2 = 0;
      const r = 0.93;
      const c = 2 * r * Math.cos((2 * Math.PI * hz) / sampleRate);
      for (let i = 0; i < m; i++) {
        const y = noise() * 0.12 + c * b1 - r * r * b2;
        b2 = b1;
        b1 = y;
        const p = at - m + i;
        if (p >= 0) out[p]! += y * level * 0.16 * Math.exp(-i / (0.3 * m)) * Math.min(1, i / 30);
      }
    }
  }
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  for (let i = 0; i < n; i++) out[i] = (out[i]! / peak) * 0.6;
  return { sampleRate, channels: [out] };
}

/** The built-in drummer: two bars at 100 BPM, with a hole at the end to put a fill in. */
export function demoDrums(sampleRate = 44100): Audio {
  const step = 60 / 100 / 4;
  const out = new Float32Array(Math.round(33 * step * sampleRate));
  let seed = 0x51ab3;
  const noise = (): number => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 0x80000000 - 1;
  };
  const hit = (at: number, seconds: number, level: number, sound: (s: number) => number): void => {
    const from = Math.round(at * step * sampleRate);
    for (let i = 0; i < seconds * sampleRate && from + i < out.length; i++) out[from + i]! += level * sound(i / sampleRate);
  };
  const kick = (at: number, level = 1): void => hit(at, 0.32, level, (s) => Math.sin(2 * Math.PI * (48 * s + 3.2 * (1 - Math.exp(-s / 0.022)))) * Math.exp(-s / 0.09));
  const snare = (at: number, level = 1): void => {
    let a = 0;
    let b = 0;
    hit(at, 0.24, level * 0.8, (s) => {
      // rattle: noise around 2 kHz; body: two notes of the skin
      const y = noise() * 0.42 + 1.55 * a - 0.68 * b;
      b = a;
      a = y;
      return y * 0.42 * Math.exp(-s / 0.055) + (Math.sin(2 * Math.PI * 188 * s) + 0.6 * Math.sin(2 * Math.PI * 331 * s)) * 0.5 * Math.exp(-s / 0.035);
    });
  };
  const hat = (at: number, level = 1): void => {
    let a = 0;
    let b = 0;
    hit(at, 0.06, level * 0.2, (s) => {
      const x = noise();
      const y = x - 2 * a + b;
      b = a;
      a = x;
      return y * Math.exp(-s / 0.012);
    });
  };
  for (const bar of [0, 16]) {
    for (const s of [0, 7, 10]) kick(bar + s, s === 7 ? 0.7 : 1);
    snare(bar + 4);
    // the last snare is left ringing: everything after it is yours
    snare(bar + 12);
    for (let s = 2; s < (bar ? 12 : 16); s += 4) hat(bar + s, 1);
  }
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  for (let i = 0; i < out.length; i++) out[i] = (out[i]! / peak) * 0.8;
  return { sampleRate, channels: [out] };
}
