import { describe, expect, it } from 'vitest';
import {
  applyPreset, clampFragment, DEFAULT_PARAMS, DIVISIONS, expandSequence, FACTORY_PRESETS, findEndings, fragmentProgram, MAX_REPEATS, mixGains, migrateMelody, noteName, NUMERIC, onsets, outputToSource,
  patternOffsets, planCascade, ProgramPlayer, readProgram, renderCascade, renderProgram, repairParams, scaleNotes, semitonesToRatio, snapToNotes, sourceToOutput, stepSeconds, SWAP_FADE, toCustom, type EchoParams,
} from '../src/engine';
import { demoVoice } from '../src/engine/demo';
import { audio, centsOff, middle, peakHz, sine, SR, vowel } from './signals';

const P = (p: Partial<EchoParams> = {}): EchoParams => ({ ...DEFAULT_PARAMS, scale: 'chromatic', ...p });
const FREE = P({ sync: false, ms: 200 });
const SEL = { start: 20000, end: 30000 };

describe('pitch', () => {
  it('semitones to ratio', () => {
    expect(semitonesToRatio(12)).toBe(2);
    expect(semitonesToRatio(-12)).toBe(0.5);
    expect(semitonesToRatio(7)).toBeCloseTo(1.498307, 6);
  });
  it('patterns start already moved: the original is step 0', () => {
    expect(patternOffsets(P({ pattern: 'down', interval: 2 }), 4)).toEqual([-2, -4, -6, -8]);
    expect(patternOffsets(P({ pattern: 'up', interval: 3 }), 3)).toEqual([3, 6, 9]);
    expect(patternOffsets(P({ pattern: 'alternate', interval: 5 }), 6)).toEqual([5, -5, 10, -10, 15, -15]);
    expect(patternOffsets(P({ pattern: 'custom', custom: expandSequence([1.5, -7]) }), 3)).toEqual([1.5, -7, 1.5]);
  });
  it('turns round at the limit instead of sticking there', () => {
    expect(patternOffsets(P({ pattern: 'down', interval: 12 }), 6)).toEqual([-12, -24, -12, 0, -12, -24]);
    expect(patternOffsets(P({ interval: 1, scale: 'majorPentatonic' }), 12)).toEqual([-3, -5, -8, -10, -12, -15, -17, -20, -22, -24, -22, -20]);
    for (const scale of ['chromatic', 'major', 'minorPentatonic'] as const)
      for (const pattern of ['down', 'up', 'alternate'] as const)
        for (let interval = 1; interval <= 12; interval++) {
          const st = patternOffsets(P({ pattern, interval, scale }), MAX_REPEATS);
          expect(st.every((v, i) => Math.abs(v) <= 24 && (i === 0 || v !== st[i - 1])), `${scale} ${pattern} ${interval}`).toBe(true);
        }
  });
  it('steps through the notes of a scale without missing or repeating any', () => {
    expect(patternOffsets(P({ interval: 1, scale: 'major' }), 7)).toEqual([-1, -3, -5, -7, -8, -10, -12]);
    expect(patternOffsets(P({ interval: 2, scale: 'major', pattern: 'up' }), 4)).toEqual([4, 7, 11, 14]);
    expect(patternOffsets(P({ interval: 0, scale: 'major' }), 2)).toEqual([0, 0]);
  });
  it('snaps to scales; ties move away from the fragment', () => {
    const notes = (scale: EchoParams['scale']) => scaleNotes(P({ scale }), null);
    expect(snapToNotes(1, notes('major'))).toBe(2);
    expect(snapToNotes(14, notes('major'))).toBe(14);
    expect(snapToNotes(-13, notes('minorPentatonic'))).toBe(-14);
    expect(snapToNotes(0.5, notes('chromatic'))).toBe(0.5);
  });
  it('a key keeps the cascade in it, whichever note was sung', () => {
    const A = [9, 11, 1, 2, 4, 6, 8];
    // C#4, the third of A major
    expect(patternOffsets(P({ interval: 1, scale: 'major', key: 'A' }), 7, 61)).toEqual([-2, -4, -5, -7, -9, -11, -12]);
    for (let sung = 50; sung < 62; sung++)
      for (const scale of ['major', 'minor', 'majorPentatonic', 'minorPentatonic'] as const)
        for (const [key, inside] of [['A', A], ['F#m', A], ['Am', [9, 11, 0, 2, 4, 5, 7]]] as const)
          for (const st of scaleNotes({ scale, key }, sung + 0.3)!) expect(inside).toContain((sung + st + 48) % 12);
    // nothing to place it by: as if no key were set
    expect(scaleNotes({ scale: 'major', key: 'A' }, null)).toEqual(scaleNotes({ scale: 'major', key: 'sung' }, null));
  });
  it('hears which note was sung, or that there is none', () => {
    const sel = { start: 10000, end: 24000 };
    const sung = (x: Float32Array) => renderCascade(audio(x), sel, P({ repeats: 1 })).plan.sung;
    expect(sung(vowel(220, 0.8))).toBeCloseTo(57, 1);
    expect(sung(vowel(277.18, 0.8))).toBeCloseTo(61, 1);
    expect(sung(new Float32Array(SR))).toBeNull();
    const demo = demoVoice();
    const notes = findEndings(demo).map((f) => noteName(Math.round(renderCascade(demo, f, P({ repeats: 1, mode: 'tape' })).plan.sung!)));
    expect(notes).toEqual(['A3', 'E4', 'A3', 'D4', 'C#4']);
  });
  it('names notes the way the key spells them', () => {
    expect([noteName(60), noteName(61), noteName(61, 'Ab'), noteName(58, 'Dm'), noteName(-1), noteName(60.3), noteName(59.8)]).toEqual(['C4', 'C#4', 'Db4', 'Bb3', 'B-2', 'C4+30', 'C4-20']);
  });
  it('becoming custom changes nothing you hear', () => {
    const p = P({ pattern: 'alternate', interval: 4, scale: 'minor' });
    expect(patternOffsets({ ...p, pattern: 'custom', custom: toCustom(p) }, MAX_REPEATS)).toEqual(patternOffsets(p, MAX_REPEATS));
  });
});

describe('schedule', () => {
  it('synced and free steps', () => {
    expect(stepSeconds(P({ sync: true, bpm: 120, division: '1/8' }))).toBe(0.25);
    expect(stepSeconds(P({ sync: true, bpm: 90, division: '1/8T' }))).toBeCloseTo(60 / 90 / 3, 12);
    expect(stepSeconds(FREE)).toBe(0.2);
    expect(DIVISIONS['1/4.']).toBe(1.5);
  });
  it('does not drift: the 32nd repetition is where 32 steps say, to the frame', () => {
    const p = P({ sync: true, bpm: 137, division: '1/16T', repeats: 32 });
    const plan = planCascade(SR * 10, SR, SEL, p);
    plan.reps.forEach((r, i) => expect(r.start).toBe(SEL.start + Math.round((i + 1) * stepSeconds(p) * SR)));
  });
  it('measures from the start or the end of the fragment', () => {
    expect(planCascade(SR * 2, SR, SEL, FREE).reps[0]!.start).toBe(SEL.start + 8820);
    const end = planCascade(SR * 2, SR, SEL, { ...FREE, anchor: 'end' });
    expect(end.reps[0]!.start).toBe(SEL.end);
    expect(end.reps[1]!.start).toBe(SEL.end + 8820);
  });
  it('rush shortens each gap in proportion and never collapses', () => {
    const t = onsets({ ...FREE, rush: 20 }, 3);
    expect(t[1]! - t[0]!).toBeCloseTo(0.16, 9);
    expect(t[2]! - t[1]!).toBeCloseTo(0.128, 9);
    const far = onsets({ ...FREE, rush: 40 }, 32);
    for (let i = 1; i < far.length; i++) expect(far[i]! - far[i - 1]!).toBeGreaterThanOrEqual(0.00999);
  });
  it('tape repetitions change length, stretch ones do not', () => {
    const len = SEL.end - SEL.start;
    const at = (mode: 'tape' | 'stretch') => planCascade(SR * 2, SR, SEL, { ...FREE, mode, interval: 12, repeats: 2 }).reps.map((r) => r.length);
    expect(at('tape')).toEqual([len * 2, len * 4]);
    expect(at('stretch')).toEqual([len, len]);
  });
  it('CUT ends each repetition where the next begins, and lets the last ring', () => {
    const { reps } = planCascade(SR * 2, SR, SEL, { ...FREE, tails: 'cut', repeats: 3 });
    expect(reps.map((r) => r.length)).toEqual([8820, 8820, 10000]);
  });
  it('decays geometrically from full level', () => {
    const g = planCascade(SR, SR, SEL, { ...FREE, decay: 50, repeats: 4 }).reps.map((r) => r.gain);
    expect(g).toEqual([1, 0.5, 0.25, 0.125]);
  });
  it('spreads', () => {
    const pans = (p: Partial<EchoParams>) => planCascade(SR, SR, SEL, { ...FREE, repeats: 4, spread: 100, ...p }).reps.map((r) => r.pan);
    expect(pans({ spreadShape: 'pingpong' })).toEqual([-1, 1, -1, 1]);
    expect(pans({ spreadShape: 'sweep' })[0]).toBe(-1);
    expect(pans({ spreadShape: 'sweep' })[3]).toBe(1);
    expect(pans({ spreadShape: 'widen' })).toEqual([-0.25, 0.5, -0.75, 1]);
    expect(pans({ spread: 0 }).every((v) => v === 0)).toBe(true);
    expect(pans({ spreadShape: 'sweep', repeats: 1 })).toEqual([0]);
  });
  it('clamps a selection to the file', () => {
    expect(clampFragment({ start: -50, end: 1e9 }, 5000, SR)).toEqual({ start: 0, end: 5000 });
    expect(clampFragment({ start: 4000, end: 1000 }, 5000, SR)).toEqual({ start: 1000, end: 4000 });
    expect(clampFragment({ start: 5000, end: 5000 }, 5000, SR)).toEqual({ start: 4559, end: 5000 });
    expect(clampFragment({ start: 0, end: 100 }, 100, SR)).toEqual({ start: 0, end: 100 });
    expect(clampFragment({ start: 0, end: SR * 60 }, SR * 60, SR).end).toBe(SR * 10);
  });
  it('INSERT opens a gap on the grid and maps time both ways', () => {
    const plan = planCascade(SR, SR, SEL, { ...FREE, original: 'insert', anchor: 'end', repeats: 3 });
    const resume = SEL.end + 3 * 8820;
    expect(plan.dry.map((d) => [d.at, d.src, d.length])).toEqual([[0, 0, SEL.end], [resume, SEL.end, SR - SEL.end]]);
    expect(plan.total).toBe(SR + 3 * 8820);
    expect(outputToSource(plan, 5)).toBe(5);
    expect(outputToSource(plan, SEL.end + 10)).toBeNull();
    expect(outputToSource(plan, resume + 7)).toBe(SEL.end + 7);
    expect(sourceToOutput(plan, SEL.end + 7)).toBe(resume + 7);
  });
});

describe('rendering', () => {
  const src = audio(vowel(200, 1));
  const keep = src.channels[0]!.slice();

  it('never touches the source, and leaves the original bit-exact outside the cascade', () => {
    const { plan, program } = renderCascade(src, SEL, { ...FREE, repeats: 2 });
    const [L, R] = renderProgram(program, src.channels);
    expect(src.channels[0]).toEqual(keep);
    expect(L.subarray(0, plan.wetStart)).toEqual(keep.subarray(0, plan.wetStart));
    expect(R.subarray(0, plan.wetStart)).toEqual(keep.subarray(0, plan.wetStart));
  });
  it('extends past the end of the recording, and ends in silence', () => {
    const sel = { start: SR - 9000, end: SR };
    const { plan, program } = renderCascade(src, sel, { ...FREE, repeats: 8 });
    const [L] = renderProgram(program, src.channels);
    expect(L.length).toBe(sel.start + 8 * 8820 + 9000);
    expect(plan.total).toBe(L.length);
    expect(Math.max(...L.subarray(L.length - 4000).map(Math.abs))).toBeGreaterThan(0.01);
    expect(Math.abs(L[L.length - 1]!)).toBeLessThan(1e-6);
  });
  it('puts the right pitch at the right time: every repetition from the original, none cumulative', () => {
    const tone = audio(sine(440, 1));
    const sel = { start: 5000, end: 12000 };
    for (const mode of ['tape', 'stretch'] as const) {
      const { plan, program } = renderCascade(tone, sel, { ...FREE, mode, method: 'auto', formant: 0, repeats: 5, interval: 2, tails: 'cut', mix: 100, spread: 0, decay: 0, attack: 2, release: 10 });
      const [L] = renderProgram(program, tone.channels);
      for (const r of plan.reps) {
        const want = 440 * semitonesToRatio(-2 * (r.index + 1));
        expect(Math.abs(centsOff(peakHz(middle(L.subarray(r.start, r.start + r.length)), want), want))).toBeLessThanOrEqual(4);
      }
    }
  });
  it('MIX: 0 is exactly the original, 100 only the cascade, 50 both in full', () => {
    expect(mixGains(50)).toEqual({ dry: 1, wet: 1 });
    const zero = renderCascade(src, SEL, { ...FREE, mix: 0, repeats: 1 });
    expect(renderProgram(zero.program, src.channels)[0].subarray(0, SR)).toEqual(keep);
    const wet = renderProgram(renderCascade(src, SEL, { ...FREE, mix: 100 }).program, src.channels)[0];
    expect(wet.subarray(0, SEL.start + 8820).every((v) => v === 0)).toBe(true);
  });
  it('CUT silences the original under the cascade and gives it back', () => {
    const { plan, program } = renderCascade(src, { start: 4000, end: 8000 }, { ...FREE, original: 'cut', repeats: 2 });
    const bare = { ...program, wetGain: 0 };
    const [L] = renderProgram(bare, src.channels);
    expect(L.subarray(plan.duck!.from, plan.duck!.to).every((v) => v === 0)).toBe(true);
    const after = plan.duck!.to + plan.duck!.fade;
    expect(L.subarray(after, SR)).toEqual(keep.subarray(after, SR));
  });
  it('does not click: no jump larger than the material itself makes', () => {
    const tone = audio(sine(200, 1));
    const own = 0.5 * 2 * Math.sin((Math.PI * 200) / SR);
    for (const original of ['mix', 'cut', 'duck', 'insert'] as const) {
      const [L] = renderProgram(renderCascade(tone, { start: 10011, end: 17123 }, { ...FREE, original, tails: 'cut', attack: 1, release: 1, interval: 0, repeats: 6 }).program, tone.channels);
      let jump = 0;
      for (let i = 1; i < SR; i++) jump = Math.max(jump, Math.abs(L[i]! - L[i - 1]!));
      expect(jump).toBeLessThan(own * 2 + 0.05);
    }
  });
  it('stays below full scale however much overlaps', () => {
    const loud = audio(sine(200, 1, SR, 0.95));
    const [L, R] = renderProgram(renderCascade(loud, SEL, { ...FREE, ms: 20, repeats: 32, decay: 0, interval: 0 }).program, loud.channels);
    for (const ch of [L, R]) expect(ch.every((v) => Math.abs(v) <= 1)).toBe(true);
  });
  it('is the same whatever the block size (live blocks = export)', () => {
    const { program } = renderCascade(audio(vowel(200, 1), vowel(300, 1)), SEL, P({ original: 'insert' }));
    const two = [vowel(200, 1), vowel(300, 1)];
    expect(renderProgram(program, two, 128)).toEqual(renderProgram(program, two, 5000));
  });
  it('auditions the fragment alone', () => {
    const p = fragmentProgram(SEL, SR);
    const [L] = renderProgram(p, src.channels);
    expect(L.length).toBe(10000);
    expect(L[5000]).toBe(keep[25000]);
  });
});

describe('player', () => {
  const tone = audio(sine(200, 1));
  const run = (pl: ProgramPlayer, frames: number): Float32Array => {
    const out = new Float32Array(frames);
    const r = new Float32Array(128);
    for (let i = 0; i + 128 <= frames; i += 128) pl.process(out.subarray(i, i + 128), r);
    return out;
  };
  const jump = (x: Float32Array) => x.reduce((m, v, i) => (i ? Math.max(m, Math.abs(v - x[i - 1]!)) : m), 0);
  const { program } = renderCascade(tone, SEL, FREE);

  it('plays exactly the export', () => {
    const pl = new ProgramPlayer();
    pl.setSource(tone.channels);
    pl.play(program, 0, null);
    const out = run(pl, 128 * 200);
    const ref = new Float32Array(out.length);
    readProgram(program, tone.channels, 0, ref, new Float32Array(out.length), out.length);
    expect(out.subarray(SWAP_FADE)).toEqual(ref.subarray(SWAP_FADE));
  });
  it('changes settings, loops and stops without a click', () => {
    const pl = new ProgramPlayer();
    pl.setSource(tone.channels);
    pl.play(program, 18000, { start: 18000, end: 26000 });
    const parts = [run(pl, 128 * 100)];
    for (const ms of [90, 130, 170]) {
      pl.update(renderCascade(tone, SEL, { ...FREE, ms }).program, { start: 18000, end: 26000 });
      parts.push(run(pl, 128 * 2));
    }
    parts.push(run(pl, 128 * 60));
    expect(pl.position).toBeGreaterThanOrEqual(18000);
    expect(pl.position).toBeLessThan(26200);
    pl.stop();
    parts.push(run(pl, 128 * 8));
    const all = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) (all.set(p, at), (at += p.length));
    expect(jump(all)).toBeLessThan(0.06);
    expect(pl.playing).toBe(false);
    expect(all[all.length - 1]).toBe(0);
  });
  it('stops at the end', () => {
    const pl = new ProgramPlayer();
    pl.setSource(tone.channels);
    pl.play(program, program.total - 1000, null);
    run(pl, 128 * 16);
    expect(pl.playing).toBe(false);
  });
});

describe('presets and saved settings', () => {
  it('every factory preset is valid, distinct and makes sound', () => {
    const demo = demoVoice(22050);
    const sel = findEndings(demo).at(-1)!;
    expect(new Set(FACTORY_PRESETS.map((p) => p.id)).size).toBe(FACTORY_PRESETS.length);
    for (const pre of FACTORY_PRESETS) {
      const p = applyPreset({ ...DEFAULT_PARAMS, bpm: 93, key: 'Eb', method: 'chord' }, pre);
      expect(p).toEqual({ ...pre.params, bpm: 93, key: 'Eb', method: 'chord' });
      const { program } = renderCascade(demo, sel, { ...p, method: 'auto' });
      const peak = program.wet[0].reduce((m, v) => Math.max(m, Math.abs(v)), 0);
      expect(peak).toBeGreaterThan(0.1);
      expect(peak).toBeLessThan(3);
    }
  });
  it('what the first version saved keeps its melody', () => {
    const old = (p: Partial<EchoParams>) => {
      const m = migrateMelody(P(p));
      return { ...m, heard: patternOffsets(m, 6) };
    };
    expect(old({ interval: 2, scale: 'major' })).toMatchObject({ pattern: 'custom', interval: 1, heard: [-3, -5, -7, -8, -10, -12] });
    expect(old({ interval: 5, pattern: 'alternate' }).heard).toEqual([5, -5, 5, -5, 5, -5]);
    expect(old({ interval: 12 }).heard).toEqual([-12, -24, -24, -24, -24, -24]);
    // the same either way: left as a pattern
    expect(old({ interval: 2 })).toMatchObject({ pattern: 'down', interval: 2 });
  });
  it('repairs anything', () => {
    for (const junk of [null, 7, 'x', [], { repeats: NaN, mode: 'toString', division: 'constructor', custom: 'no' }]) expect(repairParams(junk)).toEqual(DEFAULT_PARAMS);
    const p = repairParams({ repeats: 99.7, bpm: 1, decay: -5, mode: 'tape', custom: [99, 'a'] });
    expect([p.repeats, p.bpm, p.decay, p.mode, p.custom[0], p.custom[1], p.custom.length]).toEqual([32, 30, 0, 'tape', 24, 0, 32]);
    for (const [id, n] of Object.entries(NUMERIC)) expect(DEFAULT_PARAMS[id as keyof EchoParams]).toBe(n.def);
  });
});

describe('finding endings', () => {
  it('finds the held vowels of the demo', () => {
    const e = findEndings(demoVoice()).map((f) => f.end / SR);
    expect(e.length).toBe(5);
    expect(e[1]).toBeCloseTo(1.0, 1);
    expect(e[4]).toBeCloseTo(2.92, 1);
  });
  it('has nothing to say about silence or a click', () => {
    expect(findEndings(audio(new Float32Array(SR)))).toEqual([]);
    expect(findEndings(audio(new Float32Array(10)))).toEqual([]);
    const click = new Float32Array(SR);
    click[1000] = 1;
    expect(findEndings(audio(click))).toEqual([]);
  });
});
