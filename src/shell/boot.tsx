// BOOT — the minimal entry. index.html loads only this: the
// router, the intro gate, and lazy handles on everything else.
// The application chunk loads behind the journey — after the
// handoff, or immediately for any route that isn't the entry.

import { lazy, Suspense, type ReactNode } from 'react';
import { RouterProvider } from './router';
import { useRoute } from './route';
import { introShouldPlay } from './intro-gate';

const Shell = lazy(() => import('./Shell').then((m) => ({ default: m.Shell })));
const DesignPage = lazy(() => import('./DesignPage').then((m) => ({ default: m.DesignPage })));
const PerfOverlay = lazy(() => import('./PerfOverlay').then((m) => ({ default: m.PerfOverlay })));
const LookdevPage = lazy(() => import('./LookdevPage').then((m) => ({ default: m.LookdevPage })));
const JourneyPage = lazy(() => import('./JourneyPage').then((m) => ({ default: m.JourneyPage })));
// the old intro is parked at /intro-legacy — lazy so its code stays
// out of the entry chunk
const Intro = lazy(() => import('./Intro').then((m) => ({ default: m.Intro })));
const PreviewPage = lazy(() => import('./preview/Preview').then((m) => ({ default: m.PreviewPage })));

function LegacyIntroPage() {
  const { navigate } = useRoute();
  return (
    <Suspense fallback={null}>
      <Intro onDone={() => navigate('/')} onEnter={() => void import('./Shell')} />
    </Suspense>
  );
}

function Root() {
  const { route } = useRoute();
  // /perf standalone, or ?perf=1 over any route
  const perf = route.name === 'perf' || /[?&]perf=1(?:&|$)/.test(window.location.search);

  let page: ReactNode = null;
  if (route.name === 'design') {
    page = <Suspense fallback={null}><DesignPage /></Suspense>;
  } else if (route.name === 'lookdev') {
    page = <Suspense fallback={null}><LookdevPage /></Suspense>;
  } else if (route.name === 'journey') {
    page = <Suspense fallback={null}><JourneyPage /></Suspense>;
  } else if (route.name === 'intro-legacy') {
    page = <LegacyIntroPage />;
  } else if (route.name === 'preview') {
    page = <Suspense fallback={null}><PreviewPage /></Suspense>;
  } else if (route.name === 'perf') {
    page = <div className="perf-standalone" />; // the overlay carries the page
  } else if (route.name === 'home' && introShouldPlay()) {
    // the journey owns '/' for fresh visitors — webdriver, a seen
    // flag, or saved work lands on the classic entry instead
    page = <Suspense fallback={null}><JourneyPage /></Suspense>;
  } else {
    page = <Suspense fallback={null}><Shell /></Suspense>;
  }

  return (
    <div className="shell">
      {page}
      {perf && <Suspense fallback={null}><PerfOverlay /></Suspense>}
    </div>
  );
}

export function Boot() {
  return (
    <RouterProvider>
      <Root />
    </RouterProvider>
  );
}
