/**
 * Where do the words end? Finds sung or spoken syllables and offers the held vowel at the end of
 * each as a fragment, so a cascade is one click away. A suggestion, never a constraint.
 */
import type { Fragment } from './schedule';
import type { Audio } from './voice';

const HOP = 0.01;
/** longest suggested fragment */
const TAIL = 0.24;
const SHORTEST = 0.07;

export function findEndings(audio: Audio): Fragment[] {
  const { sampleRate, channels } = audio;
  const hop = Math.max(1, Math.round(HOP * sampleRate));
  const count = Math.floor(channels[0]!.length / hop);
  const db = new Float32Array(count);
  const vowel = new Uint8Array(count);
  for (let f = 0; f < count; f++) {
    let e = 0;
    let crossings = 0;
    let last = 0;
    for (let i = f * hop; i < (f + 1) * hop; i++) {
      let v = 0;
      for (const c of channels) v += c[i]!;
      e += v * v;
      if (v * last < 0) crossings++;
      last = v;
    }
    db[f] = 10 * Math.log10(e / hop + 1e-12);
    // mostly crossing zero at consonant rates: an s or a t, not a vowel
    vowel[f] = (crossings / hop) * sampleRate < 5500 ? 1 : 0;
  }
  if (!count) return [];
  const sorted = Float32Array.from(db).sort();
  const loud = sorted[Math.floor(count * 0.97)]!;
  const floor = sorted[Math.floor(count * 0.05)]!;
  if (loud < -65) return [];
  const gate = Math.max(loud - 30, Math.min(floor + 8, loud - 12));

  const out: Fragment[] = [];
  const syllable = (a: number, b: number): void => {
    let peak = -Infinity;
    for (let f = a; f < b; f++) peak = Math.max(peak, db[f]!);
    let end = b;
    while (end > a && db[end - 1]! < peak - 14) end--;
    // back from the end while it still belongs to the same held sound
    let start = end;
    while (start > a && end - start < TAIL / HOP && db[start - 1]! > peak - 14) start--;
    if ((end - start) * HOP < SHORTEST) return;
    // when the tail reaches the syllable's start, leave its attack (the consonant) out
    if (start === a) start += Math.min(3, Math.floor((end - start) / 4));
    out.push({ start: start * hop, end: end * hop });
  };
  const DIP = 7;
  let a = -1;
  let peak = -Infinity;
  let low = 0;
  for (let f = 0; f <= count; f++) {
    const on = f < count && db[f]! > gate && vowel[f] === 1;
    if (!on) {
      if (a >= 0) syllable(a, f);
      a = -1;
      continue;
    }
    if (a < 0) {
      a = f;
      peak = db[f]!;
      low = f;
      continue;
    }
    if (db[f]! < db[low]!) low = f;
    // risen again well above a dip that was well below the peak: a new syllable began at the dip
    if (db[f]! > db[low]! + DIP && peak > db[low]! + DIP) {
      syllable(a, low);
      a = low;
      peak = db[f]!;
      low = f;
    } else if (db[f]! > peak) {
      peak = db[f]!;
      low = f;
    }
  }
  return out;
}
