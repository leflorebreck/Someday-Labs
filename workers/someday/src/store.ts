// ─────────────────────────────────────────────────────────────
// STORE — the D1 access layer. Every query in one file so the
// schema (schema.sql) and the code never drift silently. Rows
// map to contract types at the boundary (`toMeta`).
// ─────────────────────────────────────────────────────────────

import type {
  AccountInfo, District, FeedQuery, PublishInput,
  ReportRow, Slug, SnapshotMeta,
} from '../contract';
import { randomId } from './crypto';

// ── row shapes ───────────────────────────────────────────────

export interface AccountRow {
  id: string;
  email: string;
  display_name: string | null;
  created_at: number;
}

export interface SessionRow {
  id: string;
  account_id: string;
  created_at: number;
  expires_at: number;
  revoked_at: number | null;
}

export interface SnapshotRow {
  slug: string;
  account_id: string;
  state_hash: string;
  title: string;
  line: string;
  creator: string;
  parent_slug: string | null;
  lineage: string;             // JSON Slug[]
  district: string;
  payload_r2_key: string;
  poster_r2_key: string;
  ip_marks_omit: number;       // 1 — enforced at publish
  hidden: number;
  hidden_reason: string | null;
  created_at: number;
  entry_count: number;
  dwell_ms_total: number;
}

// ── accounts & sessions ──────────────────────────────────────

export async function upsertAccount(db: D1Database, email: string, now: number): Promise<AccountRow> {
  const existing = await db.prepare('SELECT * FROM accounts WHERE email = ?').bind(email).first<AccountRow>();
  if (existing) return existing;
  const row: AccountRow = { id: randomId(12), email, display_name: email.split('@')[0], created_at: now };
  await db.prepare('INSERT INTO accounts (id, email, display_name, created_at) VALUES (?, ?, ?, ?)')
    .bind(row.id, row.email, row.display_name, row.created_at).run();
  return row;
}

export async function createSession(db: D1Database, accountId: string, now: number, ttlMs: number): Promise<SessionRow> {
  const row: SessionRow = { id: randomId(24), account_id: accountId, created_at: now, expires_at: now + ttlMs, revoked_at: null };
  await db.prepare('INSERT INTO sessions (id, account_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .bind(row.id, row.account_id, row.created_at, row.expires_at).run();
  return row;
}

/** Live session = sealed cookie + unexpired, unrevoked row. */
export async function liveSession(db: D1Database, id: string, now: number): Promise<{ session: SessionRow; account: AccountRow } | null> {
  const session = await db.prepare('SELECT * FROM sessions WHERE id = ?').bind(id).first<SessionRow>();
  if (!session || session.revoked_at !== null || session.expires_at <= now) return null;
  const account = await db.prepare('SELECT * FROM accounts WHERE id = ?').bind(session.account_id).first<AccountRow>();
  if (!account) return null;
  return { session, account };
}

export async function revokeSession(db: D1Database, id: string, now: number): Promise<void> {
  await db.prepare('UPDATE sessions SET revoked_at = ? WHERE id = ?').bind(now, id).run();
}

export function accountInfo(r: AccountRow): AccountInfo {
  return { id: r.id, email: r.email, displayName: r.display_name ?? undefined };
}

// ── snapshots ────────────────────────────────────────────────

export async function snapshotBySlug(db: D1Database, slug: Slug): Promise<SnapshotRow | null> {
  return db.prepare('SELECT * FROM snapshots WHERE slug = ?').bind(slug).first<SnapshotRow>();
}

export async function countUnveils(db: D1Database, accountId: string, since: number): Promise<number> {
  const r = await db.prepare('SELECT COUNT(*) AS c FROM snapshots WHERE account_id = ? AND created_at >= ?')
    .bind(accountId, since).first<{ c: number }>();
  return r?.c ?? 0;
}

export async function insertSnapshot(db: D1Database, input: PublishInput, slug: Slug, accountId: string, now: number): Promise<void> {
  await db.prepare(`INSERT INTO snapshots
      (slug, account_id, state_hash, title, line, creator, parent_slug, lineage,
       district, payload_r2_key, poster_r2_key, ip_marks_omit, hidden, created_at,
       entry_count, dwell_ms_total)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, 0, 0)`)
    .bind(slug, accountId, input.stateHash, input.title, input.line, input.creator,
      input.parentSlug ?? null, JSON.stringify(input.lineage), input.district,
      input.payloadR2Key, input.posterR2Key, now).run();
}

/** Plaza feed. `fresh` → strictly newest-first; default lets
      placements rank (a snapshot placed in a district space sorts
      by placed_at, never-placed ones by created_at). */
export async function listFeed(db: D1Database, q: FeedQuery): Promise<SnapshotRow[]> {
  const limit = Math.min(Math.max(q.limit ?? 50, 1), 100);
  const args: unknown[] = [];
  let where = 's.hidden = 0';
  if (q.district) { where += ' AND s.district = ?'; args.push(q.district); }
  const order = q.fresh ? 's.created_at DESC' : 'COALESCE(p.placed_at, s.created_at) DESC';
  const r = await db.prepare(`
    SELECT s.*, p.placed_at FROM snapshots s
    LEFT JOIN (
      SELECT snapshot_slug, MAX(created_at) AS placed_at FROM placements GROUP BY snapshot_slug
    ) p ON p.snapshot_slug = s.slug
    WHERE ${where}
    ORDER BY ${order}
    LIMIT ?`).bind(...args, limit).all<SnapshotRow>();
  return r.results;
}

// ── entries / reports ────────────────────────────────────────

export async function recordEntry(db: D1Database, e: { visitorHash: string; slug: Slug; dwellMs: number }, now: number): Promise<void> {
  await db.batch([
    db.prepare('INSERT INTO entries (id, snapshot_slug, visitor_hash, dwell_ms, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind(randomId(12), e.slug, e.visitorHash, e.dwellMs, now),
    db.prepare('UPDATE snapshots SET entry_count = entry_count + 1, dwell_ms_total = dwell_ms_total + ? WHERE slug = ?')
      .bind(e.dwellMs, e.slug),
  ]);
}

export async function addReport(db: D1Database, r: { slug: Slug; reason?: string; visitorHash?: string }, now: number): Promise<string> {
  const id = randomId(12);
  await db.batch([
    db.prepare("INSERT INTO reports (id, snapshot_slug, reporter_hash, reason, status, created_at) VALUES (?, ?, ?, ?, 'open', ?)")
      .bind(id, r.slug, r.visitorHash ?? null, r.reason ?? null, now),
    // Hide pending review — one report is enough to pull a public
    // snapshot until a human looks. Honest default, founder-set.
    db.prepare("UPDATE snapshots SET hidden = 1, hidden_reason = 'reported' WHERE slug = ?").bind(r.slug),
  ]);
  return id;
}

export async function listReports(db: D1Database, status: 'open' | 'resolved' = 'open'): Promise<ReportRow[]> {
  const r = await db.prepare('SELECT * FROM reports WHERE status = ? ORDER BY created_at DESC LIMIT 200')
    .bind(status).all<Record<string, unknown>>();
  return r.results.map((row) => ({
    id: row.id as string,
    slug: row.snapshot_slug as Slug,
    reason: (row.reason as string | null) ?? undefined,
    reporterHash: (row.reporter_hash as string | null) ?? undefined,
    status: row.status as 'open' | 'resolved',
    createdAt: row.created_at as number,
  }));
}

/** Resolve a report. 'hide' keeps the snapshot hidden (reason
    'moderated'); 'restore' un-hides; 'dismiss' closes the report
    without changing visibility (snapshot stays hidden unless it
    was already restored). */
export async function resolveReport(
  db: D1Database, reportId: string, action: 'hide' | 'restore' | 'dismiss', now: number,
): Promise<'ok' | 'not-found'> {
  const report = await db.prepare('SELECT * FROM reports WHERE id = ?').bind(reportId).first<Record<string, unknown>>();
  if (!report) return 'not-found';
  const stmts = [
    db.prepare("UPDATE reports SET status = 'resolved', action = ?, resolved_at = ? WHERE id = ?")
      .bind(action, now, reportId),
  ];
  if (action === 'restore') {
    stmts.push(db.prepare('UPDATE snapshots SET hidden = 0, hidden_reason = NULL WHERE slug = ?')
      .bind(report.snapshot_slug as string));
  } else if (action === 'hide') {
    stmts.push(db.prepare("UPDATE snapshots SET hidden = 1, hidden_reason = 'moderated' WHERE slug = ?")
      .bind(report.snapshot_slug as string));
  }
  await db.batch(stmts);
  return 'ok';
}

// ── boundary: row → contract ─────────────────────────────────

export function toMeta(row: SnapshotRow, objectUrl: (key: string) => string): SnapshotMeta {
  let lineage: Slug[] = [];
  try { const l = JSON.parse(row.lineage); if (Array.isArray(l)) lineage = l.filter((x) => typeof x === 'string'); } catch { /* corrupt lineage → empty, never fatal */ }
  return {
    slug: row.slug,
    stateHash: row.state_hash,
    title: row.title,
    line: row.line,
    creator: row.creator,
    parentSlug: row.parent_slug ?? undefined,
    lineage,
    district: row.district as District,
    payloadUrl: objectUrl(row.payload_r2_key),
    // '' poster key → '' posterUrl — the app treats it as
    // "no frame rendered", never fabricates one
    posterUrl: row.poster_r2_key ? objectUrl(row.poster_r2_key) : '',
    createdAt: row.created_at,
    entryCount: row.entry_count,
    dwellMsTotal: row.dwell_ms_total,
  };
}
