// S3 screenshots — the dense catalog in situ: a packed serve room,
// a hotel lobby (chandelier + columns + reception), a marble vanity
// close-up for the reworked veins, and a bound-entity before/after.
// Rendered headless against the dev server on :5199.
//   npx vite --port 5199   then   npx tsx scripts/spaces-s3-shots.mts
import { chromium } from '@playwright/test';
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';

const chrome = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage();
await page.goto('http://localhost:5199/play');
await page.waitForSelector('body', { timeout: 15000 });
await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
await new Promise((r) => setTimeout(r, 2000));

const outDir = new URL('../eval/spaces/screens-s3/', import.meta.url).pathname;
mkdirSync(outDir, { recursive: true });

const snap = async (fn: string, args: string[]) => {
  const dataUrl = await page.evaluate(async (payload) => {
    const [kind, texts] = payload as [string, string[]];
    const { emptyWorld, applyIntents } = await import('/src/core/world.ts');
    const { interpret } = await import('/src/core/interpreter.ts');
    const { renderSceneSnapshot } = await import('/src/space/render.ts');
    const { spaceDirections } = await import('/src/core/spaceSpec.ts');
    if (kind === 'room') {
      const { intents, scope } = interpret(texts[0], { mode: 'open', hasSubject: false });
      const w = applyIntents(emptyWorld(1), intents, scope ?? []);
      return [(await renderSceneSnapshot(w, 900, 620)) ?? 'null'];
    }
    if (kind === 'dirs') {
      const { intents, scope } = interpret(texts[0], { mode: 'open', hasSubject: false });
      const w = applyIntents(emptyWorld(1), intents, scope ?? []);
      if (!w.space) return ['no-space'];
      return await Promise.all(
        spaceDirections(w.space, 1).map(async (dd) => (await renderSceneSnapshot({ ...w, space: dd.spec }, 900, 620)) ?? 'null'));
    }
    if (kind === 'bind') {
      // the unification story: room → fireplace added → moved left
      const frames: string[] = [];
      let r = interpret(texts[0], { mode: 'open', hasSubject: false });
      let w = applyIntents(emptyWorld(1), r.intents, r.scope ?? []);
      frames.push((await renderSceneSnapshot(w, 900, 620)) ?? 'null');
      r = interpret('there is a tall bookshelf', { mode: w.mode, hasSubject: !!w.subject, world: w });
      w = applyIntents(w, r.intents, r.scope ?? []);
      frames.push((await renderSceneSnapshot(w, 900, 620)) ?? 'null');
      r = interpret('move the bookshelf to the left', { mode: w.mode, hasSubject: !!w.subject, world: w });
      w = applyIntents(w, r.intents, r.scope ?? []);
      frames.push((await renderSceneSnapshot(w, 900, 620)) ?? 'null');
      return frames;
    }
    return [];
  }, [fn, args] as [string, string[]]);
  return dataUrl as string[];
};

const save = (u: string, name: string) => writeFileSync(`${outDir}${name}.png`, Buffer.from(u.split(',')[1], 'base64'));

// the catalog at full density
save((await snap('room', ['a busy restaurant with booths and a bar']))[0], 'room-restaurant');
save((await snap('room', ['a luxury hotel lobby']))[0], 'room-lobby');
save((await snap('room', ['a luxury hotel bathroom with a soaking tub']))[0], 'room-spa-bath');
save((await snap('room', ['an artist studio with a workbench']))[0], 'room-studio');
for (const [i, u] of (await snap('dirs', ['a kyoto tea room'])).entries())
  save(u, `dir-tea-${i}`);
for (const [i, u] of (await snap('bind', ['a reading room'])).entries())
  save(u, `bind-${['room', 'entity', 'moved'][i]}`);
console.log('wrote', outDir);
await browser.close();
