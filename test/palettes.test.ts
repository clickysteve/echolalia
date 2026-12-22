import { contrast, contrastWarnings, completeColors } from '@slopfactory/core/palette';
import { describe, expect, it } from 'vitest';
import { isMono, PALETTES, WINDOW_ROLES } from '../src/ui/palettes';

describe('palettes', () => {
  it('every built-in palette is readable', () => {
    for (const p of PALETTES.builtIns) {
      const c = completeColors(PALETTES, p.colors);
      expect(contrastWarnings(PALETTES, c).map((w) => `${p.name}: ${w.role} ${w.ratio.toFixed(2)}`)).toEqual([]);
      expect(contrast(c.selection!, c.paper!), `${p.name} selection`).toBeGreaterThan(3);
    }
  });
  it('the default has many colours, Atari has one', () => {
    const first = PALETTES.builtIns[0]!.colors;
    expect(new Set(WINDOW_ROLES.map((r) => first[r.id])).size).toBe(WINDOW_ROLES.length);
    const atari = PALETTES.builtIns.find((p) => p.id === 'classic')!;
    expect(isMono(completeColors(PALETTES, atari.colors))).toBe(true);
    expect(isMono(completeColors(PALETTES, first))).toBe(false);
    expect(new Set(PALETTES.builtIns.map((p) => p.id)).size).toBe(PALETTES.builtIns.length);
  });
});
