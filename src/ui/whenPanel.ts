/** WHEN, in the plugin only: what sets a cascade off by itself, how often, and how long it goes on. */
import { EXTRA_CHOICES, type Extras, type Host } from '../app/host';
import { clamp } from '../engine';
import { el, label } from './dom';
import { GemSelect } from './gemSelect';
import { Button, MWindow, NumBox, RangeBar } from './widgets';

const MODES: [Extras['when'], string, string][] = [
  ['bars', 'BARS', 'Round and round with the song, while it plays: WORD shows one round. The last sound in it is repeated from the bar line on. Or click or drag across a sound in WORD: that one is kept, and repeated in every round.'],
  ['phrases', 'PHRASES', 'When the singer stops: the last word comes back as soon as it has been quiet for GAP.'],
  ['hits', 'HITS', 'On drum hits: each one is repeated, from one step after it. Or put the drums on the sidechain, and they set off whatever is on this track.'],
  ['hand', 'BY HAND', 'Only when CATCH is pressed, automated or sent a MIDI note. That works in all the others too.'],
];
const BARS = ['1/4 BAR', '1/2 BAR', 'BAR', '2 BARS', '4 BARS', '8 BARS'];
const TIMES = ['', '2ND ', '3RD ', '4TH ', '5TH ', '6TH ', '7TH ', '8TH '];

export class WhenPanel {
  private updates: (() => void)[] = [];
  private readonly lamp: HTMLDivElement;

  constructor(
    screen: HTMLElement,
    rect: [number, number, number, number],
    private readonly host: Host,
  ) {
    const body = new MWindow(screen, { title: 'WHEN', role: 'word', x: rect[0], y: rect[1], w: rect[2], h: rect[3] }).body;
    const x = (): Extras => host.extras;
    /** hits on this track: they are themselves what is repeated */
    const ownHits = (): boolean => x().when === 'hits' && x().source === 'track';

    const listen = new Button(body, [5, 4, 46, 15], 'LISTEN', { cls: 'small', tip: 'Off: nothing happens by itself. Automate it to have cascades in the chorus only.', onPress: () => host.setExtra('listen', !x().listen) });
    this.lamp = el('div', 'box lamp', body, [55, 7, 9, 9]);
    this.lamp.title = '';
    const modes = MODES.map(([value, text, tip], i) => ({ value, button: new Button(body, [70 + i * 57, 4, 58, 15], text, { cls: 'small', tip, onPress: () => host.setExtra('when', value) }) }));

    const everyLabel = label(body, 310, 8, 'EVERY');
    const every = new GemSelect(body, [341, 4, 84, 15], { label: 'How often', tip: 'All of them, or only some.', onChange: (v) => (x().when === 'bars' ? host.setExtra('bars', v as Extras['bars']) : host.setExtra('every', Number(v))) });
    const beatLabel = label(body, 433, 8, 'ON BEAT');
    const beat = new NumBox(body, [473, 4, 26, 15], { label: 'On which beat', tip: 'The beat of the bar on which each round begins, and so the repetitions of what it found.', min: 1, max: 8, pxPerUnit: 8, get: () => x().onBeat, set: (v) => host.setExtra('onBeat', Math.round(v)), format: (v) => String(Math.round(v)) });
    const chanceLabel = label(body, 509, 8, 'CHANCE');
    const chance = this.bar(body, [546, 4, 120, 15], 'chance', 'Chance', 'How many of those moments it takes. The dice belong to the place in the song: a bounce is the same as what you heard.', 0, 100, (v) => (v === 100 ? 'ALWAYS' : `${v}%`));

    const sourceLabel = label(body, 5, 27, 'LISTEN TO');
    const source = new GemSelect(body, [54, 23, 82, 15], {
      label: 'What it listens to',
      tip: 'THIS TRACK, or whatever the host sends to the sidechain: a snare there can set off the voice here.',
      options: [
        { value: 'track', label: 'THIS TRACK' },
        { value: 'side', label: 'SIDECHAIN' },
      ],
      onChange: (v) => host.setExtra('source', v as Extras['source']),
    });
    const which = new GemSelect(body, [140, 23, 86, 15], {
      label: 'Which hits',
      tip: 'Every hit, or only one kind of drum. Claps and rims are snares.',
      options: [
        { value: 'any', label: 'ALL HITS' },
        { value: 'kick', label: 'KICKS' },
        { value: 'snare', label: 'SNARES' },
        { value: 'hat', label: 'HATS' },
      ],
      onChange: (v) => host.setExtra('which', v as Extras['which']),
    });
    const gapLabel = label(body, 310, 27, 'GAP');
    const gap = this.bar(body, [341, 23, 158, 15], 'gap', 'Gap', 'How long it has to be quiet before a phrase is over. Short: quick to answer. Long: small pauses do not count.', 50, 2000, (v) => `${v} MS`);
    const sensLabel = label(body, 509, 27, 'SENS');
    const sens = this.bar(body, [546, 23, 120, 15], 'sens', 'Sensitivity', 'How quiet a sound still counts. The square next to LISTEN is lit while it hears something.', 0, 100, (v) => `${v}%`);

    label(body, 676, 8, 'GOES ON');
    const lasts = new GemSelect(body, [718, 4, 146, 15], { label: 'How long it goes on', tip: 'ALL ITS REPEATS: as set in TIME. FILL: round and round for that long, to the end of a bar. UNTIL SUNG OVER: it makes room as soon as the singer is back.', onChange: (v) => host.setExtra('lasts', v as Extras['lasts']) });
    const overlap = new Button(body, [676, 23, 56, 15], 'OVERLAP', { cls: 'small', tip: 'On: a new cascade leaves the one before it alone. Off: it takes its place.', onPress: () => host.setExtra('overlap', !x().overlap) });
    const fill = new GemSelect(body, [742, 23, 122, 15], { label: 'Fill', tip: 'How long to fill. It ends on the grid of the song.', options: BARS.slice(0, 5).map((l, i) => ({ value: EXTRA_CHOICES.fill[i]!, label: i === 2 ? '1 BAR' : l })), onChange: (v) => host.setExtra('fill', v as Extras['fill']) });

    this.updates.push(() => {
      const e = x();
      const { when } = e;
      listen.on = e.listen;
      for (const m of modes) m.button.on = m.value === when;
      const what = when === 'hits' ? 'HIT' : 'PHRASE';
      every.setOptions(when === 'bars' ? BARS.map((l, i) => ({ value: EXTRA_CHOICES.bars[i]!, label: l })) : TIMES.map((t, i) => ({ value: String(i + 1), label: t + what })));
      every.value = when === 'bars' ? e.bars : String(e.every);
      source.value = e.source;
      which.value = e.which;
      fill.value = e.fill;
      const round = when === 'bars';
      lasts.setOptions([
        { value: 'set', label: 'ALL ITS REPEATS' },
        { value: 'fill', label: 'TO FILL' },
        // the song does not stop for it
        ...(round ? [] : [{ value: 'sung', label: ownHits() ? 'UNTIL THE NEXT HIT' : 'UNTIL SUNG OVER' }]),
      ]);
      lasts.value = round && e.lasts === 'sung' ? 'set' : e.lasts;
      overlap.on = e.overlap;
      const alone = when === 'hand';
      const hears = when === 'phrases' || when === 'hits';
      const returns = e.lasts === 'sung' && !ownHits() && !round;
      const show = (on: boolean, ...all: HTMLElement[]): void => all.forEach((n) => n.classList.toggle('hidden', !on));
      const dim = (on: boolean, ...all: HTMLElement[]): void => all.forEach((n) => n.classList.toggle('off', on));
      show(!alone, everyLabel, every.el, chanceLabel, chance.el);
      show(when === 'bars', beatLabel, beat.el);
      show(hears, sourceLabel, source.el);
      show(when === 'hits' || (round && e.find === 'hit' && !e.hold), which.el);
      show(when === 'phrases' || returns, gapLabel, gap.el);
      show(hears || returns, sensLabel, sens.el);
      show(e.lasts === 'fill', fill.el);
      dim(!e.listen, everyLabel, every.el, beatLabel, beat.el, chanceLabel, chance.el, sourceLabel, source.el, which.el, ...modes.map((m) => m.button.el));
      beat.update();
    });
    this.update();
  }

  private bar(body: HTMLElement, rect: [number, number, number, number], id: 'gap' | 'sens' | 'chance', name: string, tip: string, min: number, max: number, format: (v: number) => string): RangeBar {
    const { host } = this;
    // short times get as much room as long ones
    const to = (v: number): number => (id === 'gap' ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min));
    const from = (t: number): number => Math.round(id === 'gap' ? min * (max / min) ** t : min + t * (max - min));
    const bar = new RangeBar(body, rect, {
      label: name,
      tip,
      get: () => to(host.extras[id]),
      set: (t) => host.setExtra(id, from(t)),
      format: () => format(Math.round(host.extras[id])),
      editText: () => String(Math.round(host.extras[id])),
      parse: (text) => (Number.isFinite(Number(text)) ? to(clamp(Number(text), min, max)) : null),
    });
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
