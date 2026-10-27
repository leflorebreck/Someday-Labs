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
  status: 'resolved' | 'ambiguous' | 'not_found' | 'unavailable';
  query: string;
  kind?: 'car' | 'object' | 'block';
  candidates: { id: string; label: string; description: string }[];
  // source rows mirror GroundSource; `data` is the raw upstream payload
  sources: { id: string; url: string; title: string; retrievedAt: string; license: string; attribution: string; role: 'manufacturer' | 'structured' | 'reference'; data: unknown }[];
  entity?: { id: string; label: string };
}

const UA = { 'user-agent': 'Imagine-grounded-creation/1.0 (local development; contact: none)' };
const BUDGET_MS = 15000;

async function fetchJson(url: string, timeout = BUDGET_MS): Promise<unknown> {
  const r = await fetch(url, { headers: { ...UA, accept: 'application/json' }, signal: AbortSignal.timeout(timeout) });
  if (!r.ok) throw new Error(`upstream ${r.status}`);
  return r.json();
}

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
  const entity = await fetchJson(entityUrl) as { entities?: Record<string, { claims?: Record<string, unknown> }> };
  const claims = entity.entities?.[pick.id]?.claims ?? {};
  const desc = `${pick.description ?? ''}`;
  const isCar = /car model|automobile|vehicle/i.test(desc) || !!claims.P176; // P176 = manufacturer
  const hasDims = !!(claims.P2043 && claims.P2049); // length + width
  const kind = isCar && hasDims ? 'car' : hasDims ? 'object' : null;
  if (!kind) return null; // resolved identity but nothing dimensional to build from — try geo path
  return {
    status: 'resolved', query, kind, candidates: [candidates[0]],
    entity: { id: pick.id, label: pick.label },
    sources: [
      src('wikidata-search', search, 'Wikidata entity search', 'CC0', 'Wikidata contributors', 'structured', { hits: candidates }),
      src(`wikidata-${pick.id}`, entityUrl, `Wikidata: ${pick.label}`, 'CC0', 'Wikidata contributors', 'structured', { claims }),
    ],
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
  const osm = await fetchJson(overUrl) as { elements?: { id: number; tags?: Record<string, string>; geometry?: { lat: number; lon: number }[] }[] };
  const ways = (osm.elements ?? []).filter((e) => e.geometry && e.geometry.length >= 4);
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

const HAS_DIMS = /^\|\s*(?:length|width|height)\s*=\s*\S/im;

/**
 * Wikipedia infobox — the pragmatic spec source for real products.
 * CC BY-SA 4.0 content; the raw wikitext is returned for pure,
 * testable extraction in src/core/grounding.ts. Tries each search
 * hit until one carries dimension fields (a model-family article
 * has none; the generation article does).
 */
async function resolveWikipedia(query: string): Promise<GroundResolution | null> {
  const osUrl = `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(query)}&limit=4&namespace=0&format=json`;
  const os = await fetchJson(osUrl) as [string, string[], string[], string[]];
  const titles = os[1] ?? [];
  if (!titles.length) return null;
  const sources = [src('enwiki-search', osUrl, 'Wikipedia search', 'CC BY-SA 4.0', 'Wikipedia contributors', 'reference', { titles })];
  for (const title of titles.slice(0, 3)) {
    const pageUrl = `https://en.wikipedia.org/w/api.php?action=parse&page=${encodeURIComponent(title)}&prop=wikitext&format=json&redirects=1`;
    const page = await fetchJson(pageUrl) as { parse?: { wikitext?: { '*'?: string } } };
    const wikitext = page.parse?.wikitext?.['*'];
    if (!wikitext || !/\{\{\s*Infobox/i.test(wikitext) || !HAS_DIMS.test(wikitext)) continue;
    sources.push(src(`enwiki-${title}`, pageUrl, `Wikipedia: ${title}`, 'CC BY-SA 4.0', 'Wikipedia contributors', 'reference', { wikitext: wikitext.slice(0, 80000) }));
    return {
      status: 'resolved', query, kind: /Infobox automobile/i.test(wikitext) ? 'car' : 'object',
      candidates: titles.map((t) => ({ id: `enwiki:${t}`, label: t, description: 'Wikipedia article' })),
      entity: { id: `enwiki:${title}`, label: title },
      sources,
    };
  }
  return null;
}

export async function resolveGrounded(query: string): Promise<GroundResolution> {
  const variants = [query];
  const stripped = query.replace(/\b(19|20)\d{2}\b/g, '').replace(/\s{2,}/g, ' ').trim();
  if (stripped && stripped !== query) variants.push(stripped);
  for (const q of variants) {
    try {
      const product = await resolveWikidata(q);
      if (product) return product;
    } catch { /* fall through */ }
    try {
      const wiki = await resolveWikipedia(q);
      if (wiki) return wiki;
    } catch { /* fall through to geo path */ }
  }
  try {
    const block = await resolveBlock(stripped || query);
    if (block) return block;
  } catch {
    return { status: 'unavailable', query, candidates: [], sources: [] };
  }
  return { status: 'not_found', query, candidates: [], sources: [] };
}

export async function groundResponse(body: { query?: string }): Promise<{ status: number; body: unknown }> {
  const query = (body.query ?? '').trim().slice(0, 200);
  if (!query) return { status: 400, body: { error: 'query required' } };
  try { return { status: 200, body: await resolveGrounded(query) } }
  catch { return { status: 502, body: { status: 'unavailable', query, candidates: [], sources: [] } } }
}
