/**
 * Pitch tracking for the VOICE stretcher: YIN (de Cheveigne and Kawahara, 2002) on a decimated
 * mono copy, giving a period every few milliseconds and how sure it is that there is one.
 */
export interface PeriodTrack {
  /** frames between estimates */
  hop: number;
  /** period in frames at each hop (gaps filled from the neighbours) */
  periods: Float32Array;
  /** 0..1: how much of the sound (by energy) has one clear pitch */
  voiced: number;
}

const F_MIN = 65;
const F_MAX = 1100;
/** YIN's aperiodicity below which a frame counts as pitched */
const CLEAR = 0.18;

/** below this, check that the fundamental is really there */
const LOW = 150;

/**
 * Notes of a chord share a common period too, two octaves down: a pitch that nobody is singing. A
 * voice that low has energy in its first two harmonics; a chord has none there.
 */
function hasFundamental(y: Float32Array, from: number, length: number, hz: number, sr: number): boolean {
  let total = 0;
  const re = [0, 0];
  const im = [0, 0];
  for (let i = 0; i < length; i++) {
    const v = (y[from + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / length));
    total += v * v;
    for (let h = 0; h < 2; h++) {
      const a = (2 * Math.PI * hz * (h + 1) * i) / sr;
      re[h]! += v * Math.cos(a);
      im[h]! += v * Math.sin(a);
    }
  }
  // a lone sine scores 1
  const share = (re[0]! ** 2 + im[0]! ** 2 + re[1]! ** 2 + im[1]! ** 2) / (total * length * (1 / 3) + 1e-12);
  return share > 0.02;
}

export function trackPeriods(x: Float32Array, sampleRate: number): PeriodTrack {
  const dec = Math.max(1, Math.floor(sampleRate / 11025));
  const n = Math.floor(x.length / dec);
  const y = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let k = 0; k < dec; k++) s += x[i * dec + k]!;
    y[i] = s / dec;
  }
  const sr = sampleRate / dec;
  const lagMin = Math.max(2, Math.floor(sr / F_MAX));
  const lagMax = Math.ceil(sr / F_MIN);
  const win = lagMax;
  const hop = Math.max(1, Math.round(sr * 0.008));
  const count = Math.max(1, Math.floor(Math.max(0, n - 1) / hop) + 1);
  const periods = new Float32Array(count);
  const d = new Float32Array(lagMax + 2);
  let energy = 0;
  let clear = 0;
  for (let f = 0; f < count; f++) {
    const from = Math.max(0, Math.min(n - win - lagMax - 2, f * hop - ((win + lagMax) >> 1)));
    let e = 0;
    for (let i = 0; i < win; i++) e += (y[from + i] ?? 0) ** 2;
    let running = 0;
    d[0] = 1;
    for (let lag = 1; lag <= lagMax + 1; lag++) {
      let s = 0;
      for (let i = 0; i < win; i++) {
        const q = (y[from + i] ?? 0) - (y[from + i + lag] ?? 0);
        s += q * q;
      }
      running += s;
      d[lag] = running > 0 ? (s * lag) / running : 1;
    }
    // the shortest lag that is nearly as good as the best one: the best alone is often a multiple
    let least = Infinity;
    for (let lag = lagMin; lag <= lagMax; lag++) if (d[lag]! < least) least = d[lag]!;
    let best = -1;
    if (least < CLEAR) {
      best = lagMin;
      while (best <= lagMax && !(d[best]! <= least + 0.1 && d[best]! <= d[best + 1]!)) best++;
      // still falling at the longest lag: the pitch is below what is looked for (a kick drum)
      if (best > lagMax) best = -1;
    }
    if (best > sr / LOW && !hasFundamental(y, from, 2 * win, sr / best, sr)) best = -1;
    energy += e;
    if (best > 0 && e > 1e-7) {
      clear += e;
      const a = d[best - 1]!;
      const b = d[best]!;
      const c = d[best + 1]!;
      const den = a - 2 * b + c;
      periods[f] = (best + (den > 1e-9 ? (a - c) / (2 * den) : 0)) * dec;
    }
  }
  fillGaps(periods, sampleRate / 200);
  return { hop: hop * dec, periods, voiced: energy > 0 ? clear / energy : 0 };
}

/** Replace zeros with the nearest known values (interpolated between two). */
function fillGaps(p: Float32Array, fallback: number): void {
  let prev = -1;
  for (let i = 0; i <= p.length; i++) {
    if (i < p.length && !p[i]) continue;
    for (let k = prev + 1; k < i; k++) {
      const a = prev >= 0 ? p[prev]! : i < p.length ? p[i]! : fallback;
      const b = i < p.length ? p[i]! : a;
      p[k] = a + ((b - a) * (k - prev)) / (i - prev);
    }
    prev = i;
  }
}

/** Period at a (fractional) frame. */
export function periodAt(t: PeriodTrack, frame: number): number {
  const f = Math.max(0, Math.min(t.periods.length - 1, frame / t.hop));
  const i = Math.floor(f);
  const a = t.periods[i]!;
  const b = t.periods[Math.min(t.periods.length - 1, i + 1)]!;
  return a + (b - a) * (f - i);
}
