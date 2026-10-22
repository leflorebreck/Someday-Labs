import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('ERR', e.message));
await page.route(/\/api\/imagine\/|pollinations\.ai|googleapis\.com/, (r) => r.fulfill({ status: 503, body: '{}' }));
await page.goto('http://localhost:5199/play?world=desert-mesa');
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
await page.waitForTimeout(4000);
// DOM-level click — bypasses playwright actionability
await page.evaluate(() => (document.querySelector('.onboard button') as HTMLButtonElement)?.click());
await page.waitForTimeout(600);
console.log('after DOM click:', await page.locator('.onboard').count(), 'ls:', await page.evaluate('localStorage.getItem("imagine.onboarded")'));
await browser.close();
