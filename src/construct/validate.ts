// Plan validation — deterministic, schema-level. Runs BEFORE any
// world op. A plan that fails validation is rejected whole; it is
// never partially applied.

import type { ConstructionPlan, DomainCapability, PlanOp, PlanParam, UnitFamily } from './types';

const KNOWN_OPS = new Set<PlanOp['op']>([
  'set-param', 'scale-param', 'add-entity', 'remove-entity',
  'set-attribute', 'run-simulation', 'compare-runs', 'reset-params',
]);

// stated unit → si conversion. Deliberately small and explicit —
// an unknown unit is a validation failure, not a silent guess.
const CONVERT: Record<string, { family: UnitFamily; toSI: number }> = {
  kg: { family: 'mass', toSI: 1 }, g: { family: 'mass', toSI: 0.001 },
  t: { family: 'mass', toSI: 1000 }, tonne: { family: 'mass', toSI: 1000 }, tonnes: { family: 'mass', toSI: 1000 },
  lb: { family: 'mass', toSI: 0.453592 }, lbs: { family: 'mass', toSI: 0.453592 }, pounds: { family: 'mass', toSI: 0.453592 },
  m: { family: 'length', toSI: 1 }, meter: { family: 'length', toSI: 1 }, meters: { family: 'length', toSI: 1 },
  mm: { family: 'length', toSI: 0.001 }, cm: { family: 'length', toSI: 0.01 },
  km: { family: 'length', toSI: 1000 }, kilometers: { family: 'length', toSI: 1000 },
  ft: { family: 'length', toSI: 0.3048 }, feet: { family: 'length', toSI: 0.3048 },
  n: { family: 'force', toSI: 1 }, kn: { family: 'force', toSI: 1000 }, mn: { family: 'force', toSI: 1e6 },
  lbf: { family: 'force', toSI: 4.44822 },
  s: { family: 'time', toSI: 1 }, sec: { family: 'time', toSI: 1 }, seconds: { family: 'time', toSI: 1 },
  min: { family: 'time', toSI: 60 }, minutes: { family: 'time', toSI: 60 },
  h: { family: 'time', toSI: 3600 }, hr: { family: 'time', toSI: 3600 }, hours: { family: 'time', toSI: 3600 },
  'm/s': { family: 'velocity', toSI: 1 }, 'km/h': { family: 'velocity', toSI: 1 / 3.6 },
  mph: { family: 'velocity', toSI: 0.44704 },
  rad: { family: 'angle', toSI: 1 }, deg: { family: 'angle', toSI: Math.PI / 180 },
  count: { family: 'count', toSI: 1 },
  '': { family: 'dimensionless', toSI: 1 },
};

export function convertToSI(value: number, unit: string): { family: UnitFamily; si: number } | null {
  const c = CONVERT[unit.toLowerCase()];
  return c ? { family: c.family, si: value * c.toSI } : null;
}

const checkParam = (p: PlanParam, where: string, errors: string[]) => {
  if (!p.key || !/^[a-z][a-zA-Z0-9]*$/.test(p.key)) errors.push(`${where}: param needs a camelCase key, got "${p.key}"`);
  if (p.value !== null && !Number.isFinite(p.value)) errors.push(`${where}.${p.key}: value must be finite`);
  if (p.value !== null && p.unit !== undefined) {
    const c = convertToSI(p.value, p.unit);
    if (!c) errors.push(`${where}.${p.key}: unknown unit "${p.unit}"`);
    else if (c.family !== p.family) errors.push(`${where}.${p.key}: unit "${p.unit}" is ${c.family}, param declares ${p.family}`);
    else if (p.siValue !== undefined && Math.abs(p.siValue - c.si) > Math.abs(c.si) * 1e-6 + 1e-9)
      errors.push(`${where}.${p.key}: declared siValue ${p.siValue} ≠ converted ${c.si}`);
  }
  if (p.value === null && p.status !== 'unresolved')
    errors.push(`${where}.${p.key}: null value must be marked unresolved`);
};

export function validatePlan(plan: ConstructionPlan, domain?: DomainCapability): string[] {
  const errors: string[] = [];
  if (plan.version !== 1) errors.push(`unsupported plan version ${plan.version}`);
  if (!['create', 'modify', 'inspect', 'simulate', 'compare', 'explain'].includes(plan.task))
    errors.push(`unknown task "${plan.task}"`);
  if (!plan.objective?.trim()) errors.push('plan must carry the user objective verbatim');

  const refs = new Set(plan.entities.map((e) => e.ref));
  if (refs.size !== plan.entities.length) errors.push('duplicate entity refs');
  for (const e of plan.entities) {
    if (!e.ref || !e.name) errors.push('entity needs ref + name');
    if (e.parent && !refs.has(e.parent)) errors.push(`${e.ref}: parent "${e.parent}" is not in the plan`);
    for (const d of e.dependsOn ?? []) if (!refs.has(d)) errors.push(`${e.ref}: depends on missing "${d}"`);
    for (const p of e.params) checkParam(p, e.ref, errors);
    if (e.parent === e.ref) errors.push(`${e.ref}: cannot be its own parent`);
  }
  for (const p of plan.constraints) checkParam(p, 'constraint', errors);

  for (const op of plan.ops) {
    if (!KNOWN_OPS.has(op.op)) { errors.push(`unknown op "${op.op}"`); continue; }
    if (!op.target) errors.push(`op ${op.op}: missing target`);
    if ((op.op === 'set-param' || op.op === 'scale-param' || op.op === 'set-attribute') && !op.key)
      errors.push(`op ${op.op}: missing key`);
    if (op.op === 'scale-param' && (typeof op.value !== 'number' || !Number.isFinite(op.value) || op.value <= 0))
      errors.push('scale-param: factor must be a positive finite number');
    if (op.op === 'set-param' && typeof op.siValue !== 'number')
      errors.push(`set-param ${op.key}: needs a converted siValue`);
  }
  for (const r of plan.references) {
    if (!r.sourceId || !r.title) errors.push('reference needs sourceId + title');
    if (r.status === 'documented' && r.sourceId === 'user') { /* user statements are 'stated', not documented */ }
    if (r.status === 'documented' && !r.sourceId.match(/^(https?:|doc:|user-file:)/))
      errors.push(`documented reference "${r.title}" has no retrievable source`);
  }
  if (plan.requiredAnalysis && domain && !domain.analyses.includes(plan.requiredAnalysis))
    errors.push(`domain "${domain.id}" cannot run "${plan.requiredAnalysis}"`);
  if (domain) errors.push(...domain.validate(plan));
  return errors;
}
