// Reference acquisition — find usable imagery for a resolved entity.
// Sources: Wikimedia Commons (imageinfo + extmetadata for license and
// attribution), the entity's own article/Wikidata image, user-supplied
// URLs. Everything carries provenance; anything without a clearly
// permitted license is rejected, never assumed.
//
// Permitted: public domain, CC0, CC BY, CC BY-SA (any version).
// Broader web image search stays OFF — it needs a licensing review;
// see docs/ACCURACY_PLAN.md.
import type { RefClassification, ViewType } from './classify';
import type { CAS, KV } from './store';
import { classifyImage, type ImageClassifier } from './classify';

export interface RefImage {
  url: string;                 // direct image URL (thumbnail when offered)
  descriptionUrl: string;      // file page — the attribution link
  title: string;
  license: string;             // normalized short name, e.g. 'CC BY-SA 4.0'
  author: string;
  attribution: string;         // ready-to-show credit line
  retrievedAt: string;
  source: 'commons' | 'wikipedia' | 'user';
  width?: number; height?: number;
  query?: string;              // which search phrase found it
  hash?: string;               // content hash once bytes are fetched
  classification?: RefClassification;
}

export interface AcquireDeps {
  getJson(url: string): Promise<unknown>;
  getBytes(url: string): Promise<Uint8Array>;
}

// Queries run in order — drawing-type imagery first, photos last.
export const QUERY_LADDER = (label: string) => [
  `${label} blueprint`, `${label} three view`, `${label} orthographic`,
  `${label} side view drawing`, `${label} drawing`, `${label} silhouette`, label,
];

/** Normalize a Commons LicenseShortName to a permitted license or null. */
export function permittedLicense(raw: unknown): string | null {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  if (/public domain/i.test(s) || /^PD\b/i.test(s)) return 'Public domain';
  if (/^CC0/i.test(s)) return 'CC0';
  // CC BY and CC BY-SA only — NC (non-commercial) and ND (no-derivatives)
  // clauses forbid the derived silhouettes this system produces.
  const m = /^CC BY(-SA)?[\s-]*(\d[\d.]*)?/i.exec(s);
  if (m && !/NC|ND/i.test(s)) return `CC BY${m[1] ?? ''} ${m[2] ?? ''}`.trim();
  return null;
}

const stripHtml = (s: string) => s.replace(/<[^>]+>/g, '').replace(/&#\d+;/g, ' ').replace(/\s+/g, ' ').trim();

interface IIInfo {
  url?: string; thumburl?: string; descriptionurl?: string;
  width?: number; height?: number;
  extmetadata?: Record<string, { value?: unknown }>;
}

function toRef(title: string, ii: IIInfo, source: RefImage['source'], query: string): { ref?: RefImage; reject?: { title: string; license: string } } {
  const meta = ii.extmetadata ?? {};
  const license = permittedLicense(meta.LicenseShortName?.value ?? meta.License?.value);
  if (!license) return { reject: { title, license: String(meta.LicenseShortName?.value ?? 'unknown') } };
  const url = ii.thumburl ?? ii.url;
  if (!url) return { reject: { title, license: 'no image url' } };
  const author = stripHtml(String(meta.Artist?.value ?? 'unknown'));
  return {
    ref: {
      url, descriptionUrl: ii.descriptionurl ?? url, title: title.replace(/^File:/, ''),
      license, author, attribution: `${title.replace(/^File:/, '')} — ${author} — ${license} — ${ii.descriptionurl ?? url}`,
      retrievedAt: new Date().toISOString(), source, query,
      width: ii.width, height: ii.height,
    },
  };
}

/** One Commons generator=search call → permitted refs + rejections. */
export async function commonsSearch(query: string, deps: AcquireDeps, limit = 6):
  Promise<{ refs: RefImage[]; rejected: { title: string; license: string }[] }> {
  const url = 'https://commons.wikimedia.org/w/api.php?action=query&format=json'
    + `&generator=search&gsrsearch=${encodeURIComponent(query)}&gsrnamespace=6&gsrlimit=${limit}`
    + '&prop=imageinfo&iiprop=url|extmetadata|size&iiurlwidth=512';
  const j = await deps.getJson(url) as { query?: { pages?: Record<string, { title?: string; imageinfo?: IIInfo[] }> } };
  const refs: RefImage[] = [], rejected: { title: string; license: string }[] = [];
  for (const p of Object.values(j.query?.pages ?? {})) {
    const ii = p.imageinfo?.[0];
    if (!ii || !p.title) continue;
    const { ref, reject } = toRef(p.title, ii, 'commons', query);
    if (ref) refs.push(ref); else if (reject) rejected.push(reject);
  }
  return { refs, rejected };
}

/** A single Commons file by title — used for article/Wikidata images (P18). */
export async function commonsFile(fileTitle: string, deps: AcquireDeps): Promise<RefImage | null> {
  const title = /^File:/i.test(fileTitle) ? fileTitle : `File:${fileTitle}`;
  const url = 'https://commons.wikimedia.org/w/api.php?action=query&format=json'
    + `&titles=${encodeURIComponent(title)}&prop=imageinfo&iiprop=url|extmetadata|size&iiurlwidth=512`;
  const j = await deps.getJson(url) as { query?: { pages?: Record<string, { imageinfo?: IIInfo[] }> } };
  const ii = Object.values(j.query?.pages ?? {})[0]?.imageinfo?.[0];
  return ii ? toRef(title, ii, 'wikipedia', '').ref ?? null : null;
}

/** User-supplied imagery — always permitted (it's the user's own choice),
    honestly labeled as such. */
export function userRef(url: string, note = 'user-supplied image'): RefImage {
  return {
    url, descriptionUrl: url, title: note, license: 'user-supplied',
    author: 'the user', attribution: `${note} — ${url}`,
    retrievedAt: new Date().toISOString(), source: 'user',
  };
}

export interface AcquireResult {
  candidates: RefImage[];
  rejected: { title: string; license: string }[];
  errors: string[];
}

/**
 * Full acquisition for an entity label: each ladder query in order,
 * deduped by description URL. Failures land in `errors` — a failed
 * query skips to the next, it doesn't sink the search.
 */
export async function acquireReferences(
  entityLabel: string, deps: AcquireDeps,
  opts: { maxQueries?: number; perQuery?: number; articleImage?: string; userUrls?: string[] } = {},
): Promise<AcquireResult> {
  const out: AcquireResult = { candidates: [], rejected: [], errors: [] };
  const seen = new Set<string>();
  const add = (ref: RefImage) => { if (!seen.has(ref.descriptionUrl)) { seen.add(ref.descriptionUrl); out.candidates.push(ref); } };
  if (opts.articleImage) {
    try { const r = await commonsFile(opts.articleImage, deps); if (r) add(r); }
    catch (e) { out.errors.push(`article image: ${(e as Error).message}`); }
  }
  for (const q of QUERY_LADDER(entityLabel).slice(0, opts.maxQueries ?? 4)) {
    try {
      const { refs, rejected } = await commonsSearch(q, deps, opts.perQuery ?? 6);
      refs.forEach(add); out.rejected.push(...rejected);
      if (out.candidates.length >= 6) break;   // enough — later queries are photo fallbacks
    } catch (e) { out.errors.push(`${q}: ${(e as Error).message}`); }
  }
  for (const u of opts.userUrls ?? []) add(userRef(u));
  return out;
}

// ── ranking ──────────────────────────────────────────────────

const VIEW_SCORE: Record<ViewType, number> = { side: 0, front: 0, top: 0, 'three-quarter': -4, other: -12 };

function score(c: RefClassification): number {
  let s = 0;
  if (!c.containsEntity) return -100;
  s += VIEW_SCORE[c.viewType];
  s += c.confidence * 5;
  if (c.kind === 'drawing') s += 3;            // drawings fit cleaner → higher tier
  if (c.hasCleanBackground) s += 2;
  return s;
}

/**
 * Pick the best image per orthographic view. Candidates without a
 * usable classification are ranked last (score −50) — still honest,
 * just deprioritized, never fabricated.
 */
export function rankByView(candidates: RefImage[]): Partial<Record<'side' | 'front' | 'top', RefImage>> {
  const best: Partial<Record<'side' | 'front' | 'top', { ref: RefImage; s: number }>> = {};
  for (const ref of candidates) {
    const c = ref.classification;
    if (c && !c.containsEntity) continue;   // model says it isn't the subject — never rank it
    const s = c ? score(c) : -50;
    const view = c?.viewType;
    if (view !== 'side' && view !== 'front' && view !== 'top') continue;
    const cur = best[view];
    if (!cur || s > cur.s) best[view] = { ref, s };
  }
  const out: Partial<Record<'side' | 'front' | 'top', RefImage>> = {};
  for (const v of ['side', 'front', 'top'] as const) if (best[v]) out[v] = best[v]!.ref;
  return out;
}

/**
 * Fetch + classify candidates: bytes → CAS (content-addressed) →
 * classification → KV (keyed by image hash). Network failures drop the
 * candidate honestly — an unfetchable image can't be a reference.
 */
export async function classifyCandidates(
  candidates: RefImage[], entityLabel: string,
  deps: AcquireDeps, classify: ImageClassifier, cas: CAS, kv: KV,
): Promise<RefImage[]> {
  const out: RefImage[] = [];
  for (const ref of candidates.slice(0, 12)) {
    try {
      const bytes = await deps.getBytes(ref.url);
      const hash = cas.put(bytes);
      ref.hash = hash;
      const mediaType = /\.svg/i.test(ref.url) ? 'image/svg+xml' : /\.png/i.test(ref.url) ? 'image/png' : 'image/jpeg';
      const cls = await classifyImage(bytes, mediaType, entityLabel, classify, kv);
      if (cls) ref.classification = cls;
      out.push(ref);
    } catch { /* unfetchable — drop, don't guess */ }
  }
  return out;
}
