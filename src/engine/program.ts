/**
 * A Program is everything needed to produce the output: the original's segments and the rendered
 * cascade. The engine reads any block of it, from any position. Live playback (the AudioWorklet)
 * and export use the same function, so what you export is what you heard.
 */
import { CHARACTER_IDS, type EchoParams } from './params';
import { encodeKey, type Key, type Tuning } from './pitch';
import { clampFragment, decodePlan, PLAN_SIZE, type Fragment, type Plan } from './schedule';
import { FragmentVoices, RESOLVED, type Audio, type Resolved } from './voice';
import { doubles, engine, floats, scratch } from './wasm';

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
  return scratch((s) => {
    const out = s.doubles(2);
    engine().mixOf!(mix, out);
    const [dry, wet] = doubles(out, 2);
    return { dry: dry!, wet: wet! };
  });
}

/** CHARACTER on its own: a copy of a stereo signal, finished. (A cascade has it already.) */
export function applyCharacter(wet: readonly [Float32Array, Float32Array], sampleRate: number, character: string): [Float32Array, Float32Array] {
  return scratch((s) => {
    const n = wet[0].length;
    const [l, r] = [s.floats(n, wet[0]), s.floats(n, wet[1])];
    engine().finish!(Math.max(0, (CHARACTER_IDS as readonly string[]).indexOf(character)), sampleRate, l, r, n);
    return [floats(l, n).slice(), floats(r, n).slice()];
  });
}

export const SHAPE_BINS = 64;

export interface Rendered {
  plan: Plan;
  program: Program;
  method: Resolved;
  tuning: Tuning;
  /** each repetition's outline (peaks, 0..1 of the fragment's own peak), then the fragment's */
  shapes: Float32Array[];
}

/** `song`: the key of the recording. The fragment's own note the engine hears for itself. */
export function renderCascade(source: Audio, selection: Fragment, p: EchoParams, voices?: FragmentVoices, song: Key | null = null): Rendered {
  const { sampleRate } = source;
  const frames = source.channels[0]!.length;
  const f = clampFragment(selection, frames, sampleRate);
  const mine = voices && voices.fragment.start === f.start && voices.fragment.end === f.end ? null : new FragmentVoices(source, f);
  const v = mine ?? voices!;
  const e = engine();
  const cascade = scratch((s) => e.cascadeNew!(v.handle, frames, s.params(p), encodeKey(song)));
  try {
    return scratch((s) => {
      const at = s.doubles(PLAN_SIZE);
      e.cascadePlan!(cascade, at);
      const plan = decodePlan(doubles(at, PLAN_SIZE), sampleRate);
      const all = s.floats((plan.reps.length + 1) * SHAPE_BINS);
      e.cascadeShapes!(cascade, v.handle, all);
      const g = mixGains(p.mix);
      const wet = [0, 1].map((side) => floats(e.cascadeWet!(cascade, side), plan.wetEnd - plan.wetStart).slice()) as [Float32Array, Float32Array];
      return {
        plan,
        method: RESOLVED[e.cascadeMethod!(cascade)]!,
        tuning: { note: v.note, song },
        shapes: Array.from({ length: plan.reps.length + 1 }, (_, i) => floats(all + i * SHAPE_BINS * 4, SHAPE_BINS).slice()),
        program: { sampleRate, total: plan.total, dry: plan.dry, duck: plan.duck, dryGain: g.dry, wetGain: g.wet, wetAt: plan.wetStart, wet },
      };
    });
  } finally {
    e.cascadeFree!(cascade);
    mine?.free();
  }
}

/** Hand a program to the engine. The caller frees it. */
export function uploadProgram(p: Program): number {
  const e = engine();
  const d = p.duck;
  const numbers = [p.total, p.dryGain, p.wetGain, p.wetAt, d ? 1 : 0, d?.from ?? 0, d?.to ?? 0, d?.gain ?? 1, d?.fade ?? 1, p.dry.length, ...p.dry.flatMap((s) => [s.at, s.src, s.length, s.fadeIn, s.fadeOut])];
  const n = p.wet[0].length;
  const handle = scratch((s) => e.programNew!(s.doubles(numbers.length, numbers), n));
  p.wet.forEach((w, side) => floats(e.programWet!(handle, side), n).set(w));
  return handle;
}

/** Only the part of the source that a block needs goes through the engine's memory. */
function readUploaded(handle: number, source: readonly Float32Array[], from: number, L: Float32Array, R: Float32Array, n: number): void {
  scratch((s) => {
    const e = engine();
    const w = s.doubles(2);
    e.programWindow!(handle, from, n, w);
    const [a, b] = doubles(w, 2) as unknown as [number, number];
    const l = s.floats(b - a, source[0]!.subarray(a, b));
    const r = source[1] ? s.floats(b - a, source[1].subarray(a, b)) : l;
    const [outL, outR] = [s.floats(n), s.floats(n)];
    e.programRead!(handle, l, r, a, from, outL, outR, n);
    L.set(floats(outL, n));
    R.set(floats(outR, n));
  });
}

/** Write `n` output frames starting at `from` into L and R (replacing what is there). */
export function readProgram(prog: Program, source: readonly Float32Array[], from: number, L: Float32Array, R: Float32Array, n: number): void {
  const handle = uploadProgram(prog);
  readUploaded(handle, source, from, L, R, n);
  engine().programFree!(handle);
}

/** The whole output, or the part from `from` to `to`, stereo. */
export function renderProgram(prog: Program, source: readonly Float32Array[], block = 65536, from = 0, to = prog.total): [Float32Array, Float32Array] {
  const length = Math.max(0, to - from);
  const out: [Float32Array, Float32Array] = [new Float32Array(length), new Float32Array(length)];
  const handle = uploadProgram(prog);
  for (let at = 0; at < length; at += block) {
    const n = Math.min(block, length - at);
    readUploaded(handle, source, from + at, out[0].subarray(at, at + n), out[1].subarray(at, at + n), n);
  }
  engine().programFree!(handle);
  return out;
}

/** A program that is just a piece of the original (to hear the selection by itself). */
export function fragmentProgram(f: Fragment, sampleRate: number): Program {
  const length = f.end - f.start;
  const fade = Math.min(Math.round(0.003 * sampleRate), length >> 1);
  return { sampleRate, total: length, dry: [{ at: 0, src: f.start, length, fadeIn: fade, fadeOut: fade }], duck: null, dryGain: 1, wetGain: 0, wetAt: 0, wet: [new Float32Array(0), new Float32Array(0)] };
}
