/**
 * A Program is everything needed to produce the output: the original's segments and the rendered
 * cascade. `readProgram` produces any block of it, from any position. Live playback (the
 * AudioWorklet) and export call the same function, so what you export is what you heard.
 */
import type { EchoParams } from './params';
import { UNTUNED, type Tuning } from './pitch';
import { planCascade, type Fragment, type Plan } from './schedule';
import { FragmentVoices, mixRepetition, type Audio, type Resolved } from './voice';

export interface Program {
  sampleRate: number;
  total: number;
  dry: Plan['dry'];
  duck: Plan['duck'];
  dryGain: number;
  wetGain: number;
  wetAt: number;
  /** stereo */
  wet: [Float32Array, Float32Array];
}

/** MIX as two gains: both full in the middle, one fades out towards each end. */
export function mixGains(mix: number): { dry: number; wet: number } {
  const m = mix / 100;
  return { dry: Math.min(1, 2 * (1 - m)), wet: Math.min(1, 2 * m) };
}

/** Processes the finished cascade (stereo in, stereo of the same length out): Core's output FX. */
export type WetProcessor = (wet: [Float32Array, Float32Array], sampleRate: number, character: string) => [Float32Array, Float32Array];

export interface Rendered {
  plan: Plan;
  program: Program;
  method: Resolved;
}

export function renderCascade(source: Audio, selection: Fragment, p: EchoParams, voices?: FragmentVoices, process?: WetProcessor, tuning: Tuning = UNTUNED): Rendered {
  const plan = planCascade(source.channels[0]!.length, source.sampleRate, selection, p, tuning);
  const f = plan.fragment;
  const v = voices && voices.fragment.start === f.start && voices.fragment.end === f.end ? voices : new FragmentVoices(source, f);
  let wet: [Float32Array, Float32Array] = [new Float32Array(plan.wetEnd - plan.wetStart), new Float32Array(plan.wetEnd - plan.wetStart)];
  for (const rep of plan.reps) {
    if (rep.gain <= 0) continue;
    // added voices sit a little under the melody, and together they are not much louder than it
    const share = 1 / Math.sqrt(1 + 0.5 * rep.harmony.length);
    for (const st of [rep.semitones, ...rep.harmony]) {
      const gain = rep.gain * share * (st === rep.semitones ? 1 : 0.7);
      mixRepetition({ ...rep, gain }, v.pitched(st + rep.detune, rep.reversed, p, rep.hold), p, source.sampleRate, wet[0], wet[1], plan.wetStart);
    }
  }
  if (process && p.character !== 'clean') wet = process(wet, source.sampleRate, p.character);
  const g = mixGains(p.mix);
  return {
    plan,
    method: v.method(p),
    program: { sampleRate: source.sampleRate, total: plan.total, dry: plan.dry, duck: plan.duck, dryGain: g.dry, wetGain: g.wet, wetAt: plan.wetStart, wet },
  };
}

const KNEE = 0.9;
/** Leaves everything under the knee alone and bends the rest so that it never reaches full scale. */
export function softLimit(x: number): number {
  const a = Math.abs(x);
  if (a <= KNEE) return x;
  const y = KNEE + (1 - KNEE) * Math.tanh((a - KNEE) / (1 - KNEE));
  return x < 0 ? -y : y;
}

function duckGain(d: NonNullable<Plan['duck']>, frame: number): number {
  // down just before `from`, back up just after `to`
  const inside = Math.min(1, Math.max(0, (frame - (d.from - d.fade)) / d.fade), Math.max(0, (d.to + d.fade - frame) / d.fade));
  return 1 + (d.gain - 1) * inside;
}

/** Write `n` output frames starting at `from` into L and R (replacing what is there). */
export function readProgram(prog: Program, source: readonly Float32Array[], from: number, L: Float32Array, R: Float32Array, n: number): void {
  L.fill(0, 0, n);
  R.fill(0, 0, n);
  const sl = source[0]!;
  const sr = source[1] ?? sl;
  const { duck, dryGain, wetGain } = prog;
  if (dryGain > 0) {
    for (const s of prog.dry) {
      const a = Math.max(0, s.at - from);
      const b = Math.min(n, s.at + s.length - from);
      for (let i = a; i < b; i++) {
        const k = from + i - s.at;
        let g = dryGain;
        if (k < s.fadeIn) g *= (k + 1) / (s.fadeIn + 1);
        const left = s.length - 1 - k;
        if (left < s.fadeOut) g *= (left + 1) / (s.fadeOut + 1);
        if (duck) g *= duckGain(duck, from + i);
        L[i]! += sl[s.src + k]! * g;
        R[i]! += sr[s.src + k]! * g;
      }
    }
  }
  if (wetGain > 0) {
    const [wl, wr] = prog.wet;
    const a = Math.max(0, prog.wetAt - from);
    const b = Math.min(n, prog.wetAt + wl.length - from);
    for (let i = a; i < b; i++) {
      const k = from + i - prog.wetAt;
      // limited only where the cascade sounds: the original is untouched everywhere else
      L[i] = softLimit(L[i]! + wl[k]! * wetGain);
      R[i] = softLimit(R[i]! + wr[k]! * wetGain);
    }
  }
}

/** The whole output, or the part from `from` to `to`, stereo. */
export function renderProgram(prog: Program, source: readonly Float32Array[], block = 4096, from = 0, to = prog.total): [Float32Array, Float32Array] {
  const length = Math.max(0, to - from);
  const out: [Float32Array, Float32Array] = [new Float32Array(length), new Float32Array(length)];
  for (let at = 0; at < length; at += block) {
    const n = Math.min(block, length - at);
    readProgram(prog, source, from + at, out[0].subarray(at, at + n), out[1].subarray(at, at + n), n);
  }
  return out;
}

/** A program that is just a piece of the original (to hear the selection by itself). */
export function fragmentProgram(f: Fragment, sampleRate: number): Program {
  const length = f.end - f.start;
  const fade = Math.min(Math.round(0.003 * sampleRate), length >> 1);
  return { sampleRate, total: length, dry: [{ at: 0, src: f.start, length, fadeIn: fade, fadeOut: fade }], duck: null, dryGain: 1, wetGain: 0, wetAt: 0, wet: [new Float32Array(0), new Float32Array(0)] };
}
