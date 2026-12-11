-- ─────────────────────────────────────────────────────────────
-- SOMEDAY PUBLISHING — D1 schema (the approved model).
-- Apply:  wrangler d1 execute someday --file=schema.sql
--         wrangler d1 execute someday --local --file=schema.sql
-- Epoch milliseconds everywhere (matches the app's clocks).
-- ─────────────────────────────────────────────────────────────

-- Accounts are created by magic-link verify; no passwords exist.
CREATE TABLE IF NOT EXISTS accounts (
  id           TEXT PRIMARY KEY,
  email        TEXT NOT NULL UNIQUE,
  display_name TEXT,
  created_at   INTEGER NOT NULL
);

-- Server-side session rows: the cookie is signed AND revocable.
CREATE TABLE IF NOT EXISTS sessions (
  id         TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_sessions_account ON sessions(account_id);

-- Snapshots: a published creation. Immutable once unveiled —
-- a new version is a new snapshot with parent_slug/lineage.
-- visibility: 'unveiled' public | 'draft' owner+admin only |
-- 'hidden' owner+admin only (reported / moderated). 'hidden'
-- is server-set only — a publish chooses draft | unveiled.
CREATE TABLE IF NOT EXISTS snapshots (
  slug           TEXT PRIMARY KEY,
  account_id     TEXT NOT NULL REFERENCES accounts(id),
  state_hash     TEXT NOT NULL,
  title          TEXT NOT NULL,
  line           TEXT NOT NULL,
  creator        TEXT NOT NULL,
  parent_slug    TEXT REFERENCES snapshots(slug),
  lineage        TEXT NOT NULL DEFAULT '[]',   -- JSON Slug[]
  district       TEXT NOT NULL,
  payload_r2_key TEXT NOT NULL,
  poster_r2_key  TEXT NOT NULL,
  ip_marks_omit  INTEGER NOT NULL DEFAULT 1 CHECK (ip_marks_omit = 1),
  visibility     TEXT NOT NULL DEFAULT 'unveiled'
                 CHECK (visibility IN ('draft', 'unveiled', 'hidden')),
  hidden_reason  TEXT,
  created_at     INTEGER NOT NULL,
  entry_count    INTEGER NOT NULL DEFAULT 0,
  dwell_ms_total INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_snapshots_feed
  ON snapshots(visibility, district, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_snapshots_account_window
  ON snapshots(account_id, created_at);

-- Assets: every uploaded R2 blob, owned by an account. Signing
-- an /api/assets/:key URL and streaming it both gate through
-- this table + the referencing snapshot's visibility. kind:
-- 'payload' | 'poster' | 'media' (P3 media reuses this path).
CREATE TABLE IF NOT EXISTS assets (
  r2_key           TEXT PRIMARY KEY,
  owner_account_id TEXT REFERENCES accounts(id),
  snapshot_slug    TEXT REFERENCES snapshots(slug),
  kind             TEXT NOT NULL DEFAULT 'media',
  created_at       INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_assets_snapshot ON assets(snapshot_slug);

-- Rate limits: fixed-window counters keyed by bucket+subject.
-- bucket: 'entry-ip' | 'report-ip' | ...; subject: client IP.
-- window_start is the floored window boundary, not a timestamp
-- of first hit — a new boundary resets the count atomically.
CREATE TABLE IF NOT EXISTS rate_limits (
  bucket       TEXT NOT NULL,
  subject      TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  count        INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket, subject)
);

-- Entries: anonymous entry + dwell. visitor_hash is computed
-- client-side; the worker never stores a raw identity.
CREATE TABLE IF NOT EXISTS entries (
  id            TEXT PRIMARY KEY,
  snapshot_slug TEXT NOT NULL REFERENCES snapshots(slug),
  visitor_hash  TEXT NOT NULL,
  dwell_ms      INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_entries_slug ON entries(snapshot_slug, created_at);
CREATE INDEX IF NOT EXISTS idx_entries_visitor ON entries(visitor_hash, created_at);

-- Reports: moderation queue. One report hides the snapshot
-- pending review; resolution is recorded, never destructive.
CREATE TABLE IF NOT EXISTS reports (
  id            TEXT PRIMARY KEY,
  snapshot_slug TEXT NOT NULL REFERENCES snapshots(slug),
  reporter_hash TEXT,
  reason        TEXT,
  status        TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  action        TEXT CHECK (action IN ('hide', 'restore', 'dismiss') OR action IS NULL),
  created_at    INTEGER NOT NULL,
  resolved_at   INTEGER
);
CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status, created_at DESC);

-- Spaces: plaza containers a district is made of. An account
-- owns a space; members join it. (Membership/roles are used by
-- later together-phases; the publishing milestone only needs
-- the tables to exist so placements can land.)
CREATE TABLE IF NOT EXISTS spaces (
  id               TEXT PRIMARY KEY,
  slug             TEXT NOT NULL UNIQUE,
  name             TEXT NOT NULL,
  district         TEXT NOT NULL,
  kind             TEXT NOT NULL DEFAULT 'plaza',
  owner_account_id TEXT REFERENCES accounts(id),
  created_at       INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_spaces_district ON spaces(district);

CREATE TABLE IF NOT EXISTS space_members (
  space_id   TEXT NOT NULL REFERENCES spaces(id),
  account_id TEXT NOT NULL REFERENCES accounts(id),
  role       TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (space_id, account_id)
);

-- Placements: a snapshot positioned inside a space. Coordinates
-- are plaza-space units; the plaza renderer owns their meaning.
CREATE TABLE IF NOT EXISTS placements (
  id            TEXT PRIMARY KEY,
  space_id      TEXT NOT NULL REFERENCES spaces(id),
  snapshot_slug TEXT NOT NULL REFERENCES snapshots(slug),
  x             REAL NOT NULL DEFAULT 0,
  y             REAL NOT NULL DEFAULT 0,
  z             REAL NOT NULL DEFAULT 0,
  placed_by     TEXT REFERENCES accounts(id),
  created_at    INTEGER NOT NULL,
  UNIQUE (space_id, snapshot_slug)
);
CREATE INDEX IF NOT EXISTS idx_placements_snapshot ON placements(snapshot_slug);
