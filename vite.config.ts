import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { writeFileSync } from 'node:fs'
import { ASSEMBLY_INSTRUCTION, PROPOSE_INSTRUCTION, parseAssembly } from './src/core/assembly.ts'
import { llmConfig, llmText, type LlmResult } from './src/generation/llm.ts'
import { TWIN_INSTRUCTION, validateTwin } from './src/idea/twinSchema.ts'
import { createCinematicHandlers } from './src/generation/cinematic-server.ts'
import { groundResponse } from './src/generation/grounding-server.ts'
import { createPayHandlers } from './src/realize/pay-server.ts'

// ─────────────────────────────────────────────────────────────
// IMAGINATION PROXY — keeps the image credential server-side.
//
//   browser → POST /api/imagine/represent → Gemini image API
//
// The key lives in GEMINI_API_KEY (or GOOGLE_API_KEY) in the
// server environment or a .env file — it is never bundled, never
// sent to the page, and never appears in any image URL.
// Model: IMAGINE_GEMINI_MODEL, default gemini-3.1-flash-image
// ("Nano Banana 2" — instruction-based image editing with
// reference input and multi-turn consistency).
// ─────────────────────────────────────────────────────────────

const DEFAULT_MODEL = 'gemini-3.1-flash-image'

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = ''
    req.on('data', (c) => { data += c; if (data.length > 24e6) req.destroy() })
    req.on('end', () => resolve(data))
    req.on('error', reject)
  })
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json')
  res.end(JSON.stringify(body))
}

// The Gemini generateContent contract: text parts + optional
// inline image parts → image bytes in candidates. Reference-aware
// editing is native — the same image in, an instruction out.
function geminiBody(prompt: string, reference?: { data: string; mimeType: string }, aspect = '16:9') {
  const parts: unknown[] = [{ text: prompt }]
  if (reference) parts.push({ inline_data: { mime_type: reference.mimeType, data: reference.data } })
  return {
    contents: [{ role: 'user', parts }],
    generationConfig: {
      responseModalities: ['TEXT', 'IMAGE'],
      imageConfig: { aspectRatio: aspect },
    },
  }
}

function imagineProxy(env: Record<string, string>): Plugin {
  const key = () => env.IMAGINE_IMAGE_KEY || process.env.IMAGINE_IMAGE_KEY
    || env.GEMINI_API_KEY || env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || ''
  const model = () => env.IMAGINE_GEMINI_MODEL || process.env.IMAGINE_GEMINI_MODEL || DEFAULT_MODEL

  const status = (_req: IncomingMessage, res: ServerResponse) => {
    const configured = !!key()
    send(res, configured ? 200 : 503, configured ? { configured: true, model: model() } : { configured: false, needs: 'GEMINI_API_KEY' })
  }

  const represent = async (req: IncomingMessage, res: ServerResponse) => {
    if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' })
    if (!key()) return send(res, 503, { error: 'no image credential configured — set GEMINI_API_KEY on the server' })
    let body: { prompt?: string; reference?: string; width?: number; height?: number }
    try { body = JSON.parse(await readBody(req)) } catch { return send(res, 400, { error: 'invalid request' }) }
    if (!body.prompt || typeof body.prompt !== 'string') return send(res, 400, { error: 'prompt required' })

    // reference arrives as a data URL — split into mime + base64
    let ref: { data: string; mimeType: string } | undefined
    if (typeof body.reference === 'string') {
      const m = body.reference.match(/^data:(image\/[a-z0-9.+-]+);base64,(.+)$/is)
      if (m) ref = { mimeType: m[1], data: m[2] }
    }
    const aspect = body.width && body.height && body.width <= body.height ? '1:1' : '16:9'

    try {
      const upstream = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model()}:generateContent`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': key() },
          body: JSON.stringify(geminiBody(body.prompt, ref, aspect)),
          signal: AbortSignal.timeout(60000),
        },
      )
      if (!upstream.ok) {
        // pass the provider's own words through — "quota: free
        // tier limit 0" is far more useful than a bare 429. Never
        // echo the credential if upstream somehow reflects it.
        const raw = await upstream.text().catch(() => '')
        const detail = (raw.match(/"message"\s*:\s*"([^"]{5,400})/)?.[1] ?? `HTTP ${upstream.status}`)
          .replace(key(), '[redacted]')
        return send(res, upstream.status, { error: detail })
      }
      const json = await upstream.json() as { candidates?: { content?: { parts?: { inlineData?: { mimeType?: string; data?: string }; inline_data?: { mime_type?: string; data?: string } }[] } }[] }
      const parts = json.candidates?.[0]?.content?.parts ?? []
      const image = parts.find((p) => p.inlineData?.data || p.inline_data?.data)
      const mime = image?.inlineData?.mimeType ?? image?.inline_data?.mime_type ?? 'image/png'
      const data = image?.inlineData?.data ?? image?.inline_data?.data
      if (!data) return send(res, 502, { error: 'image service returned no image' })
      send(res, 200, { image: `data:${mime};base64,${data}` })
    } catch (e) {
      send(res, 502, { error: `image service unreachable — ${(e as Error).message}` })
    }
  }

  const assemblyCache = new Map<string, unknown>()
  let assemblyCalls = 0
  const assemble = async (req: IncomingMessage, res: ServerResponse) => {
    if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' })
    if (!key()) return send(res, 503, { error: 'Product interpretation is not connected' })
    let idea: string
    try {
      const body = JSON.parse(await readBody(req))
      if (typeof body.idea !== 'string' || body.idea.length > 2000) return send(res, 400, { error: 'invalid idea' })
      idea = body.idea.trim().toLowerCase()
    } catch { return send(res, 400, { error: 'invalid request' }) }
    if (assemblyCache.has(idea)) return send(res, 200, assemblyCache.get(idea))
    if (assemblyCalls >= 30) return send(res, 429, { error: 'Session product interpretation budget reached' })
    assemblyCalls++
    let upstream: Response | null = null
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent', {
          method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key() },
          body: JSON.stringify({ systemInstruction: { parts: [{ text: ASSEMBLY_INSTRUCTION }] }, contents: [{ role: 'user', parts: [{ text: idea }] }],
            generationConfig: { responseMimeType: 'application/json', temperature: 0.35, maxOutputTokens: 16000 } }),
          signal: AbortSignal.timeout(60000),
        })
        if (res.ok || (res.status < 500 && res.status !== 429) || attempt === 2) { upstream = res; break }
        console.error(`[assemble] upstream HTTP ${res.status} — retrying`)
      } catch (e) {
        if (attempt === 2) throw e
        console.error(`[assemble] ${(e as Error).message} — retrying`)
      }
      await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)))
    }
    if (!upstream) throw new Error('unreachable')
    if (!upstream.ok) { console.error(`[assemble] upstream final HTTP ${upstream.status}`); return send(res, upstream.status, { error: 'Product interpretation provider unavailable' }) }
    const data = await upstream.json() as { candidates?: { content?: { parts?: { text?: string }[] } }[]; finishReason?: string }
    let components
    try { components = parseAssembly(JSON.parse(data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '')) } catch { components = null }
    if (!components) {
      const raw = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? ''
      writeFileSync('/tmp/assemble-fail.json', raw)
      console.error('[assemble] validation failed — raw at /tmp/assemble-fail.json; finish:', data.candidates?.[0] ? JSON.stringify(data.candidates[0]).slice(-200) : 'none')
      return send(res, 502, { error: 'Product structure did not pass validation' })
    }
    const result = { components }
    assemblyCache.set(idea, result)
    return send(res, 200, result)
  }

  // entity resolver — model-based gate for the retrieval rung. Replaces
  // proper-noun-only matching: returns {identity, class, confidence}
  // for ANY entity class; null identity = generic concept / scene / edit.
  // Key is IMAGINE_RESOLVE_KEY so eval/resolver quota can be isolated
  // from assemble's — falls back to the shared credential.
  const resolveCache = new Map<string, unknown>()
  let resolveCalls = 0
  const RESOLVE_INSTRUCTION = `Decide whether an utterance names a specific referencable real-world entity. ` +
    `Reply strict JSON {"identity": string|null, "class": string|null, "confidence": 0-1}. ` +
    `identity: canonical lookup name for an exact thing — a product/model ("Fender Stratocaster", "Ferrari 488 Spider", "Nike Air Jordan 1"), ` +
    `a species or breed ("golden retriever", "saguaro cactus"), a building/landmark ("Notre-Dame"), an artifact or historical object ("Moai", "trebuchet"), ` +
    `a vehicle or craft ("Sopwith Camel", "Viking longship"). ` +
    `class: one of product|vehicle|aircraft|watercraft|animal|plant|building|artifact|instrument|mechanism|furniture|character|other. ` +
    `identity is null for generic concepts ("a wooden table", "a mug"), scenes ("a café with chairs"), edits ("make it red"), or anything not a specific knowable thing. ` +
    `confidence: how sure the identity is what the user meant — lower it on ambiguous names.`
  const resolve = async (req: IncomingMessage, res: ServerResponse) => {
    if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' })
    const cfg = llmConfig({ ...env, ...process.env }, 'RESOLVE')
    if (!cfg.key) return send(res, 503, { error: 'entity resolver is not connected' })
    let utterance: string
    try {
      const body = JSON.parse(await readBody(req))
      if (typeof body.utterance !== 'string' || body.utterance.length > 500) return send(res, 400, { error: 'invalid utterance' })
      utterance = body.utterance.trim().toLowerCase()
    } catch { return send(res, 400, { error: 'invalid request' }) }
    if (resolveCache.has(utterance)) return send(res, 200, resolveCache.get(utterance))
    if (resolveCalls >= 60) return send(res, 429, { error: 'Session entity-resolution budget reached' })
    resolveCalls++
    let upstream: LlmResult | null = null
    for (let attempt = 0; attempt < 3; attempt++) {
      upstream = await llmText({ provider: cfg.provider, key: cfg.key, model: cfg.model, lane: 'RESOLVE', env, system: RESOLVE_INSTRUCTION,
        user: utterance, jsonMode: true, temperature: 0.1, maxTokens: 200, timeoutMs: 30000 })
      if (upstream.ok || (upstream.status < 500 && upstream.status !== 429 && upstream.status !== 0) || attempt === 2) break
      console.error(`[resolve] ${upstream.error} — retrying`)
      await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)))
    }
    if (!upstream?.ok) { console.error(`[resolve] upstream final ${upstream?.error}`); return send(res, upstream?.status || 502, { error: 'Entity resolver unavailable' }) }
    let parsed: { identity?: unknown; class?: unknown; confidence?: unknown } | null = null
    try { parsed = JSON.parse(upstream.text) } catch { parsed = null }
    const out = {
      identity: typeof parsed?.identity === 'string' && parsed.identity.trim() ? parsed.identity.trim() : null,
      class: typeof parsed?.class === 'string' ? parsed.class : null,
      confidence: typeof parsed?.confidence === 'number' && Number.isFinite(parsed.confidence) ? Math.max(0, Math.min(1, parsed.confidence)) : 0,
    }
    resolveCache.set(utterance, out)
    return send(res, 200, out)
  }

  // component-graph proposer — the generic spec→geometry compiler's
  // model lane. Given a resolved entity + its REAL envelope, returns a
  // validated component graph; the client scale-anchors and gates it
  // through verifyGrounding. Own key/quota: IMAGINE_PROPOSE_*.
  const proposeCache = new Map<string, unknown>()
  let proposeCalls = 0
  const propose = async (req: IncomingMessage, res: ServerResponse) => {
    if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' })
    const cfg = llmConfig({ ...env, ...process.env }, 'PROPOSE')
    if (!cfg.key) return send(res, 503, { error: 'component proposer is not connected' })
    let body: { entity?: string; class?: string; dimensions?: Record<string, unknown>; dimsSource?: string; query?: string }
    try { body = JSON.parse(await readBody(req)) } catch { return send(res, 400, { error: 'invalid request' }) }
    if (typeof body.entity !== 'string' || !body.entity.trim() || body.entity.length > 200) return send(res, 400, { error: 'entity required' })
    const dims = Object.entries(body.dimensions ?? {})
      .filter(([, v]) => typeof v === 'number' && Number.isFinite(v as number) && (v as number) > 0)
      .map(([k, v]) => `${k}: ${(v as number).toFixed(3)} m`).join(', ') || 'unspecified'
    const user = `entity: ${body.entity.trim()}\nclass: ${body.class ?? 'object'}\ndimensions (${body.dimsSource ?? 'retrieved'}): ${dims}\noriginal request: ${typeof body.query === 'string' ? body.query.slice(0, 300) : body.entity.trim()}`
    const cacheKey = `${cfg.provider}:${cfg.model}:${user}`
    if (proposeCache.has(cacheKey)) return send(res, 200, proposeCache.get(cacheKey))
    if (proposeCalls >= 20) return send(res, 429, { error: 'Session component-proposal budget reached' })
    proposeCalls++
    let upstream: LlmResult | null = null
    for (let attempt = 0; attempt < 3; attempt++) {
      upstream = await llmText({ provider: cfg.provider, key: cfg.key, model: cfg.model, lane: 'PROPOSE', env, system: PROPOSE_INSTRUCTION,
        user, jsonMode: true, temperature: 0.35, maxTokens: 16000, timeoutMs: 90000 })
      if (upstream.ok || (upstream.status < 500 && upstream.status !== 429 && upstream.status !== 0) || attempt === 2) break
      console.error(`[propose] ${upstream.error} — retrying`)
      await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)))
    }
    if (!upstream?.ok) { console.error(`[propose] upstream final ${upstream?.error}`); return send(res, upstream?.status || 502, { error: 'Component proposer unavailable' }) }
    let components
    try { components = parseAssembly(JSON.parse(upstream.text), 400) } catch { components = null }
    if (!components) {
      writeFileSync('/tmp/propose-fail.json', upstream.text)
      console.error('[propose] validation failed — raw at /tmp/propose-fail.json')
      return send(res, 502, { error: 'Component proposal did not pass validation' })
    }
    const result = { components }
    proposeCache.set(cacheKey, result)
    return send(res, 200, result)
  }

  // photo→twin — a real photo in, a validated object extraction out.
  // The EVAL lane credential (IMAGINE_EVAL_*) is shared with the eval
  // suite; vision input rides llmText's images[] parts. The response
  // must pass the twin schema — a miss is a 502 with an honest error,
  // never a fabricated object.
  const twinCache = new Map<string, unknown>()
  let twinCalls = 0
  const twin = async (req: IncomingMessage, res: ServerResponse) => {
    if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' })
    const cfg = llmConfig({ ...env, ...process.env }, 'EVAL')
    if (!cfg.key) return send(res, 503, { error: 'photo twin is not connected — set GEMINI_API_KEY (or IMAGINE_EVAL_KEY) on the server' })
    let body: { image?: string }
    try { body = JSON.parse(await readBody(req)) } catch { return send(res, 400, { error: 'invalid request' }) }
    const m = typeof body.image === 'string' && /^data:([\w/+.-]+);base64,([A-Za-z0-9+/=]+)$/.exec(body.image)
    if (!m) return send(res, 400, { error: 'image required — a data URL of a photo' })
    const mimeType = m[1], data = m[2]
    if (!/^image\//.test(mimeType)) return send(res, 400, { error: 'only image data URLs are accepted' })
    if (data.length > 14e6) return send(res, 413, { error: 'image too large' })
    const cacheKey = `${cfg.provider}:${cfg.model}:${data.slice(0, 2048)}:${data.length}`
    if (twinCache.has(cacheKey)) return send(res, 200, twinCache.get(cacheKey))
    if (twinCalls >= 20) return send(res, 429, { error: 'Session photo-twin budget reached' })
    twinCalls++
    let upstream: LlmResult | null = null
    for (let attempt = 0; attempt < 2; attempt++) {
      upstream = await llmText({ provider: cfg.provider, key: cfg.key, model: cfg.model, lane: 'EVAL', env,
        system: TWIN_INSTRUCTION, user: 'Identify the object in this photo and reply with the JSON extraction only.',
        images: [{ data, mimeType }], jsonMode: true, temperature: 0.1, maxTokens: 1200, timeoutMs: 45000 })
      if (upstream.ok || (upstream.status < 500 && upstream.status !== 429 && upstream.status !== 0) || attempt === 1) break
      console.error(`[twin] ${upstream.error} — retrying`)
      await new Promise((r) => setTimeout(r, 1200))
    }
    if (!upstream?.ok) { console.error(`[twin] upstream final ${upstream?.error}`); return send(res, upstream?.status || 502, { error: 'Photo twin service unavailable' }) }
    let parsed: unknown = null
    try { parsed = JSON.parse(upstream.text) } catch { parsed = null }
    const extraction = validateTwin(parsed)
    if (!extraction) {
      writeFileSync('/tmp/twin-fail.json', upstream.text)
      console.error('[twin] extraction did not pass validation — raw at /tmp/twin-fail.json')
      return send(res, 502, { error: 'The photo could not be read as an object — try a clearer shot of one thing' })
    }
    const result = { extraction }
    twinCache.set(cacheKey, result)
    return send(res, 200, result)
  }

  // cinematic seam — Runway image-to-video behind the same server-side
  // credential pattern. Disabled unless IMAGINE_RUNWAY=1 AND RUNWAY_API_KEY
  // are both set; the key is never bundled. Handlers are pure and unit-tested.
  const cinematic = createCinematicHandlers(env)
  const cinematicCreate = async (req: IncomingMessage, res: ServerResponse) => {
    if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' })
    let body: { prompt?: string; image?: string; duration?: number; ratio?: string }
    try { body = JSON.parse(await readBody(req)) } catch { return send(res, 400, { error: 'invalid request' }) }
    const r = await cinematic.create(body)
    send(res, r.status, r.body)
  }
  const cinematicPoll = async (req: IncomingMessage, res: ServerResponse) => {
    if (req.method !== 'GET') return send(res, 405, { error: 'method not allowed' })
    const id = new URL(req.url ?? '/', 'http://localhost').searchParams.get('id') ?? ''
    const r = await cinematic.poll(id)
    send(res, r.status, r.body)
  }
  const cinematicStatus = async (_req: IncomingMessage, res: ServerResponse) => {
    const r = await cinematic.status()
    send(res, r.status, r.body)
  }

  // purchase flow — test mode only (rule 9). STRIPE_SECRET_KEY drives
  // the provider: sk_test_ → real Stripe test mode; sk_live_ is refused
  // outright; unset → the clearly-labeled simulated test provider so
  // every money path still completes end to end. The key never leaves
  // the server.
  const pay = createPayHandlers({ ...env, ...process.env })
  const payConfig = async (_req: IncomingMessage, res: ServerResponse) => {
    const r = await pay.config(); send(res, r.status, r.body)
  }
  const payJson = (fn: (body: Record<string, unknown>) => Promise<{ status: number; body: unknown }>) =>
    async (req: IncomingMessage, res: ServerResponse) => {
      if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' })
      let body: Record<string, unknown>
      try { body = JSON.parse(await readBody(req)) } catch { return send(res, 400, { error: 'invalid request' }) }
      const r = await fn(body); send(res, r.status, r.body)
    }
  const payWebhook = async (req: IncomingMessage, res: ServerResponse) => {
    if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' })
    const raw = await readBody(req)
    const r = await pay.webhook(raw, typeof req.headers['stripe-signature'] === 'string' ? req.headers['stripe-signature'] : undefined)
    send(res, r.status, r.body)
  }

  const mount = (middlewares: { use: (path: string, fn: (req: IncomingMessage, res: ServerResponse, next: () => void) => void) => void }) => {
    middlewares.use('/api/imagine/assemble', (req, res) => void assemble(req, res).catch((e) => { console.error('[assemble]', e); send(res, 502, { error: 'Product interpretation unavailable' }) }))
    middlewares.use('/api/imagine/resolve', (req, res) => void resolve(req, res).catch((e) => { console.error('[resolve]', e); send(res, 502, { error: 'Entity resolver unavailable' }) }))
    middlewares.use('/api/imagine/propose', (req, res) => void propose(req, res).catch((e) => { console.error('[propose]', e); send(res, 502, { error: 'Component proposer unavailable' }) }))
    middlewares.use('/api/imagine/twin', (req, res) => void twin(req, res).catch((e) => { console.error('[twin]', e); send(res, 502, { error: 'Photo twin service unavailable' }) }))
    middlewares.use('/api/imagine/status', (req, res) => void status(req, res))
    middlewares.use('/api/imagine/pay/config', (req, res) => void payConfig(req, res).catch((e) => { console.error('[pay]', e); send(res, 502, { error: 'Payment service unavailable' }) }))
    middlewares.use('/api/imagine/pay/intent', (req, res) => void payJson((b) => pay.intent(b as Parameters<typeof pay.intent>[0]))(req, res).catch((e) => { console.error('[pay]', e); send(res, 502, { error: 'Payment service unavailable' }) }))
    middlewares.use('/api/imagine/pay/status', (req, res) => void payJson((b) => pay.status(String(b.id ?? '')))(req, res).catch((e) => { console.error('[pay]', e); send(res, 502, { error: 'Payment service unavailable' }) }))
    middlewares.use('/api/imagine/pay/webhook', (req, res) => void payWebhook(req, res).catch((e) => { console.error('[pay]', e); send(res, 502, { error: 'Payment service unavailable' }) }))
    middlewares.use('/api/imagine/pay/payout', (req, res) => void payJson((b) => pay.payout(b as Parameters<typeof pay.payout>[0]))(req, res).catch((e) => { console.error('[pay]', e); send(res, 502, { error: 'Payment service unavailable' }) }))
    middlewares.use('/api/imagine/cinematic/status', (req, res) => void cinematicStatus(req, res).catch((e) => { console.error('[cinematic]', e); send(res, 502, { error: 'Cinematic service unavailable' }) }))
    middlewares.use('/api/imagine/cinematic/task', (req, res) => void cinematicPoll(req, res).catch((e) => { console.error('[cinematic]', e); send(res, 502, { error: 'Cinematic service unavailable' }) }))
    middlewares.use('/api/imagine/cinematic', (req, res) => void cinematicCreate(req, res).catch((e) => { console.error('[cinematic]', e); send(res, 502, { error: 'Cinematic service unavailable' }) }))
    middlewares.use('/api/imagine/ground', async (req, res) => {
      if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' })
      let body: { query?: string } = {}
      try { body = JSON.parse(await readBody(req)) } catch { return send(res, 400, { error: 'invalid request' }) }
      const r = await groundResponse(body).catch((e) => { console.error('[ground]', e); return { status: 502, body: { status: 'unavailable' } } })
      send(res, r.status, r.body)
    })
    middlewares.use('/api/imagine/represent', (req, res, next) => void represent(req, res).catch(next))
  }

  return {
    name: 'imagine-image-proxy',
    configureServer: (server) => mount(server.middlewares),
    configurePreviewServer: (server) => mount(server.middlewares),
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [react(), imagineProxy(loadEnv(mode, process.cwd(), ''))],
  optimizeDeps: {
    // pre-bundle rapier — it's discovered only by the lazy physics
    // import, and a late discovery would force a dev-server reload.
    // same for the postprocessing chain the spatial view lazy-loads.
    include: ['@dimforge/rapier3d-compat',
      'three/examples/jsm/postprocessing/EffectComposer.js',
      'three/examples/jsm/postprocessing/RenderPass.js',
      'three/examples/jsm/postprocessing/GTAOPass.js',
      'three/examples/jsm/postprocessing/OutputPass.js'],
  },
}))
