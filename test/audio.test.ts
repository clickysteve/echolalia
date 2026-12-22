import { decodeSample } from '@slopfactory/core/sampler';
import { wavInfo } from '@slopfactory/core/export';
import { describe, expect, it } from 'vitest';
import { applyCharacter, CHARACTERS } from '../src/audio/character';
import { encodeWav, encodeWav24 } from '../src/audio/wav';
import { FACTORY_PRESETS } from '../src/engine';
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
    expect(applyCharacter(w, SR, 'clean')).toBe(w);
    expect(applyCharacter(w, SR, 'no such thing')).toBe(w);
  });

  it('every one gives finite sound of the same length, the same each time', () => {
    for (const { value } of CHARACTERS) {
      const a = applyCharacter(wet(), SR, value);
      const b = applyCharacter(wet(), SR, value);
      expect(a[0].length).toBe(SR / 2);
      expect(a[0].every(Number.isFinite)).toBe(true);
      expect(Math.max(...a[0].map(Math.abs))).toBeGreaterThan(0.05);
      expect(a[0]).toEqual(b[0]);
    }
  });

  it('factory presets use characters that exist', () => {
    const known = CHARACTERS.map((c) => c.value);
    for (const p of FACTORY_PRESETS) expect(known).toContain(p.params.character);
  });
});
