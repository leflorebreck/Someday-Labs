// IDEA STORE — device-local persistence for Object Slice idea docs.
// The world carries only the canonical `idea` pointer (id/branch/
// revision/hash); the full IdeaDoc with every RevisionRecord lives
// here, autosaved after each applied edit. Browser-scoped storage —
// no sync claimed; reopen hash-validates before a doc is trusted.

import { serialize, reopen, type IdeaDoc } from '../idea/apply.ts';

const KEY = 'someday.ideas.v1';

function readAll(): Record<string, string> {
  try {
    const raw = localStorage.getItem(KEY);
    const o = raw ? JSON.parse(raw) : {};
    return o && typeof o === 'object' ? o : {};
  } catch { return {}; }
}

export function loadIdea(ideaId: string): IdeaDoc | null {
  const raw = readAll()[ideaId];
  return raw ? reopen(raw) : null;
}

/** every saved idea doc — "like my kettle" resolution reads this.
    Hash-validated; corrupt entries are skipped, not trusted. */
export function listIdeas(): IdeaDoc[] {
  return Object.values(readAll()).map((raw) => reopen(raw)).filter((d): d is IdeaDoc => !!d);
}

export function saveIdea(doc: IdeaDoc): boolean {
  try {
    const all = readAll();
    all[doc.ideaId] = serialize(doc);
    localStorage.setItem(KEY, JSON.stringify(all));
    return true;
  } catch { return false; }
}
