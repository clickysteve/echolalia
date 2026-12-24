/**
 * Long Tongue: a big mouth sticks its tongue out over the hills. Every repetition is a smaller
 * mouth that rides on it, so the line of the tongue is the melody.
 */
import '@fontsource/modak/latin-400.css';
import '@fontsource/jost/latin-500.css';
import '@fontsource/jost/latin-700.css';
import { MAX_SEMITONES } from '../../engine';
import { el } from '../dom';
import type { Desk, Look, View } from '../look';
import type { Point } from '../melody';
import { angle, arc, drawing, Kit, type KnobStyle } from './kit';
import { drawLips, mix, mouth, path, TAU, type LipColours, type XY } from './lips';
import { Clock, Scene } from './scene';
import { SoftWave } from './softWave';
import './soft.css';

const INK = '#2b0f33';
const CREAM = '#fff1d0';
const FONT = 'Jost, Futura, sans-serif';
const RED: LipColours = ['#ee2b2b', '#ff5140', '#a8121f', '#ffd0c4'];
/** from the lowest notes to the highest */
const BY_PITCH: [number, LipColours][] = [
  [10, ['#ffb01f', '#ffcb4a', '#c26a00', '#fff3c9']],
  [3, ['#ff4f8b', '#ff7dab', '#b8255c', '#ffe0ea']],
  [-3, RED],
  [-6, ['#8b35d6', '#ab5cf0', '#5b1b98', '#ead0ff']],
  [-10, ['#2f6bff', '#5b8dff', '#1a3fb0', '#c4d6ff']],
  [-Infinity, ['#12a5a0', '#2cc9bd', '#0b6a6c', '#c9fff4']],
];
/** a rest */
const QUIET: LipColours = ['#8d7f95', '#a99cb0', '#5f5268', '#d8d0dc'];
const RAYS = ['#ff8a1f', '#ffd23f', '#ff4f8b', CREAM, '#1fb5a8'];

const W = 1440;
const H = 568;
/** the big mouth */
const X = 208;
const Y = 352;
const BASE = 345;
const FIRST = 500;

class Tongue extends Scene {
  private scale = 8.6;
  /** where the mouths are */
  private spots: XY[] = [];
  private step = 150;
  private size = 76;

  constructor(parent: HTMLElement, desk: Desk) {
    super(parent, [0, 0, W, H], desk, `The big mouth: press it to ${desk.host ? 'catch' : 'play'}. Every other one is a repetition.`);
  }

  protected get unit(): number {
    return this.scale;
  }
  protected y(st: number): number {
    return BASE - st * this.scale;
  }
  private nearest(x: number): number {
    return this.spots.reduce((best, p, i) => (Math.abs(p[0] - x) < Math.abs(this.spots[best]![0] - x) ? i : best), 0);
  }
  protected hit({ x, y }: Point): number {
    const i = this.nearest(x);
    const p = this.spots[i];
    return p && Math.abs(p[0] - x) <= Math.max(this.size, this.step / 2) && y > p[1] - this.size * 0.8 - 6 && y < p[1] + this.size * 0.9 + 30 ? i : -1;
  }
  protected override across({ x }: Point): number {
    return Math.min(this.nearest(x), this.reps.length - 1);
  }
  protected inMouth({ x, y }: Point): boolean {
    return ((x - X) / 172) ** 2 + ((y - Y) / 128) ** 2 < 1;
  }

  /** Room for the whole melody; while a hand is drawing, only ever more. */
  private makeRoom(): void {
    const most = this.reps.reduce((m, r) => Math.max(m, ...[this.pitch(r), ...(r.gain > 0 ? r.harmony : [])].map(Math.abs)), 0);
    // (the plugin's panel for the word reaches lower)
    const want = (most <= 13 ? 8.6 : most <= 17 ? 5.9 : 101 / MAX_SEMITONES) * (this.desk.host ? 0.72 : 1);
    if (want < this.scale || !this.dragging) this.scale += (want - this.scale) * 0.25;
  }

  protected paint(g: CanvasRenderingContext2D): void {
    const { clock, reps } = this;
    this.makeRoom();
    const n = reps.length;
    this.step = Math.min(150, 880 / Math.max(1, n));
    // many mouths stand in front of each other rather than shrink to nothing
    this.size = Math.min(76, Math.max(34, this.step * 0.55));
    this.spots = reps.map((r) => [FIRST + (r.index + 0.2) * this.step, this.y(this.pitch(r))]);

    this.sky(g);
    const pts: XY[] = [[X - 52, Y + 26], [X + 40, Y + 34], [X + 150, Y + 44], [X + 222, Y + 14], ...this.spots.map(([x, y], i): XY => [x, y + 6 + this.wobble(i)])];
    const [ex, ey] = pts.at(-1)!;
    pts.push([ex + 58, ey + 10]);
    const line = smooth(pts);
    // thinner where the melody jumps about in little room
    const slim = Math.min(1, 0.45 + this.step / 130);
    g.globalAlpha = 0.28;
    ribbon(g, line, slim, 0, INK, 6, 20);
    g.globalAlpha = 1;

    const big = mouth(X, Y, 172, 0.42 + 0.5 * this.voice + 0.03 * Math.sin(clock * 1.7), RED, { smile: 0.08 });
    drawLips(g, { ...big, tongue: new Path2D(), groove: new Path2D() }, { ink: INK });
    ribbon(g, line, slim, 2.5, INK);
    ribbon(g, line, slim, -2.5, '#ff7f9f');
    g.strokeStyle = '#ffb3c4';
    g.lineWidth = 7 * slim;
    g.stroke(path(line.map((_, i) => edge(line, i, -0.6 * slim)).slice(14, -12)));
    g.strokeStyle = '#c93a68';
    g.lineWidth = 4;
    g.stroke(path(line.slice(7, -9)));
    // the upper teeth bite on it
    g.save();
    g.clip(big.inner);
    g.fillStyle = '#fff6e2';
    g.strokeStyle = INK;
    g.lineWidth = 3;
    g.fill(big.up);
    g.stroke(big.up);
    g.restore();

    for (const r of reps) {
      const [x, y0] = this.spots[r.index]!;
      const y = y0 + this.wobble(r.index);
      const open = this.singing[r.index]!;
      const lit = this.lit(r.index);
      const kind = this.kind(r);
      if (kind === 'hold') {
        // the tongue goes on: only a bump on it
        g.fillStyle = lit ? '#ffd23f' : '#ffb3c4';
        g.strokeStyle = '#c93a68';
        g.lineWidth = 3;
        g.beginPath();
        g.ellipse(x, y + 2, Math.min(15, this.size * 0.24), Math.min(11, this.size * 0.18), 0, 0, TAU);
        g.fill();
        g.stroke();
        continue;
      }
      if (kind === 'rest') {
        drawLips(g, mouth(x, y, this.size * (lit ? 0.56 : 0.48), 0, QUIET), { ink: INK });
        continue;
      }
      const colours = (st: number): LipColours => BY_PITCH.find(([from]) => st >= from)![1];
      // the ones who sing along
      for (const st of r.harmony) drawLips(g, mouth(x + Math.min(this.size, this.step * 0.5), y - 8 - (st - r.semitones) * this.scale, this.size * (0.24 + 0.16 * r.gain) * (1 + 0.16 * open), 0.2 + 0.8 * open, colours(st), { teeth: 4 }), { ink: INK });
      drawLips(g, mouth(x, y, this.size * (0.5 + 0.5 * r.gain) * (1 + 0.16 * open + (lit ? 0.08 : 0)), 0.16 + 0.84 * open, colours(r.semitones), { teeth: 6 }), { ink: INK });
      if (open < 0.06) continue;
      g.strokeStyle = CREAM;
      for (let k = 1; k <= 3; k++) {
        g.lineWidth = 6 - k;
        g.beginPath();
        g.arc(x, y, this.size * 0.95 + k * 13 * open, -Math.PI / 2 - 0.6, -Math.PI / 2 + 0.6);
        g.stroke();
      }
    }
    for (const r of reps) {
      const lit = this.lit(r.index);
      if (this.step < 44 && !lit && this.singing[r.index]! < 0.3) continue;
      const [x, y] = this.spots[r.index]!;
      if (this.kind(r) === 'hold' && !lit && this.mode !== 'step') continue;
      this.tag(g, this.words(r, lit), x, y + this.size * (0.8 + 0.35 * this.singing[r.index]!) + 11, { font: FONT, size: 14, fill: lit ? '#ffd23f' : INK, ink: lit ? INK : CREAM });
    }
  }
  private wobble(i: number): number {
    return 3 * Math.sin(this.clock * 2 + i + 1);
  }

  private sky(g: CanvasRenderingContext2D): void {
    const { clock } = this;
    const n = 20;
    const wide = TAU / n;
    for (let i = 0; i < n; i++) {
      const there: XY[] = [[X, Y]];
      const back: XY[] = [];
      for (let r = 60; r <= 1500; r += 36) {
        const a = i * wide + clock * 0.05 + 0.16 * Math.sin(r / 170 - clock * 0.5);
        there.push([X + r * Math.cos(a), Y + r * Math.sin(a)]);
        back.push([X + r * Math.cos(a + wide + 0.004), Y + r * Math.sin(a + wide + 0.004)]);
      }
      g.fillStyle = RAYS[i % RAYS.length]!;
      g.fill(path([...there, ...back.reverse()], true));
    }
    g.strokeStyle = INK;
    g.lineWidth = 3;
    for (const [y, a, k, ph, c] of [[478, 26, 0.006, 0.4, '#0c7a76'], [506, 18, 0.009, 2.2, '#1fb5a8'], [532, 12, 0.012, 4, '#8b35d6']] as const) {
      const hill = path([...Array.from({ length: 74 }, (_, i): XY => [i * 20 - 10, y + a * Math.sin((i * 20 - 10) * k + ph)]), [W + 10, H + 12], [-10, H + 12]], true);
      g.fillStyle = c;
      g.fill(hill);
      g.stroke(hill);
    }
  }
}

/** A curve through all the points. */
function smooth(pts: readonly XY[]): XY[] {
  const out: XY[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [a, b, c, d] = [pts[Math.max(0, i - 1)]!, pts[i]!, pts[i + 1]!, pts[Math.min(pts.length - 1, i + 2)]!];
    for (let k = 0; k < 10; k++) {
      const t = k / 10;
      const q = (j: 0 | 1): number => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3);
      out.push([q(0), q(1)]);
    }
  }
  return out;
}
/** Half the width of the tongue: narrower towards the tip, round at both ends. */
function width(u: number): number {
  return (52 - 24 * u) * Math.min(1, 0.5 + (0.5 * u) / 0.13) * Math.sqrt(Math.min(1, u / 0.022)) * Math.sqrt(Math.max(0, 1 - Math.max(0, (u - 0.955) / 0.045) ** 2));
}
/** A point beside the middle of the tongue: `k` of its half width away. */
function edge(line: readonly XY[], i: number, k: number): XY {
  const [x, y] = line[i]!;
  const a = line[Math.max(0, i - 1)]!;
  const b = line[Math.min(line.length - 1, i + 1)]!;
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const d = k * width(i / (line.length - 1));
  return [x - ((b[1] - a[1]) / l) * d, y + ((b[0] - a[0]) / l) * d];
}
/** The tongue as one shape, however often it crosses itself: round slices, one after the other. */
function ribbon(g: CanvasRenderingContext2D, line: readonly XY[], slim: number, grow: number, colour: string, dx = 0, dy = 0): void {
  const p = new Path2D();
  const n = line.length;
  const at = (i: number): [number, number, number] => {
    const u = i / (n - 1);
    return [line[i]![0] + dx, line[i]![1] + dy, Math.max(0.1, width(u) * mix(1, slim, Math.min(1, u * 4)) + grow)];
  };
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0, r0] = at(i);
    const [x1, y1, r1] = at(i + 1);
    const a = Math.atan2(y1 - y0, x1 - x0) + Math.PI / 2;
    // always the same way round, so that where slices overlap they stay filled
    p.moveTo(x0 + r0 * Math.cos(a), y0 + r0 * Math.sin(a));
    p.arc(x0, y0, r0, a, a + Math.PI);
    p.arc(x1, y1, r1, a + Math.PI, a + TAU);
    p.closePath();
  }
  g.fillStyle = colour;
  g.fill(p);
}

/** Knobs that look back. */
function eyes(): { style: KnobStyle; blink: (clock: number) => void } {
  const lids: SVGPathElement[] = [];
  const lid = (y: number): string => {
    const from = Math.asin(Math.max(-1, Math.min(1, -y / 24)));
    return `${arc(-90 + (from * 180) / Math.PI, 90 - (from * 180) / Math.PI, 24)}Z`;
  };
  return {
    style: {
      cls: 'eye',
      turn: (dx, dy) => (dx - dy) / 180,
      make(parent, label, origin) {
        el('span', 'name', parent, undefined, label);
        const s = drawing(parent, 74, 66, '-37 -36 74 66', `<path class="track" d="${arc(-135, 135, 32)}"/><path class="arc"/><circle class="white" r="24"/><path class="veins" d="M-21 6q5 -1 7 2M20 9q-5 0 -6 4M-15 17q3 -3 7 -3"/><g><circle class="iris" r="12.5"/><circle r="6" fill="${INK}"/><circle cx="-3.5" cy="-4" r="2.6" fill="#fff"/></g><path class="lid" d="${lid(-13)}"/>`);
        lids.push(s.querySelector('.lid')!);
        const val = el('span', 'value', parent);
        return (v, text) => {
          const a = (angle(v) * Math.PI) / 180;
          s.querySelector('.arc')!.setAttribute('d', arc(angle(origin), angle(v), 32));
          s.querySelector('g')!.setAttribute('transform', `translate(${(10 * Math.sin(a)).toFixed(1)} ${(-10 * Math.cos(a)).toFixed(1)})`);
          val.textContent = text;
        };
      },
    },
    blink(clock) {
      lids.forEach((l, i) => {
        const shut = Math.max(0, 1 - Math.abs(((clock + i * 1.7) % 6) - 5.8) * 9);
        const d = lid(mix(-13, 13, shut));
        if (l.getAttribute('d') !== d) l.setAttribute('d', d);
      });
    },
  };
}

function build(root: HTMLElement, desk: Desk): View {
  const { style, blink } = eyes();
  const kit = new Kit(desk, style);
  const page = kit.box(root, 'soft-page tongue');
  const scene = new Tongue(page, desk);
  el('h1', 'logo-soft', page, undefined, 'ECHOLALIA');

  const word = kit.box(page, 'word');
  const top = kit.box(word, 'row');
  kit.source(top);
  kit.box(top, 'gap');
  kit.endings(top);
  kit.hear(top);
  const wave = new SoftWave(kit.box(word, 'wave'), [0, 0, 524, 84], desk.app, desk.hands, { wave: INK, line: INK, fragment: '#ee2b2b', inside: CREAM, ending: '#ffb01f', chosen: '#ee2b2b', ticks: '#8b35d6' });
  const under = kit.box(word, 'row');
  kit.start(under);
  kit.length(under);
  kit.snap(under);
  kit.title(under);
  if (desk.host) kit.catching(kit.box(word, 'row catching'), page);

  const bar = kit.box(page, 'presetbar row');
  kit.presets(bar);
  kit.save(bar);
  const facts = kit.facts(page);
  kit.pens(page);

  const panels = kit.box(page, 'panels');
  const panel = (name: string): { head: HTMLElement; row: () => HTMLElement; knobs: () => HTMLElement } => {
    const p = kit.box(panels, `panel ${name.split(' ')[0]!.toLowerCase()}`);
    p.setAttribute('role', 'region');
    p.setAttribute('aria-label', name);
    const head = kit.box(p, 'row head');
    el('h2', '', head, undefined, name);
    return { head, row: () => kit.box(p, 'row'), knobs: () => kit.box(p, 'knobs') };
  };
  const pitch = panel('Pitch');
  kit.menu(pitch.head, 'key');
  const how = pitch.row();
  kit.seg(how, 'mode');
  kit.menu(how, 'method');
  kit.seg(pitch.row(), 'pattern');
  const notes = pitch.row();
  kit.scaleOrTools(notes);
  kit.menu(notes, 'harmony');
  const pk = pitch.knobs();
  kit.knob(pk, 'interval');
  kit.knob(pk, 'formant');

  const time = panel('Time');
  kit.gap(time.head);
  kit.tap(time.head);
  const when = time.row();
  kit.sync(when);
  kit.menu(when, 'division');
  const falls = time.row();
  kit.menu(falls, 'rhythm');
  kit.menu(falls, 'anchor', (s) => `From ${s.toLowerCase()}`);
  const tk = time.knobs();
  kit.knob(tk, 'repeats');
  kit.spacing(tk);
  kit.knob(tk, 'swing');
  kit.knob(tk, 'rush');

  const shape = panel('Shape');
  const tails = shape.row();
  kit.seg(tails, 'tails');
  kit.menu(tails, 'reverse');
  const moves = shape.row();
  kit.menu(moves, 'volume');
  kit.menu(moves, 'spreadShape');
  const sk = shape.knobs();
  for (const id of ['decay', 'spread', 'attack', 'release', 'human'] as const) kit.knob(sk, id);

  const out = panel('Out loud');
  const go = out.row();
  go.classList.add('go');
  kit.play(go);
  const more = kit.box(go, 'column');
  kit.loop(more);
  kit.export(more);
  const finish = out.row();
  kit.menu(finish, 'original');
  kit.menu(finish, 'character');
  const ok = out.knobs();
  kit.knob(ok, 'mix');
  kit.level(ok);

  const clock = new Clock();
  return {
    wave,
    update(what) {
      if (what === 'source') wave.loaded();
      if (what === 'pen') scene.penned();
      kit.update(what);
    },
    draw() {
      const now = clock.tick();
      scene.draw(now);
      wave.draw();
      blink(now);
      facts();
    },
  };
}

export const tongue: Look = { id: 'tongue', name: 'Long Tongue', about: 'A big mouth, and a tongue for the melody.', w: W, h: 930, big: 1.6, build };
