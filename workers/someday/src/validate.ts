// ─────────────────────────────────────────────────────────────
// VALIDATE — pure input validation + rate-limit math. No D1, no
// R2, no globals beyond the contract — every function here is
// exercised by test.mts without a Cloudflare account.
// ─────────────────────────────────────────────────────────────

import {
  DISTRICT_RE, DWELL_MAX_MS, SLUG_RE, STATE_HASH_RE,
  UNVEIL_LIMIT_PER_DAY, VISITOR_HASH_RE,
  type District, type EntryRecord, type PublishInput,
  type ReportInput, type Slug,
} from '../contract';

export { DISTRICT_RE, SLUG_RE, UNVEIL_LIMIT_PER_DAY, UNVEIL_WINDOW_MS } from '../contract';
import { UNVEIL_WINDOW_MS } from '../contract';

// ── slugs ────────────────────────────────────────────────────

export function validSlug(s: unknown): s is Slug {
  return typeof s === 'string' && SLUG_RE.test(s);
}

export function validDistrict(s: unknown): s is District {
  return typeof s === 'string' && DISTRICT_RE.test(s);
}

/** Title → kebab slug base. 'A Café Above The Clouds!' →
    'a-cafe-above-the-clouds'. Empty result → 'untitled'. */
export function slugify(title: string): string {
  const s = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')   // strip combining diacritics
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 56)
    .replace(/-+$/g, '');
  return s || 'untitled';
}

/** Derive a candidate slug: `slugify(title)` + `-` + suffix.
    Suffix comes from the caller (random id) so this stays pure. */
export function deriveSlug(title: string, suffix: string): Slug {
  return `${slugify(title)}-${suffix.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
}

// ── publish payload ──────────────────────────────────────────

export type Validation<T> = { ok: true; value: T } | { ok: false; error: string };

const str = (v: unknown, max: number): v is string =>
  typeof v === 'string' && v.length > 0 && v.length <= max;

const optStr = (v: unknown, max: number): v is string | undefined =>
  v === undefined || str(v, max);

/** Validate the POST /api/snapshots body against the contract.
    Every rejection carries a reason string — the API surfaces it
    verbatim (Contract: invalid → rejected with a reason). */
export function validatePublish(body: unknown): Validation<PublishInput> {
  if (!body || typeof body !== 'object') return { ok: false, error: 'body must be an object' };
  const b = body as Record<string, unknown>;

  if (b.slug !== undefined && !validSlug(b.slug)) return { ok: false, error: 'slug must match [a-z0-9-]' };
  if (!str(b.stateHash, 128) || !STATE_HASH_RE.test(b.stateHash)) return { ok: false, error: 'stateHash required' };
  if (!str(b.title, 140)) return { ok: false, error: 'title required (≤140 chars)' };
  if (!str(b.line, 280)) return { ok: false, error: 'line required (≤280 chars)' };
  if (!str(b.creator, 80)) return { ok: false, error: 'creator required (≤80 chars)' };
  if (!optStr(b.parentSlug, 80) || (b.parentSlug !== undefined && !validSlug(b.parentSlug))) {
    return { ok: false, error: 'parentSlug must be a valid slug' };
  }
  if (!Array.isArray(b.lineage) || b.lineage.length > 50 || !b.lineage.every(validSlug)) {
    return { ok: false, error: 'lineage must be an array of ≤50 slugs' };
  }
  if (!validDistrict(b.district)) return { ok: false, error: 'district required ([a-z0-9-], ≤31 chars)' };
  if (!str(b.payloadR2Key, 256) || b.payloadR2Key.includes('..')) return { ok: false, error: 'payloadR2Key required' };
  // poster is optional — '' means "no poster frame" (a publish
  // without a poster is still a publish; og:image just falls back)
  if (typeof b.posterR2Key !== 'string' || b.posterR2Key.length > 256 || b.posterR2Key.includes('..')) {
    return { ok: false, error: 'posterR2Key must be an R2 key or ""' };
  }

  // IP policy (docs/architecture/universal-build.md §4A): public
  // snapshots must assert marks were omitted. A missing flag is
  // treated as NOT omitted — publish refuses.
  if (b.ipMarksOmitted !== true) return { ok: false, error: 'ip-marks: snapshots without marks omitted cannot be published' };

  // visibility: a publish may only choose 'draft' | 'unveiled';
  // 'hidden' is set by the report/admin path, never by request.
  if (b.visibility !== undefined && b.visibility !== 'draft' && b.visibility !== 'unveiled') {
    return { ok: false, error: "visibility must be 'draft' or 'unveiled'" };
  }

  return {
    ok: true,
    value: {
      slug: b.slug as Slug | undefined,
      stateHash: b.stateHash as string,
      title: b.title as string,
      line: b.line as string,
      creator: b.creator as string,
      parentSlug: b.parentSlug as Slug | undefined,
      lineage: b.lineage as Slug[],
      district: b.district as District,
      payloadR2Key: b.payloadR2Key as string,
      posterR2Key: b.posterR2Key as string,
      ipMarksOmitted: true,
      visibility: (b.visibility as 'draft' | 'unveiled' | undefined) ?? 'unveiled',
    },
  };
}

// ── rate limit ───────────────────────────────────────────────

/** Rolling 24 h window: an unveil counts if created_at ≥ cutoff. */
export function unveilCutoff(now: number): number {
  return now - UNVEIL_WINDOW_MS;
}

export function unveilsRemaining(usedInWindow: number, limit = UNVEIL_LIMIT_PER_DAY): number {
  return Math.max(0, limit - usedInWindow);
}

export function unveilLimited(usedInWindow: number, limit = UNVEIL_LIMIT_PER_DAY): boolean {
  return usedInWindow >= limit;
}

// ── entries / reports ────────────────────────────────────────

export function clampDwell(ms: unknown): number {
  const n = typeof ms === 'number' && Number.isFinite(ms) ? ms : 0;
  return Math.min(Math.max(Math.round(n), 0), DWELL_MAX_MS);
}

export function validateEntry(body: unknown): Validation<EntryRecord> {
  if (!body || typeof body !== 'object') return { ok: false, error: 'body must be an object' };
  const b = body as Record<string, unknown>;
  if (typeof b.visitorHash !== 'string' || !VISITOR_HASH_RE.test(b.visitorHash)) {
    return { ok: false, error: 'visitorHash required ([a-z0-9], 8–128)' };
  }
  if (!validSlug(b.slug)) return { ok: false, error: 'slug required' };
  return { ok: true, value: { visitorHash: b.visitorHash, slug: b.slug, dwellMs: clampDwell(b.dwellMs) } };
}

export function validateReport(body: unknown): Validation<ReportInput> {
  if (!body || typeof body !== 'object') return { ok: false, error: 'body must be an object' };
  const b = body as Record<string, unknown>;
  if (!validSlug(b.slug)) return { ok: false, error: 'slug required' };
  if (b.reason !== undefined && (typeof b.reason !== 'string' || b.reason.length > 500)) {
    return { ok: false, error: 'reason ≤500 chars' };
  }
  if (b.visitorHash !== undefined && (typeof b.visitorHash !== 'string' || !VISITOR_HASH_RE.test(b.visitorHash))) {
    return { ok: false, error: 'visitorHash must match [a-z0-9], 8–128' };
  }
  return {
    ok: true,
    value: {
      slug: b.slug,
      reason: b.reason as string | undefined,
      visitorHash: b.visitorHash as string | undefined,
    },
  };
}
