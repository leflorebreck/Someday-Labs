// ─────────────────────────────────────────────────────────────
// WORLD — the persistent state every utterance modifies.
// Pure functions: applyIntents(world, intents) → new WorldState.
// ─────────────────────────────────────────────────────────────

import type { WorldState, WorldObject, Intent, Character, Entity, Simulation } from './types';
import { PLAY_LIMITS } from './play';
import { analyzeDevelopment } from '../develop/analyze';
import { parseAssumption, runScenario, solveFor, optimizeFor, activeModelId, autoRerunParams, applyParamOverride, persistedParamSpecs, effectiveParams } from '../sim/run';
import { nextTierFor, resolveTierIndex } from '../sim/business';
import { syncRocketAssembly, paramsToConfig, GEOM_KEYS } from '../construct/rocketAssembly';
import { syncChairAssembly } from '../construct/chairAssembly';
import { syncMarbleAssembly } from '../construct/marbleAssembly';
import { syncTowerAssembly } from '../construct/towerAssembly';
import { syncLauncherAssembly } from '../construct/launcherAssembly';
import { syncMechanismAssembly } from '../construct/mechanismAssembly';
import { resolveOptRequest } from '../optimize/propose';
import { coordinate } from '../optimize/coordinator';
import { domainFor } from '../construct/domains';
import { validatePlan } from '../construct/validate';
import { constructEnabled } from '../state/flags';
import { canMove, canAttach } from './manipulate';
import { compareSims } from '../sim/compare';
import { canonicalJSON } from './hash';
import { hashString } from './prng';
import { migrateWorld } from './migrate';
import { validateSpace, furnishingConceptFor, applySpaceEdit } from './spaceSpec';
import { applyGarmentEdit, drapeOf } from './garmentSpec';
import { resolveObject } from './references';
import { isMetric, formTransforms, spatialProblems } from './formLayout';
import { groundingProblem, groundedObjects, verifyGrounding } from './grounding';
import {
  SCHEMA_VERSION, GEN_VERSIONS, SCALE_METERS, EARTH_LAWS, LAW_PRESETS,
  WEATHER_STATES, SEASONS, emptyDeltas, validateSpec, vibeVector,
  type WeatherState,
} from './worldmodel';

const LAW_KEYS = ['gravity', 'atmosphereDensity', 'dayLengthHours', 'axialTilt', 'latitude', 'seaLevel', 'baseTemperature', 'windBase'] as const;
const DELTA_CAPS = { terrain: 400, surface: 400, scatters: 400, splines: 200, water: 100, regions: 100 } as const;

// entity-level versioning — every mutation of an entity bumps its v.
// Volatile (excluded from stateHash) so versions never churn the hash.
function bump(e: Entity | undefined) { if (e) e.v = (e.v ?? 0) + 1; }

/** the outermost member of a parent chain — placement roots there
    so the whole assembly travels, not one component */
function topAncestor(w: WorldState, id: string, depth = 0): string {
  if (depth > 24) return id;                    // cycle guard
  const o = w.objects.find((x) => x.id === id);
  return o?.parent ? topAncestor(w, o.parent, depth + 1) : id;
}

export function emptyWorld(seed = Math.floor(Math.random() * 1e6)): WorldState {
  return {
    schemaVersion: SCHEMA_VERSION,
    meta: {
      id: `w-${Math.floor(Math.random() * 1e9).toString(36)}`,
      title: 'Untitled World', originalIntent: '',
      createdAt: Date.now(), updatedAt: Date.now(), packs: [],
    },
    subject: null,
    subjectKind: null,
    representation: 'scene',
    mode: 'open',
    environment: { atmosphere: [] },
    descriptors: [],
    objects: [],
    characters: [],
    lighting: [],
    camera: { shot: 'wide', zoom: 0.4 },
    people: { present: false },
    style: [],
    narrative: { events: [], timeline: [], referents: {} },
    scenario: null,
    corrections: [],
    participants: [{ id: 'you', name: 'You', role: 'owner' }],
    seed,
  };
}

export function cloneWorld(w: WorldState): WorldState {
  const copy: WorldState = JSON.parse(JSON.stringify(w));
  copy.entitySequence ??= copy.objects.length + copy.characters.length;
  copy.corrections ??= [];
  copy.participants ??= [{ id: 'you', name: 'You', role: 'owner' }];
  if (copy.subject) copy.subjectId ??= `subject_${copy.seed}_${encodeURIComponent(copy.subject)}`;
  for (const o of copy.objects) if (o.parent === copy.subject) o.parent = copy.subjectId;
  return migrateWorld(copy);
}

function entityId(w: WorldState, kind: string) {
  w.entitySequence = (w.entitySequence ?? 0) + 1;
  return `${kind}_${w.seed}_${w.entitySequence}`;
}

const ATTRIBUTE_GROUPS = [
  ['tall', 'taller', 'short', 'shorter', 'long', 'longer'],
  ['small', 'smaller', 'large', 'larger', 'big', 'bigger', 'vast'],
  ['wide', 'wider', 'narrow', 'narrower'],
  ['warm', 'warmer', 'cool', 'cooler'],
  ['bright', 'brighter', 'dim', 'dimmer', 'dark'],
];
function attribute(descriptors: string[], value: string) {
  const group = COLORS.has(value) ? [...COLORS] : ATTRIBUTE_GROUPS.find((g) => g.includes(value));
  if (group) descriptors.splice(0, descriptors.length, ...descriptors.filter((d) => !group.includes(d)));
  push(descriptors, value);
}

function setReferents(w: WorldState) {
  const lastChar = w.characters[w.characters.length - 1];
  if (lastChar) {
    const g = lastChar.name === 'woman' || lastChar.name === 'girl' ? 'she' : 'he';
    w.narrative.referents[g] = lastChar.name;
    w.narrative.referents[g === 'he' ? 'his' : 'her'] = lastChar.name;
  }
  if (w.environment.location) {
    w.narrative.referents['there'] = w.environment.location;
    w.narrative.referents['it'] = w.subject ?? w.environment.location;
  } else if (w.subject) {
    w.narrative.referents['it'] = w.subject;
  }
  // entity referents: "the counter", "that building" resolve to object names
  for (const o of w.objects) {
    w.narrative.referents[`the ${o.name}`] = o.name;
    w.narrative.referents[`that ${o.name}`] = o.name;
  }
  for (const c of w.characters) {
    w.narrative.referents[`the ${c.name}`] = c.name;
  }
}

/** Resolve a spoken reference ("the bar", "him", "that building") to an entity. */
export function findEntity(w: WorldState, ref: string): { kind: 'object' | 'character' | 'subject'; name: string } | null {
  let r = ref.toLowerCase().replace(/^(the|that|this|a|an)\s+/, '').trim();
  const pronMap: Record<string, string> = { him: 'he', her: 'she', them: 'they', his: 'his' };
  if (pronMap[r]) r = pronMap[r];
  const pronoun = w.narrative.referents[ref.toLowerCase()] ?? w.narrative.referents[r] ?? w.narrative.referents[`the ${r}`];
  const target = (pronoun ?? r).toLowerCase();
  if (w.subject && (/^(it|this|that|the product|the idea|the concept)$/.test(ref.toLowerCase()) || target === w.subject.toLowerCase()))
    return { kind: 'subject', name: w.subject };
  // exact first, then hyphen-normalized ("base frame" ≡ "base-frame"),
  // then includes — assembly part names are hyphenated, speech isn't
  const norm = (s: string) => s.toLowerCase().replace(/-/g, ' ');
  const tn = norm(target);
  const obj = w.objects.find((o) => norm(o.name) === tn)
    ?? w.objects.find((o) => norm(o.name).includes(tn) || tn.includes(norm(o.name)));
  if (obj) return { kind: 'object', name: obj.name };
  // generic product vocabulary — "the controls" should find a switch,
  // dial or knob, not spawn a ghost entity
  const SYN: Record<string, string[]> = { controls: ['control', 'switch', 'knob', 'button', 'dial', 'lever'], lid: ['cap', 'cover', 'lid'], stand: ['base', 'foot', 'feet', 'stand'], band: ['strap', 'band', 'bracelet'], cushion: ['seat', 'cushion', 'upholstery'], glass: ['crystal', 'glass', 'lens'], back: ['backrest', 'back', 'back-panel'], upholstery: ['cushion', 'upholstery', 'pad', 'seat'], arm: ['armrest', 'arm'], leg: ['leg', 'foot', 'glide'], cup: ['cup', 'earpad'], face: ['dial', 'face', 'display', 'screen'], shell: ['shell', 'body', 'housing', 'chassis'], body: ['body', 'shell', 'housing', 'chassis'] };
  const keys = [target, target.replace(/s$/, ''), ...target.split(/\s+/), ...target.split(/\s+/).map((x) => x.replace(/s$/, ''))];
  for (const k of keys) {
    const syn = SYN[k];
    const hit = syn?.length ? w.objects.find((o) => syn.some((s) => o.name.toLowerCase().includes(s))) : undefined;
    if (hit) return { kind: 'object', name: hit.name };
  }
  // last resort: a word in the target names a component directly
  const words = target.split(/\s+/).filter((x) => x.length > 2);
  const byWord = w.objects.find((o) => words.some((x) => o.name.toLowerCase().includes(x) || x.includes(o.name.toLowerCase())));
  if (byWord) return { kind: 'object', name: byWord.name };
  const chr = w.characters.find((c) => c.name.toLowerCase() === target || target.includes(c.name.toLowerCase()));
  if (chr) return { kind: 'character', name: chr.name };
  if (w.subject && (target === 'it' || target === 'place' || w.subject.toLowerCase().includes(target))) return { kind: 'subject', name: w.subject };
  return null;
}

const push = (arr: string[], v: string) => { if (!arr.includes(v)) arr.push(v); };

/** every object whose `parent` chain reaches one of the given ids —
    attached members move with the assembly in motion exactly as
    they do in the scene. Pure walk over canonical parent ids. */
export function descendantsOf(w: WorldState, ids: readonly string[]): string[] {
  const set = new Set(ids);
  const out: string[] = [];
  let grew = true;
  while (grew) {
    grew = false;
    for (const o of w.objects)
      if (o.parent && set.has(o.parent) && !set.has(o.id)) { set.add(o.id); out.push(o.id); grew = true; }
  }
  return out;
}

// directions and taste corrections must change the PRODUCT, not just
// the mood. Role-based transforms — they work on any assembled product
// without knowing its category.
export function restyleProductComponents(w: WorldState, lean: string) {
  const comps = w.objects.filter((o) => o.form);
  if (comps.length < 3) return;
  const setMat = (o: WorldState['objects'][number], m: string) => { if (o.material !== m) { o.material = m; bump(o); } };
  const leafDetails = comps.filter((o) => o.role === 'detail' && !comps.some((c) => c.parent === o.id));
  if (/minimal|modern|contemporary|sleek|clean|scandinavian|restrained|understated|simple|uncluttered|quieter|quiet|calm/.test(lean)) {
    // restraint — fewer details, quieter finishes
    const drop = new Set(leafDetails.filter((_, k) => k % 2 === 1));
    w.objects = w.objects.filter((o) => !drop.has(o));
    for (const o of w.objects) if (o.material) setMat(o, o.material.replace(/\bpolished\b|\bgloss\w*\b/gi, 'satin'));
  } else if (/bold|unexpected|wild|experimental|dramatic|avant|surreal|editorial/.test(lean)) {
    // contrast — dark shell, sharper detail finish
    for (const o of comps.filter((o) => o.role === 'shell' || o.role === 'structure')) setMat(o, 'matte black steel');
    for (const o of comps.filter((o) => o.role === 'detail')) setMat(o, 'polished chrome');
  } else if (/classic|traditional|heritage|timeless|rustic|warm|cozy|conservative|vintage|retro/.test(lean)) {
    // craft — warm metal + natural detail materials
    for (const o of comps.filter((o) => o.role === 'detail')) if (!/leather|wood|walnut|oak|glass/.test(o.material ?? '')) setMat(o, 'aged brass');
    for (const o of comps.filter((o) => o.role === 'soft')) setMat(o, 'warm leather');
  }
}

const COLORS = new Set([
  'white','black','red','blue','green','silver','gold','golden','pink','purple',
  'orange','yellow','brown','grey','gray','cream','ivory','navy','teal','maroon',
  'beige','charcoal','amber','copper','bronze','crimson','scarlet','violet',
]);
export { COLORS };

// which world facet each intent touches — for "don't change the furniture"
// (exported: collab locks claim facets by this same map)
export const FACET: Record<string, string> = {
  'add-object': 'objects', 'remove-object': 'objects', 'move-object': 'objects', 'move-entity': 'objects', 'resize-entity': 'objects', 'rotate-entity': 'objects', 'duplicate-entity': 'objects', 'place-on': 'objects', 'modify-entity': 'objects', 'set-motion': 'objects', 'set-color': 'objects', 'add-component': 'objects', 'use-material': 'objects', focus: 'camera',
  'set-lighting': 'lighting', 'set-time': 'time', 'set-weather': 'weather',
  'add-people': 'people', 'add-character': 'people', 'set-location': 'location',
  describe: 'style', restyle: 'style', 'set-shot': 'camera', zoom: 'camera',
  'set-atmosphere': 'atmosphere', 'set-interior': 'location', 'set-era': 'era', 'set-backdrop': 'atmosphere',
  'set-perspective': 'camera', rehearse: 'experience',
  'space-edit': 'space',
  'business-model': 'business', 'biz-tier-add': 'business', 'biz-tier-remove': 'business', 'biz-cost-add': 'business',
  'garment': 'objects', 'garment-edit': 'objects',
};

// experiment records — bounded history; each new run carries its
// measured comparison against the previous run of the same model.
// The bound leaves room for optimization sessions — a run record
// is how a candidate lives, evicting it would erase the search.
function recordSim(w: WorldState, sim: Simulation) {
  const prev = (w.simulations ?? []).at(-1);
  if (prev && prev.model === sim.model && sim.status !== 'failed') sim.vs = compareSims(prev, sim);
  w.simulations = [...(w.simulations ?? []).slice(-47), sim];
}

export function applyIntents(world: WorldState, intents: Intent[], protectedFacets: string[] = [], idNs?: string): WorldState {
  const w = cloneWorld(world);
  // collab: a stamped shared op mints its created entities under its
  // own namespace — `object_p3f2~7_1` — so the same intents folded in
  // any order on any peer produce identical ids (deterministic, never
  // positional). No namespace → the per-world counter, as before.
  let nsSeq = 0;
  const mint = (kind: string) => idNs ? `${kind}_${idNs}_${++nsSeq}` : entityId(w, kind);
  w.corrections ??= [];           // worlds persisted before this field existed
  w.environment.atmosphere ??= [];
  w.participants ??= [{ id: 'you', name: 'You', role: 'owner' }];
  const blocked = (i: Intent) => !protectedFacets.includes('*') && protectedFacets.includes(FACET[i.type] ?? '');
  let rerunRocket: string[] = [];   // stated-param labels applied this batch
  const rocketKeys = new Set<string>();  // canonical param keys written this batch
  for (const i of intents) {
    if (blocked(i)) continue;
    // the world's version counts real mutations — canonical JSON
    // excludes volatile fields, so an intent that lands as a no-op
    // does not bump the version
    const before = canonicalJSON(w);
    switch (i.type) {
      case 'set-grounding':
        if (!groundingProblem(i.grounding)) w.grounding = structuredClone(i.grounding);
        break;
      case 'build-grounded': {
        const g = w.grounding;
        if (!g || g.mode !== 'grounded') break;
        let made: WorldObject[];
        try { made = groundedObjects(g); }
        catch (e) {
          // the world keeps its previous objects — the spec records why
          // nothing was built instead of silently showing old geometry
          g.buildResult = { status: 'failed', parts: 0, reason: (e as Error).message };
          g.notices.push(`Build failed — ${(e as Error).message}`);
          g.notices.push('The previous world is unchanged; nothing was built from this spec.');
          break;
        }
        if (!made.length) {
          g.buildResult = { status: 'failed', parts: 0, reason: `no geometry was constructed for "${g.entity.label}" — no builder covers this entity class yet` };
          g.notices.push(`Build failed — ${g.buildResult.reason}`);
          g.notices.push('The previous world is unchanged; nothing was built from this spec.');
          break;
        }
        const generic = !g.catalog && g.entity.kind !== 'block' && made.length < 2;
        const old = new Map(w.objects.map((o) => [o.id, o]));
        w.objects = [...w.objects.filter((o) => !g.ownedIds.includes(o.id)),
          ...made.map((o) => ({ ...o, ...(old.get(o.id) ? {
            descriptors: old.get(o.id)!.descriptors, material: old.get(o.id)!.material,
            offset: old.get(o.id)!.offset, rotateY: old.get(o.id)!.rotateY,
            sizeScale: old.get(o.id)!.sizeScale, label: old.get(o.id)!.label,
          } : {}) }))];
        w.subject ??= g.entity.label;
        w.subjectId ??= mint('subject');
        w.subjectKind = g.entity.kind === 'block' ? 'place' : 'object';
        w.representation = g.entity.kind === 'block' ? 'scene' : 'object';
        g.ownedIds = made.map((o) => o.id);
        g.buildResult = generic
          ? { status: 'approximation', parts: made.length, reason: 'approximation — no constructor for this entity class; a generic envelope stands in inside the retrieved dimensions' }
          : { status: 'built', parts: made.length };
        if (generic) g.notices.push(`Built as an approximation — ${g.buildResult.reason}`);
        g.verification = verifyGrounding(w, g);
        const failed = g.verification.filter((c) => !c.passed);
        if (failed.length) {
          g.buildResult = { status: 'approximation', parts: made.length,
            reason: `built ${made.length} parts but verification failed: ${failed.map((c) => c.key).join(', ')} — the envelope misses the spec dims` };
          g.notices.push(`Approximation — ${g.buildResult.reason}`);
        }
        g.status = 'built';
        break;
      }
      case 'imagine': {
        // a space ask validates into a SpaceSpec — or an honest
        // needs_input record; never a silent fallback (spaces.md §10).
        // Resolved up front so the swap below knows whether a room
        // claims the canvas.
        const spaceSpec = i.space ? validateSpace(i.space, w.seed) : undefined;
        if (w.subject && w.subject !== i.subject) {
          const { seed, entitySequence, participants } = w;
          // RC-6 — a generated world survives a subject swap: the
          // world-engine sections are the setting, not the subject
          const worldSections = { generation: w.generation, deltas: w.deltas, laws: w.laws, time: w.time, weather: w.weather, spawn: w.spawn, avatar: w.avatar, reality: w.reality, placements: w.placements, challenge: w.challenge };
          Object.assign(w, emptyWorld(seed), { subjectId: undefined, entitySequence, participants, development: undefined, product: undefined, facet: undefined, direction: undefined, perspective: undefined, experience: undefined, grounding: undefined, space: undefined, garment: undefined }, worldSections);
        }
        if (!w.subjectId || w.subject !== i.subject) w.subjectId = mint('subject');
        w.subject = i.subject;
        w.subjectKind = i.kind;
        // choose the representation that fits the thought
        w.representation = i.kind === 'object' || i.kind === 'character' ? i.kind
          : /\b(brand|beverage|drink|product|bottle|packaging|device|water|fragrance|cosmetic)\b/i.test(i.subject) ? 'object'
          : 'scene';
        w.facet = undefined;
        if (i.mode && i.mode !== 'open') w.mode = i.mode;
        else if (w.mode === 'open') w.mode = i.kind === 'business' ? 'business' : 'idea';
        if (spaceSpec) {
          w.space = spaceSpec;
          // a built room supersedes the terrain as the visible content —
          // the world survives in history; generation stays only when
          // no room claims the canvas
          if (spaceSpec.shell) w.generation = undefined;
        }
        push(w.narrative.timeline, i.subject);
        break;
      }
      case 'space-edit': {
        // a typed shell op on a live room — the draft absorbs it and
        // the solver re-validates, so a resize reflows furnishing and
        // an invalid ask rejects with a reason, never half-applies
        if (!w.space?.shell) { w.narrative.events.push('space edit — no built room on this world yet'); break; }
        const res = applySpaceEdit(w.space, i.edit);
        if (!res.spec) { w.narrative.events.push(`spec edit rejected — ${res.error}`); break; }
        w.space = res.spec;
        w.narrative.events.push(res.note ?? 'room edited');
        break;
      }
      case 'garment': {
        // the garment lands whole (Phase 8): fabric + fit + silhouette
        // with provenance. It renders as real geometry on the subject
        // node — a structural object channel, like the rocket kit.
        w.garment = i.spec;
        w.subjectKind = 'object';
        w.representation = 'object';
        if (w.mode === 'open') w.mode = 'idea';
        recordSim(w, runScenario(w, persistedParamSpecs(w), 'drape study — baseline'));
        w.narrative.events.push(`garment — ${i.spec.fabric.name} ${i.spec.kind}${i.spec.color ? `, ${i.spec.color.name}` : ''} · ${drapeOf(i.spec).label}`);
        break;
      }
      case 'garment-edit': {
        // a typed edit on a live garment — lands on the spec or
        // rejects with a reason; never half-applies
        if (!w.garment) { w.narrative.events.push('garment edit — no garment on this world yet'); break; }
        const res = applyGarmentEdit(w.garment, i.edit);
        if (!res.spec) { w.narrative.events.push(`garment edit rejected — ${res.error}`); break; }
        w.garment = res.spec;
        rerunRocket.push(res.note ?? 'garment edit');
        w.narrative.events.push(res.note ?? 'garment edited');
        break;
      }
      case 'business-model': {
        // the authored ledger lands whole (Phase 7). Its view is data —
        // the panel, not a render — so the representation is honest
        // about what the frame can show. The baseline run records what
        // the ledger computes before anyone touches a number.
        w.business = i.model;
        w.mode = 'business';
        w.subjectKind = 'business';
        w.representation = 'concept';
        // declared structure is a requirement on the model — the
        // constraint miner reads word-count asks in digit form
        if (i.declared?.length) w.requirements = [...(w.requirements ?? []), ...i.declared].slice(-8);
        recordSim(w, runScenario(w, persistedParamSpecs(w), 'baseline'));
        w.narrative.events.push(`business model — ${i.model.tiers.length} tier${i.model.tiers.length === 1 ? '' : 's'} · ${i.model.costs.length} cost lines`);
        break;
      }
      case 'biz-tier-add': {
        const b = w.business;
        if (!b) { w.narrative.events.push('no business model on this idea yet — say “create a business model” first'); break; }
        if (b.tiers.length >= 8) { w.narrative.events.push('eight tiers is the ledger limit'); break; }
        const tier = nextTierFor(b, i.price, i.name);
        b.tiers.push(tier);
        rerunRocket.push(`tier ${b.tiers.length} — ${tier.name} @ $${tier.price}`);
        w.narrative.events.push(`tier ${b.tiers.length} added — ${tier.name} at $${tier.price}`);
        break;
      }
      case 'biz-tier-remove': {
        const b = w.business;
        if (!b) break;
        const idx = resolveTierIndex(b, i.match);
        if (idx < 0) { w.narrative.events.push(`no tier matches “${i.match}” — name it or number it`); break; }
        if (b.tiers.length <= 1) { w.narrative.events.push('the last tier stays — a ledger needs something to sell'); break; }
        const [gone] = b.tiers.splice(idx, 1);
        // t{n} ids are positional — renumber so params keep binding
        // to the slot, and shift stated overrides with it: the gone
        // slot's keys die, higher keys move down. Without this a
        // stale t4.* override would silently bind the NEXT t4 added.
        b.tiers.forEach((x, k) => { x.id = `t${k + 1}`; });
        if (w.simParams) {
          const remapped: Record<string, number> = {};
          for (const [k, v] of Object.entries(w.simParams)) {
            const m = k.match(/^t(\d+)\./);
            if (!m) { remapped[k] = v; continue; }
            const n = +m[1];
            if (n === idx + 1) continue;
            remapped[`t${n > idx + 1 ? n - 1 : n}${k.slice(k.indexOf('.'))}`] = v;
          }
          w.simParams = remapped;
        }
        rerunRocket.push(`removed the ${gone.name} tier`);
        w.narrative.events.push(`removed the ${gone.name} tier — ${b.tiers.length} left`);
        break;
      }
      case 'biz-cost-add': {
        const b = w.business;
        if (!b) { w.narrative.events.push('no business model on this idea yet — say “create a business model” first'); break; }
        const id = i.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || `cost-${b.costs.length + 1}`;
        const existing = b.costs.find((c) => c.id === id);
        if (existing) {
          if (i.amount !== undefined) { existing.amount = i.amount; existing.source = 'stated'; }
          rerunRocket.push(`${existing.name} — $${existing.amount}`);
          w.narrative.events.push(`${existing.name} already a line — updated to $${existing.amount}`);
          break;
        }
        b.costs.push({ id, name: i.name, amount: i.amount ?? 500, kind: 'fixed', source: i.amount !== undefined ? 'stated' : 'assumed' });
        rerunRocket.push(`new cost — ${i.name}${i.amount !== undefined ? ` $${i.amount}` : ''}`);
        w.narrative.events.push(`cost line added — ${i.name}${i.amount !== undefined ? ` at $${i.amount}` : ''}`);
        break;
      }
      // ── play behavior (Phase 9) — sentence-authored rules land on
      //    w.play: canonical, hashed, branch-preserved. Variables are
      //    the design's declared inputs; playing mutates a separate
      //    vars object and never reaches this state.
      case 'play-add': {
        const play = (w.play ??= { seq: 0, variables: [], behaviors: [], scenes: [] });
        let rejected = false;
        if (i.scene) {
          if (play.scenes.length >= PLAY_LIMITS.scenes) { w.narrative.events.push('twelve scenes is the limit'); rejected = true; }
          else if (!play.scenes.some((s) => s.name === i.scene)) play.scenes.push({ id: `scene-${play.scenes.length + 1}`, name: i.scene });
        }
        for (const v of i.variables ?? []) {
          const ex = play.variables.find((x) => x.name === v.name);
          if (ex) { if (v.source === 'stated' || ex.source !== 'stated') Object.assign(ex, v); }
          else if (play.variables.length < PLAY_LIMITS.variables) play.variables.push(v);
        }
        if (i.behavior.actions.length || i.behavior.trigger.kind !== 'start' || !i.scene) {
          if (play.behaviors.length >= PLAY_LIMITS.behaviors) { w.narrative.events.push('thirty-two rules is the limit'); rejected = true; }
          else {
            const b = { ...i.behavior, id: `b${++play.seq}` };
            play.behaviors.push(b);
            w.narrative.events.push(`rule — ${b.text}`);
          }
        }
        if (rejected) break;
        break;
      }
      case 'play-remove': {
        const play = w.play;
        if (!play?.behaviors.length) { w.narrative.events.push('no rules to remove'); break; }
        const idx = i.id !== undefined ? play.behaviors.findIndex((b) => b.id === i.id)
          : play.behaviors.findIndex((b) => {
              const m = (i.match ?? '').toLowerCase();
              return m && (b.text.toLowerCase().includes(m) || b.trigger.target?.toLowerCase().includes(m) || b.actions.some((a) => a.target?.toLowerCase().includes(m)));
            });
        if (idx < 0) { w.narrative.events.push(`no rule matches “${i.match ?? i.id}”`); break; }
        const [gone] = play.behaviors.splice(idx, 1);
        w.narrative.events.push(`rule removed — ${gone.text}`);
        break;
      }
      case 'play-var': {
        const play = (w.play ??= { seq: 0, variables: [], behaviors: [], scenes: [] });
        const ex = play.variables.find((x) => x.name === i.variable.name);
        if (ex) Object.assign(ex, i.variable);
        else if (play.variables.length < PLAY_LIMITS.variables) play.variables.push(i.variable);
        else { w.narrative.events.push('sixteen variables is the limit'); break; }
        w.narrative.events.push(`variable — ${i.variable.name} starts at ${JSON.stringify(i.variable.initial)}`);
        break;
      }
      case 'describe':
        i.descriptors.forEach((d) => attribute(w.descriptors, d));
        break;
      case 'refine': {
        // a judgment, not just a word — what to add, what to take away.
        // "less gold" pulls gold out of descriptors AND materials;
        // the direction lands in taste so the idea learns the lean.
        for (const a of i.adds ?? []) attribute(w.descriptors, a);
        for (const r of i.removes ?? []) {
          w.descriptors = w.descriptors.filter((d) => d !== r);
          w.style = w.style.filter((s) => s !== r);
          w.lighting = w.lighting.filter((l) => l !== r);
          for (const o of w.objects) {
            const had = o.descriptors.length + (o.material ? 1 : 0);
            o.descriptors = o.descriptors.filter((d) => d !== r);
            if (o.material === r) delete o.material;
            if (o.descriptors.length + (o.material ? 1 : 0) !== had) bump(o);
          }
        }
        if (i.lighting) attribute(w.lighting, i.lighting);
        if (i.scale) {
          const map = { smaller: 'small', larger: 'vast', intimate: 'intimate', grand: 'grand' } as const;
          w.descriptors = w.descriptors.filter((d) => !['small', 'vast', 'intimate', 'grand', 'large'].includes(d));
          push(w.descriptors, map[i.scale]);
        }
        w.taste ??= [];
        for (const a of [...(i.adds ?? []), ...(i.removes ?? []).map((r) => `less ${r}`), i.lighting].filter(Boolean) as string[])
          if (!w.taste.includes(a)) w.taste.push(a);
        if (w.taste.length > 10) w.taste = w.taste.slice(-10);
        if (i.adds?.length) restyleProductComponents(w, i.adds.join(' '));
        break;
      }
      case 'set-location':
        w.environment.location = i.location;
        break;
      case 'set-time':
        w.environment.timeOfDay = i.timeOfDay ?? undefined;
        break;
      case 'set-weather':
        w.environment.weather = i.weather ?? undefined;
        break;
      case 'set-atmosphere':
        if (i.atmosphere) push(w.environment.atmosphere ??= [], i.atmosphere);
        break;
      case 'set-backdrop':
        w.environment.backdrop = i.backdrop;
        break;
      case 'set-interior':
        w.environment.interior = i.interior;
        w.camera.shot = i.interior ? 'interior' : 'exterior';
        break;
      case 'set-era':
        w.environment.era = i.era;
        break;
      case 'add-object': {
        if (i.object.id && w.objects.some((o) => o.id === i.object.id)) break;
        let bound: WorldObject | undefined;
        if (!w.objects.some((o) => o.name === i.object.name)) {
          bound = { ...i.object, id: i.object.id ?? mint('object'), v: 1, parent: i.object.parent === 'subject' ? w.subjectId : w.objects.find((o) => o.name === i.object.parent)?.id ?? i.object.parent };
          w.objects.push(bound);
        } else {
          const o = w.objects.find((o) => o.name === i.object.name)!;
          i.object.descriptors.forEach((d) => attribute(o.descriptors, d));
          if (i.object.material) o.material = i.object.material;
          bump(o);
          bound = o;
        }
        // S3 placement↔entity unification — a named furnishing object
        // claims the spec's unclaimed placement of that concept, so the
        // entity renders at the solver's spot and moves/removes take it
        // with them ("move the fireplace" moves the placed fireplace)
        const concept = bound && furnishingConceptFor(bound.name);
        const spot = concept && w.space?.furnishing.find((p) => p.concept === concept && !p.entityId);
        if (spot) spot.entityId = bound!.id;
        break;
      }
      case 'remove-object': {
        const gone = new Set(w.objects.filter((o) => i.id !== undefined ? o.id === i.id : o.name.includes(i.match) || i.match.includes(o.name)).map((o) => o.id));
        const goneNames = w.objects.filter((o) => gone.has(o.id)).map((o) => o.name);
        const transforms = formTransforms(w);
        w.objects = w.objects.filter((o) => !gone.has(o.id));
        // a removed entity's claimed placement goes with it — otherwise
        // "remove the fireplace" deletes the object and the spec's
        // inferred fireplace pops back into the room
        if (w.space?.furnishing.length) {
          const goneConcepts = new Set(goneNames.map((n) => furnishingConceptFor(n)).filter((c): c is string => !!c));
          w.space.furnishing = w.space.furnishing.filter((p) => !p.entityId || (!gone.has(p.entityId) && !goneConcepts.has(p.concept)));
        }
        // structural honesty — relationships to a deleted entity die
        // with it; nothing may point at a ghost id
        for (const o of w.objects) {
          if (o.spatial?.relation && gone.has(o.spatial.relation.targetId)) {
            o.spatial = { version: 1, units: 'm', origin: transforms.get(o.id)?.position };
            delete o.offset;
            bump(o);
          }
          if (o.placedOn && gone.has(o.placedOn)) { delete o.placedOn; bump(o); }
          if (o.parent && gone.has(o.parent) && o.parent !== w.subjectId) { delete o.parent; delete o.attachOffset; delete o.attachYaw; bump(o); }
        }
        break;
      }
      case 'position-metric': {
        const o = w.objects.find((x) => x.id === i.id);
        if (!o?.form || !isMetric(o) || !canMove(w, o.id)) break;
        if (i.at && (i.at.length !== 3 || !i.at.every(Number.isFinite))) break;
        if (!!i.at === !!i.relation) break;
        const saved = structuredClone(o);
        o.spatial = { version: 1, units: 'm', ...(i.at ? { origin: [...i.at] as [number, number, number] } : { relation: i.relation }) };
        delete o.parent; delete o.placedOn; delete o.attachOffset; delete o.attachYaw; delete o.offset;
        const errors = spatialProblems(w);
        if (errors.length) {
          for (const k of Object.keys(o)) delete (o as unknown as Record<string, unknown>)[k];
          Object.assign(o, saved); w.narrative.events.push(errors[0]); break;
        }
        bump(o); break;
      }
      case 'dimension-metric': {
        const o = w.objects.find((x) => x.id === i.id);
        // Shape profiles need a shape-aware edit; resizing their size label
        // without scaling the profile would be a false geometry change.
        if (!o?.form || !isMetric(o) || !canMove(w, o.id) || !['box', 'cylinder', 'sphere'].includes(o.form.shape)) break;
        if (i.size.length !== 3 || !i.size.every((v) => Number.isFinite(v) && v > 0 && v <= 1e6)) break;
        if (o.form.shape === 'sphere' && !i.size.every((v) => v === i.size[0])) break;
        if (o.form.shape === 'cylinder' && i.size[0] !== i.size[2]) break;
        const previous = o.form.size;
        o.form.size = [...i.size];
        if (spatialProblems(w).length) { o.form.size = previous; break; }
        bump(o); break;
      }
      case 'add-character': {
        const c: Character = { ...i.character, id: mint('character') };
        if (!w.characters.some((x) => x.name === c.name)) w.characters.push(c);
        w.people.present = true;
        if (w.mode === 'open') w.mode = 'story';
        break;
      }
      case 'add-people':
        w.people = { present: true, activity: i.activity ?? w.people.activity, density: i.density ?? 'some' };
        break;
      case 'set-lighting':
        attribute(w.lighting, i.lighting);
        break;
      case 'set-scale': {
        const map = { smaller: 'small', larger: 'vast', intimate: 'intimate', grand: 'grand' } as const;
        w.descriptors = w.descriptors.filter((d) => !['small', 'vast', 'intimate', 'grand', 'large'].includes(d));
        push(w.descriptors, map[i.scale]);
        break;
      }
      case 'set-shot':
        w.camera.shot = i.shot;
        if (i.zoom !== undefined) w.camera.zoom = i.zoom;
        // a room anchor is set by name or cleared by the next generic
        // shot — it never survives an unrelated reframe
        if (i.room !== undefined) w.camera.room = i.room;
        else delete w.camera.room;
        break;
      case 'zoom':
        w.camera.zoom = Math.max(0, Math.min(1, w.camera.zoom + (i.direction === 'in' ? 0.25 : -0.25)));
        w.camera.shot = w.camera.zoom > 0.75 ? 'close' : w.camera.zoom > 0.5 ? 'medium' : 'wide';
        break;
      case 'restyle':
        if (i.language) {
          // a design-language op ("make it more minimal") — appends to
          // style + designDNA.designLanguage and shifts real finishes
          if (!w.style.includes(i.style)) w.style.push(i.style);
          if (w.designDNA && !w.designDNA.designLanguage.includes(i.style))
            w.designDNA.designLanguage = [...w.designDNA.designLanguage, i.style];
          restyleProductComponents(w, i.style);
        } else w.style = [i.style];
        break;
      case 'replace': {
        // correction — swap a location/object/descriptor
        const what = i.what.replace(/\b(goes? to|is|the)\b/g, '').trim();
        const withW = i.withWhat.replace(/\b(goes? to|to|is|the)\b/g, '').trim();
        if (w.environment.location?.toLowerCase().includes(what))
          w.environment.location = title(withW);
        else if (/\b(go|drove|move|head)\b/.test(i.what) || /^[A-Z]|city|york|chicago|paris|london/i.test(withW))
          w.environment.location = title(withW);
        const oi = w.objects.findIndex((o) => o.name.includes(what) || what.includes(o.name));
        if (oi >= 0) { w.objects[oi] = { ...w.objects[oi], name: withW }; bump(w.objects[oi]); }
        w.narrative.events.push(`instead of ${what}: ${withW}`);
        w.corrections.push(`${what} → ${withW}`);
        break;
      }
      case 'replace-object': {
        // same slot, new occupant — id, transform, parent/placedOn and
        // every inbound relationship survive; identity + geometry change.
        // form/material are cleared so the scene re-derives the new
        // thing by name rather than showing the old occupant's shell.
        const o = (i.id !== undefined ? w.objects.find((x) => x.id === i.id) : null)
          ?? (i.match ? findEntity(w, i.match)?.kind === 'object'
              ? w.objects.find((x) => x.name === (findEntity(w, i.match!) as { name: string }).name) : null : null);
        if (!o) break;
        const name = i.with.replace(/^(?:a|an|the)\s+/i, '').trim();
        const oldName = o.name;
        delete o.form; delete o.material;
        o.descriptors = [];
        o.name = title(name);
        bump(o);
        w.narrative.events.push(`${oldName} replaced by ${o.name}`);
        w.corrections.push(`${oldName} → ${o.name}`);
        break;
      }
      case 'move-object': {
        const o = w.objects.find((o) => o.name.includes(i.match) || i.match.includes(o.name));
        if (o) { o.location = i.to; bump(o); }
        else w.objects.push({ id: mint('object'), kind: 'object', name: i.match, descriptors: [], location: i.to, v: 1 });
        break;
      }
      case 'move-entity': {
        if (i.delta.length !== 3 || !i.delta.every(Number.isFinite)) break;
        // a pointer drag made canonical — a scene-space offset on
        // the entity's computed position. Floor drags only: y is
        // the domain's business, not the hand's.
        const o = (i.id ? w.objects.find((x) => x.id === i.id) : null)
          ?? (i.match ? w.objects.find((x) => x.name === i.match || x.name.includes(i.match!) || i.match!.includes(x.name)) : null);
        if (!o) {
          // space furnishings aren't objects — a drag on one commits
          // the same spec edit an utterance does: a move-item carrying
          // a `from` fingerprint so a re-solve rebinds to this piece
          const p = i.id ? w.space?.furnishing.find((x) => x.id === i.id) : undefined;
          if (p && w.space && p.zone !== 'stair') {
            const from: [number, number] = [p.transform.position[0], p.transform.position[2]];
            const at: [number, number] = [+(from[0] + i.delta[0]).toFixed(2), +(from[1] + i.delta[2]).toFixed(2)];
            const res = applySpaceEdit(w.space, { kind: 'move-item', match: p.id, from, at });
            if (res.spec) { w.space = res.spec; w.narrative.events.push(res.note ?? `moved the ${p.concept}`); }
            else w.narrative.events.push(`the ${p.concept.replace(/-/g, ' ')} can't move — ${res.error}`);
          }
          break;
        }
        if (!canMove(w, o.id)) {
          w.narrative.events.push(`${o.name} sits where the design puts it — resize the parameters instead`);
          break;
        }
        const cl = (v: number) => isMetric(o) ? +v.toFixed(6) : Math.max(-4, Math.min(4, +v.toFixed(3)));
        if (o.spatial?.relation) {
          const at = formTransforms(w).get(o.id)?.position;
          if (!at) break;
          o.spatial = { version: 1, units: 'm', origin: at };
          delete o.offset;
        }
        if (o.parent && o.parent !== w.subjectId && o.attachOffset) {
          // attached — the drag slides it along its parent, it doesn't
          // leave the join. Structural membership is explicit, not
          // something a drift can accidentally undo.
          const [ax, ay, az] = o.attachOffset;
          o.attachOffset = [cl(ax + i.delta[0]), ay, cl(az + i.delta[2])];
          bump(o);
          w.narrative.events.push(`slid ${o.name} along its mount`);
          break;
        }
        const [ox, oy, oz] = o.offset ?? [0, 0, 0];
        o.offset = [cl(ox + i.delta[0]), isMetric(o) ? cl(oy + i.delta[1]) : oy, cl(oz + i.delta[2])];
        delete o.placedOn;              // a floor drag lifts it off whatever it sat on
        bump(o);
        w.narrative.events.push(`moved ${o.name}`);
        break;
      }
      case 'resize-entity': {
        if (i.factor !== undefined && (!Number.isFinite(i.factor) || i.factor <= 0)) break;
        if (i.value !== undefined && !Number.isFinite(i.value)) break;
        const o = (i.id ? w.objects.find((x) => x.id === i.id) : null)
          ?? (i.match ? w.objects.find((x) => x.name === i.match || x.name.includes(i.match!) || i.match!.includes(x.name)) : null);
        if (!o) {
          const p = i.id ? w.space?.furnishing.find((x) => x.id === i.id) : undefined;
          if (p && w.space && p.zone !== 'stair' && i.factor !== undefined) {
            const res = applySpaceEdit(w.space, {
              kind: 'scale-item', match: p.id,
              from: [p.transform.position[0], p.transform.position[2]],
              scale: +(((p.params?.scale as number | undefined) ?? 1) * i.factor).toFixed(3),
            });
            if (res.spec) { w.space = res.spec; w.narrative.events.push(res.note ?? `resized the ${p.concept}`); }
            else w.narrative.events.push(`the ${p.concept.replace(/-/g, ' ')} can't resize — ${res.error}`);
          }
          break;
        }
        if (i.param !== undefined && i.value !== undefined) {
          // assembly resize goes through the model path — the same
          // stated-param write, rerun and comparison an utterance
          // produces. The hand and the voice are the same edit.
          const key = i.param, val = i.value;
          const spec = { candidates: [key], label: `${o.name} resized`, op: 'set' as const, value: val, description: `${o.name} resized`, apply: (p: Record<string, number>) => { p[key] = val; } };
          const r = applyParamOverride(w, spec);
          if (r) { rerunRocket.push(spec.label); r.keys.forEach((k) => rocketKeys.add(k)); }
          else w.narrative.events.push(`${o.name} has no ${key} to resize`);
        } else if (i.factor !== undefined) {
          o.sizeScale = Math.max(0.4, Math.min(2.5, +(((o.sizeScale ?? 1) * i.factor).toFixed(3))));
          bump(o);
          w.narrative.events.push(`resized ${o.name} ×${(o.sizeScale).toFixed(2)}`);
        }
        break;
      }
      case 'rotate-entity': {
        if (!Number.isFinite(i.delta)) break;
        const o = (i.id ? w.objects.find((x) => x.id === i.id) : null)
          ?? (i.match ? w.objects.find((x) => x.name === i.match || x.name.includes(i.match!) || i.match!.includes(x.name)) : null);
        if (!o) {
          const p = i.id ? w.space?.furnishing.find((x) => x.id === i.id) : undefined;
          if (p && w.space && p.zone !== 'stair') {
            const res = applySpaceEdit(w.space, {
              kind: 'turn-item', match: p.id,
              from: [p.transform.position[0], p.transform.position[2]],
              yaw: p.transform.yaw + i.delta,
            });
            if (res.spec) { w.space = res.spec; w.narrative.events.push(res.note ?? `turned the ${p.concept}`); }
            else w.narrative.events.push(`the ${p.concept.replace(/-/g, ' ')} can't turn — ${res.error}`);
          }
          break;
        }
        if (!canMove(w, o.id)) {
          w.narrative.events.push(`${o.name} faces where the design puts it — that's a parameter, not a pose`);
          break;
        }
        // normalize to (-π, π] so the field stays small and hashable
        let r = ((o.rotateY ?? 0) + i.delta) % (2 * Math.PI);
        if (r > Math.PI) r -= 2 * Math.PI;
        if (r <= -Math.PI) r += 2 * Math.PI;
        o.rotateY = +r.toFixed(4);
        bump(o);
        w.narrative.events.push(`turned ${o.name} ${Math.round(i.delta * 180 / Math.PI)}°`);
        break;
      }
      case 'duplicate-entity': {
        const o = (i.id ? w.objects.find((x) => x.id === i.id) : null)
          ?? (i.match ? w.objects.find((x) => x.name === i.match || x.name.includes(i.match!) || i.match!.includes(x.name)) : null);
        if (!o) break;
        if (!canMove(w, o.id)) {
          w.narrative.events.push(`${o.name} belongs to the plan — add capacity through its parameters`);
          break;
        }
        const copy: WorldObject = {
          ...o, id: mint('object'), v: 1,
          descriptors: [...o.descriptors],
          form: o.form ? { ...o.form } : undefined,
        };
        const onto = i.targetId ? w.objects.find((x) => x.id === i.targetId && x.id !== copy.id) : null;
        if (onto) {
          copy.placedOn = onto.id;      // the copy lands on the surface it was dropped over
          delete copy.offset;
        } else if (i.delta) {
          const cl = (v: number) => Math.max(-4, Math.min(4, +v.toFixed(3)));
          const [ox, , oz] = o.offset ?? [0, 0, 0];
          copy.offset = [cl(ox + i.delta[0]), 0, cl(oz + i.delta[2])];
          delete copy.placedOn;         // dragged off → the clone lands on the floor
        }
        w.objects.push(copy);
        w.narrative.events.push(onto ? `another ${o.name}, on the ${onto.name}` : `another ${o.name}`);
        break;
      }
      case 'place-on': {
        const o = (i.id ? w.objects.find((x) => x.id === i.id) : null)
          ?? (i.match ? w.objects.find((x) => x.name === i.match || x.name.includes(i.match!) || i.match!.includes(x.name)) : null);
        const t = (i.targetId ? w.objects.find((x) => x.id === i.targetId) : null)
          ?? (i.targetMatch ? w.objects.find((x) => x.name === i.targetMatch || x.name.includes(i.targetMatch!) || i.targetMatch!.includes(x.name)) : null);
        if (!o || !t || o.id === t.id) break;
        if (!canMove(w, o.id)) {
          w.narrative.events.push(`${o.name} sits where the design puts it — resize the parameters instead`);
          break;
        }
        // no stacking cycles — following the chain must never return here
        let cycle = false;
        for (let cur: WorldObject | undefined = t; cur?.placedOn; cur = w.objects.find((x) => x.id === cur!.placedOn)) {
          if (cur.placedOn === o.id) { cycle = true; break; }
        }
        if (cycle) { w.narrative.events.push(`${o.name} can't rest on ${t.name} — they're already holding each other`); break; }
        o.placedOn = t.id;
        // resting on a surface replaces the hand's offset — the
        // surface is the position now. One owner of position: a
        // structural attach yields to gravity-rest.
        delete o.offset;
        if (o.parent && o.parent !== w.subjectId) { delete o.parent; delete o.attachOffset; delete o.attachYaw; }
        bump(o);
        w.narrative.events.push(`${o.name} on the ${t.name}`);
        break;
      }
      case 'attach-entity': {
        // structural join — child becomes a member of the parent's
        // assembly. The CHILD must be free (synced parts' membership
        // is the plan's); the PARENT may be synced — a cushion under
        // a seat follows the params honestly.
        const o = (i.id ? w.objects.find((x) => x.id === i.id) : null)
          ?? (i.match ? w.objects.find((x) => x.name === i.match || x.name.includes(i.match!) || i.match!.includes(x.name)) : null);
        const t = (i.targetId ? w.objects.find((x) => x.id === i.targetId) : null)
          ?? (i.targetMatch ? w.objects.find((x) => x.name === i.targetMatch || x.name.includes(i.targetMatch!) || i.targetMatch!.includes(x.name)) : null);
        if (!o || !t) { w.narrative.events.push('attach — no such pair'); break; }
        const verdict = canAttach(w, o.id, t.id);
        if (verdict !== 'ok') {
          w.narrative.events.push(verdict === 'self' ? `${o.name} can't attach to itself`
            : verdict === 'cycle' ? `${o.name} can't attach to ${t.name} — they'd hold each other`
            : verdict === 'child' ? `${o.name}'s place is the plan's — membership is a parameter, not a join`
            : 'attach — no such pair');
          break;
        }
        o.parent = t.id;
        delete o.placedOn;              // a join replaces a rest — one position owner
        delete o.offset;
        o.attachYaw = +(t.rotateY ?? 0).toFixed(4);   // the join's frame — a carrier's turn swings its members
        if (i.offset) o.attachOffset = i.offset.map((v) => +v.toFixed(3)) as [number, number, number];
        else delete o.attachOffset;     // voice attach → scene derives face-flush
        bump(o);
        w.narrative.events.push(`attached ${o.name} to ${t.name}`);
        break;
      }
      case 'place-object': {
        // plant an assembly into a generated world — placement keys on
        // the ROOT id, which may be the subject itself (subjects have
        // no object row; their parts hang off subjectId)
        const resolved = i.id !== undefined ? null : resolveObject(w, i.match ?? 'it', true);
        const id = i.id ?? (resolved && 'id' in resolved ? resolved.id : undefined);
        const o = id && id === w.subjectId ? { id, name: w.subject } : w.objects.find((x) => x.id === id);
        if (!o) { w.narrative.events.push('place — nothing to place'); break; }
        if (i.at.length !== 2 || !i.at.every(Number.isFinite) || (i.yaw !== undefined && !Number.isFinite(i.yaw))) {
          w.narrative.events.push('place — coordinates and yaw must be finite'); break;
        }
        const rootId = o.id === w.subjectId ? o.id : topAncestor(w, o.id);
        w.placements ??= {};
        w.placements[rootId] = { x: i.at[0], z: i.at[1], yaw: i.yaw ?? 0 };
        bump(w.objects.find((x) => x.id === rootId));
        w.narrative.events.push(`placed ${o.name} in the world`);
        break;
      }
      case 'unplace-object': {
        const resolved = i.id !== undefined ? null : resolveObject(w, i.match ?? 'it', true);
        const id = i.id ?? (resolved && 'id' in resolved ? resolved.id : undefined);
        const o = id && id === w.subjectId ? { id, name: w.subject } : w.objects.find((x) => x.id === id);
        const rootId = o ? (o.id === w.subjectId ? o.id : topAncestor(w, o.id)) : null;
        if (rootId && w.placements?.[rootId]) {
          delete w.placements[rootId];
          w.narrative.events.push(`${o!.name} is back in the scene`);
        }
        break;
      }
      case 'detach-entity': {
        const o = (i.id ? w.objects.find((x) => x.id === i.id) : null)
          ?? (i.match ? w.objects.find((x) => x.name === i.match || x.name.includes(i.match!) || i.match!.includes(x.name)) : null);
        if (!o) { w.narrative.events.push('detach — no such entity'); break; }
        if (!o.parent) { w.narrative.events.push(`${o.name} isn't attached to anything`); break; }
        // synced parts stay — the plan owns their membership;
        // refusal is explicit, never silent
        if (!canMove(w, o.id)) { w.narrative.events.push(`${o.name}'s membership is the plan's — the design put it there`); break; }
        const was = w.objects.find((x) => x.id === o.parent);
        delete o.parent; delete o.attachOffset; delete o.attachYaw;
        bump(o);
        w.narrative.events.push(`detached ${o.name}${was ? ` from ${was.name}` : ''}`);
        break;
      }
      case 'set-label': {
        // editable surface text — canonical content on the object,
        // rendered as a decal. Only the named fields change; every
        // other property of the thing stays exactly as it was.
        const o = (i.id ? w.objects.find((x) => x.id === i.id) : null)
          ?? (i.match ? w.objects.find((x) => x.name === i.match || x.name.includes(i.match!) || i.match!.includes(x.name)) : null)
          ?? w.objects.find((x) => x.label)                            // the already-labeled thing
          ?? w.objects.find((x) => w.subject && (x.name === w.subject.toLowerCase() || /body|shell|bottle|can|box|jar/.test(x.name)));
        const label = { ...(o ? (o.label ?? { content: '' }) : (w.subjectLabel ?? { content: '' })) };
        if (i.content !== undefined) label.content = i.content;
        if (i.color !== undefined) label.color = i.color;
        if (i.size !== undefined) label.size = i.size;
        if (i.sizeScale !== undefined) label.size = Math.min(0.3, Math.max(0.02, (label.size ?? 0.07) * i.sizeScale));
        if (i.font !== undefined) label.font = i.font;
        if (i.weight !== undefined) label.weight = i.weight;
        if (i.spacing !== undefined) label.spacing = i.spacing;
        if (i.align !== undefined) label.align = i.align;
        if (i.italic !== undefined) label.italic = i.italic;
        if (o) {
          if (label.content) { o.label = label as WorldObject['label']; bump(o); w.narrative.events.push(`${o.name} reads "${label.content}"`); }
          else if (o.label) { delete o.label; bump(o); w.narrative.events.push(`${o.name}'s label removed`); }
          else w.narrative.events.push('label — nothing to write on');
        } else if (label.content) { w.subjectLabel = label; w.narrative.events.push(`${w.subject ?? 'it'} reads "${label.content}"`); }
        else if (w.subjectLabel) { delete w.subjectLabel; w.narrative.events.push('label removed'); }
        else w.narrative.events.push('label — nothing to write on');
        break;
      }
      case 'focus': {
        const e = findEntity(w, i.match);
        if (e) { w.camera.shot = 'close'; w.camera.zoom = Math.max(w.camera.zoom, 0.7); }
        break;
      }
      case 'modify-entity': {
        const e = findEntity(w, i.match);
        if (!e) {
          // "make the bar longer" on a bar we haven't seen → the bar
          // becomes an entity instead of leaking into the subject
          const m = i.match.replace(/^(the|that|this|a|an)\s+/i, '').trim();
          if (m && !/^(it|this|that|them|him|her)$/i.test(m))
            w.objects.push({ id: mint('object'), kind: 'object', name: m, descriptors: [i.attribute], v: 1 });
          else attribute(w.descriptors, i.attribute);
          break;
        }
        if (e.kind === 'character') {
          const c = w.characters.find((c) => c.name === e.name);
          if (c) { attribute(c.descriptors, i.attribute); bump(c); }
        } else if (e.kind === 'object') {
          const o = w.objects.find((o) => o.name === e.name);
          if (o) {
            attribute(o.descriptors, i.attribute);
            if (/^(marble|wood|wooden|oak|walnut|brass|copper|steel|glass|concrete|leather|velvet|linen|stone|ceramic|iron|silver|gold|chrome)$/.test(i.attribute)) o.material = i.attribute;
            bump(o);
          }
        } else {
          attribute(w.descriptors, i.attribute);
        }
        break;
      }
      case 'set-representation':
        w.representation = i.kind;
        if (i.facet) w.facet = i.facet;
        break;
      case 'set-motion': {
        // authored/procedural motion on an entity — canonical, hashed;
        // the live view plays it. null clears it. Never drives a sim.
        const o = (i.id ? w.objects.find((x) => x.id === i.id) : null)
          ?? (() => { const e = i.match ? findEntity(w, i.match) : null; return e?.kind === 'object' ? w.objects.find((x) => x.name === e.name) : undefined; })();
        if (!o) { w.narrative.events.push('nothing by that name to move'); break; }
        if (i.motion) { o.motion = i.motion; w.narrative.events.push(`${o.name} — ${i.motion.kind}${i.motion.label ? ` (${i.motion.label})` : ''}`); }
        else if (o.motion) { delete o.motion; w.narrative.events.push(`${o.name} stopped`); }
        else break;
        bump(o);
        break;
      }
      case 'add-component': {
        if (!w.objects.some((o) => o.name === i.name)) {
          w.objects.push({
            id: mint('component'), kind: 'component', name: i.name,
            descriptors: [...i.descriptors], material: i.material, parent: w.subjectId, v: 1,
          });
        } else {
          const o = w.objects.find((o) => o.name === i.name)!;
          i.descriptors.forEach((d) => attribute(o.descriptors, d));
          if (i.material) o.material = i.material;
          bump(o);
        }
        // a product is forming — represent it as an object, not a scene
        if (w.representation === 'scene' && w.subjectKind !== 'business' && w.subjectKind !== 'place') w.representation = 'object';
        break;
      }
      case 'use-material': {
        if (i.id !== undefined) {
          const o = w.objects.find((x) => x.id === i.id);
          if (o && o.material !== i.material) { o.material = i.material; bump(o); }
          break;
        }
        // stated material command — write it onto the components it
        // belongs to. accents touch detail parts; "use X" restyles the
        // body (shell/structure), never the contents or the glazing;
        // a match ("the legs in walnut") restyles just that component
        if (i.match) {
          const m = i.match.trim().toLowerCase().replace(/^(?:the|a|an)\s+/, '');
          const stem = m.replace(/s$/, '');
          // "the legs in walnut" — a plural restyles every member
          const plural = /s$/.test(m) && !/ss$/.test(m)
            ? w.objects.filter((x) => x.name === stem || x.name === m || x.name.startsWith(stem + '-'))
            : [];
          const e = findEntity(w, i.match);
          const o = e?.kind === 'object' ? w.objects.find((x) => x.name === e.name) : null;
          const list = plural.length ? plural : (o ? [o] : []);
          if (list.length) {
            for (const ob of list) if (ob.material !== i.material) { ob.material = i.material; bump(ob); }
            w.narrative.events.push(`${i.match} → ${i.material}`);
          } else if (e?.kind === 'subject' || !e) {
            // the product itself, or a part it doesn't have yet — the
            // words describe the subject, not a new object
            attribute(w.descriptors, i.material);
          } else w.narrative.events.push(`no ${i.match} to make of ${i.material}`);
          break;
        }
        const comps = w.objects.filter((o) => o.form);
        if (!comps.length) { attribute(w.descriptors, i.material); break; }
        const targets = i.scope === 'accents'
          ? comps.filter((o) => o.role === 'detail' || o.role === 'soft' || /accent|trim|knob|button|switch|dial|lever|handle|rail|bezel|crown|clasp|buckle|stitch|strap/.test(o.name))
          : comps.filter((o) => o.role === 'shell' || o.role === 'structure');
        for (const o of targets.length ? targets : comps.filter((o) => o.role !== 'contents' && o.role !== 'transparent')) {
          if (o.material !== i.material) { o.material = i.material; bump(o); }
        }
        break;
      }
      case 'set-color': {
        if (i.id !== undefined) {
          const o = w.objects.find((x) => x.id === i.id);
          if (o) {
            o.descriptors = o.descriptors.filter((d) => !COLORS.has(d));
            push(o.descriptors, i.color); bump(o);
          }
          break;
        }
        const e = findEntity(w, i.match);
        const target = e?.kind === 'object'
          ? w.objects.find((o) => o.name === e.name)
          : e?.kind === 'character'
            ? w.characters.find((c) => c.name === e.name)
            : null;
        if (target) {
          target.descriptors = target.descriptors.filter((d) => !COLORS.has(d));
          push(target.descriptors, i.color);
          bump(target);
        } else if (e?.kind !== 'subject' && !/^(it|this|that|them)$/i.test(i.match)) {
          // "make the cap silver" when no cap exists → the cap becomes
          // a component of the subject; the subject stays clean
          const m = i.match.replace(/^(the|a|an)\s+/i, '').trim();
          w.objects.push({
            id: mint('object'), kind: 'component', name: m,
            descriptors: [i.color], parent: w.subjectId, v: 1,
          });
        } else {
          w.descriptors = w.descriptors.filter((d) => !COLORS.has(d));
          push(w.descriptors, i.color);
        }
        break;
      }
      case 'invite': {
        if (!w.participants.some((p) => p.name.toLowerCase() === i.name.toLowerCase()))
          w.participants.push({ id: `p${w.participants.length}`, name: i.name, role: i.role });
        w.narrative.events.push(`${i.name} was invited`);
        break;
      }
      case 'sim-assume': {
        const hit = parseAssumption(i.text);
        // scope ('s2' etc.) comes from the interpreter when a rocket
        // component is selected — the edit lands on that stage's keys
        const applied = hit && autoRerunParams(w) ? applyParamOverride(w, hit, i.scope) : null;
        if (hit && applied) {
          // trajectory model — a stated param is a model change:
          // persisted (canonical) and rerun at the end of the batch
          applied.keys.forEach((k) => rocketKeys.add(k));
          rerunRocket.push(applied.keys.length > 1 ? `${hit.label} (all stages)` : hit.label);
          w.narrative.events.push(`${hit.label} — applied to the model`);
          break;
        }
        w.simDraft = [...(w.simDraft ?? []), {
          key: hit?.candidates[0] ?? 'note',
          label: hit?.label ?? i.label,
          value: hit?.description ?? i.label,
          source: 'stated',
          text: i.text,
        }];
        w.narrative.events.push(`assumed — ${hit?.label ?? i.label}`);
        break;
      }
      case 'sim-reset': {
        w.simParams = {};
        w.simDraft = [];
        if (activeModelId(w)) {
          recordSim(w, runScenario(w, [], 'baseline'));
          w.narrative.events.push('restored baseline — reran');
        } else w.narrative.events.push('parameters cleared');
        break;
      }
      case 'sim-restore': {
        // replay a historical run's exact configuration — the run's
        // own immutable snapshot, written back as canonical params.
        // 'best' resolves through the latest optimization session.
        const runs = w.simulations ?? [];
        let idx: number;
        if (i.index === 'best') {
          const bestId = w.optRuns?.at(-1)?.bestId;
          idx = bestId ? runs.findIndex((s) => s.id === bestId) : -1;
          if (idx < 0) { w.narrative.events.push('no optimization session on record — nothing to restore'); break; }
        } else idx = i.index < 0 ? runs.length - 1 : i.index;
        const src = runs[idx];
        if (src?.configSnapshot) {
          w.simParams = { ...src.configSnapshot };
          w.simDraft = [];
          // transform-owned layouts (the marble table) restore their
          // recorded arrangement too — params alone aren't the design
          if (src.entitySnapshot) {
            for (const o of w.objects) {
              const s = src.entitySnapshot[o.name ?? ''];
              if (!s || !o.form) continue;
              if (s.offset) o.offset = [...s.offset]; else delete o.offset;
              if (s.rotateY !== undefined) o.rotateY = s.rotateY; else delete o.rotateY;
              if (s.sizeScale !== undefined) o.sizeScale = s.sizeScale; else delete o.sizeScale;
            }
          }
          recordSim(w, runScenario(w, persistedParamSpecs(w), `restored run ${idx + 1}`));
          w.narrative.events.push(`restored run ${idx + 1}'s configuration — reran`);
        } else w.narrative.events.push(`run ${idx + 1} has no recorded configuration`);
        break;
      }
      case 'sim-run': case 'sim-analyze': {
        // "why was that candidate rejected" — the reasons live on
        // the run records themselves; surface the latest rejection
        if (i.type === 'sim-analyze' && i.about === 'optimize') {
          const session = w.optRuns?.at(-1);
          const sims = w.simulations ?? [];
          if (!session) { w.narrative.events.push('no optimization session on record'); break; }
          const last = sims.filter((s) => s.opt?.run === session.id && !s.opt.accepted).at(-1);
          const best = sims.find((s) => s.id === session.bestId);
          w.narrative.events.push(last
            ? `${last.name} rejected — ${last.opt!.reason}`
            : `no rejected candidates — ${session.evaluated} evaluated, ${session.feasible} feasible${best ? `, best: ${best.name}` : ''}`);
          break;
        }
        // "compare the runs" / "why did run two do better" — the
        // answer is already measured; surface it, don't recompute
        if (i.type === 'sim-analyze' && i.about === 'compare') {
          const sims = w.simulations ?? [];
          const latest = sims.at(-1);
          if (latest && sims.length > 1) {
            if (!latest.vs) latest.vs = compareSims(sims[sims.length - 2], latest);
            w.narrative.events.push('compared the last two runs');
          } else w.narrative.events.push('nothing to compare yet');
          break;
        }
        const draft = w.simDraft ?? [];
        const applies = [...persistedParamSpecs(w), ...draft.map((d) => parseAssumption(d.text ?? '')).filter((x): x is NonNullable<typeof x> => !!x)];
        recordSim(w, runScenario(w, applies, draft.length ? draft.map((d) => d.label).join(' + ') : `run ${(w.simulations?.length ?? 0) + 1}`));
        w.simDraft = [];
        w.narrative.events.push(`ran the scenario — ${w.simulations?.at(-1)?.name}`);
        break;
      }
      case 'sim-optimize': {
        // trajectory models → the bounded search: every candidate a
        // recorded run, hard constraints gate the objective, the
        // session lands on w.optRuns. Other models keep the
        // single-lever heuristic.
        if (activeModelId(w) === 'rocket' && constructEnabled()) {
          const { request, clarify } = resolveOptRequest(w, i.opt ?? {});
          if (clarify || !request) {
            w.narrative.events.push(clarify ?? 'cannot optimize this model');
            break;
          }
          const sessionId = `opt_${(w.optRuns?.length ?? 0) + 1}`;
          const { session, sims } = coordinate(w, request, sessionId);
          for (const s of sims) recordSim(w, s);
          w.optRuns = [...(w.optRuns ?? []).slice(-7), session];
          const best = session.bestId ? sims.find((s) => s.id === session.bestId) : null;
          w.narrative.events.push(
            `optimized — ${request.objective.label}${request.constraint ? ` under "${request.constraint.label}"` : ''}: ` +
            `${session.evaluated} evaluated · ${session.feasible} feasible` +
            `${best ? ` · best: ${best.name}` : ''} · ${session.stopReason}`);
          w.simDraft = [];
        } else {
          const draft = w.simDraft ?? [];
          const applies = draft.map((d) => parseAssumption(d.text ?? '')).filter((x): x is NonNullable<typeof x> => !!x);
          const sim = optimizeFor(w, i.goal, applies);
          if (sim) {
            recordSim(w, sim);
            w.simDraft = [];
            w.narrative.events.push(`optimized — ${i.goal ?? 'the concept'}`);
          } else {
            w.narrative.events.push(`no model to optimize against yet`);
          }
        }
        break;
      }
      case 'sim-solve': {
        const draft = w.simDraft ?? [];
        const applies = draft.map((d) => parseAssumption(d.text ?? '')).filter((x): x is NonNullable<typeof x> => !!x);
        const sim = solveFor(w, i.param, applies);
        if (sim) {
          recordSim(w, sim);
          w.simDraft = [];
          w.narrative.events.push(`solved — ${i.param}`);
        } else {
          w.narrative.events.push(`couldn't solve for ${i.param}`);
        }
        break;
      }
      case 'rehearse': {
        w.facet = 'experience';
        w.representation = 'scene';
        w.people.present = true;
        w.experience = i.scenario;
        w.narrative.events.push(`rehearsing: ${i.scenario}`);
        break;
      }
      case 'set-perspective':
        w.perspective = i.perspective;
        w.narrative.events.push(`perspective: ${i.perspective}`);
        break;
      case 'materialize': {
        // Development analysis is derived from this imagination and
        // lives *on* it — branch-scoped, serializable, survives undo.
        w.development = analyzeDevelopment(w, i.focus);
        w.narrative.events.push(`development path analyzed${i.focus ? `: ${i.focus}` : ''}`);
        break;
      }
      case 'narrate':
        w.mode = 'story';
        w.narrative.events.push(i.text);
        w.narrative.currentScene = i.text;
        break;
      case 'scenario': {
        w.mode = 'future';
        const s = (w.scenario ??= { assumptions: [], branch: 0 });
        if (i.horizon) s.horizon = i.horizon;
        if (i.assumption) push(s.assumptions, i.assumption);
        if (i.facet) s.facet = i.facet;
        if (i.newBranch) s.branch += 1;
        // facets become subjects so the visual can materialize them
        if (i.facet) w.facet = i.facet;
        if (i.facet && !w.subject) {
          w.subject = `my ${i.facet}`; w.subjectKind = 'concept'; w.subjectId = mint('subject');
        }
        break;
      }
      // ── world-engine ops — the delta log. Geometry derives from
      //    these sections; the ops themselves are the canonical edit. ──
      case 'world-generate': {
        const v = validateSpec(i.spec);
        if (!v.spec) { w.narrative.events.push(`world spec rejected — ${v.issues[0]?.detail ?? 'invalid'}`); break; }
        const spec = v.spec;
        w.generation = {
          seed: i.seed | 0,
          generatorVersions: { ...GEN_VERSIONS },
          spec,
          extents: { sizeMeters: SCALE_METERS[spec.scale], originOffset: [0, 0] },
        };
        w.laws = { ...(LAW_PRESETS[spec.laws] ?? EARTH_LAWS) };
        w.laws.seaLevel = spec.water.seaLevel;
        w.time = { dateTime: spec.time ?? '2025-06-21T17:30:00', speed: 1, season: spec.climate.season };
        w.weather = { state: (WEATHER_STATES.includes(spec.weather as WeatherState) ? spec.weather : 'clear') as WeatherState, intensity: 0.5 };
        w.deltas = emptyDeltas();
        w.spawn = { points: [{ id: 'spawn-default', position: [0, 0, 0], heading: 0 }] , default: 'spawn-default' };
        w.reality = { tier: 'R0', quality: 'auto', pinnedFrames: [] };
        if (w.meta) w.meta.originalIntent = spec.setting;
        w.narrative.events.push(`world generated — ${spec.setting} (seed ${i.seed}, ${SCALE_METERS[spec.scale]}m)`);
        break;
      }
      case 'spec-update': {
        if (!w.generation?.spec) break;
        const merged = { ...w.generation.spec, ...i.patch, version: 1 as const };
        const v = validateSpec(merged);
        if (v.spec) {
          // a mood/setting re-word re-reads the vibe unless the patch
          // carried its own vector — the spec keeps interpreting words
          if ((i.patch.mood !== undefined || i.patch.setting !== undefined) && i.patch.vibe === undefined) {
            const nv = vibeVector(`${v.spec.setting} ${v.spec.mood ?? ''}`);
            if (nv) { const { weather: _w, time: _t, ...vec } = nv; void _w; void _t; v.spec.vibe = vec; }
            else delete v.spec.vibe;
          }
          w.generation.spec = v.spec;
        }
        else w.narrative.events.push(`spec edit rejected — ${v.issues[0]?.detail ?? 'invalid'}`);
        break;
      }
      case 'set-laws': {
        if (!w.laws) w.laws = { ...EARTH_LAWS };
        for (const k of LAW_KEYS) {
          const v = i.laws[k];
          if (v !== undefined && Number.isFinite(v)) w.laws[k] = v;
        }
        break;
      }
      case 'world-time': {
        if (!w.time) w.time = { dateTime: '2025-06-21T12:00:00', speed: 1, season: 'summer' };
        const t = i.time;
        if (t.dateTime !== undefined && !Number.isNaN(Date.parse(t.dateTime))) w.time.dateTime = t.dateTime;
        if (t.speed !== undefined && Number.isFinite(t.speed) && t.speed >= 0 && t.speed <= 3600) w.time.speed = t.speed;
        if (t.season !== undefined && SEASONS.includes(t.season)) w.time.season = t.season;
        break;
      }
      case 'world-weather': {
        if (!w.weather) w.weather = { state: 'clear', intensity: 0.5 };
        const x = i.weather;
        if (x.state !== undefined && WEATHER_STATES.includes(x.state)) w.weather.state = x.state;
        if (x.intensity !== undefined) w.weather.intensity = Math.min(1, Math.max(0, x.intensity));
        if (x.transitioning !== undefined) w.weather.transitioning = x.transitioning;
        break;
      }
      case 'sculpt-terrain': {
        if (!w.deltas) w.deltas = emptyDeltas();
        w.deltas.terrain = [...w.deltas.terrain, i.stroke].slice(-DELTA_CAPS.terrain);
        break;
      }
      case 'paint-biome': {
        if (!w.deltas) w.deltas = emptyDeltas();
        w.deltas.surface = [...w.deltas.surface, i.stroke].slice(-DELTA_CAPS.surface);
        break;
      }
      case 'scatter-brush': {
        if (!w.deltas) w.deltas = emptyDeltas();
        w.deltas.scatters = [...w.deltas.scatters, i.stroke].slice(-DELTA_CAPS.scatters);
        break;
      }
      case 'add-spline': {
        if (!w.deltas) w.deltas = emptyDeltas();
        w.deltas.splines = [...w.deltas.splines, i.spline].slice(-DELTA_CAPS.splines);
        break;
      }
      case 'water-edit': {
        if (!w.deltas) w.deltas = emptyDeltas();
        w.deltas.water = [...w.deltas.water, i.edit].slice(-DELTA_CAPS.water);
        break;
      }
      case 'name-region': {
        if (!w.deltas) w.deltas = emptyDeltas();
        const rest = w.deltas.regions.filter((r) => r.id !== i.region.id && r.name !== i.region.name);
        w.deltas.regions = [...rest, i.region].slice(-DELTA_CAPS.regions);
        break;
      }
      case 'regen-region': {
        const region = w.deltas?.regions.find((r) => r.id === i.regionId);
        if (!region) break;
        region.meta = {
          ...region.meta,
          regenSeed: String(hashString(`${w.generation?.seed ?? w.seed}:${region.id}:${region.meta?.regenSeed ?? '0'}`) >>> 0),
        };
        if (i.subSpec && w.generation?.spec) {
          const v = validateSpec({ ...w.generation.spec, ...i.subSpec });
          if (v.spec) w.generation.spec = v.spec;
        }
        break;
      }
      case 'remove-delta': {
        const list = w.deltas?.[i.section];
        if (list) (w.deltas as unknown as Record<string, { id: string }[]>)[i.section] = list.filter((d) => d.id !== i.id);
        break;
      }
      case 'set-spawn': {
        if (!w.spawn) w.spawn = { points: [] };
        w.spawn.points = [...w.spawn.points.filter((p) => p.id !== i.point.id), i.point].slice(0, 16);
        w.spawn.default ??= i.point.id;
        break;
      }
      case 'set-avatar': {
        w.avatar = { position: [0, 0, 0], heading: 0, mode: 'walk', ...w.avatar, ...i.avatar };
        break;
      }
      case 'set-reality': {
        w.reality = { tier: 'R0', quality: 'auto', pinnedFrames: [], ...w.reality, ...i.settings };
        break;
      }
      case 'set-challenge': {
        w.challenge = i.challenge ?? undefined;      // null clears the goal
        break;
      }
      case 'world-restore': {
        // inverse path for whole-section ops (generate/regen/variant)
        const rw = w as unknown as Record<string, unknown>;
        for (const [k, v] of Object.entries(i.sections)) rw[k] = v;
        break;
      }
      case 'drive-record': {
        // a drive's recorded inputs land canonical (Phase 12) — the
        // reducer replays them through the heightfield solver, files
        // the run like every other recorded result, and parks the
        // vehicle where the drive actually ended.
        const d = i.drive;
        const spot = d?.rootId ? w.placements?.[d.rootId] : undefined;
        if (!w.generation?.spec || !spot) { w.narrative.events.push('drive — the vehicle isn\'t planted in this world'); break; }
        if (!d.inputs?.length || !d.inputs.every((f) => [f.t, f.throttle, f.brake, f.steer].every(Number.isFinite))
          || ![d.start?.x, d.start?.z, d.start?.yaw].every(Number.isFinite)) {
          w.narrative.events.push('drive — the recorded inputs are malformed; nothing landed'); break;
        }
        w.drive = {
          rootId: d.rootId,
          start: { x: d.start.x, z: d.start.z, yaw: d.start.yaw },
          inputs: d.inputs.slice(0, 20000).map((f) => ({
            t: +f.t.toFixed(3), throttle: +f.throttle.toFixed(3), brake: +f.brake.toFixed(3), steer: +f.steer.toFixed(3),
          })),
        };
        const carName = (d.rootId === w.subjectId ? w.subject : w.objects.find((o) => o.id === d.rootId)?.name) ?? 'the vehicle';
        recordSim(w, runScenario(w, persistedParamSpecs(w), `a drive — ${carName}`));
        const run = w.simulations!.at(-1)!;
        run.drive = JSON.parse(JSON.stringify(w.drive));   // the record is self-contained
        // park it — the placement moves to where the recorded drive
        // ended; undoing restores both the log and the parking spot
        const end = run.trajectory?.at(-1);
        if (run.status === 'completed' && end?.x !== undefined && end?.z !== undefined)
          w.placements![d.rootId] = { x: +end.x.toFixed(2), z: +end.z.toFixed(2), yaw: end.yaw ?? spot.yaw ?? 0 };
        w.narrative.events.push(run.status === 'completed'
          ? `recorded a drive — ${carName} parked where it stopped`
          : `recorded the drive log — the replay came back ${run.status ?? 'empty'}`);
        break;
      }
      // interaction intents are handled by the engine (history, save, explain…)
      case 'rewind': case 'alternate': case 'save': case 'load': case 'clear':
      case 'undo': case 'redo': case 'explain': case 'clarify':
      case 'choose': case 'combine': case 'compare': case 'develop-query':
      case 'play-list': case 'world-variant':
        break;
    }
    if (canonicalJSON(w) !== before) w.stateVersion = (w.stateVersion ?? 0) + 1;
  }
  // experiment loop: on a trajectory model every stated parameter
  // change is a model change — apply any drafts the batch left
  // behind (e.g. a spec that preceded the subject it describes)
  // and rerun once so the consequence is immediately visible.
  const modelId = activeModelId(w);
  if (modelId === 'rocket' || modelId === 'chair' || modelId === 'marble' || modelId === 'tower' || modelId === 'launcher' || modelId === 'vehicle' || modelId === 'drive' || modelId === 'banana' || modelId === 'mechanism' || modelId === 'business' || modelId === 'garment') {
    const specs = (w.simDraft ?? []).map((d) => parseAssumption(d.text ?? '')).filter((x): x is NonNullable<typeof x> => !!x);
    for (const s of specs) {
      const r = applyParamOverride(w, s);
      if (r) { rerunRocket.push(s.label); r.keys.forEach((k) => rocketKeys.add(k)); }
    }
    if (specs.length) w.simDraft = (w.simDraft ?? []).filter((d) => !parseAssumption(d.text ?? ''));
    if (constructEnabled() && modelId === 'chair') {
      // the canonical chair — same plan→validate→assemble contract
      // as the rocket: rejected plans change nothing
      const creating = !w.objects.some((o) => o.name === 'seat');
      if (creating) {
        const domain = domainFor(w.subject ?? '');
        const plan = domain?.templates['dining-chair']?.(w.subject ?? 'a chair');
        const errors = plan ? validatePlan(plan, domain) : ['no construction domain handles this subject'];
        if (plan && !errors.length) {
          const applied = syncChairAssembly(w, effectiveParams(w));
          if (applied) w.narrative.events.push(`constructed ${plan.entities.length}-entity assembly — plan validated (${plan.ops.length} ops, ${plan.assumptions.length} assumptions)`);
        } else {
          w.narrative.events.push(`construction plan rejected — ${errors.slice(0, 2).join('; ') || 'no domain'}`);
        }
      } else {
        const applied = syncChairAssembly(w, effectiveParams(w));
        if (applied && !rerunRocket.length) w.stateVersion = (w.stateVersion ?? 0) + 1;
      }
    }
    if (constructEnabled() && modelId === 'marble') {
      // the canonical marble table — same plan→validate→assemble
      // contract: rejected plans change nothing. Layout lives in
      // entity transforms; params own the physics.
      // 'ball' is the marker — a stray user 'table' must not block
      // the kit; the sync will adopt it as the canonical surface
      const creating = !w.objects.some((o) => o.name === 'ball');
      if (creating) {
        const domain = domainFor(w.subject ?? '');
        const plan = domain?.templates['marble-table']?.(w.subject ?? 'a marble run');
        const errors = plan ? validatePlan(plan, domain) : ['no construction domain handles this subject'];
        if (plan && !errors.length) {
          const applied = syncMarbleAssembly(w, effectiveParams(w), true);
          if (applied) w.narrative.events.push(`constructed ${plan.entities.length}-entity assembly — plan validated (${plan.ops.length} ops, ${plan.assumptions.length} assumptions)`);
        } else {
          w.narrative.events.push(`construction plan rejected — ${errors.slice(0, 2).join('; ') || 'no domain'}`);
        }
      } else {
        const applied = syncMarbleAssembly(w, effectiveParams(w));
        if (applied && !rerunRocket.length) w.stateVersion = (w.stateVersion ?? 0) + 1;
      }
    }
    if (constructEnabled() && modelId === 'tower') {
      // the canonical block stack — same plan→validate→assemble
      // contract; `blocks` owns the count, transforms stay the user's
      const creating = !w.objects.some((o) => o.name === 'plinth');
      if (creating) {
        const domain = domainFor(w.subject ?? '');
        const plan = domain?.templates['block-tower']?.(w.subject ?? 'a block tower');
        const errors = plan ? validatePlan(plan, domain) : ['no construction domain handles this subject'];
        if (plan && !errors.length) {
          const applied = syncTowerAssembly(w, effectiveParams(w), true);
          if (applied) w.narrative.events.push(`constructed ${plan.entities.length}-entity assembly — plan validated (${plan.ops.length} ops, ${plan.assumptions.length} assumptions)`);
        } else {
          w.narrative.events.push(`construction plan rejected — ${errors.slice(0, 2).join('; ') || 'no domain'}`);
        }
      } else {
        // `blocks` changed this batch → growth may top the stack up;
        // any other rerun syncs forms only — deletions always hold
        const applied = syncTowerAssembly(w, effectiveParams(w), false, rocketKeys.has('blocks'));
        if (applied && !rerunRocket.length) w.stateVersion = (w.stateVersion ?? 0) + 1;
      }
    }
    if (constructEnabled() && modelId === 'launcher') {
      // the canonical launcher rig — `angle` owns the tube's aim;
      // dragging the basket is a real change to the target
      const creating = !w.objects.some((o) => o.name === 'launcher');
      if (creating) {
        const domain = domainFor(w.subject ?? '');
        const plan = domain?.templates['ball-launcher']?.(w.subject ?? 'a ball launcher');
        const errors = plan ? validatePlan(plan, domain) : ['no construction domain handles this subject'];
        if (plan && !errors.length) {
          const applied = syncLauncherAssembly(w, effectiveParams(w), true);
          if (applied) w.narrative.events.push(`constructed ${plan.entities.length}-entity assembly — plan validated (${plan.ops.length} ops, ${plan.assumptions.length} assumptions)`);
        } else {
          w.narrative.events.push(`construction plan rejected — ${errors.slice(0, 2).join('; ') || 'no domain'}`);
        }
      } else {
        const applied = syncLauncherAssembly(w, effectiveParams(w));
        if (applied && !rerunRocket.length) w.stateVersion = (w.stateVersion ?? 0) + 1;
      }
    }
    if (constructEnabled() && modelId === 'mechanism') {
      // the canonical Scotch yoke — same plan→validate→assemble
      // contract. Params own the kinematics (stroke = 2·crank
      // radius, rpm = input speed); the geometry IS the mechanism.
      const creating = !w.objects.some((o) => o.name === 'wheel');
      if (creating) {
        const domain = domainFor(w.subject ?? '');
        const plan = domain?.templates['scotch-yoke']?.(w.subject ?? 'a scotch-yoke mechanism');
        const errors = plan ? validatePlan(plan, domain) : ['no construction domain handles this subject'];
        if (plan && !errors.length) {
          const applied = syncMechanismAssembly(w, effectiveParams(w));
          if (applied) w.narrative.events.push(`constructed ${plan.entities.length}-entity assembly — plan validated (${plan.ops.length} ops, ${plan.assumptions.length} assumptions)`);
        } else {
          w.narrative.events.push(`construction plan rejected — ${errors.slice(0, 2).join('; ') || 'no domain'}`);
        }
      } else {
        const applied = syncMechanismAssembly(w, effectiveParams(w));
        if (applied && !rerunRocket.length) w.stateVersion = (w.stateVersion ?? 0) + 1;
      }
    }
    if (constructEnabled() && modelId === 'rocket') {
      // the canonical assembly exists and its geometry follows the
      // config — geometry keys rebuild forms; mass/thrust keys only
      // change simulation inputs (dependency-aware invalidation)
      const p = effectiveParams(w);
      const cfg = paramsToConfig(p);
      // FIRST creation goes through the construction contract:
      // domain template proposes a plan → schema + domain rules
      // validate it whole → only then do ops touch the world.
      // A rejected plan changes nothing.
      const creating = !w.objects.some((o) => o.name === 'stage-1');
      let applied = false;
      if (creating) {
        const domain = domainFor(w.subject ?? '');
        const plan = domain?.templates['two-stage']?.(w.subject ?? 'a two-stage rocket');
        const errors = plan ? validatePlan(plan, domain) : ['no construction domain handles this subject'];
        if (plan && !errors.length) {
          applied = syncRocketAssembly(w, p, cfg);
          // a rocket sits on a pad until the user names somewhere
          // else — inferred environment, honest and overridable
          if (applied && !w.environment.location) w.environment.location = 'Launch Pad';
          w.narrative.events.push(`constructed ${plan.entities.length}-entity assembly — plan validated (${plan.ops.length} ops, ${plan.assumptions.length} assumptions)`);
        } else {
          w.narrative.events.push(`construction plan rejected — ${errors.slice(0, 2).join('; ') || 'no domain'}`);
        }
      } else applied = syncRocketAssembly(w, p, cfg);
      if (applied && !creating) {
        if (!rerunRocket.length) w.stateVersion = (w.stateVersion ?? 0) + 1;
        if (rocketKeys.size && ![...rocketKeys].every((k) => GEOM_KEYS.has(k)))
          w.narrative.events.push('model updated — geometry unchanged (simulation inputs only)');
      }
    }
    if (rerunRocket.length) {
      w.stateVersion = (w.stateVersion ?? 0) + 1;
      recordSim(w, runScenario(w, persistedParamSpecs(w), rerunRocket.join(' + ')));
      w.narrative.events.push(`reran — ${rerunRocket.join(' + ')}`);
    }
  }
  setReferents(w);
  return w;
}

function title(s: string) {
  return s.replace(/\b\w/g, (c) => c.toUpperCase());
}

// Short human-readable summary of the world, used for version labels.
export function worldLabel(w: WorldState): string {
  if (!w.subject) return 'a blank canvas';
  const bits: string[] = [];
  const env = w.environment;
  const when = env.timeOfDay ? `, ${env.timeOfDay.replace('-', ' ')}` : '';
  bits.push(`${w.descriptors.slice(-2).join(' ')} ${w.subject}`.replace(/\s+/g, ' ').trim());
  if (env.location) bits.push(`in ${env.location}`);
  return bits.join(' ') + when;
}
