import { chromium } from 'playwright';
import { existsSync, mkdirSync } from 'node:fs';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
mkdirSync('docs/screens/rebuild', { recursive: true });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
// CREATE — the canvas-first /
await p.goto('http://localhost:5199/');
await p.waitForTimeout(2500);
await p.screenshot({ path: 'docs/screens/rebuild/create-empty.png' });
// a world on the canvas
await p.locator('.command input').fill('a coastal mountain valley at golden hour');
await p.locator('.command input').press('Enter');
await p.waitForTimeout(12000);
await p.screenshot({ path: 'docs/screens/rebuild/create-world.png' });
// YOURS
await p.goto('http://localhost:5199/library');
await p.waitForTimeout(1500);
await p.screenshot({ path: 'docs/screens/rebuild/yours.png' });
// GATHER
await p.goto('http://localhost:5199/center');
await p.waitForTimeout(3500);
await p.screenshot({ path: 'docs/screens/rebuild/gather.png' });
await b.close();
console.log('done');
