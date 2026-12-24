/** The recording with round corners. Hands and zoom are WaveView's. */
import type { App } from '../../app/app';
import { Surface } from '../canvas';
import { WaveView, type WaveHands } from '../waveView';
import { path, type XY } from './lips';

export interface WaveInk {
  wave: string;
  line: string;
  fragment: string;
  inside: string;
  /** suggested endings, and the one in use */
  ending: string;
  chosen: string;
  ticks: string;
}

export class SoftWave extends WaveView {
  protected override readonly top = 11;
  protected override readonly strip = 13;

  constructor(
    parent: HTMLElement,
    rect: [number, number, number, number],
    app: App,
    hands: WaveHands,
    private readonly c: WaveInk,
  ) {
    super(parent, rect, app, hands, (label) => new Surface(parent, ...rect, label, true));
  }

  protected override paint(g: CanvasRenderingContext2D): void {
    const { s, app, c } = this;
    if (!app.source || !this.peaks) return;
    const { w, h } = s;
    const bottom = h - this.strip;
    const mid = (this.top + bottom) / 2;
    const half = (bottom - this.top) / 2 - 3;
    const { lo, hi } = this.cols();
    const end = Math.min(w, Math.floor(this.x(app.frames)));
    g.fillStyle = c.ticks;
    for (const [x, kind] of this.lines(end)) {
      g.globalAlpha = kind === 'bar' ? 0.9 : kind === 'beat' ? 0.45 : 0.2;
      g.fillRect(x - 1, this.top, 2, bottom - this.top);
    }
    g.globalAlpha = 1;
    const up: XY[] = [];
    const down: XY[] = [];
    for (let x = 0; x < end; x++) {
      up.push([x, mid - Math.max(0.8, hi[x]! * this.gain * half)]);
      down.push([x, mid + Math.max(0.8, -lo[x]! * this.gain * half)]);
    }
    const wave = path([...up, ...down.reverse()], true);
    g.fillStyle = c.wave;
    g.fill(wave);
    if (end < w) {
      // past the end of the recording
      g.globalAlpha = 0.35;
      for (let x = end + 5; x < w; x += 9) g.fillRect(x, mid - 1, 4, 2);
      g.globalAlpha = 1;
    }

    const a = this.x(app.selection.start);
    const b = Math.max(a + 3, this.x(app.selection.end));
    const box = new Path2D();
    box.roundRect(a, this.top, b - a, bottom - this.top, Math.min(11, (b - a) / 2));
    g.fillStyle = c.fragment;
    g.fill(box);
    g.save();
    g.clip(box);
    g.fillStyle = c.inside;
    g.fill(wave);
    g.restore();
    g.strokeStyle = c.line;
    g.lineWidth = 3;
    g.stroke(box);

    if (app.rendered) {
      g.fillStyle = c.ticks;
      for (const r of app.rendered.plan.reps) {
        if (r.gain <= 0) continue;
        const f = this.landing(r.start);
        if (f === null) continue;
        g.beginPath();
        g.arc(this.x(f), this.top / 2 - 1, 1.2 + 2.6 * r.gain, 0, 7);
        g.fill();
      }
    }
    for (const f of app.endings) {
      const x = this.x(f.start);
      g.fillStyle = f.start === app.selection.start && f.end === app.selection.end ? c.chosen : c.ending;
      g.beginPath();
      g.roundRect(x, bottom + 5, Math.max(6, this.x(f.end) - x), 6, 3);
      g.fill();
    }
    g.fillStyle = c.line;
    if (!app.looping) for (let y = this.top, x = this.x(app.cursor); y < bottom; y += 6) g.fillRect(x - 1, y, 2, 3);
    const at = this.playing ?? this.around;
    if (at !== null) {
      const x = this.x(at);
      g.fillStyle = c.inside;
      g.fillRect(x - 3, this.top, 6, bottom - this.top);
      g.fillStyle = c.line;
      g.fillRect(x - 1.5, this.top, 3, bottom - this.top);
    }
  }
}
