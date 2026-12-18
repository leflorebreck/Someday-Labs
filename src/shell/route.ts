// Route plumbing — context, matcher, and the useRoute hook live
// outside router.tsx so that file exports only components.

import { createContext, useContext } from 'react';

export const rooms = ['Music', 'Film', 'Story', 'Orchestra'] as const;
export type Room = typeof rooms[number];

export type Route =
  | { name: 'home' }
  | { name: 'play'; projectId?: string }
  | { name: 'library' }
  | { name: 'share'; payload: string }
  | { name: 'visit'; slug: string }
  | { name: 'delivered'; payload: string }
  | { name: 'embed'; payload: string }
  | { name: 'accuracy' }
  | { name: 'design' }
  | { name: 'perf' }
  | { name: 'legacy' }
  | { name: 'lookdev' }
  | { name: 'journey' }
  | { name: 'intro-legacy' }
  | { name: 'center'; room?: Room };

// /accuracy is a dev/QA route — unreachable in production builds unless
// flagged on for a QA build (VITE_IMAGINE_ACCURACY=1 or the global).
const ACCURACY_ROUTE = (() => {
  const env = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
  return env?.DEV === true || env?.VITE_IMAGINE_ACCURACY === '1'
    || (globalThis as { __IMAGINE_ACCURACY?: boolean }).__IMAGINE_ACCURACY === true;
})();

export function matchRoute(path: string): Route {
  if (path === '/' || path === '') return { name: 'home' };
  if (path === '/library') return { name: 'library' };
  if (path === '/design') return { name: 'design' };
  if (path === '/perf') return { name: 'perf' };
  if (path === '/legacy') return { name: 'legacy' };
  // /lookdev is the I1 dev harness — a single authored frame of the
  // Act 3/4 boundary, unlinked from the shipping intro path.
  if (path === '/lookdev') return { name: 'lookdev' };
  // /intro — the five-act journey as an explicit route (probes and
  // direct links). '/' owns it for fresh visitors via the intro gate
  // in boot.tsx; everyone else gets the classic entry (docs/product/entry.md §11).
  if (path === '/intro') return { name: 'journey' };
  // /intro-legacy — the pre-I2 intro, parked. Unlinked from the
  // shipping path; kept for reference captures only.
  if (path === '/intro-legacy') return { name: 'intro-legacy' };
  if (path === '/accuracy') return ACCURACY_ROUTE ? { name: 'accuracy' } : { name: 'home' };
  // /center — the one-world plaza. Reachable directly; replaces
  // nothing — every existing route keeps its behavior.
  if (path === '/center') return { name: 'center' };
  const room = rooms.find(r => path === `/center/${r.toLowerCase()}`);
  if (room) return { name: 'center', room };
  const play = path.match(/^\/play(?:\/([^/?#]+))?\/?$/);
  if (play) return { name: 'play', projectId: play[1] };
  const share = path.match(/^\/s\/([^/?#]+)\/?$/);
  if (share) return { name: 'share', payload: share[1] };
  // /c/{slug} — a published creation's permanent address; the
  // #p= fragment (not in the path) carries the offline payload
  const visit = path.match(/^\/c\/([^/?#]+)\/?$/);
  if (visit) return { name: 'visit', slug: visit[1] };
  const delivered = path.match(/^\/d\/([^/?#]+)\/?$/);
  if (delivered) return { name: 'delivered', payload: delivered[1] };
  const embed = path.match(/^\/e\/([^/?#]+)\/?$/);
  if (embed) return { name: 'embed', payload: embed[1] };
  return { name: 'home' };
}

export const RouteCtx = createContext<{ route: Route; navigate: (to: string) => void }>({
  route: { name: 'home' }, navigate: () => {},
});

export const useRoute = () => useContext(RouteCtx);
