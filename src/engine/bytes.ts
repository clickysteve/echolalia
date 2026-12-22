/** The compiled engine, carried inside the script: nothing more to fetch, on a page or in a plugin. */
import url from './echolalia.wasm?inline';

let bytes: Uint8Array<ArrayBuffer> | null = null;
export function engineBytes(): Uint8Array<ArrayBuffer> {
  return (bytes ??= Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (c) => c.charCodeAt(0)));
}
