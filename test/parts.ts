/** The engine's inner parts, for the tests alone. */
import { doubles, engine, floats, scratch } from '../src/engine/wasm';

export function fft(re: Float64Array, im: Float64Array, inverse = false): void {
  scratch((s) => {
    const n = re.length;
    const [a, b] = [s.doubles(n, re), s.doubles(n, im)];
    engine().testFft!(a, b, n, Number(inverse));
    re.set(doubles(a, n));
    im.set(doubles(b, n));
  });
}
export function resample(x: Float32Array, start: number, rate: number, length: number): Float32Array {
  return scratch((s) => {
    const out = s.floats(length);
    engine().testResample!(s.floats(x.length, x), x.length, start, rate, out, length);
    return floats(out, length).slice();
  });
}
/** Pitch tracking: how much is voiced, and the period in the middle. */
export function trackPeriods(x: Float32Array, sampleRate: number): { voiced: number; middle: number } {
  return scratch((s) => {
    const out = s.doubles(2);
    engine().testPeriods!(s.floats(x.length, x), x.length, sampleRate, out);
    const [voiced, middle] = doubles(out, 2);
    return { voiced: voiced!, middle: middle! };
  });
}
/** Which frame of a fragment sounds at each frame of a held note. */
export const holdMap = (length: number, extra: number, turn: number) => (frame: number): number => engine().testHold!(length, extra, turn, frame);
