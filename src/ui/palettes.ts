/**
 * The colour roles and the built-in palettes. Slop Factory Core does the rest (storage, files, the
 * editor); a palette from another application fits here too, with every window in its ink. No DOM,
 * so that a test can check the contrast of each one.
 */
import { SHARED_PRESETS, SHARED_ROLES, SWAP_INK_PAPER, type Colors, type Palette, type PaletteConfig, type PaletteRole } from '@slopfactory/core/palette';

/** Colours that have text in the paper colour on them, or are text: WCAG AA. */
const TEXT = 4.5;
const win = (id: string, label: string, help: string): PaletteRole => ({ id, label, help, css: `--c-${id}`, contrast: TEXT, from: 'ink' });
export const WINDOW_ROLES: PaletteRole[] = [
  win('word', 'Word', 'the WORD window and its waveform'),
  win('cascade', 'Echo', 'the ECHO window'),
  win('presets', 'Presets', 'the PRESETS window'),
  win('pitch', 'Pitch', 'the PITCH window'),
  win('time', 'Time', 'the TIME window'),
  win('shape', 'Shape', 'the SHAPE window'),
  win('out', 'Out loud', 'the OUT LOUD window, PLAY and the mouth'),
];

/** One line of a palette: the shared roles, then ECHOLALIA's own. */
const own = (fragment: string, [low, echo, high]: [string, string, string], windows: [string, string, string, string, string, string, string]): Colors => ({
  fragment,
  low,
  echo,
  high,
  ...Object.fromEntries(WINDOW_ROLES.map((r, i) => [r.id, windows[i]!])),
});
const palette = (id: string, name: string, colors: Colors): Palette => ({ id, name, builtIn: true, colors });

const COLOURFUL: Palette[] = [
  palette('sweets', 'Sweet Shop', {
    desktop: '#2b1b4d', paper: '#fff9ee', ink: '#221538', dim: '#9384ad', activity: '#e8390e', selection: '#5b2bd6',
    ...own('#d11f66', ['#1f5fd6', '#8a2fc9', '#d11f66'], ['#0b7285', '#7c2fd0', '#b5179e', '#b8450c', '#2456d0', '#2b7a30', '#c9184a']),
  }),
  palette('neon', 'Neon Tongue', {
    desktop: '#05040c', paper: '#141226', ink: '#ece8ff', dim: '#6d679a', activity: '#ffe14d', selection: '#ff6ad5',
    ...own('#ff9f1c', ['#4da3ff', '#b57bff', '#ff6ad5'], ['#2de2e6', '#b57bff', '#ff6ad5', '#ffb02e', '#5aa9ff', '#5ff28a', '#ff6b7a']),
  }),
  palette('riso', 'Riso', {
    desktop: '#1f3f94', paper: '#f7f0e3', ink: '#1c2752', dim: '#8d95b5', activity: '#e6352b', selection: '#c92a22',
    ...own('#c92a22', ['#00704a', '#1f4fbf', '#c92a22'], ['#1f4fbf', '#c92a22', '#00704a', '#1f4fbf', '#c92a22', '#00704a', '#1f4fbf']),
  }),
  palette('lido', 'Lido', {
    desktop: '#0a6a80', paper: '#fdfcf2', ink: '#12323d', dim: '#7da0a6', activity: '#f0592a', selection: '#0f6f8a',
    ...own('#c4420f', ['#1b5fa8', '#0c7a72', '#a8590a'], ['#0f6f8a', '#0c7a72', '#a8590a', '#c4420f', '#1b5fa8', '#4b7313', '#bd2f58']),
  }),
  palette('midnight-snack', 'Midnight Snack', {
    desktop: '#0b0f14', paper: '#1b232c', ink: '#f3ead7', dim: '#7d8790', activity: '#ffd166', selection: '#f4978e',
    ...own('#f4978e', ['#7cc6e8', '#a7d8a0', '#ffd166'], ['#7cc6e8', '#a7d8a0', '#d7b4f3', '#ffd166', '#8fb8ff', '#8ddbc4', '#f4978e']),
  }),
];

/** What the shared palettes with more than one colour in them do with ECHOLALIA's own roles. The others stay as they are: that is the point of them. */
const TINTS: Record<string, Colors> = {
  dark: own('#e3b65c', ['#7fa7d1', '#a9b77c', '#e3b65c'], ['#7fa7d1', '#a9b77c', '#c79bc0', '#e3b65c', '#8fb5c9', '#9fbf9a', '#d98a6f']),
  c64: own('#eeee77', ['#9ae29b', '#b0a8f5', '#eeee77'], ['#84c5cc', '#b0a8f5', '#e3a3dc', '#eeee77', '#9ad2e0', '#9ae29b', '#f0a8a0']),
  'pink-noise': own('#ff5aa9', ['#c79bff', '#ff8cc6', '#ffd1e6'], ['#ff8cc6', '#ff5aa9', '#ffb3a7', '#ff8cc6', '#c79bff', '#ffb3a7', '#ff5aa9']),
  rave: own('#ff4fdd', ['#5b9dff', '#3ff3ff', '#ff4fdd'], ['#3ff3ff', '#ff4fdd', '#c6ff3d', '#ffb13d', '#5b9dff', '#c6ff3d', '#ff4fdd']),
  paper: own('#a83b19', ['#2f5d7c', '#5b5a2a', '#a83b19'], ['#2f5d7c', '#a83b19', '#6b4a7c', '#8a5410', '#2f5d7c', '#4f6428', '#9c2f3f']),
};

export const PALETTES: PaletteConfig = {
  app: 'echolalia',
  roles: [
    ...SHARED_ROLES,
    { id: 'fragment', label: 'Fragment', help: 'the selected fragment', css: '--fragment', contrast: 3, from: 'selection' },
    { id: 'low', label: 'Low notes', help: 'repetitions an octave down', css: '--low', contrast: 3, from: 'echo' },
    { id: 'echo', label: 'Same note', help: 'repetitions at the original pitch; the others are mixed from this and the low or high colour', css: '--echo', contrast: 3, from: 'ink' },
    { id: 'high', label: 'High notes', help: 'repetitions an octave up', css: '--high', contrast: 3, from: 'echo' },
    ...WINDOW_ROLES,
  ],
  builtIns: [...COLOURFUL, ...SHARED_PRESETS.map((p) => ({ ...p, colors: { ...p.colors, ...TINTS[p.id] } }))],
  accept: ['breakery-palette', 'emmm-palette', 'downbeat-palette'],
  extraCss: () => `@keyframes mrefuse{0%,49%{filter:none;${SWAP_INK_PAPER}}50%,100%{filter:none}}\n`,
};

/** One ink for everything: such a palette keeps the 1-bit look, white title bars and dithers. */
export const isMono = (c: Colors): boolean => WINDOW_ROLES.every((r) => c[r.id] === c.ink);
