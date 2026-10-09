// Hybrid pipeline demo — one mutation goes
//   state → 3D → render passes → image job → photoreal hero
// with every hop observable in the trace and the world record.
//
//   npx tsx scripts/hybrid.mts            (dev server on :5173, real provider)
//   npx tsx scripts/hybrid.mts --mock     (stub the image endpoint)
//
// Requires the flag: the script sets localStorage imagine.hybrid=1
// before the app loads.

import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';

const chrome = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const mock = process.argv.includes('--mock');
const URL = process.env.IMAGINE_URL ?? 'http://localhost:5173';

const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(e.message));

// feature flag — the whole pipeline sits behind it
await page.addInitScript(() => localStorage.setItem('imagine.hybrid', '1'));

if (mock) await page.route('**/api/imagine/represent', (route) => route.fulfill({
  status: 200, contentType: 'application/json',
  body: JSON.stringify({ image: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' }),
}));

const input = page.getByRole('textbox', { name: 'Your thought' });
const say = async (t: string) => { await input.fill(t); await input.press('Enter'); };
const world = () => page.evaluate(() => {
  const h = JSON.parse(localStorage.getItem('imagine.history.v1') ?? '{}');
  return h.nodes?.find((n: { id: string }) => n.id === h.headId)?.world;
});
const trace = () => page.evaluate(() =>
  JSON.parse(localStorage.getItem('imagine.trace.v1') ?? '[]') as { kind: string; detail: string }[]);
const poll = async (fn: () => Promise<boolean>, ms = 60000, step = 800) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (await fn()) return true; await page.waitForTimeout(step); }
  return false;
};

try {
  await page.goto(URL);
  await page.waitForTimeout(1200);

  console.log('═ open: espresso machine (assembly path) ═');
  await say('i want to design a premium espresso machine');
  const opened = await poll(async () => (await world())?.objects?.length > 5, 90000);
  if (!opened) { console.log('  ✗ assembly never committed'); process.exit(1); }
  const w1 = await world();
  console.log(`  subject: ${w1.subject}  id: ${w1.subjectId}`);
  console.log(`  components: ${w1.objects.length}  stateVersion: ${w1.stateVersion}`);
  w1.objects.slice(0, 4).forEach((o: { name: string; v?: number }) => console.log(`    · ${o.name} v${o.v}`));

  console.log('\n═ mutate: "make it narrower" → geometry class → draft job ═');
  await say('make it narrower');
  await poll(async () => (await world())?.stateVersion > w1.stateVersion, 15000);
  const w2 = await world();
  console.log(`  stateVersion ${w1.stateVersion} → ${w2.stateVersion}  hash lands on the job`);

  // the settle is 1500ms — wait for the job trace to appear
  const jobDone = await poll(async () => {
    const t = await trace();
    return t.some((e) => e.kind === 'job' && /ready|failed|unavailable/.test(e.detail));
  }, 120000);
  const t = await trace();
  console.log('\n═ trace: route + job lifecycle ═');
  t.filter((e) => /route|job|frame/.test(e.kind)).slice(-8)
    .forEach((e) => console.log(`  ${e.kind.padEnd(7)} ${e.detail}`));

  const snap = await page.evaluate(() => (document.querySelector('canvas') ? 'spatial canvas live' : 'no canvas'));
  console.log(`\n  viewport: ${snap}`);
  console.log(`  job resolved: ${jobDone ? 'yes' : 'no (still settling/rendering)'}`);
  if (jobDone) await page.screenshot({ path: '/tmp/hybrid-hero.png' });

  // click-select: a click on the hero photo resolves through the ID
  // mask back to the component that occupies that pixel
  const box = await page.locator('.stage.spatial').boundingBox();
  if (box) {
    await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
    await page.waitForTimeout(400);
    const chip = await page.locator('.select-chip').textContent().catch(() => null);
    console.log(`  center click → ${chip ?? 'no entity under pixel'}`);
  }
  console.log('\n  page errors:', errors.length ? errors.join(' | ') : 'none');
} finally {
  await browser.close();
}
