/** Factory presets: different musical ideas, not different amounts of the same one. */
import { DEFAULT_PARAMS, expandSequence, expandSteps, repairParams, type EchoParams } from './params';

/** BPM and KEY belong to the recording and METHOD to the material, so a preset sets none of them. */
export type PresetParams = Omit<EchoParams, 'bpm' | 'method' | 'key'>;

export interface Preset {
  id: string;
  name: string;
  about: string;
  /** made for drum hits */
  drums?: boolean;
  params: PresetParams;
}

const make = (id: string, name: string, about: string, p: Partial<PresetParams>): Preset => {
  const { bpm: _b, method: _m, key: _k, ...base } = DEFAULT_PARAMS;
  return { id, name, about, params: { ...base, ...p } };
};
/** Drums: tape (a hit keeps its edge), centred, sharp attack, one hit choking the last. */
const drums = (id: string, name: string, about: string, p: Partial<PresetParams>): Preset => ({
  ...make(id, name, about, { mode: 'tape', scale: 'chromatic', ...seq(0), attack: 1, release: 20, tails: 'cut', spread: 0, ...p }),
  drums: true,
});
const seq = (...steps: number[]): Partial<PresetParams> => ({ pattern: 'custom', custom: expandSequence(steps) });

/** x: a note, -: held, .: a rest; round and round */
const beat = (pattern: string): Partial<PresetParams> => ({ steps: expandSteps([...pattern].map((c) => (c === 'x' ? 'note' : c === '-' ? 'hold' : 'rest'))) });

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
  make('harp', 'Vowel Harp', 'An arpeggio of the chord, up to the top and back down, swinging a little.', { pattern: 'up', scale: 'majorChord', interval: 1, repeats: 16, division: '1/16', swing: 25, volume: 'swell', decay: 8, spread: 75, spreadShape: 'sweep', release: 120, human: 20 }),
  make('duet', 'Close Harmony', 'Walks down in thirds, like two people who have sung together for years.', { harmony: 'third', repeats: 7, division: '1/8', interval: 1, decay: 8, human: 35, attack: 12, release: 140, spread: 30 }),
  make('swelling', 'Here It Comes', 'Starts as a whisper and climbs until it is as loud as you were.', { pattern: 'up', scale: 'minor', interval: 1, repeats: 14, division: '1/16', volume: 'grow', decay: 15, spread: 80, spreadShape: 'widen', tails: 'cut', release: 30, original: 'duck' }),
  make('tresillo', 'Tresillo', 'Three, three, two: the syllable learns to dance.', { pattern: 'alternate', scale: 'minorPentatonic', interval: 5, stepIn: 'semitones', repeats: 12, division: '1/16', rhythm: 'tresillo', volume: 'accent', decay: 14, spread: 45, tails: 'cut', release: 40, human: 15 }),
  make('goodbye', 'Long Goodbye', 'Short, short, and one that will not let go; each time a little lower.', { ...beat('xxx---x---'), repeats: 10, division: '1/8', interval: 1, decay: 5, spread: 25, attack: 12, release: 160, swing: 30, human: 15 }),
  make('hiccup', 'Hiccup', 'Holes where you expect a note, and notes where you do not.', { ...seq(0, 0, 7, 0, 12, 0, 3, 0), ...beat('x.xx.x.xx-.x.xx-'), repeats: 16, division: '1/16', decay: 3, spread: 50, tails: 'cut', attack: 2, release: 20 }),
  drums('roll', 'Snare Roll', 'Drums. Thirty-seconds from nothing to full: the roll before the drop.', { repeats: 32, division: '1/32', volume: 'grow', decay: 8, human: 25 }),
  drums('press', 'Press Roll', 'Drums. Triplets that swell and sink back, a little loose.', { repeats: 24, division: '1/16T', volume: 'swell', decay: 12, human: 40, spread: 15 }),
  drums('fill', 'Round the Toms', 'Drums. One hit played round a kit that gets bigger, with accents, left to right.', { ...seq(5, 5, 5, 0, 0, 0, 0, -5, -5, -5, -5, -10, -10, -10, -10, -14), repeats: 16, division: '1/16', volume: 'accent', decay: 20, spread: 70, spreadShape: 'sweep', human: 15, release: 60 }),
  drums('ghosts', 'Ghost Notes', 'Drums. Quiet hits shuffling between the loud ones.', { repeats: 16, division: '1/16', volume: 'accent', decay: 35, swing: 50, human: 45, spread: 10 }),
  drums('ratchet', 'Ratchet', 'Drums. Sixty-fourths climbing like a toy being wound up.', { ...seq(0, 0, 0, 0, 2, 2, 2, 2, 4, 4, 4, 4, 7, 7, 7, 7, 9, 9, 9, 9, 12, 12, 12, 12, 14, 14, 14, 14, 19, 19, 19, 19), repeats: 32, division: '1/64', decay: 2, release: 5 }),
  drums('bounce', 'Dropped Stick', 'Drums. A stick let go on the skin: faster, quieter, gone.', { sync: false, ms: 260, rush: 14, repeats: 22, decay: 10, release: 15, human: 20 }),
  drums('dub', 'Dub Siren Snare', 'Drums. Dotted eighths, each lower and dirtier, into the distance.', { ...seq(-2, -4, -6, -8, -10, -12, -14, -16), repeats: 8, division: '1/8.', decay: 16, tails: 'ring', release: 200, spread: 80, character: 'cassette' }),
];

/** A preset applied over the current settings (which keep their BPM, KEY and METHOD). */
export const applyPreset = (current: EchoParams, preset: { params: unknown }): EchoParams => {
  const p = repairParams(preset.params);
  return { ...p, bpm: current.bpm, method: current.method, key: current.key };
};

export function presetParams(p: EchoParams): PresetParams {
  const { bpm: _b, method: _m, key: _k, ...rest } = p;
  return { ...rest, custom: [...rest.custom], levels: [...rest.levels], steps: [...rest.steps] };
}
