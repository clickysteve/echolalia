/**
 * Real-time playback of a Program, block by block, with no browser in it (the AudioWorklet is a
 * thin shell around this). Every discontinuity (start, stop, seek, loop, new settings) is a short
 * crossfade between two read positions, so nothing clicks while you turn the knobs.
 */
import { readProgram, type Program } from './program';

export const SWAP_FADE = 512;

interface Head {
  /** null = silence */
  program: Program | null;
  pos: number;
}

export interface Loop {
  start: number;
  end: number;
}

export class ProgramPlayer {
  private source: readonly Float32Array[] = [];
  private head: Head = { program: null, pos: 0 };
  private old: Head | null = null;
  private fade = 0;
  /** a change that arrived during a crossfade waits for it to finish */
  private waiting: Program | null = null;
  private loop: Loop | null = null;
  private tl = new Float32Array(128);
  private tr = new Float32Array(128);

  get playing(): boolean {
    return this.head.program !== null;
  }
  get position(): number {
    return this.head.pos;
  }

  setSource(channels: readonly Float32Array[]): void {
    this.source = channels;
    this.head = { program: null, pos: 0 };
    this.old = null;
    this.waiting = null;
  }

  private jump(to: Head): void {
    this.old = this.head;
    this.head = to;
    this.fade = SWAP_FADE;
  }

  play(program: Program, from: number, loop: Loop | null): void {
    this.waiting = null;
    this.loop = loop;
    this.jump({ program, pos: Math.max(0, Math.round(from)) });
  }

  stop(): void {
    this.waiting = null;
    if (this.playing) this.jump({ program: null, pos: this.head.pos });
  }

  /** New settings: carry on from the same place. */
  update(program: Program, loop: Loop | null): void {
    if (!this.playing) return;
    this.loop = loop;
    if (this.fade > 0) this.waiting = program;
    else this.jump({ program, pos: this.head.pos });
  }

  setLoop(loop: Loop | null): void {
    this.loop = loop;
  }

  private read(h: Head, L: Float32Array, R: Float32Array, n: number): void {
    if (h.program) readProgram(h.program, this.source, h.pos, L, R, n);
    else {
      L.fill(0, 0, n);
      R.fill(0, 0, n);
    }
    h.pos += n;
  }

  /** Fill L and R. Returns false when there is nothing left to play. */
  process(L: Float32Array, R: Float32Array): boolean {
    const n = L.length;
    if (this.tl.length < n) {
      this.tl = new Float32Array(n);
      this.tr = new Float32Array(n);
    }
    if (this.waiting && this.fade <= 0) {
      const program = this.waiting;
      this.waiting = null;
      this.jump({ program, pos: this.head.pos });
    }
    const { head, loop } = this;
    if (head.program && this.fade <= 0) {
      if (loop && head.pos >= loop.end) this.jump({ program: head.program, pos: loop.start });
      else if (!loop && head.pos >= head.program.total) this.head = { program: null, pos: head.pos };
    }
    this.read(this.head, L, R, n);
    if (this.fade > 0 && this.old) {
      this.read(this.old, this.tl, this.tr, n);
      for (let i = 0; i < n; i++) {
        const g = Math.max(0, this.fade - i) / SWAP_FADE;
        L[i] = L[i]! * (1 - g) + this.tl[i]! * g;
        R[i] = R[i]! * (1 - g) + this.tr[i]! * g;
      }
      this.fade -= n;
      if (this.fade <= 0) this.old = null;
    }
    return this.playing || this.fade > 0;
  }
}
