// Phase 6 browser gate — Scenario 3 against a live dev server:
//   npx vite --port 5199   (separate shell)
//   npx tsx scripts/mechanism-check.mts
//
// "Create a mechanical system that converts rotational motion into
// linear movement" → 16-entity Scotch-yoke assembly → recorded run →
// kinematic playback on the shared clock (pixel-proven wheel spin +
// slider travel) → stated param edit reruns and stales the first
// record → authored motion spins the wheel on the wall clock →
// persistence. Provider endpoints are mocked 503 — the whole flow
// must succeed with image services down. Screenshots to
// docs/screens/phase6/.

import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import { existsSync, mkdirSync } from 'node:fs';

(globalThis as any).__IMAGINE_CONSTRUCT = true;
const OUT = 'docs/screens/phase6';
mkdirSync(OUT, { recursive: true });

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
const say = async (t: string) => { await input.fill(t); await input.press('Enter'); await page.waitForTimeout(1800); };
const storedWorld = () => page.evaluate(() => {
  const h = JSON.parse(localStorage.getItem('imagine.history.v1')!);
  return h.nodes.find((n: any) => n.id === h.headId).world;
});
// fraction of differing bytes between two canvas screenshots — the
// honest pixel proof that geometry moved (not just the clock text)
const canvasShot = async () => {
  const b = (await canvas.boundingBox())!;
  return page.screenshot({ clip: b });
};
const diffRatio = (a: Buffer, b: Buffer) => {
  const n = Math.min(a.length, b.length); let d = Math.abs(a.length - b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) d++;
  return d / Math.max(a.length, b.length);
};

// ── the scenario lands the assembly, not an image ───────────────
await say('Create a mechanical system that converts rotational motion into linear movement');
const canvas = page.locator('canvas.spatial-canvas');
await expect(canvas).toBeVisible({ timeout: 15000 });
await page.waitForTimeout(1500);
const w0 = await storedWorld();
assert.equal(w0.representation, 'object');
const names = w0.objects.map((o: any) => o.name);
for (const n of ['wheel', 'shaft', 'crank-pin', 'crank-web', 'yoke-l', 'yoke-r', 'yoke-t', 'yoke-b', 'rod', 'output', 'base', 'pedestal'])
  assert.ok(names.includes(n), `missing ${n}`);
console.log('MECHANISM ASSEMBLY OK —', names.length, 'entities');
await page.screenshot({ path: `${OUT}/assembly.png` });

// ── a recorded kinematic run on the shared clock ────────────────
await say('watch it run');
await expect(page.locator('.flight')).toBeVisible({ timeout: 15000 });
await expect(page.locator('.flight-metrics')).toContainText(/stroke|slider/i);
const mt = await page.locator('.flight-metrics').innerText();
assert.match(mt, /140\s*mm/);                    // stroke = 2r = 140 mm
assert.match(mt, /60\s*rpm/);
console.log('metrics:', mt.replace(/\s+/g, ' ').slice(0, 160));
await expect(page.locator('.mech-track')).toBeVisible();
const tRead = page.locator('.mech-track .track-read em');
const mm = page.locator('.mech-track .track-read strong');
await page.getByRole('button', { name: 'Play trajectory' }).click();
await page.waitForTimeout(1200);
const t0 = await tRead.textContent();
expect(t0).toMatch(/t\+\d/);
console.log('playing:', t0, '|', await mm.textContent(), '·', await page.locator('.mech-track .track-read span').textContent());
await page.screenshot({ path: `${OUT}/mid-run.png` });
await page.getByRole('button', { name: 'Pause' }).click();

// ── the pose really moves the machine — pixel proof ─────────────
const slider = page.locator('input[aria-label="Simulation time"]');
await slider.fill('0');
await page.waitForTimeout(700);
const shotA = await canvasShot();
await slider.fill('0.5');                        // half a revolution
await page.waitForTimeout(700);
const shotB = await canvasShot();
const dPose = diffRatio(shotA, shotB);
assert.ok(dPose > 0.001, `half-rev pose must repaint the canvas (diff ${dPose})`);
const mmText = await mm.textContent();
assert.match(mmText!, /-?\d+\s*mm/);
console.log(`POSE PAINTS — canvas diff ${(dPose * 100).toFixed(1)}% at half-rev, slider at ${mmText}`);
await page.screenshot({ path: `${OUT}/pose-halfrev.png` });

// event seek lands on a recorded dead center
const ev = page.locator('.ev-seek', { hasText: 'dead-center' }).first();
await ev.click();
await page.waitForTimeout(400);
const tdc = await tRead.textContent();
expect(tdc).toMatch(/solver|interp/);
console.log('event seek:', tdc);

// ── a stated edit reruns; the first record goes stale ────────────
await say('increase the stroke by 50%');
await expect(page.locator('.chip-stale').first()).toBeVisible({ timeout: 8000 });
assert.ok((await page.locator('.run-chip').count()) >= 2, 'a second recorded run');
const mt2 = await page.locator('.flight-metrics').innerText();
assert.match(mt2, /210\s*mm/);                   // 0.14 → 0.21
console.log('after +50% stroke:', mt2.replace(/\s+/g, ' ').slice(0, 80));
await page.screenshot({ path: `${OUT}/two-runs.png` });

// ── authored motion — the wheel spins on the wall clock ─────────
// release the recorded pose first — a viewed run owns the moving
// parts' transforms; "Settle" hands them back to the wall clock.
// .ev-stop only renders while the session's run is the viewed one —
// playSim binds the session to this run, then Settle clears it
await page.getByRole('button', { name: /Play trajectory|Resume/ }).click();
await page.waitForTimeout(300);
await page.locator('.ev-stop').click();
await page.waitForTimeout(500);
await say('spin the wheel slowly');
const w1 = await storedWorld();
const wheel = w1.objects.find((o: any) => o.name === 'wheel');
assert.equal(wheel.motion?.kind, 'spin');
const s1 = await canvasShot();
await page.waitForTimeout(900);
const s2 = await canvasShot();
const dMot = diffRatio(s1, s2);
assert.ok(dMot > 0.0005, `authored spin must repaint (diff ${dMot})`);
console.log(`AUTHORED MOTION PAINTS — wheel spinning, canvas diff ${(dMot * 100).toFixed(2)}%/0.9s`);
await say('stop the wheel');
const w2 = await storedWorld();
assert.ok(!w2.objects.find((o: any) => o.id === wheel.id).motion, 'motion cleared');

// ── persistence ─────────────────────────────────────────────────
await page.reload();
await expect(canvas).toBeVisible({ timeout: 15000 });
const w3 = await storedWorld();
assert.equal(w3.objects.length, w0.objects.length);
assert.ok(w3.simulations.filter((s: any) => s.model === 'mechanism').length >= 2);
console.log('PERSISTENCE OK — assembly + runs restored');

console.log(`provider attempts (all mocked 503): ${generationRequests}`);
expect(errs).toEqual([]);
console.log('MECHANISM JOURNEY PASSED — scenario 3 end-to-end, 0 page errors');
await browser.close();
