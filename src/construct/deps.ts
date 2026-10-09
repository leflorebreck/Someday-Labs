// ─────────────────────────────────────────────────────────────
// DEPENDENCY MAP — which derived artifacts each input feeds.
// A change invalidates ONLY its dependents. No broad "everything
// is stale" rule: mass changes don't stale appearance, camera
// changes don't stale physics.
// ─────────────────────────────────────────────────────────────

export type Artifact = 'geometry' | 'appearance' | 'simulation' | 'spatialView';

// world input key → artifacts it feeds. Keys are the same param
// keys the rocket model and scene builder read.
export const DEPENDS_ON: Record<string, Artifact[]> = {
  // geometry-defining — a new shape, a new appearance, and (via
  // derived refArea) new simulation inputs
  length:      ['geometry', 'appearance', 'simulation'],
  diameter:    ['geometry', 'appearance', 'simulation'],
  stageCount:  ['geometry', 'appearance', 'simulation'],
  heightScale: ['geometry', 'appearance'],

  // physics-only — the rocket doesn't look different
  dryMass:     ['simulation'],
  propMass:    ['simulation'],
  thrust:      ['simulation'],
  isp:         ['simulation'],
  cd:          ['simulation'],
  refArea:     ['simulation'],
  targetAlt:   ['simulation'],
  h0:          ['simulation'],
  v0:          ['simulation'],
  coastTime:   ['simulation'],
  dt:          ['simulation'],
  maxT:        ['simulation'],

  // material / presentation — appearance only, never physics
  material:    ['appearance', 'geometry'],
  color:       ['appearance', 'geometry'],
  lighting:    ['appearance'],
  environment: ['appearance'],
  weather:     ['appearance'],

  // view-only — not a design change at all
  camera:      ['spatialView'],
  shot:        ['spatialView'],
  zoom:        ['spatialView'],
};

export function dependentsOf(inputKey: string): Artifact[] {
  return DEPENDS_ON[inputKey] ?? ['geometry', 'appearance', 'simulation']; // unknown input → conservatively all
}

export function invalidate(inputKeys: string[]): { stale: Artifact[]; preserved: Artifact[] } {
  const stale = new Set<Artifact>();
  for (const k of inputKeys) for (const a of dependentsOf(k)) stale.add(a);
  const all: Artifact[] = ['geometry', 'appearance', 'simulation', 'spatialView'];
  return { stale: [...stale], preserved: all.filter((a) => !stale.has(a)) };
}
