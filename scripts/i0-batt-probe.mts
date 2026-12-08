import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const URL = process.env.INTRO_URL ?? 'http://127.0.0.1:4173/';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage();
await page.addInitScript(`Object.defineProperty(navigator, 'webdriver', { get: () => false });`);
await page.goto(URL);
await page.waitForSelector('.intro-enter');
const r = await page.evaluate(`(async () => {
  const out = { has: 'getBattery' in navigator };
  if (out.has) { const b = await navigator.getBattery(); out.level = b.level; out.charging = b.charging; out.ct = b.chargingTime; out.dt = b.dischargingTime; }
  const c = document.createElement('canvas');
  out.webgl2 = !!c.getContext('webgl2');
  const c2 = document.createElement('canvas');
  out.webgl = !!c2.getContext('webgl');
  return out;
})()`);
console.log(JSON.stringify(r));
await browser.close();
