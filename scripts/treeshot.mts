// H-M2 — eye-level look at the new two-species vegetation.
import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage({ viewport: { width: 1200, height: 750 } });
page.on('pageerror', (e) => console.log('pageerror:', e.message));
await page.route(/\/api\/imagine\/|pollinations\.ai|googleapis\.com/, (r) => r.fulfill({ status: 503, body: '{}' }));
await page.goto('http://localhost:5199/play?world=coastal-valley');
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
await page.waitForTimeout(7000);
await page.getByRole('textbox', { name: 'Command' }).fill('at noon');
await page.getByRole('textbox', { name: 'Command' }).press('Enter');
await page.waitForTimeout(2500);
// generate a center tile headlessly → real tree spots → stand beside one
const spot = await page.evaluate(async () => {
  const { generateTile } = await import('/src/world/generate.ts');
  const { treeSpots } = await import('/src/world/vegetation.ts');
  const { EARTH_LAWS } = await import('/src/core/worldmodel.ts');
  const w = (window as any).__imagine.engine['working'];
  const gen = w.generation;
  for (const [tx, tz] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    const tile = { x: tx, z: tz, level: 1, id: `${tx},${tz},1` } as never;
    const r = generateTile({ spec: gen.spec, seed: gen.seed, deltas: w.deltas ?? {}, tile });
    const s = treeSpots(gen.spec, gen.seed, w.laws ?? EARTH_LAWS, w.deltas?.terrain ?? [], tile, r.moisture);
    if (s.length) return s[Math.floor(s.length / 2)];
  }
  return null;
});
if (!spot) { console.log('no trees found — skipping'); await browser.close(); process.exit(0); }
console.log('tree at', Math.round(spot.x), Math.round(spot.z), 'scale', spot.scale.toFixed(2));
await page.evaluate(([x, z]) => {
  const v = (window as any).__imagine.view();
  const hx = x + 14, hz = z + 16;
  v.enter({ position: [hx, 0, hz], heading: Math.atan2(hx - x, hz - z), mode: 'walk' });
}, [spot.x, spot.z]);
await page.waitForTimeout(4500);
await page.screenshot({ path: '/tmp/h2-trees.png' });
await browser.close();
console.log('done');
