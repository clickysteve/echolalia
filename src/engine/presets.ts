/** Factory presets: different musical ideas, not different amounts of the same one. */
import { DEFAULT_PARAMS, expandSequence, repairParams, type EchoParams } from './params';

/** BPM and KEY belong to the recording and METHOD to the material, so a preset sets none of them. */
export type PresetParams = Omit<EchoParams, 'bpm' | 'key' | 'method'>;

export interface Preset {
  id: string;
  name: string;
  about: string;
  params: PresetParams;
}

const make = (id: string, name: string, about: string, p: Partial<PresetParams>): Preset => {
  const { bpm: _b, key: _k, method: _m, ...base } = DEFAULT_PARAMS;
  return { id, name, about, params: { ...base, ...p } };
};
const seq = (...steps: number[]): Partial<PresetParams> => ({ pattern: 'custom', custom: expandSequence(steps) });

export const FACTORY_PRESETS: readonly Preset[] = [
  make('today', 'Today-ay-ay', 'The classic: the last vowel walks down a major scale in eighths.', {}),
  make('sundown', 'Sundown', 'A long pentatonic descent, wide and soft, that carries on past the end of the line.', { repeats: 12, division: '1/8', interval: 1, scale: 'majorPentatonic', decay: 9, spread: 70, attack: 25, release: 180, formant: 30 }),
  make('reel', 'Slow Reel', 'Tape: every repetition is lower, longer and darker, until they pile up.', { mode: 'tape', repeats: 7, division: '1/4', interval: 1, scale: 'minor', decay: 12, spread: 30, release: 220, character: 'cassette' }),
  make('cascade', 'Fountain', 'Sixteenths climbing a pentatonic scale across the stereo field.', { pattern: 'up', repeats: 10, division: '1/16', interval: 1, scale: 'majorPentatonic', decay: 8, spread: 85, spreadShape: 'sweep', tails: 'cut', release: 30, formant: 70 }),
  make('choir', 'Stacked Choir', 'A chord that builds one voice at a time and hangs there.', { ...seq(4, 7, 12, 16, 12, 7), repeats: 6, division: '1/8T', decay: 4, spread: 80, spreadShape: 'widen', attack: 40, release: 300, formant: 85 }),
  make('seesaw', 'See-saw', 'Up a fourth, down a fourth, answering itself left and right.', { ...seq(5, -5), repeats: 8, division: '1/8', decay: 10, spread: 90, tails: 'cut', release: 40 }),
  make('yodel', 'Yodel', 'Octave flips in triplets.', { ...seq(12, 0, 7, 12, 0, 5), repeats: 9, division: '1/8T', decay: 7, spread: 50, tails: 'cut', release: 25, formant: 90 }),
  make('stammer', 'Stammer', 'One note, fast and hard: the syllable itself becomes the rhythm.', { ...seq(0), repeats: 12, division: '1/16', decay: 3, spread: 20, attack: 1, release: 12, tails: 'cut', original: 'cut' }),
  make('marble', 'Dropped Marble', 'Falls and speeds up like something bouncing to a stop.', { sync: false, ms: 420, rush: 17, repeats: 14, pattern: 'down', interval: 1, scale: 'minor', decay: 7, spread: 60, attack: 2, release: 40, tails: 'cut' }),
  make('undertow', 'Undertow', 'Backwards, sinking, underneath: each vowel swells into the next.', { mode: 'tape', reverse: 'all', repeats: 8, division: '1/8.', interval: 1, scale: 'minor', decay: 10, spread: 65, attack: 90, release: 60, original: 'duck' }),
  make('parenthesis', 'Parenthesis', 'The song stops, the cascade says its piece, and the song carries on.', { original: 'insert', anchor: 'end', repeats: 8, division: '1/16.', interval: 1, scale: 'minor', decay: 6, spread: 55, tails: 'cut', release: 30 }),
  make('doll', 'Faulty Doll', 'Broken arpeggio, 8 bits, every other one backwards.', { ...seq(0, 12, 3, -12, 7, 19), repeats: 14, division: '1/16', formant: 0, decay: 5, spread: 100, attack: 1, release: 15, tails: 'cut', reverse: 'alternate', character: 'bitcrush' }),
];

/** A preset applied over the current settings (which keep their BPM, KEY and METHOD). */
export const applyPreset = (current: EchoParams, preset: { params: unknown }): EchoParams => {
  const p = repairParams(preset.params);
  return { ...p, bpm: current.bpm, key: current.key, method: current.method };
};

export function presetParams(p: EchoParams): PresetParams {
  const { bpm: _b, key: _k, method: _m, ...rest } = p;
  return { ...rest, custom: [...rest.custom] };
}
