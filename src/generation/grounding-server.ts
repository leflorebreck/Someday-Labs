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
  /** when set, the resolved entity's dimensions came from a different
      (parent/sibling) record — labeled "from parent model", never silent */
  dimsFrom?: { entity: { id: string; label: string }; relation: 'parent' | 'variant'; sourceIds: string[] };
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
const MISS_CACHE_MS = 5 * 60 * 1000;

function src(id: string, url: string, title: string, license: string, attribution: string,
  role: 'manufacturer' | 'structured' | 'reference', data: unknown) {
  return { id, url, title, retrievedAt: new Date().toISOString(), license, attribution, role, data };
}

/** Named product/vehicle/place entity — Wikidata search + entity claims. */
// Relevance gate — search rank is not identity. "mx-5" must not resolve
// to "Hughes JB-3 Tiamat"; "MX-5 Miata" must not land on "MLM (IATA)".
// A hit is relevant when the query's token sequence (or a contiguous
// pair, or a single distinctive token) appears in its text on word
// boundaries — "MX5000"/"MX518" fail the "mx" boundary, "JB-3 Tiamat"
// shares nothing.
function relevanceRes(query: string): RegExp[] {
  const qParts = query.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const probes: string[][] = [];
  if (qParts.length) {
    probes.push(qParts);
    for (let i = 0; i + 1 < qParts.length; i++) probes.push(qParts.slice(i, i + 2));
    for (const p of qParts) if (p.length >= 2 && !/^\d+$/.test(p)) probes.push([p]);
  }
  return probes.map((ps) => new RegExp(`(?:^|[^a-z0-9])${ps.join('[^a-z0-9]*')}(?=$|[^a-z0-9])`, 'i'));
}
const relevant = (res: RegExp[], text: string) => res.some((re) => re.test(text));
// among relevant titles/hits prefer the one that IS the query — "Golden
// Retriever" over "A golden retriever with bilateral blepharospasm…".
// Stable sort keeps upstream rank within each score.
function rankByQueryFit<T extends string | { label?: string; title?: string }>(items: T[], query: string): T[] {
  const qNorm = query.toLowerCase().replace(/[^a-z0-9]/g, '');
  const name = (t: T) => (typeof t === 'string' ? t : (t.label ?? t.title ?? '')).toLowerCase().replace(/[^a-z0-9]/g, '');
  const score = (t: T) => { const n = name(t); return n && qNorm && (n.endsWith(qNorm) || qNorm.endsWith(n)) ? 1 : 0 };
  return [...items].sort((a, b) => score(b) - score(a));
}
// descriptions that name a buildable physical thing outrank cultural
// works when labels tie — "golden retriever" the breed beats the game
const OBJECTISH = /breed|model|vehicle|car|automobile|aircraft|airplane|ship|boat|train|locomotive|building|structure|device|product|species|statue|weapon|tool|instrument|furniture|machine|engine|rocket|satellite|bridge|tower|church|cathedral|castle|monument|temple|palace|station|airline|gun|missile|dam|tunnel|stadium|theat|museum|library|skyscraper|lighthouse|windmill|watermill|suspension|bicycle|motorcycle|tank|submarine|helicopter|glider|sailplane|airship|dirigible|canal|harbour|harbor|fort|bunker|observatory|pagoda|stupa|shrine|mausoleum|pyramid|obelisk|column|arch|viaduct|aqueduct|lighthouse|beacon|mast|crane|excavator|bulldozer|tractor|truck|van|bus|bike|scooter|skateboard|surfboard|canoe|kayak|raft|yacht|ferry|barge|submarine|tank|armored|artillery|cannon|rifle|pistol|sword|saber|dagger|axe|spear|bow|arrow|shield|armor|helmet|uniform|costume|mask|doll|teddy|plush|figurine|model kit|scale model/i;
const ABSTRACTISH = /video ?game|song|album|band|musical|film|movie|novel|book|episode|season|software|magazine|journal|newspaper|pub|restaurant|episode|TV series|television|anime|manga|comic|play|operetta|podcast|website|blog|company|corporation|organization|political|movement|festival|award|prize|medal|coin|stamp|treaty|dynasty|mythology|deity|fictional|character|case report|veterinary|syndrome|disease|disorder|clinical|patient|virus|bacterium|asteroid|minor planet|exoplanet|meteor|comet|star |galaxy|nebula|constellation|satellite galaxy|crater|mountain range on|lunar|martian|asteroid belt|songwriter|musician|singer|actor|actress|director|producer|author|poet|artist|painter|sculptor|photographer|journalist|economist|physicist|chemist|biologist|mathematician|philosopher|historian|politician|president|king|queen|prince|princess|saint|pope|cardinal|bishop|monk|nun|imam|rabbi|guru|swami|yogi|psychic|medium|fortune|tarot|astrology|horoscope/i;
function entityBonus(description: string): number {
  return (OBJECTISH.test(description) ? 1 : 0) - (ABSTRACTISH.test(description) ? 1 : 0);
}

async function resolveWikidata(query: string): Promise<GroundResolution | null> {
  const search = `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(query)}&language=en&format=json&limit=4&type=item`;
  const s = await fetchJson(search) as { search?: { id: string; label: string; description?: string }[] };
  const res = relevanceRes(query);
  const hits = rankByQueryFit((s.search ?? []).filter((h) => relevant(res, `${h.label} ${h.description ?? ''}`)), query)
    // same-label ties need a domain prior: a world-builder wants the dog
    // breed over the video game, the siege engine over the magazine.
    // Stable sort — fit order survives within each bonus tier.
    .sort((a, b) => entityBonus(b.description ?? '') - entityBonus(a.description ?? ''));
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
  // Dims fallback rung 2 — the entity's own taxonomy: subclass-of (P279),
  // part-of (P361), parent-taxon (P171). A "Porsche Cayenne Coupe" inherits
  // "Porsche Cayenne" dims; the inheritance is labeled, never silent.
  interface PClaim { mainsnak?: { datavalue?: { value?: { id?: string } } } }
  const parentIds = ['P279', 'P361', 'P171'].flatMap((prop) => {
    const cl = claims[prop] as PClaim[] | undefined;
    return (cl ?? []).map((c) => c.mainsnak?.datavalue?.value?.id).filter((id): id is string => !!id);
  }).slice(0, 3);
  for (const pid of parentIds) {
    const pUrl = `https://www.wikidata.org/wiki/Special:EntityData/${pid}.json`;
    const pEnt = await fetchJson(pUrl).catch(() => null) as { entities?: Record<string, { claims?: Record<string, unknown>; labels?: { en?: { value: string } }; sitelinks?: Record<string, { title: string }> }> } | null;
    const p = pEnt?.entities?.[pid];
    if (!p?.claims) continue;
    const pLabel = p.labels?.en?.value ?? pid;
    const pDims = p.claims.P2043 && p.claims.P2049;
    const pLink = p.sitelinks?.enwiki?.title;
    const pSources = [src(`wikidata-${pid}`, pUrl, `Wikidata: ${pLabel}`, 'CC0', 'Wikidata contributors', 'structured', { claims: p.claims })];
    if (!pDims && pLink) {
      const wp = await wikitextFor(pLink).catch(() => null);
      if (wp && hasRealDims(wp.wikitext)) pSources.push(src(`enwiki-${pLink}`, wp.url, `Wikipedia: ${pLink}`, 'CC BY-SA 4.0', 'Wikipedia contributors', 'reference', { wikitext: wp.wikitext.slice(0, 80000) }));
    }
    if (pSources.length < 2 && !pDims) continue;
    return {
      status: 'resolved', query, kind: isCar ? 'car' : 'object', candidates: [candidates[0]],
      entity: { id: pick.id, label: pick.label }, sources: [...sources, ...pSources],
      dimsFrom: { entity: { id: pid, label: pLabel }, relation: 'parent', sourceIds: pSources.map((s) => s.id) },
    };
  }
  // Dims fallback rung 3 — model families publish no envelope of their
  // own: "Mazda MX-5" covers four generations, each with real dims on its
  // own article ("Mazda MX-5 (NA)"…). The family's article links them;
  // the first variant carrying a dimensional infobox donates its spec,
  // labeled as a variant — never silently exact.
  if (sitelink) {
    const vd = await variantDims(sitelink);
    if (vd) return {
      status: 'resolved', query, kind: isCar || /Infobox automobile/i.test(vd.wikitext) ? 'car' : 'object',
      candidates: [candidates[0]], entity: { id: `enwiki:${sitelink}`, label: sitelink },
      sources: [...sources, vd.source], dimsFrom: vd.dimsFrom,
    };
  }
  // Identity confirmed, no published dims anywhere up the chain — the
  // client fills class-typical values, honestly assumed.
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
// a parent/class article only counts as a dims donor when it carries at
// least two distinct dimensional fields — a lone "| width = 210" in a
// comparison table is not a size record
const hasRealDims = (wt: string) =>
  ['length', 'width', 'height', 'wheelbase', 'diameter', 'elevation']
    .filter((f) => new RegExp(`^\\s*\\|\\s*${f}(?:_\\w+|\\s+\\w+)?\\s*=\\s*\\S`, 'im').test(wt)).length >= 2;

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

async function wikitextFor(title: string): Promise<{ url: string; wikitext: string; title: string } | null> {
  const pageUrl = `https://en.wikipedia.org/w/index.php?title=${encodeURIComponent(title)}&action=raw`;
  const wikitext = await fetchText(pageUrl);
  if (!wikitext) return null;
  const redirect = /^#REDIRECT\s*\[\[([^\]]+)\]\]/i.exec(wikitext);
  if (redirect) {
    const target = redirect[1].trim();
    const url = `https://en.wikipedia.org/w/index.php?title=${encodeURIComponent(target)}&action=raw`;
    const next = await fetchText(url);
    if (next) return { url, wikitext: next, title: target };
  }
  return { url: pageUrl, wikitext, title };
}

/**
 * Wikipedia infobox — the pragmatic spec source for real products.
 * CC BY-SA 4.0 content; the raw wikitext is returned for pure,
 * testable extraction in src/core/grounding.ts. Tries each search
 * hit until one carries dimension fields (a model-family article
 * has none; the generation article does).
 */
type GroundSourceRow = GroundResolution['sources'][number];
/** Model-family dims: the family's article links its generations/
 *  variants ("Mazda MX-5 (NA)"). The first linked sub-article carrying a
 *  dimensional infobox donates its spec — labeled 'variant', never
 *  silently exact. Shared by the Wikidata and Wikipedia resolvers. */
async function variantDims(articleTitle: string): Promise<{ source: GroundSourceRow; dimsFrom: NonNullable<GroundResolution['dimsFrom']>; wikitext: string } | null> {
  const linkUrl = `https://en.wikipedia.org/w/api.php?action=query&prop=links&pllimit=500&plnamespace=0&titles=${encodeURIComponent(articleTitle)}&format=json&formatversion=2`;
  const links = await fetchJson(linkUrl).catch(() => null) as { query?: { pages?: { links?: { title: string }[] }[] } } | null;
  const variants = (links?.query?.pages?.[0]?.links ?? [])
    .map((l) => l.title)
    .filter((t) => t.startsWith(`${articleTitle} `))
    .slice(0, 6);
  for (const vt of variants) {
    const wp = await wikitextFor(vt).catch(() => null);
    if (!wp || !hasRealDims(wp.wikitext)) continue;
    const vSrc = src(`enwiki-${vt}`, wp.url, `Wikipedia: ${vt}`, 'CC BY-SA 4.0', 'Wikipedia contributors', 'reference', { wikitext: wp.wikitext.slice(0, 80000) });
    return { source: vSrc, wikitext: wp.wikitext,
      dimsFrom: { entity: { id: `enwiki:${vt}`, label: vt }, relation: 'variant', sourceIds: [vSrc.id] } };
  }
  return null;
}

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
  // opensearch is fuzzier than wbsearchentities — "MX-5 Miata" returned
  // "MLM (IATA)". Same relevance gate: a title must carry the query's
  // tokens on word boundaries or it isn't the thing the user named.
  const res = relevanceRes(query);
  const good = rankByQueryFit(titles.filter((t) => relevant(res, t)), query);
  if (!good.length) return null;
  const sources = via ? [src('enwiki-search', via, 'Wikipedia search', 'CC BY-SA 4.0', 'Wikipedia contributors', 'reference', { titles: good })] : [];
  let identity = false;
  let identityTitle = '';
  for (const title of good.slice(0, 3)) {
    const wp = await wikitextFor(title).catch(() => null);
    if (!wp || !/\{\{\s*Infobox/i.test(wp.wikitext)) continue;
    const finalTitle = wp.title;
    if (!HAS_DIMS.test(wp.wikitext)) {
      // a model-family article ("Mazda MX-5", reached directly or via a
      // redirect like "Miata") links its generations — donate a variant's
      // real dims rather than stopping at bare identity
      const vd = await variantDims(finalTitle).catch(() => null);
      if (vd) {
        sources.push(vd.source);
        return {
          status: 'resolved', query, kind: /Infobox automobile/i.test(vd.wikitext) ? 'car' : 'object',
          candidates: good.map((t) => ({ id: `enwiki:${t}`, label: t, description: 'Wikipedia article' })),
          entity: { id: `enwiki:${finalTitle}`, label: finalTitle }, sources, dimsFrom: vd.dimsFrom,
        };
      }
      identity = true; identityTitle ||= finalTitle; continue;
    }
    sources.push(src(`enwiki-${finalTitle}`, wp.url, `Wikipedia: ${finalTitle}`, 'CC BY-SA 4.0', 'Wikipedia contributors', 'reference', { wikitext: wp.wikitext.slice(0, 80000) }));
    return {
      status: 'resolved', query, kind: /Infobox automobile/i.test(wp.wikitext) ? 'car' : 'object',
      candidates: good.map((t) => ({ id: `enwiki:${t}`, label: t, description: 'Wikipedia article' })),
      entity: { id: `enwiki:${finalTitle}`, label: finalTitle },
      sources,
    };
  }
  // a real article was found but carried no dimensional infobox —
  // identity confirmed, spec unknown.
  if (identity) return {
    status: 'identity', query,
    candidates: good.map((t) => ({ id: `enwiki:${t}`, label: t, description: 'Wikipedia article' })),
    entity: { id: `enwiki:${identityTitle}`, label: identityTitle }, sources,
  };
  return null;
}

export async function resolveGrounded(query: string): Promise<GroundResolution> {
  const cached = cache.get(query.toLowerCase());
  if (cached && Date.now() - cached.t < CACHE_MS) return cached.res;
  const res = await resolveGroundedUncached(query);
  // resolved/ambiguous/identity pin for the full TTL — they're stable
  // upstream facts. a clean not_found pins briefly; anything carrying
  // errors stays uncached so an upstream wobble self-heals on re-ask.
  if (res.status === 'resolved' || res.status === 'ambiguous' || res.status === 'identity')
    cache.set(query.toLowerCase(), { t: Date.now(), res });
  else if (res.status === 'not_found' && !res.errors?.length)
    cache.set(query.toLowerCase(), { t: Date.now() - (CACHE_MS - MISS_CACHE_MS), res });
  return res;
}

async function resolveGroundedUncached(query: string): Promise<GroundResolution> {
  const t0 = Date.now();
  const errors: string[] = [];
  const stripped = query.replace(/\b(19|20)\d{2}\b/g, '').replace(/\s{2,}/g, ' ').trim();
  // a leading article is syntax, not identity — "a Mazda MX-5" and
  // "a golden retriever" must search "Mazda MX-5" / "golden retriever";
  // the article word only poisons upstream search ranking
  const base = stripped || query;
  const noArt = base.replace(/^(?:a|an|the)\s+/i, '').trim() || base;
  const variants = [noArt];
  for (const v of [noArt, base]) {
    const ys = v.replace(/\b(19|20)\d{2}\b/g, '').replace(/\s{2,}/g, ' ').trim();
    if (ys && ys !== v && !variants.includes(ys)) variants.push(ys);
  }
  // `base` itself is never a variant — it differs from noArt only by
  // stopwords, which only poison upstream ranking
  // Search APIs need near-exact titles — "Porsche Cayenne Coupe" misses
  // the "Porsche Cayenne" article and "Nike Air Jordan 1" resolves to
  // "Nike Air" (the tech) instead of "Air Jordan". Try every contiguous
  // span grouped by length, longest first — all spans of a length run
  // before any resolve is accepted, so a same-level identity outranks
  // a disjoint resolve. Each variant is still resolved strictly by
  // retrieved data; only the MATCH breadth is widened.
  const words = (noArt || stripped || query).split(/\s+/);
  const STOP = new Set(['a', 'an', 'the', 'of', 'in', 'on', 'for', 'with', 'and', 'or', 'at', 'to']);
  const levels = new Map<number, string[]>();
  for (const q of variants) {
    const k = q.split(/\s+/).length;
    (levels.get(k) ?? levels.set(k, []).get(k)!).push(q);
  }
  for (let len = words.length - 1; len >= 1; len--)
    for (let i = 0; i + len <= words.length; i++) {
      const span = words.slice(i, i + len).join(' ');
      // stopword-only spans ("a", "the") are syntax, never entities
      if (span.split(/\s+/).every((w) => STOP.has(w.toLowerCase()) || w.length < 2)) continue;
      if (!variants.includes(span)) (levels.get(len) ?? levels.set(len, []).get(len)!).push(span);
    }
  // rate cap — a long query explodes combinatorially; cap the variant
  // count per level and overall so the ladder can't stampede upstream
  const capped = [...levels.entries()].sort((a, b) => b[0] - a[0])
    .flatMap(([, qs]) => qs.slice(0, 4))
    .slice(0, 14);
  const levelGroups = new Map<number, string[]>();
  for (const q of capped) {
    const k = q.split(/\s+/).length;
    (levelGroups.get(k) ?? levelGroups.set(k, []).get(k)!).push(q);
  }
  const bail = () => new Promise<null>((s) => { setTimeout(() => s(null), Math.max(0, TOTAL_MS - (Date.now() - t0))) });
  // A confirmed identity outranks a shorter disjoint resolve, and a
  // resolved hit BELOW the identity's span can donate its dimensions —
  // "Porsche Cayenne Coupe" inherits "Porsche Cayenne" dims as a parent.
  // The donation requires a strict word-prefix match on the identity's
  // label or query so "Nike Air" never parents "Air Jordan".
  const isPrefix = (child: string, parent: string) =>
    child.toLowerCase() === parent.toLowerCase() || child.toLowerCase().startsWith(`${parent.toLowerCase()} `);
  const asParent = (id: GroundResolution, parent: GroundResolution): GroundResolution => ({
    ...id, status: 'resolved', kind: parent.kind ?? id.kind,
    sources: [...id.sources, ...parent.sources],
    dimsFrom: { entity: parent.entity ?? { id: parent.query, label: parent.query }, relation: 'parent',
      sourceIds: parent.sources.map((s) => s.id) },
  });
  // an entity the user actually named has its whole label inside the
  // query's words — 'Air Jordan' ⊆ "nike air jordan 1", 'Nike Air Max'
  // doesn't ('max' was never asked for). Rank competing hits by it.
  const qWords = new Set(words.flatMap((x) => x.toLowerCase().split(/[^a-z0-9]+/)).filter(Boolean));
  const coverage = (h: GroundResolution) => {
    const lw = (h.entity?.label ?? '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    return lw.length ? lw.filter((x) => qWords.has(x)).length / lw.length : 0;
  };
  const best = (hs: GroundResolution[]) =>
    hs.reduce<GroundResolution | null>((a, b) => !a || coverage(b) > coverage(a) ? b : a, null);
  let identityHit: GroundResolution | null = null;
  for (const qs of [...levelGroups.values()].sort((a, b) => b[0].split(/\s+/).length - a[0].split(/\s+/).length)) {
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
    const identity = best(hits.filter((h) => h.status === 'identity'));
    const resolved = best(hits.filter((h) => h.status === 'resolved' || h.status === 'ambiguous'));
    const id: GroundResolution | null = identity ?? identityHit;
    if (resolved && id) {
      const lbl = resolved.entity?.label ?? resolved.query;
      if (isPrefix(id.entity?.label ?? id.query, lbl) || isPrefix(id.query, lbl)) return asParent(id, resolved);
      // same-level competition — an identity for a DIFFERENT, less-covered
      // entity must not outrank a resolved hit that matches the query
      // better ("MX-5 Miata": resolved "Mazda MX-5" beats identity
      // "Miata Beysolow"). Coverage decides; ties keep the identity.
      if (identity && coverage(resolved) > coverage(identity)) return resolved;
    }
    if (id) { identityHit ??= id; continue; }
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
