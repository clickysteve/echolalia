/** Messages between the page, the render worker and the playback worklet. */
import type { EchoParams, Fragment, Loop, Plan, Program, Resolved, Tuning } from '../engine';
import type { BitDepth } from './wav';

/** everything; the repetitions, from the first one; the repetitions with the silence before them */
export type ExportWhat = 'mix' | 'cascade' | 'stem';

export type ToWorker =
  | { type: 'engine'; bytes: Uint8Array<ArrayBuffer> }
  | { type: 'source'; channels: Float32Array[]; sampleRate: number }
  | { type: 'render'; id: number; selection: Fragment; params: EchoParams }
  | { type: 'export'; id: number; selection: Fragment; params: EchoParams; what: ExportWhat; bits: BitDepth; trim: boolean; bars: boolean }
  | { type: 'tempo'; id: number };

export interface RenderReply {
  type: 'rendered';
  id: number;
  plan: Plan;
  program: Program;
  method: Resolved;
  tuning: Tuning;
  /** each repetition's outline (peaks, 0..1 of the fragment's own peak), then the fragment's */
  shapes: Float32Array[];
}
export type FromWorker = RenderReply | { type: 'exported'; id: number; bytes: Uint8Array; seconds: number } | { type: 'tempo'; id: number; bpm: number | null } | { type: 'failed'; id: number; message: string };

export type ToPlayer =
  | { type: 'source'; channels: Float32Array[] }
  | { type: 'play'; program: Program; from: number; loop: Loop | null }
  | { type: 'update'; program: Program; loop: Loop | null }
  | { type: 'loop'; loop: Loop | null }
  | { type: 'stop' };

/** where playback is, about 60 times a second, and how loud */
export interface FromPlayer {
  position: number;
  playing: boolean;
  level: number;
}
