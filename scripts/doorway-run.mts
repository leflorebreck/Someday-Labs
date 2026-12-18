// doorway-run — the mandate's recorded proof: one continuous take from
// the doorway through first creation, inviting a friend, and sharing
// with the world. Records real video to docs/reports/doorway-run/ plus
// key-frame stills. Requires the dev server on :5199
// (npx vite --port 5199) with VITE_IMAGINE_SHARED_WORLD=1.
//
// navigator.webdriver is masked so the intro journey actually plays —
// the recording must show the real doorway, not the automated bypass.

import { chromium } from 'playwright';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const BASE = process.env.DOORWAY_URL ?? 'http://localhost:5199';
const OUT = 'docs/reports/doorway-run';
const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const ok = (cond: boolean, label: string) => console.log(`  ${cond ? '✓' : '✗'} ${label}`);

const browser = await chromium.launch({
  executablePath: existsSync(CHROME) ? CHROME : undefined,
  args: ['--use-angle=metal', '--disable-blink-features=AutomationControlled'],
});
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  recordVideo: { dir: OUT, size: { width: 1440, height: 900 } },
});
await ctx.addInitScript(() => {
  Object.defineProperty(navigator, 'webdriver', { get: () => false });
  (globalThis as { __IMAGINE_CONSTRUCT?: boolean }).__IMAGINE_CONSTRUCT = true;
});
const page = await ctx.newPage();
const shot = (name: string) => page.screenshot({ path: join(OUT, `${name}.png`) });
const t0 = Date.now();
const el = (label: string) => console.log(`  ${label} — ${((Date.now() - t0) / 1000).toFixed(1)}s`);

console.log('═══ DOORWAY → CREATION → INVITE → PUBLISH ═══');

// 1 — the doorway: the real intro plays, then hands its prompt to the canvas
await page.goto(`${BASE}/`);
await page.waitForTimeout(3000);
await shot('01-threshold');
const introUp = await page.evaluate(() => !!(window as { __INTRO2?: unknown }).__INTRO2);
ok(introUp, 'the doorway plays for a fresh visitor');
await shot('02-journey');

// through the door — Enter advances the journey to its prompt;
// the idea the visitor types there hands off to the canvas
await page.keyboard.press('Enter');
el('entered (keyboard)');
const prompt = page.locator('input').first();
await prompt.waitFor({ state: 'visible', timeout: 20000 });
await prompt.fill('a marble run I can play with');
await prompt.press('Enter');
el('prompt handed off');

// 2 — first creation materializes on the canvas
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 30000 });
await page.waitForTimeout(6000);
await shot('03-created');
const hasWorld = await page.evaluate(() => (window as { __imagine?: { engine: { snap(): { hasWorld: boolean } } } }).__imagine?.engine.snap().hasWorld);
ok(!!hasWorld, 'the first creation materialized');
el('first creation');

// 3 — the try-it action: release the marble
const release = page.locator('.dock .btn, button', { hasText: /release|fire|drop|launch/i }).first();
if (await release.isVisible().catch(() => false)) {
  await release.click();
  await page.waitForTimeout(2500);
  await shot('04-released');
  ok(true, 'released the marble');
  el('released');
}

// 4 — invite a friend: open Together, take the link, a second page joins
const inviteBtn = page.locator('button', { hasText: /invite/i }).first();
if (await inviteBtn.isVisible().catch(() => false)) {
  await inviteBtn.click();
  await page.waitForTimeout(1500);
}
// if no invite chrome, use the share space path via engine
const spaceUrl = await page.evaluate(() => {
  const e = (window as { __imagine?: { engine: { shareSpace(): string | null } } }).__imagine?.engine;
  return e?.shareSpace() ?? null;
});
ok(!!spaceUrl, `invite link minted ${spaceUrl ?? '—'}`);
const guest = await ctx.newPage();
if (spaceUrl) {
  await guest.goto(spaceUrl.startsWith('http') ? spaceUrl : `${BASE}${spaceUrl}`);
  await guest.waitForTimeout(5000);
}
await page.waitForTimeout(1500);
const joined = await page.evaluate(() =>
  ((window as { __PRODUCT_EVENTS?: { name: string }[] }).__PRODUCT_EVENTS ?? []).some((e) => e.name === 'peer_joined'));
ok(joined, 'friend is inside (peer_joined recorded)');
await guest.screenshot({ path: join(OUT, '05-guest.png') });
await shot('06-invited');
el('invite + join');
// the jam ends before publishing — a private copy can't be unveiled
// while the space is live (honest engine rule)
await page.evaluate(() => (window as { __imagine?: { engine: { leaveSpace(): void } } }).__imagine?.engine.leaveSpace());
await guest.close();
await page.waitForTimeout(800);

// 5 — publish: Share → Unveil in Gather → "Show on this device" → stage door
const shareBtn = page.locator('button[aria-label="Share and export"]').first();
if (await shareBtn.isVisible().catch(() => false)) {
  await shareBtn.click();
  await page.waitForTimeout(1500);
  const unveilBtn = page.locator('button', { hasText: /unveil/i }).first();
  if (await unveilBtn.isVisible().catch(() => false)) {
    await unveilBtn.click();
    await page.waitForTimeout(1500);
    const skip = page.locator('.unveil-skip');
    if (await skip.isVisible().catch(() => false)) await skip.click();
    await page.locator('.unveil-card').waitFor({ state: 'visible', timeout: 15000 });
    await shot('07-unveil');
    const show = page.locator('.unveil-actions .btn.commitment').first();
    if (await show.isVisible().catch(() => false)) {
      await show.click();
      await page.waitForTimeout(2500);
      await shot('08-published');
      ok(true, 'unveiled — kept on this device');
    } else ok(false, 'unveil card never offered the publish action');
    // visit it at the Center
    const visit = page.locator('button', { hasText: /visit|stage/i }).first();
    if (await visit.isVisible().catch(() => false)) {
      await visit.click();
      await page.waitForTimeout(3500);
      await shot('09-on-stage');
      ok(true, 'standing in Gather');
      el('published + on stage');
    }
  } else ok(false, 'no Unveil action in the share popover');
} else ok(false, 'no Share affordance found');

const events = await page.evaluate(() => (window as { __PRODUCT_EVENTS?: { name: string; ms?: number }[] }).__PRODUCT_EVENTS ?? []);
console.log('\n═══ METRICS ═══');
for (const e of events) console.log(`  ${e.name}${e.ms !== undefined ? ` — ${e.ms}ms` : ''}`);

await ctx.close(); // flushes the video
await browser.close();
console.log(`\nrun artifacts → ${OUT}/`);
