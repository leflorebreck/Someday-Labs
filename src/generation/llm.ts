// Self-contained: imported by vite.config.ts (nodenext program), scripts
// (tsx), AND src (bundler program) — it must not import from src or it
// drags the tree into the config's typecheck.
//
// One seam for every text-model call the pipeline makes (entity resolver,
// component proposer, benchmark judge). Provider and credential are chosen
// per callsite from env so eval traffic can live on a different quota than
// interactive traffic: IMAGINE_RESOLVE_*, IMAGINE_EVAL_*, IMAGINE_PROPOSE_*.
// A call with no configured key returns ok:false, never a guess.

export type LlmProvider = 'gemini' | 'anthropic';

export interface LlmImage { data: string; mimeType: string }
export interface LlmRequest {
  provider: LlmProvider;
  key: string;
  model: string;
  system: string;
  user: string;
  images?: LlmImage[];
  jsonMode?: boolean;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  /** lane tag for cap+failure accounting ('RESOLVE','PROPOSE','EVAL') */
  lane?: string;
  env?: Record<string, string | undefined>;
}
export interface LlmResult { ok: boolean; status: number; text: string; error?: string; lane?: string }

/** Why a lane call failed — eval runs report these tags; a `quota`
    failure is never counted as a logic failure. */
export type LaneFailure = 'quota' | 'provider_error' | 'timeout' | 'logic';
export function laneFailureOf(r: LlmResult): LaneFailure | null {
  if (r.ok) return null;
  const e = `${r.error ?? ''} ${r.status}`;
  if (r.status === 429 || /quota|rate.limit|resource.exhaust|429/i.test(e)) return 'quota';
  if (r.status === 0 || /timed? ?out|abort/i.test(e)) return 'timeout';
  if (r.status >= 500 || r.status === 401 || r.status === 403 || /HTTP \d/i.test(e)) return 'provider_error';
  return 'logic';
}

/** Per-lane daily call cap — IMAGINE_{TAG}_DAILY_CAP. Counts are
    in-process, date-rolled; the dev server owns this file's process.
    Cap hit → ok:false + lane:'quota' so callers fail honestly. */
const laneCalls = new Map<string, { day: string; count: number }>();
function laneCap(env: Record<string, string | undefined>, tag: string): number {
  const v = parseInt(env[`IMAGINE_${tag}_DAILY_CAP`] ?? '', 10);
  return Number.isFinite(v) && v > 0 ? v : 0;   // 0 = uncapped
}
export function laneRecord(tag: string) {
  const day = new Date().toISOString().slice(0, 10);
  const c = laneCalls.get(tag);
  if (!c || c.day !== day) laneCalls.set(tag, { day, count: 1 });
  else c.count++;
}
export function laneCallsToday(tag: string): number {
  const c = laneCalls.get(tag);
  return c?.day === new Date().toISOString().slice(0, 10) ? c.count : 0;
}
export function laneCapHit(env: Record<string, string | undefined>, tag: string): boolean {
  const cap = laneCap(env, tag);
  return cap > 0 && laneCallsToday(tag) >= cap;
}

export const DEFAULT_MODEL: Record<LlmProvider, string> = {
  gemini: 'gemini-3.1-flash-lite',
  anthropic: 'claude-haiku-4-5-20251001',
};

/** Env lookup for a callsite family: IMAGINE_{TAG}_{PROVIDER|KEY|MODEL},
    falling back to the shared GEMINI_API_KEY only when no dedicated key
    is set. `tag` is e.g. 'RESOLVE', 'EVAL', 'PROPOSE'. */
export function llmConfig(env: Record<string, string | undefined>, tag: string): { provider: LlmProvider; key?: string; model: string; env: Record<string, string | undefined> } {
  const pick = (k: string) => env[`IMAGINE_${tag}_${k}`];
  const provider: LlmProvider = pick('PROVIDER') === 'anthropic' ? 'anthropic' : 'gemini';
  const key = pick('KEY')
    || (provider === 'anthropic' ? env.ANTHROPIC_API_KEY : env.GEMINI_API_KEY)
    || env.GEMINI_API_KEY;
  const model = pick('MODEL') || DEFAULT_MODEL[provider];
  return { provider, key, model, env };
}

async function geminiCall(r: LlmRequest): Promise<LlmResult> {
  const parts: unknown[] = [{ text: r.user }];
  for (const img of r.images ?? []) parts.push({ inlineData: { mimeType: img.mimeType, data: img.data } });
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${r.model}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': r.key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: r.system }] },
      contents: [{ role: 'user', parts }],
      generationConfig: {
        ...(r.jsonMode ? { responseMimeType: 'application/json' } : {}),
        temperature: r.temperature ?? 0.2,
        maxOutputTokens: r.maxTokens ?? 1024,
      },
    }),
    signal: AbortSignal.timeout(r.timeoutMs ?? 45000),
  });
  if (!res.ok) return { ok: false, status: res.status, text: '', error: `gemini HTTP ${res.status}` };
  const data = await res.json() as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
  return { ok: true, status: res.status, text };
}

async function anthropicCall(r: LlmRequest): Promise<LlmResult> {
  const content: unknown[] = [];
  for (const img of r.images ?? [])
    content.push({ type: 'image', source: { type: 'base64', media_type: img.mimeType, data: img.data } });
  content.push({ type: 'text', text: r.user });
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': r.key, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({
      model: r.model,
      system: r.system + (r.jsonMode ? '\nRespond with a single JSON object and nothing else.' : ''),
      messages: [{ role: 'user', content }],
      temperature: r.temperature ?? 0.2,
      max_tokens: r.maxTokens ?? 1024,
    }),
    signal: AbortSignal.timeout(r.timeoutMs ?? 45000),
  });
  if (!res.ok) return { ok: false, status: res.status, text: '', error: `anthropic HTTP ${res.status}` };
  const data = await res.json() as { content?: { type?: string; text?: string }[] };
  const text = (data.content ?? []).filter((b) => b.type === 'text').map((b) => b.text ?? '').join('');
  return { ok: true, status: res.status, text };
}

export async function llmText(r: LlmRequest): Promise<LlmResult> {
  if (r.lane && laneCapHit(r.env ?? {}, r.lane))
    return { ok: false, status: 429, text: '', error: `lane ${r.lane} daily cap reached`, ...{ lane: r.lane } };
  if (r.lane) laneRecord(r.lane);
  try {
    const res = r.provider === 'anthropic' ? await anthropicCall(r) : await geminiCall(r);
    return { ...res, ...(r.lane ? { lane: r.lane } : {}) } as LlmResult;
  }
  catch (e) { return { ok: false, status: 0, text: '', error: (e as Error).message, ...(r.lane ? { lane: r.lane } : {}) } as LlmResult; }
}
