/** CHARACTER: Slop Factory Core's output FX on the cascade only. The optional artefacts live here. */
import { cleanFx, FX_PRESETS, processBuffers } from '@slopfactory/core/dsp';
import type { WetProcessor } from '../engine';

export const CHARACTERS = FX_PRESETS.map((p) => ({ value: p.key, label: p.label, about: p.description }));

/** Fixed, so the same settings always render the same noise. */
const SEED = 1974;

export const applyCharacter: WetProcessor = (wet, sampleRate, character) => {
  const preset = FX_PRESETS.find((p) => p.key === character);
  if (!preset || character === 'clean') return wet;
  const [l, r] = processBuffers(wet, sampleRate, preset.apply(cleanFx()), SEED);
  // the noise of a tape or a radio fades with the cascade instead of being cut off
  const n = l!.length;
  const fade = Math.min(n >> 1, Math.round(0.02 * sampleRate));
  for (let i = 0; i < fade; i++) {
    const g = i / fade;
    for (const c of [l!, r!]) {
      c[i]! *= g;
      c[n - 1 - i]! *= g;
    }
  }
  return [l!, r!];
};
