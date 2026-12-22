/**
 * One repetition as audio: the original fragment, re-pitched, with its envelope. Always made from
 * the original fragment, never from the previous repetition, so the tenth is as clean as the first.
 */
import type { EchoParams } from './params';
import { fixedGrid, pitchMarks, psola } from './dsp/psola';
import { trackPeriods, type PeriodTrack } from './dsp/period';
import { resample } from './dsp/sinc';
import { Envelopes, vocoder } from './dsp/vocoder';
import { semitonesToRatio } from './pitch';
import type { Fragment, Repetition } from './schedule';

export interface Audio {
  sampleRate: number;
  /** one (mono) or two channels of equal length */
  channels: Float32Array[];
}

/** The method a fragment gets, and (for the interface) why. */
export type Resolved = 'tape' | 'voice' | 'chord' | 'grain';

/** Voiced share above which AUTO treats a fragment as a single voice. */
const VOICED = 0.7;
const GRAIN_SECONDS = 0.022;
/** real audio kept around the fragment, so filters and windows see no artificial edge */
const PAD_SECONDS = 0.06;
/** rendered pitches kept (dragging a slider back and forth is then instant) */
const CACHE = 160;

const mono = (ch: readonly Float32Array[]): Float32Array => {
  if (ch.length === 1) return ch[0]!;
  const out = new Float32Array(ch[0]!.length);
  for (const c of ch) for (let i = 0; i < out.length; i++) out[i]! += c[i]! / ch.length;
  return out;
};

const rms = (ch: readonly Float32Array[], from: number, length: number): number => {
  let s = 0;
  for (const c of ch) for (let i = from; i < from + length; i++) s += (c[i] ?? 0) ** 2;
  return Math.sqrt(s / Math.max(1, length * ch.length));
};

/** A fragment of a source, ready to be re-pitched any number of times. */
export class FragmentVoices {
  readonly length: number;
  private readonly pad: number;
  private readonly forward: Float32Array[];
  private readonly backward: Float32Array[];
  private readonly level: number;
  private tracks = new Map<boolean, { track: PeriodTrack; marks: number[] }>();
  private envelopes = new Map<boolean, Envelopes>();
  private cache = new Map<string, Float32Array[]>();

  constructor(source: Audio, readonly fragment: Fragment) {
    this.length = fragment.end - fragment.start;
    this.pad = Math.round(PAD_SECONDS * source.sampleRate);
    this.sampleRate = source.sampleRate;
    this.forward = source.channels.map((c) => {
      const out = new Float32Array(this.length + 2 * this.pad);
      const from = fragment.start - this.pad;
      const a = Math.max(0, from);
      out.set(c.subarray(a, Math.min(c.length, fragment.end + this.pad)), a - from);
      return out;
    });
    this.backward = this.forward.map((c) => c.slice().reverse());
    this.level = rms(this.forward, this.pad, this.length);
  }
  readonly sampleRate: number;

  private cycles(reversed: boolean): { track: PeriodTrack; marks: number[] } {
    let t = this.tracks.get(reversed);
    if (!t) {
      const x = mono(reversed ? this.backward : this.forward);
      const track = trackPeriods(x, this.sampleRate);
      t = { track, marks: pitchMarks(x, track) };
      this.tracks.set(reversed, t);
    }
    return t;
  }

  /** How much of the fragment has one clear pitch, 0..1. */
  get voiced(): number {
    return this.cycles(false).track.voiced;
  }

  /** The note it is on, as a MIDI number with its fraction, or null if it has no one clear pitch. */
  get note(): number | null {
    const { track } = this.cycles(false);
    if (track.voiced < 0.5) return null;
    const inside = [...track.periods].filter((_, i) => i * track.hop >= this.pad && i * track.hop < this.pad + this.length).sort((a, b) => a - b);
    const period = inside[inside.length >> 1];
    return period ? 69 + 12 * Math.log2(this.sampleRate / period / 440) : null;
  }

  method(p: Pick<EchoParams, 'mode' | 'method'>): Resolved {
    if (p.mode === 'tape') return 'tape';
    if (p.method !== 'auto') return p.method;
    return this.voiced >= VOICED ? 'voice' : 'chord';
  }

  /** The whole fragment at a pitch, without envelope: cached, so do not modify it. */
  pitched(semitones: number, reversed: boolean, p: Pick<EchoParams, 'mode' | 'method' | 'formant'>): Float32Array[] {
    const how = this.method(p);
    const key = `${how}|${semitones}|${reversed}|${how === 'tape' ? '' : p.formant}`;
    const hit = this.cache.get(key);
    if (hit) {
      this.cache.delete(key);
      this.cache.set(key, hit);
      return hit;
    }
    const src = reversed ? this.backward : this.forward;
    const ratio = semitonesToRatio(semitones);
    let out: Float32Array[];
    if (how === 'tape') {
      const len = Math.max(1, Math.round(this.length / ratio));
      out = src.map((c) => resample(c, this.pad, ratio, len));
    } else if (semitones === 0 && how !== 'grain') {
      out = src.map((c) => c.slice(this.pad, this.pad + this.length));
    } else {
      const formantRatio = Math.pow(ratio, 1 - p.formant / 100);
      if (how === 'chord') {
        let env = this.envelopes.get(reversed);
        if (!env) this.envelopes.set(reversed, (env = new Envelopes(src, this.sampleRate)));
        out = vocoder(src, this.pad, this.length, this.sampleRate, ratio, formantRatio, env);
      }
      else {
        const cycles = how === 'grain' ? fixedGrid(src[0]!.length, GRAIN_SECONDS * this.sampleRate) : this.cycles(reversed);
        out = psola(src, this.pad, this.length, { ratio, formantRatio, ...cycles });
      }
      // overlapping more or fewer cycles changes the level: match the fragment's own loudness
      const now = rms(out, 0, this.length);
      const g = now > 1e-6 ? Math.min(4, this.level / now) : 1;
      for (const c of out) for (let i = 0; i < c.length; i++) c[i]! *= g;
    }
    this.cache.set(key, out);
    if (this.cache.size > CACHE) this.cache.delete(this.cache.keys().next().value!);
    return out;
  }
}

/**
 * Raised-cosine attack and release over `length` frames. They shrink in proportion when the sound
 * is too short for both, so both ends always reach silence.
 */
export function envelopeAt(i: number, length: number, attack: number, release: number): number {
  const k = Math.min(1, length / Math.max(1, attack + release));
  const a = attack * k;
  const r = release * k;
  let g = 1;
  if (i < a) g = 0.5 - 0.5 * Math.cos((Math.PI * i) / a);
  const left = length - 1 - i;
  if (left < r) g *= 0.5 - 0.5 * Math.cos((Math.PI * left) / r);
  return g;
}

/** Equal-power pan, unity in the centre. */
export function panGains(pan: number): [number, number] {
  const a = ((pan + 1) * Math.PI) / 4;
  return [Math.SQRT2 * Math.cos(a), Math.SQRT2 * Math.sin(a)];
}

/** Add one repetition into a stereo buffer that begins at output frame `origin`. */
export function mixRepetition(rep: Repetition, audio: readonly Float32Array[], p: Pick<EchoParams, 'attack' | 'release'>, sampleRate: number, L: Float32Array, R: Float32Array, origin: number): void {
  const attack = (p.attack / 1000) * sampleRate;
  const release = (p.release / 1000) * sampleRate;
  const [gl, gr] = panGains(rep.pan);
  const l = audio[0]!;
  const r = audio[1] ?? l;
  const n = Math.min(rep.length, l.length);
  const at = rep.start - origin;
  for (let i = Math.max(0, -at); i < n && at + i < L.length; i++) {
    const e = envelopeAt(i, n, attack, release) * rep.gain;
    L[at + i]! += l[i]! * e * gl;
    R[at + i]! += r[i]! * e * gr;
  }
}
