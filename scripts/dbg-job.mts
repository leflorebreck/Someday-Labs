import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await b.newPage();
let calls = 0;
await page.addInitScript(() => { localStorage.setItem('imagine.hybrid','1'); (globalThis as any).__IMAGINE_CONSTRUCT = true; });
await page.route(/\/api\/imagine\/|pollinations\.ai|googleapis\.com/, (r) => { calls++; return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ image: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' }) }); });
await page.goto('http://localhost:5199/play?idea=' + encodeURIComponent('a luxury perfume bottle'));
await page.waitForSelector('canvas.spatial-canvas', { timeout: 20000 });
await page.waitForTimeout(9000);
const info = await page.evaluate(`(() => {
  const e = window.__imagine && window.__imagine.engine;
  const trace = JSON.parse(localStorage.getItem('imagine.trace.v1') || '[]').filter(t => /job|route|frame|image|render/.test(t.kind + ' ' + (t.detail||'')));
  return { trace: trace.slice(-15), calls: ${'0'}, hybrid: e['snap']().hybrid && e.snapshot().hybrid.appearance, pending: e['jobs'] && e['jobs'].pending ? [...e['jobs'].pending.keys()] : null };
})()`);
console.log('providerCalls:', calls);
console.log(JSON.stringify(info, null, 1).slice(0, 3000));
await b.close();
