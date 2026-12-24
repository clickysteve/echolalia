/** What the App needs from whatever plays and renders for it: the browser, or the plugin's host. */
import type { Audio, EchoParams, Fragment, Loop, Program } from '../engine';
import type { ExportWhat, RenderReply } from './protocol';
import type { BitDepth } from './wav';

export interface PlaybackSide {
  readonly playing: boolean;
  readonly position: number;
  readonly level: number;
  /** plugin only: where the cascade that sounds on the track is, or -1 */
  readonly sounding?: number;
  gain: number;
  setSource(a: Audio): void;
  play(program: Program, from: number, loop: Loop | null): Promise<void>;
  update(program: Program, loop: Loop | null): void;
  setLoop(loop: Loop | null): void;
  stop(): void;
}

export interface RenderSide {
  /** a newer picture and sound are on the way */
  readonly busy: boolean;
  setSource(a: Audio): void;
  /** Answered by `RenderReply`s; only the newest request matters. */
  render(selection: Fragment, params: EchoParams): void;
  export(selection: Fragment, params: EchoParams, what: ExportWhat, bits: BitDepth, trim: boolean, bars: boolean): Promise<{ bytes: Uint8Array; seconds: number }>;
  /** of the recording, or null when none is to be heard */
  tempo(): Promise<number | null>;
}

/** Both, joined to the App's callbacks. */
export type Sides = (onPlayback: () => void, onRender: (r: RenderReply) => void, onError: (message: string) => void) => { live: PlaybackSide; renderer: RenderSide };
