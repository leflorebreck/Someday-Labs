// ─────────────────────────────────────────────────────────────
// PROVIDER REGISTRY — who can execute what. Real providers
// register themselves; actions reference them by id. Anything
// unregistered is surfaced as `not_connected` — we never fake
// an integration.
// ─────────────────────────────────────────────────────────────

import type { ActionProvider, Capability, ProviderReference } from './types';
import { draftProvider, INTERNAL_DRAFT_CAPABILITY } from './providers/internal';

export class ProviderRegistry {
  private providers = new Map<string, ActionProvider>();

  register(provider: ActionProvider) {
    this.providers.set(provider.id, provider);
  }

  get(providerId: string): ActionProvider | undefined {
    return this.providers.get(providerId);
  }

  findByCapability(capabilityId: string): ActionProvider[] {
    return [...this.providers.values()].filter((p) =>
      p.capabilities().some((c) => c.id === capabilityId));
  }

  all(): ActionProvider[] {
    return [...this.providers.values()];
  }
}

export { INTERNAL_DRAFT_CAPABILITY };

export const registry = new ProviderRegistry();
registry.register(draftProvider);

/** What the registry knows about a capability id, for state/UI. */
export function providerRefFor(cap: Capability): ProviderReference {
  const found = registry.findByCapability(cap.id);
  if (found.length) {
    const p = found[0];
    return {
      id: p.id,
      name: p.name,
      capabilityIds: [cap.id],
      type: 'software',
      integrationStatus: 'connected',
    };
  }
  return {
    id: `prov-${cap.id}`,
    name: `${cap.name} provider`,
    capabilityIds: [cap.id],
    type: cap.category === 'manufacturing' ? 'manufacturer'
      : cap.category === 'software' ? 'api' : 'service',
    integrationStatus: 'not_connected',
  };
}
