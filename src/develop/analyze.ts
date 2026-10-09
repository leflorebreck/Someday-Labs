// ─────────────────────────────────────────────────────────────
// DEVELOPMENT ENGINE — derives "what would it take" from the
// imagination itself. Domain-agnostic: structure is inferred
// from entities, components, mode and subject — not from a
// giant hard-coded taxonomy (templates are small seed shapes
// that entities extend).
// ─────────────────────────────────────────────────────────────

import type { ImaginationState } from '../core/types';
import type {
  Action, ActionStatus, ActionType, Blocker, Capability, Decision, Dependency,
  DevCategory, DevelopmentGoal, ExecutionMode,
  ExpectedOutput, MaterializationState, NextActionRecommendation, ProviderReference,
  ReqCategory, Requirement,
} from './types';
import { providerRefFor, registry } from './registry';

interface ReqSeed { desc: string; cat: ReqCategory; after?: number[]; action?: string }

const TEMPLATES: Record<DevCategory, ReqSeed[]> = {
  product: [
    { desc: 'Define the brand', cat: 'concept' },
    { desc: '{subject} specification', cat: 'design', action: 'Finalize the specification' },
    { desc: 'Packaging', cat: 'design', after: [1] },
    { desc: 'Contents & formula', cat: 'engineering', after: [1] },
    { desc: 'Manufacturing path', cat: 'procurement', after: [1, 2] },
    { desc: 'Compliance & labeling', cat: 'legal', after: [1] },
    { desc: 'Launch assets & distribution', cat: 'marketing', after: [0, 4] },
  ],
  business: [
    { desc: 'Concept & brand', cat: 'concept' },
    { desc: 'Location & site', cat: 'financial' },
    { desc: 'Interior & spatial design', cat: 'design', after: [1] },
    { desc: 'Menu / offering', cat: 'concept' },
    { desc: 'Equipment & fit-out', cat: 'procurement', after: [2] },
    { desc: 'Suppliers & sourcing', cat: 'operations', after: [3] },
    { desc: 'Staffing & team', cat: 'operations' },
    { desc: 'Launch plan', cat: 'marketing', after: [0, 4, 6] },
  ],
  software: [
    { desc: 'Product definition', cat: 'concept' },
    { desc: 'UX & flows', cat: 'design', after: [0] },
    { desc: 'Architecture', cat: 'technical', after: [0] },
    { desc: 'Implementation', cat: 'engineering', after: [1, 2] },
    { desc: 'Testing & validation', cat: 'technical', after: [3] },
    { desc: 'Deployment & launch', cat: 'operations', after: [4] },
  ],
  story: [
    { desc: 'Script / outline', cat: 'concept' },
    { desc: 'Characters & casting', cat: 'concept' },
    { desc: 'Locations', cat: 'operations' },
    { desc: 'Storyboards & visual direction', cat: 'design', after: [0] },
    { desc: 'Production', cat: 'operations', after: [0, 1, 2, 3] },
    { desc: 'Edit & post', cat: 'technical', after: [4] },
    { desc: 'Distribution', cat: 'marketing', after: [5] },
  ],
  space: [
    { desc: 'Concept & purpose', cat: 'concept' },
    { desc: 'Site & structure', cat: 'operations' },
    { desc: 'Design & layout', cat: 'design', after: [1] },
    { desc: 'Permits & compliance', cat: 'legal', after: [1] },
    { desc: 'Fit-out & build', cat: 'procurement', after: [2, 3] },
    { desc: 'Opening', cat: 'marketing', after: [4] },
  ],
  media: [
    { desc: 'Concept', cat: 'concept' },
    { desc: 'Visual direction', cat: 'design', after: [0] },
    { desc: 'Production', cat: 'operations', after: [1] },
    { desc: 'Release', cat: 'marketing', after: [2] },
  ],
  service: [
    { desc: 'Service definition', cat: 'concept' },
    { desc: 'Experience design', cat: 'design', after: [0] },
    { desc: 'Operations & delivery', cat: 'operations', after: [1] },
    { desc: 'Launch', cat: 'marketing', after: [2] },
  ],
  experience: [
    { desc: 'Experience concept', cat: 'concept' },
    { desc: 'Journey & moments', cat: 'design', after: [0] },
    { desc: 'Spaces & assets', cat: 'operations', after: [1] },
    { desc: 'Operations', cat: 'operations', after: [2] },
    { desc: 'Opening', cat: 'marketing', after: [3] },
  ],
  other: [
    { desc: 'Definition', cat: 'concept' },
    { desc: 'Design', cat: 'design', after: [0] },
    { desc: 'Validation', cat: 'research', after: [1] },
    { desc: 'Prototype', cat: 'engineering', after: [2] },
    { desc: 'Launch', cat: 'marketing', after: [3] },
  ],
};

const SOFTWARE_WORDS = /\b(app|software|platform|website|tool|saas|api|dashboard)\b/;
const PRODUCT_WORDS = /\b(brand|beverage|drink|product|bottle|packaging|package|device|label|fragrance|cosmetic)\b/;

function categorize(w: ImaginationState): DevCategory {
  const text = `${w.subject ?? ''} ${w.descriptors.join(' ')} ${w.objects.map(o => o.name).join(' ')}`.toLowerCase();
  if (SOFTWARE_WORDS.test(text)) return 'software';
  if (w.mode === 'story' || w.subjectKind === 'character') return 'story';
  // a product reveals itself: explicit spec, component parts, or product vocabulary
  if (w.product || w.subjectKind === 'object' || w.objects.some((o) => o.parent) || PRODUCT_WORDS.test(text))
    return 'product';
  if (w.mode === 'business' || w.subjectKind === 'business') return 'business';
  if (w.subjectKind === 'place' || w.subjectKind === 'scene') return 'space';
  if (w.representation === 'character') return 'media';
  return 'other';
}

const VERB: Record<ReqCategory, { verb: string; type: ActionType; mode: ExecutionMode }> = {
  concept:     { verb: 'Define',   type: 'define',    mode: 'internal' },
  design:      { verb: 'Design',   type: 'design',    mode: 'internal' },
  engineering: { verb: 'Develop',  type: 'prototype', mode: 'internal' },
  research:    { verb: 'Research', type: 'research',  mode: 'internal' },
  financial:   { verb: 'Model',    type: 'calculate', mode: 'user' },
  legal:       { verb: 'Verify',   type: 'validate',  mode: 'external' },
  operations:  { verb: 'Plan',     type: 'other',     mode: 'user' },
  marketing:   { verb: 'Prepare',  type: 'generate',  mode: 'internal' },
  procurement: { verb: 'Source',   type: 'connect',   mode: 'external' },
  technical:   { verb: 'Build',    type: 'prototype', mode: 'internal' },
  other:       { verb: 'Work on',  type: 'other',     mode: 'user' },
};

const DECISIONS: Record<DevCategory, { q: (s: string) => string; opts?: string[] }[]> = {
  product: [
    { q: () => 'What size or format should it use?', opts: ['small', 'standard', 'large'] },
    { q: () => 'Target price point?', opts: ['accessible', 'premium', 'luxury'] },
  ],
  business: [
    { q: () => 'Which location will you commit to?' },
    { q: () => 'Target capacity and hours?' },
  ],
  software: [
    { q: () => 'Which platform first?', opts: ['web', 'iOS', 'Android', 'desktop'] },
    { q: () => 'What is in scope for v1?' },
  ],
  story: [
    { q: () => 'Format and length?', opts: ['short', 'feature', 'series'] },
    { q: () => 'Production scale?' },
  ],
  space: [{ q: () => 'Where will it exist?' }],
  media: [{ q: () => 'Release format?' }],
  service: [{ q: () => 'Who is it for?' }],
  experience: [{ q: () => 'Who experiences it first?' }],
  other: [{ q: () => 'What does success look like?' }],
};

function actionStatus(
  action: Action, deps: Dependency[], decisions: Decision[], byId: Map<string, Action>,
): ActionStatus {
  const pending = deps.filter(d => d.toActionId === action.id && d.type === 'requires')
    .some(d => byId.get(d.fromActionId)?.status !== 'complete');
  const waiting = decisions.some(d => d.status === 'open' && d.affectsActionIds.includes(action.id));
  if (waiting) return 'waiting_for_input';
  return pending ? 'blocked' : 'ready';
}

function recommend(
  actions: Action[], deps: Dependency[], focus?: string,
): NextActionRecommendation | undefined {
  const unlocks = new Map<string, string[]>();
  for (const d of deps) {
    if (d.type !== 'requires') continue;
    unlocks.set(d.fromActionId, [...(unlocks.get(d.fromActionId) ?? []), d.toActionId]);
  }
  const ready = actions.filter(a => a.status === 'ready' || a.status === 'suggested' || a.status === 'in_progress');
  if (!ready.length) return undefined;
  const score = (a: Action) =>
    (unlocks.get(a.id)?.length ?? 0) * 3 +
    (a.executionMode === 'internal' ? 2 : a.executionMode === 'user' ? 1 : 0) +
    (a.status === 'in_progress' ? 4 : 0) +
    (focus && a.description.toLowerCase().includes(focus) ? 10 : 0);
  const best = ready.reduce((a, b) => (score(b) > score(a) ? b : a));
  const unlocked = unlocks.get(best.id) ?? [];
  // short dependent names: "Design packaging" → "packaging"
  const names = unlocked
    .map(id => actions.find(a => a.id === id)?.description.replace(/^\S+\s+(?:the\s+)?/, '').toLowerCase())
    .filter((n): n is string => !!n);
  const list = names.length > 2
    ? `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}`
    : names.join(' and ');
  return {
    actionId: best.id,
    reason: names.length
      ? `${capitalize(list)} depend${names.length > 1 ? '' : 's'} on this.`
      : 'First foundational step — everything else builds on it.',
    confidence: Math.min(0.95, 0.6 + unlocked.length * 0.08),
    unlocksActionIds: unlocked,
  };
}

// requirement category → the capability that kind of work needs
const CAPABILITY_FOR: Record<ReqCategory, [string, Capability['category']]> = {
  concept:     ['Concept development', 'design'],
  design:      ['Design', 'design'],
  engineering: ['Engineering', 'manufacturing'],
  research:    ['Research', 'research'],
  financial:   ['Financial modeling', 'service'],
  legal:       ['Compliance & legal', 'service'],
  operations:  ['Operations planning', 'human'],
  marketing:   ['Marketing & content', 'design'],
  procurement: ['Sourcing & manufacturing', 'manufacturing'],
  technical:   ['Technical build', 'software'],
  other:       ['General work', 'other'],
};

export function analyzeDevelopment(w: ImaginationState, focus?: string): MaterializationState {
  const category = categorize(w);
  const subject = w.subject ?? 'idea';

  const goalEntityIds = [
    ...w.objects.filter(o =>
      o.name.toLowerCase() === subject.toLowerCase() ||
      w.objects.some(c => c.parent === o.id)).map(o => o.id),
    ...w.characters.map(c => c.id),
  ];
  const goal: DevelopmentGoal = {
    id: 'goal',
    description: [...w.descriptors, subject].join(' '),
    entityIds: goalEntityIds.length ? goalEntityIds : w.objects.map(o => o.id),
    category,
    confidence: w.subject ? 0.8 : 0.5,
  };

  // Requirements: template + entity-derived (product components, characters)
  const seeds: ReqSeed[] = TEMPLATES[category].map(s => ({
    ...s, desc: s.desc.replace('{subject}', capitalize(subject)),
  }));
  const entityReqs: { req: Omit<Requirement, 'id' | 'dependencies'>; afterIdx: number }[] = [];
  const specIdx = Math.min(1, seeds.length - 1);
  for (const o of w.objects) {
    if (!o.parent || seeds.some(s => s.desc.toLowerCase().includes(o.name.toLowerCase()))) continue;
    entityReqs.push({
      req: {
        description: `Specify the ${o.name}${o.descriptors.length ? ` (${o.descriptors.join(', ')})` : ''}`,
        category: 'design',
        sourceEntityIds: [o.id],
        status: 'identified',
      },
      afterIdx: specIdx,
    });
  }
  for (const c of w.characters) {
    entityReqs.push({
      req: {
        description: `Define ${capitalize(c.name)}${c.role ? ` (${c.role})` : ''}`,
        category: 'concept',
        sourceEntityIds: [c.id],
        status: 'identified',
      },
      afterIdx: 0,
    });
  }

  const requirements: Requirement[] = seeds.map((s, i) => ({
    id: `r${i + 1}`,
    description: s.desc,
    category: s.cat,
    sourceEntityIds: goal.entityIds,
    status: 'identified',
    dependencies: (s.after ?? []).map(a => `r${a + 1}`),
  }));
  for (const { req, afterIdx } of entityReqs) {
    requirements.push({ ...req, id: `r${requirements.length + 1}`, dependencies: [`r${afterIdx + 1}`] });
  }

  // Actions: one per requirement, dependency edges mirror requirement ordering
  const now = new Date().toISOString();
  const actions: Action[] = requirements.map((r, i) => {
    const v = VERB[r.category];
    const seed = seeds[i];
    const outputs: ExpectedOutput[] = [{
      id: `o${i + 1}`,
      type: r.category === 'design' ? 'design'
        : r.category === 'legal' || r.category === 'engineering' ? 'specification'
        : r.category === 'financial' ? 'data' : 'document',
      description: r.description.toLowerCase(),
    }];
    return {
      id: `a${i + 1}`,
      description: seed?.action ?? `${v.verb} ${lowerFirst(r.description)}`,
      type: v.type,
      requirementIds: [r.id],
      inputEntityIds: r.sourceEntityIds,
      dependencyIds: [],
      expectedOutputs: outputs,
      status: 'suggested',
      executionMode: v.mode,
      createdAt: now,
      updatedAt: now,
    };
  });
  const dependencies: Dependency[] = [];
  requirements.forEach((r, i) => {
    for (const dep of r.dependencies) {
      const from = actions[requirements.findIndex(x => x.id === dep)]?.id;
      if (from) {
        const id = `d${dependencies.length + 1}`;
        dependencies.push({ id, fromActionId: from, toActionId: actions[i].id, type: 'requires' });
        actions[i].dependencyIds.push(id);
      }
    }
  });

  // Decisions: category questions affecting the actions they gate
  const decisions: Decision[] = DECISIONS[category].map((d, i) => ({
    id: `dec${i + 1}`,
    question: d.q(subject),
    options: d.opts?.map((label, j) => ({ id: `dec${i + 1}o${j + 1}`, label })),
    status: 'open',
    affectsActionIds: i === 0
      ? actions.filter(a => a.requirementIds.some(rid =>
          requirements.find(r => r.id === rid)?.dependencies.length)).map(a => a.id)
      : [actions[actions.length - 1]?.id ?? 'a1'],
    affectsEntityIds: goal.entityIds.slice(0, 3),
  }));

  // Statuses + blockers
  const byId = new Map(actions.map(a => [a.id, a]));
  for (const a of actions) a.status = actionStatus(a, dependencies, decisions, byId);
  const focusLc = focus?.toLowerCase();
  if (focusLc) {
    const entityNames = new Map([...w.objects, ...w.characters].map((e) => [e.id, e.name.toLowerCase()]));
    const hit = (desc: string, ids: string[]) =>
      desc.toLowerCase().includes(focusLc) || ids.some((id) => entityNames.get(id)?.includes(focusLc));
    for (const r of requirements) if (hit(r.description, r.sourceEntityIds)) r.status = 'in_progress';
    for (const a of actions) if (hit(a.description, a.inputEntityIds) && a.status === 'ready') a.status = 'in_progress';
  }
  const blockers: Blocker[] = [];
  for (const a of actions) {
    if (a.status === 'blocked') {
      const names = a.dependencyIds
        .map(did => dependencies.find(d => d.id === did))
        .map(d => d && byId.get(d.fromActionId)?.description).filter(Boolean);
      blockers.push({
        id: `b${blockers.length + 1}`,
        description: `${a.description} — waiting on ${names.join(', ') || 'earlier steps'}.`,
        type: 'dependency', actionIds: [a.id], resolved: false,
      });
    } else if (a.status === 'waiting_for_input') {
      const dec = decisions.find(d => d.status === 'open' && d.affectsActionIds.includes(a.id));
      blockers.push({
        id: `b${blockers.length + 1}`,
        description: `${a.description} — needs your decision: ${dec?.question ?? 'more information'}`,
        type: 'user_decision', actionIds: [a.id], resolved: false,
      });
    }
  }

  // Capabilities implied by the requirements + who could supply them.
  // Connected providers get wired onto their actions; the rest are
  // honestly marked not_connected.
  const capMap = new Map<string, Capability>();
  const capForReq = new Map<string, string>(); // requirementId → capabilityId
  for (const r of requirements) {
    const [name, cat] = CAPABILITY_FOR[r.category];
    const id = `cap-${r.category}`;
    if (!capMap.has(id)) capMap.set(id, { id, name, category: cat, description: `${name} capability` });
    capForReq.set(r.id, id);
  }
  const capabilities = [...capMap.values()];
  // internal drafting is a real capability the app itself supplies
  capabilities.push({ id: 'doc-drafting', name: 'Specification & document drafting', category: 'software', description: 'Drafts specifications from the imagination' });

  const providers: ProviderReference[] = capabilities.map(providerRefFor);
  for (const a of actions) {
    for (const rid of a.requirementIds) {
      const capId = capForReq.get(rid);
      const found = capId ? registry.findByCapability(capId)[0] : undefined;
      if (found?.canExecute(a)) { a.providerId = found.id; break; }
    }
    if (!a.providerId) {
      const drafter = registry.get('imagine-drafts');
      if (drafter?.canExecute(a)) a.providerId = drafter.id;
    }
  }

  return {
    goal, requirements, actions, dependencies, capabilities, providers,
    outputs: [], decisions, blockers,
    recommendation: recommend(actions, dependencies, focusLc),
    status: 'developing',
    lastAnalyzedAt: now,
  };
}

/** Canonical name — the analysis IS the materialization path. */
export const analyzeMaterialization = analyzeDevelopment;

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
