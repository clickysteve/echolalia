/**
 * Hands on the repetitions: drag one up or down to change its pitch, drag across to draw a melody,
 * or use the arrow keys. Every look draws the repetitions in its own way and says where they are.
 */
import type { App } from '../app/app';
import { MAX_SEMITONES, noteName } from '../engine';
import { localPoint, trackDrag } from './dom';
import type { Surface } from './canvas';

export interface Point {
  x: number;
  y: number;
}

export const semitoneText = (st: number): string => (st > 0 ? '+' : st < 0 ? '−' : '') + String(Math.round(Math.abs(st) * 100) / 100);

export const MELODY_LABEL = 'Repetitions: pitch over time. Left and right choose one, up and down change its pitch';

export abstract class Melody {
  protected focus = 0;
  protected hover = -1;
  protected dragging = false;

  constructor(
    protected readonly s: Surface,
    protected readonly app: App,
  ) {
    const e = s.el;
    e.addEventListener('pointerdown', (ev) => this.press(ev));
    e.addEventListener('pointermove', (ev) => {
      const p = localPoint(e, ev);
      this.hover = app.rendered ? this.hit(p) : -1;
      e.style.cursor = this.hover >= 0 || this.dragging ? 'ns-resize' : this.cursorAt(p);
    });
    e.addEventListener('pointerleave', () => (this.hover = -1));
    e.addEventListener('dblclick', (ev) => this.app.rendered && this.hit(localPoint(e, ev)) >= 0 && this.app.setPitch(this.focus, 0));
    e.addEventListener('keydown', (ev) => this.key(ev));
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
  /** Grabbing this near moves a sound from where it is; grabbing farther away brings it to the hand. */
  protected near = Infinity;
  /** A drag has reached this height: make room, if there is any to make. */
  protected reach(_y: number): void {}
  /** A press that took hold of nothing. */
  protected miss(_p: Point, _ev: PointerEvent): void {}
  protected cursorAt(_: Point): string {
    return 'default';
  }

  /** Where the sound is now, in frames of the plan, or -1. */
  protected get position(): number {
    const { live, auditioning } = this.app;
    return live.playing && !auditioning ? live.position : (live.sounding ?? -1);
  }
  protected lit(index: number): boolean {
    return index === this.hover || (document.activeElement === this.s.el && index === this.focus);
  }

  /** The note, where the one that was sung is known; else how far it is from it. In full: both. */
  protected name(semitones: number, full: boolean): string {
    const st = semitoneText(semitones);
    const { sung } = this.app;
    if (sung === null) return st;
    const note = noteName(Math.round(sung) + semitones, this.app.params.key);
    return full ? `${note} ${st}` : note;
  }

  private press(ev: PointerEvent): void {
    if (ev.button !== 0) return;
    const p0 = localPoint(this.s.el, ev);
    const hit = this.app.rendered ? this.hit(p0) : -1;
    if (hit < 0) return this.miss(p0, ev);
    ev.preventDefault();
    this.s.el.focus();
    this.focus = hit;
    const from = p0.y - this.y(this.app.rendered!.plan.reps[hit]!.semitones);
    const offset = Math.abs(from) < this.near ? from : 0;
    const set = (x: number, y: number, fine: boolean): void => {
      this.reach(y);
      const raw = (this.y(0) - (y - offset)) / this.unit;
      const st = Math.max(-MAX_SEMITONES, Math.min(MAX_SEMITONES, fine ? Math.round(raw * 10) / 10 : Math.round(raw)));
      const to = this.across({ x, y });
      // a quick stroke skips repetitions: fill in the ones it passed over
      const was = this.focus;
      const dir = Math.sign(to - was);
      const start = this.app.params.pattern === 'custom' ? this.app.params.custom[was]! : st;
      for (let i = was + dir; dir && i !== to; i += dir) this.app.setPitch(i, Math.round(start + ((st - start) * (i - was)) / (to - was)));
      this.focus = to;
      this.app.setPitch(to, st);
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
}
