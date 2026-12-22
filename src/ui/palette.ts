/** Colours: Slop Factory Core's palettes, with two roles of ECHOLALIA's own. Cosmetic only. */
import { applyPalette, paletteEditor, PaletteLibrary, SHARED_PRESETS, SHARED_ROLES, SWAP_INK_PAPER, type PaletteConfig } from '@slopfactory/core/palette';
import { MWindow } from './widgets';

const CONFIG: PaletteConfig = {
  app: 'echolalia',
  roles: [
    ...SHARED_ROLES,
    { id: 'fragment', label: 'Fragment', help: 'the selected fragment', css: '--fragment', contrast: 3, from: 'selection' },
    { id: 'echo', label: 'Repetitions', help: 'the repetitions in ECHO', css: '--echo', contrast: 3, from: 'ink' },
  ],
  builtIns: SHARED_PRESETS,
  accept: ['breakery-palette', 'emmm-palette', 'downbeat-palette'],
  extraCss: () => `@keyframes mrefuse{0%,49%{filter:none;${SWAP_INK_PAPER}}50%,100%{filter:none}}\n`,
};

export function installPalette(): PaletteLibrary {
  const lib = new PaletteLibrary(CONFIG);
  applyPalette(CONFIG, lib.selected.colors);
  return lib;
}

export function paletteWindow(screen: HTMLElement, lib: PaletteLibrary, onChange: () => void): { toggle(): void } {
  const holder = document.createElement('div');
  const ed = paletteEditor(holder, lib, {
    apply: (c) => {
      applyPalette(CONFIG, c);
      onChange();
    },
  });
  const win = new MWindow(screen, { title: 'PALETTE', x: 290, y: 60, w: ed.width + 4, h: ed.height + 22, closable: true });
  win.body.appendChild(holder);
  win.close();
  return {
    toggle: () => {
      if (win.open) return win.close();
      ed.refresh();
      ed.reset();
      win.show();
    },
  };
}
