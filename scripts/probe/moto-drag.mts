import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.route(/pollinations\.ai|googleapis\.com|generativelanguage/, (r) => r.fulfill({ status: 503, body: '{}' }));
await page.goto('http://localhost:5199/play?idea=' + encodeURIComponent('create a motorcycle'));
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 30000 });
await page.waitForTimeout(2500);
const before = await page.evaluate(`window.__imagine.engine["working"].objects.find(o => o.id === 'idea-front_wheel')?.form?.position`);
console.log('front wheel before:', JSON.stringify(before));
// locate the front wheel on screen via pick scan
let wheelPt = null;
outer: for (const fy of [0.5, 0.55, 0.6, 0.65, 0.7]) {
  for (const fx of [0.55, 0.6, 0.65, 0.7, 0.75]) {
    const p = await page.evaluate(`window.__imagine.view().pick(${fx}, ${fy})`);
    if (p && String(p).startsWith('idea-front_wheel')) { wheelPt = [fx, fy]; break outer; }
  }
}
console.log('wheel at normalized:', wheelPt);
if (!wheelPt) { console.log('NO WHEEL FOUND'); await browser.close(); process.exit(1); }
const px = wheelPt[0] * 1440, py = wheelPt[1] * 900;
await page.mouse.move(px, py);
await page.mouse.down();
await page.mouse.move(px + 90, py, { steps: 12 });
await page.mouse.up();
await page.waitForTimeout(1800);
const after = await page.evaluate(`window.__imagine.engine["working"].objects.find(o => o.id === 'idea-front_wheel')?.form?.position`);
const rev = await page.evaluate(`window.__imagine.engine["working"].history?.present?.label ?? window.__imagine.engine["working"].objects.length`);
console.log('front wheel after:', JSON.stringify(after));
// read the idea params via the doc the engine edits
const ideaParams = await page.evaluate(`(() => {
  const e = window.__imagine.engine;
  const w = e["working"];
  return w.idea ? JSON.stringify(w.idea.params ?? null) : 'no idea';
})()`);
console.log('idea params on world:', ideaParams);
await page.screenshot({ path: '/tmp/p3a-07-after-wheel-drag.png' });
await browser.close();
