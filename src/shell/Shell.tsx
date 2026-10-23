// SHELL — route dispatch for the Obsidian shell. The legacy app
// stays mounted at /legacy until the new shell reaches parity.

import { lazy, Suspense } from 'react';
import { RouterProvider, Link } from './router';
import { useRoute } from './route';
import { Home } from './Home';
import { Workspace } from './Workspace';
import { Library } from './Library';
import { ShareView } from './ShareView';
import { EmbedView } from './Embed';
import { ToastHost } from './kit';

const LegacyApp = lazy(() => import('../App'));

function Routes() {
  const { route } = useRoute();
  switch (route.name) {
    case 'home': return <Home />;
    case 'play': return <Workspace projectId={route.projectId} />;
    case 'library': return <Library />;
    case 'share': return <ShareView payload={route.payload} />;
    case 'embed': return <EmbedView payload={route.payload} />;
    case 'legacy':
      return (
        <div className="legacy-mount">
          <Link to="/" className="legacy-back btn secondary">← obsidian</Link>
          <Suspense fallback={null}><LegacyApp /></Suspense>
        </div>
      );
  }
}

export function Shell() {
  return (
    <div className="shell">
      <RouterProvider>
        <Routes />
        <ToastHost />
      </RouterProvider>
    </div>
  );
}
