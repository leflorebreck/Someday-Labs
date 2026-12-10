// Phase 8 browser gate — the garment journey against a live dev
// server:
//   npx vite --port 5199   (separate shell)
//   npx tsx scripts/phase8-check.mts
//
// "design a linen summer dress" → a typed GarmentSpec lands on
// canonical state (never a room, never a generic envelope) → the
// spatial view draws lofted garment geometry → typed edits ("make
// the skirt longer", "switch to wool crepe", "tighter at the
// waist") move the spec, auto-rerun the illustrative drape read,
// and stale the prior record → compare → persistence. Provider
// endpoints mocked 503 — the flow must succeed with image services
// down. Screenshots to docs/screens/phase8/.

import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import { existsSync, mkdirSync } from 'node:fs';

const OUT = 'docs/screens/phase8';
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

// ── the spec lands — a garment, not a room, not an envelope ────
await say('design a linen summer dress');
await page.waitForTimeout(2000);
const w0 = await storedWorld();
assert.ok(w0.garment, 'garment spec on canonical state');
assert.equal(w0.garment.kind, 'dress');
assert.equal(w0.garment.silhouette, 'a-line');
assert.equal(w0.garment.fabric.fiber, 'linen');
assert.equal(w0.garment.fabric.source, 'stated');
assert.equal(w0.garment.fabric.weightGsm.source, 'assumed', 'derived gsm honestly assumed');
assert.ok(Object.values(w0.garment.fit).every((m: any) => m.source === 'stated' || m.source === 'assumed'), 'provenance on every measure');
assert.equal(w0.subjectKind, 'object', 'the garment renders spatially');
assert.ok(!w0.space, 'no room spec — the garment is the subject');
assert.equal(w0.simulations[0].model, 'garment');
assert.match(w0.simulations[0].fidelity, /illustrative/i);
assert.ok(typeof w0.simulations[0].metrics.drapeIndex === 'number' && !!w0.simulations[0].metrics.drapeClass, 'drape read recorded');
console.log('SPEC LANDS —', w0.garment.fabric.name, w0.garment.kind, '· drape:', w0.simulations[0].metrics.drapeClass, w0.simulations[0].metrics.drapeIndex);
await page.screenshot({ path: `${OUT}/dress.png` });

// ── typed edits move the spec + auto-rerun ─────────────────────
await say('make the skirt longer');
const w1 = await storedWorld();
assert.ok(w1.garment.fit.length.cm > w0.garment.fit.length.cm, 'hem moved');
assert.equal(w1.simulations.length, 2, 'auto-rerun recorded');
assert.notEqual(w1.simulations[0].depSignature, w1.simulations[1].depSignature, 'the spec is a model input — the run1 record is stale against the new design');
console.log('LENGTH EDIT —', w0.garment.fit.length.cm, '→', w1.garment.fit.length.cm, 'cm · run 1 stale');
await page.screenshot({ path: `${OUT}/longer.png` });

await say('switch to wool crepe');
const w2 = await storedWorld();
assert.equal(w2.garment.fabric.fiber, 'crepe');
assert.ok(w2.garment.fabric.weightGsm.value !== w1.garment.fabric.weightGsm.value, 'weight moved');
assert.equal(w2.simulations.length, 3);
console.log('FABRIC SWAP — linen', w1.garment.fabric.weightGsm.value, '→ crepe', w2.garment.fabric.weightGsm.value, 'gsm · drape', w2.simulations[2].metrics.drapeClass);
await page.screenshot({ path: `${OUT}/crepe.png` });

await say('tighter at the waist');
const w3 = await storedWorld();
assert.ok(w3.garment.fit.waist.cm < w2.garment.fit.waist.cm, 'waist eased in');
await say('the waist is 80cm');
const w4 = await storedWorld();
assert.equal(w4.garment.fit.waist.cm, 80);
assert.equal(w4.garment.fit.waist.source, 'stated', 'the stated number owns the field');
assert.equal(w4.simulations.length, 5);
assert.match(w4.simulations.at(-1).fidelity, /illustrative/i);
console.log('FIT EDITS — waist', w2.garment.fit.waist.cm, '→ 80 stated · ease', w4.simulations.at(-1).metrics.easeWaist, 'cm');
await page.screenshot({ path: `${OUT}/waist.png` });

// ── an honest rejection — no silent mutation ───────────────────
await say('longer sleeves');
const w5 = await storedWorld();
assert.ok(!w5.garment.fit.sleeve, 'a sleeveless dress stays sleeveless');
assert.equal(w5.simulations.length, w4.simulations.length, 'no run on a rejected edit');
assert.match(w5.narrative.events.at(-1), /rejected|no sleeves|add sleeves/i);
console.log('REJECTION —', w5.narrative.events.at(-1));

// ── compare — run-over-run deltas on record ────────────────────
await say('compare the runs');
const w6 = await storedWorld();
const latest = w6.simulations.at(-1);
assert.ok(latest.vs?.deltas?.length > 0, 'run-over-run deltas on record');
const named = latest.vs.deltas.map((d: any) => d.label).join(' · ');
assert.match(named, /length|drape|mass|gsm|ease/i, 'deltas name real metrics');
// (the .cmp compare view pairs trajectory runs only — garment runs
//  carry the same honest vs record; the panel is flight-only)
console.log('COMPARE —', named, '|', latest.vs.text.slice(0, 100));
await page.screenshot({ path: `${OUT}/compare.png` });

// ── persistence — spec + run ledger survive reload ─────────────
await page.reload();
await page.waitForTimeout(3000);
const w7 = await storedWorld();
assert.equal(w7.garment.kind, 'dress');
assert.equal(w7.garment.fabric.fiber, 'crepe');
assert.equal(w7.garment.fit.waist.cm, 80);
assert.equal(w7.simulations.length, w6.simulations.length, 'run ledger preserved');
console.log('PERSISTENCE OK —', w7.garment.fabric.name, w7.garment.kind, '+', w7.simulations.length, 'runs restored');
await page.screenshot({ path: `${OUT}/reloaded.png` });

console.log(`provider attempts (all mocked 503): ${generationRequests}`);
expect(errs).toEqual([]);
console.log('GARMENT JOURNEY PASSED — fashion end-to-end, 0 page errors');
await browser.close();
