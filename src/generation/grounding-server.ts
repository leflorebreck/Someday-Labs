// ─────────────────────────────────────────────────────────────
// GROUNDED CREATION — server retrieval for Section 8.8.
//
// The browser sends a query; this handler resolves a precise entity
// and retrieves published, attributable data. It never fills gaps
// from model memory — extraction happens in src/core/grounding.ts
// from this raw payload, and every value cites its source record.
//
// Sources (all key-free, rate-limited, license-honest):
//   Wikidata   CC0            entity resolution + product dimensions
//   Nominatim  ODbL           place geocoding (OpenStreetMap)
//   Overpass   ODbL           building footprints/heights
//
// Honest failure is a feature: unknown entity → { status:'not_found' },
// no sources → 'unavailable'. The client falls back to Free and says so.
// Framework-free: vite.config mounts a thin req/res wrapper.
// ─────────────────────────────────────────────────────────────

export interface GroundResolution {
  // 'identity' — the entity was found but carries no published dimensions:
  // a precise "we know what it is, not how big" the panel can ask about.
  status: 'resolved' | 'identity' | 'ambiguous' | 'not_found' | 'unavailable';
  query: string;
  kind?: 'car' | 'object' | 'block';
  candidates: { id: string; label: string; description: string }[];
  // source rows mirror GroundSource; `data` is the raw upstream payload
  sources: { id: string; url: string; title: string; retrievedAt: string; license: string; attribution: string; role: 'manufacturer' | 'structured' | 'reference'; data: unknown }[];
  entity?: { id: string; label: string };
  /** honest diagnostics: which upstream failed and how */
  errors?: string[];
}

// Wikimedia's policy wants a descriptive UA with contact, and its
// rate limits want serialized, cached calls — honor both.
const UA = { 'user-agent': 'ImagineWorldEngine/1.0 (grounded-creation; local dev; https://devin.ai)' };
const BUDGET_MS = 12000;
const TOTAL_MS = 38000;

let upstreamChain = Promise.resolve();
async function fetchJson(url: string, timeout = BUDGET_MS): Promise<unknown> {
  const task = upstreamChain.then(async () => {
    let last = 'upstream error';
    for (let attempt = 0; attempt < 3; attempt++) {
      const host = new URL(url).hostname;
      try {
        const r = await fetch(url, { headers: { ...UA, accept: 'application/json' }, signal: AbortSignal.timeout(timeout) });
        if (r.status === 429) { last = `${host} rate-limited (429)`; await new Promise((s) => setTimeout(s, 4000 * (attempt + 1))); continue }
        if (!r.ok) { last = `${host} HTTP ${r.status}`; throw new Error(last) }
        return r.json();
      } catch (e) {
        last = e instanceof Error && e.name === 'TimeoutError' || /timed? ?out/i.test(String(e)) ? `${host} timed out` : (e as Error).message?.includes('upstream') ? last : `${host}: ${(e as Error).message}`;
        if (attempt === 2) throw new Error(last);
        await new Promise((s) => setTimeout(s, 1500));
      }
    }
    throw new Error(last);
  });
  upstreamChain = task.then(() => {}, () => {});
  return task;
}

const cache = new Map<string, { t: number; res: GroundResolution }>();
const CACHE_MS = 15 * 60 * 1000;

function src(id: string, url: string, title: string, license: string, attribution: string,
  role: 'manufacturer' | 'structured' | 'reference', data: unknown) {
  return { id, url, title, retrievedAt: new Date().toISOString(), license, attribution, role, data };
}

/** Named product/vehicle/place entity — Wikidata search + entity claims. */
async function resolveWikidata(query: string): Promise<GroundResolution | null> {
  const search = `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(query)}&language=en&format=json&limit=4&type=item`;
  const s = await fetchJson(search) as { search?: { id: string; label: string; description?: string }[] };
  const hits = s.search ?? [];
  if (!hits.length) return null;
  const candidates = hits.map((h) => ({ id: h.id, label: h.label, description: h.description ?? '' }));
  // Ambiguity matters only when candidates are genuinely different things —
  // several hits that all describe the same entity collapse to one.
  const pick = hits[0];
  const distinct = hits.filter((h) => !new RegExp(`^${h.description?.slice(0, 8) ?? '^$'}`, 'i').test(pick.description ?? '')
    && !new RegExp(`^${pick.description?.slice(0, 8) ?? '^$'}`, 'i').test(h.description ?? ''));
  if (distinct.length > 1 && /car model|aircraft model|product/i.test(`${pick.description}${distinct[1].description}`) === false
    && hits.filter((h) => /car model|product|building|place/i.test(h.description ?? '')).length > 1) {
    return { status: 'ambiguous', query, candidates, sources: [src('wikidata-search', search, 'Wikidata search', 'CC0', 'Wikidata contributors', 'structured', { hits: candidates })] };
  }
  const entityUrl = `https://www.wikidata.org/wiki/Special:EntityData/${pick.id}.json`;
  const entity = await fetchJson(entityUrl) as { entities?: Record<string, { claims?: Record<string, unknown>; sitelinks?: Record<string, { title: string }> }> };
  const ent = entity.entities?.[pick.id];
  const claims = ent?.claims ?? {};
  const desc = `${pick.description ?? ''}`;
  // P176 alone means "has a manufacturer" (aircraft have one too) —
  // the description or the infobox must say car.
  const isCar = /car model|automobile|sports car|city car/i.test(desc);
  const hasDims = !!(claims.P2043 && claims.P2049); // length + width
  const sources = [
    src('wikidata-search', search, 'Wikidata entity search', 'CC0', 'Wikidata contributors', 'structured', { hits: candidates }),
    src(`wikidata-${pick.id}`, entityUrl, `Wikidata: ${pick.label}`, 'CC0', 'Wikidata contributors', 'structured', { claims }),
  ];
  if (hasDims) {
    return {
      status: 'resolved', query, kind: isCar ? 'car' : 'object', candidates: [candidates[0]],
      entity: { id: pick.id, label: pick.label }, sources,
    };
  }
  // Resolved identity, no dimensions on the item — its Wikipedia
  // article (sitelink) usually carries the dimensional infobox.
  const sitelink = ent?.sitelinks?.enwiki?.title;
  if (sitelink) {
    const wp = await wikitextFor(sitelink).catch(() => null);
    if (wp && HAS_DIMS.test(wp.wikitext)) {
      sources.push(src(`enwiki-${sitelink}`, wp.url, `Wikipedia: ${sitelink}`, 'CC BY-SA 4.0', 'Wikipedia contributors', 'reference', { wikitext: wp.wikitext.slice(0, 80000) }));
      return {
        status: 'resolved', query, kind: isCar || /Infobox automobile/i.test(wp.wikitext) ? 'car' : 'object',
        candidates: [candidates[0]],
        entity: { id: `enwiki:${sitelink}`, label: sitelink }, sources,
      };
    }
  }
  // Identity confirmed, no published dims — the honest stop before
  // inventing measurements. Sources stay on record; candidates surface
  // as one-click alternates in the panel.
  return {
    status: 'identity', query, kind: isCar ? 'car' : 'object', candidates,
    entity: { id: pick.id, label: pick.label }, sources,
  };
}

/** Place query → geocode (Nominatim) → nearby buildings (Overpass). */
async function resolveBlock(query: string): Promise<GroundResolution | null> {
  const geoUrl = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=json&limit=3`;
  const geo = await fetchJson(geoUrl) as { lat: string; lon: string; display_name: string; type: string }[];
  if (!geo.length) return null;
  const [lat, lon] = [parseFloat(geo[0].lat), parseFloat(geo[0].lon)];
  const queryOsm = `[out:json][timeout:10];way["building"](around:60,${lat},${lon});out tags geom 40;`;
  const overUrl = `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(queryOsm)}`;
  // an overpass hiccup is a miss, not an outage — footprints are enrichment
  const osm = await fetchJson(overUrl).catch(() => null) as { elements?: { id: number; tags?: Record<string, string>; geometry?: { lat: number; lon: number }[] }[] } | null;
  const ways = (osm?.elements ?? []).filter((e) => e.geometry && e.geometry.length >= 4);
  if (!ways.length) return null;
  return {
    status: 'resolved', query, kind: 'block', candidates: [{ id: `block-${lat.toFixed(5)}-${lon.toFixed(5)}`, label: `buildings near ${geo[0].display_name.split(',')[0]}`, description: `${ways.length} building footprints within 60 m` }],
    entity: { id: `osm-${geo[0].display_name.split(',')[0]}`, label: geo[0].display_name.split(',')[0] },
    sources: [
      src('nominatim', geoUrl, 'Nominatim geocode', 'ODbL', '© OpenStreetMap contributors', 'structured', { place: geo[0] }),
      src('overpass', overUrl, 'Overpass building query', 'ODbL', '© OpenStreetMap contributors', 'structured', { elements: ways.slice(0, 40) }),
    ],
  };
}

// infobox dims take several shapes — "|length=127", "|length m=5.71"
// (aircraft/ships), "|body diameter=". Unit/adjective tails are allowed.
const HAS_DIMS = /^\s*\|\s*(?:length|width|height|diameter|elevation|architectural|height_\w+)(?:_\w+|\s+\w+)?\s*=\s*\S/im;

// api.php wobbles under load; index.php?action=raw serves the same
// wikitext and stays up. Shared retry/serialization via fetchText.
async function fetchText(url: string, timeout = BUDGET_MS): Promise<string | null> {
  const task = upstreamChain.then(async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const r = await fetch(url, { headers: { ...UA, accept: 'text/plain' }, signal: AbortSignal.timeout(timeout) });
        if (r.status === 429) { await new Promise((s) => setTimeout(s, 4000 * (attempt + 1))); continue }
        if (!r.ok) return null;
        return r.text();
      } catch {
        if (attempt === 2) return null;
        await new Promise((s) => setTimeout(s, 1500));
      }
    }
    return null;
  });
  upstreamChain = task.then(() => {}, () => {});
  return task;
}

async function wikitextFor(title: string): Promise<{ url: string; wikitext: string } | null> {
  const pageUrl = `https://en.wikipedia.org/w/index.php?title=${encodeURIComponent(title)}&action=raw`;
  const wikitext = await fetchText(pageUrl);
  if (!wikitext) return null;
  const redirect = /^#REDIRECT\s*\[\[([^\]]+)\]\]/i.exec(wikitext);
  if (redirect) {
    const url = `https://en.wikipedia.org/w/index.php?title=${encodeURIComponent(redirect[1].trim())}&action=raw`;
    const next = await fetchText(url);
    if (next) return { url, wikitext: next };
  }
  return { url: pageUrl, wikitext };
}

/**
 * Wikipedia infobox — the pragmatic spec source for real products.
 * CC BY-SA 4.0 content; the raw wikitext is returned for pure,
 * testable extraction in src/core/grounding.ts. Tries each search
 * hit until one carries dimension fields (a model-family article
 * has none; the generation article does).
 */
/** Title resolution: opensearch → REST v1 → the query as a title. */
async function wpSearchTitles(query: string): Promise<{ titles: string[]; via: string }> {
  const osUrl = `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(query)}&limit=4&namespace=0&format=json`;
  try {
    const os = await fetchJson(osUrl) as [string, string[], string[], string[]];
    if ((os[1] ?? []).length) return { titles: os[1], via: osUrl };
  } catch { /* api.php wobbles — REST and title guessing stand in */ }
  const restUrl = `https://en.wikipedia.org/w/rest.php/v1/search/title?q=${encodeURIComponent(query)}&limit=4`;
  try {
    const r = await fetchJson(restUrl) as { pages?: { title: string }[] };
    if (r.pages?.length) return { titles: r.pages.map((p) => p.title), via: restUrl };
  } catch { /* fall through — a named thing is often its own title */ }
  return { titles: [query.replace(/ /g, '_')], via: '' };
}

async function resolveWikipedia(query: string): Promise<GroundResolution | null> {
  const { titles, via } = await wpSearchTitles(query);
  if (!titles.length) return null;
  const sources = via ? [src('enwiki-search', via, 'Wikipedia search', 'CC BY-SA 4.0', 'Wikipedia contributors', 'reference', { titles })] : [];
  let identity = false;
  for (const title of titles.slice(0, 3)) {
    const wp = await wikitextFor(title).catch(() => null);
    if (!wp || !/\{\{\s*Infobox/i.test(wp.wikitext)) continue;
    if (!HAS_DIMS.test(wp.wikitext)) { identity = true; continue; }
    sources.push(src(`enwiki-${title}`, wp.url, `Wikipedia: ${title}`, 'CC BY-SA 4.0', 'Wikipedia contributors', 'reference', { wikitext: wp.wikitext.slice(0, 80000) }));
    return {
      status: 'resolved', query, kind: /Infobox automobile/i.test(wp.wikitext) ? 'car' : 'object',
      candidates: titles.map((t) => ({ id: `enwiki:${t}`, label: t, description: 'Wikipedia article' })),
      entity: { id: `enwiki:${title}`, label: title },
      sources,
    };
  }
  // a real article was found but carried no dimensional infobox —
  // identity confirmed, spec unknown.
  if (identity) return {
    status: 'identity', query,
    candidates: titles.map((t) => ({ id: `enwiki:${t}`, label: t, description: 'Wikipedia article' })),
    entity: { id: `enwiki:${titles[0]}`, label: titles[0] }, sources,
  };
  return null;
}

export async function resolveGrounded(query: string): Promise<GroundResolution> {
  const cached = cache.get(query.toLowerCase());
  if (cached && Date.now() - cached.t < CACHE_MS) return cached.res;
  const res = await resolveGroundedUncached(query);
  // only successful resolves deserve a cache entry — a failure during an
  // upstream wobble must self-heal on the next ask, not pin for 15 min
  if (res.status === 'resolved' || res.status === 'ambiguous') cache.set(query.toLowerCase(), { t: Date.now(), res });
  return res;
}

async function resolveGroundedUncached(query: string): Promise<GroundResolution> {
  const t0 = Date.now();
  const errors: string[] = [];
  const variants = [query];
  const stripped = query.replace(/\b(19|20)\d{2}\b/g, '').replace(/\s{2,}/g, ' ').trim();
  if (stripped && stripped !== query) variants.push(stripped);
  // Search APIs need near-exact titles — "Porsche Cayenne Coupe" misses
  // the "Porsche Cayenne" article and "Nike Air Jordan 1" resolves to
  // "Nike Air" (the tech) instead of "Air Jordan". Try every contiguous
  // span grouped by length, longest first — all spans of a length run
  // before any resolve is accepted, so a same-level identity outranks
  // a disjoint resolve. Each variant is still resolved strictly by
  // retrieved data; only the MATCH breadth is widened.
  const words = (stripped || query).split(/\s+/);
  const levels = new Map<number, string[]>();
  for (const q of variants) {
    const k = q.split(/\s+/).length;
    (levels.get(k) ?? levels.set(k, []).get(k)!).push(q);
  }
  for (let len = words.length - 1; len >= 2; len--)
    for (let i = 0; i + len <= words.length; i++) {
      const v = words.slice(i, i + len).join(' ');
      if (!variants.includes(v)) (levels.get(len) ?? levels.set(len, []).get(len)!).push(v);
    }
  const bail = () => new Promise<null>((s) => { setTimeout(() => s(null), Math.max(0, TOTAL_MS - (Date.now() - t0))) });
  let identityHit: GroundResolution | null = null;
  for (const qs of [...levels.values()].sort((a, b) => b[0].split(/\s+/).length - a[0].split(/\s+/).length)) {
    if (Date.now() - t0 > TOTAL_MS) break;
    const hits = (await Promise.all(qs.map(async (q) => {
      // Wikidata and Wikipedia race per variant — either may hold the spec.
      const [wd, wp] = await Promise.allSettled([
        Promise.race([resolveWikidata(q), bail()]),
        Promise.race([resolveWikipedia(q), bail()]),
      ]);
      if (wd.status === 'rejected') errors.push(`wikidata: ${(wd.reason as Error).message}`);
      if (wp.status === 'rejected') errors.push(`wikipedia: ${(wp.reason as Error).message}`);
      return [wd, wp].flatMap((r) => (r.status === 'fulfilled' && r.value ? [r.value] : []));
    }))).flat();
    identityHit ??= hits.find((h) => h.status === 'identity') ?? null;
    if (identityHit) return identityHit;
    const resolved = hits.find((h) => h.status === 'resolved' || h.status === 'ambiguous');
    if (resolved) return resolved;
  }
  if (identityHit) return identityHit;
  if (Date.now() - t0 > TOTAL_MS)
    return { status: 'unavailable', query, candidates: [], sources: [], errors: [...errors, 'resolve exceeded the 38 s budget'] };
  try {
    const block = await resolveBlock(stripped || query);
    if (block) return block;
  } catch (e) {
    errors.push(`openstreetmap: ${(e as Error).message}`);
    return { status: 'unavailable', query, candidates: [], sources: [], errors };
  }
  return { status: errors.length ? 'unavailable' : 'not_found', query, candidates: [], sources: [], errors };
}

export async function groundResponse(body: { query?: string }): Promise<{ status: number; body: unknown }> {
  const query = (body.query ?? '').trim().slice(0, 200);
  if (!query) return { status: 400, body: { error: 'query required' } };
  try { return { status: 200, body: await resolveGrounded(query) } }
  catch { return { status: 502, body: { status: 'unavailable', query, candidates: [], sources: [] } } }
}
