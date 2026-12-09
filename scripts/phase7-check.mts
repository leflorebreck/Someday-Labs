// Phase 7 browser gate — Scenario 4 against a live dev server:
//   npx vite --port 5199   (separate shell)
//   npx tsx scripts/phase7-check.mts
//
// "Create a café business model with three pricing tiers and let me
// adjust operating costs" → a typed ledger lands on state → the
// panel reads tiers/costs/totals → stated edits auto-rerun (rent,
// whole-ledger scale, tier add/remove) → the run ledger compares →
// persistence. Provider endpoints are mocked 503 — the whole flow
// must succeed with image services down. Screenshots to
// docs/screens/phase7/.

import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import { existsSync, mkdirSync } from 'node:fs';

const OUT = 'docs/screens/phase7';
mkdirSync(OUT, { recursive: true });

const chrome = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
const errs: string[] = [];
page.on('pageerror', (e) => errs.push(e.message));
let generationRequests = 0;
await page.route(/\/api\/imagine\/|pollinations\.ai|googleapis\.com/, (r) => {
  if (/\/represent|generateContent|pollinations/.test(r.request().url())) generationRequests++;
  return r.fulfill({ status: 503, contentType: 'application/json', body: '{"configured":false}' });
});
await page.goto('http://localhost:5199/legacy');
const input = page.getByRole('textbox', { name: 'Your thought' });
const say = async (t: string) => { await input.fill(t); await input.press('Enter'); await page.waitForTimeout(1800); };
const storedWorld = () => page.evaluate(() => {
  const h = JSON.parse(localStorage.getItem('imagine.history.v1')!);
  return h.nodes.find((n: any) => n.id === h.headId).world;
});

// ── the scenario lands a ledger, not a room ───────────────────
await say('Create a café business model with three pricing tiers and let me adjust operating costs');
const panel = page.locator('.biz-panel');
await expect(panel).toBeVisible({ timeout: 15000 });
const w0 = await storedWorld();
assert.equal(w0.subject, 'café business model');
assert.equal(w0.mode, 'business');
assert.ok(!w0.space, 'no room spec — the model is the subject');
assert.equal(w0.business.tiers.length, 3, 'three pricing tiers');
assert.ok(w0.business.costs.length >= 3, 'cost lines authored');
assert.equal(w0.simulations[0].model, 'business');
assert.ok(w0.business.tiers.every((t: any) => t.source === 'stated' || t.source === 'assumed'), 'provenance on every number');
const tierRows = await page.locator('.biz-tier').count();
assert.equal(tierRows, 3, 'the panel shows the three tiers');
const panelText = await panel.innerText();
assert.match(panelText, /margin a month/i);
assert.match(panelText, /break-even/i);
assert.match(panelText, /assumed/i);
console.log('LEDGER LANDS —', w0.business.tiers.map((t: any) => `${t.name}@$${t.price}`).join(' · '));
await page.screenshot({ path: `${OUT}/ledger.png` });

// ── a stated cost edit auto-reruns, exactly ───────────────────
const margin0 = w0.simulations[0].metrics.marginMonth;
await say('rent is now $4200');
const w1 = await storedWorld();
assert.equal(w1.simParams.rent, 4200, 'canonical override');
assert.equal(w1.simulations.length, 2, 'auto-rerun recorded');
assert.equal(w1.simulations[1].metrics.marginMonth, margin0 - 1000, 'margin moved exactly');
assert.ok((await page.locator('.biz-panel .biz-src').allTextContents()).some((s) => /stated/i.test(s)), 'the stated line shows its provenance');
await expect(page.locator('.biz-run.stale').first()).toBeVisible({ timeout: 8000 });
console.log('RENT EDIT — margin', margin0, '→', w1.simulations[1].metrics.marginMonth, '· first run stale');
await page.screenshot({ path: `${OUT}/rent-edit.png` });

// ── whole-ledger scale + a structural tier edit ───────────────
await say('operating costs go up 10%');
const w2 = await storedWorld();
assert.equal(w2.simParams.staff, 6160, 'staff scaled');
assert.equal(w2.simParams.utilities, 880, 'utilities scaled');
assert.equal(w2.simParams.rent, 4620, 'rent compounded');
await say('add a fourth tier at $18');
const w3 = await storedWorld();
assert.equal(w3.business.tiers.length, 4);
assert.equal(w3.business.tiers[3].price, 18);
assert.equal(w3.business.tiers[3].source, 'stated');
assert.equal(w3.simulations.length, 4);
await expect(page.locator('.biz-tier')).toHaveCount(4);
console.log('TIER ADDED — 4 tiers, run 4 recorded:', w3.simulations[3].name);
await page.screenshot({ path: `${OUT}/four-tiers.png` });

// ── the compare path — remove a tier, deltas on record ─────────
await say('remove the third tier');
const w4 = await storedWorld();
assert.equal(w4.business.tiers.length, 3);
await say('compare the runs');
const w5 = await storedWorld();
const latest = w5.simulations.at(-1);
assert.ok(latest.vs?.deltas?.length > 0, 'run-over-run deltas on record');
assert.ok(latest.vs.deltas.some((d: any) => /tier 3 revenue/i.test(d.label)), 'the removed tier is a labeled delta');
console.log('COMPARE —', latest.vs.text.slice(0, 120));
await page.screenshot({ path: `${OUT}/compare.png` });

// ── persistence — the ledger survives reload ──────────────────
await page.reload();
await expect(panel).toBeVisible({ timeout: 15000 });
const w6 = await storedWorld();
assert.equal(w6.business.tiers.length, 3);
assert.equal(w6.simulations.length, w5.simulations.length, 'run ledger preserved');
assert.equal(w6.simParams.rent, 4620, 'overrides preserved');
console.log('PERSISTENCE OK — ledger +', w6.simulations.length, 'runs restored');

console.log(`provider attempts (all mocked 503): ${generationRequests}`);
expect(errs).toEqual([]);
console.log('BUSINESS JOURNEY PASSED — scenario 4 end-to-end, 0 page errors');
await browser.close();
