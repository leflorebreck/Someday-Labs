// Shared VLM judge — the same rubric grades dev-loop critique and the
// benchmark so scores are comparable. Configured per lane (IMAGINE_EVAL_*
// or any llmConfig tag); no key → honest null, never a fabricated score.

import { llmText, llmConfig } from './llm.ts';

/** The lane config shape llmConfig returns — provider + optional key + model. */
export type JudgeConfig = ReturnType<typeof llmConfig>;
export { llmConfig };

export const JUDGE_AXES = ['recognizability', 'proportions', 'features', 'materials', 'artifacts'] as const;
export type JudgeAxis = (typeof JUDGE_AXES)[number];
export type JudgeScores = Record<JudgeAxis, number>; // NaN = axis not gradable (e.g. materials on untextured)

export function judgeRubric(prompt: string, view: string, untextured: boolean): string {
  return `You are grading a 3D build against the request "${prompt}" (view: ${view}). ` +
    (untextured ? 'The render is an untextured engineering mesh — judge the SHAPE only; give materials a null. ' : '') +
    `Score each axis 1-5 (integers), judging only what is visible: ` +
    `recognizability (reads as the requested thing at a glance), proportions (relative sizes correct), ` +
    `features (defining details present — a kettle's spout, a bottle's neck), ` +
    `materials (surfaces read as plausible real materials/colors), ` +
    `artifacts (5 = clean; 1 = floating/clipped/broken geometry). ` +
    `Strict JSON only: {"recognizability":n,"proportions":n,"features":n,"materials":n|null,"artifacts":n,"note":"one sentence"}`;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** One graded sample — null on provider failure after retries. */
export async function judgeFrame(
  dataUrl: string, prompt: string, view: string, untextured: boolean,
  cfg: JudgeConfig, _samples = 1, log: (m: string) => void = () => {},
): Promise<JudgeScores | null> {
  if (!cfg.key) return null;
  const b64 = dataUrl.replace(/^data:image\/\w+;base64,/, '');
  const rubric = judgeRubric(prompt, view, untextured);
  for (let attempt = 0; attempt < 5; attempt++) {
    if (attempt) await sleep(attempt === 1 ? 6000 : 8000 * 2 ** (attempt - 2));
    const res = await llmText({ provider: cfg.provider, key: cfg.key, model: cfg.model, lane: 'EVAL', env: cfg.env,
      system: 'You are a strict visual grader. Reply with a single JSON object and nothing else.',
      user: rubric, images: [{ mimeType: 'image/jpeg', data: b64 }],
      jsonMode: true, temperature: 0.2, maxTokens: 512, timeoutMs: 60000 });
    if (!res.ok && (res.status === 429 || res.status >= 500 || res.status === 0)) { log(`    vlm ${res.error} (try ${attempt + 1})`); continue; }
    if (!res.ok) { log(`    vlm ${res.error}`); return null; }
    try {
      const j = JSON.parse(res.text) as Record<string, number | string | null>;
      return {
        recognizability: Number(j.recognizability) || 0,
        proportions: Number(j.proportions) || 0,
        features: Number(j.features) || 0,
        materials: j.materials === null ? NaN : (Number(j.materials) || 0),
        artifacts: Number(j.artifacts) || 0,
      };
    } catch { /* malformed JSON — retry */ }
  }
  log('    vlm gave up after retries');
  return null;
}

/** N samples per axis → mean + spread, matching the benchmark's reporting. */
export async function judgeFrame3(
  dataUrl: string, prompt: string, view: string, untextured: boolean,
  cfg: JudgeConfig, log: (m: string) => void = () => {},
): Promise<Record<JudgeAxis, { mean: number; spread: number }> | null> {
  const samples: (JudgeScores | null)[] = [];
  for (let i = 0; i < 3; i++) {
    samples.push(await judgeFrame(dataUrl, prompt, view, untextured, cfg, 1, log));
    if (i < 2) await sleep(1200);
  }
  const ok = samples.filter((s): s is JudgeScores => !!s);
  if (!ok.length) return null;
  if (ok.length < 3) log(`    vlm: only ${ok.length}/3 samples succeeded`);
  const out = {} as Record<JudgeAxis, { mean: number; spread: number }>;
  for (const axis of JUDGE_AXES) {
    const vals = ok.map((s) => s[axis]).filter((v) => Number.isFinite(v));
    if (!vals.length) { out[axis] = { mean: NaN, spread: NaN }; continue; }
    out[axis] = { mean: vals.reduce((a, b) => a + b, 0) / vals.length, spread: Math.max(...vals) - Math.min(...vals) };
  }
  return out;
}

/** Overall rubric score: mean of gradable axes, artifacts weighted equally.
 *  Returns null when nothing was gradable. */
export function overallScore(axes: Record<string, { mean: number } | undefined>): number | null {
  const vals = Object.values(axes).map((a) => a?.mean).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
}
