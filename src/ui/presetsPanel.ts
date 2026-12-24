/** PRESETS: click one and it plays differently at once. Yours come after the factory's. */
import type { App } from '../app/app';
import { FACTORY_PRESETS } from '../engine';
import { el, setTip } from './dom';
import type { Presets } from './presets';
import { Button, MWindow } from './widgets';

/** what the list says at the right of a preset */
function tag(id: string): string {
  const factory = FACTORY_PRESETS.find((f) => f.id === id);
  return factory ? (factory.drums ? 'DRUMS' : '') : 'YOURS';
}

export class PresetsPanel {
  private readonly list: HTMLDivElement;
  private readonly remove: Button;
  private readonly win: MWindow;

  constructor(
    parent: HTMLElement,
    rect: [number, number, number, number],
    private app: App,
    private presets: Presets,
  ) {
    const [x, y, w, h] = rect;
    this.win = new MWindow(parent, { title: 'PRESETS', role: 'presets', x, y, w, h });
    this.list = el('div', 'presetlist', this.win.body, [5, 5, w - 12, h - 47]);
    this.list.tabIndex = 0;
    this.list.setAttribute('role', 'listbox');
    this.list.setAttribute('aria-label', 'Presets');
    this.list.addEventListener('keydown', (ev) => {
      const dir = ev.key === 'ArrowDown' ? 1 : ev.key === 'ArrowUp' ? -1 : 0;
      if (!dir || ev.metaKey || ev.ctrlKey) return;
      ev.preventDefault();
      ev.stopPropagation();
      presets.step(dir);
    });
    new Button(this.win.body, [5, h - 38, 108, 15], 'SAVE AS…', { tip: 'Keep the current settings as a preset of your own, in this browser. The tempo is not part of a preset.', cls: 'small', onPress: () => void presets.save() });
    this.remove = new Button(this.win.body, [113, h - 38, w - 120, 15], 'DELETE', { tip: 'Delete the selected preset of yours.', cls: 'small', onPress: () => void presets.remove() });
    presets.onList = () => this.build();
    this.build();
  }

  private build(): void {
    this.list.replaceChildren();
    for (const p of this.presets.all) {
      const row = el('div', 'row', this.list, undefined, p.name);
      row.dataset.id = p.id;
      row.setAttribute('role', 'option');
      const factory = FACTORY_PRESETS.find((f) => f.id === p.id);
      if (factory) setTip(row, factory.about);
      el('span', 'who', row, undefined, tag(p.id));
      row.addEventListener('click', () => this.app.usePreset(p));
    }
    this.update();
  }

  update(): void {
    const { preset } = this.app;
    const { edited } = this.presets;
    for (const row of this.list.children as Iterable<HTMLElement> & HTMLCollection) {
      const r = row as HTMLElement;
      const on = r.dataset.id === preset?.id;
      if (on && !r.classList.contains('sel')) r.scrollIntoView({ block: 'nearest' });
      r.classList.toggle('sel', on);
      r.setAttribute('aria-selected', String(on));
      r.lastElementChild!.textContent = on && edited ? 'CHANGED' : tag(r.dataset.id!);
    }
    this.remove.disabled = !this.presets.removable;
  }
}
