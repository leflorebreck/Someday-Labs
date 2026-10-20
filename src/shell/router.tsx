// Tiny History-API router — five routes don't justify a framework.
// navigate() pushes; <Link> intercepts same-origin clicks; popstate
// restores. Unknown paths fall back home.

import { useEffect, useState, type ReactNode, type MouseEvent } from 'react';
import { matchRoute, RouteCtx, useRoute, type Route } from './route';

export type { Route };

export function RouterProvider({ children }: { children: ReactNode }) {
  const [route, setRoute] = useState<Route>(() => matchRoute(window.location.pathname));
  useEffect(() => {
    const onPop = () => setRoute(matchRoute(window.location.pathname));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const navigate = (to: string) => {
    if (to === window.location.pathname + window.location.search) return;
    window.history.pushState(null, '', to);
    setRoute(matchRoute(to.split(/[?#]/)[0])); // routes match on pathname only
  };
  return <RouteCtx.Provider value={{ route, navigate }}>{children}</RouteCtx.Provider>;
}

export function Link({ to, children, className, onClick, ...rest }:
  { to: string; children: ReactNode; className?: string; onClick?: () => void } & Record<string, unknown>) {
  const { navigate } = useRoute();
  const go = (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // native new-tab etc.
    e.preventDefault(); onClick?.(); navigate(to);
  };
  return <a href={to} className={className} onClick={go} {...rest}>{children}</a>;
}
