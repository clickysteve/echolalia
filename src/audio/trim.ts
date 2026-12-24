/** Where the sound begins: what TRIM cuts off before it. */

/** quieter than this against the loudest of the range is silence (-26 dB): a microphone's hiss is */
const FLOOR = 0.05;
/** it has to last: two of these in a row, so that a tick of the mouse is not the start */
const WINDOW = 0.01;
/** kept in front, so that the attack is not clipped */
const PRE_ROLL = 0.01;

/** The first frame of [from, to) worth hearing, less a moment; `from` if it is all silence. */
export function soundStart(channels: readonly Float32Array[], from: number, to: number, sampleRate: number): number {
  const size = Math.max(1, Math.round(WINDOW * sampleRate));
  const levels: number[] = [];
  for (let at = from; at < to; at += size) {
    let v = 0;
    for (const c of channels) for (let i = at; i < Math.min(to, at + size); i++) v = Math.max(v, Math.abs(c[i] ?? 0));
    levels.push(v);
  }
  const lasting = levels.map((v, i) => Math.min(v, levels[i + 1] ?? v));
  const top = lasting.reduce((m, v) => Math.max(m, v), 0);
  if (!top) return from;
  const first = lasting.findIndex((v) => v > top * FLOOR);
  return Math.max(from, from + first * size - Math.round(PRE_ROLL * sampleRate));
}
