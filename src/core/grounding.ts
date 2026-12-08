// Published facts and explicit assumptions, never an LLM's remembered specs.
import type { WorldObject, WorldState } from './types';
import { formTransforms, transformedBounds } from './formLayout';
import { catalogObjects, type CatalogSpec } from './catalog';
import { classDimsFor } from './classDims';
import { parseAssembly, type AssemblyComponent } from './assembly';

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
  /** Where the build's dimensions came from — shown in the panel:
      exact = this entity's own published dims · parent = inherited from
      a parent/sibling record (labeled) · class = class-typical assumed
      values · stated = the user typed them. */
  dimsSource?: 'exact' | 'parent' | 'variant' | 'class' | 'stated';
  dimsFrom?: { entity: { id: string; label: string }; relation: 'parent' | 'variant'; sourceIds?: string[] };
  /** Model-proposed component graph for the generic compiler — every
      part is assumed; the retrieved/assumed envelope gates it. */
  components?: import('./assembly').AssemblyComponent[];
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
  if (!g.properties.length) return 'needs_input';
  // candidates on a non-ambiguous spec are informational alternates
  // (one-click entity choices), not unresolved identity — only an
  // 'ambiguous' resolution blocks, and that status is set upstream.
  // value conflicts never block: the top-ranked value is used and the
  // alternatives stay in evidence as one-click choices — only missing
  // values or a genuinely ambiguous identity ask the user to decide
  return g.properties.some((p) => p.required && p.value === null)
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
  if (['length', 'width', 'height'].includes(key)) next.dimsSource = 'stated';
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
  // an unresolved identity stays needs_input through the merge —
  // alternates on a resolved spec are informational and never block
  next.status = fresh.status === 'needs_input' && fresh.candidates.length > 1 ? 'needs_input' : readiness(next);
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
  // generic spec→geometry compiler — a model-proposed component graph
  // scale-anchored to the factual envelope. A degenerate proposal falls
  // through to the honest generic path below (labeled approximation).
  if (g.components?.length) {
    try { return compileComponents(g, [l, h, w], prefix) }
    catch { /* fall through — generic envelope, honestly labeled */ }
  }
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

/** Generic spec→geometry compiler. A model-proposed component graph is
    scale-anchored to the spec's factual envelope (per-axis normalized,
    re-grounded to Y=0, recentered XZ) — no per-class constructors.
    verifyGrounding is the gate: it re-measures the compiled envelope
    against the spec dimensions. */
export function compileComponents(g: Grounding, spec: [number, number, number], prefix: string): WorldObject[] {
  const comps = g.components!;
  const byName = new Map(comps.map((c) => [c.name, `${prefix}-${c.name}`]));
  const made: WorldObject[] = comps.map((c) => ({
    ...(structuredClone(c) as WorldObject),
    id: byName.get(c.name)!,
    parent: c.parent === 'subject' ? undefined : byName.get(c.parent ?? '') ?? undefined,
    spatial: { version: 1, units: 'm' },
    groundingKeys: g.properties.map((p) => p.key),
  }));
  const fake = { objects: made, descriptors: [] } as unknown as WorldState;
  const envelope = () => {
    const t = formTransforms(fake);
    const bs = made.map((o) => transformedBounds(o.form!, t.get(o.id)!));
    return {
      min: [0, 1, 2].map((i) => Math.min(...bs.map((b) => b.min[i]))) as [number, number, number],
      max: [0, 1, 2].map((i) => Math.max(...bs.map((b) => b.max[i]))) as [number, number, number],
    };
  };
  // anisotropic normalize, iterated: positions and local sizes scale
  // together per-axis toward the spec envelope. Rotated parts distort a
  // little each pass, so the correction re-measures — converging within
  // ~1% in a few rounds. verifyGrounding gates whatever remains.
  for (let round = 0; round < 6; round++) {
    const env = envelope();
    const span = [0, 1, 2].map((i) => Math.max(env.max[i] - env.min[i], 1e-6));
    if (span.every((s, i) => Math.abs(s - spec[i]) <= spec[i] * 0.005)) break;
    const k = [0, 1, 2].map((i) => Math.min(5, Math.max(0.2, spec[i] / span[i])));
    for (const o of made) {
      const f = o.form!;
      f.size = f.size.map((v, i) => Math.max(0.001, v * k[i])) as [number, number, number];
      f.position = f.position.map((v, i) => v * k[i]) as [number, number, number];
      if (f.profile) f.profile = f.profile.map(([x, y]) => [x * (k[0] + k[2]) / 2, y * k[1]]);
      if (f.path) f.path = f.path.map((p) => [p[0] * k[0], p[1] * k[1], p[2] * k[2]] as [number, number, number]);
      if (f.sections) f.sections = f.sections.map((s) => s.map((v, i) =>
        v * (i === 0 ? k[1] : i % 2 === 1 ? k[0] : k[2])));
      if (f.bevel) f.bevel *= Math.min(...k);
    }
  }
  // re-ground: envelope floor on Y=0, centered about X=Z=0 — shift only
  // the root components; children ride their parents
  const env2 = envelope();
  const shift: [number, number, number] = [-(env2.min[0] + env2.max[0]) / 2, -env2.min[1], -(env2.min[2] + env2.max[2]) / 2];
  for (const o of made) if (!o.parent) o.form!.position = o.form!.position.map((v, i) => v + shift[i]) as [number, number, number];
  if (!envelope().min.every((v) => Number.isFinite(v))) throw new Error('Degenerate component proposal.');
  return made;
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
      const tol = Math.min(p.tolerance ?? 0.01, 0.2);
      checks.push({ key, passed: Math.abs(measured - (p.value as number)) <= (p.value as number) * tol,
        detail: `${key}: built ${measured} m; spec ${p.value} m; tolerance ≤${Math.round(tol * 100)}%.` });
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
  dimsFrom?: { entity: { id: string; label: string }; relation: 'parent' | 'variant'; sourceIds?: string[] };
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

/** Model-proposed component graph for the generic compiler. The spec's
    envelope is sent as the target; the response is validated by the same
    parseAssembly contract the free path uses. Test seam for node. */
export async function proposeComponents(g: Grounding): Promise<AssemblyComponent[] | null> {
  const hook = (globalThis as { __IMAGINE_PROPOSE__?: (g: Grounding) => Promise<AssemblyComponent[] | null> }).__IMAGINE_PROPOSE__;
  if (hook) return hook(g);
  if (typeof fetch !== 'function' || typeof window === 'undefined') return null;
  try {
    const dimensions = Object.fromEntries(g.properties
      .filter((p) => ['length', 'height', 'width', 'wheelbase', 'mass'].includes(p.key) && typeof p.value === 'number')
      .map((p) => [p.key, p.value]));
    const r = await fetch('/api/imagine/propose', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ entity: g.entity.label, class: g.entity.kind, dimensions, dimsSource: g.dimsSource ?? 'retrieved', query: g.query }),
      signal: AbortSignal.timeout(95000),
    });
    if (!r.ok) return null;
    const raw = await r.json();
    // real-world envelopes exceed the 20 m product bound — the server
    // already validated; mirror its cap here
    return parseAssembly(raw, 400);
  } catch { return null; }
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
    // Dims fallback ladder, rung 3: identity confirmed, nothing published
    // up the chain — class-typical dims, honestly assumed, and the build
    // still proceeds (the user can override every value in the panel).
    const cd = classDimsFor(`${res.query} ${res.entity?.label ?? ''} ${res.candidates.map((c) => c.description).join(' ')}`);
    g.properties = [missingProperty('length', 'length', 'm', true), missingProperty('width', 'width', 'm', true), missingProperty('height', 'height', 'm', true)]
      .map((p) => cd ? { ...p, value: p.key === 'length' ? cd.l : p.key === 'width' ? cd.w : cd.h,
        note: `Typical ${cd.label} values — “${res.entity?.label ?? res.query}” publishes no dimensions.`,
        confidence: 0.3, tolerance: 0.15 } : p);
    if (cd) g.dimsSource = 'class';
    g.notices.push(cd
      ? `“${res.entity?.label ?? res.query}” is a real thing with no published dimensions — building at typical ${cd.label} size (assumed).`
      : `“${res.entity?.label ?? res.query}” is a real thing — no published dimensions and no typical class values. Enter the key measurements, or imagine freely.`);
    g.status = readiness(g);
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
      [/^\s*\|\s*length\s*=\s*(.+)$/gim, 'length'],
      [/^\s*\|\s*width\s*=\s*(.+)$/gim, 'width'],
      [/^\s*\|\s*height\s*=\s*(.+)$/gim, 'height'],
      // buildings name their height field differently — each alias becomes
      // a competing candidate so disagreements stay visible
      [/^\s*\|\s*architectural(?:[_ ]height)?\s*=\s*(.+)$/gim, 'height'],
      [/^\s*\|\s*antenna[_ ]spire\s*=\s*(.+)$/gim, 'height'],
      [/^\s*\|\s*roof\s*=\s*(.+)$/gim, 'height'],
      [/^\s*\|\s*tip\s*=\s*(.+)$/gim, 'height'],
      [/^\s*\|\s*wheelbase\s*=\s*(.+)$/gim, 'wheelbase'],
      [/^\s*\|\s*(?:kerb|curb)?\s*weight\s*=\s*([\s\S]{1,2000}?)(?=\n\s*\|)/gim, 'weight'],
    ] as const) {
      // every generation's field counts — a multi-model article lists one
      // value per variant, and {{unbulleted list …}} wraps them with the
      // {{cvt}} items on continuation lines
      for (const m of wt.matchAll(re)) {
        let raw = m[1];
        if (/\{\{(?:unbulleted list|plainlist|ubl|flatlist|hlist)/i.test(raw)) {
          const rest = wt.slice((m.index ?? 0) + m[0].length);
          const end = rest.search(/^\s*\}\}/m);
          if (end > 0) raw += rest.slice(0, end);
        }
        parseValue(param, raw, s.id);
      }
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

  // every wikidata source contributes claims — the child's own record
  // first (it wins equal-confidence conflicts), then parent donors
  for (const wd of res.sources.filter((s) => s.id.startsWith('wikidata-') && s.id !== 'wikidata-search')) {
    const claims = ((raw.get(wd.id) as { claims?: Record<string, WikidataClaim[]> })?.claims ?? {});
    for (const [prop, cl] of Object.entries(claims)) {
      const key = WIKIDATA_METRIC[prop]?.key ?? `wd.${prop}`;
      for (const f of (cl ?? []).flatMap((c) => {
        const v = c.mainsnak?.datavalue?.value;
        const conv = v?.unit ? WIKIDATA_UNIT[v.unit] : (prop === 'P2067' ? WIKIDATA_UNIT['http://www.wikidata.org/entity/Q11570'] : prop === 'P2109' ? WIKIDATA_UNIT['http://www.wikidata.org/entity/Q723'] : undefined);
        const n = parseFloat(v?.amount ?? '');
        if (conv && Number.isFinite(n)) keyUnits.set(key, conv.unit);
        return conv && Number.isFinite(n)
          ? [{ value: n * conv.factor, sourceId: wd.id, evidence: `${prop} ${n} ${v?.unit?.split('/').pop() ?? 'm'}`, confidence: 0.85 }]
          : [];
      })) fact(key, f);
      if (WIKIDATA_METRIC[prop]) labels.set(key, WIKIDATA_METRIC[prop].label);
      else labels.set(key, prop);
    }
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
          tolerance: 0.1,
        });
      }
    }
  }
  // dims provenance — the build always reports where its envelope came
  // from; inherited dims are labeled per-property and once at spec level
  if (res.dimsFrom) {
    const parentIds = new Set(res.dimsFrom.sourceIds ?? []);
    const fromParent = (p: GroundProperty) => p.evidence.length > 0 && p.evidence.every((e) => parentIds.has(e.sourceId));
    const rel = res.dimsFrom.relation === 'variant' ? 'model variant' : 'parent model';
    for (const p of g.properties)
      if (fromParent(p)) {
        p.note = `${p.note ? `${p.note} ` : ''}From ${rel} “${res.dimsFrom.entity.label}” — this record publishes no value of its own.`;
        p.tolerance = res.dimsFrom.relation === 'variant' ? 0.1 : 0.05;
      }
    g.dimsFrom = res.dimsFrom;
    g.dimsSource = g.properties.some(fromParent) ? (res.dimsFrom.relation === 'variant' ? 'variant' : 'parent') : 'exact';
    if (g.dimsSource === 'parent' || g.dimsSource === 'variant')
      g.notices.push(`Dimensions are from ${rel} “${res.dimsFrom.entity.label}” — “${res.entity?.label ?? res.query}” publishes none of its own.`);
  } else if (g.properties.some((p) => p.origin === 'sourced' && ['length', 'width', 'height'].includes(p.key))) {
    g.dimsSource = 'exact';
  }
  g.status = readiness(g);
  if (g.status === 'needs_input')
    g.notices.push('Key dimensions are missing from retrieved sources — enter them or imagine freely.');
  return g;
}

/** Model-based entity resolver — decides whether a fresh, single-subject
 *  utterance names a specific referencable entity (a 488, a golden
 *  retriever, a trebuchet) where the named-pattern matcher sees nothing.
 *  Returns null when no model is configured or the utterance doesn't
 *  resolve — the ordinary ladder proceeds unchanged. */
export interface EntityResolution { identity: string | null; class: string | null; confidence: number }

/** schema check on the resolver's model output — malformed output is
    treated exactly like provider-unavailable: resolveEntity returns
    null and the ladder proceeds; nothing is partially applied. */
export function validateEntityResolution(raw: unknown): EntityResolution | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const strOrNull = (v: unknown, max = 200) =>
    v === null || v === undefined ? null : typeof v === 'string' && v.trim().length <= max ? v.trim() : undefined;
  const identity = strOrNull(o.identity);
  const klass = strOrNull(o.class, 80);
  const conf = o.confidence;
  if (identity === undefined || klass === undefined) return null;
  if (typeof conf !== 'number' || !Number.isFinite(conf) || conf < 0 || conf > 1) return null;
  return { identity, class: klass, confidence: conf };
}

export async function resolveEntity(text: string, w: WorldState): Promise<{ query: string; explicit: boolean; via: string } | null> {
  if (/\bimagine freely\b/i.test(text) || w.grounding?.mode === 'free') return null;
  if (w.subject) return null;                       // the resolver only opens worlds
  if (/^(?:undo|redo|start over|save|photo|take|make it|give it|lap|drop|set |show |what |how )/i.test(text)) return null;
  if (text.trim().split(/\s+/).length > 12) return null; // compound input — the scene graph owns these
  try {
    const r = await fetch('/api/imagine/resolve', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ utterance: text }), signal: AbortSignal.timeout(20000) });
    if (!r.ok) return null;
    const res = validateEntityResolution(await r.json());
    if (!res) return null;                          // malformed output = provider unavailable
    // a named instance resolves by identity; a generic real-world class
    // (a viking longship, a golden retriever) still grounds — the span
    // ladder finds the class entity and class-typical dims fill the rest
    if (typeof res.confidence === 'number' && res.confidence >= 0.6 && (res.identity || res.class)) {
      const query = res.identity ?? text.replace(/\b(?:to real specs|as it exists|exactly like|based on|grounded|re-ground)\b/gi, '')
        .replace(/^(?:build|create|imagine|ground)\s+(?:me\s+)?/i, '').replace(/^(?:a|an|the)\s+/i, '').trim();
      if (query) return { query, explicit: false, via: `model · ${res.class ?? 'entity'} ${res.confidence.toFixed(2)}` };
    }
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
  // code (MX-5, mx-5, f-16), or a capitalized proper name. A generic
  // "wooden chair" never triggers a retrieval round-trip.
  if (!explicit && !/(?:19|20)\d{2}\b|\b[A-Z][A-Za-z0-9]+-\w+|\b[A-Z][a-zA-Z]+\s+[A-Z0-9]|\b[a-zA-Z]{1,8}-\d+[a-z0-9-]*\b/.test(text)) return null;
  const query = text.replace(/\b(?:to real specs|as it exists|exactly like|based on|grounded|re-ground)\b/gi, '')
    .replace(/^(?:build|create|imagine|ground)\s+(?:me\s+)?/i, '').replace(/^(?:a|an|the)\s+/i, '').trim();
  return query ? { query, explicit } : explicit && w.subject ? { query: w.grounding?.query ?? w.subject, explicit } : null;
}
