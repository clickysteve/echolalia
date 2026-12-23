/** The engine is C++ and the interface is TypeScript: here is what keeps the two in step. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { sourceHash } from '../engine/source-hash.mjs';
import { DEFAULT_PARAMS, NUMERIC, type NumericId } from '../src/engine';
import { CHOICES, LANES, PARAM_IDS, paramTable } from '../src/engine/wasm';

it('the compiled engine is the one in engine/', () => {
  const built = readFileSync(new URL('../src/engine/echolalia.wasm.source', import.meta.url), 'utf8').trim();
  expect(built, 'engine/ has changed: run npm run engine').toBe(sourceHash());
});

describe('the table of settings', () => {
  const table = paramTable();
  it('has the same settings in the same order', () => {
    expect(table.map((p) => p.id)).toEqual([...PARAM_IDS]);
    expect([...PARAM_IDS, ...LANES].sort()).toEqual(Object.keys(DEFAULT_PARAMS).sort());
  });
  it.each(table)('$id: same range, default and choices', ({ id, kind, min, max, def, unit, choices }) => {
    const own = DEFAULT_PARAMS[id as keyof typeof DEFAULT_PARAMS];
    if (kind === 'choice') {
      const names = choices.split('|');
      expect(CHOICES[id as keyof typeof CHOICES]).toEqual(names);
      expect([min, max]).toEqual([0, names.length - 1]);
      expect(own).toBe(names[def]);
    } else if (kind === 'toggle') expect(own).toBe(def === 1);
    else expect({ int: false, ...NUMERIC[id as NumericId] }).toEqual({ min, max, def, unit, int: kind === 'integer' });
  });
});
