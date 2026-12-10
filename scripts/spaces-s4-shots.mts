// S4 screenshots — buildings: the multi-room plan read two ways —
// the interior from the entry door and the aerial dollhouse that
// exposes partitions, slabs, the stair and the pitched roof.
// Rendered headless against the dev server on :5199.
//   npx vite --port 5199   then   npx tsx scripts/spaces-s4-shots.mts
import { chromium } from '@playwright/test';
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';

const chrome = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage();
await page.goto('http://localhost:5199/play');
await page.waitForSelector('body', { timeout: 15000 });
await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
await new Promise((r) => setTimeout(r, 2000));

const outDir = new URL('../docs/screens/spaces-s4/', import.meta.url).pathname;
mkdirSync(outDir, { recursive: true });

const snap = async (text: string, shot?: string) => {
  const dataUrl = await page.evaluate(async ([t, s]) => {
    const { emptyWorld, applyIntents } = await import('/src/core/world.ts');
    const { interpret } = await import('/src/core/interpreter.ts');
    const { renderSceneSnapshot } = await import('/src/space/render.ts');
    const { intents, scope } = interpret(t, { mode: 'open', hasSubject: false });
    const w = applyIntents(emptyWorld(1), intents, scope ?? []);
    if (s) w.camera = { ...w.camera, shot: s };
    return (await renderSceneSnapshot(w, 960, 640)) ?? 'null';
  }, [text, shot ?? ''] as [string, string]);
  return dataUrl as string;
};

const save = (u: string, name: string) => { writeFileSync(`${outDir}${name}.png`, Buffer.from(u.split(',')[1], 'base64')); console.log(' ✓', name); };

const asks: [string, string][] = [
  ['16-apartment', 'A two-bedroom apartment with an open kitchen.'],
  ['17-hotel-lobby', 'A boutique hotel lobby with a bar and a library.'],
  ['18-cafe-patio', 'A café with a back patio.'],
  ['19-cabin-loft', 'A mountain cabin with a loft.'],
  ['20-gallery', 'A gallery with three connected rooms.'],
  ['21-restaurant', 'A small restaurant with an open kitchen.'],
  ['22-glass-house', 'A glass house on a cliff, facing east.'],
  ['23-ski-lodge', 'A ski lodge with a lobby, a bar and ten rooms.'],
];
for (const [name, text] of asks) {
  save(await snap(text), `${name}-interior`);
  save(await snap(text, 'aerial'), `${name}-aerial`);
}
console.log('wrote', outDir);
await browser.close();
