/**
 * Where do the words end? Finds sung or spoken syllables and offers the held vowel at the end of
 * each as a fragment, so a cascade is one click away. A suggestion, never a constraint.
 */
import type { Fragment } from './schedule';
import type { Audio } from './voice';
import { engine, floats, ints, scratch } from './wasm';

/** A long recording goes through the engine in pieces. */
const PIECE = 1 << 16;

export function findEndings({ sampleRate, channels }: Audio): Fragment[] {
  const e = engine();
  const finder = e.finderNew!(sampleRate, channels.length);
  scratch((s) => {
    const at = channels.map(() => s.floats(PIECE));
    for (let from = 0; from < channels[0]!.length; from += PIECE) {
      const n = Math.min(PIECE, channels[0]!.length - from);
      channels.forEach((c, i) => floats(at[i]!, n).set(c.subarray(from, from + n)));
      e.finderFeed!(finder, at[0]!, at[1] ?? at[0]!, n);
    }
  });
  const count = e.finderFinish!(finder);
  const found = count ? ints(e.finderFound!(finder), 2 * count).slice() : new Int32Array(0);
  e.finderFree!(finder);
  return Array.from({ length: count }, (_, i) => ({ start: found[2 * i]!, end: found[2 * i + 1]! }));
}
