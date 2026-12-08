// S0 baseline screenshots — headless renderSceneSnapshot for a sample
// of the 30-prompt benchmark, against the dev server on :5199.
//   npx tsx scripts/spaces-shots.mts [ids like 1,2,24]
// Cheap path only: interpret→applyIntents→buildScene→renderSceneSnapshot
// in-page (same modules as the DOM-free run). Writes eval/spaces/screens/.

import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';

const BENCH = JSON.parse(readFileSync(new URL('../eval/spaces/benchmark.json', import.meta.url), 'utf8')) as {
  prompts: { id: number; category: string; text: string }[];
};
const ids = process.argv[2] ? process.argv[2].split(',').map(Number)
  : [1, 2, 7, 11, 16, 24, 25, 30];         // a spread across categories
const prompts = BENCH.prompts.filter((p) => ids.includes(p.id));

const chrome = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage();
await page.goto('http://localhost:5199/play');
await page.waitForSelector('body', { timeout: 15000 });
await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
await new Promise((r) => setTimeout(r, 2000));

const outDir = new URL('../eval/spaces/screens/', import.meta.url).pathname;
mkdirSync(outDir, { recursive: true });
for (const p of prompts) {
  try {
    const dataUrl = await page.evaluate(async (text) => {
      const { emptyWorld, applyIntents } = await import('/src/core/world.ts');
      const { interpret } = await import('/src/core/interpreter.ts');
      const { renderSceneSnapshot } = await import('/src/space/render.ts');
      const { intents, scope } = interpret(text, { mode: 'open', hasSubject: false });
      const w = applyIntents(emptyWorld(1), intents, scope ?? []);
      return renderSceneSnapshot(w, 1280, 800);
    }, p.text);
    writeFileSync(`${outDir}${String(p.id).padStart(2, '0')}.png`, Buffer.from(dataUrl.split(',')[1], 'base64'));
    console.log(`${p.id} → ${outDir}${String(p.id).padStart(2, '0')}.png`);
  } catch (e) { console.log(`${p.id} FAILED: ${(e as Error).message.slice(0, 160)}`); }
}
await browser.close();
