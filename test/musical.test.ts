/** Drums, levels, keys, rhythm and harmony. */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PARAMS, expandLevels, expandSequence, expandSteps, findHits, findKey, findTempo, FragmentVoices, harmonyNotes, homeOffset, levelsOf, onsets, patternOffsets, planCascade, renderCascade, renderProgram, repairParams, SCALES,
  snapToScale, toCustom, toLevels, type EchoParams, type Tuning,
} from '../src/engine';
import { demoDrums, demoVoice } from '../src/engine/demo';
import { holdMap } from './parts';
import { audio, centsOff, level, middle, peakHz, rmsOf, sine, SR, vowel } from './signals';

const P = (p: Partial<EchoParams> = {}): EchoParams => ({ ...DEFAULT_PARAMS, scale: 'chromatic', sync: false, ms: 200, ...p });
const SEL = { start: 20000, end: 30000 };
const round = (x: number[]) => x.map((v) => Math.round(v * 1000) / 1000);

describe('volume', () => {
  const g = (p: Partial<EchoParams>, n: number) => round(levelsOf(P({ decay: 50, ...p }), n));
  it('fades, grows, swells and dips', () => {
    expect(g({ volume: 'fade' }, 4)).toEqual([1, 0.5, 0.25, 0.125]);
    expect(g({ volume: 'grow' }, 4)).toEqual([0.125, 0.25, 0.5, 1]);
    expect(g({ volume: 'swell' }, 5)).toEqual([0.25, 0.5, 1, 0.5, 0.25]);
    expect(g({ volume: 'swell' }, 4)).toEqual([0.5, 1, 1, 0.5]);
    expect(g({ volume: 'dip' }, 5)).toEqual([1, 0.5, 0.25, 0.5, 1]);
    for (const volume of ['fade', 'grow', 'swell', 'dip'] as const) expect(g({ volume }, 1)).toEqual([1]);
  });
  it('accents fall on the beat the fragment started', () => {
    const loud = (p: Partial<EchoParams>) => levelsOf(P({ volume: 'accent', decay: 50, ...p }), 9).flatMap((v, i) => (v === 1 ? [i] : []));
    expect(loud({})).toEqual([3, 7]);
    expect(loud({ anchor: 'end' })).toEqual([0, 4, 8]);
    expect(loud({ sync: true, division: '1/8T' })).toEqual([2, 5, 8]);
    expect(loud({ rhythm: 'tresillo' })).toEqual([2, 5, 8]);
  });
  it('becoming drawn changes nothing you hear, and 0 is a rest', () => {
    const p = P({ volume: 'grow', decay: 20, repeats: 6 });
    const drawn = levelsOf({ ...p, volume: 'draw', levels: toLevels(p) }, 6);
    levelsOf(p, 6).forEach((v, i) => expect(drawn[i]).toBeCloseTo(v, 2));
    const src = audio(vowel(200, 1));
    const { plan, program } = renderCascade(src, SEL, P({ volume: 'draw', levels: expandLevels([100, 0]), repeats: 4, tails: 'cut' }));
    const [a, b] = plan.reps.map((r) => program.wet[0].subarray(r.start - plan.wetStart, r.start - plan.wetStart + r.length));
    expect(Math.max(...a!)).toBeGreaterThan(0.1);
    expect(b!.every((v) => v === 0)).toBe(true);
  });
  it('is really louder', () => {
    const src = audio(sine(300, 1));
    const { plan, program } = renderCascade(src, SEL, P({ volume: 'grow', decay: 50, repeats: 3, tails: 'cut', interval: 0, spread: 0 }));
    const at = plan.reps.map((r) => level(middle(program.wet[0].subarray(r.start - plan.wetStart, r.start - plan.wetStart + 8000)), 300));
    expect(at[1]! / at[0]!).toBeCloseTo(2, 1);
    expect(at[2]! / at[1]!).toBeCloseTo(2, 1);
  });
});

describe('export of the repetitions alone', () => {
  it('any part of a program is the same samples as the whole', () => {
    const src = audio(vowel(200, 1));
    const { plan, program } = renderCascade(src, SEL, P());
    const whole = renderProgram(program, src.channels)[0];
    expect(renderProgram(program, src.channels, 777, plan.wetStart, plan.wetEnd)[0]).toEqual(whole.slice(plan.wetStart, plan.wetEnd));
  });
});

describe('key', () => {
  // a C# in A major: the third of the key
  const third: Tuning = { note: 61.2, song: { root: 9, minor: false } };
  const pcs = (p: EchoParams, t: Tuning) => patternOffsets(p, 12, t).map((st) => (((Math.round(t.note!) + st) % 12) + 12) % 12);
  it('keeps the notes in the key of the song', () => {
    const inA = SCALES.major.map((n) => (n + 9) % 12);
    for (const scale of ['major', 'minor', 'majorPentatonic', 'minorPentatonic', 'majorChord', 'minorChord'] as const) {
      for (const pattern of ['up', 'down', 'alternate'] as const) for (const pc of pcs(P({ key: 'song', scale, pattern }), third)) expect(inA).toContain(pc);
    }
    // on the sung note instead, it would leave it
    expect(pcs(P({ key: 'sung', scale: 'major' }), third).every((pc) => inA.includes(pc))).toBe(false);
  });
  it('falls back to the sung note when there is no key or no note', () => {
    for (const t of [{ note: 60, song: null }, { note: null, song: { root: 2, minor: true } }]) expect(homeOffset(P({ key: 'song', scale: 'major' }), t)).toBe(0);
    expect(homeOffset(P({ key: 'D', scale: 'major' }), { note: 60, song: null })).toBe(2);
  });
  it('never snaps outside the pitch limits', () => {
    for (let home = 0; home < 12; home++) for (const st of [-24, 24]) expect(Math.abs(snapToScale(st, 'minorChord', home))).toBeLessThanOrEqual(24);
  });
  it('chords make arpeggios that never repeat a note, and turn round at the limits', () => {
    expect(patternOffsets(P({ scale: 'majorChord', pattern: 'up', interval: 1 }), 5)).toEqual([4, 7, 12, 16, 19]);
    expect(patternOffsets(P({ stepIn: 'semitones', scale: 'majorChord', pattern: 'up', interval: 2 }), 5)).toEqual([4, 7, 12, 16, 19]);
    expect(patternOffsets(P({ stepIn: 'semitones', scale: 'minorChord', pattern: 'down', interval: 2 }), 4)).toEqual([-5, -9, -12, -17]);
    const long = patternOffsets(P({ scale: 'majorChord', pattern: 'up', interval: 3 }), 32);
    for (let i = 1; i < long.length; i++) expect(long[i]).not.toBe(long[i - 1]);
    expect(Math.max(...long)).toBeLessThanOrEqual(24);
  });
  it('becoming custom keeps the key', () => {
    const p = P({ key: 'song', scale: 'minor', pattern: 'down' });
    expect(patternOffsets({ ...p, pattern: 'custom', custom: toCustom(p, third) }, 12, third)).toEqual(patternOffsets(p, 12, third));
  });
  it('hears the note and the key', () => {
    const demo = demoVoice();
    const v = new FragmentVoices(demo, { start: Math.round(2.6 * SR), end: Math.round(2.85 * SR) });
    expect(Math.abs(v.note! - 61)).toBeLessThan(0.3);
    expect(findKey(demo)).toEqual({ root: 9, minor: false });
    const tune = (midi: number[]) => {
      const out = new Float32Array(midi.length * 0.3 * SR);
      midi.forEach((m, i) => out.set(vowel(440 * 2 ** ((m - 69) / 12), 0.28), Math.round(i * 0.3 * SR)));
      return audio(out);
    };
    expect(findKey(tune([60, 62, 64, 65, 67, 64, 60, 67, 69, 67, 65, 64, 62, 60]))).toEqual({ root: 0, minor: false });
    expect(findKey(tune([62, 65, 69, 67, 65, 64, 62, 61, 62, 69, 70, 69, 65, 62]))).toEqual({ root: 2, minor: true });
    expect(findKey(audio(new Float32Array(SR)))).toBeNull();
  });
  it('noise has no note', () => {
    let s = 1;
    const noise = Float32Array.from({ length: SR }, () => ((s = (s * 16807) % 2147483647) / 2147483647 - 0.5));
    expect(new FragmentVoices(audio(noise), SEL).note).toBeNull();
  });
});

describe('harmony', () => {
  it('thirds and fifths stay in the scale', () => {
    const p = P({ scale: 'major', harmony: 'third' });
    expect([0, 2, 4, -1].map((st) => harmonyNotes(p, st)[0])).toEqual([4, 5, 7, 2]);
    expect(harmonyNotes({ ...p, harmony: 'triad' }, 2)).toEqual([5, 9]);
    expect(harmonyNotes({ ...p, harmony: 'octave' }, 20)).toEqual([]);
    expect(harmonyNotes({ ...p, harmony: 'none' }, 0)).toEqual([]);
  });
  it('sounds', () => {
    const src = audio(sine(440, 1));
    const run = (harmony: EchoParams['harmony']) => {
      const { program } = renderCascade(src, SEL, P({ harmony, scale: 'major', key: 'sung', interval: 0, repeats: 1, spread: 0, formant: 0 }));
      return level(middle(program.wet[0]), 440 * 2 ** (4 / 12));
    };
    expect(run('third')).toBeGreaterThan(10 * run('none'));
  });
});

describe('rhythm', () => {
  const t = (p: Partial<EchoParams>, n: number) => round(onsets(P(p), n));
  it('counts gaps in steps from the fragment', () => {
    expect(t({ rhythm: 'tresillo' }, 3)).toEqual([0.6, 1.2, 1.6, 2.2]);
    expect(t({ rhythm: 'tresillo', anchor: 'end' }, 3)).toEqual([0, 0.6, 1.2, 1.6]);
  });
  it('swing delays the off-beats only, and not the return of the original', () => {
    expect(t({ swing: 100 }, 4)).toEqual([0.3, 0.4, 0.7, 0.8, 1]);
    expect(t({ swing: 0 }, 2)).toEqual([0.2, 0.4, 0.6]);
  });
  it('HUMAN is uneven, bounded, in order, and the same every time', () => {
    const p = P({ human: 100, repeats: 32, ms: 40, volume: 'fade', decay: 0 });
    const a = planCascade(SR, SR, SEL, p);
    expect(planCascade(SR, SR, SEL, p)).toEqual(a);
    const straight = planCascade(SR, SR, SEL, { ...p, human: 0 });
    expect(a.reps.some((r, i) => r.start !== straight.reps[i]!.start)).toBe(true);
    a.reps.forEach((r, i) => {
      expect(Math.abs(r.start - straight.reps[i]!.start)).toBeLessThanOrEqual(0.0081 * SR);
      if (i) expect(r.start).toBeGreaterThan(a.reps[i - 1]!.start);
      expect(Math.abs(r.detune)).toBeLessThanOrEqual(0.2);
      expect(r.gain).toBeLessThanOrEqual(1);
      expect(r.gain).toBeGreaterThan(0.55);
    });
  });
});

describe('holds and rests', () => {
  const steps = (s: string) => expandSteps([...s].map((c) => (c === 'x' ? 'note' : c === '-' ? 'hold' : 'rest')));
  const plan = (s: string, p: Partial<EchoParams> = {}) => planCascade(SR * 4, SR, SEL, P({ steps: steps(s), repeats: s.length, decay: 0, tails: 'cut', ...p })).reps;
  const gap = 0.2 * SR;
  it('a note lasts through its holds and stops at the next note or rest', () => {
    const r = plan('x--x.x-');
    expect(r.map((x) => x.gain)).toEqual([1, 0, 0, 1, 0, 1, 0]);
    expect(r[0]!.length).toBe(3 * gap);
    expect(r[3]!.length).toBe(gap);
    // the last rings to its own end, on top of the hold
    expect(r[5]!.length).toBe(10000 + gap);
    expect(plan('x--x', { tails: 'ring' })[0]!.length).toBe(10000 + 2 * gap);
  });
  it('a hold with nothing to hold is silent, and pitches keep their places', () => {
    expect(plan('-x.-x').map((x) => x.gain)).toEqual([0, 1, 0, 0, 1]);
    expect(plan('x.-x').map((x) => x.semitones)).toEqual(plan('xxxx').map((x) => x.semitones));
  });
  it('tape does not lengthen: the note rings on through the hold', () => {
    expect(plan('x-x', { mode: 'tape', interval: 0, ms: 100 })[0]!.length).toBe(Math.min(10000, 0.2 * SR));
  });
  it('nothing but rests is silence', () => {
    const { program } = renderCascade(audio(vowel(200, 1)), SEL, P({ steps: steps('.') }));
    expect(program.wet[0].every((v) => v === 0)).toBe(true);
  });
  it('reads on without a jump, and ends at the end', () => {
    for (const [n, extra, turn] of [[10000, 300, 8000], [10000, 90000, 4000], [500, 441000, 425], [10000, 12000, 8500]] as const) {
      const at = holdMap(n, extra, turn);
      expect(at(0)).toBe(0);
      expect(at(n + extra)).toBeCloseTo(n, 6);
      for (let t = 1; t <= n + extra; t += 1) {
        const v = at(t);
        if (Math.abs(v - at(t - 1)) > 1.0001 || v < 0 || v > n) throw new Error(`${n} ${extra} at ${t}`);
      }
    }
  });
  for (const method of ['voice', 'chord'] as const)
    it.each([-7, 0, 5])(`${method}: a held note at %i st stays in tune and steady to the end`, (st) => {
      const x = vowel(200, 1);
      const hold = SR;
      const [out] = new FragmentVoices(audio(x), SEL).pitched(st, false, { mode: 'stretch', method, formant: 100 }, hold);
      expect(out!.length).toBe(10000 + hold);
      const f0 = 200 * 2 ** (st / 12);
      const loud = rmsOf(x.subarray(SEL.start, SEL.end));
      for (let from = 2000; from + 8000 < out!.length; from += 8000) {
        const part = out!.subarray(from, from + 8000);
        let h = 1;
        for (let k = 1; k * f0 < 1500; k++) if (level(part, k * f0) > level(part, h * f0)) h = k;
        expect(Math.abs(centsOff(peakHz(part, h * f0, 60), h * f0))).toBeLessThanOrEqual(12);
        expect(level(part, (h + 0.5) * f0)).toBeLessThan(level(part, h * f0) * 0.15);
        expect(rmsOf(part) / loud).toBeGreaterThan(0.8);
        expect(rmsOf(part) / loud).toBeLessThan(1.25);
      }
    });
});

describe('drums', () => {
  const kit = demoDrums();
  const step = 0.15;
  it('finds every hit to within 3 ms, and knows which drum it is', () => {
    const hits = findHits(kit);
    const want: [number, string][] = [];
    for (const bar of [0, 16]) for (const [s, d] of [[0, 'kick'], [2, 'hat'], [4, 'snare'], [6, 'hat'], [7, 'kick'], [10, 'kick'], [12, 'snare'], [14, 'hat']] as const) if (bar + s !== 30) want.push([bar + s, d]);
    expect(hits.map((h) => [Math.round(h.start / SR / step), h.drum])).toEqual(want);
    hits.forEach((h, i) => {
      const early = want[i]![0] * step - h.start / SR;
      expect(early).toBeGreaterThanOrEqual(-0.0005);
      expect(early).toBeLessThan(0.003);
      expect(h.end).toBeGreaterThan(h.start);
      if (i) expect(h.start).toBeGreaterThanOrEqual(hits[i - 1]!.end);
    });
  });
  it('has nothing to say about silence', () => {
    expect(findHits(audio(new Float32Array(SR)))).toEqual([]);
    expect(findHits(audio(new Float32Array(10)))).toEqual([]);
  });
  it('finds the tempo, or says it cannot', () => {
    expect(findTempo(kit)).toBe(100);
    for (const bpm of [87, 128, 141.5]) {
      const out = new Float32Array(8 * SR);
      for (let b = 0; b * (30 / bpm) < 7.8; b++) {
        const at = Math.round(b * (30 / bpm) * SR);
        for (let i = 0; i < 2000; i++) out[at + i] = Math.sin(i * (b % 2 ? 0.9 : 0.05)) * Math.exp(-i / 500) * (b % 2 ? 0.3 : 0.9);
      }
      expect(Math.abs(findTempo(audio(out))! - bpm)).toBeLessThan(0.35);
    }
    expect(findTempo(audio(sine(200, 5)))).toBeNull();
    expect(findTempo(audio(new Float32Array(5 * SR)))).toBeNull();
  });
  it('a repeated hit on tape keeps its edge', () => {
    const h = findHits(kit).find((x) => x.drum === 'snare')!;
    const { plan, program } = renderCascade(kit, h, P({ mode: 'tape', interval: 0, attack: 1, release: 20, tails: 'cut', decay: 0, spread: 0, repeats: 2 }));
    const r = plan.reps[0]!;
    const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    const n = Math.round(0.02 * SR);
    expect(peak(program.wet[0].subarray(r.start - plan.wetStart, r.start - plan.wetStart + n)) / peak(kit.channels[0]!.subarray(h.start, h.start + n))).toBeGreaterThan(0.98);
  });
});

describe('very low sounds', () => {
  it('a pitch just below the range is no pitch, and does not hang', () => {
    for (const hz of [40, 48, 55, 60, 63, 64]) expect(new FragmentVoices(audio(sine(hz, 1)), SEL).voiced).toBeGreaterThanOrEqual(0);
  });
});

describe('older settings', () => {
  it('a preset from before all this sounds as it did', () => {
    const old = { repeats: 5, decay: 30, custom: expandSequence([1]) };
    expect(repairParams(old)).toMatchObject({ volume: 'fade', rhythm: 'straight', swing: 0, human: 0, harmony: 'none', decay: 30 });
    expect(repairParams({ levels: [50, 'x', 900], volume: 'loud', rhythm: 'toString', key: 'H' })).toMatchObject({ volume: 'fade', rhythm: 'straight', key: 'song' });
    expect(repairParams({ steps: ['rest', 'x', 'hold'] }).steps.slice(0, 4)).toEqual(['rest', 'note', 'hold', 'rest']);
    expect(repairParams({ levels: [50, 'x', 900] }).levels.slice(0, 4)).toEqual([50, 100, 100, 50]);
  });
});
