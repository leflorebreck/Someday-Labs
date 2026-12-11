// ─────────────────────────────────────────────────────────────
// UNIVERSAL INPUT ROUTING — the Center's one field, "What do you
// want to make?", is also how you move. A routing TABLE, not a
// parser: ordered patterns, each landing on one of four actions.
//
//   build   — "build a cabin" → a new private space in build mode
//   glide   — "take me to the Main Stage", "what's spreading",
//             "the worlds district" → a continuous camera move
//   open    — "my cabin" / a named thing → that door opens
//   none    — only when there's genuinely nothing to route
//
// Named things resolve against real data: your saved spaces first,
// then the titles of placed snapshots. No fuzzy guessing — a name
// that matches nothing is honestly not a door, and the utterance
// falls through to build (the field's own question).
// ─────────────────────────────────────────────────────────────

export type PlazaTarget = 'stage' | 'new-today' | `district:${string}`;

export type PlazaAction =
  | { kind: 'build'; idea: string }
  | { kind: 'glide'; target: PlazaTarget }
  | { kind: 'open'; door: { type: 'space'; id: string } | { type: 'snapshot'; slug: string } }
  | { kind: 'none'; message: string };

export interface PlazaDoor { id: string; name: string; shared?: boolean }
export interface PlazaContext {
  /** your spaces — private drafts and shared ones */
  spaces: PlazaDoor[];
  /** placed creations — the plaza's own doors, by title */
  spots: { slug: string; title: string; district: string }[];
}

const norm = (s: string) => s.toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, ' ').trim();

// ── destination vocabulary ───────────────────────────────────
const STAGE_RE = /^(?:the )?(?:main )?(?:stage|center|centre|plaza|heart|middle)$/;
const FRESH_RE = /(?:what'?s |what is )?(?:spreading|new today|what'?s new|whats new|the new|fresh|trending|latest|new here)$/;

/** the tail of a "take me to X" / "open X" — a district word, a
    landmark, or a name to look up */
function destination(rest: string, ctx: PlazaContext): PlazaAction | null {
  const r = norm(rest).replace(/^(?:to )?(?:the )/, '').replace(/ district$/, '');
  if (!r) return null;
  if (STAGE_RE.test(r) || r === 'main stage' || r === 'back' || r === 'home') return { kind: 'glide', target: 'stage' };
  if (FRESH_RE.test(r)) return { kind: 'glide', target: 'new-today' };
  const districts = new Set(ctx.spots.map((s) => s.district));
  if (districts.has(r)) return { kind: 'glide', target: `district:${r}` };
  // a named thing — your spaces first (a private door is yours to
  // open), then placed creations by title
  const named = findNamed(r, ctx);
  if (named) return { kind: 'open', door: named };
  return null;
}

/** "my cabin" / "the marble run" → a door. Substring match both
    ways so "my cabin" finds a space named "the cabin". */
function findNamed(name: string, ctx: PlazaContext): { type: 'space'; id: string } | { type: 'snapshot'; slug: string } | null {
  const n = norm(name).replace(/^(?:my|the|our) /, '');
  if (n.length < 2) return null;
  const hit = (hay: string) => {
    const h = norm(hay);
    return h === n || h.includes(n) || (n.length >= 4 && n.includes(h));
  };
  const space = ctx.spaces.find((s) => hit(s.name));
  if (space) return { type: 'space', id: space.id };
  const spot = ctx.spots.find((s) => hit(s.title));
  if (spot) return { type: 'snapshot', slug: spot.slug };
  return null;
}

// ── the routing table — ordered, first match wins ────────────
interface Rule { re: RegExp; to: (m: RegExpMatchArray, ctx: PlazaContext) => PlazaAction | null }

const TABLE: Rule[] = [
  // "take me to the Main Stage" / "go to the worlds district" / "bring me home"
  { re: /^(?:take me|go|bring me|lead me|walk me|carry me|let'?s go|lets go)(?: back)? (?:to )?(?:the )?(.+)$/,
    to: (m, ctx) => destination(m[1]!, ctx) },
  // "what's spreading" / "new today" / "what's new here"
  { re: FRESH_RE, to: () => ({ kind: 'glide', target: 'new-today' }) },
  { re: /^(?:the )?(?:main )?stage$|^center$|^centre$/, to: () => ({ kind: 'glide', target: 'stage' }) },
  // "open the cabin" / "show me my tower" / "visit the marble run"
  { re: /^(?:open|show me|show|visit|step into|enter|step inside) (?:the )?(.+)$/,
    to: (m, ctx) => {
      const d = destination(m[1]!, ctx);
      if (d?.kind === 'open' || d?.kind === 'glide') return d;
      const named = findNamed(m[1]!, ctx);
      return named ? { kind: 'open', door: named } : null;
    } },
  // "my cabin" — a possessive is always a door lookup, never a build
  { re: /^(?:my|our) (.+)$/,
    to: (m, ctx) => {
      const named = findNamed(m[1]!, ctx);
      return named ? { kind: 'open', door: named } : null;
    } },
  // a bare district word still glides
  { re: /^(.+) district$/, to: (m, ctx) => destination(`${m[1]} district`, ctx) },
];

const BUILD_RE = /^(?:build|make|create|design|imagine|dream up|dream|draw|invent|craft)\b/;

/**
 * Route one utterance. Pure — the caller owns the navigation.
 */
export function routeInput(raw: string, ctx: PlazaContext): PlazaAction {
  const text = norm(raw);
  if (!text) return { kind: 'none', message: 'Say what you want to make, or where you want to go.' };

  for (const rule of TABLE) {
    const m = text.match(rule.re);
    if (!m) continue;
    const a = rule.to(m, ctx);
    if (a) return a;
    // a go/open phrase that resolves to nothing is NOT silently a
    // build — say so and stop
    if (/^(?:take me|go|bring me|lead me|walk me|carry me|open|show|visit|step|enter|my|our)\b/.test(text))
      return { kind: 'none', message: `Nothing here is called “${m[1]}” yet.` };
  }

  if (BUILD_RE.test(text)) return { kind: 'build', idea: raw.trim() };

  // last honest reads: a bare name that's a real door, else the
  // field's own question — this IS "what do you want to make?"
  const named = findNamed(text, ctx);
  if (named && text.split(' ').length <= 4) return { kind: 'open', door: named };
  return { kind: 'build', idea: raw.trim() };
}
