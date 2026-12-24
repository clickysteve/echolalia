/**
 * What sets the plugin off, how often, and for how long: the words, and which of the controls mean
 * something at the moment. Whichever look shows them.
 */
import { EXTRA_CHOICES, type Extras, type Host } from '../app/host';
import { clamp } from '../engine';
import type { Option } from './settings';

export const WHEN: { value: Extras['when']; label: string; tip: string }[] = [
  { value: 'bars', label: 'BARS', tip: 'Round and round with the song, while it plays: the waveform shows one round. The last sound in it is repeated from the bar line on. Or click or drag across a sound in the waveform: that one is kept, and repeated in every round.' },
  { value: 'phrases', label: 'PHRASES', tip: 'When the singer stops: the last word comes back as soon as it has been quiet for GAP.' },
  { value: 'hits', label: 'HITS', tip: 'On drum hits: each one is repeated, from one step after it. Or put the drums on the sidechain, and they set off whatever is on this track.' },
  { value: 'hand', label: 'BY HAND', tip: 'Only when CATCH is pressed, automated or sent a MIDI note. That works in all the others too.' },
];
export const WHEN_TIPS = {
  listen: 'Off: nothing happens by itself. Automate it to have cascades in the chorus only.',
  every: 'All of them, or only some.',
  onBeat: 'The beat of the bar on which each round begins, and so the repetitions of what it found.',
  source: 'THIS TRACK, or whatever the host sends to the sidechain: a snare there can set off the voice here.',
  which: 'Every hit, or only one kind of drum. Claps and rims are snares.',
  lasts: 'ALL ITS REPEATS: as set in TIME. FILL: round and round for that long, to the end of a bar. UNTIL SUNG OVER: it makes room as soon as the singer is back.',
  fill: 'How long to fill. It ends on the grid of the song.',
  overlap: 'On: a new cascade leaves the one before it alone. Off: it takes its place.',
  find: 'LAST WORD listens back for the last held syllable, so a late finger still catches it. LAST HIT does that with drums. JUST NOW takes exactly what came before. In BARS: the last sound of any kind in each round, the last drum hit (WHEN says which drum), or exactly the end.',
  beat: 'The first repetition waits for the grid of the song (the note length in TIME). Off: it keeps the rhythm of the word. In BARS, for a sound that you keep: it is repeated from the bar line on. Off: from where it is in the bar.',
} as const;

const BARS = ['1/4 BAR', '1/2 BAR', 'BAR', '2 BARS', '4 BARS', '8 BARS'];
const TIMES = ['', '2ND ', '3RD ', '4TH ', '5TH ', '6TH ', '7TH ', '8TH '];
export const SOURCES: Option[] = [
  { value: 'track', label: 'THIS TRACK' },
  { value: 'side', label: 'SIDECHAIN' },
];
export const WHICH: Option[] = [
  { value: 'any', label: 'ALL HITS' },
  { value: 'kick', label: 'KICKS' },
  { value: 'snare', label: 'SNARES' },
  { value: 'hat', label: 'HATS' },
];
export const FILLS: Option[] = EXTRA_CHOICES.fill.map((value, i) => ({ value, label: i === 2 ? '1 BAR' : BARS[i]! }));

/** Everything that depends on the rest. */
export function whenNow(e: Extras) {
  const { when } = e;
  const round = when === 'bars';
  const hears = when === 'phrases' || when === 'hits';
  /** hits on this track: they are themselves what is repeated */
  const ownHits = when === 'hits' && e.source === 'track';
  const returns = e.lasts === 'sung' && !ownHits && !round;
  const catches = e.listen && round;
  return {
    every: {
      options: (round ? BARS.map((label, i) => ({ value: EXTRA_CHOICES.bars[i]!, label })) : TIMES.map((t, i) => ({ value: String(i + 1), label: t + (when === 'hits' ? 'HIT' : 'PHRASE') }))) as Option[],
      value: round ? e.bars : String(e.every),
    },
    lasts: {
      options: [
        { value: 'set', label: 'ALL ITS REPEATS' },
        { value: 'fill', label: 'TO FILL' },
        // the song does not stop for it
        ...(round ? [] : [{ value: 'sung', label: ownHits ? 'UNTIL THE NEXT HIT' : 'UNTIL SUNG OVER' }]),
      ] as Option[],
      value: round && e.lasts === 'sung' ? 'set' : e.lasts,
    },
    find: [
      { value: 'word', label: catches ? 'LAST SOUND' : 'LAST WORD' },
      { value: 'hit', label: 'LAST HIT' },
      { value: 'now', label: catches ? 'THE END' : 'JUST NOW' },
    ] as Option[],
    /** a hit on this track is itself what is caught */
    findOff: e.hold || (e.listen && ownHits),
    // in BARS what it finds comes back on the line in any case; what one keeps, where it was
    beat: { text: catches ? 'ON LINE' : 'ON BEAT', on: e.beat || (catches && !e.hold), off: catches && !e.hold },
    show: {
      every: when !== 'hand',
      onBeat: round,
      source: hears,
      which: when === 'hits' || (round && e.find === 'hit' && !e.hold),
      gap: when === 'phrases' || returns,
      sens: hears || returns,
      fill: e.lasts === 'fill',
    },
  };
}
export const setEvery = (host: Host, v: string): void => (host.extras.when === 'bars' ? host.setExtra('bars', v as Extras['bars']) : host.setExtra('every', Number(v)));

/** Listening to a sidechain that nothing is connected to. */
export const deaf = ({ extras: e, sidechain }: Host): boolean => e.listen && e.source === 'side' && (e.when === 'phrases' || e.when === 'hits') && !sidechain;

export type ExtraAmount = 'gap' | 'sens' | 'chance';
export const EXTRA_AMOUNTS: Record<ExtraAmount, { name: string; label: string; tip: string; min: number; max: number; format: (v: number) => string }> = {
  gap: { name: 'Gap', label: 'GAP', tip: 'How long it has to be quiet before a phrase is over. Short: quick to answer. Long: small pauses do not count.', min: 50, max: 2000, format: (v) => `${v} MS` },
  sens: { name: 'Sensitivity', label: 'SENS', tip: 'How quiet a sound still counts. The light next to LISTEN is lit while it hears something.', min: 0, max: 100, format: (v) => `${v}%` },
  chance: { name: 'Chance', label: 'CHANCE', tip: 'How many of those moments it takes. The dice belong to the place in the song: a bounce is the same as what you heard.', min: 0, max: 100, format: (v) => (v === 100 ? 'ALWAYS' : `${v}%`) },
};
/** One of them as a bar or a knob. */
export function extraAmount(host: Host, id: ExtraAmount) {
  const { min, max, format } = EXTRA_AMOUNTS[id];
  // short times get as much room as long ones
  const to = (v: number): number => (id === 'gap' ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min));
  const now = (): number => Math.round(host.extras[id]);
  return {
    get: () => to(host.extras[id]),
    set: (t: number) => host.setExtra(id, Math.round(id === 'gap' ? min * (max / min) ** t : min + t * (max - min))),
    format: () => format(now()),
    editText: () => String(now()),
    parse: (text: string) => (Number.isFinite(Number(text)) ? to(clamp(Number(text), min, max)) : null),
  };
}
