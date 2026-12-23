/**
 * From settings to a plan: when each repetition starts, how long it sounds, its pitch, level and
 * place, and what the original recording does meanwhile. Pure arithmetic in frames; no audio.
 */
import { MAX_REPEATS, STEPS, type EchoParams, type Step } from './params';
import { encodeTuning, UNTUNED, type Tuning } from './pitch';
import { doubles, engine, scratch } from './wasm';

/** A half-open range of frames in the source. */
export interface Fragment {
  start: number;
  end: number;
}

export interface Repetition {
  index: number;
  /** output frame */
  start: number;
  /** frames it sounds for */
  length: number;
  semitones: number;
  /** HUMAN: how far off the note it is, in semitones */
  detune: number;
  /** other pitches sounding with it */
  harmony: number[];
  gain: number;
  step: Step;
  /** frames that later steps hold it on for */
  hold: number;
  /** -1 left .. 1 right */
  pan: number;
  reversed: boolean;
}

/** A stretch of the source placed on the output timeline. */
export interface DrySegment {
  /** output frame */
  at: number;
  /** source frame */
  src: number;
  length: number;
  fadeIn: number;
  fadeOut: number;
}

export interface Plan {
  sampleRate: number;
  fragment: Fragment;
  reps: Repetition[];
  dry: DrySegment[];
  /** the original turned down while the cascade plays */
  duck: { from: number; to: number; gain: number; fade: number } | null;
  /** output range the repetitions occupy */
  wetStart: number;
  wetEnd: number;
  /** output length */
  total: number;
}

/** The gap between repetitions, in seconds. */
export const stepSeconds = (p: EchoParams): number => scratch((s) => engine().step!(s.params(p)));

/** Onsets of `count` repetitions in seconds after the anchor, plus the one after the last (where the bar "resolves"). */
export function onsets(p: EchoParams, count: number): number[] {
  return scratch((s) => {
    const out = s.doubles(count + 1);
    engine().onsetsOf!(s.params(p), count, out);
    return [...doubles(out, count + 1)];
  });
}

/** The level of each repetition, 1 = as loud as the fragment. */
export function levelsOf(p: EchoParams, count: number): number[] {
  return scratch((s) => {
    const out = s.doubles(count);
    engine().levels!(s.params(p), count, out);
    return [...doubles(out, count)];
  });
}
/** The levels now, as an editable list in % (what you hear, then its last value to full length). */
export function toLevels(p: EchoParams): number[] {
  if (p.volume === 'draw') return [...p.levels];
  const now = levelsOf(p, p.repeats).map((g) => Math.round(g * 100));
  return Array.from({ length: MAX_REPEATS }, (_, i) => now[Math.min(i, now.length - 1)]!);
}

/** Clamp a selection to the source and to the allowed fragment length. */
export function clampFragment(f: Fragment, frames: number, sampleRate: number): Fragment {
  return scratch((s) => {
    const out = s.doubles(2);
    engine().clampTo!(f.start, f.end, frames, sampleRate, out);
    const [start, end] = doubles(out, 2);
    return { start: start!, end: end! };
  });
}

/** Enough numbers for any plan. */
const REP_SIZE = 12;
export const PLAN_SIZE = 11 + REP_SIZE * MAX_REPEATS + 1 + 5 * 2;

/** The engine's `writePlan`, read back. */
export function decodePlan(v: Float64Array, sampleRate: number): Plan {
  const [start, end, wetStart, wetEnd, total, ducks, from, to, gain, fade, count] = v as unknown as number[];
  let at = 11;
  const reps = Array.from({ length: count! }, (_, index): Repetition => {
    const [s, length, semitones, detune, voices, a, b, g, step, hold, pan, reversed] = v.subarray(at, (at += REP_SIZE)) as unknown as number[];
    return { index, start: s!, length: length!, semitones: semitones! + 0, detune: detune!, harmony: [a!, b!].slice(0, voices), gain: g!, step: STEPS[step!]!, hold: hold!, pan: pan! + 0, reversed: reversed === 1 };
  });
  const dry = Array.from({ length: v[at++]! }, (): DrySegment => {
    const [a, src, length, fadeIn, fadeOut] = v.subarray(at, (at += 5)) as unknown as number[];
    return { at: a!, src: src!, length: length!, fadeIn: fadeIn!, fadeOut: fadeOut! };
  });
  return {
    sampleRate,
    fragment: { start: start!, end: end! },
    reps,
    dry,
    duck: ducks ? { from: from!, to: to!, gain: gain!, fade: fade! } : null,
    wetStart: wetStart!,
    wetEnd: wetEnd!,
    total: total!,
  };
}

export function planCascade(sourceFrames: number, sampleRate: number, selection: Fragment, p: EchoParams, tuning: Tuning = UNTUNED): Plan {
  return scratch((s) => {
    const out = s.doubles(PLAN_SIZE);
    engine().plan!(s.params(p), sourceFrames, sampleRate, selection.start, selection.end, ...encodeTuning(tuning), out);
    return decodePlan(doubles(out, PLAN_SIZE), sampleRate);
  });
}

/** The source frame sounding (dry) at an output frame, or null while the original is paused. */
export function outputToSource(plan: Pick<Plan, 'dry'>, frame: number): number | null {
  for (const s of plan.dry) if (frame >= s.at && frame < s.at + s.length) return s.src + frame - s.at;
  return null;
}

/** Where a source frame lands in the output. */
export function sourceToOutput(plan: Pick<Plan, 'dry'>, frame: number): number {
  for (const s of plan.dry) if (frame >= s.src && frame < s.src + s.length) return s.at + frame - s.src;
  const l = plan.dry[plan.dry.length - 1]!;
  return l.at + l.length;
}
