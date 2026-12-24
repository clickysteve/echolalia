/**
 * What survives a reload: the recording (its original bytes, in Slop Factory Core's sample
 * storage), the selection, the settings and your presets. All of it stays in this browser.
 */
import { IndexedDbSampleStore, sampleFromBytes } from '@slopfactory/core/storage';
import { LISTEN, type Listen } from './app';
import { presetParams, repairParams, type EchoParams, type Fragment, type PresetParams } from '../engine';

const SESSION = 'echolalia.session';
const PRESETS = 'echolalia.presets';

export interface Session {
  /** sample id in the store, or null for the demo */
  source: string | null;
  name: string;
  selection: Fragment;
  params: EchoParams;
  presetId: string | null;
  listen: Listen;
  trim: boolean;
}

export interface UserPreset {
  id: string;
  name: string;
  params: PresetParams;
}

const read = (key: string): unknown => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
};
const write = (key: string, value: unknown): boolean => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
};

export function loadSession(): Session | null {
  // (older sessions and presets keep the notes they had: `key: 'sung'` and `stepIn: 'semitones'` below)
  const s = read(SESSION) as Partial<Session> | null;
  if (!s || typeof s !== 'object' || !s.selection || !Number.isFinite(s.selection.start) || !Number.isFinite(s.selection.end)) return null;
  return { source: typeof s.source === 'string' ? s.source : null, name: String(s.name ?? ''), selection: { start: s.selection.start, end: s.selection.end }, params: repairParams({ key: 'sung', stepIn: 'semitones', ...s.params }), presetId: typeof s.presetId === 'string' ? s.presetId : null, listen: LISTEN.includes(s.listen as Listen) ? (s.listen as Listen) : 'words', trim: s.trim === true };
}
export const saveSession = (s: Session): boolean => write(SESSION, s);

export function userPresets(): UserPreset[] {
  const list = read(PRESETS);
  if (!Array.isArray(list)) return [];
  return list.filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string').map((p) => ({ id: p.id, name: p.name, params: presetParams(repairParams({ stepIn: 'semitones', ...p.params })) }));
}
export const saveUserPresets = (list: readonly UserPreset[]): boolean => write(PRESETS, list);

const store = new IndexedDbSampleStore('echolalia');

/** Keep this recording for next time, in place of the last one. Returns its id. */
export async function keepSource(bytes: ArrayBuffer, name: string): Promise<string> {
  const s = await sampleFromBytes(bytes, name);
  for (const old of await store.list()) if (old.id !== s.id) await store.delete(old.id);
  await store.put(s);
  return s.id;
}

export async function storedSource(id: string): Promise<{ bytes: ArrayBuffer; name: string } | null> {
  const s = await store.get(id);
  return s ? { bytes: s.bytes, name: s.name } : null;
}
