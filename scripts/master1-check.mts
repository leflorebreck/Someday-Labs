import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
const chrome = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('response', (r) => { if (/pollinations|generativelanguage|imagine/.test(r.url())) console.log('img/api HTTP', r.status(), r.url().slice(0, 80)); });
const input = page.getByRole('textbox', { name: 'Your thought' });
const say = async (t: string) => { await input.fill(t); await input.press('Enter'); await page.waitForTimeout(1600); };
await page.goto('http://localhost:5199/legacy');
await input.waitFor({ timeout: 20000 });
await say('a walnut espresso machine');
await page.locator('.spatial-canvas').waitFor({ timeout: 30000 }).catch(() => console.log('no spatial canvas?'));
await page.waitForTimeout(2500);
// Capture — real request, expected honest failure on shared key
await page.getByRole('button', { name: 'Capture', exact: true }).click();
await page.waitForTimeout(9000);
await page.screenshot({ path: '/tmp/master1-1.png' });
const tray = await page.locator('.captures-tray').count();
const capInfo = await page.evaluate(() => (window as any).__snap?.captures ?? null).catch(() => null);
console.log('tray elements:', tray);
await say('make it narrower');
await page.waitForTimeout(1500);
await page.screenshot({ path: '/tmp/master1-2.png' });
await say('replace the knob with a square knob');
await page.waitForTimeout(1500);
await page.screenshot({ path: '/tmp/master1-3.png' });
await say('try an entirely different interpretation');
await page.waitForTimeout(2500);
await page.screenshot({ path: '/tmp/master1-4.png' });
// state dump
const st = await page.evaluate(() => {
  const h = JSON.parse(localStorage.getItem('imagine.history.v1') ?? '{}');
  const head = h.nodes?.find((n: any) => n.id === h.headId);
  return { branches: h.branches?.length ?? Object.keys(h.nodes?.reduce((a: any, n: any) => (a[n.branch] = 1, a), {}) ?? {}).length,
    subject: head?.world?.subject, dna: head?.world?.designDNA ? { identity: head.world.designDNA.identity, materials: head.world.designDNA.materials, domains: head.world.designDNA.domains } : null,
    op: head?.operation?.kind, objects: head?.world?.objects?.map((o: any) => o.id).slice(0, 20) };
});
console.log(JSON.stringify(st, null, 1));
await browser.close();
