/**
 * The engine itself is C++ (../../engine), the same code the plugin is made of, here as
 * WebAssembly. This file starts it and moves numbers and audio in and out; the files next to it
 * give each part its types. Works in a page, a worker, an AudioWorklet and Node.
 */
import { CHARACTER_IDS, DIVISIONS, ENUMS, KEYS, MAX_REPEATS, SCALES, type EchoParams } from './params';

type Pointer = number;
type Fn = (...args: number[]) => number;
type Exports = Record<string, Fn> & { memory: WebAssembly.Memory };

let exports: Exports | null = null;

/** Every module of `engine/` needs this first. Compiles without waiting: not for a page (see `boot`). */
export function bootSync(code: BufferSource | WebAssembly.Module): void {
  const module = code instanceof WebAssembly.Module ? code : new WebAssembly.Module(code);
  const instance = new WebAssembly.Instance(module, { env: { emscripten_notify_memory_growth: () => {} } });
  const e = instance.exports as unknown as Exports;
  e._initialize?.();
  exports = e;
}
/** The same, for a page. */
export async function boot(code: BufferSource): Promise<void> {
  bootSync(await WebAssembly.compile(code));
}

export function engine(): Record<string, Fn> {
  if (!exports) throw new Error('the engine has not been started');
  return exports;
}

/** Views are made anew each time: the memory moves when it grows. */
const buffer = (): ArrayBuffer => (engine(), exports!.memory.buffer);
export const floats = (at: Pointer, n: number): Float32Array<ArrayBuffer> => new Float32Array(buffer(), at, n);
export const doubles = (at: Pointer, n: number): Float64Array => new Float64Array(buffer(), at, n);
export const ints = (at: Pointer, n: number): Int32Array => new Int32Array(buffer(), at, n);

/** Memory for the length of one call. */
export class Scratch {
  private held: Pointer[] = [];
  bytes(n: number): Pointer {
    const at = engine().alloc!(Math.max(8, n));
    this.held.push(at);
    return at;
  }
  doubles(n: number, from?: ArrayLike<number>): Pointer {
    const at = this.bytes(n * 8);
    if (from) doubles(at, n).set(from);
    return at;
  }
  floats(n: number, from?: ArrayLike<number>): Pointer {
    const at = this.bytes(n * 4);
    if (from) floats(at, n).set(from);
    return at;
  }
  ints(n: number, from?: ArrayLike<number>): Pointer {
    const at = this.bytes(n * 4);
    if (from) ints(at, n).set(from);
    return at;
  }
  params(p: EchoParams): Pointer {
    return this.doubles(PARAM_IDS.length + MAX_REPEATS, encodeParams(p));
  }
  free(): void {
    for (const at of this.held) engine().release!(at);
    this.held = [];
  }
}
export function scratch<T>(use: (s: Scratch) => T): T {
  const s = new Scratch();
  try {
    return use(s);
  } finally {
    s.free();
  }
}

/** Frees the engine's side of an object that was forgotten without `free()`. */
export const forgotten = typeof FinalizationRegistry === 'undefined' ? null : new FinalizationRegistry<() => void>((free) => free());

/** In the engine's order (kParams). A named value travels as its place in the list. */
export const PARAM_IDS = [
  'repeats', 'sync', 'bpm', 'division', 'ms', 'rush', 'anchor', 'pattern', 'interval', 'scale', 'key', 'mode', 'method', 'formant', 'decay', 'spread', 'spreadShape', 'attack', 'release', 'tails', 'reverse', 'mix', 'original', 'character',
] as const satisfies readonly (keyof EchoParams)[];

export const CHOICES: Partial<Record<keyof EchoParams, readonly string[]>> = { ...ENUMS, key: KEYS, division: Object.keys(DIVISIONS), scale: Object.keys(SCALES), character: CHARACTER_IDS };

export function encodeParams(p: EchoParams): number[] {
  const values = PARAM_IDS.map((id) => {
    const v = p[id];
    // an unknown CHARACTER is a clean one
    return typeof v === 'string' ? Math.max(0, CHOICES[id]!.indexOf(v)) : Number(v);
  });
  return [...values, ...Array.from({ length: MAX_REPEATS }, (_, i) => p.custom[i] ?? 0)];
}

/** The engine's own table of settings (for the test that holds the two together). */
export function paramTable(): { id: string; kind: string; min: number; max: number; def: number; unit: string; choices: string }[] {
  const at = engine().paramTable!();
  const all = new Uint8Array(buffer(), at);
  let s = '';
  for (let i = 0; all[i]; i++) s += String.fromCharCode(all[i]!);
  return JSON.parse(s);
}
