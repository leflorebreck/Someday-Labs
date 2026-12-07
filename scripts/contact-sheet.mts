// Phase-3 contact sheet: render all 30 golden understanding prompts,
// save to eval/renders/<commit>/, montage into /tmp/phase3-contact.png.
import { chromium } from '@playwright/test';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { newIdea, templateFor } from '../src/idea/templates.ts';
import { createIdea, headOf } from '../src/idea/apply.ts';
const commit = execSync('git rev-parse --short HEAD').toString().trim();
const G = JSON.parse(readFileSync(new URL('../eval/golden/golden-set.v1.json', import.meta.url), 'utf8'));
const dir = `eval/renders/${commit}`;
mkdirSync(dir, { recursive: true });
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const p = await b.newPage();
await p.goto('http://localhost:5199/play');
await p.waitForSelector('body', { timeout: 15000 });
for (const pr of G.prompts) {
  const d = createIdea(newIdea(templateFor(pr.text) as any, `cs-${pr.id}`, 'main'), pr.text);
  const url: string = await p.evaluate(async (s) => {
    const { ideaToWorld } = await import('/src/idea/compile.ts');
    const { emptyWorld } = await import('/src/core/world.ts');
    const { renderSceneSnapshot } = await import('/src/space/render.ts');
    return renderSceneSnapshot(ideaToWorld(s, emptyWorld(1)), 900, 700);
  }, { ...headOf(d).state, camera: 'three_quarter' });
  writeFileSync(`${dir}/${pr.id}.png`, Buffer.from(url.split(',')[1], 'base64'));
  process.stdout.write(pr.id + ' ');
}
await b.close();
console.log('\nrenders →', dir);
