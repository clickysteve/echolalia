/**
 * The Big Gob: one enormous mouth is the whole window. The upper teeth are the repetitions (longer
 * is lower, yellower is quieter), the lower teeth are the knobs, and the word lies on the tongue.
 */
import '@fontsource/rubik-mono-one/latin-400.css';
import '@fontsource/rubik/latin-500.css';
import '@fontsource/rubik/latin-700.css';
import { el } from '../dom';
import type { Desk, Look, View } from '../look';
import type { Point } from '../melody';
import { angle, arc, drawing, Kit, type KnobStyle } from './kit';
import { drawLips, mix, mouth, path, type LipColours, type LipShape, type XY } from './lips';
import { Clock, Scene } from './scene';
import { SoftWave } from './softWave';
import './soft.css';

const INK = '#140c0c';
const DARK = '#2a0610';
const YELLOW = '#ffd62e';
const LIPS: LipColours = ['#e8341c', '#f4502c', '#a81a10', '#ffc2a8'];
const W = 1440;
const H = 900;
const CX = 720;
const CY = 455;
const HW = 705;
const shape = (voice: number): Partial<LipShape> => ({ keep: true, H: 0.6 + 0.012 * voice, D: 0.045, L: 0.615 + 0.012 * voice, a: 0.4, b: 0.44, iw: 0.86, p: 3, q: 0.6, ip: 4, iq: 0.6, smile: 0, bead: 0, dry: true, tl: 0, ll: 0 });
const REST = mouth(CX, CY, HW, 0.5, LIPS, shape(0));
/** the edges of the opening, and of the lower lip */
const top = (x: number): number => CY + HW * REST.iu((x - CX) / HW);
const bottom = (x: number): number => CY + HW * REST.il((x - CX) / HW);
const rim = (x: number): number => CY + HW * REST.ol((x - CX) / HW);

/** the shortest and longest an upper tooth gets */
const SHORT = 34;
const LONG = 236;
const KNOB = 86;

function tooth(x: number, w: number, y0: number, y1: number): Path2D {
  const d = Math.sign(y1 - y0);
  const r = Math.min(w * 0.36, 30);
  const p = new Path2D();
  p.moveTo(x + 3, y0);
  p.lineTo(x, y1 - d * r);
  p.quadraticCurveTo(x, y1, x + r, y1);
  p.quadraticCurveTo(x + w / 2, y1 + d * Math.min(5, w / 26), x + w - r, y1);
  p.quadraticCurveTo(x + w, y1, x + w, y1 - d * r);
  p.lineTo(x + w - 3, y0);
  p.closePath();
  return p;
}
const gum = (f: (x: number) => number, d: 1 | -1): Path2D => {
  const xs = Array.from({ length: 62 }, (_, i) => 110 + i * 20);
  return path([...xs.map((x): XY => [x, f(x) - 60 * d]), ...xs.reverse().map((x): XY => [x, f(x) + 26 * d])], true);
};
const GUMS = [gum(top, 1), gum(bottom, -1)];
const TONGUE = new Path2D('M350 800C330 520 400 410 560 406C650 404 690 424 720 432C750 424 790 404 880 406C1040 410 1110 520 1090 800Z');
const GROOVE = new Path2D('M716 440Q720 620 716 790L726 790Q728 620 724 440Z');
/** the wall behind */
const SCRIBBLES: [string, string, number][] = [
  ['M20 150l30 60l24 -58M96 170q34 -30 30 14t-40 20', '#1c1716', 4],
  ['M18 300q40 -30 70 0t60 -10M20 330q30 -16 50 0', '#1c1716', 3],
  ['M30 640l44 30M74 640l-44 30', '#d2331d', 6],
  ['M1330 190q30 -40 50 0t44 -10M1350 230l60 -8', '#1c1716', 4],
  ['M1400 300a24 24 0 1 0 1 1M1384 292v2M1408 290v2M1380 312q14 14 30 -2', '#1c1716', 3],
  ['M1360 660q20 -50 40 0t36 0M1370 700h56', '#d2331d', 5],
  ['M300 24l14 34l36 4l-28 22', '#1c1716', 3],
  ['M1050 20q30 20 60 0t60 0', '#1c1716', 3],
];
const WALL = SCRIBBLES.map(([d, c, w]) => [new Path2D(d), c, w] as const);
const LOW = Array.from({ length: 13 }, (_, i) => {
  const x = CX + (i - 6) * KNOB - 41;
  const y = bottom(x + 41);
  return { x, y, body: tooth(x, 82, y + 30, y - 164), shade: path([[x + 74, y - 126], [x + 74, y - 14]]) };
});

class Gob extends Scene {
  /** px for a semitone, and how long a tooth is at the original pitch */
  private scale = 7.5;
  private get base(): number {
    return mix(135, 118, (this.scale - 4.2) / 3.3);
  }

  constructor(parent: HTMLElement, desk: Desk) {
    super(parent, [0, 0, W, H], desk, `The upper teeth are the repetitions. The gap between the teeth: press it to ${desk.host ? 'catch' : 'play'}.`);
  }

  private get wide(): number {
    return Math.min(122, 930 / (this.reps.length + 1));
  }
  private get left(): number {
    return CX - ((this.reps.length + 1) * this.wide) / 2;
  }
  protected get unit(): number {
    return this.scale;
  }
  protected y(st: number): number {
    return 176 + this.base - st * this.scale;
  }
  /** where a tooth ends; the first one is the word itself */
  private end(i: number, st: number, more = 0): number {
    const x = this.left + (i + 0.5) * this.wide;
    const long = Math.max(SHORT, Math.min(LONG, this.base - st * this.scale)) + more;
    return Math.max(Math.min(top(x), 210) + long, Math.max(top(x - this.wide / 2), top(x + this.wide / 2)) + 38);
  }
  protected hit({ x, y }: Point): number {
    const i = Math.floor((x - this.left) / this.wide) - 1;
    const r = this.reps[i];
    return r && y > 120 && y < this.end(i + 1, this.pitch(r)) + 12 ? i : -1;
  }
  protected override across({ x }: Point): number {
    return Math.max(0, Math.min(this.reps.length - 1, Math.floor((x - this.left) / this.wide) - 1));
  }
  protected inMouth({ x, y }: Point): boolean {
    return x > 140 && x < 1300 && y > top(x) && y < bottom(x);
  }

  protected paint(g: CanvasRenderingContext2D): void {
    const { reps, wide, left } = this;
    const [high, low] = reps.reduce(([h, l], r) => [Math.max(h, r.semitones), Math.min(l, r.semitones)], [0, 0]);
    const want = high <= 11 && low >= -15 ? 7.5 : 4.2;
    if (want < this.scale || !this.dragging) this.scale += (want - this.scale) * 0.25;

    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (const [p, c, w] of WALL) {
      g.strokeStyle = c;
      g.lineWidth = w;
      g.stroke(p);
    }
    const gob = { ...mouth(CX, CY, HW, 0.5, LIPS, shape(this.voice)), sw: 9, cw: 5, hl: 15 };
    g.save();
    g.translate(0, 12);
    g.fillStyle = INK;
    g.fill(gob.outer);
    g.restore();
    drawLips(g, gob, { ink: INK, dark: DARK, bare: true });

    g.save();
    g.clip(gob.inner);
    g.fillStyle = '#e8607c';
    for (const p of GUMS) g.fill(p);
    this.eyes(g);
    g.fillStyle = '#f4738f';
    g.fill(TONGUE);
    g.strokeStyle = INK;
    g.lineWidth = 5;
    g.stroke(TONGUE);
    g.fillStyle = '#d94f70';
    g.fill(GROOVE);
    for (const t of LOW) {
      g.fillStyle = '#fff';
      g.fill(t.body);
      g.strokeStyle = INK;
      g.lineWidth = 4;
      g.stroke(t.body);
      g.strokeStyle = '#d3d8cf';
      g.lineWidth = 7;
      g.stroke(t.shade);
    }
    const size = Math.max(10, Math.min(21, wide * 0.24));
    const names: [string, number, number, string][] = [];
    for (let i = 0; i <= reps.length; i++) {
      const r = reps[i - 1];
      const kind = r ? this.kind(r) : 'note';
      // held over: the tooth before is as wide as both
      if (kind === 'hold') continue;
      const st = r?.semitones ?? 0;
      const open = r ? this.singing[r.index]! : 0;
      const quiet = 1 - (r?.gain ?? 1);
      const lit = !!r && this.lit(r.index);
      const x = left + i * wide + 2;
      if (kind === 'rest') {
        // a tooth is missing
        if (wide > 44 || lit) {
          g.font = `700 ${Math.min(15, wide * 0.3)}px Rubik, Arial, sans-serif`;
          g.textAlign = 'center';
          g.fillStyle = lit ? YELLOW : '#a8505f';
          g.fillText('rest', x + (wide - 4) / 2, Math.max(top(x + wide / 2), 175) + 52);
        }
        continue;
      }
      let steps = 1;
      while (r && reps[r.index + steps]?.step === 'hold') steps++;
      const w = steps * wide - 4;
      const y1 = this.end(i, st, 12 * open + (lit ? 5 : 0));
      const gold = !r || open > 0.05;
      const t = tooth(x, w, 130, y1);
      g.fillStyle = gold ? YELLOW : `rgb(${255 - 70 * quiet},${255 - 78 * quiet},${250 - 120 * quiet})`;
      g.fill(t);
      g.strokeStyle = INK;
      g.lineWidth = lit ? 7 : 4;
      g.stroke(t);
      if (wide > 44) {
        g.strokeStyle = gold ? '#e0ab00' : 'rgb(20 12 12 / 13%)';
        g.lineWidth = 7;
        const y0 = Math.max(top(x + w / 2), 175);
        g.stroke(path([[x + w - 11, y0 + 14], [x + w - 11, Math.max(y0 + 15, y1 - 32)]]));
      }
      // the notes that sound with it are fillings
      for (const h of r?.harmony ?? []) {
        g.fillStyle = '#f2b400';
        g.strokeStyle = INK;
        g.lineWidth = 2.5;
        g.beginPath();
        g.roundRect(x + w * 0.24, Math.max(top(x + w / 2) + 12, y1 - 42 - Math.max(0, h - st - 3) * this.scale), w * 0.52, 9, 4.5);
        g.fill();
        g.stroke();
      }
      const say = (full: boolean): string => (r ? this.words(r, full) : this.name(0, false));
      if (this.app.rendered) names.push([say(false), x + w / 2, y1, lit || (open > 0.3 && wide <= 44) ? say(lit) : '']);
    }
    for (const [text, x, y] of names) {
      if (wide <= 44) continue;
      g.font = `400 ${size}px 'Rubik Mono One', 'Arial Black', sans-serif`;
      g.textAlign = 'center';
      g.fillStyle = INK;
      g.fillText(text, x, y - 13);
    }
    for (const [, x, y, full] of names) if (full) this.tag(g, full, x, y + 22, { font: 'Rubik, Arial, sans-serif', size: 15, fill: YELLOW, ink: INK, line: INK });
    g.restore();
    g.strokeStyle = INK;
    g.lineWidth = 9;
    g.stroke(gob.inner);
  }

  /** Somebody is in there, and follows the notes. */
  private eyes(g: CanvasRenderingContext2D): void {
    const now = this.reps.reduce((b, r) => (this.singing[r.index]! > this.singing[b]! ? r.index : b), 0);
    const busy = this.singing[now]! > 0.1 ? now : this.hover;
    const tx = busy >= 0 ? this.left + (busy + 1.5) * this.wide : CX + 200 * Math.sin(this.clock);
    const blink = Math.max(0, 1 - Math.abs((this.clock % 5) - 4.8) * 8);
    for (const x of [216, 1224]) {
      const y = 418;
      const a = Math.atan2(300 - y, tx - x);
      g.save();
      g.translate(x, y);
      const ball = new Path2D();
      ball.arc(0, 0, 46, 0, 7);
      g.fillStyle = '#fff';
      g.fill(ball);
      g.strokeStyle = INK;
      g.lineWidth = 5;
      g.stroke(ball);
      g.save();
      g.clip(ball);
      g.translate(19 * Math.cos(a), 15 * Math.sin(a) + 6);
      for (const [r, c, ex, ey] of [[23.5, INK, 0, 0], [20.5, '#3f8f6b', 0, 0], [11, INK, 0, 0], [5, '#fff', -6, -7]] as const) {
        g.beginPath();
        g.arc(ex, ey, r, 0, 7);
        g.fillStyle = c;
        g.fill();
      }
      g.restore();
      const lid = mix(-16, 34, blink);
      const brow = mix(-44, 44, blink);
      g.beginPath();
      g.moveTo(-50, lid - 2);
      g.quadraticCurveTo(0, brow - 2, 50, lid - 2);
      g.lineTo(50, -60);
      g.lineTo(-50, -60);
      g.fillStyle = DARK;
      g.fill();
      g.beginPath();
      g.moveTo(-46, lid);
      g.quadraticCurveTo(0, brow, 46, lid);
      g.strokeStyle = '#7a2135';
      g.stroke();
      g.restore();
    }
  }
}

const dial: KnobStyle = {
  cls: 'dial',
  turn: (dx, dy) => (dx - dy) / 180,
  make(parent, label, origin) {
    el('span', 'name', parent, undefined, label);
    const s = drawing(parent, 70, 60, '-35 -34 70 60', `<path class="track" d="${arc(-135, 135, 28)}"/><path class="arc"/><circle r="20" fill="${INK}"/><path class="hand" d="M0 -7V-14"/>`);
    const val = el('span', 'value', parent);
    return (v, text) => {
      s.querySelector('.arc')!.setAttribute('d', arc(angle(origin), angle(v), 28));
      s.querySelector('.hand')!.setAttribute('transform', `rotate(${angle(v).toFixed(1)})`);
      val.textContent = text;
    };
  },
};

function build(root: HTMLElement, desk: Desk): View {
  const kit = new Kit(desk, dial);
  const page = kit.box(root, 'soft-page gob');
  const scene = new Gob(page, desk);
  el('h1', 'logo-soft', page, undefined, 'ECHOLALIA');

  const lip = kit.box(page, 'row uplip');
  kit.source(lip);
  kit.endings(lip);
  kit.snap(lip);
  kit.hear(lip);
  kit.pens(lip);

  kit.title(page);
  const wave = new SoftWave(page, [425, 446, 590, 116], desk.app, desk.hands, { wave: '#8d1f3f', line: INK, fragment: YELLOW, inside: INK, ending: '#c23f63', chosen: YELLOW, ticks: '#8d1f3f' });
  const under = kit.box(page, 'row under');
  kit.start(under);
  const facts = kit.facts(under);
  kit.length(under);

  // the lower teeth
  const place = (knob: HTMLElement, i: number): void => {
    const t = LOW[i]!;
    Object.assign(knob.style, { left: `${t.x}px`, top: `${t.y - 158}px` });
  };
  (['interval', 'formant', 'repeats', null, 'swing', 'rush', 'decay', 'spread', 'human', 'attack', 'release', 'mix'] as const).forEach((id, i) => {
    if (id) place(kit.knob(page, id).el, i);
    else for (const k of kit.spacing(page)) place(k.el, i);
  });
  place(kit.level(page).el, 12);

  // the lower lip, in two rows that follow it
  const along = (depth: number, all: [number, HTMLElement][]): void => {
    const y = (x: number): number => mix(bottom(x), rim(x), depth);
    let x = CX - (all.reduce((sum, [w]) => sum + w + 8, -8)) / 2;
    for (const [w, e] of all) {
      const c = x + w / 2;
      Object.assign(e.style, { position: 'absolute', left: `${x}px`, top: `${y(c) - 16}px`, width: `${w}px`, rotate: `${Math.atan2(y(c + 30) - y(c - 30), 60)}rad` });
      x += w + 8;
    }
  };
  along(0.27, [
    [104, kit.menu(page, 'mode').el],
    [96, kit.menu(page, 'method').el],
    [116, kit.menu(page, 'pattern').el],
    [162, kit.scaleOrToolsMenu(page)],
    [108, kit.menu(page, 'harmony').el],
    [138, kit.menu(page, 'key').el],
    [88, kit.syncMenu(page).el],
    [112, kit.menu(page, 'division').el],
  ]);
  along(0.68, [
    [112, kit.menu(page, 'rhythm').el],
    [138, kit.menu(page, 'anchor', (s) => `From ${s.toLowerCase()}`).el],
    [86, kit.menu(page, 'tails').el],
    [146, kit.menu(page, 'reverse').el],
    [98, kit.menu(page, 'volume').el],
    [118, kit.menu(page, 'spreadShape').el],
    [108, kit.menu(page, 'original').el],
    [128, kit.menu(page, 'character').el],
  ]);

  const card = kit.box(page, 'card');
  kit.presets(kit.box(card, 'row'));
  kit.save(card, 'SAVE THIS ONE');
  const go = kit.box(page, 'corner left');
  kit.loop(go);
  kit.play(go);
  const end = kit.box(page, 'corner right');
  kit.tap(end);
  kit.catching(end, page);
  kit.export(end);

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

export const gob: Look = { id: 'gob', name: 'The Big Gob', about: 'One enormous mouth. The teeth are the notes.', w: W, h: 930, big: 1.6, build };
