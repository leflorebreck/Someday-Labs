// ─────────────────────────────────────────────────────────────
// INTERNAL PROVIDER — "Imagine Drafts". The one real executor:
// drafts specifications/documents directly from imagination
// entities. Deterministic, no model, honest about what it is.
// ─────────────────────────────────────────────────────────────

import type {
  Action, ActionProvider, ActionResult, Capability, ExecutionContext,
} from '../types';

/** Capability this provider supplies. */
export const INTERNAL_DRAFT_CAPABILITY: Capability = {
  id: 'doc-drafting',
  name: 'Specification & document drafting',
  category: 'software',
  description: 'Drafts specifications and documents from the current imagination',
};

export const draftProvider: ActionProvider = {
  id: 'imagine-drafts',
  name: 'Imagine · internal drafting',

  capabilities(): Capability[] {
    return [INTERNAL_DRAFT_CAPABILITY];
  },

  canExecute(action: Action): boolean {
    return action.executionMode === 'internal'
      && action.expectedOutputs.some((o) =>
        o.type === 'specification' || o.type === 'document' || o.type === 'design');
  },

  async execute(action: Action, context: ExecutionContext): Promise<ActionResult> {
    const w = context.imagination;
    const entities = action.inputEntityIds
      .map((id) => [...w.objects, ...w.characters].find((e) => e.id === id))
      .filter((e): e is NonNullable<typeof e> => !!e);
    const lines: string[] = [
      `Specification — ${w.subject ?? 'concept'}`,
      `Step: ${action.description}`,
      '',
      ...entities.map((e) =>
        `- ${e.name}${e.descriptors.length ? `: ${e.descriptors.join(', ')}` : ''}`),
      ...(w.environment.location ? [`location: ${w.environment.location}`] : []),
      ...(w.style.length ? [`style: ${w.style.join(', ')}`] : []),
      '',
      `drafted ${new Date().toISOString()}`,
    ];
    return {
      actionId: action.id,
      ok: true,
      outputs: [{
        type: 'specification',
        description: lines.join('\n'),
        value: lines.join('\n'),
      }],
    };
  },
};
