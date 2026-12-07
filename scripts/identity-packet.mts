// IDENTITY PACKET — the founder's blind stranger test.
//   npx tsx scripts/identity-packet.mts
//
// For each golden sequence: run it DOM-free through the idea engine,
// take revision 1 and the final head, override the camera to
// three_quarter on CLONES (records are immutable), render both in a
// real browser via the production three.js path, and write a packet:
//   eval/packets/identity/<date>-<commit>/
//     a-<seq>.png / b-<seq>.png   — sides randomized by seeded shuffle
//     key.json                  — which side is rev1 (founder only)
//     index.html                — blind side-by-side + Yes/No export
//
// Requires the dev server on :5199 (vite) for the in-page render.

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { chromium } from '@playwright/test';
import { newIdea } from '../src/idea/templates.ts';
import { createIdea, sayIdea, headOf } from '../src/idea/apply.ts';
import type { IdeaState, TemplateId } from '../src/idea/types.ts';
import type { WorldState } from '../src/core/types.ts';

const G = JSON.parse(readFileSync(new URL('../eval/golden/golden-set.v1.json', import.meta.url), 'utf8')) as {
  identityCamera: IdeaState['camera'];
  sequences: { id: string; template: string; start: string; edits: { text: string }[] }[];
};

const commit = (() => { try { return execSync('git rev-parse --short HEAD').toString().trim(); } catch { return 'nogit'; } })();
const run = `${new Date().toISOString().slice(0, 10)}-${commit}`;
const outDir = new URL(`../eval/packets/identity/${run}/`, import.meta.url).pathname;
mkdirSync(outDir, { recursive: true });

// deterministic shuffle — same packet layout on every machine/run
const mulberry32 = (seed: number) => () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const randFor = (salt: string) => mulberry32([...run + salt].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7));

// ── run each sequence through the real idea engine (DOM-free) ──
const pairs: { seq: string; rev1: IdeaState; final: IdeaState; rev1Side: 'a' | 'b' }[] = [];
for (const seq of G.sequences) {
  const doc = createIdea(newIdea(seq.template as TemplateId, `packet-${seq.id}`, 'main'), seq.start);
  for (const e of seq.edits) sayIdea(doc, e.text);
  const cam = G.identityCamera ?? 'three_quarter';
  const rev1 = { ...doc.revisions[0].state, camera: cam };          // clone — records immutable
  const final = { ...headOf(doc).state, camera: cam };
  pairs.push({ seq: seq.id, rev1, final, rev1Side: randFor(seq.id)() < 0.5 ? 'a' : 'b' });
}

// ── render both states in a real browser via the production path ──
const chrome = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage();
await page.route(/pollinations\.ai|googleapis\.com/, (r) => r.fulfill({ status: 403, body: '{}' }));
await page.goto('http://localhost:5199/play');
await page.waitForSelector('.command input, body', { timeout: 15000 });

const render = async (state: IdeaState): Promise<Buffer> => {
  const dataUrl = await page.evaluate(async (s: IdeaState) => {
    const { ideaToWorld } = await import('/src/idea/compile.ts');
    const { emptyWorld } = await import('/src/core/world.ts');
    const { renderSceneSnapshot } = await import('/src/space/render.ts');
    return renderSceneSnapshot(ideaToWorld(s, emptyWorld(1)) as WorldState, 900, 700);
  }, state);
  return Buffer.from(dataUrl.split(',')[1], 'base64');
};

const key: Record<string, { rev1: 'a' | 'b'; final: 'a' | 'b' }> = {};
for (const p of pairs) {
  const [a, b] = p.rev1Side === 'a' ? [p.rev1, p.final] : [p.final, p.rev1];
  writeFileSync(`${outDir}a-${p.seq}.png`, await render(a));
  writeFileSync(`${outDir}b-${p.seq}.png`, await render(b));
  key[p.seq] = { rev1: p.rev1Side, final: p.rev1Side === 'a' ? 'b' : 'a' };
  console.log(`  rendered ${p.seq} (rev1 → ${p.rev1Side})`);
}
await browser.close();

writeFileSync(`${outDir}key.json`, JSON.stringify({
  note: 'FOUNDER ONLY — do not show reviewers. Maps each side letter to the revision it renders.',
  run, camera: G.identityCamera, sequences: key,
}, null, 2));

// ── the reviewer page — static, no deps, no network ──
const cards = pairs.map((p) => `      <section class="card" data-seq="${p.seq}">
        <div class="imgs"><img src="a-${p.seq}.png" alt=""><img src="b-${p.seq}.png" alt=""></div>
        <p class="q">Are these the same object?</p>
        <label><input type="radio" name="${p.seq}" value="yes"> Yes</label>
        <label><input type="radio" name="${p.seq}" value="no"> No</label>
      </section>`).join('\n');
writeFileSync(`${outDir}index.html`, `<!doctype html>
<html><head><meta charset="utf-8"><title>identity packet — ${run}</title>
<style>
  body { font: 15px/1.5 system-ui, sans-serif; margin: 32px auto; max-width: 1000px; color: #222; }
  h1 { font-size: 20px; } .muted { color: #777; font-size: 13px; }
  .card { border: 1px solid #ddd; border-radius: 10px; padding: 16px 20px; margin: 20px 0; }
  .imgs { display: flex; gap: 12px; } .imgs img { width: 49%; border-radius: 6px; background: #eee; }
  .q { font-weight: 600; margin: 12px 0 4px; } label { margin-right: 18px; }
  header input { padding: 6px 10px; font: inherit; width: 260px; }
  button { padding: 8px 18px; font: inherit; font-weight: 600; cursor: pointer; }
</style></head><body>
  <header>
    <h1>Are these the same object?</h1>
    <p class="muted">Each card shows two renders. Answer yes/no per card, then export your answers. Run ${run}.</p>
    <label>Reviewer: <input id="reviewer" placeholder="your name"></label>
  </header>
${cards}
  <button id="export">Export JSON</button>
<script>
document.getElementById('export').onclick = () => {
  const answers = {};
  document.querySelectorAll('.card').forEach((c) => {
    const pick = c.querySelector('input[type=radio]:checked');
    answers[c.dataset.seq] = pick ? pick.value : null;
  });
  const blob = new Blob([JSON.stringify({ reviewer: document.getElementById('reviewer').value, answers, run: ${JSON.stringify(run)} }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 'identity-${run}.json'; a.click();
};
</script>
</body></html>`);

console.log(`\npacket → ${outDir}`);
console.log(`  10 renders + key.json + index.html`);
