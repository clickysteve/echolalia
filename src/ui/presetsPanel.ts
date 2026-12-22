/** PRESETS: click one and it plays differently at once. Yours come after the factory's. */
import type { App, PresetRef } from '../app/app';
import { saveUserPresets, userPresets, type UserPreset } from '../app/session';
import { FACTORY_PRESETS, presetParams } from '../engine';
import { confirmDialog, promptDialog } from './dialogs';
import { el, esc, setTip } from './dom';
import { Button, MWindow } from './widgets';

const isFactory = (p: PresetRef | null): boolean => FACTORY_PRESETS.some((f) => f.id === p?.id);

/** what the list says at the right of a preset */
function tag(id: string): string {
  const factory = FACTORY_PRESETS.find((f) => f.id === id);
  return factory ? (factory.drums ? 'DRUMS' : '') : 'YOURS';
}

export class PresetsPanel {
  private mine: UserPreset[] = userPresets();
  private readonly list: HTMLDivElement;
  private readonly remove: Button;
  private readonly win: MWindow;

  constructor(
    private screen: HTMLElement,
    rect: [number, number, number, number],
    private app: App,
    private onError: (message: string) => void,
  ) {
    const [x, y, w, h] = rect;
    this.win = new MWindow(screen, { title: 'PRESETS', role: 'presets', x, y, w, h });
    this.list = el('div', 'presetlist', this.win.body, [5, 5, w - 12, h - 47]);
    this.list.tabIndex = 0;
    this.list.setAttribute('role', 'listbox');
    this.list.setAttribute('aria-label', 'Presets');
    this.list.addEventListener('keydown', (ev) => {
      const dir = ev.key === 'ArrowDown' ? 1 : ev.key === 'ArrowUp' ? -1 : 0;
      if (!dir || ev.metaKey || ev.ctrlKey) return;
      ev.preventDefault();
      ev.stopPropagation();
      this.step(dir);
    });
    const save = new Button(this.win.body, [5, h - 38, 108, 15], 'SAVE AS…', { tip: 'Keep the current settings as a preset of your own, in this browser. The tempo is not part of a preset.', cls: 'small', onPress: () => void this.save() });
    this.remove = new Button(this.win.body, [113, h - 38, w - 120, 15], 'DELETE', { tip: 'Delete the selected preset of yours.', cls: 'small', onPress: () => void this.del() });
    void save;
    this.build();
  }

  get all(): PresetRef[] {
    return [...FACTORY_PRESETS, ...this.mine];
  }
  find(id: string | null): PresetRef | null {
    return this.all.find((p) => p.id === id) ?? null;
  }

  private step(dir: number): void {
    const { all } = this;
    const i = all.findIndex((p) => p.id === this.app.preset?.id);
    const next = all[Math.max(0, Math.min(all.length - 1, i + dir))];
    if (next && next.id !== this.app.preset?.id) this.app.usePreset(next);
  }

  private build(): void {
    this.list.replaceChildren();
    for (const p of this.all) {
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

  /** Have the settings moved away from the preset they came from? */
  private get edited(): boolean {
    const { preset, params } = this.app;
    return !!preset && JSON.stringify(presetParams(params)) !== JSON.stringify(preset.params);
  }

  update(): void {
    const { preset } = this.app;
    const { edited } = this;
    for (const row of this.list.children as Iterable<HTMLElement> & HTMLCollection) {
      const r = row as HTMLElement;
      const on = r.dataset.id === preset?.id;
      if (on && !r.classList.contains('sel')) r.scrollIntoView({ block: 'nearest' });
      r.classList.toggle('sel', on);
      r.setAttribute('aria-selected', String(on));
      r.lastElementChild!.textContent = on && edited ? 'CHANGED' : tag(r.dataset.id!);
    }
    this.remove.disabled = !preset || isFactory(preset);
  }

  async save(): Promise<void> {
    const { preset } = this.app;
    const name = (await promptDialog(this.screen, 'Save these settings as:', preset ? (isFactory(preset) ? `${preset.name} 2` : preset.name) : 'My cascade', 'Save'))?.trim();
    if (!name) return;
    const same = this.mine.find((p) => p.name === name);
    if (same && !(await confirmDialog(this.screen, `Replace your preset “${esc(name)}”?`, 'Replace'))) return;
    const p: UserPreset = { id: same?.id ?? `user-${crypto.randomUUID()}`, name, params: presetParams(this.app.params) };
    this.keep(same ? this.mine.map((m) => (m === same ? p : m)) : [...this.mine, p]);
    this.app.preset = p;
    this.app.onChange('preset');
  }

  private async del(): Promise<void> {
    const { preset } = this.app;
    if (!preset || !(await confirmDialog(this.screen, `Delete your preset “${esc(preset.name)}”?`, 'Delete'))) return;
    this.app.preset = null;
    this.keep(this.mine.filter((p) => p.id !== preset.id));
    this.app.onChange('preset');
  }

  private keep(list: UserPreset[]): void {
    this.mine = list;
    if (!saveUserPresets(list)) this.onError('This browser would not store the preset. It lasts until you close the page.');
    this.build();
  }
}
