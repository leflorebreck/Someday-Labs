// ─────────────────────────────────────────────────────────────
// GEMINI IMAGE PROVIDER — reference-aware generation & editing.
//
// Talks to the same-origin /api/imagine/represent proxy, which
// holds the credential server-side (GEMINI_API_KEY). The browser
// never sees a key and never speaks to Google directly.
//
// What this provider can genuinely do: text→image, and
// reference-conditioned generation — the prior representation is
// sent back in so the model returns THE SAME thing, changed.
// That is level-3 capability. It does not persist identity across
// sessions beyond the reference image itself, and it is not
// video, 3D, or spatial.
// ─────────────────────────────────────────────────────────────

import type { VisualProvider, RenderRequest, Frame } from './provider';
import { ProviderFailure, failureFromStatus } from './provider';
import { paintWorld } from './procedural';

// Same-origin proxy by default; a separately deployed proxy can
// be named via VITE_IMAGINE_IMAGE_ENDPOINT at build time.
const BASE = ((import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env?.VITE_IMAGINE_IMAGE_ENDPOINT) ?? '';
const STATUS = `${BASE}/api/imagine/status`;
const REPRESENT = `${BASE}/api/imagine/represent`;
const TIMEOUT = 75_000;

// What the reference means for the model, said plainly — not a
// prompt trick, an honest description of the requested operation.
function continuityPrefix(req: RenderRequest): string | null {
  if (!req.reference) return null;
  const subject = req.world.subject ?? 'the subject';
  if (req.operation === 'edit')
    return `This is the same ${subject} as in the reference image. Keep it clearly recognizable as the same thing — same design, same identity — and change only what is described below.`;
  if (req.operation === 'variant')
    return `Use the reference image as the same ${subject}, explored in a different direction.`;
  return `Use the reference image as visual continuity for the same ${subject}.`;
}

export const geminiProvider: VisualProvider = {
  id: 'gemini',
  name: 'Gemini image',
  capabilities: ['text-to-image', 'image-edit', 'image-reference'],
  capabilityLevel: 3,
  async *render(req: RenderRequest): AsyncGenerator<Frame> {
    req.signal?.throwIfAborted();
    const sketch = paintWorld(req.world, req.width, req.height);
    yield { kind: 'sketch', url: sketch.toDataURL('image/jpeg', 0.8) };

    const prefix = continuityPrefix(req);
    const prompt = prefix ? `${prefix}\n\n${req.prompt}` : req.prompt;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(new Error('timeout')), TIMEOUT);
    const onAbort = () => ctl.abort();
    req.signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const res = await fetch(REPRESENT, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ prompt, reference: req.reference?.frame, width: req.width, height: req.height }),
        signal: ctl.signal,
      });
      const body = await res.json().catch(() => ({})) as { image?: string; error?: string };
      if (!res.ok) throw new ProviderFailure(failureFromStatus(res.status), body.error ?? `image service HTTP ${res.status}`, res.status);
      if (!body.image?.startsWith('data:image/')) throw new ProviderFailure('representation_failed', body.error ?? 'image service returned no image');
      req.signal?.throwIfAborted();
      yield { kind: 'final', url: body.image };
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
      if (e instanceof ProviderFailure) throw e;
      const msg = (e as Error)?.message ?? String(e);
      if (/abort|timeout/i.test(msg) && req.signal?.aborted) return;
      throw new ProviderFailure('provider_unavailable', `Gemini unreachable — ${msg}`);
    } finally {
      clearTimeout(timer);
      req.signal?.removeEventListener('abort', onAbort);
    }
  },
  async available() {
    try {
      const res = await fetch(STATUS, { signal: AbortSignal.timeout(4000) });
      if (!res.ok) return false;
      // an SPA fallback answers 200 for anything — only the real
      // proxy says it is configured
      const body = await res.json().catch(() => null) as { configured?: boolean } | null;
      return body?.configured === true;
    } catch { return false; }
  },
};
