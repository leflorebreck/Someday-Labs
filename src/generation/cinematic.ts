// ─────────────────────────────────────────────────────────────
// CINEMATIC — the client side of the video seam.
//
// A cinematic job is deliberately NOT a VisualProvider: that
// contract yields image frames and every consumer treats them as
// <img> sources. A video task is a different artifact — create,
// poll, one url — so it gets its own honest interface. Whatever
// UI eventually offers "launch preview" calls this; nothing else
// changes. Disabled-by-default: the adapter reports unavailable
// unless the server proxy says the feature is enabled, and a
// failure is always typed, never a fake clip.
// ─────────────────────────────────────────────────────────────

import { ProviderFailure, failureFromStatus, type ProviderCapability } from './provider';

export interface CinematicRequest {
  prompt: string;
  /** data-URL first frame — gen4_turbo is image-to-video */
  image: string;
  duration?: 5 | 10;
  ratio?: '1280:720' | '720:1280' | '960:960';
  signal?: AbortSignal;
}
export interface CinematicResult { id: string; url: string }

export interface CinematicProvider {
  id: string;
  name: string;
  capability: ProviderCapability;
  /** honest probe — is the server proxy configured + enabled? */
  available(): Promise<boolean>;
  /** create + poll to completion; throws ProviderFailure, never fakes */
  generate(req: CinematicRequest): Promise<CinematicResult>;
}

const POLL_MS = 3000;
const POLL_BUDGET_MS = 180_000;   // ~3 min, then an honest timeout — tasks do not run forever

export function runwayCinematic(opts: { base?: string; pollMs?: number; budgetMs?: number } = {}): CinematicProvider {
  const base = opts.base ?? '';
  const pollMs = opts.pollMs ?? POLL_MS;
  const budgetMs = opts.budgetMs ?? POLL_BUDGET_MS;
  return {
    id: 'runway-gen4',
    name: 'Runway Gen-4 Turbo (server-proxied)',
    capability: 'video',
    async available() {
      try {
        const res = await fetch(`${base}/api/imagine/cinematic/status`);
        if (!res.ok) return false;
        const j = await res.json() as { enabled?: boolean };
        return j.enabled === true;
      } catch { return false; }
    },
    async generate(req) {
      const res = await fetch(`${base}/api/imagine/cinematic`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ prompt: req.prompt, image: req.image, duration: req.duration, ratio: req.ratio }),
        signal: req.signal,
      });
      const body = await res.json().catch(() => ({})) as { id?: string; error?: string };
      if (!res.ok) throw new ProviderFailure(failureFromStatus(res.status), body.error ?? `cinematic request failed (${res.status})`, res.status);
      if (!body.id) throw new ProviderFailure('representation_failed', 'cinematic service returned no task id');
      const t0 = Date.now();
      for (;;) {
        req.signal?.throwIfAborted();
        if (Date.now() - t0 > budgetMs)
          throw new ProviderFailure('provider_unavailable', `cinematic task exceeded the ${Math.round(budgetMs / 1000)}s poll budget`);
        await new Promise((r) => setTimeout(r, pollMs));
        req.signal?.throwIfAborted();
        const s = await fetch(`${base}/api/imagine/cinematic/task?id=${encodeURIComponent(body.id)}`, { signal: req.signal });
        const st = await s.json().catch(() => ({})) as { status?: string; url?: string; error?: string };
        if (!s.ok) throw new ProviderFailure(failureFromStatus(s.status), st.error ?? `cinematic poll failed (${s.status})`, s.status);
        if (st.status === 'SUCCEEDED' && st.url) return { id: body.id, url: st.url };
        if (st.status === 'FAILED' || st.status === 'CANCELLED')
          throw new ProviderFailure('representation_failed', st.error ?? `cinematic task ${st.status.toLowerCase()}`);
      }
    },
  };
}
