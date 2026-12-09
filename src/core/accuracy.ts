// ─────────────────────────────────────────────────────────────
// ACCURACY LABEL — the honesty chip (Master Phase 2 §6).
// Every world build carries exactly one label, derived — never
// asserted — from how its dimensions were produced:
//
//   makeable   template world (Object Slice) — every dim is a
//              bounded maker parameter; it can be built as drawn
//   measured   grounded build whose required dims are all sourced
//              and the geometry verifies against them (tier-3)
//   grounded   grounded spec built on typical/partial dims, a
//              catalog concept, or an assembly with assumed dims —
//              real structure, not all measurements validated (tier-2)
//   sketch     free imagination — no validated dims at all (tier-1)
//
// Pure derivation — no model, no store reads.
// ─────────────────────────────────────────────────────────────

import type { ImaginationState } from './types';

export type AccuracyLabel = 'makeable' | 'measured' | 'grounded' | 'sketch';

export const ACCURACY_CAPTION: Record<AccuracyLabel, string> = {
  makeable: 'bounded params — buildable as drawn',
  measured: 'retrieved dims, verified geometry',
  grounded: 'typical/assumed dims, honestly flagged',
  sketch: 'free imagination — no validated dims',
};

export function accuracyLabel(w: ImaginationState): AccuracyLabel | null {
  // idea worlds: a photo-seeded twin is 'measured' ONLY when a real
  // photo reference went through the vision lane AND the front+side
  // silhouette gate passed; photo without verification → grounded;
  // extraction without real bytes → grounded; ordinary idea → makeable.
  if (w.idea) {
    const t = w.twin;
    if (t?.photo && (t.overlap?.front ?? 0) >= 0.9 && (t.overlap?.side ?? 0) >= 0.9) return 'measured';
    if (t) return 'grounded';
    return 'makeable';
  }
  const g = w.grounding;
  if (g?.status === 'built') {
    const dims = ['length', 'height', 'width'].map((k) => g.properties.find((p) => p.key === k));
    const allSourced = dims.length > 0 && dims.every((p) => p && p.origin === 'sourced' && p.value !== null);
    const verified = (g.verification?.length ?? 0) > 0 && g.verification!.every((c) => c.passed);
    if (!g.catalog && g.buildResult?.status === 'built' && allSourced && verified && g.dimsSource === 'exact')
      return 'measured';
    return 'grounded';
  }
  if (g && (g.status === 'ready' || g.status === 'needs_input')) return 'grounded';
  // objects emitted by a grounded build carry their spec keys; construct
  // assemblies carry components — both are 'assumed dims, real structure'
  if (w.objects.some((o) => o.groundingKeys?.length || o.kind === 'component')) return 'grounded';
  // a validated SpaceSpec with solved furnishing is 'typical/assumed
  // dims, real structure' — grounded; an unbuilt record stays a sketch
  if (w.space) return w.space.buildState === 'built' || w.space.buildState === 'approximation' ? 'grounded' : 'sketch';
  if (w.subject || w.objects.length || w.generation) return 'sketch';
  return null;
}
