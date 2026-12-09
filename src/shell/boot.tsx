// BOOT — the minimal entry. index.html loads only this: the
// router, the intro threshold, and lazy handles on everything
// else. The application chunk loads behind the threshold — after
// Enter, or immediately for any route that isn't the intro.

import { lazy, Suspense, useState, type ReactNode } from 'react';
import { RouterProvider } from './router';
import { useRoute } from './route';
import { Intro } from './Intro';
import { introShouldPlay } from './intro-gate';

const Shell = lazy(() => import('./Shell').then((m) => ({ default: m.Shell })));
const DesignPage = lazy(() => import('./DesignPage').then((m) => ({ default: m.DesignPage })));
const PerfOverlay = lazy(() => import('./PerfOverlay').then((m) => ({ default: m.PerfOverlay })));
const LookdevPage = lazy(() => import('./LookdevPage').then((m) => ({ default: m.LookdevPage })));
const JourneyPage = lazy(() => import('./JourneyPage').then((m) => ({ default: m.JourneyPage })));

function Root() {
  const { route } = useRoute();
  const [introDone, setIntroDone] = useState(() => !introShouldPlay());
  // /perf standalone, or ?perf=1 over any route
  const perf = route.name === 'perf' || /[?&]perf=1(?:&|$)/.test(window.location.search);

  let page: ReactNode = null;
  if (route.name === 'design') {
    page = <Suspense fallback={null}><DesignPage /></Suspense>;
  } else if (route.name === 'lookdev') {
    page = <Suspense fallback={null}><LookdevPage /></Suspense>;
  } else if (route.name === 'journey') {
    page = <Suspense fallback={null}><JourneyPage /></Suspense>;
  } else if (route.name === 'perf') {
    page = <div className="perf-standalone" />; // the overlay carries the page
  } else if (route.name === 'home' && !introDone) {
    // the intro owns `/` for fresh sessions — Enter prefetches the
    // app chunk behind the flythrough
    page = <Intro onDone={() => setIntroDone(true)} onEnter={() => void import('./Shell')} />;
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
