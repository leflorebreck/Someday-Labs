// PRODUCT EVENTS — the onboarding metrics seam, same honesty rules
// as the intro events: a fixed name allowlist, allowlisted props,
// nothing that could carry a person (subject text never leaves the
// page — creations record only char counts). Events collect in a
// sessionStorage-backed ring (window.__PRODUCT_EVENTS for probes)
// and forward to window.__IMAGINE_ANALYTICS only when a host
// provides it. Nothing is sent anywhere by default.

export type ProductEventName =
  | 'session_start'     // a studio surface mounted — the clock starts
  | 'first_creation'    // the canvas went from empty to holding a world — ms elapsed
  | 'invite_sent'       // shareSpace produced a live invite link
  | 'peer_joined'       // a collaborator actually landed in the space
  | 'publish'           // an unveil landed a snapshot — store says local/remote
  | 'share_copied';     // a read-only copy link was handed out

const NAMES = new Set<ProductEventName>([
  'session_start', 'first_creation', 'invite_sent', 'peer_joined',
  'publish', 'share_copied',
]);

// the only props allowed on the wire — everything else is dropped
const KEYS = new Set(['ms', 'via', 'store', 'slug', 'chars', 'peers', 'space']);

export interface ProductEventRec {
  t: number;               // epoch ms
  name: ProductEventName;
  [k: string]: unknown;
}

const RING_MAX = 128;
const STORE = 'someday.product.events';

function ring(w: { __PRODUCT_EVENTS?: ProductEventRec[] }): ProductEventRec[] {
  if (!w.__PRODUCT_EVENTS) {
    let stored: ProductEventRec[] = [];
    try { stored = JSON.parse(sessionStorage.getItem(STORE) ?? '[]'); } catch { /* private mode — ring only */ }
    w.__PRODUCT_EVENTS = Array.isArray(stored) ? stored : [];
  }
  return w.__PRODUCT_EVENTS;
}

let startedAt = 0;
let firstCreationDone = false;

/** the studio surface mounted — stamps the session clock once. */
export function productSessionStart() {
  if (startedAt) return;
  startedAt = Date.now();
  productEvent('session_start');
}

/** the canvas gained its first world — records elapsed since mount. */
export function productFirstCreation() {
  if (firstCreationDone) return;
  firstCreationDone = true;
  productEvent('first_creation', startedAt ? { ms: Date.now() - startedAt } : {});
}

/** record one bounded product event. Unknown names/props are dropped. */
export function productEvent(name: ProductEventName, props: Record<string, unknown> = {}) {
  if (!NAMES.has(name) || typeof window === 'undefined') return;
  const rec: ProductEventRec = { t: Date.now(), name };
  for (const k of Object.keys(props)) {
    if (!KEYS.has(k)) continue;
    const v = props[k];
    if (typeof v === 'string') rec[k] = v.slice(0, 80);
    else if (typeof v === 'number' || typeof v === 'boolean') rec[k] = v;
  }
  const w = window as unknown as {
    __PRODUCT_EVENTS?: ProductEventRec[];
    __IMAGINE_ANALYTICS?: (e: ProductEventRec) => void;
  };
  const r = ring(w);
  r.push(rec);
  if (r.length > RING_MAX) r.shift();
  try { sessionStorage.setItem(STORE, JSON.stringify(r)); } catch { /* full/unavailable — the ring still works */ }
  try { w.__IMAGINE_ANALYTICS?.(rec); } catch { /* host hook never breaks the product */ }
}
