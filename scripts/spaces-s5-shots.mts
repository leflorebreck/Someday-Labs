// S5 screenshots — editing: each beat is a build → edit pair, captured
// before and after so the typed op reads at a glance — zone adds,
// open-plan, annex grafts, level grafts, material swaps, furnishing
// moves, taller ceilings and the DM-parity drag.
// Rendered headless against the dev server on :5199.
//   npx vite --port 5199   then   npx tsx scripts/spaces-s5-shots.mts
import { chromium } from '@playwright/test';
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';

const chrome = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage();
await page.goto('http://localhost:5199/play');
await page.waitForSelector('body', { timeout: 15000 });
await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
await new Promise((r) => setTimeout(r, 2000));

const outDir = new URL('../docs/screens/spaces-s5/', import.meta.url).pathname;
mkdirSync(outDir, { recursive: true });

// run a chain of utterances through the real interpreter+reducer and
// render the world that results
const snapSeq = async (texts: string[], shot?: string) => {
  const dataUrl = await page.evaluate(async ([ts, s]) => {
    const { emptyWorld, applyIntents } = await import('/src/core/world.ts');
    const { interpret } = await import('/src/core/interpreter.ts');
    const { renderSceneSnapshot } = await import('/src/space/render.ts');
    let w = emptyWorld(1);
    for (const t of ts) {
      const { intents, scope } = interpret(t, { mode: 'open', hasSubject: !!w.subject, world: w });
      w = applyIntents(w, intents, scope ?? []);
    }
    if (s) w.camera = { ...w.camera, shot: s };
    return (await renderSceneSnapshot(w, 960, 640)) ?? 'null';
  }, [texts, shot ?? ''] as [string[], string]);
  return dataUrl as string;
};

const save = (u: string, name: string) => { writeFileSync(`${outDir}${name}.png`, Buffer.from(u.split(',')[1], 'base64')); console.log(' ✓', name); };

// [name, build, edit, shot]
const beats: [string, string, string, string?][] = [
  ['nook', 'A Scandinavian bedroom with morning light.', 'add a reading nook by the window'],
  ['open-plan', 'A two-bedroom apartment with an open kitchen.', 'open the living room to the bedroom', 'aerial'],
  ['move-rug', 'A Scandinavian bedroom with morning light.', 'move the rug to the left'],
  ['turn-bench', 'A Scandinavian bedroom with morning light.', 'turn the bench around'],
  ['taller-ceiling', 'A boutique hotel lobby with a bar and a library.', 'make the ceiling taller'],
  ['walnut-floor', 'A boutique hotel lobby with a bar and a library.', 'swap the oak floor for walnut'],
  ['annex', 'A two-bedroom apartment with an open kitchen.', 'put a café on that ridge', 'aerial'],
  ['second-floor', 'A mountain cabin with a loft.', 'add a second floor', 'aerial'],
];
for (const [name, build, edit, shot] of beats) {
  save(await snapSeq([build], shot), `${name}-before`);
  save(await snapSeq([build, edit], shot), `${name}-after`);
}
console.log('wrote', outDir);
await browser.close();
