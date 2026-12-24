/**
 * One repetition as audio: the original fragment, re-pitched. Always made from the original
 * fragment, never from the previous repetition, so the tenth is as clean as the first.
 */
import type { EchoParams } from './params';
import type { Fragment } from './schedule';
import { DEFAULT_PARAMS } from './params';
import { doubles, engine, floats, forgotten, scratch } from './wasm';

export interface Audio {
  sampleRate: number;
  /** one (mono) or two channels of equal length */
  channels: Float32Array[];
}

/** The method a fragment gets, and (for the interface) why. */
export type Resolved = 'tape' | 'voice' | 'chord' | 'grain';
export const RESOLVED: readonly Resolved[] = ['tape', 'voice', 'chord', 'grain'];

type Method = Pick<EchoParams, 'mode' | 'method'> & Partial<EchoParams>;
const full = (p: Partial<EchoParams>): EchoParams => ({ ...DEFAULT_PARAMS, ...p });

/** A fragment of a source, ready to be re-pitched any number of times. */
export class FragmentVoices {
  readonly length: number;
  readonly sampleRate: number;
  readonly handle: number;
  private readonly stereo: boolean;

  constructor(source: Audio, readonly fragment: Fragment) {
    const { sampleRate, channels } = source;
    this.length = fragment.end - fragment.start;
    this.sampleRate = sampleRate;
    this.stereo = channels.length > 1;
    // the engine keeps some real audio around the fragment: a tenth of a second is more than enough
    const around = Math.ceil(sampleRate / 10);
    const from = Math.max(0, fragment.start - around);
    const [l, r] = channels.map((c) => c.subarray(from, fragment.end + around));
    this.handle = scratch((s) => engine().voicesNew!(s.floats(l!.length, l), r ? s.floats(r.length, r) : 0, l!.length, from, sampleRate, fragment.start, fragment.end));
    const { handle } = this;
    forgotten?.register(this, () => engine().voicesFree!(handle), this);
  }
  free(): void {
    forgotten?.unregister(this);
    engine().voicesFree!(this.handle);
  }

  /** How much of the fragment has one clear pitch, 0..1. */
  get voiced(): number {
    return engine().voicesVoiced!(this.handle);
  }
  /** The note it is on, as a MIDI number with its fraction, or null if it has no one clear pitch. */
  get note(): number | null {
    const v = engine().voicesNote!(this.handle);
    return Number.isNaN(v) ? null : v;
  }
  method(p: Method): Resolved {
    return RESOLVED[scratch((s) => engine().voicesMethod!(this.handle, s.params(full(p))))]!;
  }
  /** The whole fragment at a pitch, held `hold` frames longer (not on tape), without envelope. */
  pitched(semitones: number, reversed: boolean, p: Method & Pick<EchoParams, 'formant'>, hold = 0): Float32Array[] {
    const n = scratch((s) => engine().voicesPitched!(this.handle, semitones, Number(reversed), s.params(full(p)), hold));
    return Array.from({ length: this.stereo ? 2 : 1 }, (_, c) => floats(engine().voicesAudio!(this.handle, c), n).slice());
  }
}

/**
 * Raised-cosine attack and release over `length` frames. They shrink in proportion when the sound
 * is too short for both, so both ends always reach silence.
 */
export const envelopeAt = (i: number, length: number, attack: number, release: number): number => engine().envelope!(i, length, attack, release);

/** Equal-power pan, unity in the centre. */
export function panGains(pan: number): [number, number] {
  return scratch((s) => {
    const out = s.doubles(2);
    engine().panOf!(pan, out);
    return [...doubles(out, 2)] as [number, number];
  });
}
