// ─────────────────────────────────────────────────────────────
// STREAM — requests tiles for the camera's LOD rings, caches
// them LRU, and reports timing. Workers generate when available;
// the main-thread path runs the same generateTile — fallback is
// identical work, not a degraded approximation.
// ─────────────────────────────────────────────────────────────

import type { TileRequest, TileResult } from './generate';
import { generateTile } from './generate';
import { tileId, tileMeters, lodForDistance, type TileKey } from './tiles';

export interface StreamStats {
  inflight: number; cached: number; generated: number;
  totalMs: number; lastMs: number;
}

type Listener = (tile: TileResult) => void;

export class TileStreamer {
  private workers: Worker[] = [];
  private next = 0;
  private seq = 0;
  private pending = new Map<number, { res: (r: TileResult) => void; req: TileRequest }>();
  private cache = new Map<string, TileResult>();
  private queue: { key: string; req: TileRequest; res: (r: TileResult) => void }[] = [];
  /** tiles the camera currently needs — the view evicts others */
  readonly wanted = new Set<string>();
  private listeners = new Set<Listener>();
  readonly stats: StreamStats = { inflight: 0, cached: 0, generated: 0, totalMs: 0, lastMs: 0 };
  private maxCache: number;
  private jobs: number;

  constructor(jobs = Math.min(4, (globalThis.navigator?.hardwareConcurrency ?? 4) - 1), maxCache = 400) {
    this.jobs = Math.max(1, jobs);
    this.maxCache = maxCache;
    if (typeof Worker !== 'undefined') {
      try {
        for (let i = 0; i < this.jobs; i++) {
          const w = new Worker(new URL('./genWorker.ts', import.meta.url), { type: 'module' });
          w.onmessage = (e: MessageEvent<{ id: number; result: TileResult }>) => this.finish(e.data.id, e.data.result);
          w.onerror = () => { this.workers = []; }; // worker died → main thread takes over
          this.workers.push(w);
        }
      } catch { this.workers = []; }
    }
  }

  onTile(l: Listener) { this.listeners.add(l); return () => this.listeners.delete(l); }
  get(key: string) { return this.cache.get(key); }

  /** the camera's working set — call each frame; newly needed tiles
      queue, unwanted pending work is dropped. */
  update(reqBase: Omit<TileRequest, 'tile'>, cx: number, cz: number, bounds: number) {
    const want: TileKey[] = [];
    // one ring per LOD — near fine, horizon coarse
    for (let level = 0; level <= 3; level++) {
      const radius = level === 0 ? 1 : level === 1 ? 2 : 3;
      for (const t of ring(reqBase, cx, cz, level, radius, bounds)) want.push(t);
    }
    this.wanted.clear();
    for (const t of want) this.wanted.add(tileId(t));
    // drop queued work no longer wanted
    this.queue = this.queue.filter((q) => this.wanted.has(q.key));
    for (const t of want) {
      const key = tileId(t);
      if (this.cache.has(key) || this.queue.some((q) => q.key === key)) continue;
      if ([...this.pending.values()].some((p) => tileId(p.req.tile) === key)) continue;
      this.queue.push({ key, req: { ...reqBase, tile: t }, res: (r) => this.deliver(key, r) });
    }
    // nearest-first — the tile under the camera lands first
    this.queue.sort((a, b) => dist2(a.req.tile, cx, cz) - dist2(b.req.tile, cx, cz));
    this.pump();
  }

  private pump() {
    while (this.stats.inflight < this.jobs && this.queue.length) {
      const job = this.queue.shift()!;
      const id = ++this.seq;
      this.stats.inflight++;
      if (this.workers.length) {
        this.pending.set(id, { res: job.res, req: job.req });
        this.workers[this.next++ % this.workers.length].postMessage({ id, req: job.req });
      } else {
        // main-thread fallback — same function, same bytes
        queueMicrotask(() => this.finish(id, generateTile(job.req)));
        this.pending.set(id, { res: job.res, req: job.req });
      }
    }
  }

  private finish(id: number, r: TileResult) {
    const p = this.pending.get(id);
    this.pending.delete(id);
    this.stats.inflight--;
    this.stats.generated++;
    this.stats.totalMs += r.ms.sample + r.ms.erode + r.ms.classify;
    this.stats.lastMs = r.ms.sample + r.ms.erode + r.ms.classify;
    p?.res(r);
    this.pump();
  }

  private deliver(key: string, r: TileResult) {
    if (!this.wanted.has(key) && this.cache.size >= this.maxCache) return; // scrolled past
    this.cache.set(key, r);
    this.stats.cached = this.cache.size;
    // LRU evict — drop the farthest entry when the cache is full
    if (this.cache.size > this.maxCache) {
      const first = this.cache.keys().next().value;
      if (first && !this.wanted.has(first)) this.cache.delete(first);
    }
    for (const l of this.listeners) l(r);
  }

  invalidate() { this.cache.clear(); this.stats.cached = 0; }
  dispose() { for (const w of this.workers) w.terminate(); this.workers = []; this.pending.clear(); this.queue = []; }
}

const dist2 = (t: TileKey, cx: number, cz: number) => {
  const m = tileMeters(t.level);
  return (t.x * m + m / 2 - cx) ** 2 + (t.z * m + m / 2 - cz) ** 2;
};

// ring of tiles — the inner cells come from the finer level, so
// each level only fetches its shell
function ring(req: Omit<TileRequest, 'tile'>, cx: number, cz: number, level: number, radius: number, bounds: number): TileKey[] {
  void req;
  const m = tileMeters(level);
  const tx = Math.floor(cx / m), tz = Math.floor(cz / m);
  const lim = Math.floor(bounds / m);
  const out: TileKey[] = [];
  for (let dz = -radius; dz <= radius; dz++)
    for (let dx = -radius; dx <= radius; dx++) {
      if (level > 0 && Math.abs(dx) <= 1 && Math.abs(dz) <= 1 && lodForDistance(Math.max(Math.abs(dx), Math.abs(dz)) * m) < level) continue;
      const x = tx + dx, z = tz + dz;
      // content is origin-centered — cover the negative half of the
      // grid symmetrically, or anything past −1 tile renders as void
      if (x >= -lim && z >= -lim && x <= lim && z <= lim) out.push({ x, z, level });
    }
  return out;
}
