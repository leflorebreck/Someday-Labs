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
