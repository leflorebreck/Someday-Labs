// Master Phase 2 live probe — dev server on :5199.
// Types "a walnut espresso machine" → expects four direction
// alternates, next-op chips, an assumed-defaults line and an
// accuracy chip. Screenshots to /tmp/p2b-{1..4}.png.
import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';

const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const fails: string[] = [];
const ok = (name: string, cond: boolean, extra = '') => {
  if (!cond) fails.push(name + (extra ? ' — ' + extra : ''));
  console.log(`  ${cond ? '✓' : '✗'} ${name}${extra ? '  (' + extra + ')' : ''}`);
};
page.on('pageerror', (e) => console.log('PAGEERROR:', e.message));
// provider endpoints mocked — the lane is fully local
await page.route(/\/api\/imagine\/|pollinations\.ai|googleapis\.com/, (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{"configured":false}' }));

await page.goto('http://localhost:5199/play');
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
await page.waitForTimeout(800);
const invite = page.locator('.empty-invite');
if (await invite.isVisible().catch(() => false)) await invite.click();
await page.screenshot({ path: '/tmp/p2b-1.png' });

const snap = () => page.evaluate(() => new Promise((r) => (window as any).__imagine.engine.subscribe(r)));

// 1 — the first prompt: four directions land as a tray
await page.locator('.command input').fill('a walnut espresso machine');
await page.locator('.command input').press('Enter');
await page.waitForTimeout(2600);
let s: any = await snap();
ok('idea lane engaged (readback chip)', await page.locator('.command-result').count() >= 1);
ok('four direction alternates in snapshot', (s.alternates?.length ?? 0) === 4, `got ${s.alternates?.length}`);
const dirs = (s.alternates ?? []).map((n: any) => n.world.direction);
ok('directions are named axes', ['proportion', 'material', 'finish', 'size'].every((d) => dirs.includes(d)), dirs.join(', '));
await page.waitForTimeout(1200);
await page.screenshot({ path: '/tmp/p2b-2.png' });

// 2 — next-op chips + assumed line + accuracy chip are visible
const chips = await page.locator('.nextops .chip.actionable').allTextContents();
ok('next-op chips visible', chips.length >= 3, chips.join(' | '));
const assumed = await page.locator('.assumed-line').textContent().catch(() => '');
ok('assumed-defaults line visible', /assumed:/.test(assumed ?? ''), assumed ?? '');
const acc = await page.locator('.nextops .acc-makeable, .nextops .acc-measured, .nextops .acc-grounded, .nextops .acc-sketch').first().textContent().catch(() => '');
ok('accuracy chip visible', /makeable|measured|grounded|sketch/i.test(acc ?? ''), acc ?? '');
s = await snap();
ok('snapshot.nextOps populated', (s.nextOps?.length ?? 0) >= 3, (s.nextOps ?? []).join(' | '));
ok('snapshot.assumed populated', (s.assumed?.length ?? 0) >= 1, (s.assumed ?? []).join(' | '));
ok('snapshot.accuracyLabel set', !!s.accuracyLabel, s.accuracyLabel);

// 3 — a chip click is a real utterance
if (chips.length) {
  await page.locator('.nextops .chip.actionable').first().click();
  await page.waitForTimeout(1600);
  s = await snap();
  ok('chip click drove a revision', !!s.ideaReadback?.text, s.ideaReadback?.text);
}
await page.screenshot({ path: '/tmp/p2b-3.png' });

// 4 — typed follow-up still works and keeps the lane
await page.locator('.command input').fill('make it smaller');
await page.locator('.command input').press('Enter');
await page.waitForTimeout(1800);
s = await snap();
ok('follow-up edit lands (readback)', /smaller|narrower|shorter|wider/i.test(s.ideaReadback?.text ?? ''), s.ideaReadback?.text);
await page.screenshot({ path: '/tmp/p2b-4.png' });

console.log(fails.length ? `\nFAILS: ${fails.join(' | ')}` : '\nALL LIVE CHECKS PASS');
await browser.close();
process.exit(fails.length ? 1 : 0);
