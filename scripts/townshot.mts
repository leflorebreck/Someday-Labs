import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
import { settlementSites } from '../src/world/settlements';
import { naturalHeight } from '../src/world/terrain';
import { EARTH_LAWS } from '../src/core/worldmodel';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs: string[] = [];
page.on('pageerror', (e) => errs.push(e.stack ?? e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
await page.route(/\/api\/imagine\/|pollinations\.ai|googleapis\.com/, (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{}' }));
await page.goto('http://localhost:5199/play?world=coastal-valley');
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
await page.waitForTimeout(6000);
// midday light — dusk flatters nothing
await page.evaluate(`window.__imagine.bus.apply({ kind: 'world-time', time: { dateTime: '2025-06-21T12:00:00' } }, 'noon')`);
await page.waitForTimeout(1200);
// compute where the village IS on this run's seed — same pure function
const gen = await page.evaluate(`(() => { const w = window.__imagine.engine['working']; return { seed: w.generation.seed, spec: w.generation.spec, laws: w.laws, deltas: w.deltas }; })()`);
const laws = { ...EARTH_LAWS, ...(gen.laws ?? {}) };
const ground = (x: number, z: number) => naturalHeight(gen.spec, gen.seed, gen.deltas?.terrain ?? [], x, z, gen.deltas?.regions);
const sites = settlementSites(gen.spec, gen.seed, ground, laws.seaLevel);
console.log('sites:', JSON.stringify(sites));
if (!sites.length) { console.log('no settlement site on this seed'); process.exit(1); }
const s = sites[0];
await page.evaluate(`window.__imagine.view().flyTo(${s.x}, ${s.z}, ${ground(s.x, s.z) + 260})`);
await page.waitForTimeout(6000);
await page.screenshot({ path: 'docs/screens/after/town-1440.png' });
// street level: Be → Places → ⌂
await page.locator('.modeswitch [role="tab"]', { hasText: 'Be' }).click();
await page.waitForTimeout(1200);
await page.locator('.behud').getByRole('button', { name: 'Places' }).click();
await page.locator('.behud-places button', { hasText: s.size }).first().click();
await page.waitForTimeout(14000); // ground-LOD tiles under the town take a few seconds
await page.screenshot({ path: 'docs/screens/after/town-street-1440.png' });
const hud = await page.locator('.behud-pos').textContent();
console.log('avatar at:', hud, '(site', s.x.toFixed(0) + ',' + s.z.toFixed(0) + ')');
console.log('errors:', errs.length ? errs.slice(0, 4) : 'none');
await browser.close();
