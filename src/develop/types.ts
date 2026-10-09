import type { ImaginationState } from '../core/types';

export type DevCategory =
  | "product" | "business" | "software" | "space" | "story"
  | "media" | "service" | "experience" | "other";

export type DevStatus = "not_started" | "developing" | "ready" | "blocked" | "materializing";

export interface DevelopmentGoal {
  id: string;
  description: string;
  entityIds: string[];
  category: DevCategory;
  confidence: number;
}

export type ReqCategory =
  | "concept" | "design" | "engineering" | "research" | "financial"
  | "legal" | "operations" | "marketing" | "procurement" | "technical" | "other";

export type ReqStatus = "identified" | "ready" | "in_progress" | "blocked" | "complete";

export interface Requirement {
  id: string;
  description: string;
  category: ReqCategory;
  sourceEntityIds: string[];
  status: ReqStatus;
  dependencies: string[];
}

export type ActionType =
  | "define" | "design" | "modify" | "research" | "calculate" | "validate"
  | "prototype" | "generate" | "document" | "compare" | "decide" | "connect" | "other";

export type ActionStatus =
  | "suggested" | "ready" | "waiting_for_input" | "in_progress" | "running"
  | "blocked" | "complete" | "failed";

export type ExecutionMode = "internal" | "user" | "external";

export interface ExpectedOutput {
  id: string;
  type: "decision" | "design" | "image" | "document" | "specification" | "data" | "code" | "research" | "other";
  description: string;
}

export interface Action {
  id: string;
  description: string;
  type: ActionType;
  requirementIds: string[];
  inputEntityIds: string[];
  dependencyIds: string[];
  expectedOutputs: ExpectedOutput[];
  status: ActionStatus;
  executionMode: ExecutionMode;
  providerId?: string;           // registry provider that can execute this
  createdAt: string;
  updatedAt: string;
}

export interface Dependency {
  id: string;
  fromActionId: string;
  toActionId: string;
  type: "requires" | "informs" | "produces" | "blocks";
}

export interface DecisionOption {
  id: string;
  label: string;
}

export interface Decision {
  id: string;
  question: string;
  options?: DecisionOption[];
  status: "open" | "resolved";
  selectedOptionId?: string;
  affectsActionIds: string[];
  affectsEntityIds: string[];
}

export interface Blocker {
  id: string;
  description: string;
  type: "missing_information" | "user_decision" | "dependency" | "external" | "technical" | "other";
  actionIds: string[];
  resolved: boolean;
}

export interface NextActionRecommendation {
  actionId: string;
  reason: string;
  confidence: number;
  blockedBy?: string[];
  unlocksActionIds?: string[];
}

// A capability is *what can do the work* — separate from the action.
// Requirements imply capabilities; providers supply them.
export type CapabilityCategory =
  | "software" | "design" | "manufacturing" | "human" | "service" | "research" | "other";

export interface Capability {
  id: string;
  name: string;
  category: CapabilityCategory;
  description: string;
}

// A potential provider of a capability. `not_connected` is the honest
// default — we never claim a service exists when nothing is wired in.
export interface ProviderReference {
  id: string;
  name: string;
  capabilityIds: string[];
  type: "software" | "service" | "supplier" | "manufacturer" | "human" | "api" | "other";
  integrationStatus: "not_connected" | "available" | "connected";
  metadata?: Record<string, unknown>;
}

// Outputs are what actions produce — and they can flow back into the
// imagination (entityIds) so the loop closes: imagine → develop → act → learn.
export interface MaterializationOutput {
  id: string;
  type: "image" | "video" | "document" | "code" | "design" | "specification" | "data" | "physical" | "link" | "other";
  actionId: string;
  description: string;
  reference?: string;
  entityIds?: string[];
  createdAt: string;
}

// Canonical name: MaterializationState. ("DevelopmentState" remains an
// alias — one state model, no parallel systems.)
export interface MaterializationState {
  goal: DevelopmentGoal;
  requirements: Requirement[];
  actions: Action[];
  dependencies: Dependency[];
  capabilities: Capability[];
  providers: ProviderReference[];
  outputs: MaterializationOutput[];
  decisions: Decision[];
  blockers: Blocker[];
  recommendation?: NextActionRecommendation;
  status: DevStatus;
  lastAnalyzedAt?: string;
}

/** @deprecated canonical name is MaterializationState */
export type DevelopmentState = MaterializationState;
/** @deprecated canonical name is MaterializationGoal */
export type MaterializationGoal = DevelopmentGoal;
/** @deprecated canonical name is MaterializationDecision */
export type MaterializationDecision = Decision;
/** @deprecated canonical name is MaterializationStatus */
export type MaterializationStatus = DevStatus;

export interface ExecutionContext {
  imaginationId: string;
  imagination: ImaginationState;
  participantId?: string;
}

export interface ActionResult {
  actionId: string;
  ok: boolean;
  outputs?: { type: ExpectedOutput["type"]; description: string; value?: string }[];
  error?: string;
}

export interface ActionProvider {
  id: string;
  name: string;
  capabilities(): Capability[];
  canExecute(action: Action): boolean;
  execute(action: Action, context: ExecutionContext): Promise<ActionResult>;
}
