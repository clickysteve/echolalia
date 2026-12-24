/**
 * A canvas in the screen's logical pixels. Its backing store follows the screen scale, so lines
 * stay hard-edged at any window size. Colours and 1-bit dithers come from the palette's roles.
 */
import { el, view } from './dom';

/** accent = the colour of the window it is in */
export type Role = 'ink' | 'paper' | 'dim' | 'activity' | 'fragment' | 'low' | 'echo' | 'high' | 'accent';
/** share of ink in each dither */
export type Tone = 'solid' | 'grey' | 'light' | 'dots';

const CELLS: Record<Exclude<Tone, 'solid'>, [number, [number, number][]]> = {
  grey: [2, [[0, 0], [1, 1]]],
  light: [4, [[0, 0], [2, 2], [2, 0], [0, 2]]],
  dots: [4, [[1, 1], [3, 3]]],
};

export class Surface {
  readonly el: HTMLCanvasElement;
  readonly g: CanvasRenderingContext2D;
  private colors = new Map<Role, string>();
  private notes = new Map<number, string>();
  private patterns = new Map<string, CanvasPattern>();
  private k = 0;

  constructor(parent: HTMLElement, x: number, y: number, readonly w: number, readonly h: number, label: string, /** smooth edges, on whatever is behind it */ private readonly soft = false) {
    this.el = el('canvas', '', parent, [x, y, w, h]);
    this.el.tabIndex = 0;
    this.el.setAttribute('aria-label', label);
    this.g = this.el.getContext('2d')!;
  }

  /** Forget colours (the palette changed). */
  repaint(): void {
    this.colors.clear();
    this.notes.clear();
    this.patterns.clear();
  }

  begin(): CanvasRenderingContext2D {
    const exact = view.scale * (window.devicePixelRatio || 1);
    const k = this.soft ? Math.max(0.5, exact) : Math.max(1, Math.round(exact));
    if (k !== this.k) {
      this.k = k;
      this.el.width = Math.round(this.w * k);
      this.el.height = Math.round(this.h * k);
      this.patterns.clear();
    }
    const { g } = this;
    g.setTransform(k, 0, 0, k, 0, 0);
    if (this.soft) g.clearRect(0, 0, this.w, this.h);
    else {
      g.fillStyle = this.color('paper');
      g.fillRect(0, 0, this.w, this.h);
    }
    g.textBaseline = 'alphabetic';
    return g;
  }

  color(role: Role): string {
    let c = this.colors.get(role);
    if (!c) {
      c = getComputedStyle(this.el).getPropertyValue('--' + role).trim() || '#000';
      this.colors.set(role, c);
    }
    return c;
  }

  /** The colour of a pitch: from the low colour, an octave down, through the middle to the high one. */
  note(semitones: number): string {
    const t = Math.max(-1, Math.min(1, semitones / 12));
    let c = this.notes.get(t);
    if (!c) {
      const rgb = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      const a = rgb(this.color('echo'));
      const b = rgb(this.color(t < 0 ? 'low' : 'high'));
      c = '#' + a.map((v, i) => Math.round(v + (b[i]! - v) * Math.abs(t)).toString(16).padStart(2, '0')).join('');
      this.notes.set(t, c);
    }
    return c;
  }

  /** A fill style: a colour, dithered on nothing (what is under it shows through). */
  fill(color: string, tone: Tone = 'solid'): string | CanvasPattern {
    if (tone === 'solid') return color;
    const key = color + tone;
    let p = this.patterns.get(key);
    if (!p) {
      const [n, dots] = CELLS[tone];
      const c = document.createElement('canvas');
      c.width = c.height = n;
      const g = c.getContext('2d')!;
      g.fillStyle = color;
      for (const [x, y] of dots) g.fillRect(x, y, 1, 1);
      p = this.g.createPattern(c, 'repeat')!;
      this.patterns.set(key, p);
    }
    return p;
  }

  text(s: string, x: number, y: number, role: Role = 'ink', o: { size?: number; align?: CanvasTextAlign; tiny?: boolean } = {}): void {
    const { g } = this;
    g.font = o.tiny ? `${o.size ?? 7}px Silkscreen, monospace` : `${o.size ?? 9}px Tiny5, sans-serif`;
    g.textAlign = o.align ?? 'left';
    g.fillStyle = this.color(role);
    g.fillText(s, x, y);
  }

  /** a dotted line, horizontal or vertical */
  dotted(x: number, y: number, length: number, vertical: boolean, role: Role = 'dim', every = 3): void {
    this.g.fillStyle = this.color(role);
    for (let i = 0; i < length; i += every) this.g.fillRect(vertical ? x : x + i, vertical ? y + i : y, 1, 1);
  }
}
