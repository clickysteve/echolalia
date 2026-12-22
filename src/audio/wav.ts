/**
 * WAV files. 16-bit is Slop Factory Core's encoder; Core has no public 24-bit one, so that is here.
 */
import { encodeWav16 } from '@slopfactory/core/export';

export type BitDepth = 16 | 24;

export function encodeWav24(channels: readonly Float32Array[], sampleRate: number): Uint8Array {
  const ch = channels.length;
  const n = channels[0]!.length;
  const bytes = n * ch * 3;
  const out = new Uint8Array(44 + bytes + (bytes & 1));
  const dv = new DataView(out.buffer);
  const tag = (at: number, s: string) => [...s].forEach((c, i) => (out[at + i] = c.charCodeAt(0)));
  tag(0, 'RIFF');
  dv.setUint32(4, out.length - 8, true);
  tag(8, 'WAVEfmt ');
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, ch, true);
  dv.setUint32(24, sampleRate, true);
  dv.setUint32(28, sampleRate * ch * 3, true);
  dv.setUint16(32, ch * 3, true);
  dv.setUint16(34, 24, true);
  tag(36, 'data');
  dv.setUint32(40, bytes, true);
  let at = 44;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < ch; c++) {
      const v = Math.round(Math.max(-1, Math.min(1, channels[c]![i]!)) * 0x7fffff);
      out[at++] = v & 255;
      out[at++] = (v >> 8) & 255;
      out[at++] = (v >> 16) & 255;
    }
  }
  return out;
}

export const encodeWav = async (channels: Float32Array[], sampleRate: number, bits: BitDepth): Promise<Uint8Array> => (bits === 16 ? encodeWav16(channels, sampleRate) : encodeWav24(channels, sampleRate));
