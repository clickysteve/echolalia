/**
 * ECHO: the cascade as a picture you can play with. Time runs across, pitch up and down; each
 * repetition is drawn as its own sound, fading through the dithers as it gets quieter. Drag
 * across it to draw the melody, or, in the other modes, the volume or the rhythm.
 */
import type { App } from '../app/app';
import { MAX_SEMITONES, noteName } from '../engine';
import { Surface, type Tone } from './canvas';
import { Melody, MELODY_LABEL, semitoneText, type Pen, type Point } from './melody';
import { Facts } from './settings';

const LEFT = 26;
const RIGHT = 6;
const TOP = 12;
const PAN = 15;

export class EchoView extends Melody {
  /** semitones shown either way */
  private range = 15;
  private readonly story: Facts;

  constructor(
    parent: HTMLElement,
    rect: [number, number, number, number],
    app: App,
    pen: Pen,
    /** where to write how it was made and how long it is */
    private facts: HTMLElement,
  ) {
    super(new Surface(parent, ...rect, MELODY_LABEL), app, pen);
    this.story = new Facts(app);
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
  protected override levelY(g: number): number {
    const base = this.s.h - PAN;
    return Math.round(base - g * (base - TOP - 3));
  }
  /** A level goes to the hand; so does a pitch that is grabbed far away from. */
  protected override get near(): number {
    return this.mode === 'pitch' ? 14 : 0;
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

    const levels = this.mode === 'level';
    if (levels) {
      for (const q of [0.25, 0.5, 0.75, 1]) {
        s.dotted(LEFT, this.levelY(q), w - LEFT, false, 'dim', q === 1 ? 3 : 6);
        s.text(String(q * 100), LEFT - 5, this.levelY(q) + 3, 'ink', { tiny: true, align: 'right' });
      }
    } else for (let st = -24; st <= 24; st += this.range > 20 ? 12 : 6) {
      if (Math.abs(st) > this.range) continue;
      s.dotted(LEFT, y(st), w - LEFT, false, 'dim', st % 12 ? 6 : 3);
      s.text(semitoneText(st), LEFT - 5, y(st) + 3, 'ink', { tiny: true, align: 'right' });
    }
    g.fillStyle = s.color('ink');
    g.fillRect(LEFT, base, w - LEFT, 1);
    s.text('L', LEFT - 5, base + 7, 'ink', { tiny: true, align: 'right' });
    s.text('R', LEFT - 5, h - 1, 'ink', { tiny: true, align: 'right' });

    const pos = this.position;
    /** an outline: around the line of its pitch, or, for the volume, standing on the ground */
    const shape = (peaks: Float32Array, x0: number, x1: number, st: number, gain: number, tone: Tone, color: string): void => {
      const cy = y(st);
      const a = Math.floor(x0);
      const b = Math.max(a + 2, Math.ceil(x1));
      const tall = 3 + 11 * gain;
      for (let px = a; px < b && px < w; px++) {
        const p = peaks[Math.min(peaks.length - 1, Math.floor(((px - x0) / Math.max(1, x1 - x0)) * peaks.length))] ?? 0;
        const half = Math.max(0, Math.round(p * tall));
        const top = levels ? this.levelY(Math.min(1, p) * gain) : cy - half;
        const bottom = levels ? base : cy + half + 1;
        if (bottom <= top) continue;
        g.fillStyle = s.color('paper');
        g.fillRect(px, top - 1, 1, bottom - top + (levels ? 1 : 2));
        g.fillStyle = s.fill(color, tone);
        g.fillRect(px, top, 1, bottom - top);
        if (tone !== 'solid') {
          g.fillStyle = color;
          g.fillRect(px, top, 1, 1);
          if (!levels) g.fillRect(px, bottom - 1, 1, 1);
        }
      }
    };

    shape(shapes[shapes.length - 1]!, x(plan.fragment.start), x(plan.fragment.end), 0, 1, 'solid', s.color('fragment'));
    const room = plan.reps.length > 1 ? (w - LEFT) / plan.reps.length : w;
    const crowded = room < 20;
    for (const rep of plan.reps) {
      if (rep.gain <= 0) continue;
      const x0 = x(rep.start);
      const x1 = x(rep.start + rep.length);
      const tone: Tone = rep.gain > 0.8 ? 'solid' : rep.gain > 0.5 ? 'grey' : rep.gain > 0.25 ? 'light' : 'dots';
      if (!levels) for (const st of rep.harmony) shape(shapes[rep.index]!, x0, x1, st, 0.3 * rep.gain, tone === 'solid' ? 'grey' : tone, s.note(st));
      shape(shapes[rep.index]!, x0, x1, rep.semitones, rep.gain, levels ? 'grey' : tone, s.note(rep.semitones));
    }
    // marks on top, so an overlapping neighbour never hides them
    const steps = this.mode === 'step';
    for (const rep of plan.reps) {
      const x0 = Math.round(x(rep.start));
      if (rep.step !== 'note') {
        const lit = steps && this.lit(rep.index);
        // a hold is drawn on the note it holds; a rest where its note would be
        const of = plan.reps[this.held(rep.index)]!;
        const held = rep.step === 'hold' && of.step === 'note';
        const cy = levels ? this.levelY(held ? of.gain : 0) : y(held ? of.semitones : rep.semitones);
        g.fillStyle = s.color('paper');
        g.fillRect(x0 - 1, cy - 4, 3, 9);
        if (held) {
          g.fillStyle = s.note(of.semitones);
          g.fillRect(x0, cy - 4, 1, 9);
        } else s.dotted(x0, cy - 4, 9, true, 'ink', 2);
        if (lit || (steps && !crowded) || (levels && !held && !crowded)) {
          const text = held ? 'HOLD' : 'REST';
          s.g.font = '10px Tiny5, sans-serif';
          const tw = Math.ceil(s.g.measureText(text).width);
          const ty = Math.max(9, cy - 14);
          g.fillStyle = s.color(lit ? 'ink' : 'paper');
          g.fillRect(x0 - 1, ty - 8, tw + 4, 10);
          s.text(text, x0 + 1, ty, lit ? 'paper' : 'ink', { size: 10 });
        }
        continue;
      }
      const color = s.note(rep.semitones);
      // the mark: a handle at its pitch, or a line across at its level
      const cy = levels ? this.levelY(rep.gain) : y(rep.semitones);
      const now = pos >= rep.start && pos < rep.start + rep.length;
      const lit = now || this.lit(rep.index);
      if (levels) {
        const next = plan.reps[rep.index + 1];
        const x1 = Math.round(next ? Math.min(x(next.start) - 2, x(rep.start + rep.length)) : x(rep.start + rep.length));
        g.fillStyle = now ? s.color('activity') : color;
        g.fillRect(x0, cy - 1, Math.max(3, x1 - x0), lit ? 3 : 2);
        g.fillRect(x0, cy, 1, base - cy);
      } else {
        g.fillStyle = s.color('paper');
        g.fillRect(x0 - 1, cy - 12, 3, 25);
        g.fillStyle = now ? s.color('activity') : color;
        g.fillRect(x0, cy - 12, lit ? 2 : 1, 25);
        for (const st of rep.gain > 0 ? rep.harmony : []) {
          g.fillStyle = s.color('paper');
          g.fillRect(x0 - 1, y(st) - 2, 9, 4);
          g.fillStyle = now ? s.color('activity') : s.note(st);
          g.fillRect(x0, y(st) - 1, 7, 2);
        }
      }
      if (!crowded || lit) {
        const name = !levels && room > 52 && r.tuning.note !== null ? ` ${noteName(r.tuning.note + rep.semitones)}` : '';
        const text = levels ? (rep.gain > 0 ? String(Math.round(rep.gain * 100)) : 'REST') : semitoneText(rep.semitones) + name;
        s.g.font = '10px Tiny5, sans-serif';
        const tw = Math.ceil(s.g.measureText(text).width);
        const ty = levels ? Math.max(9, cy - 3) : cy - 14 < 9 ? cy + 22 : cy - 14;
        g.fillStyle = lit ? color : s.color('paper');
        g.fillRect(x0 - 1, ty - 8, tw + 4, 10);
        s.text(text, x0 + 1, ty, lit ? 'paper' : 'ink', { size: 10 });
      }
      if (rep.gain <= 0) continue;
      g.fillStyle = now ? s.color('activity') : color;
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
