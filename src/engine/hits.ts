/**
 * Where are the drums? Finds the sharp onsets in a recording, offers each hit as a fragment, and
 * guesses what kind of drum it is. The counterpart of endings.ts for things that are struck.
 */
import type { Fragment } from './schedule';
import type { Audio } from './voice';
import { engine, floats, ints, scratch } from './wasm';

const DRUMS = ['kick', 'snare', 'hat'] as const;
export type Drum = (typeof DRUMS)[number];
export interface Hit extends Fragment {
  drum: Drum;
}

export function findHits({ sampleRate, channels }: Audio): Hit[] {
  const frames = channels[0]!.length;
  return scratch((s) => {
    // the engine listens to the sum: one channel is all that has to go across
    const at = s.floats(frames);
    const mono = floats(at, frames).fill(0);
    for (const c of channels) for (let i = 0; i < frames; i++) mono[i]! += c[i]! / channels.length;
    const n = engine().hitsFind!(at, 1, frames, sampleRate);
    const out = s.ints(3 * n);
    engine().hitsFound!(out);
    const v = ints(out, 3 * n);
    return Array.from({ length: n }, (_, i) => ({ start: v[3 * i]!, end: v[3 * i + 1]!, drum: DRUMS[v[3 * i + 2]!]! }));
  });
}
