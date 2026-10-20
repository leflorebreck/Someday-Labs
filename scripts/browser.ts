import { chromium, expect } from '@playwright/test';
import { existsSync } from 'node:fs';
import type { ImaginationState } from '../src/core/types';

const live = process.argv.includes('--live');
const chrome = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('response', (r) => {
  if (/pollinations\.ai/.test(r.url())) console.log(`Image service HTTP ${r.status()}`);
});
if (!live) {
  await page.route(/https:\/\/(?:image|gen)\.pollinations\.ai\//, (route) => route.fulfill({ status: 403, contentType: 'application/json', body: '{}' }));
  // simulate "no image credential configured" — a configured but
  // quota-dead key must not leak into fixture assertions
  await page.route('**/api/imagine/*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"configured":false}' }));
}
const input = page.getByRole('textbox', { name: 'Your thought' });
const say = async (text: string) => {
  await input.fill(text);
  await input.press('Enter');
  // interpretation + the 900ms commit coalesce — read too early and
  // localStorage still holds the previous head
  await page.waitForTimeout(1400);
};
const world = () => page.evaluate(() => {
  const h = JSON.parse(localStorage.getItem('imagine.history.v1') ?? '{}');
  return h.nodes?.find((n: { id: string }) => n.id === h.headId)?.world as ImaginationState | undefined;
});
try {
  // the legacy app this suite drives now lives at /legacy — the
  // Obsidian shell is covered by scripts/shell-smoke.mts
  await page.goto((process.env.IMAGINE_URL ?? 'http://localhost:4173') + '/legacy');
  await expect(input).toBeVisible();
  await page.screenshot({ path: '/tmp/imagine-welcome.png' });
  await say('I want a premium sparkling water brand');
  const identity = (await world())?.subjectId;
  expect(identity).toBeTruthy();
  if (live) {
    await expect.poll(async () => await page.locator('.thought-status').textContent() === 'Your current view' || await page.locator('.view-notice').isVisible(), { timeout: 110000 }).toBe(true);
    await page.screenshot({ path: '/tmp/imagine-live-product.png' });
    await expect(page.locator('.thought-status')).toHaveText('Your current view');
    console.log('Live product frame received; inspect screenshot for visual quality.');
    await say('make it a watercolor');
    await expect(page.locator('.thought-status')).toHaveText('Your current view', { timeout: 110000 });
    await page.screenshot({ path: '/tmp/imagine-live-watercolor.png' });
  } else {
    // product → spatial channel: a real scene, live on canvas, orbitable.
    // the image service is not consulted — nothing regenerates pixels.
    await expect(page.locator('.spatial-canvas')).toBeVisible({ timeout: 20000 });
    await expect(page.locator('.thought-status')).toHaveText('Your current view', { timeout: 20000 });
    await say('Make the bottle white');
    await say('Make the liquid red');
    await say('Give it a silver cap');
    await say('Put it on a grocery shelf');
    await say('Actually, make the bottle shorter');
    let w = (await world())!;
    expect(w.subjectId).toBe(identity);
    expect(w.objects.find((o) => o.name === 'bottle')?.descriptors).toEqual(expect.arrayContaining(['white', 'shorter']));
    expect(w.objects.find((o) => o.name === 'liquid')?.descriptors).toContain('red');
    expect(w.objects.find((o) => o.name === 'cap')?.descriptors).toContain('silver');
    await page.screenshot({ path: '/tmp/imagine-product-preview.png' });
    await say('give me three directions');
    await expect(page.locator('.possibility')).toHaveCount(3);
    await page.screenshot({ path: '/tmp/imagine-directions.png' });
    await say('the second one');
    expect((await world())?.direction).toBe('modern');
    await say('What if this were sold in Paris?');
    await expect(page.getByText('Possible future — based on your assumptions', { exact: true })).toBeVisible();
    expect((await world())?.environment.location).toBe('Paris');
    await say('go back');
    expect((await world())?.environment.location).toMatch(/grocery shelf/i);
    await say('What would this look like in a luxury grocery store?');
    expect((await world())?.environment.location).toMatch(/luxury grocery store/i);
    await say('make it real');
    await expect(page.getByRole('region', { name: 'Develop this idea' })).toBeVisible();
    // the panel leads with one question; the rest live under "the rest can unfold"
    await page.locator('.development-notes > summary').click();
    await page.getByRole('button', { name: 'Target price point?' }).click();
    await page.getByRole('button', { name: 'premium', exact: true }).click();
    w = (await world())!;
    await page.waitForTimeout(1200);
    w = (await world())!;
    expect(w.development?.decisions[1].status).toBe('resolved');
    expect(w.development?.decisions[0].status).toBe('open');
    await page.screenshot({ path: '/tmp/imagine-development.png' });
    await page.getByRole('button', { name: 'Back to imagining' }).click();
    await say('save this as water concept');
    await page.reload();
    expect((await world())?.subjectId).toBe(identity);
    // the spatial snapshot persists like any final frame
    await expect(page.locator('.stage img')).toHaveCount(1, { timeout: 20000 });
    await say('start over');
    await expect(page.locator('.stage img')).toHaveCount(0);
    await say('I want to open a small Italian restaurant in Oxford');
    await say('Make the bar longer');
    await say('Make it nighttime');
    w = (await world())!;
    expect(w.subject).toBe('small italian restaurant');
    expect(w.characters).toHaveLength(0);
    expect(w.objects.find((o) => o.name === 'bar')?.descriptors).toContain('longer');
    expect(w.environment.timeOfDay).toBe('night');
    await say('What if this were in New York?');
    await page.screenshot({ path: '/tmp/imagine-future.png' });
    await say('go back');
    expect((await world())?.environment.location).toBe('Oxford');
    await say('start over');
    await say('A woman walks into a train station in New York at midnight');
    w = (await world())!;
    expect(w.subject).toBe('train station');
    expect(w.characters).toHaveLength(1);
    // story frames stay on the image channel — and the mock failing
    // means the honest rough-preview state, not a fake photograph
    await expect(page.locator('.view-notice')).toContainText('A rough sketch');
    await say('Actually, she never enters');
    expect((await world())?.narrative.currentScene).toBe('she never enters');
    await page.screenshot({ path: '/tmp/imagine-story.png' });
    await say('Show me what this company could look like five years from now');
    await expect(page.getByText('Possible future — based on your assumptions', { exact: true })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(input).toBeVisible();
    const composer = await page.locator('.invitation').boundingBox();
    expect(composer && composer.x >= 0 && composer.x + composer.width <= 390).toBe(true);
    await page.screenshot({ path: '/tmp/imagine-mobile.png' });
    await page.getByRole('button', { name: 'Earlier' }).click();
    await expect(page.getByRole('dialog', { name: 'Earlier' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByRole('button', { name: 'Close Earlier' }).click();
    await say('start over');
    await page.unroute(/https:\/\/(?:image|gen)\.pollinations\.ai\//);
    let imageRequests = 0;
    await page.route(/https:\/\/(?:image|gen)\.pollinations\.ai\//, (route) => {
      imageRequests++;
      return route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450"><rect width="800" height="450" fill="#222"/><text x="40" y="200" fill="white">Transport test fixture, not generated imagery</text></svg>' });
    });
    await say('imagine a teapot');
    await expect(page.locator('.thought-status')).toHaveText('Your current view');
    const imageSrc = await page.locator('.stage img').last().getAttribute('src');
    expect(imageSrc).toMatch(/^data:image\//);
    const countBeforeReload = imageRequests;
    await page.reload();
    await expect(page.locator('.stage img').last()).toHaveAttribute('src', imageSrc!);
    await expect(page.locator('.thought-status')).toHaveText('Your current view');
    expect(imageRequests).toBe(countBeforeReload);
    await say('give me three directions');
    await expect(page.locator('.possibility')).toHaveCount(3);
    const cards = await page.locator('.possibility-spread').boundingBox();
    expect(cards && cards.x >= 0 && cards.x + cards.width <= 390).toBe(true);
    console.log('Browser checks passed: product mutations, directions, future/return, development, save/reload, clear, restaurant, story, mobile, durable final-frame transport. Imagery uses explicit test fixtures or mocked failures.');
  }
  expect(errors).toEqual([]);
} finally {
  await browser.close();
}
