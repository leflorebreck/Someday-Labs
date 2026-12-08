import { chromium } from '@playwright/test';
import { existsSync, writeFileSync } from 'node:fs';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage();
await page.goto('http://localhost:5199/play');
await page.waitForSelector('body', { timeout: 15000 });
await page.waitForLoadState('networkidle').catch(() => {});
await new Promise(r => setTimeout(r, 2500));
const { createIdea, headOf } = await import('/Users/breckleflore/imagine/src/idea/apply.ts');
const { newIdea } = await import('/Users/breckleflore/imagine/src/idea/templates.ts');
for (const [id, tpl, text] of [
  ['ket2-std', 'kettle', 'a stainless steel kettle with a glass window showing the water level'],
  ['ket1-goose', 'kettle', 'an electric gooseneck kettle in matte white with a wooden handle'],
  ['ket3-squat', 'kettle', 'a squat round kettle in pastel green with a chrome lid'],
  ['mot5-big', 'motorcycle', 'a long low electric motorcycle with a big front wheel and disc brakes'],
] as const) {
  const d = createIdea(newIdea(tpl as never, 'x', 'main'), text);
  const dataUrl: string = await page.evaluate(async (s) => {
    const { ideaToWorld } = await import('/src/idea/compile.ts');
    const { emptyWorld } = await import('/src/core/world.ts');
    const { renderSceneSnapshot } = await import('/src/space/render.ts');
    return renderSceneSnapshot(ideaToWorld(s, emptyWorld(1)), 900, 700);
  }, { ...headOf(d).state, camera: 'three_quarter' });
  writeFileSync(`/tmp/km-${id}.png`, Buffer.from(dataUrl.split(',')[1], 'base64'));
  console.log(id, 'ok');
}
await browser.close();
