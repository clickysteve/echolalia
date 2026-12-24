/** Colours on the page: applying a palette, and the window to change one in. Cosmetic only. */
import { applyPalette, completeColors, paletteEditor, PaletteLibrary, type Colors } from '@slopfactory/core/palette';
import { isMono, PALETTES } from './palettes';
import { MWindow } from './widgets';

function apply(colors: Colors): void {
  applyPalette(PALETTES, colors);
  document.documentElement.toggleAttribute('data-mono', isMono(completeColors(PALETTES, colors)));
}

export class Palettes {
  readonly lib = new PaletteLibrary(PALETTES);
  onChange: () => void = () => {};
  private window: { toggle(): void; refresh(): void; close(): void } | null = null;

  constructor() {
    apply(this.lib.selected.colors);
  }

  /** The colours to show a palette by, in a menu. */
  chips(id: string): string[] {
    const c = this.lib.find(id)?.colors ?? {};
    return [c.paper, c.ink, c.word, c.cascade, c.pitch, c.shape].map((v) => v ?? '#000000');
  }

  select(id: string): void {
    apply(this.lib.select(id).colors);
    this.window?.refresh();
    this.onChange();
  }

  /** The one after this one, round and round. Returns its name. */
  next(): string {
    const all = this.lib.all();
    const i = all.findIndex((p) => p.id === this.lib.selectedId);
    const p = all[(i + 1) % all.length]!;
    this.select(p.id);
    return p.name;
  }

  close(): void {
    this.window?.close();
  }
  customise(screen: HTMLElement): void {
    this.window ??= this.build(screen);
    this.window.toggle();
  }

  private build(screen: HTMLElement): { toggle(): void; refresh(): void; close(): void } {
    const holder = document.createElement('div');
    const ed = paletteEditor(holder, this.lib, {
      apply: (c) => {
        apply(c);
        this.onChange();
      },
    });
    const win = new MWindow(screen, { title: 'COLOURS', x: 290, y: 40, w: ed.width + 4, h: ed.height + 22, closable: true });
    win.body.appendChild(holder);
    win.close();
    return {
      refresh: () => ed.refresh(),
      close: () => win.close(),
      toggle: () => {
        if (win.open) return win.close();
        ed.refresh();
        ed.reset();
        win.show();
      },
    };
  }
}
