import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import { existsSync } from 'node:fs';

(globalThis as any).__IMAGINE_CONSTRUCT = true;

const chrome = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
const errs: string[] = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.addInitScript(() => { (globalThis as any).__IMAGINE_CONSTRUCT = true; });
let generationRequests = 0;
await page.route(/\/api\/imagine\/|pollinations\.ai|googleapis\.com/, (r) => {
  if (/\/represent|generateContent|pollinations/.test(r.request().url())) generationRequests++;
  return r.fulfill({ status: 503, contentType: 'application/json', body: '{"configured":false}' });
});
await page.goto('http://localhost:5199/legacy');
const input = page.getByRole('textbox', { name: 'Your thought' });
const say = async (t: string) => { await input.fill(t); await input.press('Enter'); await page.waitForTimeout(1600); };
const storedWorld = () => page.evaluate(() => {
  const h = JSON.parse(localStorage.getItem('imagine.history.v1')!);
  return h.nodes.find((n: any) => n.id === h.headId).world;
});

// ── the entry chip is a real starting point ─────────────────────
await expect(page.locator('.begin-chip').first()).toBeVisible({ timeout: 15000 });
await page.locator('.begin-chip', { hasText: 'a marble run' }).click();
const canvas = page.locator('canvas.spatial-canvas');
await expect(canvas).toBeVisible({ timeout: 15000 });
await expect(page.locator('.marble-status')).toContainText('Marble table', { timeout: 15000 });
await page.waitForTimeout(1400);
const w0 = await storedWorld();
assert.equal(w0.subject, 'a marble run');
const names = w0.objects.map((o: any) => o.name);
for (const n of ['table', 'ball', 'goal', 'ramp-1', 'ramp-2', 'ramp-3', 'peg-1', 'rim-left', 'rim-right', 'rim-top'])
  assert.ok(names.includes(n), `missing ${n}`);
console.log('MARBLE ASSEMBLY OK —', names.length, 'entities');
await page.screenshot({ path: '/tmp/imagine-marble-rest.png' });

// ── selection + a real pointer drag → canonical offset ──────────
const bounds = (await canvas.boundingBox())!;
await page.mouse.click(bounds.x + bounds.width * 0.5, bounds.y + bounds.height * 0.5);
await page.waitForTimeout(400);
const sel = await page.locator('.select-chip').textContent().catch(() => '');
console.log('selected:', sel);
await page.mouse.move(bounds.x + bounds.width * 0.5, bounds.y + bounds.height * 0.5);
await page.mouse.down();
await page.mouse.move(bounds.x + bounds.width * 0.56, bounds.y + bounds.height * 0.56, { steps: 14 });
await page.mouse.up();
await page.waitForTimeout(1800);   // gesture commits coalesce ~900ms
const w1 = await storedWorld();
const changed = w1.objects.filter((o: any) => {
  const b = w0.objects.find((x: any) => x.id === o.id);
  if (!b) return false;
  const off = (o.offset ?? [0, 0, 0]).some((v: number, i: number) => Math.abs(v - (b.offset?.[i] ?? 0)) > 0.005);
  const rot = Math.abs((o.rotateY ?? 0) - (b.rotateY ?? 0)) > 0.005;
  const scl = Math.abs((o.sizeScale ?? 1) - (b.sizeScale ?? 1)) > 0.005;
  return off || rot || scl;
});
assert.ok(changed.length, 'the pointer gesture wrote a canonical transform');
console.log('gesture changed:', changed.map((o: any) => o.name).join(','));
await page.screenshot({ path: '/tmp/imagine-marble-dragged.png' });

// ── release → a recorded run, not an animation ──────────────────
await say('release the marble');
await expect(page.locator('.flight')).toBeVisible({ timeout: 15000 });
await expect(page.locator('.flight-metrics')).toContainText(/goal|rest|edge|rolling/i);
await expect(page.locator('.marble-track')).toBeVisible();
const tRead = page.locator('.track-read em').last();
await page.getByRole('button', { name: 'Play trajectory' }).click();
await page.waitForTimeout(1400);
const t0 = await tRead.textContent();
console.log('playing:', t0);
expect(t0).toMatch(/t\+\d/);
await page.screenshot({ path: '/tmp/imagine-marble-midrun.png' });
await page.getByRole('button', { name: 'Pause' }).click();
const tp = await tRead.textContent();
await page.waitForTimeout(600);
expect(await tRead.textContent()).toBe(tp);
// event seek — release/hit/goal/miss whatever the record holds
const ev = page.locator('.ev-seek').first();
await ev.click();
await page.waitForTimeout(300);
expect(await tRead.textContent()).toMatch(/t\+\d/);
console.log('PLAYBACK OK —', await ev.textContent());

// ── change the setup → a new recorded run, the old one marked stale ──
await say('tilt it back 18 degrees');
await page.waitForTimeout(1400);
await expect(page.locator('.chip-stale').first()).toBeVisible({ timeout: 8000 });
const chips = page.locator('.run-chip');
const n = await chips.count();
assert.ok(n >= 2, 'a steeper table produced a second recorded run');
const m2 = await page.locator('.flight-metrics').innerText();
console.log('after re-tilt:', m2.replace(/\s+/g, ' ').slice(0, 140));
const w2 = await storedWorld();
const sims = w2.simulations.filter((s: any) => s.model === 'marble');
assert.ok(sims.length >= 2, 'two marble runs on record');
assert.notEqual(sims.at(-1).configSnapshot.tilt, sims.at(-2).configSnapshot.tilt);
// compare overlay — shared speed axis, event markers both sides
if (await page.locator('.cmp-open').count()) {
  await page.locator('.cmp-open').click();
  await page.waitForTimeout(600);
  await expect(page.locator('.cmp-overlay')).toBeVisible();
  const dots = await page.locator('.ov-ev').count();
  assert.ok(dots >= 2, 'event markers on the shared overlay');
  console.log('COMPARE OK —', dots, 'event markers');
  await page.screenshot({ path: '/tmp/imagine-marble-compare.png' });
}

// ── persistence — the world and its runs survive a reload ────────
await page.reload();
await expect(canvas).toBeVisible({ timeout: 15000 });
const w3 = await storedWorld();
assert.equal(w3.objects.length, w1.objects.length);
assert.ok(w3.simulations.filter((s: any) => s.model === 'marble').length >= 2);
console.log('PERSISTENCE OK — assembly + runs restored');

// the hero-image pass is opportunistic polish — the whole journey must
// succeed with providers answering 503 (asserted by every step above);
// log the attempt count, never depend on it
console.log(`provider attempts (all mocked 503): ${generationRequests}`);
expect(errs).toEqual([]);
console.log('MARBLE JOURNEY PASSED — full flow with providers down, 0 page errors');
await browser.close();
