// ─────────────────────────────────────────────────────────────
// DESIGN DNA — the persistent design identity every creation
// carries (Master Directive §4.B). Lives on ImaginationState,
// versioned with every revision through the history graph.
//
// Two kinds of fields:
//   intent fields     identity, purpose, domains, designLanguage,
//                     functional, geometry, performance, principles
//                     — set at creation; change only through an
//                     explicit operation that targets them
//   structural fields materials, colors, proportions, relationships,
//                     environment, constraints, visual
//                     — recomputed from the world on every applied
//                     change so they can never disagree with geometry
//   modifications     append-only record of what the user asked for
//
// Pure. Deterministic. No model calls — code decides.
// ─────────────────────────────────────────────────────────────

import type { ImaginationState, WorldObject } from './types';

export interface DesignDNA {
  identity: string;            // what it is, e.g. "espresso machine"
  purpose: string;             // why it exists, from the creation prompt ('' if unknown)
  domains: string[];           // registry ids, ranked
  designLanguage: string[];    // e.g. ["minimal industrial"] — from descriptors/style/direction
  visual: string[];            // visual characteristics
  functional: string[];        // functional characteristics
  materials: string[];         // distinct, from objects (stable sorted)
  colors: string[];            // distinct, from objects (stable sorted)
  proportions: Record<string, number>; // envelope in m (width/height/depth)
  geometry: string[];          // geometry requirements
  relationships: string[];     // "handle→portafilter", "chair on bench"
  environment: string[];       // setting/location/time
  performance: string[];       // performance requirements
  constraints: string[];       // stated constraints, locks
  modifications: { revision: number; text: string }[]; // user modifications, append-only
  principles: string[];        // design principles
}

/** fields recomputed from the world on every change — everything
    else is intent, set at creation or by an explicit operation */
const STRUCTURAL: (keyof DesignDNA)[] =
  ['materials', 'colors', 'proportions', 'relationships', 'environment', 'constraints', 'visual'];

export const DNA_INTENT_FIELDS: (keyof DesignDNA)[] =
  ['identity', 'purpose', 'domains', 'designLanguage', 'functional', 'geometry', 'performance', 'principles'];

export function isIntentField(k: keyof DesignDNA): boolean {
  return !STRUCTURAL.includes(k) && k !== 'modifications';
}

const COLOR_WORDS = [
  'black', 'white', 'cream', 'ivory', 'red', 'oxblood', 'burgundy', 'blue', 'navy', 'teal',
  'green', 'pastel green', 'sage', 'olive', 'yellow', 'mustard', 'orange', 'copper', 'bronze',
  'pink', 'purple', 'violet', 'brown', 'walnut', 'oak', 'charcoal', 'grey', 'gray', 'silver',
  'chrome', 'gold', 'brass', 'beige', 'sand', 'terracotta', 'amber',
];

export function emptyDNA(identity = ''): DesignDNA {
  return {
    identity, purpose: '', domains: [], designLanguage: [], visual: [], functional: [],
    materials: [], colors: [], proportions: {}, geometry: [], relationships: [],
    environment: [], performance: [], constraints: [], modifications: [], principles: [],
  };
}

const uniq = (xs: (string | undefined)[], sort = false): string[] => {
  const s = [...new Set(xs.filter((x): x is string => !!x && !!x.trim()).map((x) => x!.trim()))];
  return sort ? s.sort() : s;
};

function colorScan(world: ImaginationState): string[] {
  const hits = new Set<string>();
  const text = [
    ...world.objects.flatMap((o) => [o.material ?? '', o.label?.color ?? '', ...o.descriptors]),
    ...world.descriptors, ...world.style,
  ].join(' ').toLowerCase();
  for (const c of COLOR_WORDS) if (new RegExp(`\\b${c.replace(' ', '\\s')}\\b`, 'i').test(text)) hits.add(c);
  return [...hits].sort();
}

/** aggregate envelope over formed objects — position ± size/2,
    sizeScale applied. Empty when the world has no formed geometry. */
function envelope(world: ImaginationState): Record<string, number> {
  let lo: number[] | null = null, hi: number[] | null = null;
  for (const o of world.objects) {
    if (!o.form) continue;
    const sc = o.sizeScale ?? 1;
    const p = o.form.position, s = o.form.size;
    for (let i = 0; i < 3; i++) {
      const a = p[i] - (s[i] * sc) / 2, b = p[i] + (s[i] * sc) / 2;
      if (!lo) { lo = [a, a, a]; hi = [b, b, b]; }
      else { lo[i] = Math.min(lo[i], a); hi![i] = Math.max(hi![i], b); }
    }
  }
  if (!lo || !hi) return {};
  const r = (n: number) => +n.toFixed(4);
  return { width_m: r(hi[0] - lo[0]), height_m: r(hi[1] - lo[1]), depth_m: r(hi[2] - lo[2]) };
}

function relationships(world: ImaginationState): string[] {
  const name = (id: string): string =>
    world.objects.find((o) => o.id === id)?.name
    ?? world.characters.find((c) => c.id === id)?.name ?? id;
  const rels: string[] = [];
  for (const o of world.objects) {
    if (o.parent) rels.push(`${o.name}→${name(o.parent)}`);
    if (o.placedOn) rels.push(`${o.name} on ${name(o.placedOn)}`);
    if (o.spatial?.relation) rels.push(`${o.name} ${o.spatial.relation.kind} ${name(o.spatial.relation.targetId)}`);
  }
  return uniq(rels, true);
}

function structural(world: ImaginationState): Pick<DesignDNA, 'materials' | 'colors' | 'proportions' | 'relationships' | 'environment' | 'constraints' | 'visual'> {
  return {
    materials: uniq(world.objects.map((o) => o.material), true),
    colors: colorScan(world),
    proportions: envelope(world),
    relationships: relationships(world),
    environment: uniq([
      world.environment.location, world.environment.backdrop,
      world.environment.timeOfDay, world.environment.weather, ...(world.environment.atmosphere ?? []),
    ]),
    constraints: uniq([...(world.requirements ?? [])]),
    visual: uniq([...world.descriptors, ...world.lighting]),
  };
}

export interface SeedOpts {
  prompt?: string;             // the creation utterance → purpose
  identity?: string;           // overrides world.subject
  domains?: string[];          // ranked registry ids
  principles?: string[];       // domain design principles
  functional?: string[];
  geometry?: string[];
  designLanguage?: string[];   // style words + inspired language ("mid-century", "inspired by my kettle")
}

/** seed the intent fields at creation. Structural fields are always
    derived — seedDNA callers never set them. */
export function seedDNA(world: ImaginationState, opts: SeedOpts = {}): DesignDNA {
  const dna = emptyDNA(opts.identity ?? world.subject ?? '');
  dna.purpose = opts.prompt ?? world.meta?.originalIntent ?? '';
  dna.domains = opts.domains ?? [];
  dna.designLanguage = uniq([...world.style, ...(world.direction ? [world.direction] : []), ...(opts.designLanguage ?? [])]);
  dna.functional = opts.functional ?? [];
  dna.geometry = opts.geometry ?? uniq(world.objects.map((o) => o.name));
  dna.performance = uniq([...(world.requirements ?? [])]);
  dna.principles = opts.principles ?? [];
  return { ...dna, ...structural(world) };
}

/** recompute structural fields from the world after an applied
    change; preserve intent fields verbatim; append the modification
    when given. `prev` may be undefined — seeds from the world. */
const isBlank = (d: DesignDNA) =>
  !d.identity && !d.purpose && !d.domains.length && !d.designLanguage.length
  && !d.functional.length && !d.geometry.length && !d.performance.length && !d.principles.length;

export function refreshDNA(
  prev: DesignDNA | undefined,
  world: ImaginationState,
  mod?: { revision: number; text: string },
  seed?: SeedOpts,
): DesignDNA {
  const dna: DesignDNA = prev && !isBlank(prev) ? { ...prev } : seedDNA(world, seed);
  const s = structural(world);
  const next: DesignDNA = { ...dna, ...s };
  if (mod && mod.text.trim()) {
    const last = next.modifications.at(-1);
    if (!last || last.revision !== mod.revision || last.text !== mod.text)
      next.modifications = [...next.modifications, { revision: mod.revision, text: mod.text }];
  }
  return next;
}

/** DNA equality on intent fields only — the identity test's drift
    check. Returns the changed intent-field names (empty = no drift). */
export function intentDrift(a: DesignDNA | undefined, b: DesignDNA | undefined): string[] {
  if (!a || !b) return a === b ? [] : ['absent'];
  return DNA_INTENT_FIELDS.filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
}

/** a whole-object lookup for acceptance/migration checks */
export function objectDNA(o: WorldObject): string {
  return `${o.name} ${o.material ?? ''} ${o.descriptors.join(' ')}`.trim();
}

/** reinterpret — the ONLY way intent fields change after creation:
    reseed them from the new reading while structural fields still
    derive from the world and modifications stay append-only. */
export function reinterpretDNA(
  prev: DesignDNA | undefined, world: ImaginationState,
  mod: { revision: number; text: string }, seed: SeedOpts = {},
): DesignDNA {
  const seeded = seedDNA(world, seed);
  return {
    ...seeded,
    modifications: [...(prev?.modifications ?? []), mod].filter((m, i, a) =>
      m.text.trim() && a.findIndex((x) => x.revision === m.revision && x.text === m.text) === i),
  };
}
