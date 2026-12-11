// ─────────────────────────────────────────────────────────────
// SOMEDAY PUBLISHING API — the worker behind /c/* and /api/*.
// Implements the wire protocol in contract.ts. Routes the Pages
// SPA doesn't own come here; the SPA itself is static assets.
//
// Auth model: magic link → signed session cookie (see auth.ts).
// Admin model: bearer token in env.ADMIN_TOKEN — if the secret
// isn't set, admin routes answer 503 'admin-disabled' rather
// than failing open.
// ─────────────────────────────────────────────────────────────

import {
  MAX_PAYLOAD_BYTES, MAX_POSTER_BYTES,
  type AccountInfo, type AdminResolveInput, type ApiError,
  type PublishResult,
} from '../contract';
import {
  SESSION_COOKIE, SESSION_TTL_MS, createMagicToken, parseCookies,
  sealSessionCookie, sessionClearCookie, sessionSetCookie,
  unsealSessionCookie, verifyMagicToken, EMAIL_RE,
} from './auth';
import { randomId } from './crypto';
import { mailerFor } from './email';
import { renderCreationGone, renderCreationNotFound, renderCreationShell } from './og';
import {
  accountInfo, addReport, countUnveils, createSession, insertSnapshot,
  listFeed, listReports, liveSession, recordEntry, resolveReport,
  revokeSession, snapshotBySlug, toMeta, upsertAccount,
} from './store';
import { Presence } from './presence';
import {
  deriveSlug, unveilCutoff, unveilLimited,
  validSlug, validateEntry, validatePublish, validateReport,
} from './validate';

export { Presence };

// ── env ──────────────────────────────────────────────────────

export interface Env {
  DB: D1Database;
  SNAPSHOTS: R2Bucket;
  PRESENCE: DurableObjectNamespace;
  /** HMAC key for magic tokens + session cookies. Secret. */
  AUTH_SECRET?: string;
  /** Bearer token for /api/admin/*. Secret; unset → disabled. */
  ADMIN_TOKEN?: string;
  /** 'log' (default) prints magic links; a provider name later. */
  EMAIL_MODE?: string;
  /** Public origin — links and og:urls. Falls back to the
      request origin when unset (dev does the right thing). */
  BASE_URL?: string;
  /** Pages-hosted SPA bundle path booted by /c/:slug. */
  SPA_ENTRY?: string;
  /** '1' → POST /api/auth/magic returns the link in the body.
      Dev only; never set in production. */
  DEV_AUTH_LINK?: string;
}

// ── response helpers ─────────────────────────────────────────

const JSON_H = { 'content-type': 'application/json; charset=utf-8' };
const HTML_H = { 'content-type': 'text/html; charset=utf-8' };

const json = (v: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(v), { status, headers: { ...JSON_H, ...headers } });

const err = (status: number, error: string, reason?: string) =>
  json({ error, reason } satisfies ApiError, status);

const html = (body: string, status = 200) =>
  new Response(body, { status, headers: HTML_H });

function originOf(req: Request, env: Env): string {
  return env.BASE_URL ?? new URL(req.url).origin;
}

function objectUrl(origin: string, key: string): string {
  return `${origin}/api/objects/${key}`;
}

// ── session resolution ───────────────────────────────────────

async function currentAccount(req: Request, env: Env): Promise<AccountInfo | null> {
  if (!env.AUTH_SECRET) return null;
  const raw = parseCookies(req.headers.get('Cookie'))[SESSION_COOKIE];
  if (!raw) return null;
  const id = await unsealSessionCookie(raw, env.AUTH_SECRET);
  if (!id) return null;
  const live = await liveSession(env.DB, id, Date.now());
  return live ? accountInfo(live.account) : null;
}

function adminOk(req: Request, env: Env): 'ok' | 'disabled' | 'denied' {
  if (!env.ADMIN_TOKEN) return 'disabled';
  const tok = req.headers.get('Authorization') ?? '';
  return tok === `Bearer ${env.ADMIN_TOKEN}` ? 'ok' : 'denied';
}

// ── route handlers ───────────────────────────────────────────

async function handleCreationShell(req: Request, env: Env, slug: string): Promise<Response> {
  const origin = originOf(req, env);
  if (!validSlug(slug)) return html(renderCreationNotFound({ origin }), 404);
  const row = await snapshotBySlug(env.DB, slug);
  if (!row) return html(renderCreationNotFound({ origin }), 404);
  if (row.hidden) return html(renderCreationGone({ slug, origin }), 410);
  const meta = toMeta(row, (k) => objectUrl(origin, k));
  return html(renderCreationShell({
    meta,
    origin,
    posterUrl: meta.posterUrl,
    spaEntry: env.SPA_ENTRY ?? '/assets/index.js',
  }));
}

async function handlePublish(req: Request, env: Env): Promise<Response> {
  const account = await currentAccount(req, env);
  if (!account) return err(401, 'sign in to unveil', 'auth');

  let body: unknown;
  try { body = await req.json(); } catch { return err(400, 'json body required'); }
  const v = validatePublish(body);
  if (!v.ok) return err(422, v.error, v.error.startsWith('ip-marks') ? 'ip-marks' : 'invalid');

  const now = Date.now();
  const used = await countUnveils(env.DB, account.id, unveilCutoff(now));
  if (unveilLimited(used)) {
    return err(429, `unveil limit reached (${used} in 24 h)`, 'rate-limited');
  }

  // Slug: caller-supplied or derived. Derived slugs retry with a
  // fresh suffix on a UNIQUE collision. A caller-supplied slug is
  // deterministic (content hash → base36 on the app side), so a
  // collision splits honestly: same stateHash = idempotent
  // re-unveil (the snapshot already IS this content); different
  // hash = the slug is taken → 409.
  const callerSlug = v.value.slug;
  for (let attempt = 0; attempt < 4; attempt++) {
    const slug = callerSlug ?? deriveSlug(v.value.title, randomId(4));
    try {
      await insertSnapshot(env.DB, v.value, slug, account.id, now);
      const url = `${originOf(req, env)}/c/${slug}`;
      return json({ slug, url } satisfies PublishResult, 201);
    } catch (e) {
      const unique = String(e).includes('UNIQUE');
      if (!unique) throw e;
      if (callerSlug) {
        const existing = await snapshotBySlug(env.DB, slug);
        if (existing && existing.state_hash === v.value.stateHash) {
          return json({ slug, url: `${originOf(req, env)}/c/${slug}` } satisfies PublishResult, 200);
        }
        return err(409, 'slug already taken', 'conflict');
      }
    }
  }
  return err(500, 'could not allocate slug', 'conflict');
}

async function handleGetSnapshot(req: Request, env: Env, slug: string): Promise<Response> {
  const origin = originOf(req, env);
  const row = await snapshotBySlug(env.DB, slug);
  if (!row) return err(404, 'not found', 'missing');
  if (row.hidden) return err(410, 'removed', 'hidden');
  return json(toMeta(row, (k) => objectUrl(origin, k)));
}

async function handleFeed(req: Request, env: Env, url: URL): Promise<Response> {
  const origin = originOf(req, env);
  const rows = await listFeed(env.DB, {
    district: url.searchParams.get('district') ?? undefined,
    fresh: url.searchParams.get('new') === '1',
    limit: url.searchParams.has('limit') ? Number(url.searchParams.get('limit')) : undefined,
  });
  // bare array — ShareStore.feed() consumes SnapshotMeta[]
  return json(rows.map((r) => toMeta(r, (k) => objectUrl(origin, k))));
}

async function handleUpload(req: Request, env: Env, kind: string): Promise<Response> {
  const account = await currentAccount(req, env);
  if (!account) return err(401, 'sign in to upload', 'auth');
  if (kind !== 'payload' && kind !== 'poster') return err(404, 'unknown upload kind', 'invalid');
  const max = kind === 'payload' ? MAX_PAYLOAD_BYTES : MAX_POSTER_BYTES;
  const len = Number(req.headers.get('content-length') ?? 0);
  if (len > max) return err(413, `${kind} exceeds ${max} bytes`, 'too-large');
  if (!req.body) return err(400, 'request body required', 'invalid');
  const contentType = req.headers.get('content-type')
    ?? (kind === 'poster' ? 'image/png' : 'application/json');
  const key = `${kind}s/${randomId(16)}${kind === 'poster' ? '.png' : '.json'}`;
  await env.SNAPSHOTS.put(key, req.body as ReadableStream, { httpMetadata: { contentType } });
  return json({ key }, 201);
}

async function handleObject(_req: Request, env: Env, key: string): Promise<Response> {
  if (key.includes('..')) return err(400, 'bad key', 'invalid');
  const obj = await env.SNAPSHOTS.get(key);
  if (!obj) return err(404, 'not found', 'missing');
  return new Response(obj.body, {
    headers: {
      'content-type': obj.httpMetadata?.contentType ?? 'application/octet-stream',
      'cache-control': 'public, max-age=31536000, immutable',
    },
  });
}

async function handleEntry(req: Request, env: Env): Promise<Response> {
  let body: unknown;
  try { body = await req.json(); } catch { return err(400, 'json body required'); }
  const v = validateEntry(body);
  if (!v.ok) return err(422, v.error, 'invalid');
  const row = await snapshotBySlug(env.DB, v.value.slug);
  if (!row) return err(404, 'not found', 'missing');
  if (row.hidden) return err(410, 'removed', 'hidden');
  await recordEntry(env.DB, v.value, Date.now());
  return json({ ok: true }, 201);
}

async function handleReport(req: Request, env: Env): Promise<Response> {
  let body: unknown;
  try { body = await req.json(); } catch { return err(400, 'json body required'); }
  const v = validateReport(body);
  if (!v.ok) return err(422, v.error, 'invalid');
  const row = await snapshotBySlug(env.DB, v.value.slug);
  if (!row) return err(404, 'not found', 'missing');
  const id = await addReport(env.DB, v.value, Date.now());
  return json({ ok: true, reportId: id }, 201);
}

async function handleAdminReports(req: Request, env: Env): Promise<Response> {
  const gate = adminOk(req, env);
  if (gate === 'disabled') return err(503, 'admin token not configured', 'admin-disabled');
  if (gate === 'denied') return err(401, 'unauthorized', 'auth');

  if (req.method === 'GET') {
    return json({ reports: await listReports(env.DB, 'open') });
  }
  // POST — resolve
  let body: unknown;
  try { body = await req.json(); } catch { return err(400, 'json body required'); }
  const b = body as Partial<AdminResolveInput>;
  if (typeof b.reportId !== 'string' || !b.reportId) return err(422, 'reportId required', 'invalid');
  if (b.action !== 'hide' && b.action !== 'restore' && b.action !== 'dismiss') {
    return err(422, "action must be 'hide' | 'restore' | 'dismiss'", 'invalid');
  }
  const r = await resolveReport(env.DB, b.reportId, b.action, Date.now());
  return r === 'ok' ? json({ ok: true }) : err(404, 'report not found', 'missing');
}

// ── auth routes ──────────────────────────────────────────────

async function handleMagic(req: Request, env: Env): Promise<Response> {
  if (!env.AUTH_SECRET) return err(503, 'auth not configured', 'auth-disabled');
  const mailer = mailerFor(env);
  if (!mailer) return err(503, 'email provider not configured', 'email-disabled');

  let body: unknown;
  try { body = await req.json(); } catch { return err(400, 'json body required'); }
  const email = (body as Record<string, unknown>)?.email;
  if (typeof email !== 'string' || !EMAIL_RE.test(email)) return err(422, 'valid email required', 'invalid');

  const token = await createMagicToken(email, env.AUTH_SECRET);
  const link = `${originOf(req, env)}/api/auth/verify?token=${encodeURIComponent(token)}`;
  await mailer.sendMagicLink(email.toLowerCase(), link);

  // Dev convenience: DEV_AUTH_LINK=1 returns the link in the
  // response so local flows work without reading logs. Never
  // enabled in production — documented in README.
  if (env.DEV_AUTH_LINK === '1') return json({ sent: true, mode: mailer.mode, devLink: link });
  return json({ sent: true, mode: mailer.mode });
}

async function handleVerify(req: Request, env: Env, url: URL): Promise<Response> {
  if (!env.AUTH_SECRET) return err(503, 'auth not configured', 'auth-disabled');
  const token = url.searchParams.get('token') ?? '';
  const v = await verifyMagicToken(token, env.AUTH_SECRET);
  if (!v) return err(401, 'link expired or invalid', 'auth');

  const now = Date.now();
  const account = await upsertAccount(env.DB, v.email, now);
  const session = await createSession(env.DB, account.id, now, SESSION_TTL_MS);
  const sealed = await sealSessionCookie(session.id, env.AUTH_SECRET);
  const cookie = sessionSetCookie(sealed, Math.floor(SESSION_TTL_MS / 1000));

  // JSON callers get the account; browser link clicks get a
  // redirect home. `?json=1` forces JSON for the API client.
  if (url.searchParams.get('json') === '1' || (req.headers.get('Accept') ?? '').includes('application/json')) {
    return json({ account: accountInfo(account) }, 200, { 'set-cookie': cookie });
  }
  return new Response(null, {
    status: 302,
    headers: { location: '/', 'set-cookie': cookie },
  });
}

async function handleSession(req: Request, env: Env): Promise<Response> {
  // bare AccountInfo | null — ShareStore.session() shape
  const account = await currentAccount(req, env);
  return json(account);
}

async function handleSignout(req: Request, env: Env): Promise<Response> {
  if (env.AUTH_SECRET) {
    const raw = parseCookies(req.headers.get('Cookie'))[SESSION_COOKIE];
    if (raw) {
      const id = await unsealSessionCookie(raw, env.AUTH_SECRET);
      if (id) await revokeSession(env.DB, id, Date.now());
    }
  }
  return json({ ok: true }, 200, { 'set-cookie': sessionClearCookie() });
}

// ── router ───────────────────────────────────────────────────

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const { pathname } = url;
    const m = req.method;

    try {
      // creation shell
      const c = pathname.match(/^\/c\/([a-z0-9-]+)\/?$/);
      if (c && m === 'GET') return await handleCreationShell(req, env, c[1]);

      // auth
      if (pathname === '/api/auth/magic' && m === 'POST') return await handleMagic(req, env);
      if (pathname === '/api/auth/verify' && m === 'GET') return await handleVerify(req, env, url);
      if (pathname === '/api/auth/session' && m === 'GET') return await handleSession(req, env);
      if (pathname === '/api/auth/signout' && m === 'POST') return await handleSignout(req, env);

      // snapshots
      if (pathname === '/api/snapshots' && m === 'POST') return await handlePublish(req, env);
      if (pathname === '/api/snapshots' && m === 'GET') return await handleFeed(req, env, url);
      const snap = pathname.match(/^\/api\/snapshots\/([a-z0-9-]+)\/?$/);
      if (snap && m === 'GET') return await handleGetSnapshot(req, env, snap[1]);

      // blobs
      const up = pathname.match(/^\/api\/uploads\/([a-z]+)\/?$/);
      if (up && m === 'PUT') return await handleUpload(req, env, up[1]);
      const obj = pathname.match(/^\/api\/objects\/(.+)$/);
      if (obj && m === 'GET') return await handleObject(req, env, obj[1]);

      // entries / reports
      if (pathname === '/api/entries' && m === 'POST') return await handleEntry(req, env);
      if (pathname === '/api/reports' && m === 'POST') return await handleReport(req, env);

      // admin
      if (pathname === '/api/admin/reports' && (m === 'GET' || m === 'POST')) {
        return await handleAdminReports(req, env);
      }

      // presence — one DO per slug, hibernating between messages
      const pr = pathname.match(/^\/api\/presence\/([a-z0-9-]+)\/?$/);
      if (pr && m === 'GET') {
        // Binding may be absent on the free plan (DOs need Paid) —
        // say so honestly rather than throwing through the catch.
        if (!env.PRESENCE) return err(503, 'presence not configured', 'presence-disabled');
        const id = env.PRESENCE.idFromName(pr[1]);
        return await env.PRESENCE.get(id).fetch(req);
      }

      if (pathname === '/api/health' && m === 'GET') return json({ ok: true, service: 'someday' });

      return err(404, 'not found', 'missing');
    } catch (e) {
      // Honest failure: 500 with a reason, never a hang. The
      // exception itself is logged by the runtime (wrangler tail
      // / observability) — the client gets the envelope.
      console.error('[someday] unhandled', e);
      return err(500, 'internal error', 'internal');
    }
  },
};
