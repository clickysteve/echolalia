/**
 * From settings to a plan: when each repetition starts, how long it sounds, its pitch, level and
 * place, and what the original recording does meanwhile. Pure arithmetic in frames; no audio.
 */
import { clamp, DIVISIONS, MAX_FRAGMENT_SECONDS, MAX_REPEATS, MIN_FRAGMENT_SECONDS, RHYTHMS, type EchoParams, type Step } from './params';
import { harmonyNotes, patternOffsets, semitonesToRatio, UNTUNED, type Tuning } from './pitch';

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
export function stepSeconds(p: Pick<EchoParams, 'sync' | 'bpm' | 'division' | 'ms'>): number {
  return p.sync ? (60 / p.bpm) * DIVISIONS[p.division] : p.ms / 1000;
}

/**
 * Onsets of `count` repetitions in seconds after the anchor, plus the one after the last (where the
 * bar "resolves"). The fragment itself is on the beat; RHYTHM counts steps from there, and SWING
 * delays the odd ones.
 */
export function onsets(p: EchoParams, count: number): number[] {
  const out: number[] = [];
  const steps: readonly number[] = RHYTHMS[p.rhythm];
  const first = p.anchor === 'end' ? 0 : 1;
  let gap = stepSeconds(p);
  let step = first ? steps[0]! : 0;
  let t = gap * step;
  for (let i = 0; i <= count; i++) {
    // where the original carries on is never swung
    out.push(step % 2 && i < count ? t + (p.swing / 200) * gap : t);
    if (p.anchor === 'start' || i > 0) gap *= 1 - p.rush / 100;
    // the floor keeps a long accelerando rhythmic instead of collapsing into one lump
    gap = Math.max(0.01, gap);
    const n = steps[(i + first) % steps.length]!;
    step += n;
    t += gap * n;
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

/**
 * The level of each repetition, 1 = as loud as the fragment. Nothing is louder than that:
 * GROWS climbs up to it.
 */
export function levelsOf(p: Pick<EchoParams, 'volume' | 'decay' | 'levels' | 'rhythm' | 'anchor' | 'sync' | 'division'>, count: number): number[] {
  const keep = 1 - p.decay / 100;
  const middle = (count - 1) / 2;
  const rhythm = RHYTHMS[p.rhythm].length;
  // straight notes are felt in fours, triplets in threes, a rhythm once each time round
  const group = rhythm > 1 ? rhythm : p.sync && p.division.endsWith('T') ? 3 : 4;
  return Array.from({ length: count }, (_, i) => {
    const away = Math.floor(Math.abs(i - middle));
    switch (p.volume) {
      case 'grow':
        return Math.pow(keep, count - 1 - i);
      case 'swell':
        return Math.pow(keep, away);
      case 'dip':
        return Math.pow(keep, Math.floor(middle) - away);
      case 'accent':
        // counted from the fragment, which has the first beat (unless the count starts at its end)
        return (i + (p.anchor === 'end' ? 0 : 1)) % group ? Math.pow(keep, 3) : 1;
      case 'draw':
        return (p.levels[i] ?? 100) / 100;
      default:
        return Math.pow(keep, i);
    }
  });
}
/** The levels now, as an editable list in % (what you hear, then its last value to full length). */
export function toLevels(p: EchoParams): number[] {
  if (p.volume === 'draw') return [...p.levels];
  const now = levelsOf(p, p.repeats).map((g) => Math.round(g * 100));
  return Array.from({ length: MAX_REPEATS }, (_, i) => now[Math.min(i, now.length - 1)]!);
}

/** -1..1, always the same for the same repetition: HUMAN is uneven, but not different every time. */
function wobble(i: number, salt: number): number {
  let h = Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(salt, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 0x80000000 - 1;
}

const DUCK_GAIN = Math.pow(10, -12 / 20);

export function planCascade(sourceFrames: number, sampleRate: number, selection: Fragment, p: EchoParams, tuning: Tuning = UNTUNED): Plan {
  const fragment = clampFragment(selection, sourceFrames, sampleRate);
  const natural = fragment.end - fragment.start;
  const anchor = p.anchor === 'end' ? fragment.end : fragment.start;
  // rounded from exact times, so rounding never accumulates into drift
  const times = onsets(p, p.repeats);
  const human = p.human / 100;
  const at = times.map((t, i) => {
    // never so far that two change places, and never the point where the original carries on
    const loose = i < p.repeats ? human * wobble(i, 1) * Math.min(0.03, 0.2 * (times[i + 1]! - t)) : 0;
    return anchor + Math.round((p.anchor === 'end' ? Math.max(0, t + loose) : t + loose) * sampleRate);
  });
  const gains = levelsOf(p, p.repeats);
  const pitches = patternOffsets(p, p.repeats, tuning);
  const { steps } = p;
  /** the last step that repetition `i` is held through (itself, when it is not) */
  const through = (i: number): number => {
    let k = i;
    while (steps[i] === 'note' && k + 1 < p.repeats && steps[k + 1] === 'hold') k++;
    return k;
  };
  const longest = Math.round(MAX_FRAGMENT_SECONDS * sampleRate);
  const reps = pitches.map((semitones, i): Repetition => {
    const start = at[i]!;
    const detune = human * wobble(i, 2) * 0.2;
    const harmony = harmonyNotes(p, semitones, tuning);
    const to = through(i);
    // tape has no way to make a sound longer: held, it only rings on
    const hold = p.mode === 'tape' ? 0 : Math.min(longest, at[to]! - start);
    const full = p.mode === 'tape' ? Math.max(1, Math.round(natural / semitonesToRatio(semitones + detune))) : natural + hold;
    const last = to === p.repeats - 1;
    return {
      index: i,
      start,
      length: p.tails === 'cut' && !last ? Math.min(full, at[to + 1]! - start) : full,
      semitones,
      detune,
      harmony,
      step: steps[i]!,
      hold,
      gain: steps[i] !== 'note' ? 0 : gains[i]! * (1 - human * 0.2 * (1 + wobble(i, 3))),
      pan: panAt(p, i, p.repeats),
      reversed: p.reverse === 'all' || (p.reverse === 'alternate' && i % 2 === 0),
    };
  });
  const wetStart = reps.reduce((m, r) => Math.min(m, r.start), Infinity);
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
  return { sampleRate, fragment, reps, dry, duck, wetStart, wetEnd, total: Math.max(lastDry.at + lastDry.length, wetEnd) };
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
