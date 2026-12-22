/** Renders the cascade off the main thread, keeping the re-pitched fragments between requests. */
import { bootSync, clampFragment, FragmentVoices, renderCascade, renderProgram, type Audio, type EchoParams, type Fragment, type Rendered } from '../engine';
import type { FromWorker, ToWorker } from './protocol';
import { encodeWav } from './wav';

let source: Audio | null = null;
let voices: FragmentVoices | null = null;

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
  return renderCascade(source, f, params, voices!);
}

self.onmessage = async (e: MessageEvent<ToWorker>): Promise<void> => {
  const m = e.data;
  if (m.type === 'engine') return bootSync(m.bytes);
  if (m.type === 'source') {
    source = { channels: m.channels, sampleRate: m.sampleRate };
    forget();
    return;
  }
  try {
    const { plan, program, method, shapes } = render(m.selection, m.params);
    if (m.type === 'export') {
      const channels = renderProgram(m.what === 'cascade' ? { ...program, dryGain: 0, wetGain: 1 } : program, source!.channels);
      const bytes = await encodeWav(channels, source!.sampleRate, m.bits);
      send({ type: 'exported', id: m.id, bytes, seconds: plan.total / plan.sampleRate }, [bytes.buffer as ArrayBuffer]);
      return;
    }
    send({ type: 'rendered', id: m.id, plan, program, method, shapes }, [program.wet[0].buffer as ArrayBuffer, program.wet[1].buffer as ArrayBuffer]);
  } catch (err) {
    send({ type: 'failed', id: m.id, message: err instanceof Error ? err.message : String(err) });
  }
};
