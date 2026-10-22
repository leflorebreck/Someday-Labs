// M12 — export a project file, import it back through the Library.
import { chromium, expect } from '@playwright/test';
import { existsSync } from 'node:fs';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const errs: string[] = [];
page.on('pageerror', (e) => errs.push(e.stack ?? e.message));
await page.route(/\/api\/imagine\/|pollinations\.ai|googleapis\.com/, (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{}' }));
await page.goto('http://localhost:5199/play?world=desert-mesa');
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
await page.waitForTimeout(6000);

// export — share popover → Export JSON downloads the v2 project file
await page.getByRole('button', { name: 'Share and export' }).click();
const dl = page.waitForEvent('download');
await page.getByRole('button', { name: /Export JSON|Export file/i }).click();
const file = await dl;
const path = await file.path();
expect(file.suggestedFilename()).toMatch(/\.imagine\.json$/);
const text = await (await import('node:fs/promises')).readFile(path!, 'utf8');
const parsed = JSON.parse(text);
expect(parsed.v).toBe(2);
expect(parsed.nodes.length).toBeGreaterThan(0);
console.log('export:', parsed.name, '·', parsed.nodes.length, 'versions, seed', parsed.world.generation?.seed);

// import — the Library file picker decodes it and opens a copy
await page.goto('http://localhost:5199/library');
const before = await page.evaluate('window.__imagine?.engine?.working?.generation?.seed ?? null');
await page.locator('input[type=file]').setInputFiles({ name: file.suggestedFilename(), mimeType: 'application/json', buffer: Buffer.from(text) });
await page.waitForURL(/\/play\//, { timeout: 10000 });
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
await page.waitForTimeout(5000);
const imported = await page.evaluate('window.__imagine.engine["working"].generation.seed');
expect(imported).toBe(parsed.world.generation.seed);
console.log('import → resumed at seed', imported, before === imported ? '(same as before)' : '(different project)');
// the version graph survived — undo reaches back to the imported head's parent
const nodes = await page.evaluate('window.__imagine.engine["history"]?.nodes?.size ?? window.__imagine.engine["history"]?.nodes?.length ?? 0');
console.log('resumed nodes:', nodes);
expect(nodes).toBe(parsed.nodes.length);
await page.screenshot({ path: '/tmp/m12-imported.png' });

// junk file → honest rejection, stays in the library
await page.goto('http://localhost:5199/library');
await page.locator('input[type=file]').setInputFiles({ name: 'junk.json', mimeType: 'application/json', buffer: Buffer.from('{"v":99}') });
await page.waitForTimeout(1000);
expect(page.url()).toContain('/library');
const toast = await page.locator('.toast, [class*=toast]').textContent().catch(() => null);
console.log('junk toast:', toast);

console.log('pageerrors:', errs.length ? errs.slice(0, 4) : 'none');
expect(errs).toEqual([]);
await browser.close();
console.log('M12 OK');
