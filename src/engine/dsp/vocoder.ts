/**
 * The CHORD stretcher: a phase vocoder with identity phase locking (Laroche and Dolson, 1999) and
 * phase reset on transients. It lengthens the sound by the pitch ratio without changing its
 * pitch; resampling it back to the original length then moves the pitch. Handles anything with
 * more than one pitch (chords, whole mixes, noise), where PSOLA has no cycles to follow.
 *
 * Formants follow the resampling. To hold them, each frame's spectral envelope (cepstral
 * smoothing) is pre-warped by the inverse shift.
 */
import { fft } from './fft';
import { resample } from './sinc';

const wrap = (p: number): number => p - 2 * Math.PI * Math.round(p / (2 * Math.PI));

/**
 * Spectral envelope of a half spectrum of log magnitudes: the "true envelope" (Roebel and Rodet,
 * 2005). Smoothing by cepstrum alone runs through the middle of the harmonics; repeating it on the
 * larger of the spectrum and the last result makes it rest on their peaks.
 */
function envelope(logMag: Float64Array, n: number, keep: number): Float64Array {
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  const target = logMag.slice();
  for (let pass = 0; pass < 8; pass++) {
    for (let k = 0; k <= n / 2; k++) {
      if (pass) target[k] = Math.max(logMag[k]!, re[k]!);
    }
    for (let k = 0; k <= n / 2; k++) {
      re[k] = target[k]!;
      if (k > 0 && k < n / 2) re[n - k] = target[k]!;
    }
    im.fill(0);
    fft(re, im, true);
    for (let i = 1; i < n; i++) {
      const q = Math.min(i, n - i);
      re[i] = q >= keep ? 0 : q <= keep / 2 ? re[i]! : re[i]! * (0.5 + 0.5 * Math.cos(Math.PI * ((2 * q) / keep - 1)));
    }
    im.fill(0);
    fft(re, im);
  }
  return re;
}

function frameSize(sampleRate: number): number {
  let n = 1024;
  while (n < sampleRate * 0.045) n *= 2;
  return n;
}
function hann(n: number): Float64Array {
  return Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
}

/**
 * The spectral envelopes of some audio, on a fixed grid of a quarter frame. They belong to the
 * source and not to the pitch it is moved to, so one set serves every repetition; finding them is
 * most of the work of holding formants.
 */
export class Envelopes {
  private readonly n: number;
  private readonly hop: number;
  private readonly win: Float64Array;
  private readonly known: Map<number, Float64Array>[];

  constructor(
    private readonly channels: readonly Float32Array[],
    private readonly sampleRate: number,
  ) {
    this.n = frameSize(sampleRate);
    this.hop = this.n / 4;
    this.win = hann(this.n);
    this.known = channels.map(() => new Map());
  }

  private grid(channel: number, index: number): Float64Array {
    let e = this.known[channel]!.get(index);
    if (!e) {
      const { n, win } = this;
      const x = this.channels[channel]!;
      const re = Float64Array.from(win, (w, i) => (x[index * this.hop + i] ?? 0) * w);
      const im = new Float64Array(n);
      fft(re, im);
      const logMag = new Float64Array(n / 2 + 1);
      for (let k = 0; k < logMag.length; k++) logMag[k] = Math.log(Math.hypot(re[k]!, im[k]!) + 1e-9);
      e = envelope(logMag, n, Math.round(this.sampleRate * 0.0035)).slice(0, n / 2 + 1);
      this.known[channel]!.set(index, e);
    }
    return e;
  }

  /** The log envelope of the frame that begins at sample `at`, into `out`. */
  read(channel: number, at: number, out: Float64Array): void {
    const i = Math.floor(at / this.hop);
    const f = at / this.hop - i;
    const a = this.grid(channel, i);
    const b = f ? this.grid(channel, i + 1) : a;
    for (let k = 0; k < out.length; k++) out[k] = a[k]! + (b[k]! - a[k]!) * f;
  }
}

/** `map`: which frame of the fragment to sing at a frame of the output (default: the same one). */
export function vocoder(channels: readonly Float32Array[], start: number, length: number, sampleRate: number, ratio: number, formantRatio: number, envelopes = new Envelopes(channels, sampleRate), map?: (frame: number) => number): Float32Array[] {
  const n = frameSize(sampleRate);
  const half = n / 2;
  const win = hann(n);
  // never more than a quarter frame on either side
  const hopOut = Math.max(1, Math.floor((n / 4) * Math.min(1, ratio)));
  const outLen = Math.ceil(length * ratio) + 1;
  // lead-in and lead-out frames: the overlap is already complete at both edges
  const lead = Math.ceil(n / hopOut);
  const frames = Math.ceil(outLen / hopOut) + 2 * lead;
  const holding = Math.abs(formantRatio / ratio - 1) > 1e-3;
  const readPos = (m: number): number => {
    const t = ((m - lead) * hopOut) / ratio;
    return start + Math.round(map ? map(t) : t) - half;
  };
  // a held note is read back and forth, so the frame before is not the sound just before: look there
  const back = Math.max(1, Math.round(hopOut / ratio));

  // transients are decided once, on the sum, so that every channel resets together
  const reset = new Uint8Array(frames);
  {
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    let prev = new Float64Array(half + 1);
    const flux = new Float64Array(frames);
    const level = new Float64Array(frames);
    for (let m = 0; m < frames; m++) {
      const at = readPos(m);
      re.fill(0);
      im.fill(0);
      for (const ch of channels) for (let i = 0; i < n; i++) re[i]! += (ch[at + i] ?? 0) * win[i]!;
      fft(re, im);
      const mag = new Float64Array(half + 1);
      for (let k = 0; k <= half; k++) {
        mag[k] = Math.hypot(re[k]!, im[k]!);
        flux[m]! += Math.max(0, mag[k]! - prev[k]!);
        level[m]! += mag[k]!;
      }
      prev = mag;
    }
    for (let m = 1; m < frames; m++) if (flux[m]! > 0.45 * level[m]! && flux[m]! >= flux[m - 1]!) reset[m] = 1;
  }

  return channels.map((ch, channel) => {
    const acc = new Float64Array(frames * hopOut + n);
    const weight = new Float64Array(acc.length);
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    const mag = new Float64Array(half + 1);
    const phase = new Float64Array(half + 1);
    const lastPhase = new Float64Array(half + 1);
    const synth = new Float64Array(half + 1);
    const env = new Float64Array(half + 1);
    for (let m = 0; m < frames; m++) {
      const at = readPos(m);
      const step = map ? back : m ? at - readPos(m - 1) : 0;
      if (map && m) {
        for (let i = 0; i < n; i++) {
          re[i] = (ch[at - back + i] ?? 0) * win[i]!;
          im[i] = 0;
        }
        fft(re, im);
        for (let k = 0; k <= half; k++) lastPhase[k] = Math.atan2(im[k]!, re[k]!);
      }
      for (let i = 0; i < n; i++) {
        re[i] = (ch[at + i] ?? 0) * win[i]!;
        im[i] = 0;
      }
      fft(re, im);
      for (let k = 0; k <= half; k++) {
        mag[k] = Math.hypot(re[k]!, im[k]!);
        phase[k] = Math.atan2(im[k]!, re[k]!);
      }
      if (m === 0 || reset[m]) synth.set(phase);
      else {
        // advance the peaks at their true frequency; the bins around each peak keep their
        // phase relation to it (that relation is what keeps the sound focused)
        let from = 0;
        let peak = -1;
        const lock = (pk: number, to: number): void => {
          const omega = (2 * Math.PI * pk) / n;
          const freq = omega + wrap(phase[pk]! - lastPhase[pk]! - omega * step) / Math.max(1, step);
          const turn = synth[pk]! + freq * hopOut - phase[pk]!;
          for (let k = from; k < to; k++) synth[k] = phase[k]! + turn;
          from = to;
        };
        for (let k = 0; k <= half; k++) {
          const v = mag[k]!;
          if (v < (mag[k - 1] ?? 0) || v < (mag[k - 2] ?? 0) || v <= (mag[k + 1] ?? 0) || v <= (mag[k + 2] ?? 0)) continue;
          if (peak >= 0) {
            let valley = peak;
            for (let j = peak; j <= k; j++) if (mag[j]! < mag[valley]!) valley = j;
            lock(peak, valley);
          }
          peak = k;
        }
        if (peak >= 0) lock(peak, half + 1);
        else synth.set(phase);
      }
      lastPhase.set(phase);
      if (holding) {
        envelopes.read(channel, at, env);
        const warp = ratio / formantRatio;
        for (let k = 0; k <= half; k++) {
          const q = Math.min(half, k * warp);
          const i = Math.floor(q);
          const e = env[i]! + (env[Math.min(half, i + 1)]! - env[i]!) * (q - i);
          mag[k] = mag[k]! * Math.exp(Math.max(-3, Math.min(3, e - env[k]!)));
        }
      }
      for (let k = 0; k <= half; k++) {
        re[k] = mag[k]! * Math.cos(synth[k]!);
        im[k] = k === 0 || k === half ? 0 : mag[k]! * Math.sin(synth[k]!);
        if (k > 0 && k < half) {
          re[n - k] = re[k]!;
          im[n - k] = -im[k]!;
        }
      }
      fft(re, im, true);
      const to = m * hopOut;
      for (let i = 0; i < n; i++) {
        acc[to + i]! += re[i]! * win[i]!;
        weight[to + i]! += win[i]! * win[i]!;
      }
    }
    const stretched = new Float32Array(acc.length);
    for (let i = 0; i < acc.length; i++) stretched[i] = weight[i]! > 1e-3 ? acc[i]! / weight[i]! : 0;
    // frame `lead` is centred on the fragment's first sample
    return resample(stretched, lead * hopOut + half, ratio, length);
  });
}
