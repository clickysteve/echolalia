/** Where the sound begins: what TRIM cuts off before it. */

/** quieter than this against the loudest of the range is silence (-34 dB) */
const FLOOR = 0.02;
/** kept in front, so that the attack is not clipped */
const PRE_ROLL = 0.005;

/** The first frame of [from, to) worth hearing, less a moment; `from` if it is all silence. */
export function soundStart(channels: readonly Float32Array[], from: number, to: number, sampleRate: number): number {
  const loud = (i: number): number => Math.max(...channels.map((c) => Math.abs(c[i] ?? 0)));
  let peak = 0;
  for (let i = from; i < to; i++) peak = Math.max(peak, loud(i));
  if (!peak) return from;
  let i = from;
  while (loud(i) < peak * FLOOR) i++;
  return Math.max(from, i - Math.round(PRE_ROLL * sampleRate));
}
