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
await page.waitForTimeout(1500);
const dump = await page.evaluate(`window.__imagine.engine["working"].objects.map(o => ({
  id: o.id, shape: o.form?.shape, size: o.form?.size?.map(v=>+v.toFixed(2)),
  pos: o.form?.position?.map(v=>+v.toFixed(2)), parent: o.parent,
  mat: o.material, rotate: o.form?.rotation?.map(v=>+v.toFixed(2)),
  path: o.form?.path?.map(p=>p.map(v=>+v.toFixed(2))),
  sections: o.form?.sections, profile: o.form?.profile,
}))`);
for (const o of dump) console.log(JSON.stringify(o));
await browser.close();
