// M11 — challenge chip + onboarding strip + evolve, in-browser.
import { chromium, expect } from '@playwright/test';
import { existsSync } from 'node:fs';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs: string[] = [];
page.on('pageerror', (e) => errs.push(e.stack ?? e.message));
await page.addInitScript(() => { (globalThis as any).__IMAGINE_CONSTRUCT = true; });
await page.route(/\/api\/imagine\/|pollinations\.ai|googleapis\.com/, (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{}' }));
await page.goto('http://localhost:5199/play?world=desert-mesa');
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
await page.waitForTimeout(7000);

// onboarding strip on first visit
await expect(page.locator('.onboard')).toBeVisible();
await page.screenshot({ path: '/tmp/m11-onboard.png' });
await page.locator('.onboard button').evaluate((b) => (b as HTMLButtonElement).click());
await expect(page.locator('.onboard')).toHaveCount(0);
await page.reload();
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
await page.waitForTimeout(1500);
await expect(page.locator('.onboard')).toHaveCount(0);   // dismissed persists

const input = page.getByRole('textbox', { name: 'Command' });
const say = async (t: string, wait = 2000) => { await input.fill(t); await input.press('Enter'); await page.waitForTimeout(wait); };
await say('build me a rocket to reach 30 km', 5000);
await say('challenge: reach 25 km');
const ch = await page.locator('.world-stats.challenge').textContent();
console.log('chip:', ch);
expect(ch).toContain('goal apogee ≥ 25 km');
expect(ch).toContain('no run yet');
await page.screenshot({ path: '/tmp/m11-goal.png' });

// launch → the chip verdicts the real run
await say('launch it', 5000);
await page.waitForTimeout(3000);
const verdict = await page.locator('.world-stats.challenge').textContent();
console.log('verdict:', verdict);
expect(verdict).toMatch(/met ✓|best \d/);
await page.screenshot({ path: '/tmp/m11-verdict.png' });

// evolve — a sibling world, same spec new seed
const specBefore = await page.evaluate('JSON.stringify(window.__imagine.engine["working"].generation.spec)');
const seedBefore = await page.evaluate('window.__imagine.engine["working"].generation.seed');
await say('another like it', 8000);
console.log('cmdResult:', await page.locator('.command-result').textContent().catch(() => '(none)'));
const evolved = await page.evaluate('window.__imagine.engine["working"].generation');
expect(JSON.stringify(evolved.spec)).toBe(specBefore);
expect(evolved.seed).not.toBe(seedBefore);
console.log('evolved → same spec, seed', seedBefore, '→', evolved.seed);
await page.screenshot({ path: '/tmp/m11-evolved.png' });

console.log('pageerrors:', errs.length ? errs.slice(0, 4) : 'none');
expect(errs).toEqual([]);
await browser.close();
console.log('M11 OK');
