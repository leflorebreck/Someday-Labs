import { chromium } from '@playwright/test';
import { injectAxe, getViolations } from 'axe-playwright';
import { existsSync } from 'node:fs';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
let bad = 0;
for (const room of ['music', 'film', 'story', 'orchestra']) {
  await page.goto(`http://localhost:5199/center/${room}`);
  await page.waitForSelector('.culture section', { timeout: 20000 });
  await page.waitForTimeout(600);
  await injectAxe(page);
  const violations = await getViolations(page);
  const serious = violations.filter(v => v.impact === 'serious' || v.impact === 'critical');
  console.log(`── ${room}: ${serious.length} serious/critical, ${violations.length - serious.length} minor`);
  for (const v of serious) {
    bad++;
    console.log(`  ✗ [${v.impact}] ${v.id} — ${v.help}`);
    for (const n of v.nodes.slice(0, 3)) console.log(`      ${n.target.join(' ')}`);
  }
  for (const v of violations.filter(v => !serious.includes(v))) console.log(`  · [${v.impact ?? 'minor'}] ${v.id} (${v.nodes.length})`);
}
await browser.close();
process.exit(bad ? 1 : 0);
