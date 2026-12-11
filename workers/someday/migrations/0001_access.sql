-- ─────────────────────────────────────────────────────────────
-- MIGRATION 0001 — access control (P1).
--
-- For databases created BEFORE the access milestone — brings
-- them to the current schema.sql. Fresh installs get all of
-- this from schema.sql directly; never run both.
--
-- Apply:  wrangler d1 execute someday --file=migrations/0001_access.sql
--         (add --local for the dev database)
--
--   1. snapshots.hidden (0/1) → snapshots.visibility
--      ('draft'|'unveiled'|'hidden'). Old hidden=1 rows keep
--      their gated state; hidden=0 becomes 'unveiled'.
--   2. assets — upload→owner/snapshot ownership for signed URLs.
--   3. rate_limits — fixed-window per-IP counters.
-- ─────────────────────────────────────────────────────────────

ALTER TABLE snapshots ADD COLUMN visibility TEXT NOT NULL DEFAULT 'unveiled'
  CHECK (visibility IN ('draft', 'unveiled', 'hidden'));
UPDATE snapshots SET visibility = 'hidden' WHERE hidden = 1;

-- Rebuild the feed index on the new column, then drop the old
-- flag so the two can't drift. hidden_reason stays.
DROP INDEX IF EXISTS idx_snapshots_feed;
ALTER TABLE snapshots DROP COLUMN hidden;
CREATE INDEX IF NOT EXISTS idx_snapshots_feed
  ON snapshots(visibility, district, created_at DESC);

CREATE TABLE IF NOT EXISTS assets (
  r2_key           TEXT PRIMARY KEY,
  owner_account_id TEXT REFERENCES accounts(id),
  snapshot_slug    TEXT REFERENCES snapshots(slug),
  kind             TEXT NOT NULL DEFAULT 'media',
  created_at       INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_assets_snapshot ON assets(snapshot_slug);

CREATE TABLE IF NOT EXISTS rate_limits (
  bucket       TEXT NOT NULL,
  subject      TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  count        INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket, subject)
);

-- Backfill: snapshots published before this migration own their
-- payload/poster keys so signed-URL minting keeps working.
INSERT OR IGNORE INTO assets (r2_key, owner_account_id, snapshot_slug, kind, created_at)
  SELECT payload_r2_key, account_id, slug, 'payload', created_at FROM snapshots;
INSERT OR IGNORE INTO assets (r2_key, owner_account_id, snapshot_slug, kind, created_at)
  SELECT poster_r2_key, account_id, slug, 'poster', created_at
  FROM snapshots WHERE poster_r2_key != '';
