// ─────────────────────────────────────────────────────────────
// ACCESS — pure server-side access-control decisions. No D1, no
// crypto: given a snapshot's visibility and who is asking, say
// yes or no. Every function here is exercised by test-access.mts
// without a Cloudflare account; index.ts wires them to the DB.
//
// The rule (contract.ts): unveiled → public; draft + hidden →
// owner-or-admin only. Admin is the env.ADMIN_TOKEN bearer or a
// session cookie on the owning account — never a client claim.
// ─────────────────────────────────────────────────────────────

import type { SnapshotVisibility } from '../contract';

/** Who is asking, resolved server-side. 'owner' = session
    account id matches the row's account_id; 'admin' = valid
    ADMIN_TOKEN bearer; everyone else is 'anon'. */
export type CallerRole = 'anon' | 'owner' | 'admin';

export function roleFor(
  accountId: string | null,
  ownerAccountId: string | null | undefined,
  isAdmin: boolean,
): CallerRole {
  if (isAdmin) return 'admin';
  if (accountId && ownerAccountId && accountId === ownerAccountId) return 'owner';
  return 'anon';
}

/** May this caller read the snapshot's shell/meta/payload? */
export function canReadSnapshot(visibility: SnapshotVisibility, role: CallerRole): boolean {
  return visibility === 'unveiled' || role !== 'anon';
}

/** May this caller COUNT an entry? A visitor may add to a hidden
    snapshot's entry counter — counting reveals nothing about the
    payload — but a draft doesn't exist publicly at all. */
export function canCountEntry(visibility: SnapshotVisibility, role: CallerRole): boolean {
  return visibility !== 'draft' || role !== 'anon';
}

/** How a non-reader is refused: hidden snapshots were public
    once, so their removal is said honestly (410 gone); drafts
    never existed publicly, so the answer is 404 not-found —
    their existence doesn't leak. */
export function refusalFor(visibility: SnapshotVisibility): 'gone' | 'missing' {
  return visibility === 'hidden' ? 'gone' : 'missing';
}

/** Client IP for rate limiting. Cloudflare sets
    cf-connecting-ip and it cannot be spoofed through the edge;
    x-forwarded-for is a dev/proxy fallback; 'unknown' buckets
    the rest together (still limited, never a bypass). */
export function clientIp(req: Request): string {
  const cf = req.headers.get('cf-connecting-ip');
  if (cf && cf.trim()) return cf.trim();
  const xff = req.headers.get('x-forwarded-for');
  if (xff && xff.trim()) return xff.split(',')[0].trim();
  return 'unknown';
}

/** Fixed-window boundary for a timestamp: two instants share a
    counter iff they fall in the same window. */
export function rateWindowStart(now: number, windowMs: number): number {
  return Math.floor(now / windowMs) * windowMs;
}

/** count is the post-increment hit count for the window — the
    hit that takes the counter past the limit is refused too. */
export function rateLimited(count: number, limit: number): boolean {
  return count > limit;
}
