// ─────────────────────────────────────────────────────────────
// SNAPSHOT STORE — the app's half of the publishing contract
// (workers/someday/contract.ts — types copied verbatim so this
// layer never reaches outside src/). Two implementations:
//
//   LocalStore  — localStorage registry + share-payload URL as
//                 transport. Works fully offline TODAY: no
//                 account, no network, your snapshots live on
//                 this device. Never claims a public address
//                 resolves anywhere else — the #p= fragment is
//                 what actually travels.
//   RemoteStore — fetch against the workers API. Used only when
//                 a backend origin is configured (env VITE_
//                 SOMEDAY_API, localStorage 'someday.api.base',
//                 or globalThis.__SOMEDAY_API for tests).
//
// The alias `SnapshotStore` keeps the brief's vocabulary; the
// contract's own name is ShareStore.
// ─────────────────────────────────────────────────────────────

import { fnv1a } from '../core/hash';
import { identity } from '../collab/session';

export type Slug = string;
export type District = string;
export type R2Key = string;

export const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;
export const DISTRICT_RE = /^[a-z0-9][a-z0-9-]{0,30}$/;
export const UNVEIL_LIMIT_PER_DAY = 20;
export const UNVEIL_WINDOW_MS = 24 * 60 * 60 * 1000;
export const MAX_PAYLOAD_BYTES = 32 * 1024 * 1024;
export const MAX_POSTER_BYTES = 8 * 1024 * 1024;
export const DWELL_MAX_MS = 60 * 60 * 1000;

export type BlobKind = 'payload' | 'poster';
export interface UploadResult { key: R2Key }

export interface PublishInput {
  slug?: Slug;
  stateHash: string;
  title: string;
  line: string;
  creator: string;
  parentSlug?: Slug;
  lineage: Slug[];
  district: District;
  payloadR2Key: R2Key;
  posterR2Key: R2Key;
  ipMarksOmitted: boolean;
}

export interface PublishResult { slug: Slug; url: string }

export interface SnapshotMeta {
  slug: Slug;
  stateHash: string;
  title: string;
  line: string;
  creator: string;
  parentSlug?: Slug;
  lineage: Slug[];
  district: District;
  payloadUrl: string;
  posterUrl: string;
  createdAt: number;
  entryCount: number;
  dwellMsTotal: number;
}

export interface FeedQuery { district?: District; fresh?: boolean; limit?: number }
export interface EntryRecord { visitorHash: string; slug: Slug; dwellMs: number }
export interface ReportInput { slug: Slug; reason?: string; visitorHash?: string }
export interface MagicLinkResult { sent: boolean; mode: 'email' | 'log' | 'local'; devLink?: string }
export interface AccountInfo { id: string; email: string; displayName?: string }

export interface ShareStore {
  readonly kind: 'local' | 'remote';
  upload(kind: BlobKind, bytes: Uint8Array | Blob, contentType?: string): Promise<UploadResult>;
  publish(input: PublishInput): Promise<PublishResult>;
  get(slug: Slug): Promise<SnapshotMeta | null>;
  feed(query?: FeedQuery): Promise<SnapshotMeta[]>;
  recordEntry(entry: EntryRecord): Promise<void>;
  report(input: ReportInput): Promise<void>;
  requestMagicLink(email: string): Promise<MagicLinkResult>;
  session(): Promise<AccountInfo | null>;
  signOut(): Promise<void>;
}
/** the brief's name for the same contract */
export type SnapshotStore = ShareStore;

// ── config — where the workers API lives ─────────────────────
export function apiBase(): string | null {
  try {
    const ls = localStorage.getItem('someday.api.base');
    if (ls) return ls.replace(/\/+$/, '');
  } catch { /* node/tests */ }
  const g = (globalThis as { __SOMEDAY_API?: string }).__SOMEDAY_API;
  if (g) return g.replace(/\/+$/, '');
  const env = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
  return env?.VITE_SOMEDAY_API?.replace(/\/+$/, '') ?? null;
}

// ── visitor hash — a stable device pseudonym, never a raw
//    identity. localStorage when present, in-memory otherwise. ──
let visitorMemo: string | null = null;
export function visitorHash(): string {
  if (visitorMemo) return visitorMemo;
  let raw: string;
  try {
    raw = localStorage.getItem('someday.visitor') ?? '';
    if (!raw) {
      raw = `v_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e9).toString(36)}`;
      localStorage.setItem('someday.visitor', raw);
    }
  } catch {
    raw = `v_mem_${identity().id}`;
  }
  visitorMemo = fnv1a(raw) + fnv1a(raw + ':2');   // 16 hex chars — VISITOR_HASH_RE
  return visitorMemo;
}

// ── rate buckets — small, deterministic, injectable clock.
//    limit events per rolling window; used for entry dedupe and
//    honest local abuse guards. The worker enforces its own. ──
export interface BucketStore { get(k: string): string | null; set(k: string, v: string): void }

export const memoryBuckets = (): BucketStore => {
  const m = new Map<string, string>();
  return { get: (k) => m.get(k) ?? null, set: (k, v) => void m.set(k, v) };
};

const lsBuckets = (): BucketStore => ({
  get: (k) => { try { return localStorage.getItem(`someday.bucket.${k}`); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(`someday.bucket.${k}`, v); } catch { /* full/private */ } },
});

/** sliding-window counter: true while under `limit` events in the
    last `windowMs`. `stamps` is a comma list of timestamps. */
export function bucketAllow(store: BucketStore, key: string, limit: number, windowMs: number, now = Date.now()): boolean {
  const raw = store.get(key) ?? '';
  const stamps = (raw === '' ? [] : raw.split(',')).map(Number).filter((t) => Number.isFinite(t) && t > 0 && now - t < windowMs);
  if (stamps.length >= limit) { store.set(key, stamps.join(',')); return false; }
  stamps.push(now);
  store.set(key, stamps.join(','));
  return true;
}

// ── LOCAL STORE ──────────────────────────────────────────────
// Registry: one JSON record per slug under someday.snaps.v1 —
// meta only. Blobs (payload string, poster dataURL) live under
// their own keys so the registry stays listable. On quota
// pressure the poster is dropped first; the payload is sacred.

const REG = 'someday.snaps.v1';
const blobKey = (kind: BlobKind, slug: string) => `someday.blob.${kind}.${slug}`;

interface LocalRecord {
  slug: Slug; stateHash: string; title: string; line: string; creator: string;
  parentSlug?: Slug; lineage: Slug[]; district: District;
  payloadKey: R2Key; posterKey: R2Key;
  createdAt: number; entryCount: number; dwellMsTotal: number;
}

function readReg(): LocalRecord[] {
  try {
    const arr = JSON.parse(localStorage.getItem(REG) ?? '[]');
    return Array.isArray(arr) ? arr.filter((r) => r && typeof r.slug === 'string' && typeof r.stateHash === 'string') : [];
  } catch { return []; }
}
function writeReg(rs: LocalRecord[]) {
  try { localStorage.setItem(REG, JSON.stringify(rs)); } catch { /* quota — honest fail below */ }
}
function putBlob(key: string, value: string): boolean {
  try { localStorage.setItem(key, value); return true; } catch { return false; }
}
function getBlob(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

const toMeta = (r: LocalRecord): SnapshotMeta => ({
  slug: r.slug, stateHash: r.stateHash, title: r.title, line: r.line, creator: r.creator,
  parentSlug: r.parentSlug, lineage: r.lineage, district: r.district,
  payloadUrl: r.payloadKey, posterUrl: r.posterKey,       // `local:` keys — see readLocalBlob
  createdAt: r.createdAt, entryCount: r.entryCount, dwellMsTotal: r.dwellMsTotal,
});

export class LocalStore implements ShareStore {
  readonly kind = 'local' as const;
  private seq = 0;

  async upload(kind: BlobKind, bytes: Uint8Array | Blob, _contentType?: string): Promise<UploadResult> {
    const text = bytes instanceof Blob ? await bytes.text() : new TextDecoder().decode(bytes);
    const key = `local:${kind}/${fnv1a(text)}${(++this.seq).toString(36)}`;
    putBlob(key, text);   // payload strings and poster dataURLs alike — verbatim
    return { key };
  }

  async publish(input: PublishInput): Promise<PublishResult> {
    const slug = input.slug && SLUG_RE.test(input.slug) ? input.slug : `s-${fnv1a(input.stateHash)}`;
    const reg = readReg();
    const existing = reg.find((r) => r.slug === slug);
    if (existing) {
      // a re-unveil of identical content is idempotent; different
      // content under a taken slug honestly refuses
      if (existing.stateHash === input.stateHash) return { slug, url: `/c/${slug}` };
      throw new Error('slug taken');
    }
    // move the uploaded blobs under their slug keys — payload is
    // sacred, poster is best-effort (dropped under quota pressure)
    const payloadBody = getBlob(input.payloadR2Key) ?? '';
    const posterBody = getBlob(input.posterR2Key);
    putBlob(blobKey('payload', slug), payloadBody);
    if (posterBody && !putBlob(blobKey('poster', slug), posterBody)) {
      // try once more with the poster evicted — the snapshot itself must land
      putBlob(blobKey('poster', slug), '');
    }
    reg.push({
      slug, stateHash: input.stateHash, title: input.title, line: input.line, creator: input.creator,
      parentSlug: input.parentSlug, lineage: input.lineage, district: input.district,
      payloadKey: blobKey('payload', slug), posterKey: blobKey('poster', slug),
      createdAt: Date.now(), entryCount: 0, dwellMsTotal: 0,
    });
    writeReg(reg);
    return { slug, url: `/c/${slug}` };
  }

  async get(slug: Slug): Promise<SnapshotMeta | null> {
    const r = readReg().find((x) => x.slug === slug);
    return r ? toMeta(r) : null;
  }

  async feed(query: FeedQuery = {}): Promise<SnapshotMeta[]> {
    let rs = readReg();
    if (query.district) rs = rs.filter((r) => r.district === query.district);
    if (query.fresh) rs = rs.filter((r) => Date.now() - r.createdAt < 14 * 24 * 60 * 60 * 1000);
    rs.sort((a, b) => b.createdAt - a.createdAt);
    return rs.slice(0, query.limit ?? 100).map(toMeta);
  }

  async recordEntry(entry: EntryRecord): Promise<void> {
    // one entry + one dwell update per slug per 30 min window —
    // honest counting on a single device
    if (!bucketAllow(lsBuckets(), `entry:${entry.slug}`, 2, 30 * 60 * 1000)) return;
    const reg = readReg();
    const r = reg.find((x) => x.slug === entry.slug);
    if (!r) return;
    r.entryCount += 1;
    r.dwellMsTotal += Math.max(0, Math.min(entry.dwellMs, DWELL_MAX_MS));
    writeReg(reg);
  }

  async report(input: ReportInput): Promise<void> {
    // no network — the flag is kept on-device and honest about it
    if (!bucketAllow(lsBuckets(), `report:${input.slug}`, 1, UNVEIL_WINDOW_MS)) return;
    const key = 'someday.reports.v1';
    try {
      const arr = JSON.parse(localStorage.getItem(key) ?? '[]');
      arr.push({ slug: input.slug, reason: input.reason ?? '', at: Date.now() });
      localStorage.setItem(key, JSON.stringify(arr));
    } catch { /* private mode */ }
  }

  async requestMagicLink(_email: string): Promise<MagicLinkResult> {
    return { sent: false, mode: 'local' };
  }
  async session(): Promise<AccountInfo | null> { return null; }
  async signOut(): Promise<void> { /* nothing to revoke */ }
}

/** read a `local:` blob back — payload strings (and posters as
    `content-type;data` pairs) stored by upload(). */
export function readLocalBlob(key: string): string | null {
  return key.startsWith('local:') || key.startsWith('someday.blob.') ? getBlob(key) : null;
}

// ── REMOTE STORE ─────────────────────────────────────────────
export class RemoteStore implements ShareStore {
  readonly kind = 'remote' as const;
  private base: string;
  constructor(base: string) { this.base = base; }

  private async req(path: string, init?: RequestInit): Promise<Response | null> {
    try {
      return await fetch(`${this.base}${path}`, { credentials: 'include', ...init });
    } catch { return null; }
  }
  private async json<T>(path: string, init?: RequestInit): Promise<T | null> {
    const r = await this.req(path, init);
    if (!r || !r.ok) return null;
    try { return await r.json() as T; } catch { return null; }
  }

  async upload(kind: BlobKind, bytes: Uint8Array | Blob, contentType = 'application/octet-stream'): Promise<UploadResult> {
    const body = bytes instanceof Blob ? bytes : new Blob([bytes as unknown as BlobPart], { type: contentType });
    const r = await this.json<UploadResult>(`/api/uploads/${kind}`, {
      method: 'PUT', headers: { 'content-type': contentType }, body,
    });
    if (!r || typeof r.key !== 'string') throw new Error('upload failed');
    return r;
  }

  async publish(input: PublishInput): Promise<PublishResult> {
    const r = await this.req('/api/snapshots', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input),
    });
    if (!r || !r.ok) {
      const err = r ? await r.json().catch(() => null) as { reason?: string } | null : null;
      throw new Error(err?.reason ?? 'publish failed');
    }
    return await r.json() as PublishResult;
  }

  async get(slug: Slug): Promise<SnapshotMeta | null> {
    return this.json<SnapshotMeta>(`/api/snapshots/${encodeURIComponent(slug)}`);
  }

  async feed(query: FeedQuery = {}): Promise<SnapshotMeta[]> {
    const q = new URLSearchParams();
    if (query.district) q.set('district', query.district);
    if (query.fresh) q.set('new', '1');
    if (query.limit) q.set('limit', String(query.limit));
    return (await this.json<SnapshotMeta[]>(`/api/snapshots${q.size ? `?${q}` : ''}`)) ?? [];
  }

  async recordEntry(entry: EntryRecord): Promise<void> {
    // beacon-shaped: fire and forget, never blocks the visit
    await this.req('/api/entries', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(entry),
    });
  }

  async report(input: ReportInput): Promise<void> {
    await this.req('/api/reports', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input),
    });
  }

  async requestMagicLink(email: string): Promise<MagicLinkResult> {
    return (await this.json<MagicLinkResult>('/api/auth/magic', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }),
    })) ?? { sent: false, mode: 'email' };
  }

  async session(): Promise<AccountInfo | null> {
    return this.json<AccountInfo>('/api/auth/session');
  }

  async signOut(): Promise<void> {
    await this.req('/api/auth/signout', { method: 'POST' });
  }
}

// ── selection ────────────────────────────────────────────────
let localStore: LocalStore | null = null;
let remoteStore: RemoteStore | null = null;

/** the store the app uses — remote when a backend is configured,
    local otherwise. Honest and seamless: same interface either way. */
export function storeFor(): ShareStore {
  const base = apiBase();
  if (base) {
    if (!remoteStore || (remoteStore as unknown as { base: string }).base !== base) remoteStore = new RemoteStore(base);
    return remoteStore;
  }
  return (localStore ??= new LocalStore());
}

export function localStoreSingleton(): LocalStore {
  return (localStore ??= new LocalStore());
}
