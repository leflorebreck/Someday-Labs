# Milestone — Server-side access control + signed asset URLs (P1)

Scope: `workers/someday/` only. No `src/` changes (owned elsewhere).
Everything below was verified against `wrangler dev` (miniflare
D1/R2/DO emulation), not reasoned about.

## What ships

**Per-snapshot visibility.** `snapshots.hidden INTEGER` →
`snapshots.visibility TEXT ('draft' | 'unveiled' | 'hidden')`.
`unveiled` is public; `draft` and `hidden` are owner-or-admin only.
Enforced at every read surface:

| Route | unveiled | hidden (public) | draft (public) | hidden/draft (owner·admin) |
|---|---|---|---|---|
| `GET /c/:slug` | 200 shell | 410 gone | 404 | 200 shell |
| `GET /api/snapshots/:slug` | 200 meta | 410 | 404 | 200 meta |
| `POST /api/assets/sign` | 200 grant | 401 anon / 403 non-owner | same | 200 grant |
| `GET /api/assets/:key?token` | 200 stream | 401/403 | 401/403 | 200 stream |
| `POST /api/entries` | 201 counts | **201 counts** | 404 | 201 |
| `POST /api/reports` | 201 records + hides | 201 records | 404 | 201 |
| `GET /api/snapshots` (feed) | listed | excluded | excluded | — |

Hidden is refused honestly (410 — it *was* public); drafts are 404
so their existence never leaks. Entries on hidden snapshots still
count by design — a counter reveals nothing about the payload.
`POST /api/snapshots` accepts `visibility: 'draft'`; `'hidden'` in
a publish body is refused 422 (server-set only). Owner is the
session cookie's account == `snapshots.account_id`; admin is the
`ADMIN_TOKEN` bearer — roles are resolved server-side, never
claimed (`src/access.ts`).

**Signed, expiring asset URLs.** `src/assets.ts` mints
`b64u(json).hex-hmac` tokens, purpose `'asset'`, key bound into the
signed payload, TTL clamped to ≤ `ASSET_URL_TTL_MS` (15 min;
`ttlMs` in the sign request clamps down, never up).
`SnapshotMeta.payloadUrl`/`posterUrl` are now fresh signed URLs on
every meta/feed/shell response. The stream route verifies the
token *and* re-checks visibility — a token minted while public
stops working for anonymous holders the moment the snapshot is
hidden. `/api/objects/:key` is the same gated handler (legacy
alias). `POST /api/assets/sign` is the generic mint P3 media
assets will reuse; the new `assets` table records uploader →
snapshot binding, and an unbound upload is private to its
uploader. A key referenced by *any* unveiled snapshot is public —
same key, same bytes, so shared payloads don't leak a hidden
sibling.

**Rate limits.** `rate_limits (bucket, subject, window_start,
count)` — fixed-window upsert counters; `window_start` is the
floored boundary so a new window resets atomically and the old
row is swept. Subject = `cf-connecting-ip` → `x-forwarded-for`[0]
→ `'unknown'`. Entries: 120/IP/hour. Reports: 10/IP/hour. Unveil
limit (20/account/24h, pre-existing) verified: publish #21 → 429.

**Admin review verified.** `resolveReport` restore → `unveiled`
(/c/ 200, assets mint+stream again); hide → `hidden` (/c/ 410,
meta 410, anon sign 401, stale tokens refused on stream). Bad
bearer → 401; unset `ADMIN_TOKEN` → 503 `admin-disabled`
(unchanged).

**Space access groundwork.** `GET /api/spaces/:id/access` →
`{access:'owner'|'member', space:{…}}` for members (owner via
`spaces.owner_account_id` *or* member role `owner`), 403 for
non-members, 401 signed-out, 404 unknown — existence never
confirmed to outsiders.

## Files

- `contract.ts` — `SnapshotVisibility`, `AssetGrant`,
  `SpaceAccessInfo`, `SpaceRole`, `ASSET_URL_TTL_MS`,
  `ENTRY_IP_*`, `REPORT_IP_*`; `PublishInput.visibility?`,
  `SnapshotMeta.visibility`; `ROUTES` updated.
- `src/access.ts` *(new)* — pure rules: `canReadSnapshot`,
  `canCountEntry`, `refusalFor`, `roleFor`, `clientIp`,
  `rateWindowStart`, `rateLimited`.
- `src/assets.ts` *(new)* — `createAssetGrant`, `verifyAssetToken`,
  `assetPath`, `metaWithAssets` (signs meta URLs).
- `src/store.ts` — visibility column throughout; `assets`,
  `rate_limits`, `spaces` queries; `bindAssetsToSnapshot` binds
  only unbound keys (rebinding would re-gate the first snapshot).
- `src/index.ts` — gating on all read surfaces; new routes
  `POST /api/assets/sign`, `GET /api/assets/:key`,
  `GET /api/spaces/:id/access`; upload registers assets; publish
  refuses asset keys owned by another account (403 `asset-owner`).
- `schema.sql` — `visibility` column + `assets` + `rate_limits`.
- `migrations/0001_access.sql` *(new)* — `hidden`→`visibility`
  upgrade: converts rows, drops the old column, rebuilds the feed
  index, creates both tables, backfills asset ownership from
  existing snapshot keys. **Verified on the real pre-access local
  D1** — it had the old schema and migrated cleanly.
- `test-access.mts` *(new)*, `e2e-access.mts` *(new)*,
  `package.json` test script, README.

## Gates

- `npx tsc -p tsconfig.json` — clean.
- `npx tsx test.mts` — **104/104** existing checks pass.
- `npx tsx test-access.mts` — **55/55** (requirement was ≥25).
- `npx tsx e2e-access.mts` — **44/44** against `wrangler dev`:
  magic auth → upload → publish → signed meta URL → stream →
  forged/other-key/no-token 401 → 900 ms grant expires → 429s on
  entries + reports → hide/restore round trip → draft
  invisibility → unveil 429 → space owner/member/outsider.
- Migration applied to a DB created with the pre-access schema —
  all statements succeed, e2e then passes on it.

## Honest edges

- **og:image now expires.** Poster/payload URLs in the shell are
  signed ≤15 min; a crawler that caches the HTML past that gets a
  dead image URL. Snapshots are immutable so at scale this wants a
  public R2 domain for `unveiled` assets — noted in README.
- **Rate limits are per-IP, best-effort.** Shared egress IPs
  (offices, CGNAT) share a bucket; the upsert+select is not a
  transaction so racing hits can undercount — it errs toward
  *more* limiting, not less. No cleanup job — rows self-sweep per
  bucket on the next window's first hit.
- **Unauthenticated callers get 401, wrong-owner gets 403** on
  private assets — the distinction tells an attacker a private
  asset exists if they already know its key. Keys are 128-bit
  random; considered acceptable for the scaffold.
- **Entries counted on hidden snapshots is deliberate** (per the
  brief); a snapshot hidden before anyone visited still accepts
  counts.
- **The `assets` table is groundwork**: `kind` accepts `media`
  now but only `payload`/`poster` are written; P3 will mint via
  the same `POST /api/assets/sign` path.
- **`d1()` seeding in e2e** shells to `wrangler d1 execute
  --local` for space rows — spaces have no create route yet.
