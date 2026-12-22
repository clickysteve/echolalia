/**
 * Real-time playback of a Program, block by block (the AudioWorklet is a thin shell around this).
 * Every discontinuity (start, stop, seek, loop, new settings) is a short crossfade, so nothing
 * clicks while you turn the knobs.
 */
import { uploadProgram, type Program } from './program';
import { engine, floats } from './wasm';

export const SWAP_FADE = 512;

export interface Loop {
  start: number;
  end: number;
}

export class ProgramPlayer {
  private readonly handle = engine().playerNew!();
  private room = 0;
  private l = 0;
  private r = 0;

  get playing(): boolean {
    return engine().playerPlaying!(this.handle) !== 0;
  }
  get position(): number {
    return engine().playerPosition!(this.handle);
  }

  setSource(channels: readonly Float32Array[]): void {
    const e = engine();
    e.playerSource!(this.handle, channels.length, channels[0]!.length);
    channels.forEach((c, i) => floats(e.playerAudio!(this.handle, i), c.length).set(c));
    e.playerReady!(this.handle);
  }

  private with(program: Program, use: (handle: number) => void): void {
    const p = uploadProgram(program);
    use(p);
    // the player keeps it for as long as it needs it
    engine().programFree!(p);
  }

  play(program: Program, from: number, loop: Loop | null): void {
    this.with(program, (p) => engine().playerPlay!(this.handle, p, Math.max(0, Math.round(from)), loop?.start ?? 0, loop?.end ?? 0));
  }
  stop(): void {
    engine().playerStop!(this.handle);
  }
  /** New settings: carry on from the same place. */
  update(program: Program, loop: Loop | null): void {
    if (this.playing) this.with(program, (p) => engine().playerUpdate!(this.handle, p, loop?.start ?? 0, loop?.end ?? 0));
  }
  setLoop(loop: Loop | null): void {
    engine().playerLoop!(this.handle, loop?.start ?? 0, loop?.end ?? 0);
  }

  /** Fill L and R. Returns false when there is nothing left to play. */
  process(L: Float32Array, R: Float32Array): boolean {
    const e = engine();
    const n = L.length;
    if (this.room < n) {
      if (this.room) for (const at of [this.l, this.r]) e.release!(at);
      this.l = e.alloc!(n * 4);
      this.r = e.alloc!(n * 4);
      this.room = n;
    }
    const more = e.playerProcess!(this.handle, this.l, this.r, n) !== 0;
    L.set(floats(this.l, n));
    R.set(floats(this.r, n));
    return more;
  }
}
