/**
 * WORD: the recording, and the piece of it to repeat. Drag to select; drag the selection's edges
 * or its middle to adjust it; click it to hear it. The strip under the waveform offers the end of
 * each syllable, or each drum hit; the ticks along the top show where the repetitions will land.
 */
import { snapToZeroCrossing } from '@slopfactory/core/sampler';
import type { App } from '../app/app';
import type { Place } from '../app/host';
import { outputToSource, sourceToOutput, type Audio } from '../engine';
import { Surface } from './canvas';
import { localPoint, setTip, trackDrag } from './dom';

const STRIP = 9;
const TOP = 9;
const MIP = 256;
const EDGE = 5;

interface Peaks {
  lo: Float32Array;
  hi: Float32Array;
}

/** Lowest and highest sample of every MIP frames, so that a long recording draws quickly. */
function mip(a: Audio): Peaks {
  const n = Math.ceil(a.channels[0]!.length / MIP);
  const lo = new Float32Array(n);
  const hi = new Float32Array(n);
  for (const c of a.channels) {
    for (let i = 0; i < c.length; i++) {
      const b = (i / MIP) | 0;
      const v = c[i]!;
      if (v < lo[b]!) lo[b] = v;
      if (v > hi[b]!) hi[b] = v;
    }
  }
  return { lo, hi };
}

/** The nearest zero crossing within 5 ms (Core's search, given only the audio around it). */
export function snapFrame(a: Audio, frame: number): number {
  const reach = Math.round(0.005 * a.sampleRate);
  const from = Math.max(0, frame - 2 * reach);
  const near = { sampleRate: a.sampleRate, channels: a.channels.map((c) => c.slice(from, frame + 2 * reach)) };
  if (near.channels[0]!.length < 4) return frame;
  return from + Math.round(snapToZeroCrossing(near, (frame - from) / a.sampleRate, 0.005) * a.sampleRate);
}

/** What a hand does here, and what else there is to see. */
export interface WaveHands {
  /** whether edges go to zero crossings */
  snap: { on: boolean };
  /** a click takes the sound under it */
  picks?: (frame: number) => void;
  /** the bars of the song */
  place?: () => Place | null;
  /** where the song is, or -1 */
  around?: () => number;
}

export class WaveView {
  protected s: Surface;
  private from = 0;
  private to = 1;
  protected peaks: Peaks | null = null;
  private columns: Peaks | null = null;
  private columnsFor = '';
  protected gain = 1;
  /** the room above for the ticks and below for the endings */
  protected readonly top: number = TOP;
  protected readonly strip: number = STRIP;
  private frames = 0;
  /** where the view begins: past the opening silence, with TRIM */
  private floor = 0;

  constructor(
    parent: HTMLElement,
    rect: [number, number, number, number],
    protected app: App,
    protected hands: WaveHands,
    surface = (label: string): Surface => new Surface(parent, ...rect, label),
  ) {
    this.s = surface('Waveform: drag to select the fragment to repeat');
    const e = this.s.el;
    setTip(e, 'Drag across the sound to repeat. Drag an edge to trim it, the middle to move it; click it to hear it alone. Click elsewhere to start PLAY there (LOOP off). Wheel: zoom; sideways or Shift: scroll.');
    e.addEventListener('pointerdown', (ev) => this.press(ev));
    e.addEventListener('pointermove', (ev) => (e.style.cursor = this.cursorAt(localPoint(e, ev))));
    e.addEventListener('wheel', (ev) => this.wheel(ev), { passive: false });
    e.addEventListener('keydown', (ev) => this.key(ev));
  }

  // ---------------------------------------------------------------- view

  /** The timeline reaches past the recording when the cascade does. */
  private get extent(): number {
    const { rendered, frames } = this.app;
    return Math.max(1, frames, rendered && rendered.plan.dry.length === 1 ? rendered.plan.wetEnd : 0);
  }
  protected get per(): number {
    return (this.to - this.from) / this.s.w;
  }
  protected x(frame: number): number {
    return (frame - this.from) / this.per;
  }
  private frame(x: number): number {
    return Math.round(this.from + x * this.per);
  }

  private view(from: number, to: number): void {
    const min = this.s.w / 4;
    const low = this.app.trimStart;
    const len = Math.min(this.extent - low, Math.max(min, to - from));
    this.from = Math.max(low, Math.min(this.extent - len, from));
    this.to = this.from + len;
  }

  loaded(): void {
    const a = this.app.source!;
    // round and round: the next time looks like this time, from where one was looking
    const same = this.frames === a.channels[0]!.length && !!this.hands.place?.();
    this.frames = a.channels[0]!.length;
    this.peaks = mip(a);
    this.columnsFor = '';
    let top = 0;
    for (const v of this.peaks.hi) top = Math.max(top, v);
    for (const v of this.peaks.lo) top = Math.max(top, -v);
    // quiet recordings are drawn at a readable size
    this.gain = top > 0 ? Math.min(20, 0.95 / top) : 1;
    if (!same) this.fit();
  }
  fit(): void {
    this.floor = this.app.trimStart;
    this.view(this.floor, this.extent);
  }
  /** Zoom so that the selection is comfortably in the middle. */
  focusSelection(): void {
    const { start, end } = this.app.selection;
    const len = Math.max(end - start, 0.05 * this.app.sampleRate);
    this.view(start - len * 1.5, end + len * 1.5);
  }
  zoom(factor: number, at?: number): void {
    const { start, end } = this.app.selection;
    const c = at ?? (start + end) / 2;
    const inside = c >= this.from && c <= this.to ? (c - this.from) / (this.to - this.from) : 0.5;
    const len = Math.min(this.extent, (this.to - this.from) * factor);
    this.view(c - inside * len, c + (1 - inside) * len);
  }
  /** Bring the selection into view if it is not. */
  reveal(): void {
    const { start, end } = this.app.selection;
    const len = this.to - this.from;
    if (end - start > len) this.focusSelection();
    else if (start < this.from || end > this.to) this.view((start + end - len) / 2, (start + end + len) / 2);
  }
  repaint(): void {
    this.s.repaint();
  }

  // ---------------------------------------------------------------- hands

  private zone(p: { x: number; y: number }): 'start' | 'end' | 'inside' | 'strip' | 'outside' {
    if (p.y >= this.s.h - this.strip) return 'strip';
    const a = this.x(this.app.selection.start);
    const b = this.x(this.app.selection.end);
    // a selection only a few pixels wide keeps a middle to hold it by
    const e = Math.min(EDGE, Math.max(1, (b - a) / 3));
    if (Math.abs(p.x - a) <= e || (p.x < a && a - p.x <= EDGE)) return 'start';
    if (Math.abs(p.x - b) <= e || (p.x > b && p.x - b <= EDGE)) return 'end';
    return p.x > a && p.x < b ? 'inside' : 'outside';
  }
  private cursorAt(p: { x: number; y: number }): string {
    const z = this.zone(p);
    return z === 'start' || z === 'end' ? 'ew-resize' : z === 'inside' ? 'grab' : z === 'strip' ? 'pointer' : 'crosshair';
  }

  private press(ev: PointerEvent): void {
    const { app } = this;
    const a = app.source;
    if (!a || ev.button !== 0) return;
    ev.preventDefault();
    this.s.el.focus();
    const p = localPoint(this.s.el, ev);
    const zone = this.zone(p);
    const at = this.frame(p.x);
    if (zone === 'strip') {
      const hit = app.endings.find((f) => at >= f.start - 3 * this.per && at <= f.end + 3 * this.per);
      if (hit) app.select(hit);
      return;
    }
    const { start, end } = app.selection;
    const fixed = zone === 'start' ? end : zone === 'end' ? start : at;
    const place = (f: number): number => (this.hands.snap.on ? snapFrame(a, Math.max(0, Math.min(app.frames, f))) : f);
    trackDrag(
      ev,
      this.s.el,
      ({ dx }) => {
        if (Math.abs(dx) < 2 && zone !== 'start' && zone !== 'end') return;
        const d = Math.round(dx * this.per);
        if (zone === 'inside') {
          const len = end - start;
          const s = Math.max(0, Math.min(app.frames - len, place(start + d)));
          app.select({ start: s, end: s + len });
        } else {
          const moving = zone === 'start' ? start + d : zone === 'end' ? end + d : at + d;
          app.select({ start: place(moving), end: zone === 'outside' ? place(fixed) : fixed });
        }
      },
      ({ moved }) => {
        if (moved) return;
        if (zone === 'inside') void app.audition();
        else if (zone === 'outside') (this.hands.picks ?? ((f) => app.setCursor(f)))(at);
      },
    );
  }

  private wheel(ev: WheelEvent): void {
    ev.preventDefault();
    const sideways = ev.shiftKey ? ev.deltaY || ev.deltaX : Math.abs(ev.deltaX) > Math.abs(ev.deltaY) ? ev.deltaX : 0;
    if (sideways) {
      const d = sideways * this.per;
      this.view(this.from + d, this.to + d);
    } else this.zoom(Math.exp(Math.max(-60, Math.min(60, ev.deltaY)) * 0.006), this.frame(localPoint(this.s.el, ev).x));
  }

  private key(ev: KeyboardEvent): void {
    if (ev.metaKey || ev.ctrlKey) return;
    const dir = ev.key === 'ArrowRight' ? 1 : ev.key === 'ArrowLeft' ? -1 : 0;
    if (dir) {
      const d = dir * Math.max(1, Math.round(this.per));
      const { start, end } = this.app.selection;
      const len = end - start;
      if (ev.shiftKey) this.app.select({ start, end: Math.max(start + 1, end + d) });
      else {
        const s = Math.max(0, Math.min(this.app.frames - len, start + d));
        this.app.select({ start: s, end: s + len });
      }
      this.reveal();
    } else if (ev.key === '+' || ev.key === '=') this.zoom(0.7);
    else if (ev.key === '-') this.zoom(1 / 0.7);
    else return;
    ev.preventDefault();
    ev.stopPropagation();
  }

  // ---------------------------------------------------------------- drawing

  protected cols(): Peaks {
    const key = `${this.from}|${this.to}`;
    if (this.columns && this.columnsFor === key) return this.columns;
    const { w } = this.s;
    const a = this.app.source!;
    const lo = new Float32Array(w);
    const hi = new Float32Array(w);
    const coarse = this.per >= 2 * MIP;
    const n = this.app.frames;
    for (let x = 0; x < w; x++) {
      const f0 = Math.floor(this.from + x * this.per);
      const f1 = Math.max(f0 + 1, Math.floor(this.from + (x + 1) * this.per));
      if (f0 >= n) break;
      let l = Infinity;
      let h = -Infinity;
      if (coarse) {
        for (let b = Math.floor(f0 / MIP); b < f1 / MIP && b < this.peaks!.lo.length; b++) {
          l = Math.min(l, this.peaks!.lo[b]!);
          h = Math.max(h, this.peaks!.hi[b]!);
        }
      } else {
        // one frame of overlap joins neighbouring columns when zoomed far in
        for (const c of a.channels) {
          for (let i = f0; i <= f1 && i < n; i++) {
            const v = c[i]!;
            if (v < l) l = v;
            if (v > h) h = v;
          }
        }
      }
      lo[x] = l;
      hi[x] = h;
    }
    this.columns = { lo, hi };
    this.columnsFor = key;
    return this.columns;
  }

  draw(): void {
    // TRIM switched, or the selection moved into what it had cut: show it all again
    if (this.app.source && this.app.trimStart !== this.floor) this.fit();
    // the timeline can shrink (fewer repetitions) or grow under a view that showed all of it
    if (this.app.source && this.to > this.extent) this.view(this.from, this.to);
    this.paint(this.s.begin());
  }
  /** Where the sound is now, in frames of the recording, or null. */
  protected get playing(): number | null {
    const { app } = this;
    const plan = app.rendered?.plan;
    const at = app.live.playing ? app.live.position : (app.live.sounding ?? -1);
    if (at < 0) return null;
    if (app.live.playing && app.auditioning) return app.selection.start + at;
    return plan ? this.landing(at) : null;
  }
  /** Where in the recording a moment of the output is, if it is anywhere. */
  protected landing(frame: number): number | null {
    const { plan } = this.app.rendered!;
    return outputToSource(plan, frame) ?? (plan.dry.length === 1 ? frame : null);
  }

  protected paint(g: CanvasRenderingContext2D): void {
    const { s, app } = this;
    if (!app.source || !this.peaks) return;
    const { w, h } = s;
    const bottom = h - STRIP;
    const mid = (TOP + bottom) / 2;
    const half = (bottom - TOP) / 2 - 2;
    const { lo, hi } = this.cols();
    const a = Math.round(this.x(app.selection.start));
    const b = Math.max(a + 1, Math.round(this.x(app.selection.end)));

    const endX = this.x(app.frames);
    if (endX < w) {
      g.fillStyle = s.fill(s.color('dim'), 'dots');
      g.fillRect(endX, TOP, w - endX, bottom - TOP);
      s.dotted(Math.round(endX), TOP, bottom - TOP, true, 'ink', 2);
    }
    this.bars(endX);
    g.fillStyle = s.color('fragment');
    g.fillRect(a, TOP, b - a, bottom - TOP);
    const fine = this.per < 1.5;
    for (const [from, to, role] of [[0, a, 'accent'], [a, b, 'paper'], [b, w, 'accent']] as const) {
      g.fillStyle = s.color(role);
      for (let x = Math.max(0, from); x < Math.min(w, to, endX); x++) {
        const y0 = Math.round(mid - hi[x]! * this.gain * half);
        const y1 = Math.round(mid - lo[x]! * this.gain * half);
        g.fillRect(x, y0, 1, Math.max(1, y1 - y0 + (fine ? 1 : 0)));
      }
    }
    // selection handles
    g.fillStyle = s.color('fragment');
    g.fillRect(a - 3, TOP, 4, 5);
    g.fillRect(b - 1, TOP, 4, 5);
    g.fillRect(a - 3, bottom - 5, 4, 5);
    g.fillRect(b - 1, bottom - 5, 4, 5);

    // where the repetitions land
    const plan = app.rendered?.plan;
    if (plan) {
      for (const r of plan.reps) {
        if (r.gain <= 0) continue;
        g.fillStyle = s.note(r.semitones);
        const f = this.landing(r.start);
        if (f === null) continue;
        const x = Math.round(this.x(f));
        const tall = Math.max(2, Math.round((TOP - 2) * r.gain));
        g.fillRect(x, TOP - 1 - tall, 2, tall);
      }
    }
    // suggested endings
    g.fillStyle = s.color('ink');
    g.fillRect(0, bottom, w, 1);
    for (const f of app.endings) {
      const x0 = Math.round(this.x(f.start));
      const x1 = Math.round(this.x(f.end));
      const chosen = f.start === app.selection.start && f.end === app.selection.end;
      g.fillStyle = s.fill(s.color('fragment'), chosen ? 'solid' : 'grey');
      g.fillRect(x0, bottom + 3, Math.max(3, x1 - x0), 4);
    }
    if (!app.looping) {
      const x = Math.round(this.x(app.cursor));
      s.dotted(x, TOP, bottom - TOP, true, 'ink', 2);
    }
    if (this.around !== null) {
      g.fillStyle = s.color('ink');
      g.fillRect(Math.round(this.x(this.around)), TOP, 1, bottom - TOP);
    }
    if (this.playing !== null) this.playhead(Math.round(this.x(this.playing)), TOP, bottom - TOP);
  }

  /** Where the song is in the loop that is shown, while nothing else plays, or null. */
  protected get around(): number | null {
    const at = this.hands.around?.() ?? -1;
    return at >= 0 && !this.app.live.playing ? at : null;
  }
  /** The sixteenths, beats and bars of the song: where they are, as far as `endX`. */
  protected *lines(endX: number): Generator<[number, 'bar' | 'beat' | 'step']> {
    const place = this.hands.place?.();
    if (!place) return;
    const width = (0.25 * place.perBeat) / this.per;
    const on = (at: number, of: number): boolean => Math.abs(at / of - Math.round(at / of)) < 1e-3;
    for (let i = Math.ceil(place.from * 4 - 1e-3); ; i++) {
      const at = i / 4;
      const x = Math.round(this.x((at - place.from) * place.perBeat));
      if (x > Math.min(endX, this.s.w)) break;
      const beat = on(at, place.beat);
      if (x < 0 || (!beat && width < 5)) continue;
      yield [x, on(at, place.bar) ? 'bar' : beat ? 'beat' : 'step'];
    }
  }
  private bars(endX: number): void {
    const { s } = this;
    const tall = s.h - STRIP - TOP;
    for (const [x, kind] of this.lines(endX)) {
      if (kind === 'bar') {
        s.g.fillStyle = s.color('ink');
        s.g.fillRect(x, TOP, 1, tall);
      } else s.dotted(x, TOP, tall, true, kind === 'beat' ? 'ink' : 'dim', kind === 'beat' ? 2 : 4);
    }
  }

  private playhead(x: number, y: number, h: number): void {
    const { g } = this.s;
    g.fillStyle = this.s.color('paper');
    g.fillRect(x - 1, y, 4, h);
    g.fillStyle = this.s.color('activity');
    g.fillRect(x, y, 2, h);
  }

  /** Is the output position on screen? Used to follow playback when zoomed in. */
  get range(): [number, number] {
    return [this.from, this.to];
  }
  outputAt(frame: number): number {
    return this.app.rendered ? sourceToOutput(this.app.rendered.plan, frame) : frame;
  }
}
