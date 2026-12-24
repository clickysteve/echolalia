/** The whole app, in a real browser: files, hands, sound and storage. */
import { readFile } from 'node:fs/promises';
import { decodeSample } from '@slopfactory/core/sampler';
import { expect, test as base, type Page } from '@playwright/test';
import type {} from '../../src/main';
import { encodeWav24 } from '../../src/audio/wav';
import { FACTORY_PRESETS } from '../../src/engine/presets';
import { vowel } from '../signals';

/** Fails the test on any console error or uncaught exception. */
const test = base.extend<{ app: Page }>({
  app: async ({ page }, use) => {
    const problems: string[] = [];
    page.on('pageerror', (e) => problems.push(e.message));
    page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
    // the look with the most in sight; looks.spec.ts has the others
    await page.addInitScript(() => localStorage.setItem('echolalia.look', 'pixels'));
    await page.goto('/');
    await ready(page);
    await use(page);
    expect(problems).toEqual([]);
  },
});

/** Wait until the newest settings have been rendered. */
const ready = (page: Page): Promise<unknown> => page.waitForFunction(() => window.echolalia?.rendered && !window.echolalia.busy);

const state = (page: Page) =>
  page.evaluate(() => {
    const a = window.echolalia;
    return { name: a.name, frames: a.frames, sampleRate: a.sampleRate, selection: a.selection, params: a.params, preset: a.preset?.id, method: a.rendered?.method, plan: a.rendered?.plan, playing: a.live.playing, position: a.live.position, level: a.live.level };
  });

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

/** 48 kHz: silence, a 220 Hz vowel from 0.5 to 1 s, silence to 3 s, and a click at 2.5 s. */
const SR = 48000;
function recording(): Float32Array {
  const a = new Float32Array(3 * SR);
  a.set(vowel(220, 0.5, [700, 1200], SR).map((v) => v * 0.6), 0.5 * SR);
  a[2.5 * SR] = 0.5;
  return a;
}
async function load(page: Page, name = 'line.wav'): Promise<Float32Array> {
  const a = recording();
  const chooser = page.waitForEvent('filechooser');
  await button(page, 'LOAD…').click();
  await (await chooser).setFiles({ name, mimeType: 'audio/wav', buffer: Buffer.from(encodeWav24([a], SR)) });
  await page.waitForFunction((n) => window.echolalia.name === n, name.replace('.wav', ''));
  await ready(page);
  return a;
}
async function exported(page: Page, options: string[] = []) {
  await button(page, 'EXPORT…').click();
  for (const o of options) await button(page, o).click();
  const download = page.waitForEvent('download');
  await page.locator('.mdialog').getByRole('button', { name: 'Export', exact: true }).click();
  const d = await download;
  const bytes = await readFile(await d.path());
  return { name: d.suggestedFilename(), audio: await decodeSample(new Uint8Array(bytes).buffer, 'x.wav') };
}
const peak = (c: Float32Array, from = 0, to = c.length): number => c.subarray(Math.round(from), Math.round(to)).reduce((m, v) => Math.max(m, Math.abs(v)), 0);

test('opens with something to play, and Space plays it', async ({ app }) => {
  const s = await state(app);
  expect(s.name).toBe('Today (demo)');
  expect(s.plan!.reps.length).toBe(6);
  // straight from a preset, as anyone would
  await app.locator('.presetlist .row', { hasText: 'Yodel' }).click();
  await app.keyboard.press('Space');
  await expect.poll(async () => (await state(app)).level).toBeGreaterThan(0.05);
  await expect(button(app, 'STOP')).toBeVisible();
  // a change while playing does not stop it
  await button(app, 'TAPE').click();
  await expect.poll(async () => (await state(app)).method).toBe('tape');
  expect((await state(app)).playing).toBe(true);
  await app.keyboard.press('Space');
  await expect(button(app, 'PLAY')).toBeVisible();
  // and straight from typing a number, which Space keeps
  await app.getByLabel('Repeats', { exact: true }).click();
  await app.keyboard.type('4');
  await app.keyboard.press('Space');
  await expect(button(app, 'STOP')).toBeVisible();
  expect((await state(app)).params.repeats).toBe(4);
});

test('loads a file, finds the held vowel, and exports it with the original intact', async ({ app }) => {
  const source = await load(app);
  const s = await state(app);
  expect(s.sampleRate).toBe(SR);
  expect(s.selection.start).toBeGreaterThanOrEqual(0.45 * SR);
  expect(s.selection.end).toBeLessThanOrEqual(1.05 * SR);

  const { name, audio } = await exported(app);
  expect(name).toBe('line_echolalia_today-ay-ay.wav');
  expect(audio.sampleRate).toBe(SR);
  const { wetStart, wetEnd } = s.plan!;
  const changed = source.findIndex((v, i) => (i < wetStart || i >= wetEnd) && Math.abs(audio.channels[0]![i]! - v) > 1e-6);
  expect(changed).toBe(-1);
  // the repetitions fill what was silence
  expect(peak(source, 1.1 * SR, 1.6 * SR)).toBe(0);
  expect(peak(audio.channels[0]!, 1.1 * SR, 1.6 * SR)).toBeGreaterThan(0.05);
  // and the recording in memory is untouched
  const sum = (a: Float32Array): number => a.reduce((m, v, i) => m + v * v * (1 + (i % 97)), 0);
  const kept = await app.evaluate(() => window.echolalia.source!.channels[0]!.reduce((m, v, i) => m + v * v * (1 + (i % 97)), 0));
  expect(Math.abs(kept / sum(source) - 1)).toBeLessThan(1e-6);
});

test('exports the repetitions alone, from the first one', async ({ app }) => {
  await load(app);
  const { plan } = await state(app);
  const { name, audio } = await exported(app, ['REPETITIONS ONLY']);
  expect(name).toMatch(/_repeats\.wav$/);
  expect(audio.frames).toBe(plan!.wetEnd - plan!.wetStart);
  // it sounds at once, and is the same sound as in the lined-up file
  expect(peak(audio.channels[0]!, 0, 0.03 * SR)).toBeGreaterThan(0.05);
  const whole = await exported(app, ['REPETITIONS, IN PLACE']);
  expect(audio.channels[0]).toEqual(whole.audio.channels[0]!.slice(plan!.wetStart, plan!.wetEnd));
});

test('exports the repetitions alone, lined up with the recording', async ({ app }) => {
  await load(app);
  const { plan } = await state(app);
  const { name, audio } = await exported(app, ['REPETITIONS, IN PLACE', '16 BIT']);
  expect(name).toContain('_repeats-in-place');
  expect(audio.frames).toBe(plan!.total);
  expect(peak(audio.channels[0]!, 0, plan!.wetStart)).toBe(0);
  expect(peak(audio.channels[0]!, plan!.wetStart, plan!.wetStart + 0.1 * SR)).toBeGreaterThan(0.05);
});

test('trims the silence at the start, of the export and of the loop', async ({ app }) => {
  await load(app);
  const { plan } = await state(app);
  // the vowel starts half a second in
  const { audio } = await exported(app, ['TRIM SILENCE']);
  expect(plan!.total - audio.frames).toBeGreaterThan(0.48 * SR);
  expect(plan!.total - audio.frames).toBeLessThan(0.52 * SR);
  expect(peak(audio.channels[0]!, 0, 0.03 * SR)).toBeGreaterThan(0.01);
  const start = () => app.evaluate(() => window.echolalia.loop()!.start);
  expect(await start()).toBeGreaterThan(0.48 * SR);
  // and the same switch on the main window
  await button(app, 'TRIM').click();
  expect(await start()).toBeLessThan(0.48 * SR);
});

test('exports a loop of whole bars, the tails brought round to the start', async ({ app }) => {
  await load(app);
  const { plan, params } = await state(app);
  const bar = (240 / params.bpm) * SR;
  const alone = await exported(app, ['REPETITIONS ONLY', 'WHOLE BARS']);
  expect(alone.name).toMatch(/_repeats_\d+bar-120bpm\.wav$/);
  expect(alone.audio.frames % bar).toBe(0);
  expect(peak(alone.audio.channels[0]!, 0, 0.03 * SR)).toBeGreaterThan(0.05);
  const whole = await exported(app, ['EVERYTHING']);
  expect(whole.audio.frames % bar).toBe(0);
  // the first repetition is on a beat
  const vowelAt = 0.5 * SR - 0.005 * SR;
  const lead = Math.ceil((plan!.wetStart - vowelAt) / (bar / 4) - 0.02) * (bar / 4);
  expect(peak(whole.audio.channels[0]!, lead, lead + 0.05 * SR)).toBeGreaterThan(0.05);
});

test('pressing RECORD while it counts in records nothing', async ({ app }) => {
  await button(app, 'RECORD').click();
  await expect(app.locator('.countin')).toBeVisible();
  await app.keyboard.press('r');
  await expect(app.locator('.countin')).toHaveCount(0);
  expect((await state(app)).name).toBe('Today (demo)');
});

/** Choose from one of the drop-downs. */
async function choose(page: Page, name: string, option: string): Promise<void> {
  await page.getByRole('combobox', { name, exact: true }).click();
  await page.locator('.msel-list').getByText(option, { exact: true }).click();
}

test('drums: the demo, the kind of drum, the tempo and a roll', async ({ app }) => {
  await button(app, 'DEMO').click();
  await ready(app);
  let s = await state(app);
  expect(s.name).toBe('Two bars (demo)');
  // the last snare, on step 28 of 32 at 100 BPM
  expect(s.selection.start / s.sampleRate).toBeCloseTo(28 * 0.15, 2);
  await app.evaluate(() => window.echolalia.set({ bpm: 77 }));
  await button(app, 'FIND').click();
  await expect.poll(async () => (await state(app)).params.bpm).toBe(100);
  await app.locator('.presetlist .row', { hasText: 'Snare Roll' }).click();
  await ready(app);
  s = await state(app);
  expect(s.method).toBe('tape');
  const gains = s.plan!.reps.map((r) => r.gain);
  expect(gains.at(-1)! / gains[0]!).toBeGreaterThan(5);
  await choose(app, 'Listen for', 'KICKS');
  await ready(app);
  expect((await state(app)).selection.start / s.sampleRate).toBeCloseTo(26 * 0.15, 2);
  // and it is all there after a reload
  await app.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  const before = await state(app);
  await app.reload();
  await ready(app);
  expect(await state(app)).toMatchObject({ name: before.name, selection: before.selection, params: before.params });
  expect(await app.evaluate(() => window.echolalia.listen)).toBe('kick');
});

test('volume: shapes, and drawing one', async ({ app }) => {
  await choose(app, 'Volume shape', 'GROWS');
  await ready(app);
  const { plan } = await state(app);
  expect(plan!.reps.at(-1)!.gain).toBe(1);
  expect(plan!.reps[0]!.gain).toBeLessThan(0.6);
  await button(app, 'DRAW VOLUME').click();
  const echo = app.getByLabel('Repetitions: pitch over time');
  const box = (await echo.boundingBox())!;
  const span = plan!.wetEnd - plan!.fragment.start;
  const x = (i: number) => box.x + ((26 + ((plan!.reps[i]!.start + plan!.reps[i]!.length / 3 - plan!.fragment.start) / span) * (636 - 32)) / 636) * box.width;
  // to the ground: a rest
  await app.mouse.move(x(2), box.y + box.height * 0.5);
  await app.mouse.down();
  await app.mouse.move(x(2), box.y + box.height * 0.95, { steps: 4 });
  await app.mouse.up();
  await ready(app);
  const s = await state(app);
  expect(s.params.volume).toBe('draw');
  expect(s.plan!.reps[2]!.gain).toBe(0);
  expect(s.plan!.reps[1]!.gain).toBeCloseTo(plan!.reps[1]!.gain, 1);
  expect(s.plan!.reps.map((r) => r.semitones)).toEqual(plan!.reps.map((r) => r.semitones));
});

test('rhythm: holds and rests, by hand', async ({ app }) => {
  await button(app, 'DRAW RHYTHM').click();
  const echo = app.getByLabel('Repetitions: pitch over time');
  const box = (await echo.boundingBox())!;
  const x = async (i: number) => {
    const plan = (await state(app)).plan!;
    return box.x + ((26 + ((plan.reps[i]!.start + 4000 - plan.fragment.start) / (plan.wetEnd - plan.fragment.start)) * (636 - 32)) / 636) * box.width;
  };
  const before = (await state(app)).plan!;
  // a drag holds the first note over the next two; clicking twice makes a rest
  await app.mouse.move(await x(1), box.y + 60);
  await app.mouse.down();
  await app.mouse.move(await x(2), box.y + 60, { steps: 4 });
  await app.mouse.up();
  await ready(app);
  for (let i = 0; i < 2; i++) {
    await app.mouse.click(await x(4), box.y + 60);
    await ready(app);
  }
  let s = await state(app);
  expect(s.params.steps.slice(0, 6)).toEqual(['note', 'hold', 'hold', 'note', 'rest', 'note']);
  expect(s.plan!.reps.map((r) => r.gain > 0)).toEqual([true, false, false, true, false, true]);
  expect(s.plan!.reps[0]!.length).toBeGreaterThan(2.5 * before.reps[0]!.length);
  expect(s.plan!.reps.map((r) => r.semitones)).toEqual(before.reps.map((r) => r.semitones));
  // dragging a held step's pitch moves the note that is sounding
  await button(app, 'DRAW PITCH').click();
  await app.mouse.move(await x(2), box.y + 100);
  await app.mouse.down();
  await app.mouse.move(await x(2), box.y + 20, { steps: 4 });
  await app.mouse.up();
  s = await state(app);
  expect(s.params.custom[0]).toBeGreaterThan(0);
  expect(s.params.custom[2]).toBe(before.reps[2]!.semitones);
  // the drag was one step to undo
  await app.keyboard.press('Control+z');
  await app.keyboard.press('Control+z');
  await app.keyboard.press('Control+z');
  expect((await state(app)).params.steps.slice(0, 5)).toEqual(['note', 'hold', 'hold', 'note', 'note']);
  await app.keyboard.press('Control+z');
  expect((await state(app)).params.steps.every((v) => v === 'note')).toBe(true);
});

test('settings saved by the first versions sound the same, until changed', async ({ app }) => {
  const old = await app.evaluate(() => {
    const { stepIn: _, steps: _s, ...params } = window.echolalia.params;
    return { ...params, key: 'sung', interval: 2, scale: 'major', pattern: 'down' };
  });
  await app.addInitScript((params) => {
    localStorage.setItem('echolalia.session', JSON.stringify({ source: null, name: 'x', selection: { start: 118000, end: 129000 }, params, presetId: null }));
    localStorage.setItem('echolalia.presets', JSON.stringify([{ id: 'user-1', name: 'Mine', params }]));
  }, old);
  await app.reload();
  const melody = async () => {
    await ready(app);
    return (await state(app)).plan!.reps.map((r) => r.semitones);
  };
  expect(await melody()).toEqual([-3, -5, -7, -8, -10, -12]);
  await button(app, 'UP').click();
  expect(await melody()).toEqual([2, 4, 5, 7, 9, 11]);
  await app.locator('.presetlist .row', { hasText: 'Mine' }).click();
  expect(await melody()).toEqual([-3, -5, -7, -8, -10, -12]);
});

test('IN KEY moves a drawn melody into the key', async ({ app }) => {
  const outside = async () => {
    await ready(app);
    return (await state(app)).plan!.reps.filter((r) => ![9, 11, 1, 2, 4, 6, 8].includes((61 + r.semitones) % 12)).length;
  };
  await app.locator('.presetlist .row', { hasText: 'Stacked Choir' }).click();
  expect(await outside()).toBeGreaterThan(0);
  await button(app, 'IN KEY').click();
  expect(await outside()).toBe(0);
});

test('colours: the switcher, the editor, and a reload', async ({ app }) => {
  const css = (name: string) => app.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);
  const menu = async (item: string) => {
    await app.locator('#menubar .menu', { hasText: 'Colours' }).click();
    await app.getByRole('menuitem', { name: item }).click();
  };
  expect(await css('--c-pitch')).not.toBe(await css('--c-time'));
  await menu('Neon Tongue');
  expect(await css('--paper')).toBe('#141226');
  await menu('Customise');
  await app.getByLabel('Pitch hex colour').fill('#00ff00');
  await app.keyboard.press('Enter');
  await expect.poll(() => css('--c-pitch')).toBe('#00ff00');
  await app.reload();
  await ready(app);
  expect(await css('--c-pitch')).toBe('#00ff00');
  await menu('Atari');
  expect(await css('--c-pitch')).toBe('#000000');
});

test('drag selects, edges trim, and one drag is one undo', async ({ app }) => {
  await load(app);
  const wave = app.getByLabel('Waveform: drag to select the fragment to repeat');
  const box = (await wave.boundingBox())!;
  const x = (t: number) => box.x + (t / 3) * box.width;
  const y = box.y + box.height / 2;
  const before = (await state(app)).selection;
  await app.evaluate(() => window.echolalia.set({ repeats: 1 }));
  await app.mouse.move(x(1.5), y);
  await app.mouse.down();
  await app.mouse.move(x(1.7), y, { steps: 5 });
  await app.mouse.move(x(1.9), y, { steps: 5 });
  await app.mouse.up();
  let s = (await state(app)).selection;
  expect(s.start / SR).toBeCloseTo(1.5, 1);
  expect(s.end / SR).toBeCloseTo(1.9, 1);
  await app.mouse.move(x(1.9), y);
  await app.mouse.down();
  await app.mouse.move(x(2.1), y, { steps: 5 });
  await app.mouse.up();
  s = (await state(app)).selection;
  expect(s.start / SR).toBeCloseTo(1.5, 1);
  expect(s.end / SR).toBeCloseTo(2.1, 1);
  await app.keyboard.press('Control+z');
  await app.keyboard.press('Control+z');
  expect((await state(app)).selection).toEqual(before);
});

test('typed times are exact', async ({ app }) => {
  await load(app);
  const type = async (label: string, v: string) => {
    await app.getByLabel(label, { exact: true }).click();
    await app.keyboard.type(v);
    await app.keyboard.press('Enter');
  };
  await type('Fragment start', '600');
  await type('Fragment length', '150');
  expect((await state(app)).selection).toEqual({ start: 0.6 * SR, end: 0.75 * SR });
  await type('Tempo', '90');
  expect((await state(app)).params.bpm).toBe(90);
  await ready(app);
  const { plan } = await state(app);
  expect(plan!.reps[1]!.start - plan!.reps[0]!.start).toBe(SR / 3);
});

test('dragging in ECHO writes a melody', async ({ app }) => {
  const echo = app.getByLabel('Repetitions: pitch over time');
  const box = (await echo.boundingBox())!;
  const { plan } = await state(app);
  const span = plan!.wetEnd - plan!.fragment.start;
  const x = (i: number) => box.x + ((26 + ((plan!.reps[i]!.start + plan!.reps[i]!.length / 3 - plan!.fragment.start) / span) * (636 - 32)) / 636) * box.width;
  await app.mouse.move(x(0), box.y + box.height * 0.2);
  await app.mouse.down();
  const y = (i: number) => box.y + box.height * (i % 2 ? 0.7 : 0.2);
  for (let i = 1; i < 6; i++) {
    await app.mouse.move(x(i), y(i - 1), { steps: 3 });
    await app.mouse.move(x(i), y(i), { steps: 3 });
  }
  await app.mouse.up();
  const { params } = await state(app);
  expect(params.pattern).toBe('custom');
  const drawn = params.custom.slice(0, 6);
  for (const [i, v] of drawn.entries()) i % 2 ? expect(v).toBeLessThan(0) : expect(v).toBeGreaterThan(0);
  await app.keyboard.press('ArrowUp');
  expect((await state(app)).params.custom[5]).toBe(drawn[5]! + 1);
  await app.keyboard.press('Control+z');
  await app.keyboard.press('Control+z');
  expect((await state(app)).params.pattern).toBe('down');
});

test('every factory preset renders and sounds', async ({ app }) => {
  for (const p of FACTORY_PRESETS) {
    await app.locator('.presetlist .row', { hasText: p.name }).click();
    await ready(app);
    const s = await state(app);
    expect(s.preset).toBe(p.id);
    expect(s.plan!.reps.length).toBe(p.params.repeats);
    const loud = await app.evaluate(() => window.echolalia.rendered!.program.wet.map((c) => c.reduce((m, v) => Math.max(m, Math.abs(v)), 0)));
    expect(Math.max(...loud), p.name).toBeGreaterThan(0.05);
    expect(Math.max(...loud), p.name).toBeLessThan(4);
  }
});

test('a reload brings back the recording, the settings and your preset', async ({ app }) => {
  await load(app);
  await app.getByLabel('Repeats', { exact: true }).click();
  await app.keyboard.type('9');
  await app.keyboard.press('Enter');
  await button(app, 'SAVE AS…').click();
  await app.locator('.mdialog input').fill('Nine <b>lives');
  await app.keyboard.press('Enter');
  await expect(app.locator('.presetlist .row.sel')).toContainText('Nine <b>lives');
  const before = await state(app);
  // the recording is stored in the background
  await expect.poll(() => app.evaluate(() => JSON.parse(localStorage.getItem('echolalia.session') ?? 'null')?.source ?? null)).not.toBeNull();
  await app.reload();
  await ready(app);
  const after = await state(app);
  expect(after).toMatchObject({ name: 'line', frames: before.frames, selection: before.selection, params: before.params, preset: before.preset });
  await button(app, 'DELETE').click();
  await app.locator('.mdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(app.locator('.presetlist .row', { hasText: 'Nine' })).toHaveCount(0);
});

test('records from the microphone', async ({ app }) => {
  await button(app, 'RECORD').click();
  await expect(app.locator('.countin')).toHaveText('3');
  await expect(app.locator('.countin')).toHaveCount(0, { timeout: 5000 });
  const counted = Date.now();
  await app.waitForTimeout(1500);
  await app.getByRole('button', { name: /^STOP \d/ }).click();
  const after = (Date.now() - counted) / 1000;
  await expect.poll(async () => (await state(app)).name).toMatch(/^Take /);
  await ready(app);
  const s = await state(app);
  expect(s.frames / s.sampleRate).toBeGreaterThan(1);
  // none of the count is in the take
  expect(s.frames / s.sampleRate).toBeLessThan(after + 0.5);
  await expect.poll(() => app.evaluate(() => JSON.parse(localStorage.getItem('echolalia.session') ?? 'null')?.source ?? null)).not.toBeNull();
});

test('says so when a file is not audio, and keeps what was there', async ({ app }) => {
  const chooser = app.waitForEvent('filechooser');
  await button(app, 'LOAD…').click();
  await (await chooser).setFiles({ name: 'notes.wav', mimeType: 'audio/wav', buffer: Buffer.from('this is not a sound') });
  await expect(app.locator('.mdialog')).toBeVisible();
  await app.keyboard.press('Escape');
  expect((await state(app)).name).toBe('Today (demo)');
});
