/**
 * The controls of the soft looks. A look says where each one goes; here they are made, follow the
 * settings, and say the same as in every other look.
 */
import { FACTORY_PRESETS, DIVISIONS, noteName, scaleOf, type NumericId } from '../../engine';
import { el, setTip } from '../dom';
import { GemSelect } from '../gemSelect';
import { fragmentNumbers, TIPS, WHAT_TO_CATCH, type Desk, type News } from '../look';
import { AMOUNTS, CHOICES, Facts, MELODY_TOOLS, notesInKey, originalChoice, scaleOptions, travel, type Choice, type ChoiceId } from '../settings';
import { Button, NumBox, RangeBar } from '../widgets';

/** AS THE PIXELS SAY IT, as anyone else would. */
export const nice = (s: string): string => (s === 'AM RADIO' ? 'AM radio' : s[0]! + s.slice(1).toLowerCase());

const SETTINGS: readonly News[] = ['source', 'params', 'preset'];

/** How one look draws its knobs. */
export interface KnobStyle {
  cls: string;
  turn: (dx: number, dy: number) => number;
  /** Fill the empty control; what it returns shows a value. `origin`: where nothing happens. */
  make: (parent: HTMLElement, label: string, origin: number) => (v: number, text: string) => void;
}

export class Kit {
  private readonly followers: [readonly News[], () => void][] = [];
  constructor(
    readonly desk: Desk,
    private readonly knobs: KnobStyle,
  ) {}

  on(news: readonly News[], f: () => void): void {
    this.followers.push([news, f]);
  }
  update(what: News): void {
    for (const [news, f] of this.followers) if (news.includes(what)) f();
  }

  box(parent: HTMLElement, cls: string, style = ''): HTMLDivElement {
    const e = el('div', cls, parent);
    if (style) e.style.cssText = style;
    return e;
  }
  text(parent: HTMLElement, text: string, cls = ''): HTMLDivElement {
    return el('div', `text ${cls}`, parent, undefined, text);
  }
  button(parent: HTMLElement, text: string, tip: string, onPress: (e: PointerEvent) => void, cls = ''): Button {
    return new Button(parent, [0, 0], text, { tip, onPress, cls });
  }

  // ---------------------------------------------------------------- settings

  /** Every option in sight. */
  seg(parent: HTMLElement, id: ChoiceId): HTMLElement {
    const { app } = this.desk;
    const row = this.box(parent, 'seg');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', CHOICES[id].name);
    for (const o of CHOICES[id].options) {
      const b = this.button(row, nice(o.label), o.tip ?? CHOICES[id].tip, () => app.set({ [id]: o.value }));
      this.on(SETTINGS, () => (b.on = app.params[id] === o.value));
    }
    return row;
  }
  /** The one in use, and the others in a list. */
  menu(parent: HTMLElement, id: ChoiceId, say = nice): GemSelect {
    const { app, host } = this.desk;
    const c: Choice = id === 'original' ? originalChoice(!host) : CHOICES[id];
    const soft = (list: Choice['options']) => list.map((o) => ({ value: o.value, label: say(o.label) }));
    const m = new GemSelect(parent, null, { label: c.name, tip: c.tip, options: soft(c.options), onChange: (value) => app.set({ [id]: value }) });
    this.on(SETTINGS, () => {
      if (id === 'scale') m.setOptions(soft(scaleOptions(app.params.key)));
      m.value = id === 'scale' ? scaleOf(app.params) : app.params[id];
      if (id === 'method') m.el.classList.toggle('off', app.params.mode === 'tape');
      if (id === 'division') m.el.classList.toggle('off', !app.params.sync);
    });
    return m;
  }
  sync(parent: HTMLElement): void {
    const { app } = this.desk;
    const row = this.box(parent, 'seg');
    for (const [text, tip, sync] of [['Sync', TIPS.sync, true], ['Free', TIPS.free, false]] as const) {
      const b = this.button(row, text, tip, () => app.set({ sync }));
      this.on(SETTINGS, () => (b.on = app.params.sync === sync));
    }
  }
  syncMenu(parent: HTMLElement): GemSelect {
    const { app } = this.desk;
    const m = new GemSelect(parent, null, { label: 'Spacing in', tip: `SYNC: ${TIPS.sync} FREE: ${TIPS.free}`, options: [{ value: 'sync', label: 'Sync' }, { value: 'free', label: 'Free' }], onChange: (v) => app.set({ sync: v === 'sync' }) });
    this.on(SETTINGS, () => (m.value = app.params.sync ? 'sync' : 'free'));
    return m;
  }

  /** The scale, or, for a melody of your own, what can be done to it: in buttons... */
  scaleOrTools(parent: HTMLElement): void {
    const { app } = this.desk;
    const scale = this.menu(parent, 'scale');
    const row = this.box(parent, 'seg');
    const buttons = MELODY_TOOLS.map((t) => this.button(row, nice(t.label), t.tip, () => t.run(app)));
    this.on([...SETTINGS, 'rendered'], () => {
      const custom = app.params.pattern === 'custom';
      scale.el.classList.toggle('hidden', custom);
      row.classList.toggle('hidden', !custom);
      buttons[3]!.disabled = !notesInKey(app);
    });
  }
  /** ...or in a list. */
  scaleOrToolsMenu(parent: HTMLElement): HTMLElement {
    const { app } = this.desk;
    const both = this.box(parent, 'either');
    const scale = this.menu(both, 'scale');
    const title = { value: '', label: 'Rework it', disabled: true };
    const tools = new GemSelect(both, null, {
      label: 'Change the melody',
      tip: 'FLIP: upside down. DICE: a random one, from the scale last chosen. ZERO: back to the original pitch. IN KEY: every note to the nearest one inside the key.',
      value: '',
      onChange: (id) => {
        MELODY_TOOLS.find((t) => t.id === id)?.run(app);
        tools.value = '';
      },
    });
    this.on([...SETTINGS, 'rendered'], () => {
      const custom = app.params.pattern === 'custom';
      scale.el.classList.toggle('hidden', custom);
      tools.el.classList.toggle('hidden', !custom);
      tools.setOptions([title, ...MELODY_TOOLS.map((t) => ({ value: t.id, label: nice(t.label), disabled: t.id === 'key' && !notesInKey(app) }))]);
    });
    return both;
  }

  // ---------------------------------------------------------------- knobs

  private turning(parent: HTMLElement, label: string, name: string, tip: string, origin: number, o: { get: () => number; set: (t: number) => void; format: (t: number) => string; editText?: () => string; parse?: (text: string) => number | null; step?: number }): RangeBar {
    const { cls, turn, make } = this.knobs;
    let show: ((v: number, text: string) => void) | null = null;
    let last: [number, string] = [0, ''];
    const k = new RangeBar(parent, [0, 0], { ...o, label: name, tip: `${tip} Drag it.`, turn, cls: `knob ${cls}`, look: (v, text) => (show ? show(v, text) : (last = [v, text])) });
    show = make(k.el, label, origin);
    show(...last);
    return k;
  }
  knob(parent: HTMLElement, id: NumericId): RangeBar {
    const { app, tapper } = this.desk;
    const { p, to, from, parse } = travel(id);
    const a = AMOUNTS[id];
    const get = (): number => app.params[id];
    const k = this.turning(parent, a.label, a.name, a.tip, a.origin ?? 0, {
      get: () => to(get()),
      set: (t) => app.set({ [id]: from(t) }),
      format: () => a.short(get()),
      editText: () => String(get()),
      parse,
      ...(p.unit === '%' || a.log ? {} : { step: 1 / (p.max - p.min) }),
    });
    this.on([...SETTINGS, 'extras'], () => {
      k.update();
      const { mode, method, pattern } = app.params;
      if (id === 'interval') k.el.classList.toggle('off', pattern === 'custom');
      if (id === 'formant') k.el.classList.toggle('off', mode === 'tape' || method === 'grain');
      if (id === 'bpm') k.el.classList.toggle('off', tapper.hostTempo());
    });
    return k;
  }
  /** The tempo, or the time between two: one knob in one place. */
  spacing(parent: HTMLElement): [RangeBar, RangeBar] {
    const both = [this.knob(parent, 'bpm'), this.knob(parent, 'ms')] as [RangeBar, RangeBar];
    this.on(SETTINGS, () => both.forEach((k, i) => k.el.classList.toggle('hidden', this.desk.app.params.sync === !!i)));
    return both;
  }
  level(parent: HTMLElement): RangeBar {
    const { app, host } = this.desk;
    const k = this.turning(parent, 'LEVEL', 'Monitor level', host ? 'How loud PLAY and HEAR IT are. Does not change the track.' : 'How loud you hear it. Does not change the export.', 0, { get: () => app.live.gain, set: (v) => (app.live.gain = v), format: (v) => `${Math.round(v * 100)}%` });
    this.on([...SETTINGS, 'extras'], () => k.update());
    return k;
  }

  // ---------------------------------------------------------------- the word

  /** Where it comes from: files and the microphone, or the track. */
  source(parent: HTMLElement): void {
    const { desk } = this;
    const { host } = desk;
    if (host) {
      const c = this.button(parent, 'CATCH', TIPS.catch, (e) => desk.press(e), 'hot');
      const hold = this.button(parent, 'HOLD', TIPS.hold, desk.toggleHold);
      this.on(['extras'], () => {
        c.text = host.extras.hold ? 'SAY IT' : 'CATCH';
        hold.on = host.extras.hold;
      });
      return;
    }
    this.button(parent, 'LOAD…', TIPS.load, desk.chooseFile);
    this.recordButton = this.button(parent, 'RECORD', TIPS.record, desk.record, 'hot rec');
    this.button(parent, 'DEMO', TIPS.demo, desk.demo);
    this.on(['recording'], () => {
      const on = desk.recorded() !== null;
      this.recordButton!.on = on;
      if (!on) this.recordButton!.text = 'RECORD';
    });
  }
  private recordButton: Button | null = null;

  /** The plugin's finer points of catching. */
  catching(parent: HTMLElement): void {
    const { host } = this.desk;
    if (!host) return;
    const what = new GemSelect(parent, null, { label: 'What to catch', tip: TIPS.what, options: WHAT_TO_CATCH.map((o) => ({ ...o, label: nice(o.label) })), onChange: (v) => host.setExtra('justNow', v === 'now') });
    const longest = new NumBox(parent, [0, 0], { label: 'Longest catch', tip: TIPS.longest, min: 20, max: 2000, pxPerUnit: 1, get: () => Math.round(host.extras.longest), set: (v) => host.setExtra('longest', v), format: (v) => `Up to ${v} ms`, editText: () => String(Math.round(host.extras.longest)) });
    const beat = this.button(parent, 'ON BEAT', TIPS.beat, () => host.setExtra('beat', !host.extras.beat));
    this.on(['extras'], () => {
      what.value = host.extras.justNow ? 'now' : 'word';
      what.el.classList.toggle('off', host.extras.hold);
      longest.update();
      beat.on = host.extras.beat;
    });
  }
  endings(parent: HTMLElement): void {
    this.button(parent, '◀', TIPS.previous, () => this.desk.step(-1), 'arrow');
    this.text(parent, 'ENDINGS', 'strong');
    this.button(parent, '▶', TIPS.next, () => this.desk.step(1), 'arrow');
  }
  hear(parent: HTMLElement): void {
    const { app, audition } = this.desk;
    const b = this.button(parent, 'HEAR IT', TIPS.hear, audition, 'warm');
    this.on(['source', 'transport'], () => (b.on = app.live.playing && app.auditioning));
  }
  snap(parent: HTMLElement): void {
    const b = this.button(parent, 'SNAP', TIPS.snap, this.desk.toggleSnap);
    this.on(['source', 'selection', 'snap'], () => (b.on = this.desk.snap.on));
  }
  start(parent: HTMLElement): void {
    this.number(parent, 'Starts', 'start');
  }
  length(parent: HTMLElement): void {
    this.number(parent, 'Lasts', 'length');
  }
  private number(parent: HTMLElement, text: string, which: 'start' | 'length'): void {
    const row = this.box(parent, 'pair');
    this.text(row, text);
    const n = new NumBox(row, [0, 0], fragmentNumbers(this.desk.app, this.desk.maxSeconds)[which]);
    this.on(['source', 'selection'], () => n.update());
  }
  /** What the recording is called. */
  title(parent: HTMLElement): void {
    const t = this.text(parent, '', 'title');
    this.on(['source'], () => {
      t.textContent = this.desk.app.name;
      setTip(t, this.desk.app.name);
    });
  }

  // ---------------------------------------------------------------- the rest

  presets(parent: HTMLElement): void {
    const { app, presets } = this.desk;
    this.button(parent, '◀', 'The preset before', () => presets.step(-1), 'arrow');
    const list = new GemSelect(parent, null, {
      label: 'Presets', tip: 'Twelve ideas, and yours.', cls: 'presets',
      onChange: (id) => {
        const p = presets.find(id);
        if (p) app.usePreset(p);
      },
    });
    this.button(parent, '▶', 'The next preset', () => presets.step(1), 'arrow');
    const refresh = (): void => {
      const { preset } = app;
      const mark = presets.edited ? ' *' : '';
      list.setOptions([
        ...(preset ? [] : [{ value: '', label: 'No preset', disabled: true }]),
        ...presets.all.map((p) => ({ value: p.id, label: p.name + (p.id === preset?.id ? mark : ''), group: FACTORY_PRESETS.some((f) => f.id === p.id) ? 'From the factory' : 'Yours' })),
      ]);
      list.value = preset?.id ?? '';
      setTip(list.el, FACTORY_PRESETS.find((f) => f.id === preset?.id)?.about ?? 'Twelve ideas, and yours.');
    };
    presets.onList = refresh;
    this.on(SETTINGS, refresh);
  }
  save(parent: HTMLElement, text = 'SAVE'): void {
    this.button(parent, text, TIPS.save, () => void this.desk.presets.save());
  }
  play(parent: HTMLElement): void {
    const { app } = this.desk;
    const b = this.button(parent, 'PLAY', TIPS.play, () => app.toggle(), 'play');
    this.on(['source', 'transport'], () => {
      const on = app.live.playing && !app.auditioning;
      b.on = on;
      b.text = on ? 'STOP' : 'PLAY';
    });
  }
  loop(parent: HTMLElement): void {
    const { app } = this.desk;
    const b = this.button(parent, 'LOOP', TIPS.loop, () => app.setLooping(!app.looping));
    this.on(['source', 'transport'], () => (b.on = app.looping));
  }
  /** (in the plugin the host exports) */
  export(parent: HTMLElement): void {
    if (!this.desk.host) this.button(parent, 'EXPORT…', TIPS.export, this.desk.exportDialog);
  }
  tap(parent: HTMLElement): void {
    const { app, tapper } = this.desk;
    const b = this.button(parent, 'TAP', TIPS.tap, () => tapper.tap());
    this.on([...SETTINGS, 'extras'], () => b.el.classList.toggle('hidden', !app.params.sync || tapper.hostTempo()));
  }
  /** One step in the other unit. */
  gap(parent: HTMLElement): void {
    const t = this.text(parent, '', 'note');
    const { app, tapper } = this.desk;
    this.on([...SETTINGS, 'extras'], () => {
      const { sync, bpm, division, ms } = app.params;
      const step = sync ? (60000 / bpm) * DIVISIONS[division] : ms;
      t.textContent = (sync ? `${Math.round(step)} ms apart` : `${Math.round(60000 / step)} a minute`) + (sync && tapper.hostTempo() ? ', by the host' : '');
    });
  }
  sung(parent: HTMLElement): void {
    const t = this.text(parent, '', 'note');
    const { app } = this.desk;
    this.on([...SETTINGS, 'rendered'], () => {
      t.textContent = !app.rendered ? '' : app.sung === null ? 'no clear note' : `sung: ${noteName(Math.round(app.sung), app.params.key)}`;
      setTip(t, app.rendered && app.sung === null ? 'The fragment has no single clear pitch, so KEY cannot place it: the scale is built on the fragment itself.' : 'The note the fragment is on.');
    });
  }
  /** Writes how the cascade was made; call the result every frame. */
  facts(parent: HTMLElement): () => void {
    const t = this.text(parent, '', 'facts-soft');
    const facts = new Facts(this.desk.app);
    return () => {
      const text = facts.text.toLowerCase();
      if (t.textContent !== text) t.textContent = text;
      const s = this.desk.recorded();
      if (s !== null && this.recordButton) this.recordButton.text = `STOP ${s.toFixed(1)}`;
    };
  }
}

/** An SVG that fills a knob. */
export function drawing(parent: HTMLElement, w: number, h: number, viewBox: string, inner: string): SVGSVGElement {
  parent.insertAdjacentHTML('beforeend', `<svg width="${w}" height="${h}" viewBox="${viewBox}" aria-hidden="true">${inner}</svg>`);
  return parent.lastElementChild as SVGSVGElement;
}
/** A piece of a circle, in degrees from the top. */
export function arc(from: number, to: number, r: number): string {
  const at = (deg: number): string => `${(r * Math.sin((deg * Math.PI) / 180)).toFixed(1)} ${(-r * Math.cos((deg * Math.PI) / 180)).toFixed(1)}`;
  const [a, b] = from < to ? [from, to] : [to, from];
  return `M${at(a)}A${r} ${r} 0 ${b - a > 180 ? 1 : 0} 1 ${at(Math.max(b, a + 0.5))}`;
}
/** 0..1 as the angle of a knob. */
export const angle = (v: number): number => -135 + 270 * v;
