// ─────────────────────────────────────────────────────────────
// CONSTRUCTION INTELLIGENCE — the contracts.
//
// User Request → Intent → Domain → Plan → Validation → Ops → World.
// A language model may PROPOSE a plan; this code VALIDATES and
// EXECUTES it. Plan data is never executed as code — every op is
// dispatched by name through the canonical mutation pipeline.
// ─────────────────────────────────────────────────────────────

export type PlanTask = 'create' | 'modify' | 'inspect' | 'simulate' | 'compare' | 'explain';
export type UnitFamily = 'mass' | 'length' | 'force' | 'time' | 'velocity' | 'angle' | 'count' | 'dimensionless' | 'currency' | 'temperature';
export type ParamStatus = 'documented' | 'measured' | 'stated' | 'inferred' | 'estimated' | 'unresolved';

// A parameter carries its own honesty: value, unit, family, and
// WHERE the number came from. Units are canonical SI at rest;
// `unit` records what the user said so conversions are explicit.
export interface PlanParam {
  key: string;
  label: string;
  value: number | null;          // null → unresolved
  unit?: string;                 // display unit as stated
  siUnit?: string;               // canonical family unit, e.g. 'kg'
  family: UnitFamily;
  siValue?: number;              // value converted to siUnit
  status: ParamStatus;
}

export interface PlanEntity {
  ref: string;                    // plan-local id → resolved entity id on apply
  kind: 'assembly' | 'component' | 'entity';
  name: string;
  parent?: string;               // another ref in the same plan
  params: PlanParam[];
  dependsOn?: string[];          // refs that must exist first
}

export interface PlanReference {
  sourceId: string;              // url, doc id, or 'user'
  title: string;
  retrievedAt: number;
  excerpt?: string;
  informs: string;               // param key it informed
  status: ParamStatus;
  confidence?: 'low' | 'medium' | 'high';
  conflicts?: string[];
}

export interface PlanOp {
  // dispatched by NAME through existing intents — never free code
  op: 'set-param' | 'scale-param' | 'add-entity' | 'remove-entity' | 'set-attribute' | 'run-simulation' | 'compare-runs' | 'reset-params';
  target: string;                // plan-local ref or resolved entity id
  key?: string;
  value?: number | string;
  siValue?: number;
}

export interface ConstructionPlan {
  version: 1;
  task: PlanTask;
  domain: string;                 // 'rocket' — registry must know it
  objective: string;              // the user's words, preserved
  entities: PlanEntity[];
  constraints: PlanParam[];       // requirements (target altitude…)
  references: PlanReference[];
  assumptions: string[];          // what the plan had to assume, in prose
  unresolved: string[];           // params it could not resolve
  ops: PlanOp[];                  // ordered, validated before apply
  requiredAnalysis?: string;            // e.g. 'vertical-flight', 'topple'
  errors: string[];               // validation output lands here
}

// ── domain capability — shared primitives stay generic ────────
export interface DomainCapability {
  id: string;
  canHandle: (text: string) => boolean;
  // a template builds a skeleton plan for a create task —
  // it may only fill structure + typed params, never prose
  templates: Record<string, (objective: string) => ConstructionPlan>;
  // domain rules a generic validator can't know: ranges,
  // required params, physically impossible combinations
  validate: (plan: ConstructionPlan) => string[];   // issues, [] = ok
  // which analyses this domain can actually run
  analyses: string[];             // e.g. ['vertical-flight']
}
