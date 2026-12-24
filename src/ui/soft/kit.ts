/**
 * The controls of the soft looks. A look says where each one goes; here they are made, follow the
 * settings, and say the same as in every other look.
 */
import type { Listen } from '../../app/app';
import type { Extras } from '../../app/host';
import { FACTORY_PRESETS, DIVISIONS, type NumericId } from '../../engine';
import { el, setTip } from '../dom';
import { GemSelect } from '../gemSelect';
import { fragmentNumbers, LISTEN_FOR, TIPS, type Desk, type News } from '../look';
import { DRAW } from '../melody';
import { AMOUNTS, CHOICES, Facts, keyMatters, keyOptions, MELODY_TOOLS, originalChoice, travel, type ChoiceId, type Option } from '../settings';
import { EXTRA_AMOUNTS, extraAmount, FILLS, setEvery, SOURCES, WHEN, WHEN_TIPS, whenNow, WHICH, type ExtraAmount } from '../when';
import { Button, NumBox, RangeBar } from '../widgets';

/** AS THE PIXELS SAY IT, as anyone else would. Notes keep their capitals. */
export const nice = (s: string): string => (s === 'AM RADIO' ? 'AM radio' : (s[0]! + s.slice(1).toLowerCase()).replace(/(?<=(?:note|of|song:) )[a-g](?=#|-?\d| |$)/i, (n) => n.toUpperCase()));
const soften = (list: readonly Option[], say = nice): Option[] => list.map((o) => ({ value: o.value, label: say(o.label) }));

function groupOf(id: string): string {
  const f = FACTORY_PRESETS.find((p) => p.id === id);
  return !f ? 'Yours' : f.drums ? 'For drums' : 'From the factory';
}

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
    const c = id === 'original' ? originalChoice(!host) : CHOICES[id];
    const m = new GemSelect(parent, null, { label: c.name, tip: c.tip, options: soften(c.options, say), onChange: (value) => app.set({ [id]: value }) });
    this.on(id === 'key' ? [...SETTINGS, 'rendered'] : SETTINGS, () => {
      if (id === 'key') m.setOptions(soften(keyOptions(app), say));
      m.value = app.params[id];
      if (id === 'key') m.el.classList.toggle('off', !keyMatters(app.params));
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
    for (const t of MELODY_TOOLS) this.button(row, nice(t.label), t.tip, () => t.run(app));
    this.on(SETTINGS, () => {
      const custom = app.params.pattern === 'custom';
      scale.el.classList.toggle('hidden', custom);
      row.classList.toggle('hidden', !custom);
    });
  }
  /** ...or in a list. */
  scaleOrToolsMenu(parent: HTMLElement): HTMLElement {
    const { app } = this.desk;
    const both = this.box(parent, 'either');
    const scale = this.menu(both, 'scale');
    const tools = new GemSelect(both, null, {
      label: 'Change the melody',
      tip: 'FLIP: upside down. DICE: a random one, from the scale last chosen. ZERO: back to the original pitch. IN KEY: every note to the nearest one inside the scale and KEY.',
      value: '',
      options: [{ value: '', label: 'Rework it', disabled: true }, ...MELODY_TOOLS.map((t) => ({ value: t.id, label: nice(t.label) }))],
      onChange: (id) => {
        MELODY_TOOLS.find((t) => t.id === id)?.run(app);
        tools.value = '';
      },
    });
    this.on(SETTINGS, () => {
      const custom = app.params.pattern === 'custom';
      scale.el.classList.toggle('hidden', custom);
      tools.el.classList.toggle('hidden', !custom);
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
      if (id === 'decay') k.el.classList.toggle('off', app.params.volume === 'draw');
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

  /** The plugin's finer points of catching. What sets it off has a card of its own, on `page`. */
  catching(parent: HTMLElement, page: HTMLElement): void {
    const { host } = this.desk;
    if (!host) return;
    this.when(parent, page);
    const find = new GemSelect(parent, null, { label: 'What to catch', tip: WHEN_TIPS.find, onChange: (v) => host.setExtra('find', v as Extras['find']) });
    const longest = new NumBox(parent, [0, 0], { label: 'Longest catch', tip: TIPS.longest, min: 20, max: 2000, pxPerUnit: 1, get: () => Math.round(host.extras.longest), set: (v) => host.setExtra('longest', v), format: (v) => `Up to ${v} ms`, editText: () => String(Math.round(host.extras.longest)) });
    const beat = this.button(parent, 'ON BEAT', WHEN_TIPS.beat, () => host.setExtra('beat', !host.extras.beat));
    this.on(['extras'], () => {
      const now = whenNow(host.extras);
      find.setOptions(soften(now.find));
      find.value = host.extras.find;
      find.el.classList.toggle('off', now.findOff);
      longest.update();
      beat.text = now.beat.text;
      beat.on = now.beat.on;
      beat.el.classList.toggle('off', now.beat.off);
    });
  }

  private when(parent: HTMLElement, page: HTMLElement): void {
    const host = this.desk.host!;
    const card = this.box(page, 'when-card hidden');
    card.setAttribute('role', 'region');
    card.setAttribute('aria-label', 'When');
    const open = this.button(parent, 'WHEN', 'What sets it off by itself, how often, and how long it goes on.', () => show(card.classList.contains('hidden')), 'when');
    const lamp = this.box(open.el, 'lamp');
    const show = (on: boolean): void => {
      card.classList.toggle('hidden', !on);
      open.on = on;
    };
    card.addEventListener('keydown', (e) => e.key === 'Escape' && show(false));
    const menu = (row: HTMLElement, label: string, tip: string, options: readonly Option[], onChange: (v: string) => void): GemSelect => new GemSelect(row, null, { label, tip, options: soften(options), onChange });

    const first = this.box(card, 'row');
    const listen = this.button(first, 'LISTEN', WHEN_TIPS.listen, () => host.setExtra('listen', !host.extras.listen));
    const modes = this.box(first, 'seg');
    const buttons = WHEN.map((w) => ({ ...w, button: this.button(modes, nice(w.label), w.tip, () => host.setExtra('when', w.value)) }));
    this.button(first, '✕', 'Close', () => show(false), 'arrow');

    const often = this.box(card, 'row');
    const everyText = this.text(often, 'Every');
    const every = menu(often, 'How often', WHEN_TIPS.every, [], (v) => setEvery(host, v));
    const beatText = this.text(often, 'on beat');
    const beat = new NumBox(often, [0, 0], { label: 'On which beat', tip: WHEN_TIPS.onBeat, min: 1, max: 8, pxPerUnit: 8, get: () => host.extras.onBeat, set: (v) => host.setExtra('onBeat', Math.round(v)), format: (v) => String(Math.round(v)) });
    const source = menu(often, 'What it listens to', WHEN_TIPS.source, SOURCES, (v) => host.setExtra('source', v as Extras['source']));
    const which = menu(often, 'Which hits', WHEN_TIPS.which, WHICH, (v) => host.setExtra('which', v as Extras['which']));

    const long = this.box(card, 'row');
    this.text(long, 'Goes on');
    const lasts = menu(long, 'How long it goes on', WHEN_TIPS.lasts, [], (v) => host.setExtra('lasts', v as Extras['lasts']));
    const fill = menu(long, 'Fill', WHEN_TIPS.fill, FILLS, (v) => host.setExtra('fill', v as Extras['fill']));
    const overlap = this.button(long, 'OVERLAP', WHEN_TIPS.overlap, () => host.setExtra('overlap', !host.extras.overlap));

    const dials = this.box(card, 'knobs');
    const amount = (id: ExtraAmount): RangeBar => {
      const a = EXTRA_AMOUNTS[id];
      const x = extraAmount(host, id);
      const k = this.turning(dials, a.label, a.name, a.tip, 0, { ...x, format: () => x.format().toLowerCase() });
      this.on(['extras'], () => k.update());
      return k;
    };
    const [chance, gap, sens] = [amount('chance'), amount('gap'), amount('sens')];

    this.on(['extras'], () => {
      const { extras: e } = host;
      const now = whenNow(e);
      open.text = `WHEN: ${e.listen ? WHEN.find((w) => w.value === e.when)!.label : 'OFF'}`;
      open.el.prepend(lamp);
      listen.on = e.listen;
      for (const b of buttons) b.button.on = b.value === e.when;
      every.setOptions(soften(now.every.options));
      every.value = now.every.value;
      source.value = e.source;
      which.value = e.which;
      lasts.setOptions(soften(now.lasts.options));
      lasts.value = now.lasts.value;
      fill.value = e.fill;
      overlap.on = e.overlap;
      beat.update();
      const shown: [boolean, HTMLElement[]][] = [
        [now.show.every, [everyText, every.el, chance.el]],
        [now.show.onBeat, [beatText, beat.el]],
        [now.show.source, [source.el]],
        [now.show.which, [which.el]],
        [now.show.gap, [gap.el]],
        [now.show.sens, [sens.el]],
        [now.show.fill, [fill.el]],
      ];
      for (const [on, all] of shown) for (const n of all) n.classList.toggle('hidden', !on);
      for (const n of [modes, often, chance.el]) n.classList.toggle('off', !e.listen);
    });
    this.lamp = lamp;
  }
  private lamp: HTMLElement | null = null;

  /** Through the places it found, and what it looks for. */
  endings(parent: HTMLElement): void {
    const { app, step, listenFor } = this.desk;
    this.button(parent, '◀', TIPS.previous, () => step(-1), 'arrow');
    const what = new GemSelect(parent, null, { label: 'Listen for', tip: TIPS.listen, cls: 'listen', options: soften(LISTEN_FOR), onChange: (v) => listenFor(v as Listen) });
    this.on(['source', 'selection'], () => (what.value = app.listen));
    this.button(parent, '▶', TIPS.next, () => step(1), 'arrow');
  }
  /** What a hand draws on the repetitions. */
  pens(parent: HTMLElement): void {
    const { pen, draw } = this.desk;
    const row = this.box(parent, 'seg pens');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', 'What to draw');
    for (const p of DRAW) {
      const b = this.button(row, `DRAW ${p.label}`, p.tip, () => draw(p.value));
      this.on(['pen'], () => (b.on = pen.mode === p.value));
    }
  }
  hear(parent: HTMLElement): void {
    const { app, audition } = this.desk;
    const b = this.button(parent, 'HEAR IT', TIPS.hear, audition, 'warm');
    this.on(['source', 'transport'], () => (b.on = app.live.playing && app.auditioning));
  }
  snap(parent: HTMLElement): void {
    const b = this.button(parent, 'SNAP', TIPS.snap, this.desk.toggleSnap);
    this.on(['source', 'selection', 'snap'], () => (b.on = this.desk.hands.snap.on));
    if (this.desk.host) return;
    const trim = this.button(parent, 'TRIM', TIPS.trim, this.desk.toggleTrim);
    this.on(['source', 'transport'], () => (trim.on = this.desk.app.trim));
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
      label: 'Presets', tip: 'Ideas from the factory, and yours.', cls: 'presets',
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
        ...presets.all.map((p) => ({ value: p.id, label: p.name + (p.id === preset?.id ? mark : ''), group: groupOf(p.id) })),
      ]);
      list.value = preset?.id ?? '';
      setTip(list.el, FACTORY_PRESETS.find((f) => f.id === preset?.id)?.about ?? 'Ideas from the factory, and yours.');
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
    const { app, tapper, findTempo } = this.desk;
    const b = this.button(parent, 'TAP', TIPS.tap, () => tapper.tap());
    const f = findTempo && this.button(parent, 'FIND', TIPS.find, findTempo);
    this.on([...SETTINGS, 'extras'], () => [b, f].forEach((e) => e?.el.classList.toggle('hidden', !app.params.sync || tapper.hostTempo())));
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
  /** Writes how the cascade was made; call the result every frame. */
  facts(parent: HTMLElement): () => void {
    const t = this.text(parent, '', 'facts-soft');
    const facts = new Facts(this.desk.app);
    return () => {
      const text = facts.text.toLowerCase();
      if (t.textContent !== text) t.textContent = text;
      const s = this.desk.recorded();
      this.lamp?.classList.toggle('lit', this.desk.host!.hears);
      if (s !== null && this.recordButton) this.recordButton.text = s < 0 ? `IN ${Math.ceil(-s)}` : `STOP ${s.toFixed(1)}`;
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
