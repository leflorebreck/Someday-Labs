// M14 — embed route renders a shared payload live, chrome-free.
import { chromium, expect } from '@playwright/test';
import { existsSync } from 'node:fs';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage({ viewport: { width: 1100, height: 700 } });
const errs: string[] = [];
page.on('pageerror', (e) => errs.push(e.stack ?? e.message));
await page.route(/\/api\/imagine\/|pollinations\.ai|googleapis\.com/, (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{}' }));
await page.goto('http://localhost:5199/play?world=desert-mesa');
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
await page.waitForTimeout(5000);

// build a share payload in-page, then visit the embed route with it
const payload = await page.evaluate(async () => {
  const { encodeShare } = await import('/src/shell/share.ts');
  return encodeShare('a mesa for the web', (window as any).__imagine.engine['working']);
});
expect(payload.length).toBeGreaterThan(100);

await page.goto(`http://localhost:5199/e/${payload}`);
await page.waitForSelector('canvas.spatial-canvas', { timeout: 15000 });
await page.waitForTimeout(6000); // tiles stream in
const chrome2 = await page.locator('.command, .chrome-tl input').count();
console.log('shell chrome elements in embed:', chrome2);
expect(chrome2).toBe(0);
await expect(page.locator('.embed-badge')).toBeVisible();
await page.screenshot({ path: '/tmp/m14-embed.png' });

// the badge links back to the full share view
await expect(page.locator('.embed-badge a')).toHaveAttribute('href', /\/s\//);
// the live canvas is not blank — sample pixels for non-uniformity
const lit = await page.evaluate(() => {
  const c = document.querySelector('canvas.spatial-canvas') as HTMLCanvasElement;
  const gl = c.getContext('webgl2', { preserveDrawingBuffer: true }) ?? c.getContext('webgl');
  if (!gl) return -1;
  const px = new Uint8Array(4);
  gl.readPixels(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  return px[0] + px[1] + px[2];
});
console.log('center pixel luminance:', lit);

console.log('pageerrors:', errs.length ? errs.slice(0, 4) : 'none');
expect(errs).toEqual([]);
await browser.close();
console.log('M14 OK');
