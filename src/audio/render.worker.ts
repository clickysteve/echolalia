/** Renders the cascade off the main thread, keeping the re-pitched fragments between requests. */
import { envelopeAt, FragmentVoices, renderCascade, renderProgram, type Audio, type EchoParams, type Fragment, type Rendered } from '../engine';
import { applyCharacter } from './character';
import type { FromWorker, ToWorker } from './protocol';
import { encodeWav } from './wav';

const SHAPE_BINS = 64;
let source: Audio | null = null;
let voices: FragmentVoices | null = null;

const send = (m: FromWorker, transfer: Transferable[] = []): void => (self as unknown as Worker).postMessage(m, transfer);

function render(selection: Fragment, params: EchoParams): Rendered {
  if (!source) throw new Error('nothing is loaded');
  if (!voices || voices.fragment.start !== selection.start || voices.fragment.end !== selection.end) voices = new FragmentVoices(source, selection);
  return renderCascade(source, selection, params, voices, applyCharacter);
}

function outline(audio: readonly Float32Array[], length: number, gain: (i: number) => number): Float32Array {
  const out = new Float32Array(SHAPE_BINS);
  const n = Math.min(length, audio[0]!.length);
  const stride = Math.max(1, Math.floor(n / SHAPE_BINS / 40));
  for (let b = 0; b < SHAPE_BINS; b++) {
    const from = Math.floor((b * n) / SHAPE_BINS);
    const to = Math.floor(((b + 1) * n) / SHAPE_BINS);
    let p = 0;
    for (let i = from; i < to; i += stride) for (const c of audio) p = Math.max(p, Math.abs(c[i]!));
    out[b] = p * gain((from + to) >> 1);
  }
  return out;
}

self.onmessage = async (e: MessageEvent<ToWorker>): Promise<void> => {
  const m = e.data;
  if (m.type === 'source') {
    source = { channels: m.channels, sampleRate: m.sampleRate };
    voices = null;
    return;
  }
  try {
    const { plan, program, method } = render(m.selection, m.params);
    if (m.type === 'export') {
      const channels = renderProgram(m.what === 'cascade' ? { ...program, dryGain: 0, wetGain: 1 } : program, source!.channels);
      const bytes = await encodeWav(channels, source!.sampleRate, m.bits);
      send({ type: 'exported', id: m.id, bytes, seconds: plan.total / plan.sampleRate }, [bytes.buffer as ArrayBuffer]);
      return;
    }
    const sr = plan.sampleRate;
    const own = outline(source!.channels.map((c) => c.subarray(plan.fragment.start, plan.fragment.end)), plan.fragment.end - plan.fragment.start, () => 1);
    const top = Math.max(1e-6, ...own);
    const shapes = plan.reps.map((r) => {
      const n = r.length;
      return outline(voices!.pitched(r.semitones, r.reversed, m.params), n, (i) => envelopeAt(i, n, (m.params.attack / 1000) * sr, (m.params.release / 1000) * sr) / top);
    });
    shapes.push(own.map((v) => v / top));
    send({ type: 'rendered', id: m.id, plan, program, method, shapes }, [program.wet[0].buffer as ArrayBuffer, program.wet[1].buffer as ArrayBuffer]);
  } catch (err) {
    send({ type: 'failed', id: m.id, message: err instanceof Error ? err.message : String(err) });
  }
};
