/**
 * Band-limited interpolation: a Kaiser-windowed sinc read from a table. Reading faster than
 * normal (`rate` > 1, pitching up) lowers the cutoff to the new Nyquist, so nothing aliases.
 */
const STEPS = 512;

function bessel0(x: number): number {
  let sum = 1;
  let term = 1;
  for (let k = 1; k < 30; k++) {
    term *= (x / (2 * k)) ** 2;
    sum += term;
  }
  return sum;
}

const tables = new Map<number, Float32Array>();
function table(zeros: number): Float32Array {
  let t = tables.get(zeros);
  if (!t) {
    const n = zeros * STEPS;
    t = new Float32Array(n + 2);
    const beta = 8;
    const norm = bessel0(beta);
    for (let i = 0; i <= n; i++) {
      const x = i / STEPS;
      const s = i === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
      t[i] = (s * bessel0(beta * Math.sqrt(Math.max(0, 1 - (i / n) ** 2)))) / norm;
    }
    tables.set(zeros, t);
  }
  return t;
}

export type Reader = (x: Float32Array, pos: number) => number;

/** A reader for signals played at `rate` (samples outside the array are silence). */
export function sincReader(rate = 1, zeros = 16): Reader {
  // a little below Nyquist when lowering it, for the window's transition band
  const cut = rate > 1 ? 0.96 / rate : 1;
  const half = zeros / cut;
  const tab = table(zeros);
  const scale = cut * STEPS;
  return (x, pos) => {
    const n = x.length;
    let k = Math.ceil(pos - half);
    let end = Math.floor(pos + half);
    if (k < 0) k = 0;
    if (end > n - 1) end = n - 1;
    let acc = 0;
    for (; k <= end; k++) {
      const d = Math.abs(pos - k) * scale;
      const i = d | 0;
      const a = tab[i]!;
      acc += x[k]! * (a + (tab[i + 1]! - a) * (d - i));
    }
    return acc * cut;
  };
}

/** `length` samples of `x` read from `start` at `rate` input samples per output sample. */
export function resample(x: Float32Array, start: number, rate: number, length: number): Float32Array {
  const out = new Float32Array(length);
  if (rate === 1 && Number.isInteger(start)) {
    for (let i = 0; i < length; i++) out[i] = x[start + i] ?? 0;
    return out;
  }
  const read = sincReader(rate);
  for (let i = 0; i < length; i++) out[i] = read(x, start + i * rate);
  return out;
}
