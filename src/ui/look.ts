/**
 * A look: one whole appearance of ECHOLALIA. All of them show the same App and use the same
 * actions, so what you can do, and what you hear, is the same in every one.
 */
import type { App, Change } from '../app/app';
import type { Host } from '../app/host';
import type { Presets } from './presets';
import type { Tapper } from './settings';
import type { WaveView } from './waveView';

/** What a look is made from. */
export interface Desk {
  app: App;
  /** null on the web */
  host: Host | null;
  presets: Presets;
  tapper: Tapper;
  /** cut at zero crossings */
  snap: { on: boolean };
  maxSeconds: number;
  /** seconds recorded so far, or null when not recording */
  recorded(): number | null;
  chooseFile(): void;
  record(): void;
  demo(): void;
  exportDialog(): void;
  /** the next or previous suggested ending */
  step(dir: 1 | -1): void;
  audition(): void;
  /** the plugin's CATCH, held for as long as the pointer is down */
  press(e?: PointerEvent): void;
  toggleHold(): void;
  toggleSnap(): void;
}

/** What it has to follow: changes of the App, and of what is not in it. */
export type News = Change | 'snap' | 'recording' | 'extras';

export interface View {
  wave: WaveView;
  update(what: News): void;
  /** once per frame */
  draw(): void;
  /** the look's own colours window */
  colours?: () => void;
}

export interface Look {
  id: string;
  name: string;
  about: string;
  /** its size, in its own pixels; it is scaled to the window */
  w: number;
  h: number;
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
  record: 'Record from the microphone. Press again to stop. Key: R',
  demo: 'The built-in singer.',
  catch: 'Take the end of the word that was just sung, and set its cascade off. The host can press it too: automate CATCH, or send any MIDI note. Key: C',
  hold: 'Keep this word: from now on every CATCH says it again, at once. It is saved with the song. Key: H',
  what: 'LAST WORD listens back for the last held syllable, so a late finger still catches it. JUST NOW takes exactly what came before the press.',
  longest: 'The longest piece that CATCH takes, in milliseconds. Drag or type.',
  beat: 'The first repetition waits for the grid of the song (the note length in TIME). Off: it keeps the rhythm of the word.',
  previous: 'The previous syllable ending. Key: [',
  next: 'The next syllable ending. Key: ]',
  snap: 'Cut at zero crossings, for cleaner edges.',
  hear: 'Play the fragment by itself. Key: A',
  play: 'Play. Key: Space',
  loop: 'Round and round the cascade while you change things. Off: play the whole recording from the dotted line. Key: L',
  export: 'Save the result as a WAV file. Key: E',
  tap: 'Tap four or more times in time with the recording. Key: T',
  sync: 'Spacing in note lengths at a tempo.',
  free: 'Spacing in milliseconds.',
  save: 'Keep the current settings as a preset of your own. The tempo is not part of a preset.',
} as const;
export const WHAT_TO_CATCH = [
  { value: 'word', label: 'LAST WORD' },
  { value: 'now', label: 'JUST NOW' },
];
