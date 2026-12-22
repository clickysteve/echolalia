/** One hash over everything that the compiled engine is made of. */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';

export function sourceHash() {
  const h = createHash('sha256');
  const files = [...readdirSync(new URL('./src/', import.meta.url)).map((f) => `src/${f}`), 'wasm/api.cpp', 'build-wasm.sh'].sort();
  for (const f of files) h.update(f).update(readFileSync(new URL(f, import.meta.url), 'utf8').replaceAll('\r\n', '\n'));
  return h.digest('hex');
}
if (process.argv[1]?.endsWith('source-hash.mjs')) console.log(sourceHash());
