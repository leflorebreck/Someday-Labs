// ─────────────────────────────────────────────────────────────
// IMAGE JOBS — the hybrid pipeline's asynchronous half.
//
//   mutation → settle → renderPasses(state) → provider → image
//
// One job per entity at a time: a newer mutation supersedes the
// pending job. Results cache on the hash of every input, so
// "narrower" → "wider" → "narrower" returns instantly. Draft jobs
// warm the cache; final jobs answer explicit render requests.
//
// Data flows one way — state → 3D → passes → image. Images never
// write back to state; they land in `results` tagged with the
// stateHash they depict.
// ─────────────────────────────────────────────────────────────

import type { WorldState, Camera, Environment } from '../core/types';
import { cloneWorld } from '../core/world';
import { appearanceHash, fnv1a } from '../core/hash';
import { compilePrompt } from '../generation/prompt';
import { registry } from '../generation';
import type { VisualProvider } from '../generation/provider';
import { ProviderFailure } from '../generation/provider';
import type { RenderPasses } from '../space/passes';
import { driftGate } from '../validation/iou';

export type JobStatus = 'pending' | 'passes' | 'rendering' | 'validating' | 'ready' | 'ready_with_warning' | 'failed' | 'superseded' | 'unavailable';

export interface ImageJob {
  id: string;
  entityId: string;
  entityIds: string[];      // subject + components depicted
  stateVersion: number;
  stateHash: string;
  camera: Camera;
  environment: Environment;
  style: string[];
  seed: number;
  tier: 'draft' | 'final';
  status: JobStatus;
  createdAt: number;
  error?: string;
  /** which passes the provider actually received */
  conditioned: 'control-maps' | 'reference' | 'none';
  /** geometry-gate score — logged for every validated job */
  iou?: number;
}

export interface JobResult {
  job: ImageJob;
  url: string;
  providerId: string;
  width: number;
  height: number;
  /** component-ID mask: pixel → entity, from the same camera as the image */
  idMap?: Record<string, string>;
  mask?: ImageData;
}

/** mask-space pixel → entity id. Blended edge pixels may not match
    a swatch exactly — those honestly return null, never a guess. */
export function pickFromMask(idMap: Record<string, string>, mask: ImageData, fx: number, fy: number): string | null {
  const x = Math.min(mask.width - 1, Math.max(0, Math.round(fx * (mask.width - 1))));
  const y = Math.min(mask.height - 1, Math.max(0, Math.round(fy * (mask.height - 1))));
  const i = (y * mask.width + x) * 4;
  const hex = ((mask.data[i] << 16) | (mask.data[i + 1] << 8) | mask.data[i + 2]).toString(16).padStart(6, '0');
  return idMap[hex] ?? null;
}

interface QueueDeps {
  settleMs?: () => number;
  onJob?: (job: ImageJob) => void;
  onResult?: (result: JobResult) => void;
  /** seams for evaluation/tests — default: real WebGL passes + registry */
  renderPasses?: (w: WorldState) => Promise<RenderPasses | null>;
  provider?: () => Promise<VisualProvider | null>;
  /** contract 2 — a result is "latest" only while the hash it
      depicts is still the entity's current appearance hash */
  currentHash?: (entityId: string) => string;
}

const RETRYABLE = new Set(['provider_unavailable', 'provider_unauthorized', 'provider_rate_limited']);
const STRICT = 'Preserve the geometry, silhouette and proportions exactly as shown in the reference render — change only materials, finish, lighting and setting as described.';

const camKey = (c: Camera) => `${c.shot}@${c.zoom.toFixed(2)}`;

export class ImageJobQueue {
  private pending = new Map<string, { job: ImageJob; timer: ReturnType<typeof setTimeout>; ctl: AbortController }>();
  private cache = new Map<string, JobResult>();
  private latest = new Map<string, JobResult>();   // entityId → newest ready image
  private seq = 0;
  private deps: QueueDeps;
  constructor(deps: QueueDeps = {}) { this.deps = deps; }

  /** key everything that could change the image */
  private key(job: ImageJob) {
    return fnv1a(`${job.entityId}|${job.stateHash}|${camKey(job.camera)}|${job.seed}|${job.tier}`);
  }

  /** deterministic per-entity seed — same entity, same seed, always */
  private seedFor(entityId: string) {
    return parseInt(fnv1a(`seed:${entityId}`), 16);
  }

  /** the newest ready image for an entity whose hash still matches
      the current state — contract 2 keeps older results out */
  latestFor(entityId: string) { return this.latest.get(entityId); }

  /** adopt a result as the entity's latest only when it depicts the
      current state; an older-revision result stays cached under its
      own stateHash (contract 2) */
  private adopt(result: JobResult) {
    const current = this.deps.currentHash?.(result.job.entityId);
    if (current !== undefined && result.job.stateHash !== current) return;
    this.latest.set(result.job.entityId, result);
  }

  /** the job currently pending/in-flight for an entity, if any */
  jobFor(entityId: string) { return this.pending.get(entityId)?.job ?? null; }

  cacheKeyFor(job: ImageJob) { return this.key(job); }

  /** Queue a job for the world's subject. A pending job for the same
      entity is superseded; a cached identical job resolves instantly. */
  enqueue(world: WorldState, tier: 'draft' | 'final'): ImageJob | null {
    const entityId = world.subjectId;
    if (!entityId) return null;
    const w = cloneWorld(world);
    const job: ImageJob = {
      id: `job_${++this.seq}`,
      entityId,
      entityIds: [entityId, ...w.objects.map((o) => o.id)],
      stateVersion: w.stateVersion ?? 0,
      stateHash: appearanceHash(w),   // the VISUAL identity depicted —
      // physics-only param edits don't stale this (deps.ts)
      camera: { ...w.camera },
      environment: structuredClone(w.environment),
      style: [...w.style],
      seed: this.seedFor(entityId),
      tier,
      status: 'pending',
      createdAt: Date.now(),
      conditioned: 'none',
    };
    const cached = this.cache.get(this.key(job));
    if (cached) {
      job.status = 'ready';
      this.deps.onJob?.(job);
      this.adopt(cached);
      this.deps.onResult?.(cached);
      return job;
    }
    const prev = this.pending.get(entityId);
    if (prev) {
      prev.job.status = 'superseded';
      this.deps.onJob?.(prev.job);
      clearTimeout(prev.timer);
      prev.ctl.abort();
    }
    const ctl = new AbortController();
    const timer = setTimeout(() => void this.run(job, w, ctl.signal), this.deps.settleMs?.() ?? 1500);
    this.pending.set(entityId, { job, timer, ctl });
    this.deps.onJob?.(job);
    return job;
  }

  /** providers that can render an image — approximation is not one */
  private async provider(): Promise<VisualProvider | null> {
    const real = registry.filter((p) => !p.capabilities.every((c) => c === 'approximation'));
    for (const p of [...real].sort((a, b) => b.capabilityLevel - a.capabilityLevel)) {
      try { if (!p.available || await p.available()) return p; } catch { /* next */ }
    }
    return null;
  }

  private async run(job: ImageJob, w: WorldState, signal: AbortSignal) {
    const setStatus = (s: JobStatus, error?: string) => {
      job.status = s; job.error = error;
      this.deps.onJob?.(job);
    };
    try {
      setStatus('passes');
      const passes: RenderPasses | null = this.deps.renderPasses
        ? await this.deps.renderPasses(w)
        : await (await import('../space/passes')).renderPasses(w);
      if (signal.aborted) return;
      if (!passes) { setStatus('unavailable', 'no render passes — WebGL unavailable'); return; }

      const provider = this.deps.provider ? await this.deps.provider() : await this.provider();
      if (signal.aborted) return;
      if (!provider) { setStatus('unavailable', 'no image provider available'); return; }

      const shadedURL = await blobToDataURL(passes.shaded);
      const canMaps = provider.capabilities.includes('control-maps');
      const canRef = provider.capabilities.includes('image-reference') || provider.capabilities.includes('image-edit');
      job.conditioned = canMaps ? 'control-maps' : canRef ? 'reference' : 'none';

      // deterministic prompt — state only, never the previous image
      const prompt = `${compilePrompt(w)}\n\n${STRICT}`;
      const req = {
        world: w, prompt,
        operation: 'edit' as const,
        entityIds: job.entityIds,
        reference: canRef || canMaps ? { frame: shadedURL, key: job.stateHash } : undefined,
        controlMaps: canMaps ? { depth: await blobToDataURL(passes.depth), normal: await blobToDataURL(passes.normal), edges: await blobToDataURL(passes.edges), silhouette: await blobToDataURL(passes.silhouette), idMask: await blobToDataURL(passes.idMask), matMask: await blobToDataURL(passes.matMask), matMap: passes.meta.matMap, idMap: passes.meta.idMap } : undefined,
        // contract 3 — conditioning uses only passes from the current
        // state; a previous image never feeds back into the pipeline
        seed: job.seed, tier: job.tier,
        width: 1280, height: 720, signal,
      };

      setStatus('rendering', `${provider.id} · ${job.conditioned}`);
      const renderOnce = async (promptText: string): Promise<string | null> => {
        for (let attempt = 0; attempt < 3; attempt++) {
          if (attempt) await new Promise((r) => setTimeout(r, 800 * 2 ** attempt));
          if (signal.aborted) return null;
          try {
            let url: string | null = null;
            for await (const frame of provider.render({ ...req, prompt: promptText })) {
              if (signal.aborted) { frame.release?.(); return null; }
              if (frame.kind === 'final') url = frame.url;
            }
            if (url) return url;
          } catch (e) {
            const kind = e instanceof ProviderFailure ? e.kind : 'provider_unavailable';
            if (!RETRYABLE.has(kind) || attempt === 2) throw e;
          }
        }
        return null;
      };
      let finalUrl = await renderOnce(prompt);
      if (signal.aborted) return;
      if (!finalUrl) { setStatus('unavailable', `${provider.id} returned no final frame`); return; }

      // ── geometry drift gate — the photo only becomes the hero if
      // it preserves the object's silhouette. Fail → one retry with
      // tighter conditioning → otherwise honestly warned.
      setStatus('validating');
      let gate = await driftGate(passes.silhouette, finalUrl);
      if (gate.status === 'fail') {
        const tighter = await renderOnce(`${prompt}\n\nThe subject's silhouette, proportions and component layout must match the reference render exactly — change surface qualities and lighting only, never the form.`);
        if (signal.aborted) return;
        if (tighter) {
          const g2 = await driftGate(passes.silhouette, tighter);
          if (g2.status !== 'fail') { finalUrl = tighter; gate = g2; }
          else gate = g2;
        }
      }
      if (signal.aborted) return;
      job.iou = gate.iou;
      const result: JobResult = { job, url: finalUrl, providerId: provider.id, width: 1280, height: 720, idMap: passes.meta.idMap, mask: await decodeMask(passes.idMask) };
      this.cache.set(this.key(job), result);
      this.adopt(result);
      // warned results still land — flagged, never silently 'ready'
      setStatus(
        gate.status === 'fail' ? 'ready_with_warning' : 'ready',
        gate.iou !== undefined ? `IoU ${gate.iou.toFixed(2)} vs ${gate.threshold}` : gate.reason);
      this.deps.onResult?.(result);
    } catch (e) {
      if (signal.aborted) return;
      const kind = e instanceof ProviderFailure ? e.kind : 'provider_unavailable';
      const detail = (e as Error)?.message ?? String(e);
      setStatus(RETRYABLE.has(kind) ? 'failed' : 'unavailable', `${kind}: ${detail}`);
    } finally {
      const p = this.pending.get(job.entityId);
      if (p?.job.id === job.id) this.pending.delete(job.entityId);
    }
  }

  /** cancel any pending/in-flight job for the entity */
  cancel(entityId: string) {
    const p = this.pending.get(entityId);
    if (p) { p.job.status = 'superseded'; clearTimeout(p.timer); p.ctl.abort(); this.pending.delete(entityId); this.deps.onJob?.(p.job); }
  }

  cancelAll() { for (const id of [...this.pending.keys()]) this.cancel(id); }
}

async function decodeMask(b: Blob): Promise<ImageData | undefined> {
  try {
    const bmp = await createImageBitmap(b);
    const c = document.createElement('canvas');
    c.width = bmp.width; c.height = bmp.height;
    const ctx = c.getContext('2d');
    if (!ctx) return undefined;
    ctx.drawImage(bmp, 0, 0);
    return ctx.getImageData(0, 0, c.width, c.height);
  } catch { return undefined; }
}

async function blobToDataURL(b: Blob): Promise<string> {
  const bytes = new Uint8Array(await b.arrayBuffer());
  let s = '';
  const CHUNK = 0x8000;                                     // arg-count safe
  for (let i = 0; i < bytes.length; i += CHUNK) s += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return `data:image/png;base64,${btoa(s)}`;
}
