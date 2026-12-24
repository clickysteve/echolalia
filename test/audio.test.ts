import { soundStart } from '../src/audio/trim';
import { decodeSample } from '@slopfactory/core/sampler';
import { wavInfo } from '@slopfactory/core/export';
import { describe, expect, it } from 'vitest';
import { cleanFx, FX_PRESETS, processBuffers } from '@slopfactory/core/dsp';
import { encodeWav, encodeWav24 } from '../src/audio/wav';
import { applyCharacter, CHARACTER_IDS, FACTORY_PRESETS } from '../src/engine';
import { sine, SR } from './signals';

describe('WAV files', () => {
  it.each([16, 24] as const)('%i-bit survives a round trip through Core', async (bits) => {
    const l = sine(440, 0.1);
    const r = sine(660, 0.1);
    const bytes = await encodeWav([l, r], 48000, bits);
    const back = await decodeSample(bytes.slice().buffer, 'x.wav');
    expect(back.sampleRate).toBe(48000);
    expect(back.channels.length).toBe(2);
    expect(back.frames).toBe(l.length);
    const worst = Math.max(...back.channels.flatMap((c, i) => Array.from(c, (v, n) => Math.abs(v - [l, r][i]![n]!))));
    expect(worst).toBeLessThan(2 / 2 ** (bits - 1));
  });

  it('clips instead of wrapping, and pads odd lengths', () => {
    const b = encodeWav24([Float32Array.of(2, -2, 0)], SR);
    expect(b.length % 2).toBe(0);
    expect([...b.slice(44, 50)]).toEqual([0xff, 0xff, 0x7f, 0x01, 0x00, 0x80]);
    expect(wavInfo(b)).toMatchObject({ sampleRate: SR, channels: 1 });
  });
});

describe('CHARACTER', () => {
  const wet = (): [Float32Array, Float32Array] => [sine(300, 0.5), sine(300, 0.5)];

  it('leaves the clean cascade alone', () => {
    const w = wet();
    expect(applyCharacter(w, SR, 'clean')).toEqual(w);
    expect(applyCharacter(w, SR, 'no such thing')).toEqual(w);
  });

  it("has all of Slop Factory Core's, and sounds the same", () => {
    expect(CHARACTER_IDS).toEqual(FX_PRESETS.map((p) => p.key));
    const l = sine(300, 1).map((v, i) => v * Math.sin(i / 3000));
    const r = sine(470, 1);
    for (const p of FX_PRESETS) {
      const mine = applyCharacter([l, r], SR, p.key);
      const core = processBuffers([l, r], SR, p.apply(cleanFx()), 1974);
      const worst = mine.map((c, i) => c.reduce((m, v, n) => Math.max(m, Math.abs(v - core[i]![n]!)), 0));
      expect(Math.max(...worst), p.key).toBeLessThan(1e-5);
      expect(applyCharacter([l, r], SR, p.key)).toEqual(mine);
    }
  });

  it('factory presets use characters that exist', () => {
    for (const p of FACTORY_PRESETS) expect(CHARACTER_IDS).toContain(p.params.character);
  });
});

describe('soundStart', () => {
  it('passes over hiss and a tick to the first sound that lasts', () => {
    const sr = 48000;
    const a = Float32Array.from({ length: 2 * sr }, (_, i) => (i >= sr ? 0.3 * Math.sin(i / 20) : 0.008 * Math.sin(i)));
    a.fill(0.9, 0.2 * sr, 0.202 * sr);
    const at = soundStart([a], 0, a.length, sr) / sr;
    expect(at).toBeGreaterThan(0.97);
    expect(at).toBeLessThanOrEqual(1);
  });
});
