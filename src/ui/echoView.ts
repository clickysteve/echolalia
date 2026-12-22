/**
 * ECHO: the cascade as a picture you can play with. Time runs across, pitch up and down; each
 * repetition is drawn as its own sound, fading through the dithers as it gets quieter. Drag
 * across it to draw the melody.
 */
import type { App } from '../app/app';
import { MAX_SEMITONES, noteName } from '../engine';
import { Surface, type Tone } from './canvas';
import { localPoint, setTip, trackDrag } from './dom';

const LEFT = 26;
const RIGHT = 6;
const TOP = 12;
const PAN = 15;

export const semitoneText = (st: number): string => (st > 0 ? '+' : st < 0 ? '−' : '') + String(Math.round(Math.abs(st) * 100) / 100);

export class EchoView {
  private s: Surface;
  /** semitones shown either way */
  private range = 15;
  private dragging = false;
  private focus = 0;
  private hover = -1;
  private idleAt = 0;

  constructor(
    parent: HTMLElement,
    rect: [number, number, number, number],
    private app: App,
    /** where to write how it was made and how long it is */
    private facts: HTMLElement,
  ) {
    this.s = new Surface(parent, ...rect, 'Repetitions: pitch over time. Left and right choose one, up and down change its pitch');
    const e = this.s.el;
    e.style.cursor = 'ns-resize';
    setTip(e, 'Drag up or down to change the pitch of a repetition; drag across to draw a melody. Shift: tenths of a semitone. Double-click: back to the original pitch. Keys: ← → choose, ↑ ↓ change.');
    e.addEventListener('pointerdown', (ev) => this.press(ev));
    e.addEventListener('pointermove', (ev) => (this.hover = this.at(localPoint(e, ev).x)));
    e.addEventListener('pointerleave', () => (this.hover = -1));
    e.addEventListener('dblclick', () => this.focus >= 0 && this.app.setPitch(this.focus, 0));
    e.addEventListener('keydown', (ev) => this.key(ev));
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
  private get unit(): number {
    return (this.s.h - PAN - TOP) / (2 * this.range);
  }

  /** The repetition under x: the last one that has begun. */
  private at(x: number): number {
    const v = this.span();
    if (!v) return -1;
    const f = v.t0 + (x - LEFT) * v.per;
    const { reps } = this.app.rendered!.plan;
    let i = 0;
    while (i < reps.length - 1 && reps[i + 1]!.start <= f + 2 * v.per) i++;
    return i;
  }

  private press(ev: PointerEvent): void {
    if (ev.button !== 0 || !this.app.rendered) return;
    ev.preventDefault();
    this.s.el.focus();
    const p0 = localPoint(this.s.el, ev);
    this.focus = this.at(p0.x);
    const grabbed = this.app.rendered.plan.reps[this.focus]!.semitones;
    // grabbing near a sound moves it from where it is; grabbing far away brings it here
    const offset = Math.abs(p0.y - (this.mid - grabbed * this.unit)) < 14 ? p0.y - (this.mid - grabbed * this.unit) : 0;
    const set = (x: number, y: number, fine: boolean): void => {
      if (y < TOP - 6 || y > this.s.h - PAN + 6) this.range = MAX_SEMITONES + 2;
      const raw = (this.mid - (y - offset)) / this.unit;
      const st = Math.max(-MAX_SEMITONES, Math.min(MAX_SEMITONES, fine ? Math.round(raw * 10) / 10 : Math.round(raw)));
      const to = this.at(x);
      // a quick stroke skips repetitions: fill in the ones it passed over
      const from = this.focus;
      const dir = Math.sign(to - from);
      const start = this.app.params.pattern === 'custom' ? this.app.params.custom[from]! : st;
      for (let i = from + dir; dir && i !== to; i += dir) this.app.setPitch(i, Math.round(start + ((st - start) * (i - from)) / (to - from)));
      this.focus = to;
      this.app.setPitch(to, st);
    };
    this.dragging = true;
    let began = offset === 0;
    if (began) set(p0.x, p0.y, ev.shiftKey);
    trackDrag(
      ev,
      this.s.el,
      ({ dx, dy, ev: e }) => {
        if (!began && Math.abs(dx) + Math.abs(dy) < 3) return;
        began = true;
        set(p0.x + dx, p0.y + dy, e.shiftKey);
      },
      () => (this.dragging = false),
    );
  }

  private key(ev: KeyboardEvent): void {
    const { rendered, params } = this.app;
    if (!rendered || ev.metaKey || ev.ctrlKey) return;
    const n = params.repeats;
    this.focus = Math.min(this.focus, n - 1);
    const k = ev.key;
    if (k === 'ArrowRight') this.focus = Math.min(n - 1, this.focus + 1);
    else if (k === 'ArrowLeft') this.focus = Math.max(0, this.focus - 1);
    else if (k === 'ArrowUp' || k === 'ArrowDown') {
      const now = rendered.plan.reps[this.focus]?.semitones ?? 0;
      const st = now + (k === 'ArrowUp' ? 1 : -1) * (ev.shiftKey ? 0.1 : 1);
      this.app.setPitch(this.focus, Math.round(Math.max(-MAX_SEMITONES, Math.min(MAX_SEMITONES, st)) * 10) / 10);
    } else return;
    ev.preventDefault();
    ev.stopPropagation();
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

    const pos = app.live.playing && !app.auditioning ? app.live.position : (app.live.sounding ?? -1);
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
      const lit = now || rep.index === this.hover || (document.activeElement === s.el && rep.index === this.focus);
      g.fillStyle = s.color('paper');
      g.fillRect(x0 - 1, cy - 12, 3, 25);
      g.fillStyle = s.color(now ? 'activity' : 'echo');
      g.fillRect(x0, cy - 12, lit ? 2 : 1, 25);
      if (!crowded || lit) {
        // the note itself where it is known; the distance too, for the one in hand
        const st = semitoneText(rep.semitones);
        const name = plan.sung === null ? '' : noteName(Math.round(plan.sung) + rep.semitones, app.params.key);
        const text = name && lit ? `${name} ${st}` : name || st;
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
    const over = (plan.wetEnd - app.frames) / plan.sampleRate;
    const how = { tape: 'TAPE', voice: 'STRETCH: VOICE', chord: 'STRETCH: CHORD', grain: 'STRETCH: GRAIN' }[r.method];
    const facts = [how, `${((plan.wetEnd - plan.wetStart) / plan.sampleRate).toFixed(2)} S`, ...(plan.dry.length === 1 && over > 0.005 ? [`${over.toFixed(2)} S PAST THE END`] : [])];
    if (!app.busy) this.idleAt = performance.now();
    const text = performance.now() - this.idleAt > 300 ? 'WORKING IT OUT…' : facts.join(' · ');
    if (this.facts.textContent !== text) this.facts.textContent = text;
  }
}
