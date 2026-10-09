// ─────────────────────────────────────────────────────────────
// POLLINATIONS PROVIDER — real image generation.
//
// Pollinations' legacy anonymous endpoint (image.pollinations.ai)
// is now heavily IP-throttled and returns 402 behind shared
// proxies. The supported path is gen.pollinations.ai with an API
// key (availability and pricing depend on the account and model).
// Only a publishable key may be read from localStorage at
// 'imagine.pollinations.key'. Without an allowed model we try the
// legacy endpoint, but it will often rate-limit.
//
// Emits the procedural sketch immediately, then the model frame
// when it resolves. On failure NO final frame is emitted — the
// sketch remains, labeled as the live approximation it is.
// ─────────────────────────────────────────────────────────────

import type { VisualProvider, RenderRequest, Frame } from './provider';
import { ProviderFailure, failureFromStatus } from './provider';
import { paintWorld } from './procedural';

const TIMEOUT = 20000;
const LEGACY = 'https://image.pollinations.ai/prompt';
const GEN = 'https://gen.pollinations.ai/image';

function apiKey(): string | null {
  try {
    // Publishable-key handoff is removed from the address after reading.
    const page = typeof location === 'undefined' ? null : new URL(location.href);
    const fromUrl = page?.searchParams.get('pollinationsKey');
    if (fromUrl && page) {
      if (fromUrl.startsWith('pk_')) localStorage.setItem('imagine.pollinations.key', fromUrl);
      page.searchParams.delete('pollinationsKey');
      history.replaceState(null, '', page);
    }
    const stored = localStorage.getItem('imagine.pollinations.key');
    return stored?.startsWith('pk_') ? stored : null;
  } catch { return null; }
}

// Keys can restrict which models they may call — resolve the best
// allowed model once per session instead of hardcoding 'flux'.
let modelCache: string | null | undefined;
let cachedKey: string | null = null;
const PREFERRED = ['flux', 'turbo', 'seedream', 'nanobanana', 'gptimage', 'kontext'];

async function pickModel(key: string): Promise<string | null> {
  if (cachedKey === key && modelCache !== undefined) return modelCache;
  cachedKey = key;
  try {
    const res = await fetch(`${GEN}/models`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const list = await res.json();
    const names: string[] = (Array.isArray(list) ? list : [])
      .map((m: unknown) => (typeof m === 'string' ? m : (m as { name?: string; id?: string })?.name ?? (m as { id?: string })?.id))
      .filter((n): n is string => !!n);
    modelCache = PREFERRED.find((m) => names.includes(m)) ?? names[0] ?? null;
  } catch { modelCache = 'flux'; } // probe failed — try the default anyway
  return modelCache;
}

function imageURL(prompt: string, seed: number, w: number, h: number, model: string, key: string | null) {
  const p = encodeURIComponent(prompt);
  const base = `width=${w}&height=${h}&seed=${seed}&model=${model}&nologo=true&referrer=imagine`;
  return key
    ? `${GEN}/${p}?${base}&enhance=false`
    : `${LEGACY}/${p}?${base}&enhance=false`;
}

function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) { reject(new DOMException('Aborted', 'AbortError')); return; }
    const onAbort = () => { clearTimeout(t); reject(new DOMException('Aborted', 'AbortError')); };
    const t = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(); }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

// fetch (not <img>) so 402/429/5xx surface as real errors instead of
// a silent decode failure, and so cancellation actually aborts.
class ImageFailure extends Error {
  readonly status: number;
  constructor(status: number) { super(`Image request failed (${status})`); this.status = status; }
}

async function fetchImage(url: string, signal?: AbortSignal, key?: string | null): Promise<Frame> {
  signal?.throwIfAborted();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(new Error('timeout')), TIMEOUT);
  const onAbort = () => ctl.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const res = await fetch(url, { signal: ctl.signal, headers: key ? { Authorization: `Bearer ${key}` } : undefined });
    if (!res.ok) throw new ImageFailure(res.status);
    const blob = await res.blob();
    if (!blob.type.startsWith('image/')) throw new Error('not an image');
    const data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Image could not be read'));
      reader.readAsDataURL(blob);
    });
    signal?.throwIfAborted();
    return { kind: 'final', url: data };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

// Transient service limits may resolve after a bounded delay —
// no fixed anonymous quota or successful generation is assumed.
const RETRY_DELAYS = [15000, 30000];

async function load(url: string, signal?: AbortSignal, key?: string | null): Promise<Frame> {
  let err: unknown;
  for (let attempt = 0; attempt <= RETRY_DELAYS.length; attempt++) {
    try { return await fetchImage(url, signal, key); }
    catch (e) {
      if (signal?.aborted || !(e instanceof ImageFailure) || ![429, 502, 503, 504, ...(!key ? [402] : [])].includes(e.status)) throw e;
      err = e;
      const wait = RETRY_DELAYS[attempt];
      if (wait) await sleep(wait, signal);
    }
  }
  throw err;
}

export const pollinationsProvider: VisualProvider = {
  id: 'pollinations',
  name: 'Pollinations',
  // text → image only. No image-edit, no reference input, no identity
  // preservation — continuity requests degrade to fresh generation,
  // and the engine records that honestly in the representation log.
  capabilities: ['text-to-image'],
  capabilityLevel: 1,
  async *render(req: RenderRequest): AsyncGenerator<Frame> {
    // instant sketch so the world materializes while the model paints
    req.signal?.throwIfAborted();
    const sketch = paintWorld(req.world, req.width, req.height);
    yield { kind: 'sketch', url: sketch.toDataURL('image/jpeg', 0.8) };

    const key = apiKey();
    const model = key ? await pickModel(key) : null;
    // keyed path if the key allows a model; otherwise the anonymous
    // legacy endpoint (best effort only; may deny the request)
    const url = imageURL(req.prompt, req.world.seed, req.width, req.height, model ?? 'flux', model ? key : null);
    try {
      yield await load(url, req.signal, model ? key : null);
    } catch (e) {
      // never fake a final — surface the typed failure so the caller
      // can distinguish a denied request from a dead network
      if (e instanceof DOMException && e.name === 'AbortError') return;
      if (e instanceof ImageFailure) {
        const detail = key && model
          ? `Pollinations ${e.status} (keyed, model ${model})`
          : `Pollinations ${e.status} (anonymous)`;
        throw new ProviderFailure(failureFromStatus(e.status), detail, e.status);
      }
      throw new ProviderFailure('provider_unavailable', `Pollinations unreachable — ${(e as Error).message}`);
    }
  },
  async available() {
    const key = apiKey();
    if (key && await pickModel(key)) return true;
    return typeof navigator === 'undefined' || navigator.onLine !== false;
  },
};
