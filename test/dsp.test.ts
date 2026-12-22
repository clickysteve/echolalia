import { describe, expect, it } from 'vitest';
import { FragmentVoices, semitonesToRatio, envelopeAt, panGains } from '../src/engine';
import { fft } from '../src/engine/dsp/fft';
import { resample } from '../src/engine/dsp/sinc';
import { trackPeriods } from '../src/engine/dsp/period';
import { audio, centsOff, level, middle, peakHz, rmsOf, sine, SR, vowel } from './signals';

const whole = (x: Float32Array) => ({ start: Math.round(x.length * 0.2), end: Math.round(x.length * 0.8) });
const tape = { mode: 'tape', method: 'auto', formant: 0 } as const;

describe('FFT', () => {
  it('round-trips', () => {
    const re = Float64Array.from({ length: 256 }, (_, i) => Math.sin(i * 0.7) + (i % 5));
    const im = new Float64Array(256);
    const keep = re.slice();
    fft(re, im);
    fft(re, im, true);
    for (let i = 0; i < 256; i++) expect(re[i]).toBeCloseTo(keep[i]!, 9);
  });
});

describe('band-limited resampling', () => {
  it('is exact at rate 1 and accurate between samples', () => {
    const x = sine(1000, 0.1);
    expect(resample(x, 10, 1, 50)).toEqual(x.slice(10, 60));
    const half = resample(x, 1000.5, 1, 200);
    for (let i = 0; i < 200; i++) expect(half[i]).toBeCloseTo(0.5 * Math.sin((2 * Math.PI * 1000 * (1000.5 + i)) / SR), 4);
  });
  it('does not alias when pitching up: 15 kHz an octave up is gone, not folded to 14.1 kHz', () => {
    const out = middle(resample(sine(15000, 0.4), 0, 2, Math.round(0.2 * SR)));
    expect(level(out, SR - 30000)).toBeLessThan(0.0005);
    expect(rmsOf(out)).toBeLessThan(0.001);
  });
});

describe('TAPE', () => {
  it.each([-12, -7, -2, 3, 12])('moves pitch and length together (%i st)', (st) => {
    const x = sine(440, 1);
    const f = whole(x);
    const [out] = new FragmentVoices(audio(x), f).pitched(st, false, tape);
    expect(out!.length).toBe(Math.round((f.end - f.start) / semitonesToRatio(st)));
    const want = 440 * semitonesToRatio(st);
    expect(Math.abs(centsOff(peakHz(middle(out!), want), want))).toBeLessThanOrEqual(1);
    expect(rmsOf(middle(out!))).toBeCloseTo(0.5 / Math.SQRT2, 2);
  });
  it('0 st is the fragment, bit for bit, and reversed is its mirror', () => {
    const x = vowel(180, 0.5);
    const f = whole(x);
    const v = new FragmentVoices(audio(x), f);
    expect(v.pitched(0, false, tape)[0]).toEqual(x.slice(f.start, f.end));
    expect(v.pitched(0, true, tape)[0]).toEqual(x.slice(f.start, f.end).reverse());
  });
});

describe('STRETCH', () => {
  it.each([90, 150, 220, 330, 520, 800])('tracks a %i Hz voice', (hz) => {
    const t = trackPeriods(vowel(hz, 0.4), SR);
    expect(t.voiced).toBeGreaterThan(0.9);
    const mid = t.periods[t.periods.length >> 1]!;
    expect(Math.abs(centsOff(SR / mid, hz))).toBeLessThan(25);
  });

  for (const method of ['voice', 'chord'] as const) {
    it.each([-12, -5, -2, 4, 7, 12])(`${method}: %i st, same length, same level, in tune`, (st) => {
      const x = vowel(200, 0.8);
      const f = whole(x);
      for (const formant of [0, 100]) {
        const [out] = new FragmentVoices(audio(x), f).pitched(st, false, { mode: 'stretch', method, formant });
        expect(out!.length).toBe(f.end - f.start);
        const m = middle(out!, 0.1);
        // the strongest harmonic below 1.5 kHz tells the fundamental precisely
        const f0 = 200 * semitonesToRatio(st);
        let h = 1;
        for (let k = 1; k * f0 < 1500; k++) if (level(m, k * f0) > level(m, h * f0)) h = k;
        expect(Math.abs(centsOff(peakHz(m, h * f0, 60), h * f0))).toBeLessThanOrEqual(6);
        expect(rmsOf(out!) / rmsOf(x.subarray(f.start, f.end))).toBeCloseTo(1, 1);
        // what is not on a harmonic is artefact: at least 20 dB down
        expect(level(m, (h + 0.5) * f0)).toBeLessThan(level(m, h * f0) * 0.1);
      }
    });
    it(`${method}: FORMANT 100 keeps the vowel's resonance, 0 moves it with the pitch`, () => {
      const x = vowel(150, 0.8, [600, 600]);
      const f = whole(x);
      const v = new FragmentVoices(audio(x), f);
      const st = 7;
      const f0 = 150 * semitonesToRatio(st);
      const near = (out: Float32Array, hz: number) => level(middle(out), Math.round(hz / f0) * f0);
      const held = v.pitched(st, false, { mode: 'stretch', method, formant: 100 })[0]!;
      const moved = v.pitched(st, false, { mode: 'stretch', method, formant: 0 })[0]!;
      expect(near(held, 600)).toBeGreaterThan(near(held, 900) * 1.5);
      expect(near(moved, 900)).toBeGreaterThan(near(moved, 600) * 1.5);
    });
  }

  it('AUTO: a voice gets VOICE, a chord and noise get CHORD', () => {
    const chord = sine(220, 0.6).map((v, i) => (v + 0.5 * Math.sin((2 * Math.PI * 277.2 * i) / SR) + 0.5 * Math.sin((2 * Math.PI * 415.3 * i) / SR)) / 3);
    let s = 1;
    const noise = chord.map(() => ((s = (s * 48271) % 2147483647) / 2147483647 - 0.5) * 0.5);
    const how = (x: Float32Array) => new FragmentVoices(audio(x), whole(x)).method({ mode: 'stretch', method: 'auto' });
    expect(how(vowel(210, 0.6))).toBe('voice');
    expect(how(vowel(85, 0.6, [450, 1100]))).toBe('voice');
    expect(how(chord)).toBe('chord');
    // C E G: the notes share a 65 Hz period that is not a voice
    expect(how(sine(261.63, 0.6).map((v, i) => (v + 0.5 * Math.sin((2 * Math.PI * 329.63 * i) / SR) + 0.5 * Math.sin((2 * Math.PI * 392 * i) / SR)) / 3))).toBe('chord');
    expect(how(noise)).toBe('chord');
  });

  it('CHORD shifts every note of a chord', () => {
    const notes = [220, 277.18, 415.3];
    const x = new Float32Array(SR);
    for (const hz of notes) sine(hz, 1, SR, 0.2).forEach((v, i) => (x[i]! += v));
    const [out] = new FragmentVoices(audio(x), whole(x)).pitched(5, false, { mode: 'stretch', method: 'chord', formant: 0 });
    for (const hz of notes) {
      const want = hz * semitonesToRatio(5);
      expect(Math.abs(centsOff(peakHz(middle(out!), want, 40), want))).toBeLessThanOrEqual(5);
      expect(level(middle(out!), want)).toBeGreaterThan(0.15);
    }
  });

  it('keeps stereo channels aligned', () => {
    const l = vowel(200, 0.6);
    const [a, b] = new FragmentVoices(audio(l, l.map((v) => v * 0.5)), whole(l)).pitched(-5, false, { mode: 'stretch', method: 'voice', formant: 50 });
    for (let i = 0; i < a!.length; i += 97) expect(b![i]).toBeCloseTo(a![i]! * 0.5, 5);
  });

  it('survives fragments shorter than any window, silence, and the edges of the file', () => {
    const x = vowel(200, 0.3);
    for (const src of [x, new Float32Array(x.length)]) {
      for (const f of [{ start: 0, end: 441 }, { start: x.length - 441, end: x.length }, { start: 0, end: x.length }]) {
        for (const method of ['voice', 'chord', 'grain'] as const) {
          for (const st of [-24, 24]) {
            const [out] = new FragmentVoices(audio(src), f).pitched(st, false, { mode: 'stretch', method, formant: 50 });
            expect(out!.length).toBe(f.end - f.start);
            expect(out!.every((v) => Number.isFinite(v) && Math.abs(v) < 4)).toBe(true);
          }
        }
      }
    }
  });
});

describe('envelope and pan', () => {
  it('starts and ends in silence, even when attack and release do not fit', () => {
    for (const len of [5, 100, 5000]) {
      expect(envelopeAt(0, len, 400, 2000)).toBeCloseTo(0, 6);
      expect(envelopeAt(len - 1, len, 400, 2000)).toBeCloseTo(0, 6);
    }
    expect(envelopeAt(2000, 5000, 400, 2000)).toBe(1);
  });
  it('pans with constant power, unity in the centre', () => {
    expect(panGains(0)[0]).toBeCloseTo(1, 9);
    for (const p of [-1, -0.3, 0.8, 1]) {
      const [l, r] = panGains(p);
      expect(l * l + r * r).toBeCloseTo(2, 9);
    }
    expect(panGains(-1)[1]).toBeCloseTo(0, 9);
  });
});
