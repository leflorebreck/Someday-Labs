// ─────────────────────────────────────────────────────────────
// RUNWAY — server side of the cinematic seam.
//
// A video task is NOT a frame render: it has a create → poll → url
// lifecycle, so it gets its own handlers rather than a shim into
// /api/imagine/represent. The credential never reaches the page —
// the browser talks to /api/imagine/cinematic/* and these handlers
// alone hold RUNWAY_API_KEY.
//
// Disabled by default: requires BOTH IMAGINE_RUNWAY=1 (explicit
// opt-in) and RUNWAY_API_KEY (the credential). Bounded: a process
// caps total task creates and dedupes identical requests to one
// upstream task. Framework-free — vite.config mounts thin wrappers
// and tests inject a stub fetch.
// ─────────────────────────────────────────────────────────────

export interface CinematicEnv { RUNWAY_API_KEY?: string; IMAGINE_RUNWAY?: string }
export interface Reply { status: number; body: unknown }

export const RUNWAY_BASE = 'https://api.dev.runwayml.com/v1';
export const RUNWAY_VERSION = '2024-11-06';
export const RUNWAY_MODEL = 'gen4_turbo';
const MAX_TASKS = 6;
const MAX_PROMPT = 2000;
const MAX_IMAGE = 8e6;      // ~6MB data URL — a first frame, not a library

export function cinematicEnabled(env: CinematicEnv): boolean {
  return env.IMAGINE_RUNWAY === '1' && !!env.RUNWAY_API_KEY;
}

export function createCinematicHandlers(env: CinematicEnv, fetcher: typeof fetch = fetch) {
  const dedupe = new Map<string, string>();     // request key → task id (bounded by MAX_TASKS)
  let created = 0;
  const key = () => env.RUNWAY_API_KEY!;
  const enabled = cinematicEnabled(env);
  const headers = () => ({
    authorization: `Bearer ${key()}`,
    'content-type': 'application/json',
    'x-runway-version': RUNWAY_VERSION,
  });
  const redact = (s: string) => s.replaceAll(key(), '[redacted]');
  const off = (): Reply => ({ status: 503, body: { error: 'cinematic generation is not configured on this server' } });

  const status = async (): Promise<Reply> =>
    enabled
      ? { status: 200, body: { enabled: true, provider: 'runway', model: RUNWAY_MODEL } }
      : { status: 503, body: { enabled: false, needs: 'RUNWAY_API_KEY + IMAGINE_RUNWAY=1' } };

  const create = async (body: { prompt?: string; image?: string; duration?: number; ratio?: string }): Promise<Reply> => {
    if (!enabled) return off();
    if (typeof body.prompt !== 'string' || !body.prompt.trim() || body.prompt.length > MAX_PROMPT)
      return { status: 400, body: { error: 'prompt required (≤2000 chars)' } };
    // gen4_turbo is image-to-video — the adapter is honest that it
    // anchors on a first frame; text-only video is a different model
    if (typeof body.image !== 'string' || !body.image.startsWith('data:image/') || body.image.length > MAX_IMAGE)
      return { status: 400, body: { error: 'first frame required — a data:image/ URL under ~6MB' } };
    const duration = body.duration === 10 ? 10 : 5;
    const ratio = body.ratio === '720:1280' ? '720:1280' : body.ratio === '960:960' ? '960:960' : '1280:720';
    const dkey = `${body.prompt.trim()}|${body.image.length}|${body.image.slice(-64)}|${duration}|${ratio}`;
    const existing = dedupe.get(dkey);
    if (existing) return { status: 200, body: { id: existing, deduped: true } };
    if (created >= MAX_TASKS) return { status: 429, body: { error: `cinematic budget reached — ${MAX_TASKS} tasks per server session` } };

    const upstream = await fetcher(`${RUNWAY_BASE}/image_to_video`, {
      method: 'POST', headers: headers(),
      body: JSON.stringify({ model: RUNWAY_MODEL, promptImage: body.image, promptText: body.prompt.trim(), duration, ratio }),
      signal: AbortSignal.timeout(30_000),
    });
    const data = await upstream.json().catch(() => ({})) as { id?: string; error?: string };
    if (!upstream.ok) return { status: upstream.status, body: { error: redact(String(data.error ?? `HTTP ${upstream.status}`)) } };
    if (!data.id) return { status: 502, body: { error: 'video service returned no task id' } };
    created++;
    dedupe.set(dkey, data.id);
    return { status: 200, body: { id: data.id } };
  };

  const poll = async (id: string): Promise<Reply> => {
    if (!enabled) return off();
    if (!/^[\w-]{6,64}$/.test(id)) return { status: 400, body: { error: 'invalid task id' } };
    const upstream = await fetcher(`${RUNWAY_BASE}/tasks/${encodeURIComponent(id)}`, {
      headers: headers(), signal: AbortSignal.timeout(15_000),
    });
    const data = await upstream.json().catch(() => ({})) as
      { status?: string; output?: string[]; failure?: string; error?: string };
    if (!upstream.ok) return { status: upstream.status, body: { error: redact(String(data.error ?? `HTTP ${upstream.status}`)) } };
    const st = data.status ?? 'PENDING';
    if (st === 'SUCCEEDED') {
      const url = data.output?.[0];
      if (typeof url === 'string' && url.startsWith('https://')) return { status: 200, body: { status: 'SUCCEEDED', url } };
      return { status: 502, body: { error: 'video service finished without output' } };
    }
    if (st === 'FAILED' || st === 'CANCELLED')
      return { status: 200, body: { status: st, error: String(data.failure ?? `task ${st.toLowerCase()}`) } };
    return { status: 200, body: { status: st } };
  };

  return { status, create, poll };
}
