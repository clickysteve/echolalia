/**
 * Hands on the repetitions: drag one up or down to change its pitch or its volume, click it to make
 * it a hold or a rest, drag across to do several, or use the arrow keys. Every look draws the
 * repetitions in its own way and says where they are.
 */
import type { App } from '../app/app';
import { levelsOf, MAX_SEMITONES, noteName, STEPS, type Step } from '../engine';
import { localPoint, setTip, trackDrag } from './dom';
import type { Surface } from './canvas';

export interface Point {
  x: number;
  y: number;
}

/** What a hand draws. Shared, so that it stays the same from look to look. */
export type DrawMode = 'pitch' | 'level' | 'step';
export interface Pen {
  mode: DrawMode;
}
export const DRAW: { value: DrawMode; label: string; tip: string }[] = [
  { value: 'pitch', label: 'PITCH', tip: 'Dragging the repetitions changes the notes. Key: V' },
  { value: 'level', label: 'VOLUME', tip: 'Dragging the repetitions changes how loud each one is. All the way down is a rest. Key: V' },
  { value: 'step', label: 'RHYTHM', tip: 'Clicking a repetition turns a note into a hold (the note before it goes on), then a rest, then a note again. Drag to do several. Key: V' },
];
const TIPS: Record<DrawMode, string> = {
  pitch: 'Drag up or down to change the pitch of a repetition; drag across to draw a melody. Shift: tenths of a semitone. Double-click: back to the original pitch. Keys: ← → choose, ↑ ↓ change.',
  level: 'Drag up or down to change the volume of a repetition; drag across to draw a shape. At the bottom it is a rest. Shift: single per cents. Double-click: full level. Keys: ← → choose, ↑ ↓ change.',
  step: 'Click a repetition: note, hold (the note before it goes on), rest, and round again. Drag across to do the same to several. Keys: ← → choose, ↑ ↓ change.',
};

export const semitoneText = (st: number): string => (st > 0 ? '+' : st < 0 ? '−' : '') + String(Math.round(Math.abs(st) * 100) / 100);

export const MELODY_LABEL = 'Repetitions: pitch over time. Left and right choose one, up and down change its pitch, its volume or whether it sounds';

const within = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

export abstract class Melody {
  protected focus = 0;
  protected hover = -1;
  protected dragging = false;

  constructor(
    protected readonly s: Surface,
    protected readonly app: App,
    private readonly pen: Pen,
  ) {
    const e = s.el;
    e.addEventListener('pointerdown', (ev) => this.press(ev));
    e.addEventListener('pointermove', (ev) => {
      const p = localPoint(e, ev);
      this.hover = this.under(p);
      e.style.cursor = this.hover >= 0 || this.dragging ? (this.mode === 'step' ? 'pointer' : 'ns-resize') : this.cursorAt(p);
    });
    e.addEventListener('pointerleave', () => (this.hover = -1));
    e.addEventListener('dblclick', (ev) => this.mode !== 'step' && this.under(localPoint(e, ev)) >= 0 && this.put(this.focus, this.mode === 'pitch' ? 0 : 100));
    e.addEventListener('keydown', (ev) => this.key(ev));
    this.penned();
  }

  /** The repetition to take hold of at a point, or -1. */
  protected abstract hit(p: Point): number;
  /** The one a drag has reached; by default a drag stays with the one it began on. */
  protected across(_: Point): number {
    return this.focus;
  }
  /** Where a pitch is, from the top; one semitone is `unit` high. */
  protected abstract y(semitones: number): number;
  protected abstract get unit(): number;
  /** Where a level (0..1) is. */
  protected levelY(g: number): number {
    return this.y(0) - 130 * g;
  }
  /** Grabbing this near moves a sound from where it is; grabbing farther away brings it to the hand. */
  protected get near(): number {
    return Infinity;
  }
  /** A drag has reached this height: make room, if there is any to make. */
  protected reach(_y: number): void {}
  /** A press that took hold of nothing. */
  protected miss(_p: Point, _ev: PointerEvent): void {}
  protected cursorAt(_: Point): string {
    return 'default';
  }
  /** What this look has to add about the ways of drawing. */
  protected tip(mode: DrawMode): string {
    return TIPS[mode];
  }

  get mode(): DrawMode {
    return this.pen.mode;
  }
  /** Another way of drawing was chosen. */
  penned(): void {
    setTip(this.s.el, this.tip(this.mode));
  }

  /** Where the sound is now, in frames of the plan, or -1. */
  protected get position(): number {
    const { live, auditioning } = this.app;
    return live.playing && !auditioning ? live.position : (live.sounding ?? -1);
  }
  protected lit(index: number): boolean {
    return index === this.hover || (document.activeElement === this.s.el && index === this.focus);
  }
  /** The note that is held on step `i`; the step itself when it is no hold. */
  protected held(i: number): number {
    while (i > 0 && this.app.params.steps[i] === 'hold') i--;
    return i;
  }
  /** What a hand takes hold of at step `i`: a held step belongs to the note it holds. */
  private owner(i: number): number {
    return this.mode === 'step' ? i : this.held(i);
  }
  private under(p: Point): number {
    return this.app.rendered ? this.owner(this.hit(p)) : -1;
  }

  /** The note, where the one that was sung is known; else how far it is from it. In full: both. */
  protected name(semitones: number, full: boolean): string {
    const st = semitoneText(semitones);
    const { note } = this.app.tuning;
    if (note === null) return st;
    return full ? `${noteName(note + semitones)} ${st}` : noteName(note + semitones);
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

  private press(ev: PointerEvent): void {
    if (ev.button !== 0) return;
    const p0 = localPoint(this.s.el, ev);
    const hit = this.under(p0);
    if (hit < 0) return this.miss(p0, ev);
    ev.preventDefault();
    this.s.el.focus();
    this.focus = hit;
    if (this.mode === 'step') return this.pressStep(ev, p0);

    const { mode } = this;
    const rep = this.app.rendered!.plan.reps[hit]!;
    const from = p0.y - (mode === 'pitch' ? this.y(rep.semitones) : this.levelY(rep.gain));
    const offset = Math.abs(from) < this.near ? from : 0;
    const value = (y: number, fine: boolean): number => {
      if (mode === 'pitch') {
        this.reach(y);
        const raw = (this.y(0) - (y - offset)) / this.unit;
        return within(fine ? Math.round(raw * 10) / 10 : Math.round(raw), -MAX_SEMITONES, MAX_SEMITONES);
      }
      const raw = (100 * (this.levelY(0) - (y - offset))) / (this.levelY(0) - this.levelY(1));
      return within(fine ? Math.round(raw) : 5 * Math.round(raw / 5), 0, 100);
    };
    const set = (x: number, y: number, fine: boolean): void => {
      const { params } = this.app;
      const v = value(y, fine);
      const to = this.owner(this.across({ x, y }));
      // a quick stroke skips repetitions: fill in the ones it passed over
      const was = this.focus;
      const dir = Math.sign(to - was);
      const start = mode === 'pitch' ? (params.pattern === 'custom' ? params.custom[was]! : v) : params.volume === 'draw' ? params.levels[was]! : v;
      for (let i = was + dir; dir && i !== to; i += dir) if (this.owner(i) === i) this.put(i, Math.round(start + ((v - start) * (i - was)) / (to - was)));
      this.focus = to;
      this.put(to, v);
    };
    this.dragging = true;
    let began = offset === 0 && this.near !== Infinity;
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

  private pressStep(ev: PointerEvent, p0: Point): void {
    const step = this.turned(this.focus, 1);
    const paint = (to: number): void => {
      const dir = Math.sign(to - this.focus);
      for (let i = this.focus; ; i += dir) {
        if (i > 0 || step !== 'hold') this.app.setStep(i, step);
        if (i === to) break;
      }
      this.focus = to;
    };
    paint(this.focus);
    trackDrag(ev, this.s.el, ({ dx, dy }) => paint(this.across({ x: p0.x + dx, y: p0.y + dy })));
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
      this.focus = this.owner(this.focus);
      if (this.mode === 'step') this.app.setStep(this.focus, this.turned(this.focus, up));
      else if (this.mode === 'level') this.put(this.focus, within(Math.round(100 * levelsOf(params, n)[this.focus]!) + up * (ev.shiftKey ? 1 : 5), 0, 100));
      else {
        const now = rendered.plan.reps[this.focus]?.semitones ?? 0;
        this.put(this.focus, Math.round(within(now + up * (ev.shiftKey ? 0.1 : 1), -MAX_SEMITONES, MAX_SEMITONES) * 10) / 10);
      }
    } else return;
    ev.preventDefault();
    ev.stopPropagation();
  }
}
