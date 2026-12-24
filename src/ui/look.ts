/**
 * A look: one whole appearance of ECHOLALIA. All of them show the same App and use the same
 * actions, so what you can do, and what you hear, is the same in every one.
 */
import type { App, Change, Listen } from '../app/app';
import type { Host } from '../app/host';
import type { Presets } from './presets';
import type { Tapper } from './settings';
import type { WaveHands, WaveView } from './waveView';
import type { DrawMode, Pen } from './melody';

/** What a look is made from. */
export interface Desk {
  app: App;
  /** null on the web */
  host: Host | null;
  presets: Presets;
  tapper: Tapper;
  /** what a hand does in the waveform; `snap`: whether it cuts at zero crossings */
  hands: WaveHands;
  /** what a hand draws on the repetitions */
  pen: Pen;
  maxSeconds: number;
  /** seconds recorded so far, below zero while counting in, or null when not recording */
  recorded(): number | null;
  chooseFile(): void;
  record(): void;
  /** the singer; again, the drummer */
  demo(): void;
  /** what ◀ ▶ step through */
  listenFor(what: Listen): void;
  /** null where the host knows the tempo */
  findTempo: (() => void) | null;
  draw(what: DrawMode): void;
  exportDialog(): void;
  /** the next or previous suggested ending */
  step(dir: 1 | -1): void;
  audition(): void;
  /** the plugin's CATCH, held for as long as the pointer is down */
  press(e?: PointerEvent): void;
  toggleHold(): void;
  toggleSnap(): void;
  /** (not in the plugin) */
  toggleTrim(): void;
}

/** What it has to follow: changes of the App, and of what is not in it. */
export type News = Change | 'snap' | 'pen' | 'recording' | 'extras';

export interface View {
  wave: WaveView;
  update(what: News): void;
  /** once per frame */
  draw(): void;
  /** the palette has changed: only for a look that uses it */
  repaint?: () => void;
}

export interface Look {
  id: string;
  name: string;
  about: string;
  /** its size, in its own pixels; it is scaled to the window */
  w: number;
  h: number;
  /** its height in the plugin, if that has more to show */
  hosted?: number;
  /** how much larger its pixels are drawn than the pixel look's: pop-ups and dialogs follow */
  big: number;
  build(root: HTMLElement, desk: Desk, screen: HTMLElement): View;
}

const ms = (app: App, frames: number): number => (frames / app.sampleRate) * 1000;
const fromMs = (app: App, v: number): number => Math.round((v / 1000) * app.sampleRate);

/** The two numbers of the fragment, for a number box. */
export function fragmentNumbers(app: App, maxSeconds: number) {
  const format = (v: number): string => `${v} ms`;
  return {
    start: {
      label: 'Fragment start', tip: 'Where the fragment starts, in milliseconds. Drag or type.', min: 0, max: maxSeconds * 1000, pxPerUnit: 1, format,
      get: () => Math.round(ms(app, app.selection.start)),
      set: (v: number) => {
        const len = app.selection.end - app.selection.start;
        const s = Math.max(0, Math.min(app.frames - len, fromMs(app, v)));
        app.select({ start: s, end: s + len });
      },
    },
    length: {
      label: 'Fragment length', tip: 'How long the fragment is, in milliseconds. Drag or type.', min: 10, max: 10_000, pxPerUnit: 1, format,
      get: () => Math.round(ms(app, app.selection.end - app.selection.start)),
      set: (v: number) => app.select({ start: app.selection.start, end: app.selection.start + fromMs(app, v) }),
    },
  };
}

/** The words on the buttons of the recording, for every look. */
export const TIPS = {
  load: 'Open a recording: WAV, AIFF, MP3, FLAC, OGG, M4A… or drop one anywhere. It is never changed. Key: O',
  trim: 'Hide and skip the silence at the start: PLAY, LOOP and the export begin at the first sound. The recording is not changed.',
  record: 'Record from the microphone, after a count of three. Press again to stop. Key: R',
  demo: 'The built-in singer. Again: the built-in drummer.',
  catch: 'Take the end of the word that was just sung, and set its cascade off. The host can press it too: automate CATCH, or send any MIDI note. Key: C',
  hold: 'Keep this word: from now on every CATCH says it again, at once. It is saved with the song. Key: H',
  longest: 'The longest piece that CATCH takes, in milliseconds. Drag or type.',
  previous: 'The previous one. Key: [',
  next: 'The next one. Key: ]',
  snap: 'Cut at zero crossings, for cleaner edges.',
  hear: 'Play the fragment by itself. Key: A',
  play: 'Play. Key: Space',
  loop: 'Round and round the cascade while you change things. Off: play the whole recording from the dotted line. Key: L',
  export: 'Save the result as a WAV file. Key: E',
  tap: 'Tap four or more times in time with the recording. Key: T',
  find: 'Listen to the recording and set its tempo. Best with drums.',
  listen: 'What ECHOLALIA looks for in the recording. WORDS: the held end of each syllable. HITS: every drum hit. Or only the KICKS, SNARES (claps and rims too) or HATS.',
  sync: 'Spacing in note lengths at a tempo.',
  free: 'Spacing in milliseconds.',
  save: 'Keep the current settings as a preset of your own. The tempo is not part of a preset.',
} as const;
export const LISTEN_FOR: { value: Listen; label: string }[] = [
  { value: 'words', label: 'WORDS' },
  { value: 'hits', label: 'ALL HITS' },
  { value: 'kick', label: 'KICKS' },
  { value: 'snare', label: 'SNARES' },
  { value: 'hat', label: 'HATS' },
];
