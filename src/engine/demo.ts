/** The built-in singer (the engine generates it: engine/src/demo.cpp). */
import type { Audio } from './voice';
import { engine, floats, scratch } from './wasm';

export function demoVoice(sampleRate = 44100): Audio {
  return scratch((s) => {
    const n = engine().demoFrames!(sampleRate);
    const at = s.floats(n);
    engine().demoInto!(sampleRate, at);
    return { sampleRate, channels: [floats(at, n).slice()] };
  });
}
