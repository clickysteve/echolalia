/**
 * Down the Throat: a mouth inside a mouth inside a mouth. Each one further down is the next
 * repetition, coloured by its note and leaning to its side. The knobs stick their tongues out.
 */
import '@fontsource/shrikhand/latin-400.css';
import '@fontsource/outfit/latin-500.css';
import '@fontsource/outfit/latin-700.css';
import type { Repetition } from '../../engine';
import { el } from '../dom';
import type { Desk, Look, View } from '../look';
import type { Point } from '../melody';
import { drawing, Kit, type KnobStyle } from './kit';
import { D, drawLips, lips, mouth, path, TAU, type LipColours, type XY } from './lips';
import { Clock, Scene } from './scene';
import { SoftWave } from './softWave';
import './soft.css';

const INK = '#190a2b';
const FONT = 'Outfit, Futura, sans-serif';
const HUES: LipColours[] = [
  ['#2438c9', '#4a5cf0', '#14207a', '#c5ccff'],
  ['#0f9fd8', '#38bdf0', '#07618a', '#d2f3ff'],
  ['#12b886', '#35d6a3', '#087153', '#d0ffee'],
  ['#a5d11f', '#c4ea4a', '#66850a', '#f6ffd0'],
  ['#ffc400', '#ffdb3d', '#b57f00', '#fff7cc'],
  ['#ff8a00', '#ffa838', '#b55400', '#ffe9c9'],
  ['#ff3d3d', '#ff6a5c', '#a81522', '#ffd6cf'],
  ['#ff3f8e', '#ff76b0', '#ab1558', '#ffdcea'],
];
/** a rest */
const QUIET: LipColours = ['#6d6478', '#877e92', '#443c50', '#a9a1b3'];
const hue = (st: number): LipColours => HUES[Math.max(0, Math.min(7, Math.round(((st + 12) / 24) * 7 + 2.4)))]!;

const W = 850;
const CX = 425;
const CY = 412;
const TALL = 0.8;
const WIDEST = 455;

class Throat extends Scene {
  constructor(parent: HTMLElement, desk: Desk) {
    super(parent, [0, 0, W, 900], desk, `Every mouth is a repetition. The first is the word itself: press it to ${desk.host ? 'catch' : 'play'}.`);
  }

  /** how much smaller each one is */
  private get ratio(): number {
    return 0.14 ** (1 / Math.max(5, this.reps.length));
  }
  private half(i: number): number {
    return WIDEST * this.ratio ** i;
  }
  protected readonly unit = 9;
  protected y(st: number): number {
    return CY - st * this.unit;
  }
  /** how deep a point is: 0 is the first mouth, -1 outside */
  private depth({ x, y }: Point): number {
    const d = Math.hypot(x - CX, (y - CY) / TALL);
    return d > WIDEST ? -1 : Math.min(this.reps.length, Math.floor(Math.log(Math.max(d, 1) / WIDEST) / Math.log(this.ratio)));
  }
  protected hit(p: Point): number {
    return Math.max(-1, this.depth(p) - 1);
  }
  protected inMouth(p: Point): boolean {
    return this.depth(p) === 0;
  }

  protected paint(g: CanvasRenderingContext2D): void {
    const { reps, clock, ratio } = this;
    g.fillStyle = '#ff3f8e';
    g.fillRect(0, 0, W, 900);
    g.strokeStyle = '#ffd400';
    g.lineWidth = 22;
    for (let i = 0; i < 12; i++) {
      const r = 440 + i * 44 + ((clock * 22) % 44);
      g.stroke(path(Array.from({ length: 73 }, (_, a): XY => {
        const q = (a / 72) * TAU;
        const wave = 1 + 0.03 * Math.sin(q * 8);
        return [CX + r * Math.cos(q) * wave, CY + r * 0.82 * Math.sin(q) * wave];
      })));
    }

    const all: (Repetition | null)[] = [null, ...reps];
    // rings that are close together would show the dark behind them if they leaned far
    const room = Math.min(1, (1 - ratio) / 0.25);
    const lean = (r: Repetition | null): number => ((r?.pan ?? 0) * 9 * room * Math.PI) / 180;
    all.forEach((r, i) => {
      const open = r ? this.singing[r.index]! : this.voice * 0.5;
      const lit = !!r && this.lit(r.index);
      const kind = r ? this.kind(r) : 'note';
      const c = kind === 'rest' ? QUIET : hue(r ? this.pitch(r) : 0);
      const hw = this.half(i) * (1 + 0.06 * open + (lit ? 0.025 : 0));
      g.save();
      g.translate(CX, CY);
      g.rotate(lean(r) + 0.035 * room * Math.sin(clock * 0.9 + i * 0.6));
      const m = mouth(0, 0, hw, 1, r && open > 0.15 ? ['#ffffff', c[3], c[0], c[1]] : c, { keep: true, H: TALL, L: TALL, D: 0.07, a: TALL * ratio * 0.97, b: TALL * ratio * 0.97, iw: Math.min(0.97, ratio * 1.06), p: 2.4, q: 0.62, ip: 2.4, iq: 0.62, smile: 0, bead: 0.02, teeth: 10, tl: ratio < 0.85 ? 0.09 : 0, ll: 0 });
      // rings that are close together have no room for heavy lines
      if (ratio > 0.85) Object.assign(m, { sw: Math.max(1.2, m.sw * 0.5), hl: m.hl * 0.4, cw: m.cw * 0.5 });
      drawLips(g, m, { ink: INK, bare: true });
      // the notes that sound with it are studs in the lip
      if (kind === 'note' && ratio < 0.94) {
        r?.harmony.forEach((h, k) => {
          const q = hw * (ratio + (1 - ratio) * (0.4 + 0.32 * k));
          const thick = Math.max(2, Math.min(9, hw * (1 - ratio) * 0.14));
          g.beginPath();
          g.ellipse(0, 0, q, q * TALL, 0, 0, TAU);
          g.lineCap = 'round';
          g.setLineDash([0.1, thick * 3.2]);
          for (const [colour, extra] of [[INK, 3], [hue(h)[1], 0]] as const) {
            g.strokeStyle = colour;
            g.lineWidth = thick + extra;
            g.stroke();
          }
          g.setLineDash([]);
        });
      }
      // held over or resting: no teeth
      if (kind !== 'note') return g.restore();
      g.save();
      g.clip(m.inner);
      g.fillStyle = '#fffbe9';
      g.strokeStyle = INK;
      g.lineWidth = m.cw;
      g.fill(m.up);
      g.stroke(m.up);
      g.restore();
      g.restore();
    });

    const size = Math.max(0.2, Math.min(1.1, this.half(reps.length) / 75));
    const look = this.hover >= 0 ? 0 : 9 * Math.sin(clock * 1.3);
    g.save();
    g.translate(CX, CY);
    g.scale(size, size * Math.max(0.1, Math.min(1, Math.abs((clock % 7) - 6.8) * 9)));
    for (const [r, c, x, y] of [[32, INK, 0, 0], [28, '#fff', 0, 0], [15.5, INK, look, 4], [12.5, '#12c48b', look, 4], [7, INK, look, 4]] as const) {
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.fillStyle = c;
      g.fill();
    }
    g.restore();

    if (!this.app.rendered) return;
    let last = Infinity;
    const tags: (() => void)[] = [];
    all.forEach((r, i) => {
      const lit = !!r && this.lit(r.index);
      const now = !!r && this.singing[r.index]! > 0.3;
      const hw = this.half(i);
      const d = (hw * TALL * (1 + ratio * 0.97)) / 2;
      const y = CY + d * Math.cos(lean(r));
      const px = Math.max(12, Math.min(18, hw * 0.09));
      // as many as there is room for, and always the one in hand
      const fits = last - y > px + 9;
      if (fits) last = y;
      if (fits || lit || now) tags[lit ? 'push' : 'unshift'](() => this.tag(g, r ? this.words(r, lit) : this.name(0, false), CX - d * Math.sin(lean(r)), y, { font: FONT, size: lit ? 18 : px, fill: lit ? '#ffd400' : '#fff', ink: INK, line: INK }));
    });
    for (const t of tags) t();
  }
}

/** Little mouths: the further the tongue, the more of it. */
const licks: KnobStyle = {
  cls: 'lick',
  turn: (dx) => dx / 196,
  make(parent, label, origin) {
    el('span', 'name', parent, undefined, label);
    const val = el('span', 'value', parent);
    const m = lips(() => new D(), 24, 18, 22, 0.5, HUES[6]!, { teeth: 4 });
    const [c1, c2, c3, c4] = m.colours;
    const s = drawing(
      parent, 258, 36, '0 0 258 36',
      `<path class="dots" d="M52 18H248"/>${origin ? '<path class="origin" d="M150 6V30"/>' : ''}<path d="${m.outer}" fill="${c1}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/><path d="${m.lower}" fill="${c2}"/><path d="${m.crease}" stroke="${c3}" stroke-width="1"/><path d="${m.shine}" stroke="${c4}" stroke-width="2" stroke-linecap="round"/><path d="${m.inner}" fill="${INK}" stroke="${INK}" stroke-width="2"/><path class="out"/><path class="groove"/>`,
    );
    return (v, text) => {
      const x = 52 + 196 * v;
      s.querySelector('.out')!.setAttribute('d', `M22 12L${x - 8} 10Q${x + 6} 10 ${x + 6} 18T${x - 8} 26L22 23Z`);
      s.querySelector('.groove')!.setAttribute('d', `M28 17.5L${x - 8} 18`);
      val.textContent = text;
    };
  },
};

function build(root: HTMLElement, desk: Desk): View {
  const kit = new Kit(desk, licks);
  const page = kit.box(root, 'soft-page throat');
  const scene = new Throat(page, desk);
  el('h1', 'logo-soft', page, undefined, 'Echolalia');
  kit.pens(page);

  const word = kit.box(page, 'word');
  const wave = new SoftWave(kit.box(word, 'wave'), [0, 0, 762, 76], desk.app, desk.hands, { wave: INK, line: INK, fragment: '#ff3f8e', inside: '#fff', ending: '#ffc400', chosen: '#ff3f8e', ticks: '#ff3f8e' });
  const under = kit.box(word, 'row');
  kit.source(under);
  kit.box(under, 'gap');
  kit.start(under);
  kit.length(under);
  kit.snap(under);
  kit.endings(under);
  kit.hear(under);

  const side = kit.box(page, 'side');
  const bar = kit.box(side, 'row presetbar');
  kit.presets(bar);
  kit.save(bar);
  const about = kit.box(side, 'row about');
  kit.title(about);
  const facts = kit.facts(about);

  const part = (name: string): { row: (first?: boolean) => HTMLElement; knobs: () => HTMLElement } => {
    const p = kit.box(side, 'part');
    p.setAttribute('role', 'region');
    p.setAttribute('aria-label', name);
    return {
      row: (first = false) => {
        const r = kit.box(p, 'row');
        if (first) el('h2', '', r, undefined, name);
        return r;
      },
      knobs: () => kit.box(p, 'knobs'),
    };
  };
  if (desk.host) kit.catching(part('Catch').row(true), page);
  const pitch = part('Pitch');
  const how = pitch.row(true);
  kit.seg(how, 'mode');
  kit.menu(how, 'method');
  kit.menu(how, 'key');
  const where = pitch.row();
  kit.menu(where, 'pattern');
  kit.scaleOrToolsMenu(where);
  kit.menu(where, 'harmony');
  const pk = pitch.knobs();
  kit.knob(pk, 'interval');
  kit.knob(pk, 'formant');

  const time = part('Time');
  const when = time.row(true);
  kit.sync(when);
  kit.menu(when, 'division');
  kit.tap(when);
  const falls = time.row();
  kit.menu(falls, 'rhythm');
  kit.menu(falls, 'anchor', (s) => `From ${s.toLowerCase()}`);
  kit.gap(falls);
  const tk = time.knobs();
  kit.knob(tk, 'repeats');
  kit.spacing(tk);
  kit.knob(tk, 'swing');
  kit.knob(tk, 'rush');

  const shape = part('Shape');
  const tails = shape.row(true);
  kit.seg(tails, 'tails');
  kit.menu(tails, 'reverse');
  kit.menu(tails, 'volume');
  kit.menu(tails, 'spreadShape');
  const sk = shape.knobs();
  sk.classList.add('three');
  for (const id of ['decay', 'spread', 'human', 'attack', 'release'] as const) kit.knob(sk, id);

  const out = part('Out');
  const finish = out.row(true);
  kit.menu(finish, 'original');
  kit.menu(finish, 'character');
  const ok = out.knobs();
  kit.knob(ok, 'mix');
  kit.level(ok);

  const go = kit.box(side, 'row go');
  kit.play(go);
  kit.loop(go);
  kit.export(go);

  const clock = new Clock();
  return {
    wave,
    update(what) {
      if (what === 'source') wave.loaded();
      if (what === 'pen') scene.penned();
      kit.update(what);
    },
    draw() {
      scene.draw(clock.tick());
      wave.draw();
      facts();
    },
  };
}

export const throat: Look = { id: 'throat', name: 'Down the Throat', about: 'A mouth in a mouth in a mouth.', w: 1440, h: 930, big: 1.6, build };
