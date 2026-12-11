// ─────────────────────────────────────────────────────────────
// OFFLINE TESTS — the parts of the publishing API that need no
// Cloudflare account: token sign/verify, session cookie sealing,
// slug derivation/validation, rate-limit math, payload
// validation, and OG HTML rendering.
//
//   npx tsx test.mts            (from workers/someday/)
//   npx tsx workers/someday/test.mts   (from the repo root —
//   the app's tsx runs it too)
//
// D1/R2-bound paths (routes, feed SQL, moderation writes) are
// covered separately by `wrangler dev` + miniflare once the
// account exists — noted in README.md.
// ─────────────────────────────────────────────────────────────

import {
  MAGIC_TTL_MS, SESSION_TTL_MS, createMagicToken, parseCookies,
  sealSessionCookie, sessionClearCookie, sessionSetCookie,
  unsealSessionCookie, verifyMagicToken,
} from './src/auth';
import { b64uDecode, b64uEncode, hmacSign, randomId, safeEqualHex, signToken, verifyToken } from './src/crypto';
import { embedJson, escapeHtml, renderCreationGone, renderCreationShell } from './src/og';
import { toMeta, type SnapshotRow } from './src/store';
import {
  deriveSlug, slugify, unveilCutoff, unveilLimited, unveilsRemaining,
  validSlug, clampDwell, validateEntry, validatePublish, validateReport,
} from './src/validate';
import { UNVEIL_LIMIT_PER_DAY, UNVEIL_WINDOW_MS, type SnapshotMeta } from './contract';

let pass = 0, fail = 0;
const fails: string[] = [];
function check(name: string, cond: boolean, extra = '') {
  if (cond) { pass++; } else { fail++; fails.push(name + (extra ? ` — ${extra}` : '')); }
}

const SECRET = 'test-secret-do-not-ship';
const NOW = 1_750_000_000_000; // fixed clock for determinism

// ── base64url ────────────────────────────────────────────────
{
  const data = new Uint8Array([0, 1, 2, 250, 251, 255, 66, 10]);
  const enc = b64uEncode(data);
  check('b64u: no +/= chars', !/[+/=]/.test(enc));
  check('b64u: roundtrip', b64uDecode(enc).every((b, i) => b === data[i]) && b64uDecode(enc).length === data.length);
}

// ── token sign / verify ──────────────────────────────────────
{
  const tok = await signToken({ purpose: 'magic', email: 'a@b.c', exp: NOW + 1000, n: 'x' }, SECRET);
  const ok = await verifyToken<{ email: string }>(tok, 'magic', SECRET, NOW);
  check('token: roundtrip verifies', ok?.email === 'a@b.c');

  check('token: wrong purpose rejected', (await verifyToken(tok, 'session', SECRET, NOW)) === null);
  check('token: wrong secret rejected', (await verifyToken(tok, 'magic', 'other-secret', NOW)) === null);
  check('token: tampered body rejected',
    (await verifyToken(tok.slice(0, -2) + 'xx', 'magic', SECRET, NOW)) === null);
  // tamper the payload half, keep signature
  const sig = tok.split('.')[1];
  const fake = b64uEncode(new TextEncoder().encode(JSON.stringify({ purpose: 'magic', email: 'evil@x.y', exp: NOW + 99999 })));
  check('token: forged payload rejected', (await verifyToken(`${fake}.${sig}`, 'magic', SECRET, NOW)) === null);
  check('token: expired rejected', (await verifyToken(tok, 'magic', SECRET, NOW + 2000)) === null);
  check('token: boundary — exp == now rejected', (await verifyToken(tok, 'magic', SECRET, NOW + 1000)) === null);
  check('token: garbage rejected', (await verifyToken('not.a.token', 'magic', SECRET, NOW)) === null);
  check('token: empty rejected', (await verifyToken('', 'magic', SECRET, NOW)) === null);
}

// ── hmac + safeEqualHex ─────────────────────────────────────
{
  const a = await hmacSign(SECRET, 'data');
  const b = await hmacSign(SECRET, 'data');
  const c = await hmacSign(SECRET, 'data2');
  check('hmac: deterministic', a === b);
  check('hmac: input-sensitive', a !== c);
  check('safeEqualHex: equal', safeEqualHex(a, b));
  check('safeEqualHex: unequal', !safeEqualHex(a, c));
  check('safeEqualHex: length mismatch', !safeEqualHex(a, a.slice(2)));
  check('safeEqualHex: empty', !safeEqualHex('', ''));
}

// ── magic link tokens ────────────────────────────────────────
{
  const tok = await createMagicToken('User@Example.COM', SECRET, NOW);
  const v = await verifyMagicToken(tok, SECRET, NOW);
  check('magic: verifies', v?.email === 'user@example.com', 'lowercased');
  check('magic: expires after TTL', (await verifyMagicToken(tok, SECRET, NOW + MAGIC_TTL_MS)) === null);
  check('magic: still valid inside TTL', (await verifyMagicToken(tok, SECRET, NOW + MAGIC_TTL_MS - 1)) !== null);
  check('magic: wrong secret rejected', (await verifyMagicToken(tok, 'nope', NOW)) === null);
  check('magic: not a session token', (await verifyToken(tok, 'session', SECRET, NOW)) === null);
  check('magic: bad-email payload rejected',
    (await verifyMagicToken(await signToken({ purpose: 'magic', email: 'nope', exp: NOW + 1000 }, SECRET), SECRET, NOW)) === null);
}

// ── session cookies ──────────────────────────────────────────
{
  const id = randomId(24);
  const sealed = await sealSessionCookie(id, SECRET);
  check('session: seal roundtrip', (await unsealSessionCookie(sealed, SECRET)) === id);
  check('session: wrong secret', (await unsealSessionCookie(sealed, 'other')) === null);
  check('session: tampered id', (await unsealSessionCookie('x' + sealed.slice(1), SECRET)) === null);
  check('session: no dot', (await unsealSessionCookie('nodot', SECRET)) === null);

  const set = sessionSetCookie(sealed, Math.floor(SESSION_TTL_MS / 1000));
  check('cookie: httpOnly', set.includes('HttpOnly'));
  check('cookie: secure', set.includes('Secure'));
  check('cookie: samesite lax', set.includes('SameSite=Lax'));
  check('cookie: path root', set.includes('Path=/'));
  check('cookie: max-age', set.includes('Max-Age=2592000'));
  check('cookie: clear expires', sessionClearCookie().includes('Max-Age=0'));

  const parsed = parseCookies(`a=1; someday_session=${sealed}; b=2`);
  check('cookie: parse finds session', parsed['someday_session'] === sealed);
  check('cookie: parse empty', Object.keys(parseCookies(null)).length === 0);
}

// ── slugs ────────────────────────────────────────────────────
{
  check('slug: valid simple', validSlug('a-cafe-above-the-clouds'));
  check('slug: valid min', validSlug('a'));
  check('slug: uppercase rejected', !validSlug('ABC'));
  check('slug: leading dash rejected', !validSlug('-abc'));
  check('slug: trailing dash rejected', !validSlug('abc-'));
  check('slug: space rejected', !validSlug('a b'));
  check('slug: underscore rejected', !validSlug('a_b'));
  check('slug: 65 chars rejected', !validSlug('a'.repeat(65)));
  check('slug: 64 chars ok', validSlug('a'.repeat(64)));
  check('slug: non-string rejected', !validSlug(42));

  check('slugify: basic', slugify('A Café Above The Clouds!') === 'a-cafe-above-the-clouds');
  check('slugify: empty → untitled', slugify('!!!') === 'untitled');
  check('slugify: trims dashes', slugify('--x--') === 'x');
  check('slugify: truncates', slugify('a'.repeat(100)).length <= 56);
  check('slugify: valid output', validSlug(slugify('Some Random Title 123')));

  const d = deriveSlug('My Thing', 'Ab_3X');
  check('deriveSlug: shape', d.startsWith('my-thing-'), d);
  check('deriveSlug: valid', validSlug(d), d);
}

// ── rate-limit math ──────────────────────────────────────────
{
  check('rate: cutoff is 24h', unveilCutoff(NOW) === NOW - UNVEIL_WINDOW_MS);
  check('rate: not limited below', !unveilLimited(UNVEIL_LIMIT_PER_DAY - 1));
  check('rate: limited at limit', unveilLimited(UNVEIL_LIMIT_PER_DAY));
  check('rate: limited above', unveilLimited(UNVEIL_LIMIT_PER_DAY + 5));
  check('rate: remaining', unveilsRemaining(7) === UNVEIL_LIMIT_PER_DAY - 7);
  check('rate: remaining floors at 0', unveilsRemaining(99) === 0);
}

// ── publish validation ───────────────────────────────────────
{
  const good = {
    stateHash: 'abc123hash', title: 'A café', line: 'black floors, red walls',
    creator: 'breck', lineage: ['parent-slug'], district: 'spaces',
    payloadR2Key: 'payloads/xyz.json', posterR2Key: 'posters/xyz.png',
    ipMarksOmitted: true,
  };
  const v = validatePublish(good);
  check('publish: valid accepted', v.ok);
  check('publish: keeps casing', v.ok && v.value.title === 'A café');

  check('publish: marks omitted required', !validatePublish({ ...good, ipMarksOmitted: false }).ok);
  check('publish: marks absent rejected', !validatePublish({ ...good, ipMarksOmitted: undefined }).ok);
  check('publish: marks reason labeled', (() => {
    const r = validatePublish({ ...good, ipMarksOmitted: false });
    return !r.ok && r.error.startsWith('ip-marks');
  })());
  check('publish: missing title', !validatePublish({ ...good, title: '' }).ok);
  check('publish: long title', !validatePublish({ ...good, title: 'x'.repeat(141) }).ok);
  check('publish: bad stateHash', !validatePublish({ ...good, stateHash: 'not a hash!' }).ok);
  check('publish: bad slug', !validatePublish({ ...good, slug: 'BAD SLUG' }).ok);
  check('publish: good slug', validatePublish({ ...good, slug: 'my-slug-1' }).ok);
  check('publish: bad parent', !validatePublish({ ...good, parentSlug: 'NO' }).ok);
  check('publish: lineage must be slugs', !validatePublish({ ...good, lineage: ['ok-slug', 'NO'] }).ok);
  check('publish: lineage must be array', !validatePublish({ ...good, lineage: 'nope' }).ok);
  check('publish: bad district', !validatePublish({ ...good, district: 'Not A District' }).ok);
  check('publish: path traversal key', !validatePublish({ ...good, payloadR2Key: '../etc/passwd' }).ok);
  check('publish: non-object', !validatePublish('hi').ok);
  check('publish: null', !validatePublish(null).ok);
}

// ── entries / reports ────────────────────────────────────────
{
  check('dwell: clamps low', clampDwell(-50) === 0);
  check('dwell: clamps high', clampDwell(9_999_999_999) === 3_600_000);
  check('dwell: rounds', clampDwell(12.7) === 13);
  check('dwell: junk → 0', clampDwell('abc') === 0);

  check('entry: valid', validateEntry({ visitorHash: 'abcdef123456', slug: 'a-slug', dwellMs: 100 }).ok);
  check('entry: dwell clamped in validation',
    (() => { const r = validateEntry({ visitorHash: 'abcdef123456', slug: 'a-slug', dwellMs: -5 }); return r.ok && r.value.dwellMs === 0; })());
  check('entry: bad hash', !validateEntry({ visitorHash: 'UPPER', slug: 'a-slug' }).ok);
  check('entry: bad slug', !validateEntry({ visitorHash: 'abcdef123456', slug: 'NO' }).ok);

  check('report: valid', validateReport({ slug: 'a-slug', reason: 'spam', visitorHash: 'abcdef123456' }).ok);
  check('report: no reason ok', validateReport({ slug: 'a-slug' }).ok);
  check('report: long reason rejected', !validateReport({ slug: 'a-slug', reason: 'x'.repeat(501) }).ok);
  check('report: bad slug', !validateReport({ slug: 'NO' }).ok);
}

// ── OG shell rendering ───────────────────────────────────────
{
  const row: SnapshotRow = {
    slug: 'a-cafe-9f3k', account_id: 'acc1', state_hash: 'hash123',
    title: 'A café <script>alert(1)</script>', line: 'black "floors" & <red> walls',
    creator: 'breck', parent_slug: null, lineage: '["root-slug"]',
    district: 'spaces', payload_r2_key: 'payloads/x.json', poster_r2_key: 'posters/x.png',
    ip_marks_omit: 1, hidden: 0, hidden_reason: null,
    created_at: NOW, entry_count: 3, dwell_ms_total: 42000,
  };
  const meta: SnapshotMeta = toMeta(row, (k) => `https://someday.example.com/api/objects/${k}`);
  check('toMeta: urls absolute', meta.payloadUrl.startsWith('https://'));
  check('toMeta: lineage parsed', meta.lineage.length === 1 && meta.lineage[0] === 'root-slug');
  check('toMeta: counters', meta.entryCount === 3 && meta.dwellMsTotal === 42000);
  check('toMeta: corrupt lineage safe',
    toMeta({ ...row, lineage: '{bad json' }, (k) => k).lineage.length === 0);

  const shell = renderCreationShell({
    meta, origin: 'https://someday.example.com',
    spaEntry: '/assets/index.js', posterUrl: meta.posterUrl,
  });
  check('og: title tag', shell.includes('og:title'));
  check('og: description', shell.includes('og:description'));
  check('og: image is poster', shell.includes(`og:image" content="${meta.posterUrl}`));
  check('og: url canonical', shell.includes('/c/a-cafe-9f3k'));
  check('twitter: summary_large_image', shell.includes('summary_large_image'));
  check('shell: SPA boot script', shell.includes('/assets/index.js'));
  check('shell: meta json embedded', shell.includes('someday-snapshot-meta'));
  check('shell: boot json global', shell.includes('__SOMEDAY_CREATION__'));
  check('shell: title escaped', !shell.includes('<script>alert(1)</script>'),
    'raw injected script must not appear');
  check('shell: line escaped', shell.includes('&lt;red&gt;'));
  check('escapeHtml: quotes', escapeHtml(`a"b'c`) === 'a&quot;b&#39;c');
  check('embedJson: closes script safely', embedJson({ x: '</script>' }).includes('\\u003c/script>'));

  const gone = renderCreationGone({ slug: 'a-cafe-9f3k', origin: 'https://x' });
  check('gone: noindex', gone.includes('noindex'));
}

// ── summary ──────────────────────────────────────────────────
console.log(`\nsomeday worker offline tests: ${pass} pass, ${fail} fail`);
if (fails.length) {
  for (const f of fails) console.log(`  FAIL  ${f}`);
  process.exit(1);
}
