// INTRO GATE — who sees the cinematic entry. Once per session,
// only for fresh visitors: saved work lands on the classic entry
// (its Continue action), automated journeys get the product.

import { listProjects } from '../state/projects';

export const INTRO_SEEN_KEY = 'someday.intro';

export function introShouldPlay(): boolean {
  try {
    if (typeof navigator !== 'undefined' && navigator.webdriver) return false; // automated journeys get the product
    if (sessionStorage.getItem(INTRO_SEEN_KEY) === 'seen') return false;
    return listProjects().length === 0; // returning users land on Continue
  } catch { return true; }
}

export const markIntroSeen = () => {
  try { sessionStorage.setItem(INTRO_SEEN_KEY, 'seen'); } catch { /* private mode */ }
};
