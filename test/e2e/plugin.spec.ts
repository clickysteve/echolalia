/** The same page inside the plugin: here with a stand-in for the plugin's side of the conversation. */
import { expect, test, type Page } from '@playwright/test';
import { DEFAULT_PARAMS } from '../../src/engine/params';
import { encodeParams, PARAM_IDS, VALUE_COUNT } from '../../src/engine/wasm';

const SR = 48000;
const FRAMES = SR;

interface Said {
  type: string;
  [key: string]: unknown;
}

/** The plugin's own settings, in the order of EcholaliaProcessor::Extra. */
const EXTRAS = { hold: 0, find: 0, longest: 240, beat: 0, listen: 1, when: 0, source: 0, gap: 200, sens: 50, which: 0, every: 1, bars: 2, onBeat: 1, chance: 100, lasts: 2, fill: 2, overlap: 0 };
const extra = (id: keyof typeof EXTRAS): number => VALUE_COUNT + Object.keys(EXTRAS).indexOf(id);
/** The settings as numbers, in the engine's order, then the extras, "the host has a tempo" and "it has a sidechain". */
const STATE = [...encodeParams({ ...DEFAULT_PARAMS, bpm: 97 }), ...Object.values(EXTRAS), 1, 0];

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
  await tell(page, { set: STATE.map((v, i) => [i, v]), take: { id: 1, name: 'Caught', sampleRate: SR, channels: 1, start: 24000, end: 36000 }, transport: [false, 0, 0, -1, false] });
  await expect.poll(() => heard(page, 'render')).not.toHaveLength(0);
}
const tell = (page: Page, m: object): Promise<void> => page.evaluate((x) => (window as unknown as { tell(m: unknown): void }).tell(x), m);
const heard = (page: Page, type: string): Promise<Said[]> => page.evaluate((t) => (window as unknown as { said: { type: string }[] }).said.filter((m) => m.type === t) as never, type);
async function answer(page: Page): Promise<void> {
  const { serial, start, end } = (await heard(page, 'render')).at(-1)!;
  await tell(page, { picture: { take: 1, serial, method: 1, start, end, note: 57, song: -1, shapes: Array<number>(7 * 64).fill(700) } });
}

test('shows what was caught, and draws its cascade', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openPlugin(page);
  await expect(page.getByText('CATCH', { exact: true })).toBeVisible();
  await expect(page.getByText('LOAD…')).toHaveCount(0);
  await expect(page.getByText('EXPORT…').filter({ visible: true })).toHaveCount(0);
  await expect(page.getByText('FROM HOST', { exact: true })).toBeVisible();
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
  expect(await heard(page, 'set')).toMatchObject([{ index: extra('hold'), value: 1 }]);
});

test('says only what changed, and follows the host without answering back', async ({ page }) => {
  await openPlugin(page);
  const before = (await heard(page, 'render')).length;
  // automation
  await tell(page, { set: [[PARAM_IDS.indexOf('decay'), 40]] });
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
  await tell(page, { transport: [true, 30000, 0.5, -1, true] });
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
    expect(await heard(page, 'set')).toMatchObject([{ index: extra('hold'), value: 1 }, { index: extra('beat'), value: 1 }]);
    // what sets it off, on a card of its own
    const card = page.getByRole('region', { name: 'When', exact: true });
    await expect(card).toBeHidden();
    await button('WHEN: PHRASES').click();
    await expect(card.getByLabel('Gap')).toBeVisible();
    await expect(card.getByLabel('Which hits')).toBeHidden();
    await card.getByText('Hits', { exact: true }).click();
    await choose(page, 'Which hits', 'Snares');
    await choose(page, 'How often', '2nd hit');
    await card.getByText('Bars', { exact: true }).click();
    await expect(button('WHEN: BARS')).toBeVisible();
    await expect(card.getByLabel('On which beat')).toBeVisible();
    await choose(page, 'How long it goes on', 'To fill');
    await choose(page, 'Fill', '1/2 bar');
    expect((await heard(page, 'set')).slice(2).map(({ index, value }) => [index, value])).toEqual([[extra('when'), 1], [extra('which'), 2], [extra('every'), 2], [extra('when'), 2], [extra('lasts'), 1], [extra('fill'), 1]]);
    // nothing on it is cut off or outside
    expect(await card.evaluate((c) => [...c.querySelectorAll<HTMLElement>('.btn, .msel, .num, .knob')].filter((e) => e.offsetParent && (e.scrollWidth > e.clientWidth + 2 || !e.contains(document.elementFromPoint(e.getBoundingClientRect().x + e.getBoundingClientRect().width / 2, e.getBoundingClientRect().y + e.getBoundingClientRect().height / 2)))).map((e) => e.textContent))).toEqual([]);
    await tell(page, { transport: [false, 0, 0, -1, true, -1] });
    await expect(page.locator('.lamp.lit')).toHaveCount(1);
    await card.getByText('✕').click();
    await expect(card).toBeHidden();
    await expect(page.getByLabel('What to catch')).toBeVisible();
    await expect(page.getByLabel('Longest catch')).toBeVisible();
    for (const absent of ['LOAD…', 'RECORD', 'DEMO', 'EXPORT…', 'TAP', 'FIND']) await expect(button(absent).filter({ visible: true })).toHaveCount(0);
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

const choose = async (page: Page, name: string, option: string): Promise<void> => {
  await page.getByRole('combobox', { name, exact: true }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
};

test('WHEN: a snare on the sidechain, then the bars', async ({ page }) => {
  await openPlugin(page);
  const box = page.getByRole('region', { name: 'WHEN' });
  await expect(box.getByLabel('Gap')).toBeVisible();
  await expect(box.getByLabel('Which hits')).toBeHidden();
  await box.getByText('HITS', { exact: true }).click();
  await choose(page, 'Which hits', 'SNARES');
  await expect(box.getByText('UNTIL THE NEXT HIT')).toBeVisible();
  await choose(page, 'What it listens to', 'SIDECHAIN');
  await expect(box.getByText('UNTIL SUNG OVER')).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Nothing is connected to the sidechain');
  await choose(page, 'How often', '2ND HIT');
  expect((await heard(page, 'set')).map(({ index, value }) => [index, value])).toEqual([[extra('when'), 1], [extra('which'), 2], [extra('source'), 1], [extra('every'), 2]]);
  if (process.env.SHOT2) await page.screenshot({ path: process.env.SHOT2 });
  await box.getByText('BARS', { exact: true }).click();
  await choose(page, 'How often', '4 BARS');
  await choose(page, 'How long it goes on', 'TO FILL');
  await choose(page, 'Fill', '1/2 BAR');
  expect((await heard(page, 'set')).slice(4).map(({ index, value }) => [index, value])).toEqual([[extra('when'), 2], [extra('bars'), 4], [extra('lasts'), 1], [extra('fill'), 1]]);
  if (process.env.SHOT3) await page.screenshot({ path: process.env.SHOT3 });
  // the host can turn them too
  await tell(page, { set: [[extra('when'), 3], [extra('listen'), 0]] });
  await expect(box.getByLabel('How often')).toBeHidden();
  await tell(page, { transport: [false, 0, 0, -1, true] });
  await expect(page.locator('.lamp.lit')).toHaveCount(1);
});

test('the next catch by itself keeps what can be undone', async ({ page }) => {
  await openPlugin(page);
  await page.evaluate(() => window.echolalia.set({ repeats: 9 }));
  await page.evaluate(() => window.echolalia.select({ start: 1000, end: 9000 }));
  await tell(page, { take: { id: 2, name: 'Caught', sampleRate: SR, channels: 1, start: 20000, end: 30000 } });
  await expect.poll(() => page.evaluate(() => window.echolalia.selection.start)).toBe(20000);
  const after = await page.evaluate(() => {
    const a = window.echolalia;
    const seen = [a.params.repeats, a.undo(), a.params.repeats, a.selection.start, a.undo(), a.redo(), a.params.repeats];
    return seen;
  });
  expect(after).toEqual([9, true, 6, 20000, false, true, 9]);
});

test('BARS: a loop with the lines of the song, and a click keeps the sound that is there', async ({ page }) => {
  await openPlugin(page);
  // one bar of 240 bpm, from its beginning
  const take = { name: 'Caught', sampleRate: SR, channels: 1, start: 36000, end: 40000, place: [0, 4, 1, SR / 4] };
  await tell(page, { set: [[extra('when'), 2]], take: { id: 2, ...take }, transport: [false, 0, 0, -1, true, 30000] });
  await expect.poll(() => page.evaluate(() => window.echolalia.selection.start)).toBe(36000);
  await expect(page.getByText('LAST SOUND', { exact: true })).toBeVisible();
  await expect(page.getByText('UNTIL SUNG OVER')).toBeHidden();
  expect((await heard(page, 'set')).filter((m) => m.index === extra('hold'))).toEqual([]);
  if (process.env.SHOT4) await page.screenshot({ path: process.env.SHOT4 });
  const wave = page.getByLabel('Waveform: drag to select the fragment to repeat');
  const box = (await wave.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.1, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height / 2, { steps: 4 });
  await page.mouse.up();
  expect((await heard(page, 'set')).at(-1)).toMatchObject({ index: extra('hold'), value: 1 });
  await expect(page.getByRole('status')).toContainText('comes back in every round');
  const chosen = await page.evaluate(() => window.echolalia.selection);
  expect(chosen.start).toBeLessThan(20000);
  await expect.poll(async () => (await heard(page, 'render')).at(-1)).toMatchObject({ take: 2, ...chosen });
});
