import type { Intent, WorldState, WorldObject } from './types';
import { applyIntents } from './world';
import { diffWorlds, diffCaption, opIntents, type Op, type DiffEntry } from './ops';
import { formTransforms, transformedBounds, isMetric, spatialProblems, type Vec3 } from './formLayout';
import { resolveObject } from './references';
import { canMove } from './manipulate';
import { groundingProblem, readiness, verifyGrounding } from './grounding';

export type ExecutionStatus = 'succeeded' | 'partially_succeeded' | 'failed' | 'requires_input' | 'unsupported';
export interface ExecutionStep {
  id: string;
  capability: string;
  op?: Op;
  dependsOn: string[];
  preconditions: string[];
  expected: string;
  status?: ExecutionStatus;
  message?: string;
}
export interface ExecutionPlan { steps: ExecutionStep[]; label: string }
export interface ExecutionResult {
  status: ExecutionStatus;
  changed: boolean;
  changedObjects: string[];
  diff: DiffEntry[];
  caption: string;
  validations: { step: string; passed: boolean; detail: string }[];
  warnings: string[];
  recovery?: string;
}
interface Capability {
  id: string;
  accepts(op: Op): boolean;
  validate(w: WorldState, op: Op): string | null;
  verify(before: WorldState, after: WorldState, op: Op): string | null;
}

const object = (w: WorldState, id: string) => w.objects.find((o) => o.id === id);
const vec = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const spatial: Capability = {
  id: 'spatial-construction',
  accepts: (op) => ['begin-design', 'position-metric', 'dimension-metric', 'add-entity', 'set-material', 'transform-entity', 'delete-entity'].includes(op.kind),
  validate(w, op) {
    if (op.kind === 'begin-design') return w.subject ? 'A project is already open.' : op.subject.trim() ? null : 'A project name is required.';
    if (op.kind === 'add-entity') {
      if (w.objects.some((o) => o.id === op.object.id || o.name === op.object.name)) return 'That object already exists; edit it or choose a unique name.';
      const f = op.object.form;
      if (f && (!vec(f.size) || !f.size.every((v) => v > 0) || !vec(f.position))) return 'Geometry needs positive finite dimensions and a finite position.';
      return null;
    }
    if (!('id' in op) || !op.id) return 'An object ID is required.';
    const o = object(w, op.id);
    if (!o) return 'The target object no longer exists.';
    if (op.kind === 'set-material' || op.kind === 'delete-entity') return null;
    if (op.kind === 'transform-entity') {
      if (op.delta && !vec(op.delta) || op.rotateY !== undefined && !Number.isFinite(op.rotateY)
        || op.scale !== undefined && (!Number.isFinite(op.scale) || op.scale <= 0)) return 'Transform inputs must be finite and scale must be positive.';
      if ((op.delta || op.rotateY !== undefined) && !canMove(w, o.id)) return 'This component is positioned by its design parameters.';
      return null;
    }
    if (!o.form || !isMetric(o)) return 'This object has no authored metric geometry. Specify dimensions before metric placement.';
    if (!canMove(w, o.id)) return 'This component is positioned by its design parameters.';
    if (op.kind === 'dimension-metric') {
      if (!vec(op.size) || !op.size.every((v) => v > 0 && v <= 1e6)) return 'Dimensions must be positive finite meters.';
      if (!['box', 'sphere', 'cylinder'].includes(o.form.shape)) return 'This shape requires a profile-aware dimension edit.';
      if (o.form.shape === 'sphere' && !op.size.every((v) => v === op.size[0])
        || o.form.shape === 'cylinder' && op.size[0] !== op.size[2]) return 'Radial dimensions must remain consistent.';
    }
    if (op.kind === 'position-metric') {
      if (w.generation) return 'Use a terrain anchor for placement in a generated world.';
      if (!!op.at === !!op.relation || op.at && !vec(op.at)) return 'Provide one finite position or one placement relationship.';
      if (op.relation) {
        const target = object(w, op.relation.targetId);
        if (!target?.form || !isMetric(target)) return 'The reference needs authored metric geometry.';
        if (target.id === o.id) return 'An object cannot be its own placement reference.';
        if (op.relation.kind === 'inside' && target.role !== 'shell') return 'Containment needs a declared shell; a solid object is not an interior.';
      }
    }
    return null;
  },
  verify(before, after, op) {
    const problems = spatialProblems(after);
    if (problems.length) return problems[0];
    if (op.kind === 'begin-design' && after.subject !== op.subject) return 'The project was not initialized.';
    if (op.kind === 'position-metric') {
      const o = object(after, op.id);
      if (op.at && !same(o?.spatial?.origin, op.at) || op.relation && !same(o?.spatial?.relation, op.relation)) return 'Placement was not applied.';
      if (op.at && !same(formTransforms(after).get(op.id)?.position, op.at)) return 'Rendered transform disagrees with the requested position.';
      if (op.relation && o?.form) {
        const transforms = formTransforms(after);
        const target = object(after, op.relation.targetId)!;
        const ref = transforms.get(target.id)!;
        const a = transformedBounds(o.form, transforms.get(o.id)!, ref.yaw);
        const b = transformedBounds(target.form!, ref, ref.yaw);
        const { kind, gap } = op.relation;
        const axis = kind === 'left' || kind === 'right' ? 0 : kind === 'front' || kind === 'behind' ? 2 : 1;
        const positive = ['on', 'right', 'front'].includes(kind);
        const separation = positive ? a.min[axis] - b.max[axis] : b.min[axis] - a.max[axis];
        if (kind !== 'inside' && Math.abs(separation - gap) > 1e-5) return 'The resulting bounds do not satisfy the requested placement.';
      }
    }
    if (op.kind === 'dimension-metric' && !same(object(after, op.id)?.form?.size, op.size)) return 'The requested dimensions could not be applied without violating a constraint.';
    if (op.kind === 'set-material') {
      const o = object(after, op.id);
      if (op.material && o?.material !== op.material || op.color && !o?.descriptors.includes(op.color)) return 'Material or color did not reach the target.';
    }
    if (op.kind === 'delete-entity' && object(after, op.id)) return 'The target was not deleted.';
    if (op.kind === 'add-entity' && !after.objects.some((o) => o.name === op.object.name && (!op.object.id || o.id === op.object.id))) return 'The object was not created.';
    if (op.kind === 'transform-entity' && op.delta && isMetric(object(before, op.id)!)) {
      const a = formTransforms(before).get(op.id), b = formTransforms(after).get(op.id);
      if (a && b && op.delta.some((d, i) => Math.abs(b.position[i] - a.position[i] - d) > 1e-5)) return 'The requested movement was not applied exactly.';
    }
    return null;
  },
};

/** Only implementations with real reducer operations register here. */
const grounding: Capability = {
  id: 'grounding',
  accepts: (op) => op.kind === 'set-grounding' || op.kind === 'build-grounded',
  validate(w, op) {
    if (op.kind === 'set-grounding') return groundingProblem(op.grounding);
    if (!w.grounding || w.grounding.mode !== 'grounded') return 'No grounded specification is selected.';
    return readiness(w.grounding) === 'ready' ? null : 'Resolve missing values, identity or conflicting key dimensions.';
  },
  verify(_before, after, op) {
    if (op.kind === 'set-grounding') return same(after.grounding, op.grounding) ? null : 'Specification was not saved.';
    const g = after.grounding;
    if (!g) return 'No grounded specification is selected.';
    if (g.buildResult?.status === 'failed')
      return `Build failed — ${g.buildResult.reason ?? 'no geometry produced'}. The previous world is unchanged.`;
    // a real-geometry build that misses the envelope commits as an
    // approximation — the failed checks are recorded on the spec and
    // shown in the panel; only zero-geometry outcomes roll back
    return g.buildResult?.status === 'approximation'
      ? null
      : verifyGrounding(after, g).every((c) => c.passed)
        ? null : 'Built dimensions do not match the grounded specification.';
  },
};
export const executionCapabilities = new Map<string, Capability>([[spatial.id, spatial], [grounding.id, grounding]]);

export function planOperations(ops: Op[], label: string): ExecutionPlan {
  const flat = (list: Op[]): Op[] => list.flatMap((op) => op.kind === 'batch' ? flat(op.ops) : [op]);
  return { label, steps: flat(ops).map((op, i) => ({
    id: `step-${i + 1}`, capability: [...executionCapabilities.values()].find((c) => c.accepts(op))?.id ?? 'canonical-operations',
    op, dependsOn: i ? [`step-${i}`] : [], preconditions: ['current object identities', 'validated inputs'],
    expected: op.kind,
  })) };
}

/** Preview each dependency against its predecessor's actual reduced state.
 * Rejected steps never enter the commit; earlier successful work is retained. */
export function evaluateExecution(before: WorldState, plan: ExecutionPlan): {
  result: ExecutionResult; world: WorldState; intents: Intent[]; ops: Op[];
} {
  let world = before;
  const intents: Intent[] = [], ops: Op[] = [], validations: ExecutionResult['validations'] = [];
  const warnings: string[] = [];
  let problem: string | undefined, failure: ExecutionStatus = 'failed';
  for (const step of plan.steps) {
    if (!step.op) { problem = step.message ?? 'This operation is unavailable.'; failure = step.status ?? 'unsupported'; break; }
    const capability = executionCapabilities.get(step.capability);
    const error = capability?.validate(world, step.op);
    if (error) { problem = error; validations.push({ step: step.id, passed: false, detail: error }); break; }
    const proposed = opIntents(step.op, world);
    const next = applyIntents(world, proposed);
    const invalid = capability?.verify(world, next, step.op);
    if (invalid) { problem = invalid; validations.push({ step: step.id, passed: false, detail: invalid }); break; }
    validations.push({ step: step.id, passed: true, detail: capability
      ? `${step.expected} verified against canonical state`
      : `${step.expected} applied through the existing reducer; no capability-specific postcondition` });
    if (step.op.kind === 'position-metric' && step.op.relation?.kind === 'inside')
      warnings.push('Containment verifies the shell envelope; wall thickness and internal obstructions are not modeled.');
    if (step.op.kind === 'position-metric')
      warnings.push('Placement uses conservative geometry bounds; general mesh collision detection is not implemented.');
    intents.push(...proposed); ops.push(step.op); world = next;
  }
  const diff = diffWorlds(before, world);
  const changed = diff.length > 0;
  return { world, intents, ops, result: {
    status: problem ? changed ? 'partially_succeeded' : failure : 'succeeded',
    changed, diff, changedObjects: [...new Set(diff.flatMap((d) => d.entity ? [d.entity] : []))],
    caption: problem ?? (changed ? plan.label || diffCaption(diff) : 'Already matches the request.'),
    validations, warnings: [...new Set(warnings)],
    ...(problem ? { recovery: 'Successful earlier steps were retained. Correct the reference or inputs and retry the failed step.' } : {}),
  } };
}

const UNIT = '(m|meters?|metres?|cm|centimeters?|mm|millimeters?|ft|feet)';
const meters = (n: string, unit: string) => +n * (/^cm|centimeter/.test(unit) ? 0.01 : /^mm|millimeter/.test(unit) ? 0.001 : /ft|feet/.test(unit) ? 0.3048 : 1);

/** Bounded language front end for the metric capability. Unknown language is
 * left to the existing interpreter; capabilities never invent geometry. */
export function planSpatialCommand(text: string, w: WorldState): ExecutionPlan | null {
  const t = text.trim().toLowerCase().replace(/[.!]$/, '');
  const clauses = t.split(/\s*;\s*|\s+then\s+/);
  if (clauses.length > 1) {
    let current = w;
    const steps: ExecutionStep[] = [];
    for (const clause of clauses) {
      const p = planSpatialCommand(clause, current);
      if (!p) {
        if (!steps.length) return null;
        steps.push({ id: `step-${steps.length + 1}`, capability: 'spatial-construction', dependsOn: [], preconditions: [], expected: clause,
          status: 'unsupported', message: `Unsupported step: ${clause}` }); break;
      }
      const e = evaluateExecution(current, p);
      for (const step of p.steps) steps.push({ ...step, id: `step-${steps.length + 1}`, dependsOn: steps.length ? [`step-${steps.length}`] : [] });
      current = e.world;
      if (e.result.status !== 'succeeded') break;
    }
    return { steps, label: text };
  }
  const fail = (message: string, status: ExecutionStatus = 'requires_input'): ExecutionPlan => ({
    label: text, steps: [{ id: 'step-1', capability: spatial.id, dependsOn: [], preconditions: [], expected: text, status, message }],
  });
  const target = (name: string): { id: string; name: string } | { error: string } => resolveObject(w, name);
  const create = /^(?:create|build|add)\s+(?:a\s+)?(box|block|platform|shell)\s+(?:named|called)\s+([\w -]+?)\s+(.+)$/.exec(t);
  if (create) {
    const number = '(\\d+(?:\\.\\d+)?)\\s*' + UNIT;
    const width = new RegExp(number + '\\s+(?:wide|width)').exec(create[3]);
    const height = new RegExp(number + '\\s+(?:high|tall|height)').exec(create[3]);
    const depth = new RegExp(number + '\\s+(?:deep|long|depth)').exec(create[3]);
    if (!width || !height || !depth) return fail('Specify width, height and depth with units.');
    const size: Vec3 = [meters(width[1], width[2]), meters(height[1], height[2]), meters(depth[1], depth[2])];
    const id = `metric-${w.seed}-${(w.entitySequence ?? 0) + w.objects.length + 1}`;
    const o: Omit<WorldObject, 'id'> & { id: string } = { id, kind: 'object', name: create[2], descriptors: [],
      spatial: { version: 1, units: 'm' }, role: create[1] === 'shell' ? 'shell' : 'structure',
      form: { shape: 'box', size, position: [0, size[1] / 2, 0] } };
    return planOperations([...(w.subject ? [] : [{ kind: 'begin-design' as const, subject: 'Spatial design' }]), { kind: 'add-entity', object: o }], `Created ${create[2]} with dimensions in meters.`);
  }
  const at = /^(?:put|place|move|position|set)\s+(.+?)\s+at\s*\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)(?:\s*(?:m|meters?|metres?))?$/.exec(t);
  if (at) {
    if (w.generation) return fail('Absolute 3D placement in a terrain world is not wired to the world anchor yet. Use “place NAME at (x, z)” to snap to terrain.', 'unsupported');
    const o = target(at[1]); if ('error' in o) return fail(o.error);
    return planOperations([{ kind: 'position-metric', id: o.id, at: [+at[2], +at[3], +at[4]] }], `${o.name} positioned in meters.`);
  }
  const relative = /^(?:put|place|set|rest|move|position)\s+(.+?)\s+(on top of|on(?:to)?|inside|behind|in front of|next to|beside|to the left of|to the right of|underneath|under)\s+(?:(?:the )?center of\s+)?(.+?)(?:\s+with\s+(\d+(?:\.\d+)?)\s*(m|cm|mm|ft)\s+(?:clearance|gap))?$/.exec(t);
  if (relative) {
    const a = target(relative[1]), b = target(relative[3]);
    // Keep the existing authored-surface and product presentation workflows.
    if (/^on/.test(relative[2]) && !w.objects.some((o) => o.form && isMetric(o))) return null;
    if (/^(it|this|that)$/.test(relative[1]) && /shelf|counter|desk/.test(relative[3]) && 'error' in b) return null;
    if (w.generation) return fail('Relative placement across terrain anchors is not supported yet. Use an explicit terrain point.', 'unsupported');
    if ('error' in a) return fail(a.error);
    if ('error' in b) return fail(b.error);
    const kinds: Record<string, NonNullable<NonNullable<WorldObject['spatial']>['relation']>['kind']> = {
      on: 'on', onto: 'on', 'on top of': 'on', inside: 'inside', behind: 'behind',
      'in front of': 'front', 'next to': 'right', beside: 'right', 'to the left of': 'left', 'to the right of': 'right', underneath: 'under', under: 'under',
    };
    const kind = kinds[relative[2]];
    const gap = relative[4] ? meters(relative[4], relative[5]) : kind === 'on' || kind === 'inside' ? 0 : 0.1;
    return planOperations([{ kind: 'position-metric', id: a.id, relation: { kind, targetId: b.id, gap } }],
      `${a.name} placed ${relative[2]} ${b.name}${/next to|beside/.test(relative[2]) ? ' (right side)' : ''}.`);
  }
  const wider = /^make\s+(?:the\s+)?(.+?)\s+(\d+(?:\.\d+)?)%\s+(wider|taller|longer)(?:\s+but leave (?:the )?(?:length|height|width) unchanged)?$/.exec(t);
  if (wider) {
    const a = target(wider[1]); if ('error' in a) return fail(a.error);
    const f = object(w, a.id)?.form;
    if (!f) return fail('This object needs authored dimensions first.', 'unsupported');
    const size = [...f.size] as Vec3;
    size[wider[3] === 'wider' ? 0 : wider[3] === 'taller' ? 1 : 2] *= 1 + +wider[2] / 100;
    return planOperations([{ kind: 'dimension-metric', id: a.id, size }], `${a.name} ${wider[2]}% ${wider[3]}.`);
  }
  const material = /^(?:change|set)\s+(?:the\s+)?(.+?)\s+(?:material\s+)?to\s+((?:matte|glossy|polished|brushed|black|white|red|blue|wood|metal|glass|plastic|steel|aluminum|rubber|leather)[\w -]*)$/.exec(t);
  if (material) {
    const a = target(material[1]); if ('error' in a) return fail(a.error);
    return planOperations([{ kind: 'set-material', id: a.id, material: material[2] }], `${a.name}: ${material[2]}.`);
  }
  return null;
}
