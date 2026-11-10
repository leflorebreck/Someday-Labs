// BUILD BENCHMARK — Phase 1 baseline. 20 fixed prompts, fixed cameras,
// deterministic renders. Two scores where they exist:
//   (a) silhouette IoU vs reference — held-out views only; the accuracy
//       fixtures are single-view so held-out is honestly null
//   (b) VLM judge — 1–5 rubric, 3 samples per render → mean + spread
// Output: eval/benchmark/<id>-<view>.jpg, eval/benchmark.json,
//         docs/accuracy/benchmark.md
// Usage: npx tsx scripts/benchmark.mts [--no-vlm] [--only id1,id2]

import { chromium } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const NO_VLM = process.argv.includes('--no-vlm');
import { llmConfig, llmText } from '../src/generation/llm.ts';
const ONLY = process.argv.find((a) => a.startsWith('--only'))?.split('=')[1]?.split(',');
const dotenv = Object.fromEntries([...readFileSync('.env', 'utf8').matchAll(/^([A-Z_]+)=(.*)$/gm)].map((m) => [m[1], m[2].trim()]));
// judge quota is isolated from /api/imagine/assemble — IMAGINE_EVAL_*
// selects provider, key and model so benchmark runs can't starve
// product interpretation and can swap Gemini ↔ Anthropic
const EVAL = llmConfig({ ...process.env, ...dotenv }, 'EVAL');
const VLM_MODEL = EVAL.model;

type Cat = 'ordinary-catalog' | 'ordinary-other' | 'organic' | 'scene' | 'vehicle' | 'landmark'
  | 'instrument' | 'animal' | 'building' | 'furniture' | 'plant' | 'mechanism' | 'aircraft' | 'artifact' | 'product' | 'watercraft';
interface Prompt { id: string; text: string; cat: Cat; harness?: 'car' | '747' | 'eiffel' }
const PROMPTS: Prompt[] = [
  { id: 'table', text: 'a wooden table', cat: 'ordinary-catalog' },
  { id: 'sofa', text: 'a sofa', cat: 'ordinary-catalog' },
  { id: 'desk-lamp', text: 'a desk lamp', cat: 'ordinary-catalog' },
  { id: 'wine-bottle', text: 'a wine bottle', cat: 'ordinary-catalog' },
  { id: 'mug', text: 'a mug', cat: 'ordinary-catalog' },
  { id: 'bookshelf', text: 'a bookshelf', cat: 'ordinary-catalog' },
  { id: 'door', text: 'a door', cat: 'ordinary-catalog' },
  { id: 'laptop', text: 'a laptop', cat: 'ordinary-catalog' },
  { id: 'hammock', text: 'a hammock', cat: 'ordinary-other' },
  { id: 'ladder', text: 'a ladder', cat: 'ordinary-other' },
  { id: 'bicycle', text: 'a bicycle', cat: 'ordinary-other' },
  { id: 'guitar', text: 'a guitar', cat: 'ordinary-other' },
  { id: 'kettle', text: 'a kettle', cat: 'ordinary-other' },
  { id: 'cat', text: 'a cat', cat: 'organic' },
  { id: 'oak-tree', text: 'an oak tree', cat: 'organic' },
  { id: 'cup-on-table', text: 'a coffee cup on a table', cat: 'scene' },
  { id: 'cafe', text: 'a small café with two chairs', cat: 'scene' },
  { id: 'car', text: 'Mazda MX-5 (photo reference)', cat: 'vehicle', harness: 'car' },
  { id: 'b747', text: 'Boeing 747 (plan drawing)', cat: 'vehicle', harness: '747' },
  { id: 'eiffel', text: 'Eiffel Tower (elevation drawing)', cat: 'landmark', harness: 'eiffel' },
  // named-entity prompts — amendment #2, ≥6 domains, exercises the
  // retrieval rung where groundingQuery fires and assemble elsewhere
  { id: 'ferrari-488', text: 'a Ferrari 488 Spider', cat: 'vehicle' },
  { id: 'cayenne-coupe', text: 'a 2024 Porsche Cayenne Coupe', cat: 'vehicle' },
  { id: 'stratocaster', text: 'a Fender Stratocaster', cat: 'instrument' },
  { id: 'golden-retriever', text: 'a golden retriever', cat: 'animal' },
  { id: 'notre-dame', text: 'Notre-Dame cathedral', cat: 'building' },
  { id: 'shaker-chair', text: 'a Shaker rocking chair', cat: 'furniture' },
  { id: 'saguaro', text: 'a saguaro cactus', cat: 'plant' },
  { id: 'trebuchet', text: 'a trebuchet', cat: 'mechanism' },
  { id: 'sopwith-camel', text: 'a Sopwith Camel biplane', cat: 'aircraft' },
  { id: 'moai', text: 'a Moai statue', cat: 'artifact' },
  { id: 'air-jordan', text: 'a Nike Air Jordan 1', cat: 'product' },
  { id: 'longship', text: 'a Viking longship', cat: 'watercraft' },
];
const VIEWS = ['front', 'side', 'top', 'three4'] as const;

interface Row {
  id: string; prompt: string; cat: Cat; rung: string;
  objects: number; subject: string | null;
  /** grounded-build provenance — dims source/donor, component count,
      verification, build outcome; null when no spec was committed */
  ground: {
    dimsSource?: string | null; dimsFrom?: string | null;
    comps?: number; verification?: { key: string; passed: boolean; detail: string }[];
    buildStatus?: string | null; buildReason?: string | null;
    entity?: string | null; status?: string | null;
  } | null;
  iou: { fitToInput: number | null; heldOut: number | null };
  vlm: Record<string, { mean: number; spread: number }> | null;
  files: string[]; note: string;
}
const rows: Row[] = [];

// ── harness builds (car photo, 747 + Eiffel drawings) — same fixtures
//    the acceptance suite drives; scores reused, never re-tuned
async function harnessBuilds() {
  const { refFixtures, fixturePixels } = await import('../src/accuracy/fixtures/refs');
  const { extract } = await import('../src/accuracy/extract');
  const fit = await import('../src/accuracy/fit');
  const specs = {
    car: { u: 3.915, v: 1.235, kind: 'photo' as const },
    aircraft: { u: 64.4, v: 70.6, kind: 'drawing' as const },
    tower: { u: 125, v: 324, kind: 'drawing' as const },
  };
  const ex: Record<string, ReturnType<typeof extract>> = {};
  for (const k of ['car', 'aircraft', 'tower'] as const) {
    const px = fixturePixels(refFixtures[k]);
    ex[k] = extract(px.gray, px.width, px.height, specs[k], { kind: specs[k].kind });
  }
  const car = fit.fitLoft({
    side: ex.car.views[0], spec: { length: 3.915, width: 1.735, height: 1.235 },
    viewSpecs: { side: { map: { u: 'x', v: 'y' }, u: 3.915, v: 1.235 } },
    widthPrior: 'vehicleTaper', wheels: { radiusFrac: 0.27, positionsFrac: [0.2, 0.8], spokeCount: 5 }, seed: 1,
  });
  const ac = fit.fitPlanform({ top: ex.aircraft.views[0], spec: { map: { u: 'z', v: 'x' }, u: 64.4, v: 70.6, height: 19.4, fuselageDiam: 6.5 }, seed: 1 });
  const tow = fit.fitTower({ elevation: ex.tower.views[0], spec: { map: { u: 'z', v: 'y' }, u: 125, v: 324 }, seed: 1 });
  return {
    car: { mesh: car.built.mesh, fit: car.fit, note: `tier T2 · ${car.built.priorFilled.length ? 'prior: ' + car.built.priorFilled.join(',') : 'all measured'}` },
    '747': { mesh: ac.built.mesh, fit: ac.fit, note: `planform · prior: ${ac.built.priorFilled.join(',') || 'none'}` },
    eiffel: { mesh: tow.built.mesh, fit: tow.fit, note: `tower · prior: ${tow.built.priorFilled.join(',') || 'none'}` },
  };
}

// ── VLM judge — 3 samples per render, mean + spread
async function judge(dataUrl: string, prompt: string, view: string, untextured: boolean): Promise<Record<string, number> | null> {
  if (!EVAL.key) return null;
  const b64 = dataUrl.replace(/^data:image\/\w+;base64,/, '');
  const rubric = `You are grading a 3D build against the request "${prompt}" (view: ${view}). ` +
    (untextured ? 'The render is an untextured engineering mesh — judge the SHAPE only; give materials a null. ' : '') +
    `Score each axis 1-5 (integers), judging only what is visible: ` +
    `recognizability (reads as the requested thing at a glance), proportions (relative sizes correct), ` +
    `features (defining details present — a kettle's spout, a bottle's neck), ` +
    `materials (surfaces read as plausible real materials/colors), ` +
    `artifacts (5 = clean; 1 = floating/clipped/broken geometry). ` +
    `Strict JSON only: {"recognizability":n,"proportions":n,"features":n,"materials":n|null,"artifacts":n,"note":"one sentence"}`;
  for (let attempt = 0; attempt < 5; attempt++) {
    if (attempt) await sleep(attempt === 1 ? 6000 : 8000 * 2 ** (attempt - 2)); // 6s, 8s, 16s, 32s
    const res = await llmText({ provider: EVAL.provider, key: EVAL.key!, model: VLM_MODEL,
      system: 'You are a strict visual grader. Reply with a single JSON object and nothing else.',
      user: rubric, images: [{ mimeType: 'image/jpeg', data: b64 }],
      jsonMode: true, temperature: 0.2, maxTokens: 512, timeoutMs: 60000 });
    if (!res.ok && (res.status === 429 || res.status >= 500 || res.status === 0)) { console.log(`    vlm ${res.error} (try ${attempt + 1})`); continue; }
    if (!res.ok) { console.log(`    vlm ${res.error}`); return null; }
    const j = JSON.parse(res.text) as Record<string, number | string | null>;
    return {
      recognizability: Number(j.recognizability) || 0,
      proportions: Number(j.proportions) || 0,
      features: Number(j.features) || 0,
      materials: j.materials === null ? NaN : (Number(j.materials) || 0),
      artifacts: Number(j.artifacts) || 0,
    };
  }
  console.log('    vlm gave up after retries');
  return null;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** 3 samples → per-axis mean + spread (max-min) */
async function judge3(dataUrl: string, prompt: string, view: string, untextured: boolean) {
  const samples: (Record<string, number> | null)[] = [];
  for (let i = 0; i < 3; i++) { samples.push(await judge(dataUrl, prompt, view, untextured)); if (i < 2) await sleep(1200); }
  const ok = samples.filter((s): s is Record<string, number> => !!s);
  if (!ok.length) return null;
  if (ok.length < 3) console.log(`    vlm: only ${ok.length}/3 samples succeeded`);
  const out: Record<string, { mean: number; spread: number }> = {};
  for (const axis of ['recognizability', 'proportions', 'features', 'materials', 'artifacts']) {
    const vals = ok.map((s) => s[axis]).filter((v) => Number.isFinite(v));
    if (!vals.length) { out[axis] = { mean: NaN, spread: NaN }; continue; }
    out[axis] = { mean: vals.reduce((a, b) => a + b, 0) / vals.length, spread: Math.max(...vals) - Math.min(...vals) };
  }
  return out;
}

// ── main
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await b.newPage();
page.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 160)));
// real provider stays live for assemble/ground — only paid image gen is capped
await page.route(/pollinations\.ai|googleapis\.com\/.*image/, (r) => r.fulfill({ status: 503, body: '{}' }));

mkdirSync('eval/benchmark', { recursive: true });
const save = (id: string, view: string, dataUrl: string | null): string | null => {
  if (!dataUrl) return null;
  const f = `eval/benchmark/${id}-${view}.jpg`;
  writeFileSync(f, Buffer.from(dataUrl.replace(/^data:image\/\w+;base64,/, ''), 'base64'));
  return f;
};

const want = (p: Prompt) => !ONLY || ONLY.includes(p.id);

// engine prompts
for (const p of PROMPTS.filter((x) => !x.harness && want(x))) {
  console.log(`\n■ ${p.text}`);
  const row: Row = { id: p.id, prompt: p.text, cat: p.cat, rung: '?', objects: 0, subject: null, ground: null,
    iou: { fitToInput: null, heldOut: null }, vlm: null, files: [], note: '' };
  try {
    await page.goto('http://localhost:5173/play');
    await page.evaluate(() => localStorage.clear()); // every prompt starts from a clean slate — never renders a previous world as its result
    await page.goto('http://localhost:5173/play?idea=' + encodeURIComponent(p.text));
    await page.waitForSelector('canvas', { timeout: 30000 }).catch(() => {});
    // wait for the build to settle — LLM assemble calls take seconds, so
    // require the engine's busy flags clear AND object count stable ×2
    let n = -1, stable = 0;
    for (let i = 0; i < 60; i++) {
      await page.waitForTimeout(800);
      const s = await page.evaluate(() => {
        const e = (window as any).__imagine?.engine, w = e?.['working'];
        return { n: w?.objects?.length ?? -1,
          busy: !!(e?.['interpreting'] || e?.['materializing']),
          spec: !!w?.grounding };
      });
      if (s.busy) { stable = 0; n = s.n; continue; }
      // never settle before i=10 (~8s) — grounded paths have multi-second
      // model/retrieval calls, and an early 0-object stable read is a race.
      // an EMPTY world with no spec is the free path still mid-flight —
      // generic parts always land ≥1; hold until ~36s before believing 0.
      if (s.n === 0 && !s.spec && i < 45) { stable = 0; continue; }
      if (s.n === n && ++stable >= 3 && s.n >= 0 && i >= 10) break;
      n = s.n;
    }
    const data = await page.evaluate(async () => {
      const w = (window as any).__imagine?.engine?.['working'];
      if (!w) return null;
      const { buildScene } = await import('/src/space/scene.ts');
      const { renderSceneSnapshot } = await import('/src/space/render.ts');
      const spec = buildScene(w);
      const r = spec.framing?.radius ?? 1, c = spec.framing?.center ?? spec.camera.target;
      const cams = {
        front: { position: [c[0], c[1] + 0.22 * r, c[2] + 3.1 * r], target: c },
        side: { position: [c[0] + 3.1 * r, c[1] + 0.22 * r, c[2]], target: c },
        top: { position: [c[0] + 0.001 * r, c[1] + 4 * r, c[2]], target: c },
        three4: { position: [c[0] + 2.1 * r, c[1] + 1.5 * r, c[2] + 2.1 * r], target: c },
      };
      const shots: Record<string, string | null> = {};
      for (const [k, cam] of Object.entries(cams)) shots[k] = await renderSceneSnapshot(w, 800, 450, cam as never);
      return {
        shots, objects: w.objects.length, subject: w.subject,
        grounding: w.grounding ? { catalog: !!w.grounding.catalog, mode: w.grounding.mode, entity: w.grounding.entity?.label,
          status: w.grounding.status, buildResult: w.grounding.buildResult ?? null,
          dimsSource: w.grounding.dimsSource ?? null, dimsFrom: w.grounding.dimsFrom?.entity?.label ?? null,
          comps: w.grounding.components?.length ?? 0, verification: w.grounding.verification ?? null } : null,
        forms: w.objects.filter((o: any) => o.form).length,
      };
    });
    if (!data) { row.note = 'no world'; rows.push(row); continue; }
    row.objects = data.objects;
    row.subject = data.subject;
    const br = data.grounding?.buildResult, gs = data.grounding?.status;
    row.rung = data.grounding?.catalog ? 'catalog'
      : br?.status === 'failed' ? 'retrieval (build failed)'
      : br?.status === 'approximation' ? 'retrieval→approximation'
      : gs === 'not_found' ? (data.forms > 1 ? 'not_found→assemble/free' : 'not_found→approximation')
      : gs === 'needs_input' ? 'retrieval (needs input)'
      : data.grounding ? 'retrieval'
      : data.forms > 1 ? 'assemble/free' : 'approximation';
    if (data.grounding) row.ground = {
      dimsSource: data.grounding.dimsSource, dimsFrom: data.grounding.dimsFrom,
      comps: data.grounding.comps, verification: data.grounding.verification,
      buildStatus: br?.status ?? null, buildReason: br?.reason ?? null,
      entity: data.grounding.entity, status: gs ?? null,
    };
    if (br?.status === 'failed' || br?.status === 'approximation') row.note = (row.note ? row.note + ' · ' : '') + (br.reason ?? br.status);
    for (const v of VIEWS) {
      const f = save(p.id, v, data.shots[v]);
      if (f) row.files.push(f);
    }
    console.log(`  rung ${row.rung} · ${row.objects} objects`);
    if (!NO_VLM) {
      const judged: Record<string, { mean: number; spread: number }[]> = {};
      for (const v of VIEWS) {
        const f = row.files.find((x) => x.includes(`-${v}.jpg`));
        if (!f) continue;
        const s = await judge3('data:image/jpeg;base64,' + readFileSync(f).toString('base64'), p.text, v, false);
        if (s) for (const [k, m] of Object.entries(s)) (judged[k] ??= []).push(m);
      }
      if (Object.keys(judged).length) {
        row.vlm = {};
        for (const [k, ms] of Object.entries(judged)) {
          const vals = ms.filter((m) => Number.isFinite(m.mean));
          if (vals.length) row.vlm[k] = { mean: vals.reduce((a, m) => a + m.mean, 0) / vals.length, spread: Math.max(...vals.map((m) => m.spread)) };
        }
      }
    }
  } catch (e) { row.note = `error: ${(e as Error).message.slice(0, 120)}`; }
  rows.push(row);
}

// harness fixtures
const harness = (await harnessBuilds()) as Record<string, { mesh: { pos: Float32Array; idx: Uint32Array }; fit: number | null; note: string }>;
for (const p of PROMPTS.filter((x) => x.harness && want(x))) {
  console.log(`\n■ ${p.text}`);
  const h = harness[p.harness!];
  const row: Row = { id: p.id, prompt: p.text, cat: p.cat, rung: 'accuracy harness', objects: 0, subject: null,
    iou: { fitToInput: h.fit, heldOut: null }, vlm: null, files: [], note: h.note + ' · single reference view — no held-out' };
  const shots = await page.evaluate(async ({ pos, idx }) => {
    const { renderMeshSnapshot } = await import('/src/space/render.ts');
    const xs = pos.filter((_, i) => i % 3 === 0), ys = pos.filter((_, i) => i % 3 === 1), zs = pos.filter((_, i) => i % 3 === 2);
    const c = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2];
    const r = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), Math.max(...zs) - Math.min(...zs)) / 2;
    const cams = {
      front: { position: [c[0], c[1] + 0.22 * r, c[2] + 3.1 * r], target: c },
      side: { position: [c[0] + 3.1 * r, c[1] + 0.22 * r, c[2]], target: c },
      top: { position: [c[0] + 0.001 * r, c[1] + 4 * r, c[2]], target: c },
      three4: { position: [c[0] + 2.1 * r, c[1] + 1.5 * r, c[2] + 2.1 * r], target: c },
    };
    const out: Record<string, string | null> = {};
    for (const [k, cam] of Object.entries(cams)) out[k] = await renderMeshSnapshot(Array.from(pos), Array.from(idx), cam as never);
    return out;
  }, { pos: Array.from(h.mesh.pos), idx: Array.from(h.mesh.idx) });
  for (const v of VIEWS) { const f = save(p.id, v, shots[v]); if (f) row.files.push(f); }
  console.log(`  fit-to-input ${h.fit?.toFixed(3) ?? 'n/a'} · ${h.note}`);
  if (!NO_VLM) {
    const judged: Record<string, { mean: number; spread: number }[]> = {};
    for (const v of VIEWS) {
      const f = row.files.find((x) => x.includes(`-${v}.jpg`));
      if (!f) continue;
      const s = await judge3('data:image/jpeg;base64,' + readFileSync(f).toString('base64'), p.text, v, true);
      if (s) for (const [k, m] of Object.entries(s)) (judged[k] ??= []).push(m);
    }
    if (Object.keys(judged).length) {
      row.vlm = {};
      for (const [k, ms] of Object.entries(judged)) {
        const vals = ms.filter((m) => Number.isFinite(m.mean));
        if (vals.length) row.vlm[k] = { mean: vals.reduce((a, m) => a + m.mean, 0) / vals.length, spread: Math.max(...vals.map((m) => m.spread)) };
      }
    }
  }
  rows.push(row);
}

await b.close();

// merge into any prior run — --only reruns replace just their own rows
const OUT = 'eval/benchmark.json';
let merged = rows;
if (existsSync(OUT)) {
  const prior = JSON.parse(readFileSync(OUT, 'utf8')) as { rows: Row[] };
  const byId = new Map(prior.rows.map((r) => [r.id, r]));
  for (const r of rows) byId.set(r.id, r);
  merged = PROMPTS.map((p) => byId.get(p.id)).filter((r): r is Row => !!r);
}
writeFileSync(OUT, JSON.stringify({ at: new Date().toISOString(), vlm: NO_VLM ? 'disabled' : VLM_MODEL, rows: merged }, null, 2));
console.log(`\n${rows.length} prompts run, ${merged.length} total → ${OUT}`);
