/** What the mouths of every soft look have in common: how wide they are open, and time. */
import { MAX_REPEATS, type Repetition } from '../../engine';
import { Surface } from '../canvas';
import type { Desk } from '../look';
import { Melody, MELODY_LABEL, type DrawMode, type Point } from '../melody';

const still = window.matchMedia('(prefers-reduced-motion: reduce)');
/** Seconds that pass only for those who like things to move. */
export class Clock {
  now = 0;
  private last = performance.now();
  tick(): number {
    const t = performance.now();
    if (!still.matches) this.now += Math.min(0.1, (t - this.last) / 1000);
    this.last = t;
    return this.now;
  }
}

export abstract class Scene extends Melody {
  /** how open the big one is, 0..1: as loud as what is heard */
  protected voice = 0;
  /** and each repetition's */
  protected readonly singing = new Float32Array(MAX_REPEATS);
  protected clock = 0;

  constructor(parent: HTMLElement, rect: [number, number, number, number], protected readonly desk: Desk, private readonly about: string) {
    super(new Surface(parent, ...rect, MELODY_LABEL, true), desk.app, desk.pen);
    this.penned();
  }
  protected override tip(mode: DrawMode): string {
    return `${this.about} ${super.tip(mode)}`;
  }

  protected get reps(): Repetition[] {
    return this.app.rendered?.plan.reps ?? [];
  }

  /** What there is to see of it: a hold of a rest is one more rest. */
  protected kind(r: Repetition): Repetition['step'] {
    if (r.step !== 'hold') return r.gain > 0 ? 'note' : 'rest';
    return this.reps[this.held(r.index)]!.gain > 0 ? 'hold' : 'rest';
  }
  /** A hold goes on at the pitch it holds. */
  protected pitch(r: Repetition): number {
    return this.kind(r) === 'hold' ? this.reps[this.held(r.index)]!.semitones : r.semitones;
  }
  /** What is written on it, in the way of drawing that is on; `lit`: it is the one in hand. */
  protected words(r: Repetition, lit: boolean): string {
    const kind = this.kind(r);
    if (kind !== 'note') return kind === 'hold' ? 'hold' : 'rest';
    return this.mode === 'level' ? `${Math.round(100 * r.gain)}%` : this.name(r.semitones, lit);
  }

  draw(clock: number): void {
    this.clock = clock;
    const { app, position, reps } = this;
    const shapes = app.rendered?.shapes;
    let loudest = 0;
    for (const r of reps) {
      const at = (position - r.start) / r.length;
      const peaks = shapes?.[r.index];
      const now = position >= 0 && at >= 0 && at < 1 && peaks ? Math.min(1, 1.15 * (peaks[Math.floor(at * peaks.length)] ?? 0)) : 0;
      // quick to open, slower to close
      this.singing[r.index] = Math.max(now, this.singing[r.index]! * 0.78);
      loudest = Math.max(loudest, now * r.gain);
    }
    this.voice = Math.max(app.live.playing ? Math.min(1, app.live.level * 1.7) : loudest, this.voice * 0.8);
    this.paint(this.s.begin());
  }
  protected abstract paint(g: CanvasRenderingContext2D): void;

  /** The big mouth: press it and it says it. */
  protected abstract inMouth(p: Point): boolean;
  protected override miss(p: Point, ev: PointerEvent): void {
    if (!this.inMouth(p)) return;
    ev.preventDefault();
    if (this.desk.host) this.desk.press(ev);
    else this.app.toggle();
  }
  protected override cursorAt(p: Point): string {
    return this.inMouth(p) ? 'pointer' : 'default';
  }

  /** A note's name in a pill. */
  protected tag(g: CanvasRenderingContext2D, text: string, x: number, y: number, o: { font: string; size: number; fill: string; ink: string; line?: string }): void {
    g.font = `700 ${o.size}px ${o.font}`;
    const h = o.size + 8;
    const w = Math.max(h, g.measureText(text).width + 16);
    g.beginPath();
    g.roundRect(x - w / 2, y - h / 2, w, h, h / 2);
    g.fillStyle = o.fill;
    g.fill();
    if (o.line) {
      g.strokeStyle = o.line;
      g.lineWidth = 2.5;
      g.stroke();
    }
    g.fillStyle = o.ink;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, x, y + 1);
    g.textBaseline = 'alphabetic';
  }
}
