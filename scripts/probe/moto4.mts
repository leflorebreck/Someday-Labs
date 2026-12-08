import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.route(/pollinations\.ai|googleapis\.com|generativelanguage/, (r) => r.fulfill({ status: 503, body: '{}' }));
await page.goto('http://localhost:5199/play?idea=' + encodeURIComponent('create a motorcycle'));
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 30000 });
await page.waitForTimeout(2500);
await page.locator('.command input').fill('use a trellis frame');
await page.locator('.command input').press('Enter');
await page.waitForTimeout(2000);
// find contact-shadow meshes floating above ground
const info = await page.evaluate(`(() => {
  const v = window.__imagine.view();
  const out = [];
  v.scene ? null : 0;
  const sc = v['scene'] || v.scene3 || null;
  // walk the three scene via the canvas' renderer — try exposed internals
  const roots = Object.keys(v);
  return roots;
})()`);
console.log('view keys:', JSON.stringify(info));
const discs = await page.evaluate(`(() => {
  const v = window.__imagine.view();
  const res = [];
  const scene = v && v.__scene;
  if (!scene) return 'no scene handle';
  return res;
})()`);
console.log(JSON.stringify(discs));
await browser.close();
