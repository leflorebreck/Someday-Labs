// I0 audit — inspect the intro's own gate flags in the real page
import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const URL = process.env.INTRO_URL ?? 'http://127.0.0.1:4173/';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('PAGEERR', e.message));
page.on('console', (m) => console.log('CON', m.type(), m.text().slice(0, 200)));
// capture ANY swallowed rejection inside loadWorld by wrapping Promise.all? simpler: watch fetch/import failures
await page.addInitScript(`Object.defineProperty(navigator, 'webdriver', { get: () => false });
  window.__LOAD_ERRS = [];
  window.addEventListener('unhandledrejection', (e) => window.__LOAD_ERRS.push('rej ' + e.reason));
`);
await page.goto(URL);
await page.waitForSelector('.intro-enter');
const flags1 = await page.evaluate(`({
  fb: window.__INTRO_FALLBACK, hc: navigator.hardwareConcurrency,
  dm: navigator.deviceMemory, sd: navigator.connection && navigator.connection.saveData,
  batt: 'getBattery' in navigator,
})`);
console.log('pre-enter flags', JSON.stringify(flags1));
await page.locator('.intro-enter').click();
await page.waitForTimeout(3000);
const flags2 = await page.evaluate(`({ fb: window.__INTRO_FALLBACK, scene: window.__INTRO_SCENE && window.__INTRO_SCENE(), errs: window.__LOAD_ERRS,
  glCanvasOn: !!document.querySelector('.intro-canvas.gl.on') })`);
console.log('post-enter', JSON.stringify(flags2));
await browser.close();
