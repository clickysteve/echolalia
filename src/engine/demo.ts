/** The built-in singer and drummer (the engine generates them: engine/src/demo.cpp). */
import type { Audio } from './voice';
import { engine, floats } from './wasm';

function make(drums: number, sampleRate: number): Audio {
  const n = engine().demoNew!(drums, sampleRate);
  return { sampleRate, channels: [floats(engine().demoAudio!(), n).slice()] };
}
export const demoVoice = (sampleRate = 44100): Audio => make(0, sampleRate);
/** Two bars at 100 BPM, with a hole at the end to put a fill in. */
export const demoDrums = (sampleRate = 44100): Audio => make(1, sampleRate);
