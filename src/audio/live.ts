/** Live playback: an AudioContext at the recording's own sample rate, and the playback worklet. */
import type { Loop, Program } from '../engine';
import { engineBytes } from '../engine/bytes';
import type { Audio } from '../engine/voice';
import workletUrl from './playback.worklet.ts?worker&url';
import type { FromPlayer, ToPlayer } from './protocol';
import type { PlaybackSide } from './sides';

export class LivePlayer implements PlaybackSide {
  playing = false;
  position = 0;
  level = 0;
  private ctx: AudioContext | null = null;
  private node: AudioWorkletNode | null = null;
  private out: GainNode | null = null;
  private opening: Promise<void> | null = null;
  private source: Audio | null = null;
  private volume = 0.8;

  constructor(private onChange: () => void) {}

  setSource(a: Audio): void {
    this.source = a;
    this.playing = false;
    if (this.ctx && this.ctx.sampleRate !== a.sampleRate) this.close();
    else this.send({ type: 'source', channels: a.channels });
  }

  private close(): void {
    void this.ctx?.close();
    this.ctx = this.node = this.out = this.opening = null;
  }

  private send(m: ToPlayer): void {
    this.node?.port.postMessage(m);
  }

  /** Must first be called from a click or key press (browsers do not start audio otherwise). */
  private async open(): Promise<void> {
    const a = this.source;
    if (!a) return;
    if (!this.opening) {
      const ctx = new AudioContext({ sampleRate: a.sampleRate, latencyHint: 'interactive' });
      this.ctx = ctx;
      this.opening = (async () => {
        if (!ctx.audioWorklet) throw new Error('This browser needs a secure page (https or localhost) to play audio.');
        await ctx.audioWorklet.addModule(workletUrl);
        if (this.ctx !== ctx) return;
        const node = new AudioWorkletNode(ctx, 'echolalia-playback', { numberOfInputs: 0, outputChannelCount: [2], processorOptions: { engine: engineBytes() } });
        node.port.onmessage = (e: MessageEvent<FromPlayer>) => {
          if (this.node !== node) return;
          const { playing } = this;
          Object.assign(this, e.data);
          if (playing !== this.playing) this.onChange();
        };
        this.node = node;
        this.out = new GainNode(ctx, { gain: this.volume });
        node.connect(this.out).connect(ctx.destination);
        this.send({ type: 'source', channels: this.source!.channels });
      })();
      this.opening.catch(() => this.close());
    }
    await this.opening;
    await this.ctx?.resume();
  }

  async play(program: Program, from: number, loop: Loop | null): Promise<void> {
    await this.open();
    this.position = from;
    this.send({ type: 'play', program, from, loop });
  }

  update(program: Program, loop: Loop | null): void {
    this.send({ type: 'update', program, loop });
  }

  setLoop(loop: Loop | null): void {
    this.send({ type: 'loop', loop });
  }

  stop(): void {
    this.send({ type: 'stop' });
  }

  get gain(): number {
    return this.volume;
  }
  set gain(v: number) {
    this.volume = v;
    if (this.out && this.ctx) this.out.gain.setTargetAtTime(v, this.ctx.currentTime, 0.01);
  }
}
