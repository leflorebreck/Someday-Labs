// INTRO GATE — who sees the cinematic entry. Once per session,
// only for fresh visitors: saved work lands on the classic entry
// (its Continue action), automated journeys get the product.
// A returning visitor who has already seen the intro skips
// straight to the doorways — the localStorage flag is distinct
// from the sessionStorage "seen this session" gate.

export const INTRO_SEEN_KEY = 'someday.intro';
export const INTRO_RETURNING_KEY = 'someday.intro.seen';

const PROJECTS_KEY = 'imagine.projects.v1';

/** Cheap saved-work check — reads the store key directly so the
    entry chunk doesn't have to pull the persistence stack. */
function hasSavedProjects(): boolean {
  try {
    const raw = localStorage.getItem(PROJECTS_KEY);
    if (!raw) return false;
    const arr = JSON.parse(raw);
    return Array.isArray(arr) && arr.length > 0;
  } catch { return false; }
}

export function introShouldPlay(): boolean {
  try {
    if (typeof navigator !== 'undefined' && navigator.webdriver) return false; // automated journeys get the product
    if (sessionStorage.getItem(INTRO_SEEN_KEY) === 'seen') return false;
    return !hasSavedProjects(); // returning users land on Continue
  } catch { return true; }
}

/** Returning visitor → land on the doorways, not the threshold. */
export function introReturning(): boolean {
  try { return localStorage.getItem(INTRO_RETURNING_KEY) === 'seen'; }
  catch { return false; }
}

export const markIntroSeen = () => {
  try { sessionStorage.setItem(INTRO_SEEN_KEY, 'seen'); } catch { /* private mode */ }
  try { localStorage.setItem(INTRO_RETURNING_KEY, 'seen'); } catch { /* private mode */ }
};
