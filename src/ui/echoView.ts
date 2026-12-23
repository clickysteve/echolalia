/**
 * ECHO: the cascade as a picture you can play with. Time runs across, pitch up and down; each
 * repetition is drawn as its own sound, fading through the dithers as it gets quieter. Drag
 * across it to draw the melody, or, in the other modes, the volume or the rhythm.
 */
import type { App } from '../app/app';
import { levelsOf, MAX_SEMITONES, noteName, STEPS, type Step } from '../engine';
import { Surface, type Tone } from './canvas';
import { localPoint, setTip, trackDrag } from './dom';

const LEFT = 26;
const RIGHT = 6;
const TOP = 12;
const PAN = 15;

export const semitoneText = (st: number): string => (st > 0 ? '+' : st < 0 ? '−' : '') + String(Math.round(Math.abs(st) * 100) / 100);

export type DrawMode = 'pitch' | 'level' | 'step';
const TIPS: Record<DrawMode, string> = {
  pitch: 'Drag up or down to change the pitch of a repetition; drag across to draw a melody. Shift: tenths of a semitone. Double-click: back to the original pitch. Keys: ← → choose, ↑ ↓ change.',
  level: 'Drag up or down to change the volume of a repetition; drag across to draw a shape. At the bottom it is a rest. Shift: single per cents. Double-click: full level. Keys: ← → choose, ↑ ↓ change.',
  step: 'Click a repetition: note, hold (the note before it goes on), rest, and round again. Drag across to do the same to several. Keys: ← → choose, ↑ ↓ change.',
};

export class EchoView {
  private s: Surface;
  /** semitones shown either way */
  private range = 15;
  private dragging = false;
  private focus = 0;
  private hover = -1;
  private idleAt = 0;
  private drawing: DrawMode = 'pitch';

  constructor(
    parent: HTMLElement,
    rect: [number, number, number, number],
    private app: App,
    /** where to write how it was made and how long it is */
    private facts: HTMLElement,
  ) {
    this.s = new Surface(parent, ...rect, 'Repetitions: pitch over time. Left and right choose one, up and down change its pitch, its volume or whether it sounds');
    const e = this.s.el;
    e.style.cursor = 'ns-resize';
    setTip(e, TIPS.pitch);
    e.addEventListener('pointerdown', (ev) => this.press(ev));
    e.addEventListener('pointermove', (ev) => (this.hover = this.at(localPoint(e, ev).x)));
    e.addEventListener('pointerleave', () => (this.hover = -1));
    e.addEventListener('dblclick', () => this.mode !== 'step' && this.focus >= 0 && this.put(this.focus, this.mode === 'pitch' ? 0 : 100));
    e.addEventListener('keydown', (ev) => this.key(ev));
  }

  /** What dragging changes. */
  get mode(): DrawMode {
    return this.drawing;
  }
  set mode(m: DrawMode) {
    this.drawing = m;
    this.s.el.style.cursor = m === 'step' ? 'pointer' : 'ns-resize';
    setTip(this.s.el, TIPS[m]);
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

  /** Where a level (0..1) is, in the volume picture. */
  private levelY(g: number): number {
    const base = this.s.h - PAN;
    return Math.round(base - g * (base - TOP - 3));
  }
  private put(i: number, v: number): void {
    if (this.mode === 'pitch') this.app.setPitch(i, v);
    else this.app.setLevel(i, v);
  }

  /** The next thing a step can be. The first has no note before it to hold. */
  private turned(i: number, by: 1 | -1): Step {
    const kinds = STEPS.filter((s) => i > 0 || s !== 'hold');
    return kinds[(kinds.indexOf(this.app.params.steps[i]!) + by + kinds.length) % kinds.length]!;
  }
  /** The note that is sounding at step `i`: a held step belongs to the one it holds. */
  private owner(i: number): number {
    if (this.mode === 'step') return i;
    while (i > 0 && this.app.params.steps[i] === 'hold') i--;
    return i;
  }

  /** The repetition under x: the last one that has begun. */
  private at(x: number): number {
    const v = this.span();
    if (!v) return -1;
    const f = v.t0 + (x - LEFT) * v.per;
    const { reps } = this.app.rendered!.plan;
    let i = 0;
    while (i < reps.length - 1 && reps[i + 1]!.start <= f + 2 * v.per) i++;
    return this.owner(i);
  }

  private press(ev: PointerEvent): void {
    if (ev.button !== 0 || !this.app.rendered) return;
    ev.preventDefault();
    this.s.el.focus();
    const p0 = localPoint(this.s.el, ev);
    this.focus = this.at(p0.x);
    if (this.mode === 'step') {
      const step = this.turned(this.focus, 1);
      const paint = (x: number): void => {
        const to = this.at(x);
        const dir = Math.sign(to - this.focus);
        for (let i = this.focus; ; i += dir) {
          if (i > 0 || step !== 'hold') this.app.setStep(i, step);
          if (i === to) break;
        }
        this.focus = to;
      };
      paint(p0.x);
      trackDrag(ev, this.s.el, ({ dx }) => paint(p0.x + dx));
      return;
    }
    const grabbed = this.app.rendered.plan.reps[this.focus]!.semitones;
    // grabbing near a sound moves it from where it is; grabbing far away brings it here
    const { mode } = this;
    const offset = mode === 'pitch' && Math.abs(p0.y - (this.mid - grabbed * this.unit)) < 14 ? p0.y - (this.mid - grabbed * this.unit) : 0;
    const set = (x: number, y: number, fine: boolean): void => {
      const { params } = this.app;
      let v: number;
      if (mode === 'pitch') {
        if (y < TOP - 6 || y > this.s.h - PAN + 6) this.range = MAX_SEMITONES + 2;
        const raw = (this.mid - (y - offset)) / this.unit;
        v = Math.max(-MAX_SEMITONES, Math.min(MAX_SEMITONES, fine ? Math.round(raw * 10) / 10 : Math.round(raw)));
      } else {
        const raw = (100 * (this.levelY(0) - y)) / (this.levelY(0) - this.levelY(1));
        v = Math.max(0, Math.min(100, fine ? Math.round(raw) : 5 * Math.round(raw / 5)));
      }
      const to = this.at(x);
      // a quick stroke skips repetitions: fill in the ones it passed over
      const from = this.focus;
      const dir = Math.sign(to - from);
      const start = mode === 'pitch' ? (params.pattern === 'custom' ? params.custom[from]! : v) : params.volume === 'draw' ? params.levels[from]! : v;
      for (let i = from + dir; dir && i !== to; i += dir) if (this.owner(i) === i) this.put(i, Math.round(start + ((v - start) * (i - from)) / (to - from)));
      this.focus = to;
      this.put(to, v);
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
    if (k === 'ArrowRight') {
      let to = this.focus + 1;
      while (to < n && this.owner(to) !== to) to++;
      if (to < n) this.focus = to;
    } else if (k === 'ArrowLeft') this.focus = this.owner(Math.max(0, this.focus - 1));
    else if (k === 'ArrowUp' || k === 'ArrowDown') {
      const up = k === 'ArrowUp' ? 1 : -1;
      if (this.mode === 'step') this.app.setStep(this.focus, this.turned(this.focus, up));
      this.focus = this.owner(this.focus);
      if (this.mode === 'step') {
        ev.preventDefault();
        ev.stopPropagation();
        return;
      }
      if (this.mode === 'level') {
        const was = Math.round(100 * levelsOf(params, n)[this.focus]!);
        this.app.setLevel(this.focus, Math.max(0, Math.min(100, was + up * (ev.shiftKey ? 1 : 5))));
        ev.preventDefault();
        ev.stopPropagation();
        return;
      }
      const now = rendered.plan.reps[this.focus]?.semitones ?? 0;
      const st = now + up * (ev.shiftKey ? 0.1 : 1);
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

    const pos = app.live.playing && !app.auditioning ? app.live.position : (app.live.sounding ?? -1);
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
        const lit = steps && (rep.index === this.hover || (document.activeElement === s.el && rep.index === this.focus));
        // a hold is drawn on the note it holds; a rest where its note would be
        let i = rep.index;
        while (i > 0 && plan.reps[i]!.step === 'hold') i--;
        const of = plan.reps[i]!;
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
      const lit = now || rep.index === this.hover || (document.activeElement === s.el && rep.index === this.focus);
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
    const over = (plan.wetEnd - app.frames) / plan.sampleRate;
    const how = { tape: 'TAPE', voice: 'STRETCH: VOICE', chord: 'STRETCH: CHORD', grain: 'STRETCH: GRAIN' }[r.method];
    const facts = [how, `${((plan.wetEnd - plan.wetStart) / plan.sampleRate).toFixed(2)} S`, ...(plan.dry.length === 1 && over > 0.005 ? [`${over.toFixed(2)} S PAST THE END`] : [])];
    if (!app.busy) this.idleAt = performance.now();
    const text = performance.now() - this.idleAt > 300 ? 'WORKING IT OUT…' : facts.join(' · ');
    if (this.facts.textContent !== text) this.facts.textContent = text;
  }
}
