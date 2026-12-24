/** WHEN, in the plugin only: what sets a cascade off by itself, how often, and how long it goes on. */
import type { Extras, Host } from '../app/host';
import { el, label } from './dom';
import { GemSelect } from './gemSelect';
import { EXTRA_AMOUNTS, extraAmount, FILLS, setEvery, SOURCES, WHEN, WHEN_TIPS, whenNow, WHICH, type ExtraAmount } from './when';
import { Button, MWindow, NumBox, RangeBar } from './widgets';

type Rect = [number, number, number, number];

export class WhenPanel {
  private updates: (() => void)[] = [];
  private readonly lamp: HTMLDivElement;

  constructor(
    screen: HTMLElement,
    rect: Rect,
    private readonly host: Host,
  ) {
    const body = new MWindow(screen, { title: 'WHEN', role: 'word', x: rect[0], y: rect[1], w: rect[2], h: rect[3] }).body;

    const listen = new Button(body, [5, 4, 46, 15], 'LISTEN', { cls: 'small', tip: WHEN_TIPS.listen, onPress: () => host.setExtra('listen', !host.extras.listen) });
    this.lamp = el('div', 'box lamp', body, [55, 7, 9, 9]);
    this.lamp.title = '';
    const modes = WHEN.map(({ value, label: text, tip }, i) => ({ value, button: new Button(body, [70 + i * 57, 4, 58, 15], text, { cls: 'small', tip, onPress: () => host.setExtra('when', value) }) }));

    const everyLabel = label(body, 310, 8, 'EVERY');
    const every = new GemSelect(body, [341, 4, 84, 15], { label: 'How often', tip: WHEN_TIPS.every, onChange: (v) => setEvery(host, v) });
    const beatLabel = label(body, 433, 8, 'ON BEAT');
    const beat = new NumBox(body, [473, 4, 26, 15], { label: 'On which beat', tip: WHEN_TIPS.onBeat, min: 1, max: 8, pxPerUnit: 8, get: () => host.extras.onBeat, set: (v) => host.setExtra('onBeat', Math.round(v)), format: (v) => String(Math.round(v)) });
    const chanceLabel = label(body, 509, 8, 'CHANCE');
    const chance = this.bar(body, [546, 4, 120, 15], 'chance');

    const sourceLabel = label(body, 5, 27, 'LISTEN TO');
    const source = new GemSelect(body, [54, 23, 82, 15], { label: 'What it listens to', tip: WHEN_TIPS.source, options: SOURCES, onChange: (v) => host.setExtra('source', v as Extras['source']) });
    const which = new GemSelect(body, [140, 23, 86, 15], { label: 'Which hits', tip: WHEN_TIPS.which, options: WHICH, onChange: (v) => host.setExtra('which', v as Extras['which']) });
    const gapLabel = label(body, 310, 27, 'GAP');
    const gap = this.bar(body, [341, 23, 158, 15], 'gap');
    const sensLabel = label(body, 509, 27, 'SENS');
    const sens = this.bar(body, [546, 23, 120, 15], 'sens');

    label(body, 676, 8, 'GOES ON');
    const lasts = new GemSelect(body, [718, 4, 146, 15], { label: 'How long it goes on', tip: WHEN_TIPS.lasts, onChange: (v) => host.setExtra('lasts', v as Extras['lasts']) });
    const overlap = new Button(body, [676, 23, 56, 15], 'OVERLAP', { cls: 'small', tip: WHEN_TIPS.overlap, onPress: () => host.setExtra('overlap', !host.extras.overlap) });
    const fill = new GemSelect(body, [742, 23, 122, 15], { label: 'Fill', tip: WHEN_TIPS.fill, options: FILLS, onChange: (v) => host.setExtra('fill', v as Extras['fill']) });

    this.updates.push(() => {
      const { extras: e } = host;
      const now = whenNow(e);
      listen.on = e.listen;
      for (const m of modes) m.button.on = m.value === e.when;
      every.setOptions(now.every.options);
      every.value = now.every.value;
      source.value = e.source;
      which.value = e.which;
      fill.value = e.fill;
      lasts.setOptions(now.lasts.options);
      lasts.value = now.lasts.value;
      overlap.on = e.overlap;
      const show = (on: boolean, ...all: HTMLElement[]): void => all.forEach((n) => n.classList.toggle('hidden', !on));
      show(now.show.every, everyLabel, every.el, chanceLabel, chance.el);
      show(now.show.onBeat, beatLabel, beat.el);
      show(now.show.source, sourceLabel, source.el);
      show(now.show.which, which.el);
      show(now.show.gap, gapLabel, gap.el);
      show(now.show.sens, sensLabel, sens.el);
      show(now.show.fill, fill.el);
      for (const n of [everyLabel, every.el, beatLabel, beat.el, chanceLabel, chance.el, sourceLabel, source.el, which.el, ...modes.map((m) => m.button.el)]) n.classList.toggle('off', !e.listen);
      beat.update();
    });
    this.update();
  }

  private bar(body: HTMLElement, rect: Rect, id: ExtraAmount): RangeBar {
    const { name, tip } = EXTRA_AMOUNTS[id];
    const bar = new RangeBar(body, rect, { label: name, tip, ...extraAmount(this.host, id) });
    this.updates.push(() => bar.update());
    return bar;
  }

  update(): void {
    for (const u of this.updates) u();
  }
  draw(): void {
    this.lamp.classList.toggle('lit', this.host.hears);
  }
}
