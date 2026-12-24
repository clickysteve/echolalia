/** Renders the cascade off the main thread, keeping the re-pitched fragments between requests. */
import { bootSync, clampFragment, findKey, findTempo, FragmentVoices, renderCascade, renderProgram, type Audio, type EchoParams, type Fragment, type Key, type Rendered } from '../engine';
import { renderBars } from './bars';
import type { FromWorker, ToWorker } from './protocol';
import { soundStart } from './trim';
import { encodeWav } from './wav';

let source: Audio | null = null;
let voices: FragmentVoices | null = null;
/** the key of the recording, once it has been needed */
let song: Key | null | undefined;

const send = (m: FromWorker, transfer: Transferable[] = []): void => (self as unknown as Worker).postMessage(m, transfer);

function forget(): void {
  voices?.free();
  voices = null;
}

function render(selection: Fragment, params: EchoParams): Rendered {
  if (!source) throw new Error('nothing is loaded');
  const f = clampFragment(selection, source.channels[0]!.length, source.sampleRate);
  if (voices?.fragment.start !== f.start || voices.fragment.end !== f.end) {
    forget();
    voices = new FragmentVoices(source, f);
  }
  if (song === undefined) song = findKey(source);
  return renderCascade(source, f, params, voices!, song);
}

self.onmessage = async (e: MessageEvent<ToWorker>): Promise<void> => {
  const m = e.data;
  if (m.type === 'engine') return bootSync(m.bytes);
  if (m.type === 'source') {
    source = { channels: m.channels, sampleRate: m.sampleRate };
    forget();
    song = undefined;
    return;
  }
  try {
    if (m.type === 'tempo') {
      send({ type: 'tempo', id: m.id, bpm: source && findTempo(source) });
      return;
    }
    const { plan, program, method, tuning, shapes } = render(m.selection, m.params);
    if (m.type === 'export') {
      const alone = m.what !== 'mix';
      // a loop of bars needs a tempo, and in place is about the recording's own time
      if (m.bars && m.what !== 'stem' && m.params.sync) {
        const loop = renderBars(program, source!.channels, plan, m.params, alone);
        const bytes = await encodeWav(loop, source!.sampleRate, m.bits);
        send({ type: 'exported', id: m.id, bytes, seconds: loop[0].length / plan.sampleRate }, [bytes.buffer as ArrayBuffer]);
        return;
      }
      // the repetitions alone begin with the first one, and end when the last has died away
      const [from, to] = m.what === 'cascade' ? [plan.wetStart, plan.wetEnd] : [0, plan.total];
      const rendered = renderProgram(alone ? { ...program, dryGain: 0, wetGain: 1 } : program, source!.channels, undefined, from, to);
      // in place is about lining up, so its silence stays
      const skip = m.trim && m.what !== 'stem' ? soundStart(rendered, 0, to - from, plan.sampleRate) : 0;
      const bytes = await encodeWav(rendered.map((c) => c.subarray(skip)), source!.sampleRate, m.bits);
      send({ type: 'exported', id: m.id, bytes, seconds: (to - from - skip) / plan.sampleRate }, [bytes.buffer as ArrayBuffer]);
      return;
    }
    send({ type: 'rendered', id: m.id, plan, program, method, tuning, shapes }, [program.wet[0].buffer as ArrayBuffer, program.wet[1].buffer as ArrayBuffer]);
  } catch (err) {
    send({ type: 'failed', id: m.id, message: err instanceof Error ? err.message : String(err) });
  }
};
