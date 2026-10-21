import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('pageerror', (e) => console.log('PAGEERR', e.message));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('CON', m.type(), m.text().slice(0, 300)); });
await page.addInitScript(() => { (globalThis as any).__IMAGINE_CONSTRUCT = true; });
await page.route(/\/api\/imagine\/|pollinations\.ai|googleapis\.com/, (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{}' }));
await page.goto('http://localhost:5199/play?world=desert-mesa');
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
await page.waitForTimeout(6000);
const input = page.getByRole('textbox', { name: 'Command' });
await input.fill('build me a rocket to reach 30 km'); await input.press('Enter'); await page.waitForTimeout(5000);
const r = await page.evaluate(async () => {
  const ig = (window as any).__imagine;
  const w = ig.engine.working;
  const s = w.spawn?.points?.[0]?.position ?? [1024, 0, 1024];
  ig.bus.apply({ kind: 'place-object', id: w.subjectId, at: [s[0], s[2] + 6] }, 'plant');
  await new Promise((r) => setTimeout(r, 2500));
  const v = ig.view();
  try {
    const out = await v.dropPlaced();
    return { out, groups: [...v.placedGroups.keys()], phys: !!v.phys };
  } catch (e: any) {
    return { err: e.message, stack: String(e.stack).slice(0, 500) };
  }
});
console.log(JSON.stringify(r, null, 1));
await browser.close();
