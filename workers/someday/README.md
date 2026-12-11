# someday-api — publishing backend scaffold

Cloudflare Worker implementing the publishing API from `contract.ts`.
Additive alongside `/s/` URL sharing — the URL-payload path is
untouched; this is the account-backed route for published creations.

| Piece | Service | Binding |
|---|---|---|
| Meta, accounts, sessions, entries, reports, placements | D1 | `DB` |
| Snapshot payloads + poster frames | R2 | `SNAPSHOTS` |
| Presence (later phases, hibernating WS) | Durable Object | `PRESENCE` |
| The SPA itself | Cloudflare Pages | static assets |

## Routes

See `ROUTES` in `contract.ts` — the table there is the contract.

## Access model (P1)

- `snapshots.visibility`: `unveiled` (public) | `draft` |
  `hidden`. `draft`/`hidden` are **owner-or-admin only** —
  enforced on `/c/:slug`, `GET /api/snapshots/:slug`,
  `POST /api/assets/sign`, and the `/api/assets/:key` stream
  itself. Public callers get 410 `gone` for hidden, 404 for
  drafts (existence never leaks). `POST /api/entries` may still
  *count* a hidden snapshot — it never returns its payload.
- Asset reads: `GET /api/assets/:key?token=` — an HMAC-signed,
  ≤15-min capability (`purpose: 'asset'`, key bound into the
  signature). `POST /api/assets/sign {key, ttlMs?}` mints one:
  anyone for assets of an unveiled snapshot, owner/admin for
  private keys. No token, no bytes — `/api/objects/:key` is now
  the same gated handler. `toMeta` emits freshly signed URLs.
- Rate limits: unveil stays per-account/24h; entries and reports
  are additionally per-IP fixed-window counters (`rate_limits`
  table, `cf-connecting-ip` → `x-forwarded-for` → `unknown`).
- `GET /api/spaces/:id/access` — owner (`spaces.owner_account_id`
  or member role `owner`) → `'owner'`, member row → `'member'`,
  anything else → 403 without confirming the space exists.
- `migrations/0001_access.sql` upgrades pre-access DBs
  (`hidden`→`visibility`, drops the old column, adds `assets` +
  `rate_limits`, backfills asset ownership). Fresh installs get
  it all from `schema.sql`.

## Layout

```
contract.ts      the ShareStore contract + wire types (app mirrors this)
src/index.ts     router + route handlers + Env
src/access.ts    pure access rules (visibility × caller role) + client IP
src/assets.ts    signed asset grants: mint, verify, meta URL wiring
src/auth.ts      magic-link tokens, session cookies (HMAC)
src/crypto.ts    b64url + HMAC helpers (Web Crypto — runs in node too)
src/validate.ts  pure input validation + rate-limit math
src/store.ts     every D1 query + row→contract mapping
src/og.ts        /c/:slug HTML shell (og + twitter cards + SPA boot)
src/email.ts     EmailSender interface + LogMailer dev fallback
src/presence.ts  Durable Object stub (hibernation-capable WS)
src/cloudflare.d.ts  minimal ambient CF types (swap for
                     @cloudflare/workers-types when wired up)
schema.sql       D1 schema — current model (fresh installs)
migrations/      numbered upgrades for pre-existing DBs
test.mts         offline tests — tokens, cookies, slugs, validation, OG
test-access.mts  offline tests — access rules + signed asset grants
e2e-access.mts   wrangler-dev e2e (auth→publish→asset→expire, gates)
```

## Offline (no Cloudflare account)

```
npx tsx test.mts          # 104 pure-logic checks — tokens, cookies,
                          # slugs, rate math, validation, OG HTML
npx tsx test-access.mts   # 55 checks — asset grants, visibility rules,
                          # roles, rate windows, client IP, validation
npx tsc -p tsconfig.json  # typecheck

# Route-level e2e (needs a running dev server):
npx wrangler d1 execute someday --local --file=schema.sql   # fresh DB, or:
npx wrangler d1 execute someday --local --file=migrations/0001_access.sql
npx wrangler dev --port 8787 &
npx tsx e2e-access.mts    # 44 checks — full auth→publish→asset→expire
```

## Bring-up — what needs the founder's CF account

1. `npm install` inside `workers/someday/` (wrangler, tsx, tsc).
2. `npx wrangler login` — founder's browser, founder's account.
3. `npx wrangler d1 create someday` → paste `database_id` into
   `wrangler.toml` (marked ◆).
4. `npx wrangler r2 bucket create someday-snapshots`.
5. Apply schema:
   `npx wrangler d1 execute someday --file=schema.sql`
   (add `--local` first if you want to exercise `wrangler dev`).
6. Secrets:
   `npx wrangler secret put AUTH_SECRET` — any 32+ byte random string.
   `npx wrangler secret put ADMIN_TOKEN` — enables `/api/admin/*`
   (unset → those routes answer 503 `admin-disabled`).
7. `npx wrangler dev` → `http://localhost:8787` — full API locally
   (D1/R2/DO all emulated). Set `DEV_AUTH_LINK=1` in `[vars]` locally
   to get magic links in the response body instead of reading logs.
8. `npx wrangler deploy` → `https://someday-api.<acct>.workers.dev`.
9. Domain: uncomment the `routes` block in `wrangler.toml` for
   `someday.example.com/c/*` + `/api/*`, and point Pages at the same
   zone for the SPA. Set `BASE_URL` + `SPA_ENTRY` to real values.

### Free-plan caveat — Durable Objects

DOs need the Workers **Paid** plan ($5/mo minimum). On the free
plan: comment out `[[durable_objects.bindings]]` + `[[migrations]]`
in `wrangler.toml`. The API doesn't call `PRESENCE` anywhere on the
publish path — presence is for later phases.

## Auth model (no passwords)

- `POST /api/auth/magic {email}` → HMAC-signed 15-min link.
  `EMAIL_MODE=log` (default) prints it; a real provider plugs into
  `EmailSender` in `src/email.ts` (Resend/Postmark/SES — one fetch).
- `GET /api/auth/verify?token=` → account upsert + session row +
  `someday_session` cookie (HttpOnly, Secure, SameSite=Lax, 30 d).
- Cookies are `sessionId.hmac` — the row makes them revocable.
- `AUTH_SECRET` rotation kills all tokens/cookies at once.

## Honesty notes

- Reports hide immediately (`hidden=1`), then a human resolves via
  `/api/admin/reports` — one report is enough to pull a snapshot.
- `ipMarksOmitted` must be `true` or publish refuses (422
  `ip-marks`) — public snapshots never carry brand marks.
- `/api/assets/:key` proxies R2 behind HMAC tokens; at scale a
  public R2 domain or CDN in front can replace the stream for
  `unveiled` assets — private keys still need the worker gate.
- Asset tokens are minted per meta fetch and live ≤15 min. A
  hidden snapshot's already-minted token keeps working for its
  remaining minutes for anonymous holders — the stream route
  re-checks visibility, so only *public* assets stream; private
  ones refuse regardless of token freshness.
- Entries on a `hidden` snapshot are still counted (counting
  reveals no payload); `draft` refuses 404 so existence never
  leaks. Reports on hidden snapshots still record (more signal).
- Upload size caps rely on `content-length` (chunked uploads
  without it aren't pre-checked).
- Entries trust the client's `visitorHash` + `dwellMs` — clamped,
  never identity-bearing.
- `toMeta` tolerates corrupt `lineage` JSON → empty array.

## Cost notes (from the approved proposal)

Per published creation assume ~700 KB R2 (state payload + poster).
Requests ≈ shell hits + payload/poster/object/API calls.

| Scale | What it costs | Why |
|---|---|---|
| **1k creations**, ~200k req/mo | **$0/mo** | Workers free (100k req/day), D1 free (5M reads/day, 100k writes/day), R2 free (10 GB, 10M Class B). |
| **10k creations**, ~1.5M req/mo | **~$5/mo** | Workers Paid floor covers 10M req + 25B D1 reads + 50M writes/mo. R2 ~7 GB ≈ free tier. +$5 only because DOs/headroom want Paid. |
| **100k creations**, ~15M req/mo | **~$10–15/mo** | $5 base + ~$1.50 requests overage + ~$1 R2 storage (60 GB × $0.015) + ~$2 Class B ops. D1 still inside included tiers. |

Zero egress fees on R2 at every tier — that's why the poster/payload
path is R2 and not a CDN-shaped store.

## Tests status

- `test.mts` (offline): sign/verify roundtrip + tamper/expiry/
  cross-purpose, cookie seal/parse/clear, slug regex + slugify +
  derive, unveil window math, publish/entry/report validation,
  OG shell tags + XSS escaping, `toMeta` mapping. **104 checks.**
- `test-access.mts` (offline): asset grant roundtrip/forgery/
  expiry/TTL clamp/cross-purpose, meta URL signing, visibility ×
  role matrix, entry-count rules, refusal codes, window math,
  client-IP precedence, publish-visibility validation.
  **55 checks.**
- `e2e-access.mts` (`wrangler dev`): auth → upload → publish →
  signed URL → stream → expire, hidden gating on /c/ + meta +
  sign + stream (owner still reads), admin restore/hide round
  trip, entry + report per-IP 429s, draft invisibility, unveil
  limit, space owner/member/outsider. **44 checks.**
