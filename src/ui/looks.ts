/** Every look there is, and which one you chose. */
import { classic } from './classic';
import type { Look } from './look';
import { gob } from './soft/gob';
import { throat } from './soft/throat';
import { tongue } from './soft/tongue';

const KEY = 'echolalia.look';

/** The first is the one a new visitor meets. */
export const LOOKS: readonly Look[] = [tongue, gob, throat, classic];

export function chosenLook(): Look {
  let id: string | null = null;
  try {
    id = localStorage.getItem(KEY);
  } catch {
    /* no storage: the first one */
  }
  return LOOKS.find((l) => l.id === id) ?? LOOKS[0]!;
}
export function keepLook(look: Look): boolean {
  try {
    localStorage.setItem(KEY, look.id);
    return true;
  } catch {
    return false;
  }
}
