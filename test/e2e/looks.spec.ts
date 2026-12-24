/** Every look is the whole app: the same things can be done in each, by hand and by keyboard. */
import { expect, test as base, type Page } from '@playwright/test';
import type {} from '../../src/main';

const test = base.extend<{ open: (look?: string) => Promise<Page> }>({
  open: async ({ page }, use) => {
    const problems: string[] = [];
    page.on('pageerror', (e) => problems.push(e.message));
    page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
    await page.setViewportSize({ width: 1440, height: 930 });
    await use(async (look) => {
      if (look) await page.addInitScript((l) => localStorage.setItem('echolalia.look', l), look);
      await page.goto('/');
      await ready(page);
      return page;
    });
    expect(problems).toEqual([]);
  },
});
const ready = (page: Page): Promise<unknown> => page.waitForFunction(() => window.echolalia?.rendered && !window.echolalia.busy);
const params = (page: Page) => page.evaluate(() => window.echolalia.params);
const look = (page: Page) => page.evaluate(() => document.documentElement.dataset.look);
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const wear = async (page: Page, name: string): Promise<void> => {
  await page.locator('#menubar .menu', { hasText: 'Look' }).click();
  await page.locator('.dropdown .item', { hasText: name }).first().click();
};

/** where to take hold of the second repetition, in a fresh window */
const SECOND = { tongue: [676, 392], gob: [597, 320], throat: [425, 600] } as const;

for (const id of ['tongue', 'gob', 'throat'] as const) {
  test(`${id}: has every control, whole and in reach`, async ({ open }) => {
    const page = await open(id);
    for (const name of ['Repeats', 'Tempo', 'Fragment start', 'Fragment length', 'Monitor level', 'Key', 'Rhythm', 'Harmony', 'Volume shape', 'Listen for', 'Presets']) await expect(page.getByLabel(name, { exact: true })).toBeVisible();
    await expect(page.locator('.knob:visible')).toHaveCount(13);
    for (const name of ['LOAD…', 'RECORD', 'DEMO', 'HEAR IT', 'SNAP', 'PLAY', 'LOOP', 'EXPORT…', 'TAP', 'FIND', 'DRAW PITCH', 'DRAW VOLUME', 'DRAW RHYTHM']) await expect(button(page, name)).toBeVisible();
    // nothing is cut off, covered or outside
    const wrong = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('#desk .btn, #desk .knob, #desk .msel, #desk .num')]
        .filter((e) => e.offsetParent)
        .filter((e) => {
          const r = e.getBoundingClientRect();
          const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight || e.scrollWidth > e.clientWidth + 2 || !e.contains(top);
        })
        .map((e) => e.textContent),
    );
    expect(wrong).toEqual([]);
  });

  test(`${id}: plays, types, turns and undoes`, async ({ open }) => {
    const page = await open(id);
    await button(page, 'PLAY').click();
    await expect.poll(() => page.evaluate(() => window.echolalia.live.level)).toBeGreaterThan(0.05);
    await expect(button(page, 'STOP')).toBeVisible();
    await page.keyboard.press('Space');
    await expect(button(page, 'PLAY')).toBeVisible();
    await page.getByLabel('Repeats', { exact: true }).focus();
    await page.keyboard.type('9');
    await page.keyboard.press('Enter');
    expect((await params(page)).repeats).toBe(9);
    // one key, one more
    await page.keyboard.press('ArrowUp');
    expect((await params(page)).repeats).toBe(10);
    const tempo = page.getByLabel('Tempo', { exact: true });
    const box = (await tempo.boundingBox())!;
    const { bpm } = await params(page);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    // taking hold of it changes nothing
    expect((await params(page)).bpm).toBe(bpm);
    await page.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2, { steps: 4 });
    await page.mouse.up();
    expect((await params(page)).bpm).toBeGreaterThan(bpm);
    await page.keyboard.press('Control+z');
    expect((await params(page)).bpm).toBe(bpm);
  });

  test(`${id}: a mouth pulled up sings higher, and the word can be marked`, async ({ open }) => {
    const page = await open(id);
    const before = await page.evaluate(() => window.echolalia.rendered!.plan.reps.map((r) => r.semitones));
    const [x, y] = SECOND[id];
    await page.waitForTimeout(400);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 30, { steps: 5 });
    await page.mouse.up();
    const { pattern, custom } = await params(page);
    expect(pattern).toBe('custom');
    expect(custom[1]).toBeGreaterThan(before[1]!);
    expect(custom[0]).toBe(before[0]);
    await page.keyboard.press('ArrowUp');
    expect((await params(page)).custom[1]).toBe(custom[1]! + 1);

    const wave = (await page.getByLabel('Waveform: drag to select the fragment to repeat').boundingBox())!;
    await page.mouse.move(wave.x + wave.width * 0.3, wave.y + wave.height / 2);
    await page.mouse.down();
    await page.mouse.move(wave.x + wave.width * 0.4, wave.y + wave.height / 2, { steps: 5 });
    await page.mouse.up();
    const s = await page.evaluate(() => ({ start: window.echolalia.selection.start / window.echolalia.frames, view: window.echolalia.frames }));
    expect(s.start).toBeGreaterThan(0.2);
    expect(s.start).toBeLessThan(0.45);
  });

  test(`${id}: draws the volume and the rhythm`, async ({ open }) => {
    const page = await open(id);
    const [x, y] = SECOND[id];
    await page.waitForTimeout(400);
    await page.keyboard.press('v');
    await expect(button(page, 'DRAW VOLUME')).toHaveClass(/\bon\b/);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + 40, { steps: 5 });
    await page.mouse.up();
    let p = await params(page);
    expect([p.volume, p.pattern]).toEqual(['draw', 'down']);
    expect(p.levels[1]).toBeLessThan(p.levels[0]! - 10);
    await button(page, 'DRAW RHYTHM').click();
    await page.mouse.click(x, y);
    expect((await params(page)).steps.slice(0, 3)).toEqual(['note', 'hold', 'note']);
    await ready(page);
    await page.mouse.click(x, y);
    expect((await params(page)).steps[1]).toBe('rest');
    // and it stays that way in another look
    await wear(page, 'Pixels');
    await expect(button(page, 'DRAW RHYTHM')).toHaveClass(/\bon\b/);
  });

  test(`${id}: listens for drums`, async ({ open }) => {
    const page = await open(id);
    await button(page, 'DEMO').click();
    await expect.poll(() => page.evaluate(() => window.echolalia.listen)).toBe('snare');
    await expect(page.getByRole('combobox', { name: 'Listen for' })).toHaveText(/Snares/);
    await page.getByRole('combobox', { name: 'Listen for' }).click();
    await page.getByRole('option', { name: 'Kicks', exact: true }).click();
    expect(await page.evaluate(() => window.echolalia.listen)).toBe('kick');
    await button(page, 'FIND').click();
    await expect(page.getByRole('status')).toContainText('BPM');
  });

  test(`${id}: 32 repetitions, all the way up and down`, async ({ open }) => {
    const page = await open(id);
    await page.evaluate(() => window.echolalia.set({ pattern: 'custom', repeats: 32, custom: Array.from({ length: 32 }, (_, i) => (i % 2 ? 24 : -24)), sync: false }));
    await ready(page);
    await expect(page.getByLabel('Spacing', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Tempo', { exact: true })).toBeHidden();
    await expect(button(page, 'TAP')).toBeHidden();
  });
}

test('starts with the tongue; another look goes on playing and is there after a reload', async ({ open }) => {
  const page = await open();
  expect(await look(page)).toBe('tongue');
  await page.evaluate(() => window.echolalia.set({ repeats: 7 }));
  await ready(page);
  await button(page, 'PLAY').click();
  await expect.poll(() => page.evaluate(() => window.echolalia.live.playing)).toBe(true);
  for (const [name, id] of [['The Big Gob', 'gob'], ['Down the Throat', 'throat'], ['Pixels', 'pixels'], ['Long Tongue', 'tongue'], ['Down the Throat', 'throat']] as const) {
    await wear(page, name);
    expect(await look(page)).toBe(id);
    await expect(button(page, 'STOP')).toBeVisible();
    expect(await page.evaluate(() => [window.echolalia.live.playing, window.echolalia.params.repeats])).toEqual([true, 7]);
  }
  await page.reload();
  await ready(page);
  expect(await look(page)).toBe('throat');
  expect((await params(page)).repeats).toBe(7);
});
