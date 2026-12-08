// Self-contained: imported by vite.config.ts (nodenext program) AND
// src (bundler program) — no imports from src allowed here.
//
// TWIN EXTRACTION WIRE SCHEMA — the contract for the photo→twin
// vision lane. The model proposes; this validator is the only gate
// into idea state. Anything unparseable → null → honest refusal,
// never a fabricated twin.

export interface TwinExtraction {
  /** the object as the model identified it — "kettle", "road bicycle" */
  object: string;
  /** closest known template id when the model is confident — free text,
      validated downstream against the template table */
  template?: string | null;
  /** absolute size estimate in millimeters when visible/inferable */
  dims_mm?: { width?: number; height?: number; depth?: number } | null;
  /** relative proportions when absolute scale is impossible (ratios) */
  proportions?: { width?: number; height?: number; depth?: number } | null;
  /** part-level material reads: {part, material, color?} */
  materials?: { part: string; material?: string; color?: string }[];
  /** visible major components — spout, handle, wheels… */
  components?: string[];
  /** camera angle of the photo */
  view?: 'front' | 'side' | 'three-quarter' | 'back' | 'top' | null;
  /** 0..1 — how confident the identification is */
  confidence: number;
  /** why it couldn't be read, when confidence is low */
  reason?: string;
}

export const TWIN_INSTRUCTION = `You are identifying a physical object in a photo so it can be rebuilt as a parametric 3D template.
Reply with a SINGLE strict JSON object, no prose:
{
  "object": "common name of the main object, e.g. kettle, toaster, motorcycle",
  "template": "one of espresso_machine|kettle|toaster|blender|stand_mixer|coffee_grinder|motorcycle, or null if none fits",
  "dims_mm": {"width": mm, "height": mm, "depth": mm} or null,
  "proportions": {"width": relative, "height": relative, "depth": relative} or null,
  "materials": [{"part": "body", "material": "brushed steel", "color": "silver"}],
  "components": ["visible major parts, e.g. spout, handle, lid, wheels"],
  "view": "front|side|three-quarter|back|top",
  "confidence": 0.0,
  "reason": "why identification is uncertain, if it is"
}
Rules: only name materials/colors you can actually see. If the object is a scene, person, or unrecognizable, set object to your best description, template null, and confidence low. Do not invent dimensions you cannot infer — typical real-world sizes are acceptable estimates.`;

/** validate a parsed model response — null when the shape can't be trusted */
export function validateTwin(raw: unknown): TwinExtraction | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.object !== 'string' || !r.object.trim() || r.object.length > 80) return null;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined);
  const dims = r.dims_mm && typeof r.dims_mm === 'object'
    ? { width: num((r.dims_mm as Record<string, unknown>).width), height: num((r.dims_mm as Record<string, unknown>).height), depth: num((r.dims_mm as Record<string, unknown>).depth) }
    : null;
  const prop = r.proportions && typeof r.proportions === 'object'
    ? { width: num((r.proportions as Record<string, unknown>).width), height: num((r.proportions as Record<string, unknown>).height), depth: num((r.proportions as Record<string, unknown>).depth) }
    : null;
  const mats = Array.isArray(r.materials)
    ? r.materials.filter((m): m is { part: string; material?: string; color?: string } =>
        !!m && typeof m === 'object' && typeof (m as { part?: unknown }).part === 'string')
        .slice(0, 24)
        .map((m) => ({ part: String(m.part).slice(0, 40), material: typeof m.material === 'string' ? m.material.slice(0, 60) : undefined, color: typeof m.color === 'string' ? m.color.slice(0, 40) : undefined }))
    : [];
  const conf = typeof r.confidence === 'number' && Number.isFinite(r.confidence) ? Math.max(0, Math.min(1, r.confidence)) : 0;
  return {
    object: r.object.trim().toLowerCase(),
    template: typeof r.template === 'string' && r.template.trim() ? r.template.trim().toLowerCase() : null,
    dims_mm: dims && (dims.width || dims.height || dims.depth) ? dims : null,
    proportions: prop && (prop.width || prop.height || prop.depth) ? prop : null,
    materials: mats,
    components: Array.isArray(r.components) ? r.components.filter((c): c is string => typeof c === 'string').slice(0, 32) : [],
    view: typeof r.view === 'string' ? r.view as TwinExtraction['view'] : null,
    confidence: conf,
    reason: typeof r.reason === 'string' ? r.reason.slice(0, 200) : undefined,
  };
}
