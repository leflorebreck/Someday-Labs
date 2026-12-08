import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.route(/pollinations\.ai|googleapis\.com|generativelanguage/, (r) => r.fulfill({ status: 503, body: '{}' }));
await page.goto('http://localhost:5199/play?idea=' + encodeURIComponent('create a motorcycle'));
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 30000 });
await page.waitForTimeout(2600);
const dump = `(() => {
  const raw = localStorage.getItem('someday.ideas.v1');
  if (!raw) return 'no store';
  const all = JSON.parse(raw);
  const keys = Object.keys(all);
  const doc = all[keys[0]];
  if (!doc?.revisions) return 'shape: ' + JSON.stringify(keys) + ' first=' + JSON.stringify(doc).slice(0,200);
  return JSON.stringify({
    head: doc.head, current: doc.current,
    revs: doc.revisions.map(r => ({ rev: r.revision, hash: r.stateHash, wb: r.state?.params?.wheelbase_mm, edit: r.edit?.type + ':' + (r.edit?.param ?? ''), readback: (r.readback ?? '').slice(0,60) }))
  });
})()`;
console.log('BEFORE:', await page.evaluate(dump));
const box = (await page.locator('canvas').first().boundingBox())!;
const x = box.x + box.width * 0.65, y = box.y + box.height * 0.5;
await page.mouse.move(x, y); await page.mouse.down();
await page.mouse.move(x + 110, y, { steps: 10 });
await page.mouse.up();
await page.waitForTimeout(2400);
console.log('AFTER:', await page.evaluate(dump));
await browser.close();
