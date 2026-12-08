import type { WorldState } from './types';

/** Resolve against current identities, never fall back from a missing name to
 * the subject. Exact names win; partial names must have exactly one match. */
export function resolveObject(w: WorldState, reference: string, allowSubject = false):
  { id: string; name: string } | { error: string } {
  const normalize = (s: string) => s.toLowerCase().trim().replace(/^(?:the|a|an|my|this|that)\s+/, '').replace(/[-_]/g, ' ');
  const name = normalize(reference);
  if (allowSubject && /^(?:it|this|that|subject)$/.test(name)) {
    return w.subjectId ? { id: w.subjectId, name: w.subject ?? 'subject' } : { error: 'There is no subject to place.' };
  }
  const candidates = w.objects.map((o) => ({ id: o.id, name: o.name }));
  if (allowSubject && w.subjectId && w.subject && !candidates.some((o) => o.id === w.subjectId))
    candidates.push({ id: w.subjectId, name: w.subject });
  const ordinal = /^(first|second|third)\s+(.+)$/.exec(name);
  const query = ordinal?.[2] ?? name;
  const exact = candidates.filter((o) => normalize(o.name) === query);
  const matches = exact.length ? exact : candidates.filter((o) => ` ${normalize(o.name)} `.includes(` ${query} `));
  if (ordinal) {
    const index = ['first', 'second', 'third'].indexOf(ordinal[1]);
    return matches[index] ?? { error: `No ${reference} exists.` };
  }
  if (matches.length === 1) return matches[0];
  return { error: matches.length
    ? `Which ${reference}? ${matches.length} objects match; specify the first, second, or a unique name.`
    : `No object named “${reference}” exists.` };
}

// ─────────────────────────────────────────────────────────────
// REFERENCES — the pointers a creation prompt carries
// (Master Phase 2 §References): "inspired by X", "must have X",
// "optionally X", "no X", "keep the X". Recorded on the canonical
// world as typed records — references inspire, they never
// literal-copy a spec.
// ─────────────────────────────────────────────────────────────

export type ReferenceKind = 'inspiration' | 'required' | 'optional' | 'avoid' | 'preserve';
export interface Reference {
  kind: ReferenceKind;
  /** the referenced thing as the person said it — "mid-century design",
      "chrome", "my kettle", "the handle" */
  text: string;
  /** where the pointer resolves: a saved idea/project ('idea'),
      a URL, or plain words ('words', the default) */
  source?: 'url' | 'idea' | 'words';
}

const NOISE = new Set(['it', 'that', 'this', 'them', 'one', 'the', 'a', 'an', 'my', 'your', 'their', 'something', 'anything']);

/**
 * Extract typed references from an utterance. Deterministic, rule-
 * primary: five shapes, captured in-place, deduplicated. Avoid
 * phrases win over inspiration ("don't make it like X" is an avoid,
 * not an inspiration).
 */
export function referencesOf(text: string): Reference[] {
  const refs: Reference[] = [];
  const spans: { kind: ReferenceKind; from: number; to: number }[] = [];
  const clean = (raw: string) => raw.trim().replace(/\s+/g, ' ')
    .replace(/^(?:the|a|an|any|my|our|their)\s+/i, '')
    .replace(/(?:of|in|on|at|with|to|that|which)$/i, '')
    .replace(/[.,;:!?'"]+$/, '').trim();
  const push = (kind: ReferenceKind, raw: string, from: number, to: number) => {
    const t = clean(raw);
    if (!t || t.length > 80 || NOISE.has(t.toLowerCase())) return;
    spans.push({ kind, from, to });
    if (!refs.some((r) => r.kind === kind && r.text.toLowerCase() === t.toLowerCase()))
      refs.push({ kind, text: t });
  };
  const covered = (m: RegExpMatchArray) => spans.some((s) => s.kind === 'avoid' && (m.index ?? 0) >= s.from && (m.index ?? 0) < s.to);

  // avoid / negative first — must outrank 'like' and 'with' captures
  for (const m of text.matchAll(/\b(?:don't\s+(?:make\s+it\s+)?like|do\s+not\s+like|avoid(?:ing)?|no|not|without|never|free\s+of|minus)\s+([^,.;!?]+)/gi))
    push('avoid', m[1], m.index ?? 0, (m.index ?? 0) + m[0].length);
  // preserve — "keep the X (as it is)"
  for (const m of text.matchAll(/\b(?:keep|keeps?|preserve|preserving|retain|maintain)\s+(?:the\s+|my\s+)?([^,.;!?]+)/gi))
    push('preserve', m[1], m.index ?? 0, (m.index ?? 0) + m[0].length);
  // optional — "maybe copper accents", "optionally a second spout"
  for (const m of text.matchAll(/\b(?:optionally|maybe|perhaps|possibly|if\s+it\s+fits|if\s+possible|nice\s+to\s+have)\s*[:,]?\s*([^,.;!?]+)/gi))
    push('optional', m[1], m.index ?? 0, (m.index ?? 0) + m[0].length);
  // required — "with chrome accents", "must have a gauge"
  for (const m of text.matchAll(/\b(?:must\s+have|needs?\s+(?:a\s+|an\s+|the\s+|to\s+have\s+)?|requires?\s+(?:a\s+|an\s+|the\s+)?|has\s+to\s+have|with)\s+([^,.;!?]+)/gi)) {
    if (covered(m)) continue;
    push('required', m[1], m.index ?? 0, (m.index ?? 0) + m[0].length);
  }
  // inspiration — "inspired by X", "like my kettle", "in the style of X",
  // "the proportions of a classic Leica"
  for (const m of text.matchAll(/\b(?:inspired\s+by|inspiration\s+from|reminds\s+me\s+of|in\s+the\s+style\s+of|echoing|channeling|like)\s+([^,.;!?]+)/gi)) {
    if (covered(m)) continue;
    const t = clean(m[1]);
    if (/^(?:it|that|this|them)$/i.test(t)) continue;
    push('inspiration', m[1], m.index ?? 0, (m.index ?? 0) + m[0].length);
  }
  for (const m of text.matchAll(/\bthe\s+([a-z][\w-]*(?:\s+[a-z][\w-]*){0,3})\s+of\s+(?:a\s+|an\s+|the\s+)?([^,.;!?]+)/gi))
    push('inspiration', `${m[1]} of ${m[2]}`, m.index ?? 0, (m.index ?? 0) + m[0].length);
  return refs;
}

/** merge new reference records into the canonical list — dedupe by
    kind+text, newest information wins on `source` upgrades */
export function mergeReferences(existing: Reference[] | undefined, fresh: Reference[]): Reference[] {
  const out = [...(existing ?? [])];
  for (const r of fresh) {
    const hit = out.find((x) => x.kind === r.kind && x.text.toLowerCase() === r.text.toLowerCase());
    if (hit) { if (r.source && r.source !== 'words') hit.source = r.source; }
    else out.push(r);
  }
  return out.slice(-24);
}

/** the words an avoid-reference bans — 'no chrome' → {chrome} */
export function avoidWords(refs: Reference[]): Set<string> {
  const stop = new Set(['the', 'a', 'an', 'any', 'of', 'and', 'or', 'to', 'in', 'on', 'make', 'it', 'like', 'please']);
  const out = new Set<string>();
  for (const r of refs) {
    if (r.kind !== 'avoid') continue;
    for (const w of r.text.toLowerCase().split(/\s+/)) if (w.length > 1 && !stop.has(w)) out.add(w);
  }
  return out;
}
