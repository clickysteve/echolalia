/** The factory's presets and yours: choosing, keeping and deleting them, whichever look lists them. */
import type { App, PresetRef } from '../app/app';
import { saveUserPresets, userPresets, type UserPreset } from '../app/session';
import { FACTORY_PRESETS, presetParams } from '../engine';
import { confirmDialog, promptDialog } from './dialogs';
import { esc } from './dom';

const isFactory = (p: PresetRef | null): boolean => FACTORY_PRESETS.some((f) => f.id === p?.id);

export class Presets {
  mine: UserPreset[] = userPresets();
  /** the list itself has changed */
  onList: () => void = () => {};

  constructor(
    private readonly screen: HTMLElement,
    private readonly app: App,
    private readonly onError: (message: string) => void,
  ) {}

  get all(): PresetRef[] {
    return [...FACTORY_PRESETS, ...this.mine];
  }
  find(id: string | null): PresetRef | null {
    return this.all.find((p) => p.id === id) ?? null;
  }

  step(dir: number): void {
    const { all } = this;
    const i = all.findIndex((p) => p.id === this.app.preset?.id);
    const next = all[Math.max(0, Math.min(all.length - 1, i + dir))];
    if (next && next.id !== this.app.preset?.id) this.app.usePreset(next);
  }

  /** Have the settings moved away from the preset they came from? */
  get edited(): boolean {
    const { preset, params } = this.app;
    return !!preset && JSON.stringify(presetParams(params)) !== JSON.stringify(preset.params);
  }
  /** Is the one in use yours to delete? */
  get removable(): boolean {
    return !!this.app.preset && !isFactory(this.app.preset);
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

  async remove(): Promise<void> {
    const { preset } = this.app;
    if (!preset || !this.removable || !(await confirmDialog(this.screen, `Delete your preset “${esc(preset.name)}”?`, 'Delete'))) return;
    this.app.preset = null;
    this.keep(this.mine.filter((p) => p.id !== preset.id));
    this.app.onChange('preset');
  }

  private keep(list: UserPreset[]): void {
    this.mine = list;
    if (!saveUserPresets(list)) this.onError('This browser would not store the preset. It lasts until you close the page.');
    this.onList();
  }
}
