// ─────────────────────────────────────────────────────────────
// GENERATION — provider-agnostic rendering interface.
//
//   ImaginationState → RenderRequest → VisualProvider.render() → frames
//
// A provider emits progressive frames ('sketch' → 'final') so the
// stage can materialize instantly and refine as the model resolves.
// Providers advertise what they can actually do — the application
// selects on capability, never assumes one provider does everything.
// Swap in a real-time world model later by implementing this
// interface — nothing else in the product changes.
// ─────────────────────────────────────────────────────────────

import type { WorldState, RenderOperation, FailureKind } from '../core/types';
import type { VisualRepresentation } from './prompt';

export interface Frame {
  /** 'sketch' = instant approximation; 'final' = model output */
  kind: 'sketch' | 'final';
  /** display-ready image: dataURL, blob URL, or remote URL */
  url: string;
  /** free it when done (blob URLs) */
  release?: () => void;
}

// What a provider can genuinely do. Never advertise what isn't real.
export type ProviderCapability =
  | 'approximation'      // instant local sketch — honest interim, not generation
  | 'text-to-image'
  | 'image-edit'         // existing image + change → edited image
  | 'image-reference'    // generation conditioned on a reference image
  | 'identity'           // persistent subject/character identity across frames
  | 'multi-reference'    // several reference images at once
  | 'control-maps'       // accepts depth/edge/silhouette control images
  | 'video'
  | '3d'
  | 'spatial'            // true navigable space
  | 'realtime';

// Capability ladder — how much continuity a provider can preserve.
//   0 approximation only      3 reference-aware generation
//   1 text → image            4 persistent subject identity
//   2 image → edited image    5 persistent world continuity
export type CapabilityLevel = 0 | 1 | 2 | 3 | 4 | 5;

export interface RenderRequest {
  world: WorldState;
  prompt: string;
  representation?: VisualRepresentation;
  /** what this request is trying to do — providers may specialize */
  operation: RenderOperation;
  /** stable IDs of the entities depicted — identity lives here, not in pixels */
  entityIds: string[];
  /** branch this representation belongs to */
  branch?: string;
  /** previous final representation of the same subject, when the request
      is a mutation — providers with image-edit/image-reference use it to
      preserve visual continuity; others ignore it and the engine records
      that continuity was requested but unavailable */
  reference?: { frame: string; key: string };
  /** hybrid pipeline — conditioning passes derived from the 3D truth.
      Providers without 'control-maps' ignore these; callers then put
      the shaded pass in `reference` and say "preserve geometry" in
      the prompt instead */
  controlMaps?: { depth?: string; normal?: string; edges?: string; silhouette?: string; idMask?: string; matMask?: string; idMap?: Record<string, string>; matMap?: Record<string, string> };
  /** latest ready image of the same entity — surface detail only,
      never geometry. Sent only when the provider advertises
      'multi-reference'; the 3D pass remains the structural source */
  surfaceRef?: { frame: string; key: string };
  /** deterministic per-entity seed — providers that support seeds use it */
  seed?: number;
  /** draft = cheap/preview conditioning; final = the hero image */
  tier?: 'draft' | 'final';
  width: number;
  height: number;
  signal?: AbortSignal;
}

// A provider-side failure with a typed kind, so the product can tell
// "service denied us" apart from "service unreachable" apart from
// "provider can't do that". Never thrown for user aborts.
export class ProviderFailure extends Error {
  readonly kind: FailureKind;
  readonly status?: number;
  constructor(kind: FailureKind, message: string, status?: number) {
    super(message);
    this.name = 'ProviderFailure';
    this.kind = kind;
    this.status = status;
  }
}

/** Classify an HTTP status into an honest failure kind. */
export function failureFromStatus(status: number): FailureKind {
  if (status === 401 || status === 403) return 'provider_unauthorized';
  if (status === 402 || status === 429) return 'provider_rate_limited';
  if (status >= 500) return 'provider_unavailable';
  return 'representation_failed';
}

export interface VisualProvider {
  id: string;
  name: string;
  /** what this provider can actually do */
  capabilities: ProviderCapability[];
  capabilityLevel: CapabilityLevel;
  /** stream frames; may yield just one */
  render(req: RenderRequest): AsyncGenerator<Frame>;
  /** quick connectivity probe */
  available?(): Promise<boolean>;
}
