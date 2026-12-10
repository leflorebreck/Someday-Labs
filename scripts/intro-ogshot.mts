// INTRO OG-SHOT — regenerate the share card (og:image). Captures the
// Act-3 sunrise frame at 1200×630 from a live dev server. Run:
//   npx tsx scripts/intro-ogshot.mts            (dev server :5199)
//   INTRO_URL=http://localhost:4173 npx tsx scripts/intro-ogshot.mts

import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';

const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const URL = (process.env.INTRO_URL ?? 'http://localhost:5199').replace(/\/$/, '');

const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const ctx = await browser.newContext({ viewport: { width: 1200, height: 630 }, reducedMotion: 'no-preference' });
const page = await ctx.newPage();
await page.addInitScript(`Object.defineProperty(navigator,'webdriver',{get:()=>false});`);
await page.goto(URL + '/intro?seek=0.37&freeze=1');
await page.waitForFunction('!!window.__INTRO2', null, { timeout: 40000 });
await page.waitForTimeout(9000); // terrain tiles stream in
const s = await page.evaluate('window.__INTRO2()');
console.log('act:', s.act, 'u:', s.u);
await page.screenshot({ path: 'public/assets/intro/og-card.png' });
await page.screenshot({ path: 'docs/screens/intro/i3/12-og-card.png' });
await browser.close();
console.log('og-card written');
