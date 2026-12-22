/**
 * From settings to a plan: when each repetition starts, how long it sounds, its pitch, level and
 * place, and what the original recording does meanwhile. Pure arithmetic in frames; no audio.
 */
import { clamp, DIVISIONS, MAX_FRAGMENT_SECONDS, MIN_FRAGMENT_SECONDS, type EchoParams } from './params';
import { patternOffsets, semitonesToRatio } from './pitch';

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
  gain: number;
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
  /** the note the fragment is on (MIDI, with cents as a fraction), or null when it has no clear one */
  sung: number | null;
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
export function stepSeconds(p: Pick<EchoParams, 'sync' | 'bpm' | 'division' | 'ms'>): number {
  return p.sync ? (60 / p.bpm) * DIVISIONS[p.division] : p.ms / 1000;
}

/** Onsets of `count` repetitions in seconds after the anchor, plus the one after the last (where the bar "resolves"). */
export function onsets(p: EchoParams, count: number): number[] {
  const out: number[] = [];
  let gap = stepSeconds(p);
  let t = p.anchor === 'end' ? 0 : gap;
  for (let i = 0; i <= count; i++) {
    out.push(t);
    if (p.anchor === 'start' || i > 0) gap *= 1 - p.rush / 100;
    // the floor keeps a long accelerando rhythmic instead of collapsing into one lump
    gap = Math.max(0.01, gap);
    t += gap;
  }
  return out;
}

/** Clamp a selection to the source and to the allowed fragment length. */
export function clampFragment(f: Fragment, frames: number, sampleRate: number): Fragment {
  const min = Math.min(frames, Math.max(1, Math.round(MIN_FRAGMENT_SECONDS * sampleRate)));
  const max = Math.round(MAX_FRAGMENT_SECONDS * sampleRate);
  const a = Math.round(Math.min(f.start, f.end));
  const b = Math.round(Math.max(f.start, f.end));
  const start = clamp(a, 0, frames - min);
  return { start, end: clamp(b, start + min, Math.min(frames, start + max)) };
}

export function panAt(p: Pick<EchoParams, 'spread' | 'spreadShape'>, i: number, count: number): number {
  const amount = p.spread / 100;
  const side = i % 2 ? 1 : -1;
  if (p.spreadShape === 'sweep') return count > 1 ? amount * ((2 * i) / (count - 1) - 1) : 0;
  if (p.spreadShape === 'widen') return side * amount * ((i + 1) / count);
  return side * amount;
}

const DUCK_GAIN = Math.pow(10, -12 / 20);

export function planCascade(sourceFrames: number, sampleRate: number, selection: Fragment, p: EchoParams, sung: number | null = null): Plan {
  const fragment = clampFragment(selection, sourceFrames, sampleRate);
  const natural = fragment.end - fragment.start;
  const anchor = p.anchor === 'end' ? fragment.end : fragment.start;
  // rounded from exact times, so rounding never accumulates into drift
  const at = onsets(p, p.repeats).map((t) => anchor + Math.round(t * sampleRate));
  const pitches = patternOffsets(p, p.repeats, sung);
  const reps = pitches.map((semitones, i): Repetition => {
    const start = at[i]!;
    const full = p.mode === 'tape' ? Math.max(1, Math.round(natural / semitonesToRatio(semitones))) : natural;
    const last = i === p.repeats - 1;
    return {
      index: i,
      start,
      length: p.tails === 'cut' && !last ? Math.min(full, at[i + 1]! - start) : full,
      semitones,
      gain: Math.pow(1 - p.decay / 100, i),
      pan: panAt(p, i, p.repeats),
      reversed: p.reverse === 'all' || (p.reverse === 'alternate' && i % 2 === 0),
    };
  });
  const wetStart = reps[0]!.start;
  const wetEnd = reps.reduce((m, r) => Math.max(m, r.start + r.length), 0);
  const resume = at[p.repeats]!;
  const fade = Math.round(0.006 * sampleRate);

  let dry: DrySegment[] = [{ at: 0, src: 0, length: sourceFrames, fadeIn: 0, fadeOut: 0 }];
  let duck: Plan['duck'] = null;
  if (p.original === 'insert') {
    // open a gap after the fragment, on the grid, and carry on afterwards
    const cut = fragment.end;
    if (resume > cut) {
      dry = [{ at: 0, src: 0, length: cut, fadeIn: 0, fadeOut: Math.min(fade, cut) }];
      const rest = sourceFrames - cut;
      if (rest > 0) dry.push({ at: resume, src: cut, length: rest, fadeIn: Math.min(fade, rest), fadeOut: 0 });
    }
  } else if (p.original !== 'mix') {
    duck = { from: wetStart, to: resume, gain: p.original === 'cut' ? 0 : DUCK_GAIN, fade };
  }
  const lastDry = dry[dry.length - 1]!;
  return { sampleRate, fragment, sung, reps, dry, duck, wetStart, wetEnd, total: Math.max(lastDry.at + lastDry.length, wetEnd) };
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
