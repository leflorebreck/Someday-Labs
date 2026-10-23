// ─────────────────────────────────────────────────────────────
// LOCAL API BRIDGE — the Imagine SDK over plain HTTP, for tools,
// scripts, and embedding pipelines. Node's built-in http; the real
// engine underneath, not a mock. Same canonical path the shell uses.
//
//   npx tsx scripts/api-server.mts            # → http://localhost:8799
//   PORT=9999 npx tsx scripts/api-server.mts
//
// Honest scope: single-process, unauthenticated, for local dev and
// trusted LAN only. Do not expose to the public internet — there is
// no auth, rate limiting, or multi-tenant isolation here.
// ─────────────────────────────────────────────────────────────

// minimal browser stubs so the engine boots headless (as in acceptance.ts)
const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};
(globalThis as any).document = {
  createElement: () => ({ width: 0, height: 0, getContext: () => new Proxy({}, { get: () => () => ({}) }), toDataURL: () => 'data:,stub' }),
};
(globalThis as any).window = globalThis;
if (!globalThis.fetch) globalThis.fetch = async () => new Response('{}', { status: 503 });

const { createServer } = await import('node:http');
const { createImagine } = await import('../src/sdk/index');
const { defaultSpec } = await import('../src/core/worldmodel');

const im = createImagine();
const PORT = Number(process.env.PORT ?? 8799);

const json = (res: import('node:http').ServerResponse, code: number, body: unknown) => {
  const s = JSON.stringify(body);
  res.writeHead(code, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
  res.end(s);
};
const readBody = (req: import('node:http').IncomingMessage) => new Promise<string>((res) => {
  let d = ''; req.on('data', (c) => { d += c; }); req.on('end', () => res(d));
});

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host}`);
  try {
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-methods': '*', 'access-control-allow-headers': '*' }); return void res.end(); }

    if (req.method === 'GET' && url.pathname === '/api/health')
      return json(res, 200, { ok: true, subject: im.world().subject ?? null });

    if (req.method === 'GET' && url.pathname === '/api/world')
      return json(res, 200, im.world());

    if (req.method === 'GET' && url.pathname === '/api/export')
      return json(res, 200, { name: url.searchParams.get('name') ?? 'untitled', file: JSON.parse(im.exportProject(url.searchParams.get('name') ?? 'untitled')) });

    if (req.method === 'POST' && url.pathname === '/api/say') {
      const { text } = JSON.parse(await readBody(req));
      if (typeof text !== 'string' || !text.trim()) return json(res, 400, { error: 'text required' });
      // utterances interpret async — wait for the first world change
      const before = im.world();
      im.say(text);
      const snap = await new Promise<{ changed: boolean }>((done) => {
        const t = setTimeout(() => { off(); done({ changed: false }); }, 6000);
        const off = im.subscribe((s) => {
          if (s.world !== before && s.world.stateVersion !== before.stateVersion) { clearTimeout(t); off(); done({ changed: true }); }
        });
      });
      return json(res, 200, { ...snap, subject: im.world().subject });
    }

    if (req.method === 'POST' && url.pathname === '/api/command') {
      const { text } = JSON.parse(await readBody(req));
      if (typeof text !== 'string' || !text.trim()) return json(res, 400, { error: 'text required' });
      const r = im.command(text);
      if (!r) return json(res, 404, { error: 'not a world command' });
      return json(res, 200, r);
    }

    if (req.method === 'POST' && url.pathname === '/api/apply') {
      const { ops, label } = JSON.parse(await readBody(req));
      if (!ops) return json(res, 400, { error: 'ops required' });
      return json(res, 200, im.apply(ops, label));
    }

    if (req.method === 'POST' && url.pathname === '/api/world/generate') {
      const body = JSON.parse(await readBody(req));
      const spec = body.spec ?? defaultSpec(body.label ?? 'an open world');
      const seed = typeof body.seed === 'number' ? body.seed : Math.floor(Math.random() * 1e9);
      return json(res, 200, im.apply({ kind: 'world-generate', spec, seed } as never, 'generated a world'));
    }

    if (req.method === 'POST' && url.pathname === '/api/import') {
      const text = await readBody(req);
      const id = im.importProject(text);
      if (!id) return json(res, 422, { error: 'not an Imagine export' });
      return json(res, 200, { projectId: id });
    }

    if (req.method === 'GET' && url.pathname === '/api/trace')
      return json(res, 200, im.trace());

    json(res, 404, { error: 'unknown route', routes: ['/api/health', '/api/world', '/api/say', '/api/command', '/api/apply', '/api/world/generate', '/api/import', '/api/export', '/api/trace'] });
  } catch (e) { json(res, 500, { error: String(e) }); }
}).listen(PORT, () => console.log(`imagine api → http://localhost:${PORT}  (local dev bridge — unauthenticated)`));
