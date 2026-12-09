// S2 screenshots — four directions of one ask + morning/night of
// another, rendered headless against the dev server on :5199.
//   npx tsx scripts/spaces-s2-shots.mts
import { chromium } from '@playwright/test';
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';

const chrome = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage();
await page.goto('http://localhost:5199/play');
await page.waitForSelector('body', { timeout: 15000 });
await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
await new Promise((r) => setTimeout(r, 2000));

const outDir = new URL('../eval/spaces/screens-s2/', import.meta.url).pathname;
mkdirSync(outDir, { recursive: true });
const snap = async (fn: string, arg: string) => {
  const dataUrl = await page.evaluate(async ([fn, arg]) => {
    const { emptyWorld, applyIntents } = await import('/src/core/world.ts');
    const { interpret } = await import('/src/core/interpreter.ts');
    const { renderSceneSnapshot } = await import('/src/space/render.ts');
    const { spaceDirections } = await import('/src/core/spaceSpec.ts');
    if (fn === 'dirs') {
      const { intents, scope } = interpret(arg, { mode: 'open', hasSubject: false });
      const w = applyIntents(emptyWorld(1), intents, scope ?? []);
      if (!w.space) return ['no-space'];
      return await Promise.all(
        spaceDirections(w.space, 1).map(async (d) => (await renderSceneSnapshot({ ...w, space: d.spec }, 900, 620)) ?? 'null'));
    }
    if (fn === 'daypart') {
      const { intents, scope } = interpret(arg, { mode: 'open', hasSubject: false });
      const w = applyIntents(emptyWorld(1), intents, scope ?? []);
      return await Promise.all(
        ['morning', 'golden-hour', 'night'].map(async (t) =>
          (await renderSceneSnapshot({ ...w, environment: { ...w.environment, timeOfDay: t as never } }, 900, 620)) ?? 'null'));
    }
    return [];
  }, [fn, arg]);
  return dataUrl as string[];
};

for (const [i, u] of (await snap('dirs', 'a speakeasy bar for 30 people')).entries())
  writeFileSync(`${outDir}dir-speakeasy-${i}.png`, Buffer.from(u.split(',')[1], 'base64'));
for (const [i, u] of (await snap('dirs', 'a scandinavian bedroom with morning light')).entries())
  writeFileSync(`${outDir}dir-scandi-${i}.png`, Buffer.from(u.split(',')[1], 'base64'));
for (const [i, u] of (await snap('daypart', 'a luxury hotel bathroom with a soaking tub')).entries())
  writeFileSync(`${outDir}daypart-${i}.png`, Buffer.from(u.split(',')[1], 'base64'));
console.log('wrote', outDir);
await browser.close();
