/** The AudioWorklet shell around the engine's ProgramPlayer. */
import { ProgramPlayer } from '../engine/player';
import { bootSync } from '../engine/wasm';
import type { FromPlayer, ToPlayer } from './protocol';

const REPORT = 6;

class Playback extends AudioWorkletProcessor {
  private player: ProgramPlayer;
  private blocks = 0;
  private peak = 0;
  private was = false;

  constructor(options: { processorOptions: { engine: Uint8Array<ArrayBuffer> } }) {
    super();
    bootSync(options.processorOptions.engine);
    this.player = new ProgramPlayer();
    this.port.onmessage = (e: MessageEvent<ToPlayer>) => {
      const m = e.data;
      if (m.type === 'source') this.player.setSource(m.channels);
      else if (m.type === 'play') this.player.play(m.program, m.from, m.loop);
      else if (m.type === 'update') this.player.update(m.program, m.loop);
      else if (m.type === 'loop') this.player.setLoop(m.loop);
      else this.player.stop();
    };
  }

  process(_in: Float32Array[][], outputs: Float32Array[][]): boolean {
    const [L, R] = outputs[0]!;
    if (!L || !R) return true;
    this.player.process(L, R);
    for (let i = 0; i < L.length; i += 4) this.peak = Math.max(this.peak, Math.abs(L[i]!), Math.abs(R[i]!));
    const playing = this.player.playing;
    if (playing !== this.was || (playing && ++this.blocks >= REPORT)) {
      const report: FromPlayer = { position: this.player.position, playing, level: this.peak };
      this.port.postMessage(report);
      this.blocks = 0;
      this.peak = 0;
      this.was = playing;
    }
    return true;
  }
}

registerProcessor('echolalia-playback', Playback);
