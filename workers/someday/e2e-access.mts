// ─────────────────────────────────────────────────────────────
// E2E — access control against `wrangler dev`. Needs the dev
// server running with .dev.vars (AUTH_SECRET, ADMIN_TOKEN,
// DEV_AUTH_LINK=1) and a migrated local D1:
//
//   npx wrangler d1 execute someday --local --file=schema.sql
//   npx wrangler dev --port 8787
//   npx tsx e2e-access.mts            # or BASE=http://host:port
//
// Covers: auth → upload → publish → signed asset URL → expire,
// hidden snapshot gating on /c/ + /api/assets/, per-IP entry and
// report 429s, unveil per-account limit, space owner/member/
// non-member access, draft snapshots invisible publicly.
// ─────────────────────────────────────────────────────────────

import { execFileSync } from 'node:child_process';
import {
  ENTRY_IP_LIMIT, REPORT_IP_LIMIT, UNVEIL_LIMIT_PER_DAY,
} from './contract';

const BASE = (process.env.BASE ?? 'http://127.0.0.1:8787').replace(/\/$/, '');
const ADMIN = process.env.ADMIN_TOKEN ?? 'dev-admin-token';

let pass = 0, fail = 0;
const fails: string[] = [];
function check(name: string, cond: boolean, extra = '') {
  if (cond) { pass++; console.log(`  ok  ${name}`); }
  else { fail++; fails.push(name); console.log(`  FAIL ${name} ${extra}`); }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function signIn(email: string): Promise<string> {
  const r = await fetch(`${BASE}/api/auth/magic`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  const { devLink } = await r.json() as { devLink: string };
  const v = await fetch(`${devLink}&json=1`, { redirect: 'manual' });
  const setCookie = v.headers.get('set-cookie') ?? '';
  return setCookie.split(';')[0]; // someday_session=...
}

const authed = (cookie: string) => ({ cookie });
const ip = (addr: string) => ({ 'cf-connecting-ip': addr });

/** Seed rows straight into the local D1 (spaces have no create
    route yet — groundwork milestone). */
function d1(sql: string) {
  execFileSync('npx', ['wrangler', 'd1', 'execute', 'someday', '--local', '--command', sql],
    { cwd: new URL('.', import.meta.url).pathname, stdio: 'pipe' });
}

// ── boot check ───────────────────────────────────────────────
{
  try {
    const r = await fetch(`${BASE}/api/health`);
    if (!r.ok) throw new Error(`health ${r.status}`);
  } catch (e) {
    console.log(`\nNo worker at ${BASE} — start one:\n`);
    console.log('  npx wrangler d1 execute someday --local --file=schema.sql');
    console.log('  npx wrangler dev --port 8787\n');
    process.exit(2);
  }
}
console.log(`\ne2e against ${BASE}\n`);

// ── auth → upload → publish ──────────────────────────────────
const cookie = await signIn('maker@example.com');
check('auth: session cookie minted', cookie.startsWith('someday_session='));

const sess = await fetch(`${BASE}/api/auth/session`, { headers: authed(cookie) });
const account = (await sess.json() as { id: string } | null);
check('auth: session resolves account', !!account?.id);

const up = await fetch(`${BASE}/api/uploads/payload`, {
  method: 'PUT', headers: { ...authed(cookie), 'content-type': 'application/json' },
  body: JSON.stringify({ hello: 'state', n: 1 }),
});
const { key: payloadKey } = await up.json() as { key: string };
check('upload: payload key', up.status === 201 && payloadKey.startsWith('payloads/'));

const pubBody = {
  stateHash: 'e2ehash0001', title: 'E2E Thing', line: 'a line', creator: 'maker',
  lineage: [], district: 'spaces', payloadR2Key: payloadKey, posterR2Key: '',
  ipMarksOmitted: true,
};
const pub = await fetch(`${BASE}/api/snapshots`, {
  method: 'POST', headers: { ...authed(cookie), 'content-type': 'application/json' },
  body: JSON.stringify(pubBody),
});
const { slug } = await pub.json() as { slug: string };
check('publish: 201 + slug', pub.status === 201 && typeof slug === 'string');

// ── meta → signed asset URL → stream ─────────────────────────
const metaRes = await fetch(`${BASE}/api/snapshots/${slug}`);
const meta = await metaRes.json() as { payloadUrl: string; visibility: string };
check('meta: unveiled visibility', meta.visibility === 'unveiled');
check('meta: payloadUrl signed', meta.payloadUrl.includes(`/api/assets/${payloadKey}?token=`));

const asset = await fetch(meta.payloadUrl);
check('asset: signed url streams', asset.status === 200 && (await asset.json() as { n: number }).n === 1);

const bare = await fetch(`${BASE}/api/assets/${payloadKey}`);
check('asset: no token → 401', bare.status === 401);

const forged = await fetch(`${BASE}/api/assets/${payloadKey}?token=${'a'.repeat(20)}.${'b'.repeat(64)}`);
check('asset: forged token → 401', forged.status === 401);

const otherKey = meta.payloadUrl.replace(payloadKey, 'payloads/zzz.json');
check('asset: token for another key → 401', (await fetch(otherKey)).status === 401);

// sign endpoint + expiry
const grantRes = await fetch(`${BASE}/api/assets/sign`, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ key: payloadKey, ttlMs: 900 }),
});
const grant = await grantRes.json() as { url: string; expiresAt: number };
check('sign: grant issued', grantRes.status === 200 && !!grant.url);
check('asset: fresh grant streams', (await fetch(grant.url)).status === 200);
await sleep(1200);
check('asset: expired grant → 401', (await fetch(grant.url)).status === 401);

const overTtl = await fetch(`${BASE}/api/assets/sign`, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ key: payloadKey, ttlMs: 60 * 60 * 1000 }),
});
const over = await overTtl.json() as { expiresAt: number };
check('sign: ttl clamped ≤ 15min', over.expiresAt - Date.now() <= 15 * 60 * 1000 + 500);

// ── report rate limit → hide → gated serving ─────────────────
const REPORTER_IP = '203.0.113.77';
let reportStatus = 0, reportId = '';
for (let i = 0; i < REPORT_IP_LIMIT; i++) {
  const r = await fetch(`${BASE}/api/reports`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...ip(REPORTER_IP) },
    body: JSON.stringify({ slug, reason: `r${i}` }),
  });
  reportStatus = r.status;
  if (i === 0) reportId = (await r.json() as { reportId: string }).reportId;
}
check(`report: first ${REPORT_IP_LIMIT} accepted`, reportStatus === 201);
const overReport = await fetch(`${BASE}/api/reports`, {
  method: 'POST', headers: { 'content-type': 'application/json', ...ip(REPORTER_IP) },
  body: JSON.stringify({ slug, reason: 'over' }),
});
check('report: per-IP limit → 429', overReport.status === 429);
const otherIpReport = await fetch(`${BASE}/api/reports`, {
  method: 'POST', headers: { 'content-type': 'application/json', ...ip('198.51.100.4') },
  body: JSON.stringify({ slug }),
});
check('report: different IP not limited', otherIpReport.status === 201);

// snapshot is hidden now — public reads gated, owner still reads
check('hidden: /c/ shell → 410 public', (await fetch(`${BASE}/c/${slug}`)).status === 410);
check('hidden: meta → 410 public', (await fetch(`${BASE}/api/snapshots/${slug}`)).status === 410);
const signAnon = await fetch(`${BASE}/api/assets/sign`, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ key: payloadKey }),
});
check('hidden: anon sign → 401', signAnon.status === 401);
const metaOwner = await fetch(`${BASE}/api/snapshots/${slug}`, { headers: authed(cookie) });
check('hidden: owner still reads meta', metaOwner.status === 200);
const ownerMeta = await metaOwner.json() as { payloadUrl: string };
check('hidden: owner stream ok', (await fetch(ownerMeta.payloadUrl, { headers: authed(cookie) })).status === 200);
check('hidden: owner token w/o session → 401', (await fetch(ownerMeta.payloadUrl)).status === 401);

// admin review: restore → public again; hide → gated again
const adminH = { authorization: `Bearer ${ADMIN}`, 'content-type': 'application/json' };
const resolve = (action: string) => fetch(`${BASE}/api/admin/reports`, {
  method: 'POST', headers: adminH, body: JSON.stringify({ reportId, action }),
});
check('admin: resolve restore ok', (await resolve('restore')).status === 200);
check('admin: /c/ public again', (await fetch(`${BASE}/c/${slug}`)).status === 200);
check('admin: bad bearer → 401', (await fetch(`${BASE}/api/admin/reports`, { headers: { authorization: 'Bearer nope' } })).status === 401);
check('admin: hide again', (await resolve('hide')).status === 200);
check('admin: hidden again → 410', (await fetch(`${BASE}/api/snapshots/${slug}`)).status === 410);
check('admin: restore for later tests', (await resolve('restore')).status === 200);

// ── entry rate limit (per-IP) ────────────────────────────────
const VISITOR_IP = '192.0.2.55';
let entryStatus = 0;
for (let i = 0; i < ENTRY_IP_LIMIT; i++) {
  const r = await fetch(`${BASE}/api/entries`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...ip(VISITOR_IP) },
    body: JSON.stringify({ visitorHash: 'visitorabcdef1', slug, dwellMs: 10 }),
  });
  entryStatus = r.status;
}
check(`entry: first ${ENTRY_IP_LIMIT} accepted`, entryStatus === 201);
const overEntry = await fetch(`${BASE}/api/entries`, {
  method: 'POST', headers: { 'content-type': 'application/json', ...ip(VISITOR_IP) },
  body: JSON.stringify({ visitorHash: 'visitorabcdef1', slug }),
});
check('entry: per-IP limit → 429', overEntry.status === 429);

// ── draft snapshot: invisible publicly, owner reads ──────────
const draftPub = await fetch(`${BASE}/api/snapshots`, {
  method: 'POST', headers: { ...authed(cookie), 'content-type': 'application/json' },
  body: JSON.stringify({ ...pubBody, stateHash: 'e2ehash0002', visibility: 'draft' }),
});
const draftSlug = (await draftPub.json() as { slug: string }).slug;
check('draft: published as draft', draftPub.status === 201);
check('draft: /c/ → 404 public (no leak)', (await fetch(`${BASE}/c/${draftSlug}`)).status === 404);
check('draft: meta → 404 public', (await fetch(`${BASE}/api/snapshots/${draftSlug}`)).status === 404);
check('draft: owner meta 200', (await fetch(`${BASE}/api/snapshots/${draftSlug}`, { headers: authed(cookie) })).status === 200);
check('draft: entry refused publicly', (await fetch(`${BASE}/api/entries`, {
  method: 'POST', headers: { 'content-type': 'application/json', ...ip('203.0.113.9') },
  body: JSON.stringify({ visitorHash: 'visitorabcdef2', slug: draftSlug }),
})).status === 404);
check('draft: hidden-publish refused', (await fetch(`${BASE}/api/snapshots`, {
  method: 'POST', headers: { ...authed(cookie), 'content-type': 'application/json' },
  body: JSON.stringify({ ...pubBody, stateHash: 'e2ehash0003', visibility: 'hidden' }),
})).status === 422);
const feed = await fetch(`${BASE}/api/snapshots?district=spaces&new=1`);
const feedSlugs = ((await feed.json()) as { slug: string }[]).map((s) => s.slug);
check('draft: excluded from feed', !feedSlugs.includes(draftSlug) && feedSlugs.includes(slug));

// ── unveil per-account limit ─────────────────────────────────
// Already used 3 unveils above (public, draft, refused-hidden
// doesn't count). Fill the rest, expect 429 at the cap.
let limitHit = 0, created = 2; // public + draft count
while (created < UNVEIL_LIMIT_PER_DAY + 2) {
  const r = await fetch(`${BASE}/api/snapshots`, {
    method: 'POST', headers: { ...authed(cookie), 'content-type': 'application/json' },
    body: JSON.stringify({ ...pubBody, stateHash: `e2elimit${created}` }),
  });
  if (r.status === 429) { limitHit = created; break; }
  created++;
}
check(`unveil: per-account 429 after ${UNVEIL_LIMIT_PER_DAY}`, limitHit === UNVEIL_LIMIT_PER_DAY);

// ── space access: owner / member / outsider ──────────────────
const memberCookie = await signIn('member@example.com');
const outsiderCookie = await signIn('outsider@example.com');
const memberSess = await (await fetch(`${BASE}/api/auth/session`, { headers: authed(memberCookie) })).json() as { id: string };

d1(`INSERT OR REPLACE INTO spaces (id, slug, name, district, kind, owner_account_id, created_at)
    VALUES ('sp_e2e', 'e2e-plaza', 'E2E Plaza', 'spaces', 'plaza', '${account!.id}', 1);
    INSERT OR REPLACE INTO space_members (space_id, account_id, role, created_at)
    VALUES ('sp_e2e', '${memberSess.id}', 'member', 1);`);

const access = async (ck: string | null) => fetch(`${BASE}/api/spaces/sp_e2e/access`, { headers: ck ? authed(ck) : {} });
check('space: anon → 401', (await access(null)).status === 401);
const ownerRes = await access(cookie);
check('space: owner → owner', ownerRes.status === 200 && (await ownerRes.json() as { access: string }).access === 'owner');
const memberRes = await access(memberCookie);
check('space: member → member', memberRes.status === 200 && (await memberRes.json() as { access: string }).access === 'member');
const outRes = await access(outsiderCookie);
check('space: outsider → 403', outRes.status === 403);
check('space: missing → 404', (await fetch(`${BASE}/api/spaces/sp_nope/access`, { headers: authed(cookie) })).status === 404);

// ── summary ──────────────────────────────────────────────────
console.log(`\ne2e access: ${pass} pass, ${fail} fail`);
if (fails.length) process.exit(1);
