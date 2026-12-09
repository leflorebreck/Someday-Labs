// Route plumbing — context, matcher, and the useRoute hook live
// outside router.tsx so that file exports only components.

import { createContext, useContext } from 'react';

export type Route =
  | { name: 'home' }
  | { name: 'play'; projectId?: string }
  | { name: 'library' }
  | { name: 'share'; payload: string }
  | { name: 'delivered'; payload: string }
  | { name: 'embed'; payload: string }
  | { name: 'accuracy' }
  | { name: 'design' }
  | { name: 'perf' }
  | { name: 'legacy' }
  | { name: 'lookdev' }
  | { name: 'journey' };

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
  // /intro — the I2 five-act journey. Unlinked until I3; the old
  // intro still owns '/'. (docs/product/entry.md §11)
  if (path === '/intro') return { name: 'journey' };
  if (path === '/accuracy') return ACCURACY_ROUTE ? { name: 'accuracy' } : { name: 'home' };
  const play = path.match(/^\/play(?:\/([^/?#]+))?\/?$/);
  if (play) return { name: 'play', projectId: play[1] };
  const share = path.match(/^\/s\/([^/?#]+)\/?$/);
  if (share) return { name: 'share', payload: share[1] };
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
