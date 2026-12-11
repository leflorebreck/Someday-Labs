// ─────────────────────────────────────────────────────────────
// OFFLINE TESTS — access control + signed asset URLs (P1).
// Pure-logic checks only: token mint/verify/forgery/expiry,
// visibility rules, caller roles, rate-window math, client IP,
// publish-visibility validation, signed meta URLs.
//
//   npx tsx test-access.mts     (from workers/someday/)
//
// Route-level coverage (D1-backed gating, real 401/403/429s)
// lives in e2e-access.mts against `wrangler dev`.
// ─────────────────────────────────────────────────────────────

import {
  canCountEntry, canReadSnapshot, clientIp, rateLimited,
  rateWindowStart, refusalFor, roleFor,
} from './src/access';
import {
  assetPath, createAssetGrant, metaWithAssets, verifyAssetToken,
} from './src/assets';
import { signToken } from './src/crypto';
import type { SnapshotRow } from './src/store';
import { validatePublish } from './src/validate';
import { ASSET_URL_TTL_MS, ENTRY_IP_LIMIT, ENTRY_IP_WINDOW_MS } from './contract';

let pass = 0, fail = 0;
const fails: string[] = [];
function check(name: string, cond: boolean, extra = '') {
  if (cond) { pass++; } else { fail++; fails.push(name + (extra ? ` — ${extra}` : '')); }
}

const SECRET = 'access-test-secret';
const NOW = 1_750_000_000_000;

// ── asset token mint / verify ────────────────────────────────
{
  const g = await createAssetGrant('https://x.dev', 'payloads/abc.json', SECRET, NOW);
  const token = new URL(g.url).searchParams.get('token')!;
  check('grant: url absolute + token param', g.url.startsWith('https://x.dev/api/assets/payloads/abc.json?token='));
  check('grant: expiry ≤ 15min cap', g.expiresAt <= NOW + ASSET_URL_TTL_MS && g.expiresAt > NOW);
  check('grant: roundtrip verifies', (await verifyAssetToken(token, 'payloads/abc.json', SECRET, NOW))?.key === 'payloads/abc.json');
  check('grant: wrong key refused', (await verifyAssetToken(token, 'payloads/other.json', SECRET, NOW)) === null);
  check('grant: forged secret refused', (await verifyAssetToken(token, 'payloads/abc.json', 'forged', NOW)) === null);
  check('grant: expired refused', (await verifyAssetToken(token, 'payloads/abc.json', SECRET, g.expiresAt)) === null);
  check('grant: valid until expiry-1', (await verifyAssetToken(token, 'payloads/abc.json', SECRET, g.expiresAt - 1)) !== null);
  check('grant: garbage token refused', (await verifyAssetToken('not.a.token', 'payloads/abc.json', SECRET, NOW)) === null);
  check('grant: empty token refused', (await verifyAssetToken('', 'payloads/abc.json', SECRET, NOW)) === null);

  // forged: re-sign a different payload keeping nothing — must fail
  const forgedBody = token.split('.')[0];
  check('grant: swapped body refused', (await verifyAssetToken(`${forgedBody}.${'0'.repeat(64)}`, 'payloads/abc.json', SECRET, NOW)) === null);

  // cross-purpose: a 'magic'-purpose token is not an asset token
  const magic = await signToken({ purpose: 'magic', key: 'payloads/abc.json', exp: NOW + 1000 }, SECRET);
  check('grant: magic token refused', (await verifyAssetToken(magic, 'payloads/abc.json', SECRET, NOW)) === null);

  // TTL clamping
  const over = await createAssetGrant('https://x.dev', 'k/a', SECRET, NOW, ASSET_URL_TTL_MS * 4);
  check('grant: ttl clamped to cap', over.expiresAt === NOW + ASSET_URL_TTL_MS);
  const tiny = await createAssetGrant('https://x.dev', 'k/a', SECRET, NOW, 250);
  check('grant: short ttl honored', tiny.expiresAt === NOW + 250);
  const junk = await createAssetGrant('https://x.dev', 'k/a', SECRET, NOW, NaN);
  check('grant: junk ttl → cap', junk.expiresAt === NOW + ASSET_URL_TTL_MS);

  // key encoding
  check('assetPath: slashes kept, segments encoded', assetPath('dir/a b.json') === '/api/assets/dir/a%20b.json');
}

// ── meta with signed urls ────────────────────────────────────
{
  const row: SnapshotRow = {
    slug: 's-1', account_id: 'acc1', state_hash: 'h', title: 't', line: 'l',
    creator: 'c', parent_slug: null, lineage: '[]', district: 'spaces',
    payload_r2_key: 'payloads/p.json', poster_r2_key: 'posters/p.png',
    ip_marks_omit: 1, visibility: 'unveiled', hidden_reason: null,
    created_at: NOW, entry_count: 0, dwell_ms_total: 0,
  };
  const meta = await metaWithAssets(row, 'https://x.dev', SECRET, NOW);
  check('meta: payloadUrl signed', meta.payloadUrl.includes('/api/assets/payloads/p.json?token='));
  check('meta: posterUrl signed', meta.posterUrl.includes('/api/assets/posters/p.png?token='));
  check('meta: visibility surfaced', meta.visibility === 'unveiled');
  const pt = new URL(meta.payloadUrl).searchParams.get('token')!;
  check('meta: embedded token verifies', (await verifyAssetToken(pt, 'payloads/p.json', SECRET, NOW)) !== null);
  const unsigned = await metaWithAssets(row, 'https://x.dev', undefined, NOW);
  check('meta: no secret → unsigned (fails closed)', unsigned.payloadUrl === 'https://x.dev/api/assets/payloads/p.json');
  const noPoster = await metaWithAssets({ ...row, poster_r2_key: '' }, 'https://x.dev', SECRET, NOW);
  check('meta: empty poster stays empty', noPoster.posterUrl === '');
}

// ── visibility rules ─────────────────────────────────────────
{
  check('read: unveiled+anon', canReadSnapshot('unveiled', 'anon'));
  check('read: unveiled+owner', canReadSnapshot('unveiled', 'owner'));
  check('read: draft+anon refused', !canReadSnapshot('draft', 'anon'));
  check('read: draft+owner', canReadSnapshot('draft', 'owner'));
  check('read: draft+admin', canReadSnapshot('draft', 'admin'));
  check('read: hidden+anon refused', !canReadSnapshot('hidden', 'anon'));
  check('read: hidden+owner', canReadSnapshot('hidden', 'owner'));
  check('read: hidden+admin', canReadSnapshot('hidden', 'admin'));

  check('entry: unveiled+anon counts', canCountEntry('unveiled', 'anon'));
  check('entry: hidden+anon counts', canCountEntry('hidden', 'anon'));
  check('entry: draft+anon refused', !canCountEntry('draft', 'anon'));
  check('entry: draft+owner counts', canCountEntry('draft', 'owner'));

  check('refusal: hidden → gone', refusalFor('hidden') === 'gone');
  check('refusal: draft → missing', refusalFor('draft') === 'missing');
  check('refusal: unveiled → missing (unused)', refusalFor('unveiled') === 'missing');
}

// ── caller roles ─────────────────────────────────────────────
{
  check('role: admin wins', roleFor('acc1', 'acc2', true) === 'admin');
  check('role: matching account → owner', roleFor('acc1', 'acc1', false) === 'owner');
  check('role: other account → anon', roleFor('acc1', 'acc2', false) === 'anon');
  check('role: no account → anon', roleFor(null, 'acc1', false) === 'anon');
  check('role: admin without account', roleFor(null, 'acc1', true) === 'admin');
}

// ── rate-limit window math ───────────────────────────────────
{
  const w = ENTRY_IP_WINDOW_MS;
  check('rate: windowStart floors', rateWindowStart(w * 3 + 7, w) === w * 3);
  check('rate: same window shares counter', rateWindowStart(100, w) === rateWindowStart(w - 1, w));
  check('rate: not limited at limit', !rateLimited(ENTRY_IP_LIMIT, ENTRY_IP_LIMIT));
  check('rate: limited past limit', rateLimited(ENTRY_IP_LIMIT + 1, ENTRY_IP_LIMIT));
  check('rate: first hit never limited', !rateLimited(1, ENTRY_IP_LIMIT));
}

// ── client IP ────────────────────────────────────────────────
{
  const h = (o: Record<string, string>) => new Request('https://x/', { headers: o });
  check('ip: cf-connecting-ip wins', clientIp(h({ 'cf-connecting-ip': '1.2.3.4', 'x-forwarded-for': '9.9.9.9' })) === '1.2.3.4');
  check('ip: xff fallback first hop', clientIp(h({ 'x-forwarded-for': '5.6.7.8, 10.0.0.1' })) === '5.6.7.8');
  check('ip: none → unknown', clientIp(h({})) === 'unknown');
  check('ip: whitespace cf → xff', clientIp(h({ 'cf-connecting-ip': ' ', 'x-forwarded-for': '2.2.2.2' })) === '2.2.2.2');
}

// ── publish visibility validation ────────────────────────────
{
  const good = {
    stateHash: 'abc123hash', title: 'T', line: 'l', creator: 'c',
    lineage: [], district: 'spaces', payloadR2Key: 'payloads/x.json',
    posterR2Key: '', ipMarksOmitted: true,
  };
  check('publish: no visibility → unveiled', (() => {
    const r = validatePublish(good); return r.ok && r.value.visibility === 'unveiled';
  })());
  check('publish: draft accepted', (() => {
    const r = validatePublish({ ...good, visibility: 'draft' }); return r.ok && r.value.visibility === 'draft';
  })());
  check('publish: unveiled accepted', validatePublish({ ...good, visibility: 'unveiled' }).ok);
  check('publish: hidden refused', !validatePublish({ ...good, visibility: 'hidden' }).ok);
  check('publish: junk visibility refused', !validatePublish({ ...good, visibility: 'secret' }).ok);
}

// ── summary ──────────────────────────────────────────────────
console.log(`\nsomeday access tests: ${pass} pass, ${fail} fail`);
if (fails.length) {
  for (const f of fails) console.log(`  FAIL  ${f}`);
  process.exit(1);
}
