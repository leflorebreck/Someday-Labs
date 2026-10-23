// H-M10 — the packaged embed: imagine-embed.js served from a plain
// static directory mounts a live world view on a foreign page.
import { chromium } from '@playwright/test';
import { existsSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname } from 'node:path';

const DIR = 'dist-embed';
const MIME: Record<string, string> = { '.js': 'text/javascript', '.html': 'text/html', '.wasm': 'application/wasm' };
writeFileSync(join(DIR, 'test.html'), `<!doctype html><meta charset=utf8><title>embed test</title>
<div data-imagine="preset:desert-mesa" style="width:900px;height:560px"></div>
<script type="module" src="/imagine-embed.js"></script>`);

const server = createServer(async (req, res) => {
  const path = req.url === '/' ? '/test.html' : (req.url ?? '/').split('?')[0];
  if (path === '/favicon.ico') { res.writeHead(204); res.end(); return; }
  try {
    const body = await readFile(join(DIR, path));
    res.writeHead(200, { 'content-type': MIME[extname(path)] ?? 'application/octet-stream' });
    res.end(body);
  } catch { res.writeHead(404); res.end('nope'); }
});
await new Promise((r) => server.listen(8791, r));

const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
const errs: string[] = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
page.on('requestfailed', (r) => errs.push('reqfail: ' + r.url()));
page.on('response', (r) => { if (r.status() >= 400) errs.push(`${r.status()}: ${r.url()}`); });
await page.goto('http://localhost:8791/');
await page.waitForSelector('canvas', { timeout: 15000 });
await page.waitForTimeout(8000);
const badge = await page.locator('[data-imagine] div').last().innerText();
console.log('badge:', badge);
const hasView = await page.evaluate(`!!document.querySelector('[data-imagine]')._imagineView`);
console.log('live view mounted:', hasView);
await page.screenshot({ path: '/tmp/h10-embed.png' });
console.log('errors:', errs.length ? errs.slice(0, 5) : 'none');
await browser.close(); server.close();
if (!hasView || errs.length) { console.log('H-M10 FAIL'); process.exit(1); }
console.log('H-M10 OK — packaged embed renders a live world');
