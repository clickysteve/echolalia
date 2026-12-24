/**
 * The page's side of the render worker. Only the newest settings matter: while one render runs,
 * later requests replace each other, so a dragged slider never builds up a queue.
 */
import type { EchoParams, Fragment } from '../engine';
import { engineBytes } from '../engine/bytes';
import type { Audio } from '../engine/voice';
import type { ExportWhat, FromWorker, RenderReply, ToWorker } from './protocol';
import type { RenderSide } from './sides';
import type { BitDepth } from './wav';

export class Renderer implements RenderSide {
  private worker = new Worker(new URL('./render.worker.ts', import.meta.url), { type: 'module' });
  private seq = 0;
  /** results of requests made before the current source are dropped */
  private epoch = 0;
  busy = false;
  private next: { selection: Fragment; params: EchoParams } | null = null;
  /** questions with one answer: exports and the tempo */
  private jobs = new Map<number, { resolve: (r: FromWorker) => void; reject: (e: Error) => void }>();

  constructor(
    private onRender: (r: RenderReply) => void,
    private onError: (message: string) => void,
  ) {
    this.send({ type: 'engine', bytes: engineBytes() });
    this.worker.onmessage = (e: MessageEvent<FromWorker>) => this.receive(e.data);
    this.worker.onerror = (e) => {
      this.busy = false;
      this.onError(e.message || 'the renderer stopped');
    };
  }

  private send(m: ToWorker): void {
    this.worker.postMessage(m);
  }

  setSource(a: Audio): void {
    this.epoch = this.seq + 1;
    this.next = null;
    this.send({ type: 'source', channels: a.channels, sampleRate: a.sampleRate });
  }

  render(selection: Fragment, params: EchoParams): void {
    if (this.busy) {
      this.next = { selection, params };
      return;
    }
    this.busy = true;
    this.send({ type: 'render', id: ++this.seq, selection, params });
  }

  export(selection: Fragment, params: EchoParams, what: ExportWhat, bits: BitDepth, trim: boolean, bars: boolean): Promise<{ bytes: Uint8Array; seconds: number }> {
    return this.ask((id) => ({ type: 'export', id, selection, params, what, bits, trim, bars })) as Promise<FromWorker & { type: 'exported' }>;
  }

  async tempo(): Promise<number | null> {
    return ((await this.ask((id) => ({ type: 'tempo', id }))) as FromWorker & { type: 'tempo' }).bpm;
  }

  private ask(message: (id: number) => ToWorker): Promise<FromWorker> {
    return new Promise((resolve, reject) => {
      const id = ++this.seq;
      this.jobs.set(id, { resolve, reject });
      this.send(message(id));
    });
  }

  private receive(m: FromWorker): void {
    const job = this.jobs.get(m.id);
    if (job) {
      this.jobs.delete(m.id);
      if (m.type === 'failed') job.reject(new Error(m.message));
      else job.resolve(m);
      return;
    }
    this.busy = false;
    const next = this.next;
    this.next = null;
    if (next) this.render(next.selection, next.params);
    if (m.id < this.epoch) return;
    if (m.type === 'rendered') this.onRender(m);
    else if (m.type === 'failed') this.onError(m.message);
  }
}
