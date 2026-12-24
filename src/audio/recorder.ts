/** Microphone recording as plain PCM, with the browser's voice processing switched off. */
import type { Audio } from '../engine/voice';
import workletUrl from './capture.worklet.ts?worker&url';

export const MAX_RECORDING_SECONDS = 300;

export class Recorder {
  private blocks: Float32Array[][] = [];
  private frames = 0;
  level = 0;

  private constructor(
    private ctx: AudioContext,
    private stream: MediaStream,
  ) {}

  static async start(onFull: () => void): Promise<Recorder> {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot record here (it needs https or localhost).');
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    const ctx = new AudioContext();
    const r = new Recorder(ctx, stream);
    try {
      await ctx.audioWorklet.addModule(workletUrl);
      const node = new AudioWorkletNode(ctx, 'echolalia-capture', { numberOfOutputs: 0 });
      node.port.onmessage = (e: MessageEvent<Float32Array[]>) => {
        const b = e.data;
        r.blocks.push(b);
        r.frames += b[0]!.length;
        r.level = Math.max(r.level * 0.95, ...b[0]!.map(Math.abs));
        if (r.frames >= MAX_RECORDING_SECONDS * ctx.sampleRate) {
          node.port.onmessage = null;
          onFull();
        }
      };
      ctx.createMediaStreamSource(stream).connect(node);
      await ctx.resume();
    } catch (e) {
      r.release();
      throw e;
    }
    return r;
  }

  /** Forget what has been heard so far: the take starts now. */
  restart(): void {
    this.blocks = [];
    this.frames = 0;
  }

  get seconds(): number {
    return this.frames / this.ctx.sampleRate;
  }

  private release(): void {
    for (const t of this.stream.getTracks()) t.stop();
    void this.ctx.close();
  }

  stop(): Audio | null {
    const { sampleRate } = this.ctx;
    this.release();
    if (!this.frames) return null;
    const count = Math.min(2, ...this.blocks.map((b) => b.length));
    const channels = Array.from({ length: count }, () => new Float32Array(this.frames));
    let at = 0;
    for (const b of this.blocks) {
      channels.forEach((c, i) => c.set(b[i]!, at));
      at += b[0]!.length;
    }
    return { sampleRate, channels };
  }
}
