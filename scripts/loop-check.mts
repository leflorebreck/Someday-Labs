// ─────────────────────────────────────────────────────────────
// LOOP CHECK — the full chair-motion journey in a real browser.
// Build → tilt → tip → experiment → compare → keep, all by voice
// (typed utterances). Asserts: two+ run records, a stale badge on
// the superseded run, the comparison view, and persisted history —
// the kept design lands as a new commit, never a rewrite.
//
//   npx vite --port 5199   (in another shell)
//   npx tsx scripts/loop-check.mts
// ─────────────────────────────────────────────────────────────
import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
const chrome = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
const errs: string[] = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.addInitScript(() => { (globalThis as any).__IMAGINE_CONSTRUCT = true; });
await page.route(/pollinations\.ai|googleapis\.com/, (r) => r.fulfill({ status: 403, body: '{}' }));
await page.goto('http://localhost:5199/legacy');
const input = page.getByRole('textbox', { name: 'Your thought' });
const say = async (t: string, wait = 1800) => {
  await input.fill(t);
  await input.press('Enter');
  await page.waitForTimeout(wait);
};
let pass = 0, fail = 0;
const ok = (label: string, cond: boolean) => { console.log(`  ${cond ? '✓' : '✗ FAIL'} ${label}`); if (cond) pass++; else fail++; };

await say('build a chair', 3000);
const canvas = page.locator('canvas.spatial-canvas');
await canvas.waitFor({ timeout: 15000 });

await say('tilt it back 12 degrees');
await say('tip it backward until it falls');
const runs = () => page.evaluate(() => {
  const h = JSON.parse(localStorage.getItem('imagine.history.v1') ?? 'null');
  const node = h?.nodes.find((n: any) => n.id === h.headId);
  return node?.world?.simulations ?? [];
});
const r1 = await runs();
ok('two+ recorded runs after tilt + tip', r1.length >= 2 && r1.at(-1)?.model === 'chair');

await say('what changes if the center of mass moves forward?');
const r2 = await runs();
ok('COM edit recorded a third run', r2.length >= 3);
ok('the earlier run kept its record', r2.find((s: any) => s.id === r1.at(-1).id)?.configHash === r1.at(-1).configHash);
// stale badge — runs recorded against the old COM read as superseded
const staleChips = await page.locator('.run-chip.stale').count();
ok('stale badge on the superseded run', staleChips > 0);
await page.screenshot({ path: '/tmp/imagine-loop-stale.png' });

await say('compare both outcomes');
const cmpVisible = await page.locator('.cmp').isVisible().catch(() => false);
ok('comparison view opened', cmpVisible);
const diffRows = await page.locator('.cmp-table tr.diff').count();
ok('metrics table shows real deltas', diffRows > 0);
await page.screenshot({ path: '/tmp/imagine-loop-compare.png' });

// play a moment — the ghost replays run B on the same clock
await page.locator('.cmp-run.ghost').click();
await page.waitForTimeout(300);
const playBtn = page.getByRole('button', { name: /play/i }).first();
if (await playBtn.count()) { await playBtn.click(); await page.waitForTimeout(700); await page.screenshot({ path: '/tmp/imagine-loop-ghost.png' }); }

// keep the second version — a new commit on top
const headId0 = await page.evaluate(() => JSON.parse(localStorage.getItem('imagine.history.v1') ?? '{}').headId);
const keepBtn = page.locator('.cmp-keep button.primary');
await keepBtn.click();
await page.waitForTimeout(1800);
const kept = await page.evaluate(() => {
  const h = JSON.parse(localStorage.getItem('imagine.history.v1') ?? 'null');
  const node = h?.nodes.find((n: any) => n.id === h.headId);
  return { headId: h?.headId, label: node?.label, com: node?.world?.simParams?.com, sims: node?.world?.simulations?.length ?? 0 };
});
const bCom = r2.at(-1)?.configSnapshot?.com;
ok('keep landed a new commit on top', !!kept.headId && kept.headId !== headId0);
ok('the kept design carries run B\'s COM', bCom !== undefined && Math.abs((kept.com ?? 0) - bCom) < 1e-9);
ok('history kept every run', kept.sims >= r2.length);
console.log(`\nkept head: ${kept.label ?? kept.headId}`);
await page.screenshot({ path: '/tmp/imagine-loop-kept.png' });
console.log('pageerrors:', errs.length ? errs : 'none');
await browser.close();
console.log(fail ? `LOOP: ${fail} FAILED` : `LOOP OK (${pass} checks)`);
process.exit(fail ? 1 : 0);
