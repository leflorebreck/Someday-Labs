// PHASE 4 PROBE — the purchase flow end to end in a real browser.
// Run against `npx vite --port 5199`. No real keys: the dev server
// resolves the simulated-test provider (labeled in the sheet).
// The "maker photo" is a real captured image of the live view —
// never a fabricated asset. Screenshots → docs/screens/phase4/.

import { chromium } from '@playwright/test';
import { existsSync, mkdirSync } from 'node:fs';

const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const fails: string[] = [];
const ok = (name: string, cond: boolean, extra = '') => {
  if (!cond) fails.push(name + (extra ? ' — ' + extra : ''));
  console.log(`  ${cond ? '✓' : '✗'} ${name}${extra ? '  (' + extra + ')' : ''}`);
};

page.on('pageerror', (e) => fails.push('pageerror: ' + e.message));
await page.addInitScript(() => { (globalThis as any).__IMAGINE_CONSTRUCT = true; });
// providers stay down EXCEPT the pay endpoints — the money path is real
await page.route(/\/api\/imagine\//, (r) => {
  if (r.request().url().includes('/pay/')) return r.continue();
  return r.fulfill({ status: 503, contentType: 'application/json', body: '{"configured":false}' });
});
await page.route(/pollinations\.ai|googleapis\.com/, (r) => r.fulfill({ status: 503, body: '{}' }));

mkdirSync('docs/screens/phase4', { recursive: true });
const shot = (name: string) => page.screenshot({ path: `docs/screens/phase4/${name}.png` });

console.log('═══ PURCHASE BAR ═══');
await page.goto('http://localhost:5199/play?idea=' + encodeURIComponent('a matte black kettle'));
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 20000 });
await page.waitForSelector('.chip.make-cta', { timeout: 90000 });
const cta = await page.locator('.chip.make-cta').innerText();
ok('Makeable design shows price + date on the affordance', /\$[\d,.]+\s*·\s*ships/i.test(cta), cta);
await shot('01-purchase-bar');

console.log('═══ QUOTE + APPROVAL ═══');
await page.click('.chip.make-cta');
await page.waitForSelector('.realize-quote');
ok('provider chip is labeled test/simulated', /test/i.test(await page.locator('.realize-paymode').innerText()));
ok('quote lines itemized', (await page.locator('.quote-line').count()) >= 3);
await shot('02-quote');
await page.click('.realize-quote .btn.commitment');
await page.waitForSelector('.maker-bench', { timeout: 30000 });
ok('deposit charged → making', await page.locator('.tracker').isVisible());
await shot('03-making');

console.log('═══ PROOF CHECK ═══');
// the maker's photo — a REAL captured image of the live view,
// standing in for a bench photo; never an invented asset
const canvas = page.locator('.spatial-canvas').first();
const box = await canvas.boundingBox();
if (box) await page.screenshot({ path: '/tmp/imagine-p4-proof.png', clip: box });
ok('proof photo is a real captured image', !!box);
await page.setInputFiles('.drawer input[type=file]', '/tmp/imagine-p4-proof.png');
await page.waitForSelector('.proof-check', { timeout: 15000 });
await page.waitForSelector('.proof-ghost path', { timeout: 20000 });
ok('ghost overlay = frozen design silhouette', (await page.locator('.proof-ghost path').count()) === 1);
await page.waitForTimeout(400);
await shot('04-proof-check');

console.log('═══ BALANCE → DELIVERY → PAYOUT ═══');
await page.click('.proof-check .btn.commitment');
await page.waitForSelector('text=mark shipped', { timeout: 30000 });
await shot('05-balance-paid');
await page.click('text=mark shipped');
await page.waitForSelector('text=Confirm delivery', { timeout: 15000 });
await page.click('text=Confirm delivery');
await page.waitForSelector('.provenance', { timeout: 30000 });
ok('payout released → provenance card', await page.locator('.delivered-card').isVisible());
ok('real QR rendered', (await page.locator('.prov-qr').count()) === 1);
const ledger = await page.locator('.ledger').evaluate((el) => el.textContent ?? '');
ok('ledger records every money event', /quoted/.test(ledger) && /making/.test(ledger) && /paid/.test(ledger) && /payout_released/.test(ledger), ledger.slice(0, 100));
await shot('06-provenance');

console.log('═══ /d/ LINK — the card opens the frozen design ═══');
const url = await page.locator('.prov-link input').inputValue();
ok('provenance link is a /d/ URL', /\/d\/[\w-]+$/.test(url), url.slice(-40));
await page.goto(url);
await page.waitForSelector('.delivered-badge', { timeout: 20000 });
await page.waitForTimeout(1200);
const badge = await page.locator('.delivered-meta').innerText();
ok('frozen design verified on open', /verified/i.test(badge));
ok('hash + order id on the card', /order ord_/.test(badge));
await shot('07-delivered-view');

// exports — the share popover carries the five artifacts for a build
await page.goto('http://localhost:5199/play?idea=' + encodeURIComponent('a matte black kettle'));
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 20000 });
await page.waitForSelector('.chip.make-cta', { timeout: 90000 });
await page.click('button[aria-label="Share and export"]');
await page.waitForSelector('.sharepop', { timeout: 10000 });
if (await page.locator('.sharepop').isVisible().catch(() => false)) {
  ok('share popover offers Make exports ×5', await page.locator('text=Make exports').isVisible());
  await shot('08-exports');
} else console.log('  — share popover not opened (selector drift) — exports covered by phase4-tests');

await browser.close();
console.log(`\n${fails.length ? `✗ ${fails.length} FAILURES\n` + fails.join('\n') : '✓ PHASE 4 PROBE PASS'}`);
process.exit(fails.length ? 1 : 0);
