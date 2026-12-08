import { chromium } from '@playwright/test';

import { existsSync } from 'node:fs';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE ERR:', m.text().slice(0, 200)); });
await page.route(/pollinations\.ai|googleapis\.com|generativelanguage/, (r) => r.fulfill({ status: 503, body: '{}' }));

await page.goto('http://localhost:5199/play?idea=' + encodeURIComponent('create a futuristic electric motorcycle with a minimalist exterior and exposed mechanical components'));
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 30000 });
await page.waitForTimeout(4000);
const idea = await page.evaluate('window.__imagine.engine["working"].idea');
const objs = await page.evaluate('window.__imagine.engine["working"].objects.map(o=>o.id).join(",")');
console.log('idea pointer:', JSON.stringify(idea));
console.log('objects:', objs);
await page.screenshot({ path: '/tmp/p3a-01-created.png' });

// utterance edits
for (const [tag, s] of [['02', 'matte black wheels'], ['03', 'a bit longer wheelbase'], ['04', 'use a trellis frame'], ['05', 'a copper motor']]) {
  await page.locator('.command input').fill(s);
  await page.locator('.command input').press('Enter');
  await page.waitForTimeout(1500);
  const rb = await page.evaluate('window.__imagine.engine["snapshot"]?.() ? 0 : (window.__imagine.engine["caption"] ?? "")');
  console.log(`"${s}" =>`, rb);
  await page.screenshot({ path: `/tmp/p3a-${tag}-${s.slice(0, 20).replace(/\W/g, '-')}.png` });
}
const rev = await page.evaluate('window.__imagine.engine["working"].idea.revision');
console.log('revision after edits:', rev);

// param check
const params = await page.evaluate(`(window.__imagine.engine["ideaStateFor"]?.() ?? window.__imagine.engine["snapshot"]().idea?.state)?.params ?? "n/a"`);
console.log('params:', JSON.stringify(params));

// real pointer drag on the front wheel — frame it, find its screen pos, drag +x
const view = await page.evaluate(`(window.__imagine.view?.() ? 'has view' : 'no view')`);
console.log('view:', view);
await page.evaluate(`window.__imagine.view().frameEntity('idea-front_wheel')`);
await page.waitForTimeout(800);
const pick = await page.evaluate(`window.__imagine.view().pick(0.5, 0.5)`);
console.log('pick at center:', pick);
await browser.close();
