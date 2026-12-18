// SHELL — route dispatch for the Someday shell. Loads as its own
// chunk: boot.tsx keeps it behind the intro threshold so the
// entry stays under the 200 KB initial budget. The legacy app
// stays mounted at /legacy until the new shell reaches parity.

import { lazy, Suspense } from 'react';
import { useRoute } from './route';
import { Link } from './router';
import { ToastHost } from './kit';
import './studio.css';

const Workspace = lazy(() => import('./Workspace').then((m) => ({ default: m.Workspace })));
const Library = lazy(() => import('./Library').then((m) => ({ default: m.Library })));
const ShareView = lazy(() => import('./ShareView').then((m) => ({ default: m.ShareView })));
const VisitView = lazy(() => import('../share/unveil/VisitView').then((m) => ({ default: m.VisitView })));
const DeliveredView = lazy(() => import('./DeliveredView').then((m) => ({ default: m.DeliveredView })));
const EmbedView = lazy(() => import('./Embed').then((m) => ({ default: m.EmbedView })));
const LegacyApp = lazy(() => import('../App'));
const AccuracyPage = lazy(() => import('./Accuracy').then((m) => ({ default: m.Accuracy })));
const Center = lazy(() => import('../plaza/Center').then((m) => ({ default: m.Center })));
const Culture = lazy(() => import('../plaza/Culture'));

function Routes() {
  const { route } = useRoute();
  switch (route.name) {
    // '/' opens straight into the canvas — the gallery retired into
    // YOURS; the intro's doorway hands its prompt to this same stage
    case 'home':
    case 'play':
      return <Suspense fallback={<div className="studio-loading" role="status">Opening your canvas...</div>}>
        <Workspace key={location.pathname + location.search} projectId={route.name === 'play' ? route.projectId : undefined} />
      </Suspense>;
    case 'library':
      return <Suspense fallback={null}><Library /></Suspense>;
    case 'share':
      return <Suspense fallback={null}><ShareView payload={route.payload} /></Suspense>;
    case 'visit':
      return <Suspense fallback={null}><VisitView key={route.slug} slug={route.slug} /></Suspense>;
    case 'delivered':
      return <Suspense fallback={null}><DeliveredView payload={route.payload} /></Suspense>;
    case 'embed':
      return <Suspense fallback={null}><EmbedView payload={route.payload} /></Suspense>;
    case 'accuracy':
      return <Suspense fallback={null}><AccuracyPage /></Suspense>;
    case 'center':
      if (route.room) return <Suspense fallback={<div role="status" className="studio-loading">Opening {route.room}...</div>}>
        <Culture room={route.room} />
      </Suspense>;
      return <Suspense fallback={null}><Center /></Suspense>;
    case 'design': case 'perf': return null; // owned by boot.tsx
    case 'journey': case 'intro-legacy': return null; // owned by boot.tsx
    case 'legacy':
      return (
        <div className="legacy-mount">
          <Link to="/" className="legacy-back btn secondary">← home</Link>
          <Suspense fallback={null}><LegacyApp /></Suspense>
        </div>
      );
  }
}

export function Shell() {
  return (
    <>
      <Routes />
      <ToastHost />
    </>
  );
}
