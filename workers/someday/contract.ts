// ─────────────────────────────────────────────────────────────
// PUBLISH CONTRACT — single source of truth for Someday's
// publishing API. This file is the contract BOTH sides implement:
//
//   app side   — src/share/store.ts will define `ShareStore` from
//                these types. `LocalStore` implements it over
//                localStorage (no account, no network — honest
//                degradation); `RemoteStore` implements it over
//                the HTTP routes below. The app picks RemoteStore
//                only when a backend origin is configured.
//   worker side — src/index.ts routes implement the wire protocol
//                exactly as mapped in ROUTES below.
//
// Nothing in here imports worker or app code — types and constants
// only, so the file can be copied or imported from either side.
// ─────────────────────────────────────────────────────────────

// ── identity ─────────────────────────────────────────────────
// A published creation is a SNAPSHOT: an immutable freeze of a
// state hash plus the R2 keys holding the full state payload and
// the poster frame. Slugs are public and unguessable-ish (not a
// security boundary — reports/moderation handle abuse).

/** Kebab-case public id: `a-cafe-above-the-clouds-9f3k`. */
export type Slug = string;

/** Plaza district a snapshot is unveiled into. Free-form today
    (`products`, `spaces`, `machines`…), validated by DISTRICT_RE. */
export type District = string;

/** Where a blob lives in the SNAPSHOTS R2 bucket. */
export type R2Key = string;

export const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;
export const DISTRICT_RE = /^[a-z0-9][a-z0-9-]{0,30}$/;
export const VISITOR_HASH_RE = /^[a-z0-9]{8,128}$/;
export const STATE_HASH_RE = /^[a-z0-9]{8,128}$/;

/** Unveil rate limit: snapshots one account may publish per
    rolling 24 h window. The worker enforces; LocalStore does not
    limit (it's your own machine). */
export const UNVEIL_LIMIT_PER_DAY = 20;
export const UNVEIL_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Upload caps enforced at PUT /api/uploads/:kind. */
export const MAX_PAYLOAD_BYTES = 32 * 1024 * 1024; // full state JSON
export const MAX_POSTER_BYTES = 8 * 1024 * 1024;   // poster frame

// ── access control ──────────────────────────────────────────

/** Snapshot visibility — the server-side access rule:
      unveiled → public (anyone reads shell, meta, assets)
      draft    → owner or admin only (created, never unveiled)
      hidden   → owner or admin only (reported / moderated)
    `hidden` is only ever set by the server (report → hide,
    admin resolve); a publish may choose 'draft' | 'unveiled'. */
export type SnapshotVisibility = 'draft' | 'unveiled' | 'hidden';

/** Signed asset URLs: R2 bytes are only readable through
    GET /api/assets/:key?token= — an HMAC-signed, expiring
    capability. A minted token lives at most this long; clients
    mint fresh ones per view and never persist them. */
export const ASSET_URL_TTL_MS = 15 * 60 * 1000;

/** Per-IP entry-beacon limit per rolling window (fixed boundary
    windows — see rate_limits table). */
export const ENTRY_IP_LIMIT = 120;
export const ENTRY_IP_WINDOW_MS = 60 * 60 * 1000; // 1 h

/** Per-IP report-submission limit per rolling window. */
export const REPORT_IP_LIMIT = 10;
export const REPORT_IP_WINDOW_MS = 60 * 60 * 1000; // 1 h

// ── store interface ──────────────────────────────────────────
// The shape src/share/store.ts will define. Keep method names in
// sync with the ROUTES table — one method, one route.

export interface ShareStore {
  /** 'local' = LocalStore (device-only, always available).
      'remote' = RemoteStore (the worker in this directory). */
  readonly kind: 'local' | 'remote';

  /** PUT /api/uploads/:kind → { key }. Bytes go to R2 before
      publish; publish then references keys, not bytes.
      LocalStore stashes bytes in IndexedDB and returns a
      `local:` pseudo-key that never leaves the device. */
  upload(kind: BlobKind, bytes: Uint8Array | Blob, contentType?: string): Promise<UploadResult>;

  /** POST /api/snapshots → 201 { slug, url }. Requires a session
      on RemoteStore; LocalStore publishes instantly. */
  publish(input: PublishInput): Promise<PublishResult>;

  /** GET /api/snapshots/:slug → meta. `null` covers BOTH 404
      (never existed) and 410 (unveiled then hidden) — the app
      doesn't distinguish gone from moderated. */
  get(slug: Slug): Promise<SnapshotMeta | null>;

  /** GET /api/snapshots?district=&new= → plaza feed, newest or
      placed-first, hidden snapshots excluded. */
  feed(query?: FeedQuery): Promise<SnapshotMeta[]>;

  /** POST /api/entries — entry + dwell beacon. No auth. */
  recordEntry(entry: EntryRecord): Promise<void>;

  /** POST /api/reports — flag a snapshot; server hides it
      pending review. No auth. */
  report(input: ReportInput): Promise<void>;

  /** POST /api/auth/magic — email a signed sign-in link.
      LocalStore returns { sent: false, mode: 'local' }. */
  requestMagicLink(email: string): Promise<MagicLinkResult>;

  /** GET /api/auth/session → current account or null. */
  session(): Promise<AccountInfo | null>;

  /** POST /api/auth/signout — revoke + clear cookie. */
  signOut(): Promise<void>;
}

// ── payloads ─────────────────────────────────────────────────

export type BlobKind = 'payload' | 'poster';

export interface UploadResult {
  key: R2Key;
}

export interface PublishInput {
  /** Optional vanity slug; server derives one from the title
      (+ collision suffix) when absent. Must match SLUG_RE. */
  slug?: Slug;
  /** The frozen state hash — provenance anchor. */
  stateHash: string;
  /** Creation name → og:title. */
  title: string;
  /** Creator's one line → og:description. */
  line: string;
  /** Creator display name. */
  creator: string;
  /** Immediate parent when this is a remix/version of a
      published snapshot. */
  parentSlug?: Slug;
  /** Ancestor chain, root → parent. Credit links, never a trust
      claim — the server stores them verbatim. */
  lineage: Slug[];
  district: District;
  /** R2 keys from upload(). The worker does NOT re-validate the
      bytes; keys are expected to exist. posterR2Key may be ''
      when no poster frame was rendered — the snapshot publishes
      anyway, og:image simply falls back to nothing. */
  payloadR2Key: R2Key;
  posterR2Key: R2Key;
  /** IP policy check (docs/architecture/universal-build.md §4A).
      The app asserts brand marks were omitted from this build.
      The worker refuses to publish `false`/absent — marks-in
      snapshots cannot go public. */
  ipMarksOmitted: boolean;
  /** 'unveiled' (default) → public. 'draft' → owner/admin only —
      the snapshot exists, its assets are gated, nothing public
      sees it. 'hidden' can never be requested: it's set by the
      report/admin path only. */
  visibility?: 'draft' | 'unveiled';
}

export interface PublishResult {
  slug: Slug;
  /** Absolute public URL — `${origin}/c/${slug}`. */
  url: string;
}

export interface SnapshotMeta {
  slug: Slug;
  stateHash: string;
  title: string;
  line: string;
  creator: string;
  /** Server-side access state. Meta for 'draft'/'hidden'
      snapshots is only ever returned to the owner or an admin —
      a public caller sees 404/410 instead. */
  visibility: SnapshotVisibility;
  parentSlug?: Slug;
  lineage: Slug[];
  district: District;
  /** Absolute SIGNED URL that streams the state payload
      (worker → R2). Minted at meta-fetch time, expires within
      ASSET_URL_TTL_MS — fetch promptly, never persist.
      On LocalStore this is a `local:`/`someday.blob.` key —
      readLocalBlob() resolves it on-device. */
  payloadUrl: string;
  /** Absolute signed poster URL for og:image and feed cards —
      '' when no frame was rendered (or a local: blob key).
      Same expiry rules as payloadUrl. */
  posterUrl: string;
  createdAt: number;          // epoch ms
  entryCount: number;         // recorded entries
  dwellMsTotal: number;       // summed dwell, for honest ranking
}

export interface FeedQuery {
  district?: District;
  /** `true` → strictly newest-first. Default interleaves placed
      snapshots (placements in plaza spaces rank by placed_at). */
  fresh?: boolean;
  limit?: number;             // clamped server-side to 1..100
}

export interface EntryRecord {
  /** Privacy-preserving visitor id, hashed client-side. The
      worker stores it verbatim and never sees a raw identity. */
  visitorHash: string;
  slug: Slug;
  /** Milliseconds on the creation; clamped 0..DWELL_MAX_MS. */
  dwellMs: number;
}

export const DWELL_MAX_MS = 60 * 60 * 1000;

export interface ReportInput {
  slug: Slug;
  reason?: string;            // ≤ 500 chars, stored verbatim
  visitorHash?: string;
}

export interface MagicLinkResult {
  sent: boolean;
  /** 'log' when the dev mailer printed the link instead of
      sending; 'local' on LocalStore (no accounts). */
  mode: 'email' | 'log' | 'local';
  /** Dev only: the link itself, returned solely when the worker
      runs with DEV_AUTH_LINK=1. Never populated in production. */
  devLink?: string;
}

export interface AccountInfo {
  id: string;
  email: string;
  displayName?: string;
}

// ── wire protocol ────────────────────────────────────────────
// ROUTES — the worker's route table, kept next to ShareStore so
// drift between the interface and the HTTP layer is visible.

// Wire shapes that differ from the method signatures, stated
// once so neither side guesses:
//   feed()    ← GET /api/snapshots → bare SnapshotMeta[] (no envelope)
//   session() ← GET /api/auth/session → bare AccountInfo | null
//   publish() → 201 {slug,url}; a re-unveil of identical content
//               (same slug, same stateHash) is idempotent → 200;
//               a taken slug with different content → 409 'conflict'.
export const ROUTES = {
  creationShell: 'GET  /c/:slug',                    // og shell + SPA boot (access-gated)
  publish:       'POST /api/snapshots',
  getSnapshot:   'GET  /api/snapshots/:slug          (hidden→410 public, draft→404 public)',
  feed:          'GET  /api/snapshots?district&new&limit → SnapshotMeta[]  (unveiled only)',
  upload:        'PUT  /api/uploads/:kind            (kind = payload|poster)',
  assetSign:     'POST /api/assets/sign              {key, ttlMs?} → AssetGrant',
  asset:         'GET  /api/assets/:key?token        (signed R2 stream; nothing readable without a token)',
  object:        'GET  /api/objects/:key?token       (legacy alias of /api/assets/:key)',
  entry:         'POST /api/entries                  (per-IP limited; may count hidden, never reads it)',
  report:        'POST /api/reports                  (per-IP limited)',
  adminQueue:    'GET  /api/admin/reports            (Bearer ADMIN_TOKEN)',
  adminResolve:  'POST /api/admin/reports            (Bearer ADMIN_TOKEN)',
  spaceAccess:   'GET  /api/spaces/:id/access        (owner/member only)',
  magic:         'POST /api/auth/magic',
  verify:        'GET  /api/auth/verify?token',
  session:       'GET  /api/auth/session → AccountInfo | null',
  signout:       'POST /api/auth/signout',
  presence:      'GET  /api/presence/:slug           (WebSocket, later phases)',
} as const;

/** Error envelope every JSON error response uses. */
export interface ApiError {
  error: string;
  /** Machine-readable detail, e.g. 'rate-limited', 'ip-marks',
      'hidden', 'admin-disabled'. */
  reason?: string;
}

// ── admin wire types (not part of ShareStore — moderation UI
//    is a separate surface) ──────────────────────────────────

export interface ReportRow {
  id: string;
  slug: Slug;
  reason?: string;
  reporterHash?: string;
  status: 'open' | 'resolved';
  createdAt: number;
}

export type AdminAction = 'hide' | 'restore' | 'dismiss';

export interface AdminResolveInput {
  reportId: string;
  action: AdminAction;
}

// ── assets + spaces wire types ───────────────────────────────

/** Answer to POST /api/assets/sign. `url` is absolute and
    already carries the token — GET it before `expiresAt`. */
export interface AssetGrant {
  key: R2Key;
  url: string;
  expiresAt: number; // epoch ms; ≤ now + ASSET_URL_TTL_MS
}

export type SpaceRole = 'owner' | 'member';

/** Answer to GET /api/spaces/:id/access for an authorized
    caller. Non-members get 403, unauthenticated callers 401 —
    the space's existence is never confirmed to an outsider. */
export interface SpaceAccessInfo {
  spaceId: string;
  access: SpaceRole;
  space: {
    id: string;
    slug: string;
    name: string;
    district: District;
    kind: string;
  };
}
