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

test('exports the repetitions alone, lined up with the recording', async ({ app }) => {
  await load(app);
  const { plan } = await state(app);
  const { name, audio } = await exported(app, ['REPETITIONS ONLY', '16 BIT']);
  expect(name).toContain('_repeats');
  expect(audio.frames).toBe(plan!.total);
  expect(peak(audio.channels[0]!, 0, plan!.wetStart)).toBe(0);
  expect(peak(audio.channels[0]!, plan!.wetStart, plan!.wetStart + 0.1 * SR)).toBeGreaterThan(0.05);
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

test('a key keeps the cascade in it, through presets and a melody out of it', async ({ app }) => {
  const heard = async () => {
    await ready(app);
    const { plan } = await state(app);
    return plan!.reps.map((r) => (Math.round(plan!.sung!) + r.semitones) % 12);
  };
  const outside = async () => (await heard()).filter((n) => ![9, 11, 1, 2, 4, 6, 8].includes(n)).length;
  await expect(app.getByText('SUNG: C#4')).toBeVisible();
  expect(await outside()).toBeGreaterThan(0);
  await app.getByLabel('Key of the song').click();
  await app.getByRole('option', { name: 'A MAJOR', exact: true }).click();
  expect(await outside()).toBe(0);
  // a preset in a minor scale does not leave the key
  await app.locator('.presetlist .row', { hasText: 'Undertow' }).click();
  expect((await state(app)).params.key).toBe('A');
  expect(await outside()).toBe(0);
  // a drawn one does, until told
  await app.locator('.presetlist .row', { hasText: 'Stacked Choir' }).click();
  expect(await outside()).toBeGreaterThan(0);
  await button(app, 'IN KEY').click();
  expect(await outside()).toBe(0);
  await app.reload();
  await ready(app);
  expect((await state(app)).params.key).toBe('A');
  expect(await outside()).toBe(0);
});

test('settings saved by the first version sound the same', async ({ app }) => {
  const old = await app.evaluate(() => {
    const { key: _, ...params } = window.echolalia.params;
    return { ...params, interval: 2, scale: 'major', pattern: 'down' };
  });
  await app.addInitScript((params) => {
    localStorage.setItem('echolalia.session', JSON.stringify({ source: null, name: 'x', selection: { start: 118000, end: 129000 }, params, presetId: null }));
    localStorage.setItem('echolalia.presets', JSON.stringify([{ id: 'user-1', name: 'Mine', params }]));
  }, old);
  await app.reload();
  await ready(app);
  const melody = async () => (await state(app)).plan!.reps.map((r) => r.semitones);
  expect(await melody()).toEqual([-3, -5, -7, -8, -10, -12]);
  await app.locator('.presetlist .row', { hasText: 'Today' }).click();
  await ready(app);
  expect(await melody()).toEqual([-1, -3, -5, -7, -8, -10]);
  await app.locator('.presetlist .row', { hasText: 'Mine' }).click();
  await ready(app);
  expect(await melody()).toEqual([-3, -5, -7, -8, -10, -12]);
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
  await app.waitForTimeout(1500);
  await app.getByRole('button', { name: /^STOP \d/ }).click();
  await expect.poll(async () => (await state(app)).name).toMatch(/^Take /);
  await ready(app);
  const s = await state(app);
  expect(s.frames / s.sampleRate).toBeGreaterThan(1);
  expect(s.frames / s.sampleRate).toBeLessThan(3);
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
