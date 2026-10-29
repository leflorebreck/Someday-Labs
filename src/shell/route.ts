// Route plumbing — context, matcher, and the useRoute hook live
// outside router.tsx so that file exports only components.

import { createContext, useContext } from 'react';

export type Route =
  | { name: 'home' }
  | { name: 'play'; projectId?: string }
  | { name: 'library' }
  | { name: 'share'; payload: string }
  | { name: 'embed'; payload: string }
  | { name: 'accuracy' }
  | { name: 'legacy' };

export function matchRoute(path: string): Route {
  if (path === '/' || path === '') return { name: 'home' };
  if (path === '/library') return { name: 'library' };
  if (path === '/legacy') return { name: 'legacy' };
  if (path === '/accuracy') return { name: 'accuracy' };
  const play = path.match(/^\/play(?:\/([^/?#]+))?\/?$/);
  if (play) return { name: 'play', projectId: play[1] };
  const share = path.match(/^\/s\/([^/?#]+)\/?$/);
  if (share) return { name: 'share', payload: share[1] };
  const embed = path.match(/^\/e\/([^/?#]+)\/?$/);
  if (embed) return { name: 'embed', payload: embed[1] };
  return { name: 'home' };
}

export const RouteCtx = createContext<{ route: Route; navigate: (to: string) => void }>({
  route: { name: 'home' }, navigate: () => {},
});

export const useRoute = () => useContext(RouteCtx);
