// Generation layer entry — pick the best available provider by
// capability, not by brand. Provider order defines preference;
// Imagine Core never knows which is active.

import type { VisualProvider, ProviderCapability } from './provider';
import { geminiProvider } from './gemini';
import { pollinationsProvider } from './pollinations';
import { proceduralProvider } from './procedural';

// Strongest first — the reference-aware provider leads when its
// server-side credential is configured; Pollinations and the
// local sketch remain real, swappable fallbacks.
export const registry: VisualProvider[] = [geminiProvider, pollinationsProvider, proceduralProvider];

let active: VisualProvider = proceduralProvider;
let probing: Promise<VisualProvider> | null = null;

// Pure selection for tests: prefer providers that satisfy every
// needed capability, then the strongest capability level, then
// registry order. Returns undefined when nothing qualifies.
export function pickProvider(
  providers: VisualProvider[],
  needs: ProviderCapability[] = [],
): VisualProvider | undefined {
  const capable = needs.length
    ? providers.filter((p) => needs.every((c) => p.capabilities.includes(c)))
    : providers;
  const pool = capable.length ? capable : providers; // degrade gracefully
  return [...pool].sort((a, b) => b.capabilityLevel - a.capabilityLevel)[0];
}

// Async selection with availability probes. `needs` prefers capable
// providers but never blocks rendering — a text-to-image provider may
// still answer an edit request (without continuity), honestly.
export async function selectProvider(needs: ProviderCapability[] = []): Promise<VisualProvider> {
  if (!needs.length && probing) return probing;
  const pick = async () => {
    const ordered = [...registry].sort((a, b) => {
      const ca = needs.every((c) => a.capabilities.includes(c)) ? 1 : 0;
      const cb = needs.every((c) => b.capabilities.includes(c)) ? 1 : 0;
      return cb - ca || b.capabilityLevel - a.capabilityLevel;
    });
    for (const p of ordered) {
      try { if (!p.available || (await p.available())) { if (!needs.length) active = p; return p; } } catch { /* next */ }
    }
    return proceduralProvider; // the sketch always answers, honestly
  };
  if (needs.length) return pick();
  probing = pick().finally(() => { probing = null; });
  return probing;
}

export function getProvider(): VisualProvider {
  return active;
}
