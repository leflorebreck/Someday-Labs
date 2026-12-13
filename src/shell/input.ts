// ─────────────────────────────────────────────────────────────
// UNIVERSAL INPUT — one bar, everywhere. The first grammar the
// bar learns is navigation between the three spaces; anything
// that isn't navigation falls through to the host surface's own
// pipeline ('local'), so "build a cabin" still builds inside the
// workspace, routes to /play?idea= from a page, and nothing the
// host already understands changes meaning.
//
//   space  — go to a space: create / gather / yours
//   build  — an utterance meant for the imagination engine
//   local  — the surface's own grammar decides (plaza glides,
//            workspace commands, library search)
// ─────────────────────────────────────────────────────────────

export type UniversalAction =
  | { kind: 'space'; to: '/' | '/center' | '/library' }
  | { kind: 'build'; idea: string }
  | { kind: 'local'; text: string };

const GO = /^(?:take me to|go to|go back to|open|show me|visit|enter|bring me to)\s+/i;
const CENTER_RE = /\b(?:the\s+)?(?:center|centre|plaza|gather)\b/i;
const YOURS_RE = /^(?:my\s+)?(?:library|spaces|projects|drafts|things|stuff|work|yours|mine)\b/i;
const HOME_RE = /^(?:home|create|new(?:\s+thing)?|start(?:\s+over)?|lobby)$/i;
const BUILD_RE = /\b(?:build|make|create|imagine|design|invent|craft|draw)\b/i;

export function routeUniversal(raw: string): UniversalAction {
  const t = raw.trim();
  if (!t) return { kind: 'local', text: '' };
  const go = GO.test(t);
  if (CENTER_RE.test(t) && (go || t.split(/\s+/).length <= 3)) return { kind: 'space', to: '/center' };
  if (HOME_RE.test(t)) return { kind: 'space', to: '/' };
  if (YOURS_RE.test(t) && (go || t.split(/\s+/).length <= 3)) return { kind: 'space', to: '/library' };
  if (BUILD_RE.test(t)) return { kind: 'build', idea: t };
  return { kind: 'local', text: t };
}
