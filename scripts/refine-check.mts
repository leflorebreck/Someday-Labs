// REFINE CHECK — Phase 4 closed-loop accuracy probe. Drives the real
// engine in a browser through src/accuracy/refine.ts's runRefineLoop:
// render → critique (shared VLM judge) → propose bounded canonical ops →
// apply via engine.executeOps → re-render → score → accept-on-improve /
// revert. Writes eval/refine-log.json + eval/refine-log.md.
// Usage: npx tsx scripts/refine-check.mts [--no-vlm] [--only id1,id2] [--max-iter 4]
//
// Honesty: no judge key → critique returns null → the loop stops as
// 'critique-unavailable' and reports it; nothing is fabricated.

import { chromium } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { llmConfig, llmText } from '../src/generation/llm.ts';
import { judgeFrame3, type JudgeConfig } from '../src/generation/judge.ts';
import { runRefineLoop, type RefineEdit, type RefineScore, type RefineDeps } from '../src/accuracy/refine.ts';
import type { WorldState } from '../src/core/types.ts';
import type { Op } from '../src/core/ops.ts';

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  if (i >= 0) return process.argv[i + 1];
  return process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
};
const NO_VLM = process.argv.includes('--no-vlm');
const ONLY = arg('only')?.split(',');
const MAX_ITER = Number(arg('max-iter') ?? 4);
const dotenv = Object.fromEntries([...readFileSync('.env', 'utf8').matchAll(/^([A-Z_]+)=(.*)$/gm)].map((m) => [m[1], m[2].trim()]));
const EVAL: JudgeConfig = llmConfig({ ...process.env, ...dotenv }, 'EVAL');
const PROPOSE = llmConfig({ ...process.env, ...dotenv }, 'PROPOSE');

interface Prompt { id: string; text: string }
const PROMPTS: Prompt[] = [
  { id: 'bookshelf', text: 'a bookshelf' },
  { id: 'kettle', text: 'a kettle' },
  { id: 'bicycle', text: 'a bicycle' },
  { id: 'eiffel', text: 'the Eiffel Tower' },
  { id: 'car', text: 'a sports car' },
  { id: 'moai', text: 'a Moai statue' },
];
const VIEWS = ['front', 'side', 'top', 'three4'] as const;

const REFINE_INSTRUCTION = `You are refining a 3D build that was just critiqued. You may ONLY propose bounded edits from this vocabulary — canonical ops, never raw geometry:
- {"kind":"transform-entity","id":"<object id>","delta":[x,y,z]} — move in meters (small values, ±0.5 typical)
- {"kind":"transform-entity","id":"<object id>","rotateY":<radians>} — yaw
- {"kind":"transform-entity","id":"<object id>","scale":<factor>} — uniform scale 0.5–2
- {"kind":"set-material","id":"<object id>","material":"<plain description>","color":"#rrggbb"}
- {"kind":"set-grounding","grounding":<the full spec JSON you were given, edited>} — then it rebuilds via build-grounded; only touch NON-stated properties
Return JSON only: {"edits":[{"rationale":"one sentence","ops":[...]}]}. At most 3 edits, each 1-3 ops. If the build is already good, return {"edits":[]}.`;

let lastProposeError = '';
async function proposeEdits(world: WorldState, prompt: string, score: RefineScore | null): Promise<RefineEdit[]> {
  lastProposeError = '';
  if (!PROPOSE.key) { lastProposeError = 'no propose key'; return []; }
  const objs = world.objects.slice(0, 30).map((o) => ({ id: o.id, name: o.name ?? o.id,
    pos: o.offset ?? null, size: (o as { form?: { size?: number[] } }).form?.size ?? null }));
  const user = `Request: "${prompt}"\nCurrent critique: ${JSON.stringify(score)}\nObjects: ${JSON.stringify(objs)}\n` +
    (world.grounding ? `Spec: ${JSON.stringify({ entity: world.grounding.entity, dimsSource: world.grounding.dimsSource, properties: world.grounding.properties.map((p) => ({ key: p.key, value: p.value, overridden: !!p.overridden })) })}\n` : '') +
    `Propose bounded edits that would most improve the weakest axis.`;
  const res = await llmText({ provider: PROPOSE.provider, key: PROPOSE.key, model: PROPOSE.model, lane: 'PROPOSE', env: { ...process.env, ...dotenv },
    system: REFINE_INSTRUCTION, user, jsonMode: true, temperature: 0.3, maxTokens: 1200, timeoutMs: 45000 });
  if (!res.ok) { lastProposeError = res.error ?? 'propose failed'; console.log(`    propose ${res.error}`); return []; }
  try {
    const j = JSON.parse(res.text) as { edits?: { rationale?: string; ops?: Op[] }[] };
    return (j.edits ?? []).filter((e) => e.rationale && Array.isArray(e.ops) && e.ops.length)
      .map((e) => ({ rationale: String(e.rationale).slice(0, 160), ops: e.ops!.slice(0, 4) }));
  } catch { return []; }
}

async function settle(page: any) {
  let n = -1, stable = 0;
  for (let i = 0; i < 60; i++) {
    await page.waitForTimeout(800);
    const s = await page.evaluate(`(() => { const e=(window).__imagine?.engine, w=e?.['working'];
      return { n: w?.objects?.length ?? -1, busy: !!(e?.['interpreting'] || e?.['materializing']), spec: !!w?.grounding } })()`);
    if (s.busy) { stable = 0; n = s.n; continue; }
    if (s.n === 0 && !s.spec && i < 45) { stable = 0; continue; }
    if (s.n === n && ++stable >= 3 && s.n >= 0 && i >= 10) break;
    n = s.n;
  }
}

async function refinePrompt(page: any, p: Prompt, maxIter: number) {
  await page.goto('http://localhost:5173/play');
  await page.evaluate(() => localStorage.clear());
  await page.goto('http://localhost:5173/play?idea=' + encodeURIComponent(p.text));
  await settle(page);

  // render: 4 views of the passed world (not necessarily engine.working —
  // the loop scores candidate worlds before they're committed)
  const render = async (world: WorldState) => page.evaluate(async (w: WorldState) => {
    const { buildScene } = await import('/src/space/scene.ts');
    const { renderSceneSnapshot } = await import('/src/space/render.ts');
    const spec = buildScene(w);
    const r = spec.framing?.radius ?? 1, c = spec.framing?.center ?? spec.camera.target;
    const cams: Record<string, unknown> = {
      front: { position: [0, r * 0.55, r * 1.5], target: c, fov: 40 },
      side: { position: [r * 1.5, r * 0.45, 0], target: c, fov: 40 },
      top: { position: [0, r * 1.8, 0.001], target: c, fov: 40 },
      three4: { position: [r, r * 0.7, r], target: c, fov: 40 },
    };
    const out: Record<string, string> = {};
    for (const [k, cam] of Object.entries(cams)) out[k] = await renderSceneSnapshot(w, 640, 400, cam as never);
    return { shots: out };
  }, world);

  const critique = async (frame: { shots: Record<string, string> } | null): Promise<RefineScore | null> => {
    if (!frame || NO_VLM || !EVAL.key) return null;
    const axes: Record<string, number[]> = {};
    for (const v of VIEWS) {
      const s = await judgeFrame3(frame.shots[v], p.text, v, false, EVAL, (m) => console.log(`    ${m}`));
      if (s) for (const [k, m] of Object.entries(s)) (axes[k] ??= []).push(m.mean);
    }
    const means = Object.fromEntries(Object.entries(axes).map(([k, vs]) => [k, vs.reduce((a, b) => a + b, 0) / vs.length]).filter(([, v]) => Number.isFinite(v)));
    const overall = Object.values(means).length ? Object.values(means).reduce((a, b) => a + b, 0) / Object.values(means).length : null;
    return { overall, axes: means };
  };

  const deps: RefineDeps = {
    render,
    critique: (frame) => critique(frame as { shots: Record<string, string> } | null),
    propose: (score, world) => proposeEdits(world, p.text, score),
    apply: async (_world, edits) => {
      const flat = edits.flatMap((e) => e.ops);
      const r = await page.evaluate(`(async () => {
        const e = (window).__imagine?.engine;
        const r = e.executeOps(${JSON.stringify(flat)}, 'refine: candidate');
        return { status: r?.status ?? 'unknown' };
      })()`);
      if (r?.status === 'failed') throw new Error('apply failed');
      return page.evaluate(`(() => JSON.parse(JSON.stringify((window).__imagine?.engine?.['working'])))()`) as Promise<WorldState>;
    },
    snapshot: (w) => structuredClone(w),
    // revert assigns engine.working back to the best snapshot directly —
    // that state is already a history commit, so a revert commit would
    // only add noise. pushWorld remains the fallback if internals shift.
    restore: async (snap) => {
      const direct = await page.evaluate(`(() => {
        const e = (window).__imagine?.engine;
        if (!e?.['working']) return false;
        e['working'] = ${JSON.stringify(snap)};
        e['notify']?.();
        return true;
      })()`);
      if (!direct) await page.evaluate(`(() => {
        const e = (window).__imagine?.engine;
        e['pushWorld'](${JSON.stringify(snap)}, 'refine: revert to best');
      })()`);
      return (await page.evaluate(`(() => JSON.parse(JSON.stringify((window).__imagine?.engine?.['working'])))()`)) as WorldState;
    },
  };

  const world0 = (await page.evaluate(`(() => JSON.parse(JSON.stringify((window).__imagine?.engine?.['working'])))()`)) as WorldState;
  const res = await runRefineLoop(deps, world0, p.text, { maxIter });
  // a provider failure surfaces as an empty proposal list — label it
  // honestly rather than claiming the model chose to stop
  const stopped = res.stopped === 'no-proposals' && lastProposeError ? 'propose-unavailable' : res.stopped;
  return { id: p.id, prompt: p.text, baseline: res.log[0]?.scoreBefore ?? null, final: res.bestScore,
    iterations: res.iterations, stopped, log: res.log,
    objects: res.world.objects.length, note: lastProposeError };
}

const rows: Awaited<ReturnType<typeof refinePrompt>>[] = [];
const exe = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ executablePath: existsSync(exe) ? exe : undefined, headless: true });
let page = await browser.newPage();
// a vite dep re-optimize or renderer hiccup can destroy the JS context
// mid-evaluate — log it, recreate the page, and keep the run honest
process.on('unhandledRejection', (e) => console.log(`    unhandled: ${(e as Error).message.slice(0, 120)}`));
for (const p of PROMPTS.filter((p) => !ONLY || ONLY.includes(p.id))) {
  console.log(`\n■ ${p.text}`);
  try {
    const r = await refinePrompt(page, p, MAX_ITER);
    rows.push(r);
    console.log(`  baseline ${r.baseline?.toFixed(2) ?? '—'} → final ${r.final?.toFixed(2) ?? '—'} · ${r.iterations} iters · ${r.stopped} · ${r.objects} objs`);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    rows.push({ id: p.id, prompt: p.text, baseline: null, final: null, iterations: 0, stopped: 'error', log: [], objects: 0, note: msg.slice(0, 160) });
    console.log(`  error: ${msg.slice(0, 120)}`);
    await page.close().catch(() => {});
    page = await browser.newPage();
  }
}
await browser.close();

mkdirSync('eval', { recursive: true });
writeFileSync('eval/refine-log.json', JSON.stringify({ at: new Date().toISOString(), judge: EVAL.key ? `${EVAL.provider}:${EVAL.model}` : 'unavailable', proposer: PROPOSE.key ? `${PROPOSE.provider}:${PROPOSE.model}` : 'unavailable', rows }, null, 2));
let md = `# Refine log — ${new Date().toISOString().slice(0, 10)}\n\njudge: ${EVAL.key ? `${EVAL.provider}:${EVAL.model}` : 'unavailable'} · proposer: ${PROPOSE.key ? `${PROPOSE.provider}:${PROPOSE.model}` : 'unavailable'}\n\n| prompt | baseline | final | iters | stopped | objs |\n|---|---|---|---|---|---|\n`;
for (const r of rows) md += `| ${r.prompt} | ${r.baseline?.toFixed(2) ?? '—'} | ${r.final?.toFixed(2) ?? '—'} | ${r.iterations} | ${r.stopped} | ${r.objects} |\n`;
for (const r of rows.filter((r) => r.log.length)) {
  md += `\n### ${r.prompt}\n\n| iter | before | after | accepted | edits |\n|---|---|---|---|---|\n`;
  for (const l of r.log) md += `| ${l.iteration} | ${l.scoreBefore?.toFixed(2) ?? '—'} | ${l.scoreAfter?.toFixed(2) ?? '—'} | ${l.accepted ? '✓' : '✗'} | ${l.edits.map((e) => `${e.rationale}${e.dropped ? ` (${e.dropped})` : ''}`).join('; ') || '—'} |\n`;
}
writeFileSync('eval/refine-log.md', md);
console.log(`\n→ eval/refine-log.json + eval/refine-log.md (${rows.length} prompts)`);
