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

// ── tower domain — a stack you can knock down ─────────────────
// Same rigid-body topple as the chair; the stack's count is the
// tower's height — the one structural param a user names.
const towerDomain: DomainCapability = {
  id: 'tower',
  canHandle: (t) => /\btowers?\b|stack(?:ed)?\s+of\s+blocks|block\s+(?:tower|stack)|jenga/i.test(t),
  analyses: ['topple'],
  templates: {
    'block-tower': (objective) => ({
      version: 1, task: 'create', domain: 'tower', objective,
      entities: [
        { ref: 'tower', kind: 'assembly', name: 'block tower', params: [
          param('blocks', 'blocks', 7, 'count', 'count', 7, 'estimated'),
          param('mass', 'mass a block', 0.4, 'kg', 'mass', 0.4, 'estimated'),
        ] },
        ...(['plinth', 'block-1', 'block-2', 'block-3', 'block-4', 'block-5', 'block-6', 'block-7'] as const).map((ref) => ({
          ref, kind: 'component' as const, name: ref, parent: 'tower', params: [] as PlanParam[],
        })),
      ],
      constraints: [],
      references: [],
      assumptions: [
        'the stack tips as one rigid column — blocks do not shear or scatter',
        'fixed pivot, terminal contact — no sliding, rebound, or rocking',
      ],
      unresolved: [],
      ops: [
        { op: 'add-entity', target: 'tower' },
        { op: 'add-entity', target: 'plinth' },
        { op: 'add-entity', target: 'block-1' },
        { op: 'add-entity', target: 'block-2' },
        { op: 'add-entity', target: 'block-3' },
      ],
      requiredAnalysis: 'topple',
      errors: [],
    }),
  },
  validate: (plan) => {
    const issues: string[] = [];
    if (plan.domain !== 'tower') return issues;
    const get = (k: string) => {
      for (const e of plan.entities) for (const p of e.params) if (p.key === k) return p.siValue ?? p.value;
      return plan.constraints.find((p) => p.key === k)?.siValue;
    };
    const b = get('blocks'); if (b != null && (b < 2 || b > 14)) issues.push('a tower needs 2–14 blocks');
    const m = get('mass'); if (m != null && m <= 0) issues.push('block mass must be positive');
    for (const e of plan.entities.filter((x) => x.kind === 'component' && x.parent === undefined && plan.entities.some((y) => y.kind === 'assembly')))
      issues.push(`${e.ref}: tower component has no parent assembly`);
    return issues;
  },
};

// ── launcher domain — a ball into a basket ────────────────────
// Params own the shot (speed, elevation); the basket's transform
// owns the target — the solver reads the same layout the scene does.
const launcherDomain: DomainCapability = {
  id: 'launcher',
  canHandle: (t) => /launch(?:es|er|ing)?[^.]*\bball|ball[^.]*\b(?:basket|hoop)|catapult|basketball|\bhoop\b|free[\s-]?throw/i.test(t),
  analyses: ['projectile'],
  templates: {
    'ball-launcher': (objective) => ({
      version: 1, task: 'create', domain: 'launcher', objective,
      entities: [
        { ref: 'launcher-asm', kind: 'assembly', name: 'ball launcher', params: [
          param('speed', 'launch speed', 3.2, 'm/s', 'velocity', 3.2, 'estimated'),
          param('angle', 'launch angle', 55, 'deg', 'angle', 55 * Math.PI / 180, 'estimated'),
        ] },
        ...(['base', 'launcher', 'ball', 'stand', 'basket'] as const).map((ref) => ({
          ref, kind: 'component' as const, name: ref, parent: 'launcher-asm', params: [] as PlanParam[],
        })),
      ],
      constraints: [],
      references: [],
      assumptions: [
        'vacuum ballistics — no air resistance, spin, or backboard',
        'a rim graze drops the ball — no rim-and-out bounces',
      ],
      unresolved: [],
      ops: [
        { op: 'add-entity', target: 'launcher-asm' },
        { op: 'add-entity', target: 'base' },
        { op: 'add-entity', target: 'launcher' },
        { op: 'add-entity', target: 'ball' },
        { op: 'add-entity', target: 'basket' },
      ],
      requiredAnalysis: 'projectile',
      errors: [],
    }),
  },
  validate: (plan) => {
    const issues: string[] = [];
    if (plan.domain !== 'launcher') return issues;
    const get = (k: string) => {
      for (const e of plan.entities) for (const p of e.params) if (p.key === k) return p.siValue ?? p.value;
      return plan.constraints.find((p) => p.key === k)?.siValue;
    };
    const s = get('speed'); if (s != null && (s <= 0 || s > 30)) issues.push('launch speed must be within (0, 30] m/s');
    const a = get('angle'); if (a != null && (a <= 0 || a > Math.PI / 2 + 1e-9)) issues.push('launch angle must be within (0, 90°]');
    for (const e of plan.entities.filter((x) => x.kind === 'component' && x.parent === undefined && plan.entities.some((y) => y.kind === 'assembly')))
      issues.push(`${e.ref}: launcher component has no parent assembly`);
    return issues;
  },
};

// ── mechanism domain — rotation into translation ──────────────
// The canonical machine: a Scotch yoke. Params own the kinematics
// (stroke drives crank radius, rpm drives the input speed); the
// assembly's own geometry IS the mechanism — pin in slot.
const MECH_PARTS = ['base', 'pedestal', 'post-l', 'post-r', 'rail-t', 'rail-b', 'wheel', 'shaft', 'crank-web', 'crank-pin', 'yoke-l', 'yoke-r', 'yoke-t', 'yoke-b', 'rod', 'output'] as const;
const mechanismDomain: DomainCapability = {
  id: 'mechanism',
  canHandle: (t) => /scotch[\s-]?yoke|slider[\s-]?crank|crank[\s-]?slider|mechanism|linkage|rotational|rotary\s+motion|linear\s+(?:motion|movement)|motion\s+into|piston|flywheel|camshaft|mechanical\s+(?:system|device|assembly|machine)|converts?(?:ing)?\s+(?:rotation|rotary)/i.test(t),
  analyses: ['kinematics'],
  templates: {
    'scotch-yoke': (objective) => ({
      version: 1, task: 'create', domain: 'mechanism', objective,
      entities: [
        { ref: 'mech', kind: 'assembly', name: 'scotch-yoke mechanism', params: [
          param('stroke', 'linear stroke', 0.14, 'm', 'length', 0.14, 'estimated'),
          param('rpm', 'crank speed (rpm)', 60, '', 'dimensionless', 60, 'estimated'),
        ] },
        ...MECH_PARTS.map((ref) => ({
          ref, kind: 'component' as const, name: ref, parent: 'mech', params: [] as PlanParam[],
        })),
      ],
      constraints: [],
      references: [],
      assumptions: [
        'ideal kinematics — constant input speed, rigid members, no clearance or friction',
        'the slot fits the pin exactly in x and guides it in y — stroke = 2 × crank radius',
        'forces and torque are not modeled — this is motion, not stress',
      ],
      unresolved: [],
      ops: [
        { op: 'add-entity', target: 'mech' },
        { op: 'add-entity', target: 'base' },
        { op: 'add-entity', target: 'wheel' },
        { op: 'add-entity', target: 'crank-pin' },
        { op: 'add-entity', target: 'yoke-l' },
        { op: 'add-entity', target: 'output' },
      ],
      requiredAnalysis: 'kinematics',
      errors: [],
    }),
  },
  validate: (plan) => {
    const issues: string[] = [];
    if (plan.domain !== 'mechanism') return issues;
    const get = (k: string) => {
      for (const e of plan.entities) for (const p of e.params) if (p.key === k) return p.siValue ?? p.value;
      return plan.constraints.find((p) => p.key === k)?.siValue;
    };
    const s = get('stroke'); if (s != null && (s <= 0 || s > 2)) issues.push('stroke must be within (0, 2] m');
    const n = get('rpm'); if (n != null && (n <= 0 || n > 600)) issues.push('crank speed must be within (0, 600] rpm');
    for (const e of plan.entities.filter((x) => x.kind === 'component' && x.parent === undefined && plan.entities.some((y) => y.kind === 'assembly')))
      issues.push(`${e.ref}: mechanism component has no parent assembly`);
    return issues;
  },
};

const DOMAINS: DomainCapability[] = [rocketDomain, chairDomain, marbleDomain, towerDomain, launcherDomain, mechanismDomain];

export function domainFor(text: string): DomainCapability | undefined {
  return DOMAINS.find((d) => d.canHandle(text));
}
export function domainById(id: string): DomainCapability | undefined {
  return DOMAINS.find((d) => d.id === id);
}
