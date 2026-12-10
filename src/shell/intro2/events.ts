// INTRO EVENTS — the §11 analytics seam. Bounded and honest:
// a fixed event-name allowlist, an allowlisted prop set, and no
// payload that could carry a person — prompt text never leaves the
// page (prompt_submitted records only the character count).
// No-op-friendly: events collect in a small ring buffer
// (window.__INTRO_EVENTS, for probes) and forward to
// window.__IMAGINE_ANALYTICS only when the host page provides that
// function. Nothing is sent anywhere by default.

export type IntroEventName =
  | 'act_reached'      // timeline act entered (§11)
  | 'act_exited'       // timeline act left
  | 'skip'             // Skip control used (§11)
  | 'replay'           // returning visitor asked for the full run (§11)
  | 'proof_viewed'     // the 5a build ran in view (flagged beat)
  | 'prompt_submitted' // the field was committed — chars only, never text
  | 'handoff_success'  // the journey handed off to the product route
  | 'cta_click'        // any chrome/CTA control — dest says which
  | 'still_fallback'   // the still-frames path engaged (reduced/noGL)
  | 'tier_downgrade'   // the live perf downgrade fired — from/to/fps
  | 'sound_toggle';    // the Sound control — on/off

const NAMES = new Set<IntroEventName>([
  'act_reached', 'act_exited', 'skip', 'replay', 'proof_viewed',
  'prompt_submitted', 'handoff_success', 'cta_click',
  'still_fallback', 'tier_downgrade', 'sound_toggle',
]);

// the only props allowed on the wire — everything else is dropped
const KEYS = new Set(['act', 'u', 'dest', 'from', 'to', 'fps', 'chars', 'tier', 'reason', 'on', 'stills']);

export interface IntroEventRec {
  t: number;                 // epoch ms
  name: IntroEventName;
  [k: string]: unknown;
}

const RING_MAX = 128;
const t0 = Date.now();

// the ring also mirrors into sessionStorage — a skip that navigates
// away (the journey owns '/' for fresh visitors, so leaving reloads
// the gate) would otherwise take its own event down with it
const STORE = 'someday.intro.events';

function ring(w: { __INTRO_EVENTS?: IntroEventRec[] }): IntroEventRec[] {
  if (!w.__INTRO_EVENTS) {
    let stored: IntroEventRec[] = [];
    try { stored = JSON.parse(sessionStorage.getItem(STORE) ?? '[]'); } catch { /* private mode — ring only */ }
    w.__INTRO_EVENTS = Array.isArray(stored) ? stored : [];
  }
  return w.__INTRO_EVENTS;
}

/** record one bounded intro event. Unknown names/props are dropped. */
export function introEvent(name: IntroEventName, props: Record<string, unknown> = {}) {
  if (!NAMES.has(name)) return;
  const rec: IntroEventRec = { t: t0 + Math.round(performance.now()), name };
  for (const k of Object.keys(props)) {
    if (!KEYS.has(k)) continue;
    const v = props[k];
    if (typeof v === 'string') rec[k] = v.slice(0, 80);
    else if (typeof v === 'number' || typeof v === 'boolean') rec[k] = v;
  }
  const w = window as unknown as {
    __INTRO_EVENTS?: IntroEventRec[];
    __IMAGINE_ANALYTICS?: (e: IntroEventRec) => void;
  };
  const r = ring(w);
  r.push(rec);
  if (r.length > RING_MAX) r.shift();
  try { sessionStorage.setItem(STORE, JSON.stringify(r)); } catch { /* full/unavailable — the ring still works */ }
  try { w.__IMAGINE_ANALYTICS?.(rec); } catch { /* host hook never breaks the journey */ }
}
