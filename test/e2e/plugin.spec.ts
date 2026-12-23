/** The same page inside the plugin: here with a stand-in for the plugin's side of the conversation. */
import { expect, test, type Page } from '@playwright/test';

const SR = 48000;
const FRAMES = SR;

interface Said {
  type: string;
  [key: string]: unknown;
}

/** 0..23 the settings (as numbers, in the engine's order), 24..55 the melody, then the extras and "the host has a tempo". */
const SETTINGS = [6, 1, 97, 5, 250, 0, 0, 0, 1, 1, 0, 1, 0, 60, 14, 40, 0, 6, 60, 0, 0, 50, 0, 0];
const STATE = [...SETTINGS, ...Array<number>(32).fill(0), 0, 0, 240, 0, 1];

async function openPlugin(page: Page, look = 'pixels'): Promise<void> {
  await page.addInitScript(() => {
    const listeners: ((m: unknown) => void)[] = [];
    const said: unknown[] = [];
    Object.assign(window, {
      said,
      tell: (m: unknown) => listeners.forEach((f) => f(m)),
      __JUCE__: { backend: { emitEvent: (_: string, m: unknown) => said.push(m), addEventListener: (_: string, f: (m: unknown) => void) => listeners.push(f) } },
    });
  });
  const wave = new Float32Array(FRAMES).map((_, i) => 0.4 * Math.sin((2 * Math.PI * 220 * i) / SR));
  await page.route('**/take/*', (r) => r.fulfill({ body: Buffer.from(wave.buffer), contentType: 'application/octet-stream' }));
  await page.goto('/');
  await expect.poll(() => heard(page, 'ready')).toHaveLength(1);
  await tell(page, { store: { 'echolalia.look': look }, version: '9.9.9', session: '', monitor: 0.5 });
  await tell(page, { set: STATE.map((v, i) => [i, v]), take: { id: 1, name: 'Caught', sampleRate: SR, channels: 1, start: 24000, end: 36000 }, transport: [false, 0, 0, -1] });
  await expect.poll(() => heard(page, 'render')).not.toHaveLength(0);
}
const tell = (page: Page, m: object): Promise<void> => page.evaluate((x) => (window as unknown as { tell(m: unknown): void }).tell(x), m);
const heard = (page: Page, type: string): Promise<Said[]> => page.evaluate((t) => (window as unknown as { said: { type: string }[] }).said.filter((m) => m.type === t) as never, type);
async function answer(page: Page): Promise<void> {
  const { serial, start, end } = (await heard(page, 'render')).at(-1)!;
  await tell(page, { picture: { take: 1, serial, method: 1, start, end, sung: 57, shapes: Array<number>(7 * 64).fill(700) } });
}

test('shows what was caught, and draws its cascade', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openPlugin(page);
  await expect(page.getByText('CATCH', { exact: true })).toBeVisible();
  await expect(page.getByText('LOAD…')).toHaveCount(0);
  await expect(page.getByText('EXPORT…').filter({ visible: true })).toHaveCount(0);
  await expect(page.getByText('HOST', { exact: true })).toBeVisible();
  await answer(page);
  const seen = await page.evaluate(() => ({ selection: window.echolalia.selection, reps: window.echolalia.rendered!.plan.reps.map((r) => r.semitones), bpm: window.echolalia.params.bpm, busy: window.echolalia.busy }));
  expect(seen).toEqual({ selection: { start: 24000, end: 36000 }, reps: [-1, -3, -5, -7, -8, -10], bpm: 97, busy: false });
  expect(errors).toEqual([]);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
});

test('CATCH is a push button, HOLD a switch', async ({ page }) => {
  await openPlugin(page);
  await page.getByText('CATCH', { exact: true }).click();
  await expect.poll(() => heard(page, 'catch')).toMatchObject([{ down: true }, { down: false }]);
  await page.getByText('HOLD', { exact: true }).click();
  await expect(page.getByText('SAY IT', { exact: true })).toBeVisible();
  expect(await heard(page, 'set')).toMatchObject([{ index: 56, value: 1 }]);
});

test('says only what changed, and follows the host without answering back', async ({ page }) => {
  await openPlugin(page);
  const before = (await heard(page, 'render')).length;
  // automation
  await tell(page, { set: [[14, 40]] });
  expect(await page.evaluate(() => window.echolalia.params.decay)).toBe(40);
  expect(await heard(page, 'render')).toHaveLength(before);
  expect(await page.evaluate(() => window.echolalia.canUndo)).toBe(false);
  // a hand
  await page.evaluate(() => window.echolalia.set({ repeats: 9 }));
  expect((await heard(page, 'render')).at(-1)).toMatchObject({ take: 1, set: [[0, 9]] });
  // a preset that would stop the track does what a running track can do
  await page.getByText('Parenthesis').click();
  expect(await page.evaluate(() => window.echolalia.params.original)).toBe('cut');
});

test('plays through the host', async ({ page }) => {
  await openPlugin(page);
  await answer(page);
  await page.getByText('PLAY', { exact: true }).click();
  await expect.poll(() => heard(page, 'play')).toMatchObject([{ cascade: true }]);
  await tell(page, { transport: [true, 30000, 0.5, -1] });
  await expect(page.getByText('STOP', { exact: true })).toBeVisible();
  await page.getByText('HEAR IT', { exact: true }).click();
  await expect.poll(() => heard(page, 'play')).toMatchObject([{ cascade: true }, { cascade: false, src: 24000, length: 12000 }]);
});

for (const look of ['tongue', 'gob', 'throat'])
  test(`${look}: catches, holds and plays`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await openPlugin(page, look);
    await answer(page);
    expect(await heard(page, 'shape')).toEqual([{ type: 'shape', width: 1440, height: 930 }]);
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    await button('CATCH').click();
    await expect.poll(() => heard(page, 'catch')).toMatchObject([{ down: true }, { down: false }]);
    await button('HOLD').click();
    await expect(button('SAY IT')).toBeVisible();
    await button('ON BEAT').click();
    expect(await heard(page, 'set')).toMatchObject([{ index: 56, value: 1 }, { index: 59, value: 1 }]);
    await expect(page.getByLabel('What to catch')).toBeVisible();
    await expect(page.getByLabel('Longest catch')).toBeVisible();
    for (const absent of ['LOAD…', 'RECORD', 'DEMO', 'EXPORT…', 'TAP']) await expect(button(absent).filter({ visible: true })).toHaveCount(0);
    await button('PLAY').click();
    await expect.poll(() => heard(page, 'play')).toMatchObject([{ cascade: true }]);
    expect(errors).toEqual([]);
  });

test('another look gives the window another shape, and is remembered', async ({ page }) => {
  await openPlugin(page);
  await page.locator('#menubar .menu', { hasText: 'Look' }).click();
  await page.locator('.dropdown .item', { hasText: 'The Big Gob' }).click();
  expect((await heard(page, 'shape')).at(-1)).toEqual({ type: 'shape', width: 1440, height: 930 });
  expect((await heard(page, 'store')).at(-1)).toMatchObject({ key: 'echolalia.look', value: 'gob' });
});
