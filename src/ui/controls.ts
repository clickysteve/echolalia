/** The four windows of controls under the picture: PITCH, TIME, SHAPE and OUT LOUD. */
import type { App } from '../app/app';
import { DIVISIONS, NUMERIC, type NumericId } from '../engine';
import { label } from './dom';
import { GemSelect } from './gemSelect';
import { Mouth } from './mouth';
import { TIPS } from './look';
import { AMOUNTS, CHOICES, keyMatters, keyOptions, MELODY_TOOLS, originalChoice, travel, type Choice, type ChoiceId, type Tapper } from './settings';
import { Button, MWindow, NumBox, RangeBar } from './widgets';

type Rect = [number, number, number, number];

/** Things on the panels that follow the parameters. */
class Panel {
  protected updates: (() => void)[] = [];
  constructor(
    readonly win: MWindow,
    protected app: App,
  ) {}
  update(): void {
    for (const u of this.updates) u();
  }

  /** A row of buttons, one of them on. */
  protected choice(id: ChoiceId, x: number, y: number, w: number): void {
    CHOICES[id].options.forEach(({ value, label: text, tip }, i) => {
      const b = new Button(this.win.body, [x + i * (w - 1), y, w, 15], text, { tip, cls: 'small', onPress: () => this.app.set({ [id]: value }) });
      this.updates.push(() => (b.on = this.app.params[id] === value));
    });
  }

  protected select(id: ChoiceId, rect: Rect, c: Choice = CHOICES[id]): GemSelect {
    const s = new GemSelect(this.win.body, rect, { label: c.name, tip: c.tip, options: c.options, onChange: (value) => this.app.set({ [id]: value }) });
    this.updates.push(() => (s.value = this.app.params[id]));
    return s;
  }

  /** A bar for a continuous setting. */
  protected bar(id: NumericId, rect: Rect, format?: (v: number) => string): RangeBar {
    const { p, to, from, parse } = travel(id);
    const { name, tip, origin } = AMOUNTS[id];
    const get = (): number => this.app.params[id];
    const bar = new RangeBar(this.win.body, rect, {
      label: name,
      tip,
      get: () => to(get()),
      set: (t) => this.app.set({ [id]: from(t) }),
      format: () => (format ? format(get()) : `${Math.round(get() * 10) / 10}${p.unit === '%' ? '%' : ' ' + p.unit}`),
      editText: () => String(get()),
      parse,
      ...(origin === undefined ? {} : { origin }),
    });
    this.updates.push(() => bar.update());
    return bar;
  }

  protected number(id: NumericId, rect: Rect, pxPerUnit = 3): NumBox {
    const p = NUMERIC[id];
    const n = new NumBox(this.win.body, rect, { label: AMOUNTS[id].name, tip: AMOUNTS[id].tip + (id === 'bpm' ? '' : ' Drag up or down, or click and type.'), min: p.min, max: p.max, pxPerUnit, get: () => this.app.params[id], set: (v) => this.app.set({ [id]: v }), format: (v) => String(Math.round(v * 10) / 10) });
    this.updates.push(() => n.update());
    return n;
  }

  protected button(rect: Rect, text: string, tip: string, onPress: () => void, cls = 'small'): Button {
    return new Button(this.win.body, rect, text, { tip, cls, onPress });
  }
  protected label(x: number, y: number, text: string): HTMLDivElement {
    return label(this.win.body, x, y, text);
  }
}

export class PitchPanel extends Panel {
  constructor(screen: HTMLElement, rect: Rect, app: App) {
    super(new MWindow(screen, { title: 'PITCH', role: 'pitch', x: rect[0], y: rect[1], w: rect[2], h: rect[3] }), app);
    this.choice('mode', 5, 5, 52);
    const method = this.select('method', [112, 5, 96, 15]);
    this.choice('pattern', 5, 26, 51);
    const step = this.label(5, 49, 'STEP');
    const interval = this.number('interval', [32, 46, 30, 15], 8);
    const scale = this.select('scale', [66, 46, 142, 15]);
    const tools = MELODY_TOOLS.map((t, i) => this.button([5 + i * 51, 46, i === 3 ? 50 : 51, 15], t.label, t.tip, () => t.run(app)));
    const mouth = this.label(5, 70, 'MOUTH');
    const formant = this.bar('formant', [40, 67, 168, 14], (v) => (v === 100 ? 'STAYS THE SAME' : v === 0 ? 'MOVES WITH PITCH' : `${v}% HELD`));
    const keyLabel = this.label(5, 91, 'KEY');
    const key = this.select('key', [32, 88, 96, 15]);
    this.select('harmony', [132, 88, 76, 15]);
    this.updates.push(() => {
      const { mode, pattern, method: m } = app.params;
      const custom = pattern === 'custom';
      for (const e of [step, interval.el, scale.el]) e.classList.toggle('hidden', custom);
      for (const t of tools) t.el.classList.toggle('hidden', !custom);
      method.el.classList.toggle('off', mode === 'tape');
      for (const e of [mouth, formant.el]) e.classList.toggle('off', mode === 'tape' || m === 'grain');
      for (const e of [keyLabel, key.el]) e.classList.toggle('off', !keyMatters(app.params));
    });
    this.retune = () => {
      key.setOptions(keyOptions(app));
      key.value = app.params.key;
    };
    this.retune();
  }

  /** What was heard in the recording may have changed: say so in the KEY menu. */
  retune: () => void;
}

export class TimePanel extends Panel {
  constructor(screen: HTMLElement, rect: Rect, app: App, tapper: Tapper, findTempo: (() => void) | null) {
    super(new MWindow(screen, { title: 'TIME', role: 'time', x: rect[0], y: rect[1], w: rect[2], h: rect[3] }), app);
    this.label(5, 9, 'REPEATS');
    this.number('repeats', [48, 5, 34, 15], 6);
    const [sync, free] = [
      this.button([97, 5, 52, 15], 'SYNC', TIPS.sync, () => app.set({ sync: true })),
      this.button([148, 5, 52, 15], 'FREE', TIPS.free, () => app.set({ sync: false })),
    ];
    const bpmLabel = this.label(5, 28, 'BPM');
    const bpm = this.number('bpm', [26, 24, 34, 15]);
    const find = this.button([92, 24, 32, 15], 'FIND', TIPS.find, () => findTempo?.());
    const tap = this.button([63, 24, 30, 15], 'TAP', TIPS.tap, () => tapper.tap());
    const division = this.select('division', [128, 24, 72, 15]);
    const theirs = this.label(64, 28, 'FROM HOST');
    const msLabel = this.label(5, 28, 'EVERY');
    const ms = this.bar('ms', [48, 24, 152, 15]);
    this.label(5, 47, 'RHYTHM');
    this.select('rhythm', [48, 43, 74, 15]);
    this.bar('swing', [126, 43, 74, 15], (v) => (v === 0 ? 'NO SWING' : `SWING ${v}%`));
    this.label(5, 66, 'RUSH');
    this.bar('rush', [48, 62, 152, 14], (v) => (v === 0 ? 'STEADY' : v > 0 ? `${v}% FASTER EACH TIME` : `${-v}% SLOWER`));
    this.label(5, 85, 'COUNT FROM');
    this.choice('anchor', 68, 81, 67);
    const note = this.label(5, 102, '');
    note.classList.add('tiny');
    this.updates.push(() => {
      const on = app.params.sync;
      sync!.on = on;
      free!.on = !on;
      const host = tapper.hostTempo();
      for (const e of [bpmLabel, bpm.el, division.el]) e.classList.toggle('hidden', !on);
      tap.el.classList.toggle('hidden', !on || host);
      find.el.classList.toggle('hidden', !on || host || !findTempo);
      theirs.classList.toggle('hidden', !on || !host);
      bpm.el.classList.toggle('off', host);
      for (const e of [msLabel, ms.el]) e.classList.toggle('hidden', on);
      const step = on ? (60000 / app.params.bpm) * DIVISIONS[app.params.division] : app.params.ms;
      note.textContent = on ? `= ${Math.round(step)} MS` : `= ${Math.round(60000 / step)} A MINUTE`;
    });
  }
}

export class ShapePanel extends Panel {
  constructor(screen: HTMLElement, rect: Rect, app: App) {
    super(new MWindow(screen, { title: 'SHAPE', role: 'shape', x: rect[0], y: rect[1], w: rect[2], h: rect[3] }), app);
    this.label(5, 8, 'VOLUME');
    const amount = this.bar('decay', [46, 5, 84, 14], (v) => (v === 0 ? 'NO CHANGE' : app.params.volume === 'accent' ? `${v}%` : `${v}% EACH`));
    this.select('volume', [133, 5, 73, 14]);
    this.updates.push(() => amount.el.classList.toggle('off', app.params.volume === 'draw'));
    this.label(5, 25, 'SPREAD');
    this.bar('spread', [46, 22, 84, 14]);
    this.select('spreadShape', [133, 22, 73, 14]);
    this.label(5, 42, 'ATTACK');
    this.bar('attack', [46, 39, 160, 14]);
    this.label(5, 59, 'RELEASE');
    this.bar('release', [46, 56, 160, 14]);
    this.label(5, 79, 'TAILS');
    this.choice('tails', 46, 75, 34);
    this.select('reverse', [120, 75, 86, 15]);
    this.label(5, 97, 'HUMAN');
    this.bar('human', [46, 94, 160, 14], (v) => (v === 0 ? 'MACHINE' : `${v}% LOOSE`));
  }
}

export class OutPanel extends Panel {
  private readonly play: Button;
  private readonly loop: Button;
  private readonly mouth: Mouth;
  constructor(screen: HTMLElement, rect: Rect, app: App, cb: { exportDialog: (() => void) | null }) {
    super(new MWindow(screen, { title: 'OUT LOUD', role: 'out', x: rect[0], y: rect[1], w: rect[2], h: rect[3] }), app);
    this.play = this.button([5, 5, 92, 33], 'PLAY', 'Play. Key: Space', () => app.toggle(), 'bigbtn');
    const { exportDialog } = cb;
    // in the plugin the host exports, and the recording is a track that nothing can pause
    this.loop = this.button([101, 5, 62, exportDialog ? 16 : 33], 'LOOP', 'Round and round the cascade while you change things. Off: play the whole recording from the dotted line. Key: L', () => app.setLooping(!app.looping));
    if (exportDialog) this.button([101, 22, 62, 16], 'EXPORT…', 'Save the result as a WAV file. Key: E', exportDialog);
    this.mouth = new Mouth(this.win.body, 172, 5);
    this.label(5, 46, 'MIX');
    this.bar('mix', [36, 43, 186, 14], (v) => (v === 50 ? 'BOTH' : v === 0 ? 'ORIGINAL ONLY' : v === 100 ? 'REPEATS ONLY' : v < 50 ? `REPEATS ${v * 2}%` : `ORIGINAL ${(100 - v) * 2}%`));
    this.label(5, 63, 'UNDER');
    this.select('original', [36, 60, 72, 14], originalChoice(!!exportDialog));
    this.select('character', [112, 60, 110, 14]);
    this.label(5, 80, 'LEVEL');
    const level = new RangeBar(this.win.body, [36, 77, 186, 14], { label: 'Monitor level', tip: exportDialog ? 'How loud you hear it. Does not change the export.' : 'How loud PLAY and HEAR IT are. Does not change the track.', get: () => app.live.gain, set: (v) => (app.live.gain = v), format: (v) => `${Math.round(v * 100)}%` });
    this.updates.push(() => level.update());
  }
  transport(): void {
    const on = this.app.live.playing && !this.app.auditioning;
    this.play.on = on;
    this.play.text = on ? 'STOP' : 'PLAY';
    this.loop.on = this.app.looping;
  }
  draw(): void {
    this.mouth.draw(this.app.live.playing ? this.app.live.level : 0);
  }
  repaint(): void {
    this.mouth.repaint();
  }
}
