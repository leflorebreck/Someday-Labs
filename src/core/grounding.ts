// Published facts and explicit assumptions, never an LLM's remembered specs.
import type { WorldObject, WorldState } from './types';
import { formTransforms, transformedBounds } from './formLayout';
import { catalogObjects, type CatalogSpec } from './catalog';

export type GroundValue = number | string | number[][] | null;
export interface GroundSource {
  id: string; url: string; title: string; retrievedAt: string;
  license: string; attribution: string; role: 'manufacturer' | 'structured' | 'reference';
}
export interface GroundFact {
  value: GroundValue; sourceId: string; evidence: string; confidence: number;
}
export interface GroundProperty {
  key: string; label: string; unit: string; value: GroundValue;
  origin: 'sourced' | 'derived' | 'assumed'; confidence: number;
  evidence: GroundFact[]; note: string; required?: boolean; tolerance?: number;
  conflict?: boolean; overridden?: boolean;
}
export interface Grounding {
  version: 1; mode: 'grounded' | 'free'; query: string;
  entity: { id: string; label: string; kind: 'car' | 'object' | 'block' };
  status: 'ready' | 'needs_input' | 'not_found' | 'unavailable' | 'built';
  sources: GroundSource[]; properties: GroundProperty[];
  candidates: { id: string; label: string; description: string }[];
  notices: string[]; ownedIds: string[];
  /** Built-in knowledge for ordinary concepts — dims and components
      that never needed retrieval. Absent on retrieved records. */
  catalog?: CatalogSpec;
  /** Build outcome, recorded on the spec — 'failed' means zero objects
      were emitted (previous world untouched, reason stated), 'approximation'
      means the build fell below the minimum part count or fell back to a
      generic envelope part (reason recorded, tier downgraded, never 'built'). */
  buildResult?: { status: 'built' | 'approximation' | 'failed'; parts: number; reason?: string };
  verification?: { key: string; passed: boolean; detail: string }[];
}
export const groundId = (text: string) => encodeURIComponent(text).replace(/%/g, '_');
export const blankGrounding = (query: string): Grounding => ({
  version: 1, mode: 'grounded', query,
  entity: { id: groundId(query), label: query, kind: 'object' },
  status: 'needs_input', sources: [], properties: [], candidates: [], notices: [], ownedIds: [],
});
export const missingProperty = (key: string, label: string, unit: string, required = false): GroundProperty =>
  ({ key, label, unit, required, value: null, origin: 'assumed', confidence: 0, evidence: [], note: 'Not found in retrieved sources.', tolerance: 0.01 });

/** Conflicts retain every candidate. No averaging incompatible variants. */
export function reconcileProperty(p: GroundProperty, facts: GroundFact[]): GroundProperty {
  const ranked = [...facts].sort((a, b) => b.confidence - a.confidence);
  if (!ranked.length) return p;
  const value = ranked[0].value;
  const conflict = ranked.some((f) => typeof value === 'number' && typeof f.value === 'number'
    ? Math.abs(f.value - value) > Math.max(1e-8, Math.abs(value) * (p.tolerance ?? 0.01))
    : JSON.stringify(f.value) !== JSON.stringify(value));
  return { ...p, value, origin: 'sourced', evidence: ranked, confidence: ranked[0].confidence,
    conflict, note: conflict ? 'Conflicting published values. Choose a variant or override this value.'
      : 'Highest-confidence retrieved value; equivalent observations retained.' };
}
export function readiness(g: Grounding): Grounding['status'] {
  if (!g.properties.length || g.candidates.length > 1) return 'needs_input';
  return g.properties.some((p) => p.required && (p.value === null || p.conflict && !p.overridden))
    ? 'needs_input' : 'ready';
}
export function overrideGrounding(g: Grounding, key: string, value: GroundValue): Grounding {
  const next = structuredClone(g);
  const p = next.properties.find((p) => p.key === key);
  if (!p) throw new Error('Unknown property');
  if (p.unit === 'm' || p.unit === 'kg') {
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > 1e6)
      throw new Error('Enter a positive finite value in the displayed units.');
  }
  p.value = value; p.overridden = true; p.origin = 'assumed'; p.confidence = 1;
  p.note = 'User override; confidence is in the stated choice, not external verification.';
  next.status = readiness(next); next.verification = undefined;
  return next;
}
/** Re-grounding cannot erase user choices, estimates or derivations. */
export function mergeGrounding(old: Grounding, fresh: Grounding): Grounding {
  if (old.entity.id !== fresh.entity.id) throw new Error('Resolve the same entity before re-grounding.');
  const next = structuredClone(fresh);
  next.mode = old.mode; next.ownedIds = [...old.ownedIds];
  next.sources = [...new Map([...old.sources, ...fresh.sources].map((s) => [s.id, s])).values()];
  next.properties = old.properties.map((p) => {
    const incoming = fresh.properties.find((q) => q.key === p.key);
    return !p.overridden && p.origin === 'sourced' && incoming?.origin === 'sourced' ? incoming : p;
  });
  next.properties.push(...fresh.properties.filter((p) => !old.properties.some((q) => q.key === p.key)));
  next.status = readiness(next);
  return next;
}

export function groundingProblem(g: Grounding): string | null {
  if (!g || g.version !== 1 || !['grounded', 'free'].includes(g.mode) ||
    !g.entity?.id || typeof g.query !== 'string' || !Array.isArray(g.properties) ||
    !Array.isArray(g.sources) || !Array.isArray(g.candidates) || !Array.isArray(g.ownedIds) ||
    g.properties.length > 1000 || g.sources.length > 100) return 'Invalid grounding record.';
  const ids = new Set(g.sources.map((s) => s.id));
  for (const s of g.sources) {
    if (!/^https:\/\//.test(s.url) || !Number.isFinite(Date.parse(s.retrievedAt)) || !s.license || !s.attribution)
      return 'Every source needs an HTTPS URL, retrieval date, license and attribution.';
  }
  for (const p of g.properties) {
    if (!p.key || !p.unit || !['sourced', 'derived', 'assumed'].includes(p.origin) ||
      !Number.isFinite(p.confidence) || p.confidence < 0 || p.confidence > 1 ||
      typeof p.value === 'number' && !Number.isFinite(p.value) ||
      !Array.isArray(p.evidence)) return 'Invalid property or units.';
    if (p.origin === 'sourced' && !p.evidence.length) return 'A sourced value needs evidence.';
    if (p.evidence.some((e) => !ids.has(e.sourceId) || !e.evidence)) return 'Property evidence references a missing source.';
    if (Array.isArray(p.value) && (p.value.length > 1000 || p.value.some((p) =>
      !Array.isArray(p) || p.length !== 2 || !p.every(Number.isFinite)))) return 'Invalid footprint coordinates.';
    if (p.required && p.value !== null && (p.unit === 'm' || p.unit === 'kg') &&
      (typeof p.value !== 'number' || p.value <= 0 || p.value > 1e6)) return 'Required dimensions must be positive and finite.';
  }
  return null;
}

/** Local tangent-plane projection; source coordinates remain WGS84. */
export function projectFootprint(points: number[][], origin: number[]): [number, number][] {
  const r = 6371008.8, rad = Math.PI / 180;
  return points.map(([lon, lat]) => [(lon - origin[0]) * rad * r * Math.cos(origin[1] * rad), -(lat - origin[1]) * rad * r]);
}
export function groundedObjects(g: Grounding): WorldObject[] {
  const error = groundingProblem(g);
  if (error) throw new Error(error);
  if (readiness(g) !== 'ready') throw new Error('Resolve missing required values and conflicts before building.');
  if (g.catalog) return catalogObjects(g);
  const value = (key: string) => g.properties.find((p) => p.key === key)?.value;
  const prefix = `ground-${groundId(g.entity.id)}`;
  const object = (id: string, name: string, size: [number, number, number], position: [number, number, number],
    material = 'matte paint'): WorldObject => ({
    id: `${prefix}-${id}`, kind: 'object', name, descriptors: [],
    spatial: { version: 1, units: 'm' }, material,
    form: { shape: 'box', size, position, bevel: 0 },
    groundingKeys: g.properties.map((p) => p.key),
  });
  if (g.entity.kind === 'block') {
    const footprints = g.properties.filter((p) => p.key.endsWith('.footprint'));
    if (!footprints.length) throw new Error('No building footprints were retrieved.');
    const all = footprints.flatMap((p) => p.value as number[][]);
    const origin = [all.reduce((s, p) => s + p[0], 0) / all.length, all.reduce((s, p) => s + p[1], 0) / all.length];
    return footprints.map((p) => {
      const id = p.key.replace('.footprint', '');
      const ring = projectFootprint(p.value as number[][], origin);
      const lo = [Math.min(...ring.map((p) => p[0])), Math.min(...ring.map((p) => p[1]))];
      const hi = [Math.max(...ring.map((p) => p[0])), Math.max(...ring.map((p) => p[1]))];
      const cx = (lo[0] + hi[0]) / 2, cz = (lo[1] + hi[1]) / 2;
      const height = value(`${id}.height`) as number;
      const o = object(id, p.label, [hi[0] - lo[0], height, hi[1] - lo[1]], [cx, height / 2, cz], 'concrete');
      o.form!.shape = 'extrusion'; o.form!.profile = ring.map(([x, z]) => [x - cx, z - cz]);
      o.groundingKeys = [p.key, `${id}.height`];
      return o;
    });
  }
  const [l, h, w] = ['length', 'height', 'width'].map((k) => value(k) as number);
  if (![l, h, w].every((n) => Number.isFinite(n) && n > 0)) throw new Error('Length, width and height are required.');
  if (g.entity.kind !== 'car') return [object('body', g.entity.label, [l, h, w], [0, h / 2, 0])];
  // The envelope is factual (length/width/height, wheelbase when sourced);
  // the bodywork is a generic low-car silhouette inside it — honestly
  // flagged assumed, not manufacturer CAD.
  const wb = (g.properties.find((p) => p.key === 'wheelbase' && typeof p.value === 'number')?.value as number | undefined) ?? l * 0.59;
  const wheelD = h * 0.52, wheelW = wheelD * 0.33;
  const track = w - wheelW;          // tire outer faces flush with the spec width
  const bodyW = w * 0.84;            // body sits inboard of the wheels, like a real car
  // side profile, envelope fractions: x = -0.5 nose → +0.5 tail, y = fraction of height
  const lower: [number, number][] = [
    [-0.50, 0.30], [-0.46, 0.20], [-0.34, 0.15], [-0.05, 0.14], [0.28, 0.15], [0.42, 0.20],
    [0.50, 0.30], [0.50, 0.42], [0.44, 0.50], [0.30, 0.56], [0.05, 0.58], [-0.22, 0.56], [-0.40, 0.50], [-0.50, 0.40]];
  const glass: [number, number][] = [
    [0.02, 0.52], [0.30, 0.52], [0.34, 0.56], [0.28, 0.86], [0.20, 0.97], [0.02, 1.0], [-0.10, 0.94], [-0.04, 0.60]];
  const body = object('body', `${g.entity.label} body (assumed shape)`, [l, h, bodyW], [0, h / 2, 0], 'navy paint');
  body.form!.shape = 'silhouette'; body.form!.bevel = Math.min(w, h) * 0.06;
  // The bevel expands the extrude past the declared size — pre-shrink the
  // profile so the RENDERED bounds stay inside the sourced envelope and
  // detail parts can sit flush on the real faces.
  const fit = (bev: number) => (pts: [number, number][]) =>
    pts.map(([x, y]) => [x * (1 - 2 * bev / l), y * (1 - 2 * bev / h) + bev / h] as [number, number]);
  body.form!.profile = fit(body.form!.bevel!)(lower);
  // wheel arches — normalized-space ellipses that become circular in world
  const arch = (cx: number): [number, number][] => {
    // open through the sill with a clean margin — a shallow dip gives
    // tangential crossings that shade as slivers. The hole floor stays
    // bevel+margin above ground: the bevel ring expands the hole downward
    // and would otherwise hang geometry below the floor plane
    const pts: [number, number][] = [], ry = wheelD * 0.53 / h, rx = wheelD * 0.6 / l,
      cy = (body.form!.bevel! + 0.02) / h + ry;
    for (let i = 0; i <= 20; i++) { const t = i / 20 * Math.PI * 2; pts.push([cx + rx * Math.cos(t), cy + ry * Math.sin(t)]) }
    return pts;
  };
  body.form!.profileHoles = [arch(-wb / (2 * l)), arch(wb / (2 * l))];
  const cabin = object('cabin', 'greenhouse (assumed shape)', [l, h, bodyW * 0.86], [0, h / 2, 0], 'smoked glass');
  cabin.form!.shape = 'silhouette'; cabin.form!.bevel = w * 0.02; cabin.form!.profile = fit(cabin.form!.bevel)(glass);
  const wheels = [-1, 1].flatMap((x) => [-1, 1].flatMap((z) => {
    const tire = object(`tire-${x}-${z}`, `tire ${x},${z} (assumed size)`,
      [wheelD, wheelW, wheelD], [x * wb / 2, wheelD / 2, z * track / 2], 'rubber');
    tire.form!.shape = 'cylinder'; tire.form!.rotation = [Math.PI / 2, 0, 0];
    const rim = object(`rim-${x}-${z}`, `rim ${x},${z} (assumed size)`,
      [wheelD * 0.55, wheelW * 1.02, wheelD * 0.55], [x * wb / 2, wheelD / 2, z * track / 2], 'brushed steel');
    rim.form!.shape = 'cylinder'; rim.form!.rotation = [Math.PI / 2, 0, 0];
    return [tire, rim];
  }));
  // Detail cues inside the same sourced envelope — generic roadster
  // features, every one labeled assumed.
  const noseX = -l / 2, tailX = l / 2;
  // nose/tail have a near-vertical rendered face at ±l/2 between
  // y≈0.40–0.51 m — details sit proud by ~1 cm, inside the 1% dim budget
  const grille = object('grille', 'grille (assumed detail)', [0.5, 0.12, 0.03],
    [noseX + 0.005, 0.45, 0], 'black plastic');
  grille.form!.shape = 'fin';
  grille.form!.profile = [[-0.26, 0.06], [0.26, 0.06], [0.18, -0.06], [-0.18, -0.06]];
  grille.form!.rotation = [0, Math.PI / 2, 0];
  const lamps = [-1, 1].map((z) => {
    const lamp = object(`headlamp-${z}`, `headlamp ${z} (assumed detail)`, [0.42, 0.035, 0.16],
      [-l * 0.4, 0.645, z * bodyW * 0.36], 'smoked glass');
    lamp.form!.rotation = [0, 0, 0.3];
    return lamp;
  });
  const tails = [-1, 1].map((z) => object(`tail-${z}`, `taillamp ${z} (assumed detail)`, [0.03, 0.06, 0.15],
    [tailX + 0.001, 0.46, z * bodyW * 0.37], 'red glass'));
  const mirrors = [-1, 1].flatMap((z) => [
    object(`mirror-stalk-${z}`, `mirror stalk ${z} (assumed detail)`, [0.018, 0.05, 0.07],
      [-l * 0.092, 0.67, z * (bodyW / 2 + 0.03)], 'navy paint'),
    object(`mirror-${z}`, `mirror ${z} (assumed detail)`, [0.03, 0.06, 0.11],
      [-l * 0.095, 0.71, z * (bodyW / 2 + 0.05)], 'navy paint'),
  ]);
  const hoops = [-1, 1].map((z) => {
    const hoop = object(`hoop-${z}`, `headrest hoop ${z} (assumed detail)`, [0.16, 0.07, 0.13],
      [l * 0.33, 0.71, z * bodyW * 0.19], 'navy paint');
    hoop.form!.bevel = 0.03;
    return hoop;
  });
  const rocker = object('rocker', 'rocker trim (assumed detail)', [wb * 0.8, h * 0.05, bodyW * 0.98],
    [0, h * 0.1, 0], 'black plastic');
  const diffuser = object('diffuser', 'rear diffuser (assumed detail)', [0.5, h * 0.09, bodyW * 0.55],
    [tailX - 0.28, h * 0.12, 0], 'black plastic');
  const exhaust = object('exhaust', 'exhaust tip (assumed detail)', [0.055, 0.1, 0.055],
    [tailX - 0.16, h * 0.11, bodyW * 0.28], 'chrome');
  exhaust.form!.shape = 'cylinder'; exhaust.form!.rotation = [0, 0, Math.PI / 2];
  return [body, cabin, grille, ...lamps, ...tails, ...mirrors, ...hoops, rocker, diffuser, exhaust, ...wheels];
}

export function verifyGrounding(w: WorldState, g: Grounding): NonNullable<Grounding['verification']> {
  const expected = groundedObjects(g), transforms = formTransforms(w);
  const checks: NonNullable<Grounding['verification']> = [];
  if (g.entity.kind === 'block') {
    for (const e of expected) {
      const actual = w.objects.find((o) => o.id === e.id);
      checks.push({ key: e.name, passed: !!actual && JSON.stringify(actual.form) === JSON.stringify(e.form)
        && JSON.stringify(transforms.get(e.id)?.position) === JSON.stringify(e.form!.position),
      detail: 'Projected source polygon, placement and height must match the authored extrusion.' });
    }
  } else {
    const bounds = expected.map((e) => {
      const o = w.objects.find((o) => o.id === e.id);
      return o?.form && transforms.has(o.id) ? transformedBounds(o.form, transforms.get(o.id)!) : null;
    });
    for (const [key, axis] of [['length', 0], ['height', 1], ['width', 2]] as const) {
      const p = g.properties.find((p) => p.key === key)!;
      const measured = bounds.every(Boolean) ? Math.max(...bounds.map((b) => b!.max[axis])) - Math.min(...bounds.map((b) => b!.min[axis])) : NaN;
      checks.push({ key, passed: Math.abs(measured - (p.value as number)) <= (p.value as number) * Math.min(p.tolerance ?? 0.01, 0.01),
        detail: `${key}: built ${measured} m; spec ${p.value} m; tolerance ≤1%.` });
    }
  }
  return checks;
}

// ─── retrieval seam ─────────────────────────────────────────
// The server endpoint returns raw upstream payloads with provenance;
// extraction below is pure and runs identically in tests.

export interface GroundResolution {
  status: 'resolved' | 'identity' | 'ambiguous' | 'not_found' | 'unavailable';
  query: string;
  kind?: Grounding['entity']['kind'];
  candidates: Grounding['candidates'];
  sources: (GroundSource & { data: unknown })[];
  entity?: { id: string; label: string };
  errors?: string[];
}

/** Test seam: set to bypass HTTP in node/browser tests. */
export async function resolveGrounding(query: string): Promise<GroundResolution> {
  const hook = (globalThis as { __IMAGINE_GROUND_RESOLVE__?: (q: string) => Promise<GroundResolution> }).__IMAGINE_GROUND_RESOLVE__;
  if (hook) return hook(query);
  if (typeof fetch !== 'function' || typeof window === 'undefined')
    return { status: 'unavailable', query, candidates: [], sources: [], errors: ['no fetch/window — node context'] };
  try {
    const r = await fetch('/api/imagine/ground', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query }),
      signal: AbortSignal.timeout(45000),
    });
    if (r.status === 404)
      return { status: 'unavailable', query, candidates: [], sources: [], errors: ['POST /api/imagine/ground → 404 — the dev server predates grounded creation. Restart it (npm run dev).'] };
    if (!r.ok) return { status: 'unavailable', query, candidates: [], sources: [], errors: [`ground endpoint HTTP ${r.status}`] };
    return r.json();
  } catch (e) {
    return { status: 'unavailable', query, candidates: [], sources: [], errors: [`ground endpoint unreachable: ${(e as Error).message}`] };
  }
}

interface WikidataClaim { mainsnak?: { datavalue?: { value?: { amount?: string; unit?: string } } } }
const WIKIDATA_METRIC: Record<string, { key: string; label: string; required?: boolean }> = {
  P2043: { key: 'length', label: 'length', required: true },
  P2049: { key: 'width', label: 'width', required: true },
  P2048: { key: 'height', label: 'height', required: true },
  P2052: { key: 'topSpeed', label: 'top speed' },
  P2067: { key: 'mass', label: 'kerb mass' },
  P2109: { key: 'power', label: 'power' },
};
const WIKIDATA_UNIT: Record<string, { unit: string; factor: number }> = {
  'http://www.wikidata.org/entity/Q11573': { unit: 'm', factor: 1 },       // metre
  'http://www.wikidata.org/entity/Q174728': { unit: 'm', factor: 0.01 },   // centimetre
  'http://www.wikidata.org/entity/Q174789': { unit: 'm', factor: 0.001 },  // millimetre
  'http://www.wikidata.org/entity/Q11570': { unit: 'kg', factor: 1 },      // kilogram
  'http://www.wikidata.org/entity/Q191118': { unit: 'kg', factor: 907.18474 }, // short ton
  'http://www.wikidata.org/entity/Q80811': { unit: 'km/h', factor: 1 },    // km/h
  'http://www.wikidata.org/entity/Q180154': { unit: 'km/h', factor: 1.609344 }, // mph
  'http://www.wikidata.org/entity/Q2101': { unit: 'kW', factor: 100 },     // metric hp → kW
  'http://www.wikidata.org/entity/Q223399': { unit: 'kW', factor: 74.57 }, // hp → kW
  'http://www.wikidata.org/entity/Q723': { unit: 'kW', factor: 0.001 },    // watt → kW
};

export function extractSpec(res: GroundResolution): Grounding {
  const g = blankGrounding(res.query);
  g.sources = res.sources.map(({ data: _data, ...s }) => s);
  // candidates >1 means unresolved identity; once the resolver has picked
  // an entity the alternates are informational, not ambiguity.
  g.candidates = res.status === 'ambiguous' ? res.candidates
    : res.status === 'identity' && res.candidates.length ? res.candidates
    : res.entity ? [{ id: res.entity.id, label: res.entity.label, description: 'resolved' }] : res.candidates;
  if (res.entity) g.entity = { ...res.entity, kind: res.kind ?? 'object' };
  if (res.kind) g.entity.kind = res.kind;
  if (res.status === 'ambiguous') { g.status = 'needs_input'; g.notices.push('Several real entities match — pick the one you mean.'); return g }
  if (res.status === 'identity') {
    g.status = 'needs_input';
    g.notices.push(`“${res.entity?.label ?? res.query}” is a real thing — no published dimensions found. Enter the key measurements, or imagine freely.`);
    return g;
  }
  if (res.status !== 'resolved') {
    g.status = res.status === 'not_found' ? 'not_found' : 'unavailable';
    g.notices.push(res.status === 'not_found'
      ? `No published specification found for “${res.query}”. Falling back to free imagination.`
      : 'Retrieval is unavailable right now — nothing was invented. Try again or imagine freely.');
    for (const e of res.errors ?? []) g.notices.push(`  ${e}`);
    return g;
  }
  const raw = new Map(res.sources.map((s) => [s.id, s.data]));
  if (res.kind === 'block') {
    interface OsmWay { id: number; tags?: Record<string, string>; geometry?: { lat: number; lon: number }[] }
    const osm = raw.get('overpass') as { elements?: OsmWay[] } | undefined;
    const els: OsmWay[] = osm?.elements ?? [];
    for (const [i, el] of els.entries()) {
      const id = `b${i}`, name = el.tags?.name ?? `building ${i + 1}`;
      const ring = (el.geometry ?? []).map((p: { lon: number; lat: number }) => [p.lon, p.lat]);
      g.properties.push(reconcileProperty(
        { key: `${id}.footprint`, label: `${name} footprint`, unit: 'WGS84°', value: null, origin: 'assumed', confidence: 0, evidence: [], note: '' },
        [{ value: ring, sourceId: 'overpass', evidence: `way/${el.id} geometry (${ring.length} nodes)`, confidence: 0.95 }]));
      const h = parseFloat(el.tags?.height ?? '');
      const levels = parseFloat(el.tags?.['building:levels'] ?? '');
      if (Number.isFinite(h)) g.properties.push(reconcileProperty(
        { key: `${id}.height`, label: `${name} height`, unit: 'm', value: null, origin: 'assumed', confidence: 0, evidence: [], note: '', tolerance: 0.01 },
        [{ value: h, sourceId: 'overpass', evidence: `way/${el.id} height=${h}`, confidence: 0.9 }]));
      else if (Number.isFinite(levels)) g.properties.push(
        { key: `${id}.height`, label: `${name} height`, unit: 'm', value: levels * 3, origin: 'derived', confidence: 0.7,
          evidence: [{ value: levels, sourceId: 'overpass', evidence: `way/${el.id} building:levels=${levels}`, confidence: 0.9 }],
          note: `Derived: ${levels} storeys × 3 m — not a measured height.`, tolerance: 0.2 });
      else g.properties.push({ ...missingProperty(`${id}.height`, `${name} height`, 'm'), tolerance: 0.05 });
    }
    g.status = readiness(g);
    if (g.status === 'needs_input') g.notices.push('Some buildings have no published height — assumed heights are flagged; proceed or enter values.');
    return g;
  }
  // product/vehicle: gather facts per key from every retrieved source —
  // Wikipedia infoboxes (CC BY-SA) and Wikidata claims (CC0) alike.
  const facts = new Map<string, GroundFact[]>();
  const fact = (key: string, f: GroundFact) => facts.set(key, [...(facts.get(key) ?? []), f]);
  const labels = new Map<string, string>();
  const keyUnits = new Map<string, string>();
  const CANON: Record<string, string> = { length: 'length', width: 'width', height: 'height', wheelbase: 'wheelbase',
    // buildings report height under their own field names — each becomes
    // a competing height candidate, and disagreements stay visible
    architectural: 'height', 'architectural height': 'height', antenna_spire: 'height', roof: 'height', tip: 'height',
    weight: 'mass', 'kerb weight': 'mass', 'curb weight': 'mass', diameter: 'diameter', power: 'power', 'top speed': 'topSpeed' };
  // unit token → [canonical unit, factor]
  const UNITS: Record<string, [string, number]> = {
    mm: ['m', .001], cm: ['m', .01], m: ['m', 1], km: ['m', 1000], in: ['m', .0254], ft: ['m', .3048],
    kg: ['kg', 1], g: ['kg', .001], lb: ['kg', .45359237], t: ['kg', 1000],
    'km/h': ['km/h', 1], mph: ['km/h', 1.609344], 'm/s': ['km/h', 3.6], kn: ['km/h', 1.852],
    kw: ['kW', 1], hp: ['kW', .7457], ps: ['kW', .7355], w: ['kW', .001],
    l: ['L', 1], ml: ['L', .001], cc: ['L', .001], s: ['s', 1], min: ['s', 60],
  };
  /** Parse one infobox value into measured facts (any recognized unit). */
  const parseValue = (param: string, raw: string, sourceId: string) => {
    const key = CANON[param.toLowerCase()] ?? `ib.${param.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')}`;
    labels.set(key, param.toLowerCase());
    const convs = [...raw.matchAll(/\{\{(?:convert|cvt)\s*\|([^}]*)\}\}/gi)];
    const unitRe = Object.keys(UNITS).sort((a, b) => b.length - a.length).join('|');
    const seen = new Set<string>();
    const push = (nums: number[], unitToken: string, range: boolean) => {
      const c = UNITS[unitToken.toLowerCase()];
      if (!c || !nums.length) return;
      keyUnits.set(key, c[0]);
      const value = +(nums.length > 1 ? (nums[0] + nums[nums.length - 1]) / 2 * c[1] : nums[0] * c[1]).toFixed(4);
      const tag = `${key}:${value}`;
      if (seen.has(tag)) return;
      seen.add(tag);
      // readable evidence: collapse wikitext noise to one clean line
      const rawClean = raw.replace(/\{\{convert\|([^|}]+)\|([^|}]+)[^}]*\}\}/g, '$1 $2')
        .replace(/<ref[^>]*>[\s\S]*?<\/ref>/g, '').replace(/<ref[^/>]*\/>/g, '')
        .replace(/[{}[\]']+/g, ' ').replace(/\s+/g, ' ').trim();
      fact(key, { value, sourceId,
        evidence: `${param} = ${rawClean.slice(0, 80)}${range ? ` (range ${nums.join('–')})` : ''}`, confidence: 0.8 });
    };
    if (convs.length) {
      for (const conv of convs) {
        const args = conv[1].split('|').map((a) => a.trim());
        const all = args.filter((a) => /^[\d.,]+$/.test(a)).map((a) => parseFloat(a.replace(/,/g, '')));
        const range = args.some((a) => /^(to|-|–|and)$/i.test(a));
        // {{convert|3915|mm|in|abbr=on|1}} — trailing numbers are
        // precision flags, not range endpoints
        push(range ? [all[0], all[1] ?? all[0]] : all.slice(0, 1),
          args.find((a) => new RegExp(`^(${unitRe})$`, 'i').test(a)) ?? '', range);
      }
    } else {
      const txt = raw.replace(/,/g, '');
      const r = new RegExp(`(\\d+(?:\\.\\d+)?)\\s*(?:-|–|to)\\s*(\\d+(?:\\.\\d+)?)\\s*(${unitRe})\\b`, 'i').exec(txt);
      if (r) push([+r[1], +r[2]], r[3], true);
      else {
        const single = new RegExp(`(\\d+(?:\\.\\d+)?)\\s*(${unitRe})\\b`, 'i').exec(txt);
        if (single) push([+single[1]], single[2], false);
      }
    }
    return key;
  };

  for (const s of res.sources.filter((s) => s.id.startsWith('enwiki-'))) {
    const wt = (s.data as { wikitext?: string })?.wikitext ?? '';
    // canonical fields first (weight spans multi-line template lists);
    // some infoboxes indent fields a space — `^\s*\|`, never `^\|`
    for (const [re, param] of [
      [/^\s*\|\s*length\s*=\s*(.+)$/im, 'length'],
      [/^\s*\|\s*width\s*=\s*(.+)$/im, 'width'],
      [/^\s*\|\s*height\s*=\s*(.+)$/im, 'height'],
      // buildings name their height field differently — each alias becomes
      // a competing candidate so disagreements stay visible
      [/^\s*\|\s*architectural(?:[_ ]height)?\s*=\s*(.+)$/im, 'height'],
      [/^\s*\|\s*antenna[_ ]spire\s*=\s*(.+)$/im, 'height'],
      [/^\s*\|\s*roof\s*=\s*(.+)$/im, 'height'],
      [/^\s*\|\s*tip\s*=\s*(.+)$/im, 'height'],
      [/^\s*\|\s*wheelbase\s*=\s*(.+)$/im, 'wheelbase'],
      [/^\s*\|\s*(?:kerb|curb)?\s*weight\s*=\s*([\s\S]{1,2000}?)(?=\n\s*\|)/im, 'weight'],
    ] as const) {
      const raw = re.exec(wt)?.[1]; if (raw) parseValue(param, raw, s.id);
    }
    // every other infobox field with explicit units — the mechanism
    // works with anything, not a fixed schema
    for (const m of wt.matchAll(/^\s*\|\s*([a-z][a-z0-9_ -]{1,40}?)\s*=\s*(.+)$/gim)) {
      const param = m[1].trim(), raw = m[2];
      if (CANON[param.toLowerCase()] || /^(row|col)?span|image|caption|alt|name|aka|logo|badge|url|website|ref/.test(param.toLowerCase())) continue;
      if (/\{\{(?:convert|cvt)\s*\|/i.test(raw) || new RegExp(`\\d\\s*(${Object.keys(UNITS).join('|')})\\b`, 'i').test(raw))
        parseValue(param, raw, s.id);
    }
  }

  const wd = res.sources.find((s) => s.id.startsWith('wikidata-') && s.id !== 'wikidata-search');
  const claims = ((raw.get(wd?.id ?? '') as { claims?: Record<string, WikidataClaim[]> })?.claims ?? {});
  for (const [prop, cl] of Object.entries(claims)) {
    const key = WIKIDATA_METRIC[prop]?.key ?? `wd.${prop}`;
    for (const f of (cl ?? []).flatMap((c) => {
      const v = c.mainsnak?.datavalue?.value;
      const conv = v?.unit ? WIKIDATA_UNIT[v.unit] : (prop === 'P2067' ? WIKIDATA_UNIT['http://www.wikidata.org/entity/Q11570'] : prop === 'P2109' ? WIKIDATA_UNIT['http://www.wikidata.org/entity/Q723'] : undefined);
      const n = parseFloat(v?.amount ?? '');
      if (conv && Number.isFinite(n)) keyUnits.set(key, conv.unit);
      return conv && Number.isFinite(n)
        ? [{ value: n * conv.factor, sourceId: wd!.id, evidence: `${prop} ${n} ${v?.unit?.split('/').pop() ?? 'm'}`, confidence: 0.85 }]
        : [];
    })) fact(key, f);
    if (WIKIDATA_METRIC[prop]) labels.set(key, WIKIDATA_METRIC[prop].label);
    else labels.set(key, prop);
  }
  const SPEC: Record<string, { label: string; unit: string; required?: boolean }> = {
    length: { label: 'length', unit: 'm', required: true },
    width: { label: 'width', unit: 'm', required: true },
    height: { label: 'height', unit: 'm', required: true },
    wheelbase: { label: 'wheelbase', unit: 'm' },
    diameter: { label: 'diameter', unit: 'm' },
    mass: { label: 'kerb mass', unit: 'kg' },
    power: { label: 'power', unit: 'kW' },
    topSpeed: { label: 'top speed', unit: 'km/h' },
  };
  for (const [key, spec] of Object.entries(SPEC)) {
    const fs = facts.get(key) ?? [];
    if (fs.length) g.properties.push(reconcileProperty(
      { key, label: spec.label, unit: spec.unit, value: null, origin: 'assumed', confidence: 0, evidence: [], note: '', required: spec.required, tolerance: 0.01 }, fs));
    else if (spec.required) g.properties.push(missingProperty(key, spec.label, spec.unit, true));
  }
  // everything else the sources carried — explicit units only
  const extra = [...facts.keys()].filter((k) => !SPEC[k] && keyUnits.get(k)).slice(0, 40);
  for (const key of extra) {
    const fs = facts.get(key)!;
    g.properties.push(reconcileProperty(
      { key, label: labels.get(key) ?? key, unit: keyUnits.get(key) ?? '', value: null, origin: 'assumed', confidence: 0, evidence: [], note: '', tolerance: 0.01 }, fs));
  }
  // partial dimensional coverage: derive missing axes honestly rather
  // than blocking — labeled derived, low confidence, user-overridable
  if (['car', 'object'].includes(res.kind ?? 'object')) {
    const dims = ['length', 'width', 'height'];
    const get = (k: string) => g.properties.find((p) => p.key === k);
    const have = dims.filter((k) => get(k)?.value !== null && get(k)?.value !== undefined);
    if (have.length && have.length < 3) {
      const ref = get(have[0])!;
      for (const k of dims.filter((k) => !have.includes(k))) {
        const p = get(k);
        if (!p || p.value !== null) continue;
        const factor = k === 'height' ? 0.3 : k === 'width' ? 0.45 : 0.8;
        Object.assign(p, {
          value: +((ref.value as number) * factor).toFixed(3), origin: 'derived', confidence: 0.35,
          evidence: ref.evidence.map((e) => ({ ...e, evidence: `${e.evidence} → inferred ${k}` })),
          note: `No source publishes ${k} — estimated as a proportion of ${ref.label}. Flagged derived, not sourced.`,
        });
      }
    }
  }
  g.status = readiness(g);
  if (g.status === 'needs_input')
    g.notices.push(g.properties.some((p) => p.conflict)
      ? 'Sources disagree on key values — the conflicts are shown; pick a value to proceed.'
      : 'Key dimensions are missing from retrieved sources — enter them or imagine freely.');
  return g;
}

/** Model-based entity resolver — decides whether a fresh, single-subject
 *  utterance names a specific referencable entity (a 488, a golden
 *  retriever, a trebuchet) where the named-pattern matcher sees nothing.
 *  Returns null when no model is configured or the utterance doesn't
 *  resolve — the ordinary ladder proceeds unchanged. */
export interface EntityResolution { identity: string | null; class: string | null; confidence: number }
export async function resolveEntity(text: string, w: WorldState): Promise<{ query: string; explicit: boolean; via: string } | null> {
  if (/\bimagine freely\b/i.test(text) || w.grounding?.mode === 'free') return null;
  if (w.subject) return null;                       // the resolver only opens worlds
  if (/^(?:undo|redo|start over|save|photo|take|make it|give it|lap|drop|set |show |what |how )/i.test(text)) return null;
  if (text.trim().split(/\s+/).length > 12) return null; // compound input — the scene graph owns these
  try {
    const r = await fetch('/api/imagine/resolve', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ utterance: text }), signal: AbortSignal.timeout(20000) });
    if (!r.ok) return null;
    const res = await r.json() as EntityResolution;
    if (res.identity && typeof res.confidence === 'number' && res.confidence >= 0.6)
      return { query: res.identity, explicit: false, via: `model · ${res.class ?? 'entity'} ${res.confidence.toFixed(2)}` };
  } catch { return null; }
  return null;
}

export function groundingQuery(text: string, w: WorldState): { query: string; explicit: boolean } | null {
  if (/\bimagine freely\b/i.test(text) || w.grounding?.mode === 'free') return null;
  const explicit = /\b(?:to real specs|as it exists|based on|exactly like|ground(?:ed)?|re-ground)\b/i.test(text);
  if (w.subject && !explicit) return null;
  // Resolve new noun phrases as well as explicit named requests. Selection
  // still requires a precise retrieved identity; search rank is not proof.
  if (!explicit && /^(?:undo|redo|start over|save|photo|take|make it|give it|lap|drop|set |show |what |how )/i.test(text)) return null;
  // Grounded-by-default applies to NAMED real things — a year, a model
  // code (MX-5), or a capitalized proper name. A generic "wooden chair"
  // never triggers a retrieval round-trip.
  if (!explicit && !/(?:19|20)\d{2}\b|\b[A-Z][A-Za-z0-9]+-\w+|\b[A-Z][a-zA-Z]+\s+[A-Z0-9]/.test(text)) return null;
  const query = text.replace(/\b(?:to real specs|as it exists|exactly like|based on|grounded|re-ground)\b/gi, '')
    .replace(/^(?:build|create|imagine|ground)\s+(?:me\s+)?/i, '').replace(/^(?:a|an|the)\s+/i, '').trim();
  return query ? { query, explicit } : explicit && w.subject ? { query: w.grounding?.query ?? w.subject, explicit } : null;
}
