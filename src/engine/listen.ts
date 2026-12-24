/** Listening to the whole recording: what key it is in, and how fast it goes. Both may answer "not sure". */
import { decodeKey, type Key } from './pitch';
import type { Audio } from './voice';
import { engine, floats, scratch } from './wasm';

/** the engine listens to the first minute */
const LISTEN = 60;

function hear(name: 'keyFind' | 'tempoFind', { sampleRate, channels }: Audio): number {
  const frames = Math.min(channels[0]!.length, Math.ceil(LISTEN * sampleRate));
  return scratch((s) => {
    const at = s.floats(frames * channels.length);
    channels.forEach((c, i) => floats(at + 4 * i * frames, frames).set(c.subarray(0, frames)));
    return engine()[name]!(at, channels.length, frames, sampleRate);
  });
}

/** The key, or null when there is no clear one (speech, drums). */
export const findKey = (audio: Audio): Key | null => decodeKey(hear('keyFind', audio));

/** Beats per minute, 70 to 180, or null when nothing keeps time. */
export function findTempo(audio: Audio): number | null {
  const bpm = hear('tempoFind', audio);
  return Number.isNaN(bpm) ? null : bpm;
}
