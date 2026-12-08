import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage();
const info = await page.evaluate(`(() => {
  const c = document.createElement('canvas');
  const gl2 = !!c.getContext('webgl2');
  const gl1 = !!c.getContext('webgl');
  const n = navigator;
  return { webgl2: gl2, webgl: gl1, hc: n.hardwareConcurrency, dm: n.deviceMemory, saveData: n.connection?.saveData, dpr: devicePixelRatio };
})()`);
console.log(JSON.stringify(info));
await browser.close();
