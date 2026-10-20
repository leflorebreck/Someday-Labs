// Domain registry — domain knowledge lives in modules, shared
// primitives stay generic. A domain handles an utterance only
// when canHandle says so.

import type { DomainCapability, PlanParam } from './types';
import { TWO_STAGE_30KM } from '../sim/rocket2';

const param = (key: string, label: string, value: number, unit: string, family: PlanParam['family'], siValue: number, status: PlanParam['status']): PlanParam =>
  ({ key, label, value, unit, family, siValue, status });

// ── rocket domain ────────────────────────────────────────────
// Two-stage default is *illustrative* — plausible magnitudes for
// a small sounding vehicle, NOT a real launch vehicle's numbers.
const rocketDomain: DomainCapability = {
  id: 'rocket',
  canHandle: (t) => /rocket|missile|launcher|booster|sounding|spacecraft/i.test(t),
  analyses: ['vertical-flight'],
  templates: {
    'two-stage': (objective) => {
      const c = TWO_STAGE_30KM;
      const stage = (ref: string, name: string, s: typeof c.stages[number], parent: string) => ({
        ref, kind: 'component' as const, name, parent,
        params: [
          param('dryMass', 'dry mass', s.dryMass, 'kg', 'mass', s.dryMass, 'estimated'),
          param('propMass', 'propellant mass', s.propMass, 'kg', 'mass', s.propMass, 'estimated'),
          param('thrust', 'thrust', s.thrust, 'N', 'force', s.thrust, 'estimated'),
          param('isp', 'specific impulse', s.isp, 's', 'time', s.isp, 'estimated'),
        ],
      });
      return {
        version: 1, task: 'create', domain: 'rocket', objective,
        entities: [
          { ref: 'vehicle', kind: 'assembly', name: 'two-stage rocket', params: [
            param('diameter', 'body diameter', c.diameter ?? 0.85, 'm', 'length', c.diameter ?? 0.85, 'estimated'),
            param('cd', 'drag coefficient', c.cd, '', 'dimensionless', c.cd, 'estimated'),
            param('stageCount', 'stages', 2, 'count', 'count', 2, 'estimated'),
          ] },
          stage('stage1', 'first stage (booster)', c.stages[0], 'vehicle'),
          stage('stage2', 'second stage', c.stages[1], 'vehicle'),
        ],
        constraints: [
          param('targetAlt', 'target altitude', c.targetAlt ?? 30_000, 'm', 'length', c.targetAlt ?? 30_000, 'stated'),
        ],
        references: [],
        assumptions: [
          'illustrative parameters — plausible magnitudes, not a real vehicle',
          'constant thrust, constant Isp, constant Cd per stage',
          'single engine per stage; no steering losses',
        ],
        unresolved: [],
        ops: [
          { op: 'add-entity', target: 'vehicle' },
          { op: 'add-entity', target: 'stage1' },
          { op: 'add-entity', target: 'stage2' },
        ],
        requiredAnalysis: 'vertical-flight',
        errors: [],
      };
    },
  },
  validate: (plan) => {
    const issues: string[] = [];
    if (plan.domain !== 'rocket') return issues;
    const get = (k: string) => {
      for (const e of plan.entities) for (const p of e.params) if (p.key === k) return p.siValue ?? p.value;
      return plan.constraints.find((p) => p.key === k)?.siValue;
    };
    // physically impossible — reject; implausible — warn via errors? no:
    // warnings belong in assumptions, errors reject the plan
    const masses = plan.entities.flatMap((e) => e.params).filter((p) => p.family === 'mass');
    for (const p of masses) if (p.value !== null && (p.siValue ?? p.value)! <= 0 && p.key === 'dryMass')
      issues.push(`${p.key}: dry mass must be positive`);
    for (const p of masses) if (p.value !== null && (p.siValue ?? p.value)! < 0)
      issues.push(`${p.key}: mass cannot be negative`);
    const d = get('diameter'); if (d != null && d <= 0) issues.push('diameter must be positive');
    const cd = get('cd'); if (cd != null && cd < 0) issues.push('drag coefficient cannot be negative');
    const t = get('targetAlt'); if (t != null && t < 0) issues.push('target altitude cannot be negative');
    for (const e of plan.entities.filter((x) => x.kind === 'component' && x.parent === undefined && plan.entities.some((y) => y.kind === 'assembly')))
      issues.push(`${e.ref}: rocket component has no parent assembly`);
    return issues;
  },
};

// ── chair domain — a rigid assembly you can knock over ─────────
// Second construction domain: proves the plan→validate→assemble
// pipeline is not rocket-shaped.
const chairDomain: DomainCapability = {
  id: 'chair',
  canHandle: (t) => /\b(?:chairs?|stools?|armchair|barstool)\b/i.test(t),
  analyses: ['topple'],
  templates: {
    'dining-chair': (objective) => ({
      version: 1, task: 'create', domain: 'chair', objective,
      entities: [
        { ref: 'chair', kind: 'assembly', name: 'chair', params: [
          param('height', 'overall height', 0.95, 'm', 'length', 0.95, 'estimated'),
          param('depth', 'base depth', 0.46, 'm', 'length', 0.46, 'estimated'),
          param('width', 'width', 0.46, 'm', 'length', 0.46, 'estimated'),
          param('mass', 'mass', 6.5, 'kg', 'mass', 6.5, 'estimated'),
        ] },
        ...(['seat', 'back', 'leg-1', 'leg-2', 'leg-3', 'leg-4'] as const).map((ref) => ({
          ref, kind: 'component' as const, name: ref, parent: 'chair', params: [] as PlanParam[],
        })),
      ],
      constraints: [],
      references: [],
      assumptions: [
        'uniform-block dynamics — mass centered, treated as one rigid box for tipping',
        'fixed pivot, terminal contact — no sliding, rebound, or rocking',
      ],
      unresolved: [],
      ops: [
        { op: 'add-entity', target: 'chair' },
        { op: 'add-entity', target: 'seat' },
        { op: 'add-entity', target: 'back' },
        { op: 'add-entity', target: 'leg-1' },
        { op: 'add-entity', target: 'leg-2' },
        { op: 'add-entity', target: 'leg-3' },
        { op: 'add-entity', target: 'leg-4' },
      ],
      requiredAnalysis: 'topple',
      errors: [],
    }),
  },
  validate: (plan) => {
    const issues: string[] = [];
    if (plan.domain !== 'chair') return issues;
    const get = (k: string) => {
      for (const e of plan.entities) for (const p of e.params) if (p.key === k) return p.siValue ?? p.value;
      return plan.constraints.find((p) => p.key === k)?.siValue;
    };
    for (const k of ['height', 'depth', 'width']) {
      const v = get(k); if (v != null && v <= 0) issues.push(`${k} must be positive`);
    }
    const m = get('mass'); if (m != null && m <= 0) issues.push('mass must be positive');
    for (const e of plan.entities.filter((x) => x.kind === 'component' && x.parent === undefined && plan.entities.some((y) => y.kind === 'assembly')))
      issues.push(`${e.ref}: chair component has no parent assembly`);
    return issues;
  },
};

// ── marble domain — a tilted play table you rearrange ──────────
// Third construction domain: the playful one. Params own the
// physics (tilt/friction/restitution); layout lives in transforms.
const marbleDomain: DomainCapability = {
  id: 'marble',
  canHandle: (t) => /\b(?:marble\s*(?:run|table)|ball\s*run|plinko|pachinko|pinball|galton|chain[\s-]?reaction)\b/i.test(t),
  analyses: ['marble-run'],
  templates: {
    'marble-table': (objective) => ({
      version: 1, task: 'create', domain: 'marble', objective,
      entities: [
        { ref: 'table-asm', kind: 'assembly', name: 'marble table', params: [
          param('tilt', 'table tilt', 10, 'deg', 'angle', 10 * Math.PI / 180, 'estimated'),
          param('mu', 'rolling resistance', 0.02, '', 'dimensionless', 0.02, 'estimated'),
          param('restitution', 'restitution', 0.55, '', 'dimensionless', 0.55, 'estimated'),
        ] },
        ...(['table', 'ball', 'goal', 'rim-left', 'rim-right', 'rim-top', 'ramp-1', 'ramp-2', 'ramp-3', 'peg-1', 'peg-2', 'peg-3', 'peg-4', 'peg-5', 'leg-1', 'leg-2', 'leg-3', 'leg-4'] as const).map((ref) => ({
          ref, kind: 'component' as const, name: ref, parent: 'table-asm', params: [] as PlanParam[],
        })),
      ],
      constraints: [],
      references: [],
      assumptions: [
        'planar rigid-body approximation — ball is a point-circle, rails/pegs are footprints',
        'one rolling resistance and one restitution for every contact',
        'the ball cannot hop or jump a rail — motion stays in the surface plane',
      ],
      unresolved: [],
      ops: [
        { op: 'add-entity', target: 'table-asm' },
        { op: 'add-entity', target: 'table' },
        { op: 'add-entity', target: 'ball' },
        { op: 'add-entity', target: 'goal' },
      ],
      requiredAnalysis: 'marble-run',
      errors: [],
    }),
  },
  validate: (plan) => {
    const issues: string[] = [];
    if (plan.domain !== 'marble') return issues;
    const get = (k: string) => {
      for (const e of plan.entities) for (const p of e.params) if (p.key === k) return p.siValue ?? p.value;
      return plan.constraints.find((p) => p.key === k)?.siValue;
    };
    const tilt = get('tilt'); if (tilt != null && (tilt <= 0 || tilt > Math.PI / 4 + 1e-9)) issues.push('table tilt must be within (0, 45°]');
    const mu = get('mu'); if (mu != null && (mu < 0 || mu > 1)) issues.push('rolling resistance must be within [0, 1]');
    const e2 = get('restitution'); if (e2 != null && (e2 < 0 || e2 > 1)) issues.push('restitution must be within [0, 1]');
    for (const e of plan.entities.filter((x) => x.kind === 'component' && x.parent === undefined && plan.entities.some((y) => y.kind === 'assembly')))
      issues.push(`${e.ref}: marble component has no parent assembly`);
    return issues;
  },
};

const DOMAINS: DomainCapability[] = [rocketDomain, chairDomain, marbleDomain];

export function domainFor(text: string): DomainCapability | undefined {
  return DOMAINS.find((d) => d.canHandle(text));
}
export function domainById(id: string): DomainCapability | undefined {
  return DOMAINS.find((d) => d.id === id);
}
