// SHELL PREFS — comfort options for embodied (Be) mode. Local-only,
// honest defaults: no head bob unless you ask for it, vignette on.
const KEY = 'someday.comfort';

export interface ComfortPrefs { fov: number; bob: boolean; vignette: boolean }

export const COMFORT_DEFAULTS: ComfortPrefs = { fov: 70, bob: false, vignette: true };
// motion-sensitive preset — narrower view, no bob, vignette during motion
export const COMFORT_PRESET: ComfortPrefs = { fov: 55, bob: false, vignette: true };

export function loadComfort(): ComfortPrefs {
  try {
    const o = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return {
      fov: typeof o.fov === 'number' ? Math.min(90, Math.max(45, o.fov)) : COMFORT_DEFAULTS.fov,
      bob: o.bob === true,
      vignette: o.vignette !== false,
    };
  } catch { return { ...COMFORT_DEFAULTS }; }
}

export function saveComfort(c: ComfortPrefs) {
  try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* private mode */ }
}
