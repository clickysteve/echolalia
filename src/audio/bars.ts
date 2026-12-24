/**
 * The export as a loop of whole bars (4/4) at the tempo: the repetitions on the grid, and what
 * rings on past the last bar line brought round to the start, as it would be on the next time.
 */
import { onsets, renderProgram, type EchoParams, type Plan, type Program } from '../engine';
import { soundStart } from './trim';

const BEATS = 4;
/** the original is faded where the loop cuts it off */
const FADE = 0.003;

/** `alone`: the repetitions only, the first one on the downbeat. Otherwise the original leads in. */
export function renderBars(program: Program, source: readonly Float32Array[], plan: Plan, params: EchoParams, alone: boolean): [Float32Array, Float32Array] {
  const sr = plan.sampleRate;
  const beat = (60 / params.bpm) * sr;
  const anchor = params.anchor === 'end' ? plan.fragment.end : plan.fragment.start;
  // the grid as written: HUMAN moves the repetitions about it, not the bar lines
  const times = onsets(params, params.repeats);
  const first = anchor + Math.round(times[0]! * sr);
  const last = anchor + Math.round(times[params.repeats]! * sr);

  const dry = alone ? null : renderProgram({ ...program, wetGain: 0 }, source);
  // a whole number of beats before the first repetition, enough to hold what leads up to it
  const lead = dry ? Math.max(0, Math.ceil((first - soundStart(dry, 0, plan.total, sr)) / beat)) : 0;
  const start = first - Math.round(lead * beat);
  const bars = Math.max(1, Math.ceil((last - start) / (beat * BEATS) - 1e-4));
  const length = Math.round(bars * BEATS * beat);

  const wet = renderProgram({ ...program, dryGain: 0, wetGain: alone ? 1 : program.wetGain }, source, undefined, plan.wetStart, plan.wetEnd);
  const out: [Float32Array, Float32Array] = [new Float32Array(length), new Float32Array(length)];
  const fade = Math.round(FADE * sr);
  out.forEach((o, side) => {
    if (dry) {
      for (let i = Math.max(0, -start); i < length && start + i < plan.total; i++) {
        const left = start + length < plan.total ? Math.min(1, (length - i) / fade) : 1;
        o[i] = dry[side]![start + i]! * left;
      }
    }
    const w = wet[side]!;
    for (let i = 0; i < w.length; i++) {
      const at = (((plan.wetStart - start + i) % length) + length) % length;
      o[at] = o[at]! + w[i]!;
    }
  });
  // the sum is past the limiter: turned down as a whole, if it would clip
  let peak = 0;
  for (const o of out) for (const v of o) peak = Math.max(peak, Math.abs(v));
  if (peak > 1) for (const o of out) for (let i = 0; i < o.length; i++) o[i] = o[i]! / peak;
  return out;
}
