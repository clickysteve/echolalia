/**
 * What survives a reload: the recording (its original bytes, in Slop Factory Core's sample
 * storage), the selection, the settings and your presets. All of it stays in this browser.
 */
import { IndexedDbSampleStore, sampleFromBytes } from '@slopfactory/core/storage';
import { migrateMelody, presetParams, repairParams, type EchoParams, type Fragment, type PresetParams } from '../engine';

const SESSION = 'echolalia.session';
const PRESETS = 'echolalia.presets';
/** 2: STEP counts notes of the scale. Saved with every set of settings; the first version saved none. */
const VERSION = 2;

export interface Session {
  /** sample id in the store, or null for the demo */
  source: string | null;
  name: string;
  selection: Fragment;
  params: EchoParams;
  presetId: string | null;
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
const settings = (saved: { v?: unknown; params?: unknown }): EchoParams => {
  const p = repairParams(saved.params);
  return typeof saved.v === 'number' && saved.v >= VERSION ? p : migrateMelody(p);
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
  const s = read(SESSION) as Partial<Session> | null;
  if (!s || typeof s !== 'object' || !s.selection || !Number.isFinite(s.selection.start) || !Number.isFinite(s.selection.end)) return null;
  return { source: typeof s.source === 'string' ? s.source : null, name: String(s.name ?? ''), selection: { start: s.selection.start, end: s.selection.end }, params: settings(s), presetId: typeof s.presetId === 'string' ? s.presetId : null };
}
export const saveSession = (s: Session): boolean => write(SESSION, { v: VERSION, ...s });

export function userPresets(): UserPreset[] {
  const list = read(PRESETS);
  if (!Array.isArray(list)) return [];
  return list.filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string').map((p) => ({ id: p.id, name: p.name, params: presetParams(settings(p)) }));
}
export const saveUserPresets = (list: readonly UserPreset[]): boolean => write(PRESETS, list.map((p) => ({ v: VERSION, ...p })));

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
