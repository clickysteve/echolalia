/**
 * ECHO: the cascade as a picture you can play with. Time runs across, pitch up and down; each
 * repetition is drawn as its own sound, fading through the dithers as it gets quieter. Drag
 * across it to draw the melody.
 */
import type { App } from '../app/app';
import { MAX_SEMITONES } from '../engine';
import { Surface, type Tone } from './canvas';
import { setTip } from './dom';
import { Melody, MELODY_LABEL, semitoneText, type Point } from './melody';
import { Facts } from './settings';

const LEFT = 26;
const RIGHT = 6;
const TOP = 12;
const PAN = 15;

export class EchoView extends Melody {
  /** semitones shown either way */
  private range = 15;
  protected override near = 14;
  private readonly story: Facts;

  constructor(
    parent: HTMLElement,
    rect: [number, number, number, number],
    app: App,
    /** where to write how it was made and how long it is */
    private facts: HTMLElement,
  ) {
    super(new Surface(parent, ...rect, MELODY_LABEL), app);
    this.story = new Facts(app);
    setTip(this.s.el, 'Drag up or down to change the pitch of a repetition; drag across to draw a melody. Shift: tenths of a semitone. Double-click: back to the original pitch. Keys: ← → choose, ↑ ↓ change.');
  }

  repaint(): void {
    this.s.repaint();
  }

  private span(): { t0: number; per: number } | null {
    const plan = this.app.rendered?.plan;
    if (!plan) return null;
    const t0 = plan.fragment.start;
    return { t0, per: (Math.max(plan.wetEnd, plan.fragment.end) - t0) / (this.s.w - LEFT - RIGHT) };
  }
  private get mid(): number {
    return (TOP + this.s.h - PAN) / 2;
  }
  protected get unit(): number {
    return (this.s.h - PAN - TOP) / (2 * this.range);
  }

  protected y(st: number): number {
    return this.mid - st * this.unit;
  }

  /** The repetition under x: the last one that has begun. */
  protected hit({ x }: Point): number {
    const v = this.span();
    if (!v) return -1;
    const f = v.t0 + (x - LEFT) * v.per;
    const { reps } = this.app.rendered!.plan;
    let i = 0;
    while (i < reps.length - 1 && reps[i + 1]!.start <= f + 2 * v.per) i++;
    return i;
  }

  protected override across(p: Point): number {
    return this.hit(p);
  }
  protected override reach(y: number): void {
    if (y < TOP - 6 || y > this.s.h - PAN + 6) this.range = MAX_SEMITONES + 2;
  }

  draw(): void {
    const { s, app } = this;
    const g = s.begin();
    const r = app.rendered;
    const v = this.span();
    if (!r || !v) return;
    const { plan, shapes } = r;
    if (!this.dragging) this.range = plan.reps.some((p) => Math.abs(p.semitones) > 13) ? MAX_SEMITONES + 2 : 15;
    const { w, h } = s;
    const base = h - PAN;
    const y = (st: number): number => Math.round(this.mid - st * this.unit);
    const x = (f: number): number => LEFT + (f - v.t0) / v.per;

    for (let st = -24; st <= 24; st += this.range > 20 ? 12 : 6) {
      if (Math.abs(st) > this.range) continue;
      s.dotted(LEFT, y(st), w - LEFT, false, 'dim', st % 12 ? 6 : 3);
      s.text(semitoneText(st), LEFT - 5, y(st) + 3, 'ink', { tiny: true, align: 'right' });
    }
    g.fillStyle = s.color('ink');
    g.fillRect(LEFT, base, w - LEFT, 1);
    s.text('L', LEFT - 5, base + 7, 'ink', { tiny: true, align: 'right' });
    s.text('R', LEFT - 5, h - 1, 'ink', { tiny: true, align: 'right' });

    const pos = this.position;
    const shape = (peaks: Float32Array, x0: number, x1: number, st: number, gain: number, tone: Tone, role: 'echo' | 'fragment'): void => {
      const cy = y(st);
      const a = Math.floor(x0);
      const b = Math.max(a + 2, Math.ceil(x1));
      const tall = 3 + 11 * gain;
      for (let px = a; px < b && px < w; px++) {
        const p = peaks[Math.min(peaks.length - 1, Math.floor(((px - x0) / Math.max(1, x1 - x0)) * peaks.length))] ?? 0;
        const half = Math.max(0, Math.round(p * tall));
        g.fillStyle = s.color('paper');
        g.fillRect(px, cy - half - 1, 1, 2 * half + 3);
        g.fillStyle = s.fill(role, tone);
        g.fillRect(px, cy - half, 1, 2 * half + 1);
        if (tone !== 'solid') {
          g.fillStyle = s.color(role);
          g.fillRect(px, cy - half, 1, 1);
          g.fillRect(px, cy + half, 1, 1);
        }
      }
    };

    shape(shapes[shapes.length - 1]!, x(plan.fragment.start), x(plan.fragment.end), 0, 1, 'solid', 'fragment');
    const crowded = plan.reps.length > 1 && (w - LEFT) / plan.reps.length < 20;
    for (const rep of plan.reps) {
      const x0 = x(rep.start);
      const x1 = x(rep.start + rep.length);
      const tone: Tone = rep.gain > 0.8 ? 'solid' : rep.gain > 0.5 ? 'grey' : rep.gain > 0.25 ? 'light' : 'dots';
      shape(shapes[rep.index]!, x0, x1, rep.semitones, rep.gain, tone, 'echo');
    }
    // marks on top, so an overlapping neighbour never hides them
    for (const rep of plan.reps) {
      const x0 = Math.round(x(rep.start));
      const cy = y(rep.semitones);
      const now = pos >= rep.start && pos < rep.start + rep.length;
      const lit = now || this.lit(rep.index);
      g.fillStyle = s.color('paper');
      g.fillRect(x0 - 1, cy - 12, 3, 25);
      g.fillStyle = s.color(now ? 'activity' : 'echo');
      g.fillRect(x0, cy - 12, lit ? 2 : 1, 25);
      if (!crowded || lit) {
        // the note itself where it is known; the distance too, for the one in hand
        const text = this.name(rep.semitones, lit);
        s.g.font = '10px Tiny5, sans-serif';
        const tw = Math.ceil(s.g.measureText(text).width);
        const ty = cy - 14 < 9 ? cy + 22 : cy - 14;
        g.fillStyle = s.color(lit ? 'echo' : 'paper');
        g.fillRect(x0 - 1, ty - 8, tw + 4, 10);
        s.text(text, x0 + 1, ty, lit ? 'paper' : 'ink', { size: 10 });
      }
      g.fillStyle = s.color(now ? 'activity' : 'echo');
      const py = base + 3 + Math.round(((rep.pan + 1) / 2) * (PAN - 6));
      g.fillRect(x0, py, lit ? 5 : 3, 3);
    }
    if (pos >= v.t0) {
      const px = Math.round(x(pos));
      if (px < w) {
        g.fillStyle = s.color('paper');
        g.fillRect(px - 1, TOP, 3, h - TOP);
        g.fillStyle = s.color('activity');
        g.fillRect(px, TOP, 1, h - TOP);
      }
    }
    const { text } = this.story;
    if (this.facts.textContent !== text) this.facts.textContent = text;
  }
}
