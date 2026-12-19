// ─────────────────────────────────────────────────────────────
// GATHER HOST — the one world across /center, /center/{room},
// /c/{slug}. One canvas, one camera, no page swaps: venue doors
// walk through (scene swap mid-glide), creation doors walk inside
// (the visit layer covers the paused plaza), and history always
// matches where you stand — back returns through the same door.
//
// Cold deep links spawn inside the space: /center/music opens in
// the studio, /c/x inside the creation; leaving glides back to
// the right door or pedestal.
// ─────────────────────────────────────────────────────────────

import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useRoute, type Room } from '../shell/route';
import Culture from './Culture';
import { Center } from './Center';
import { buildInterior, type InteriorSpace } from './interiors';
import { venues } from './venues';
import type { PlazaView } from './view';
import type { PlazaSpot } from './placement';

const VisitView = lazy(() => import('../share/unveil/VisitView').then(m => ({ default: m.VisitView })));

export type GatherRoute = { name: 'center'; room?: Room } | { name: 'visit'; slug: string };

export function GatherHost({ route }: { route: GatherRoute }) {
  const { navigate } = useRoute();
  const viewRef = useRef<PlazaView | null>(null);
  const interior = useRef<InteriorSpace | null>(null);
  const [inside, setInside] = useState<Room | null>(null);
  const [sheet, setSheet] = useState(false);
  const [visitSlug, setVisitSlug] = useState<string | null>(null);
  const insideRef = useRef<Room | null>(null);
  const visitRef = useRef<string | null>(null);
  const suppressSheet = useRef(false);   // walked in — tools stay shut
  insideRef.current = inside;
  visitRef.current = visitSlug;

  const disposeInterior = () => { interior.current?.dispose(); interior.current = null; };

  // walking through a colonnade door — glide to the threshold, swap
  // the scene mid-step, then the route records where you are
  const enterRoom = useCallback(async (room: Room) => {
    const v = viewRef.current;
    if (!v || v.inSpace()) return;
    const venue = venues.find(x => x.room === room);
    if (!venue) return;
    disposeInterior();
    interior.current = buildInterior(room);
    await v.enterVenue(interior.current, { x: venue.x, z: venue.z, yaw: venue.yaw });
    setInside(room);
    suppressSheet.current = true;
    navigate(`/center/${room.toLowerCase()}`);
  }, [navigate]);

  const exitRoom = useCallback(() => {
    const v = viewRef.current;
    if (!v?.inSpace()) return;
    console.log('[gather] exitRoom', insideRef.current);
    v.exitSpace();
    disposeInterior();
    setInside(null);
    setSheet(false);
    navigate('/center');
  }, [navigate]);

  // stepping out of a creation — the plaza unpauses and glides
  // you to its pedestal, so you leave through the same door
  const exitVisit = useCallback((slug: string) => {
    setVisitSlug(null);
    const v = viewRef.current;
    v?.setPaused(false);
    void v?.glideToSpot(slug);
    navigate('/center');
  }, [navigate]);

  // the route IS the world stack — deep links spawn inside, back
  // walks out the same door, forward walks back in
  useEffect(() => {
    const v = viewRef.current;
    if (route.name === 'visit') {
      setVisitSlug(route.slug);
      v?.setPaused(true);
      return;
    }
    if (visitSlug) {
      const slug = visitSlug;
      setVisitSlug(null);
      v?.setPaused(false);
      void v?.glideToSpot(slug);
    }
    const room = route.room;
    if (room === insideRef.current) {
      if (room && !suppressSheet.current) setSheet(true);
      suppressSheet.current = false;
      return;
    }
    if (room) {
      // cold or linked entry — appear inside; the sheet opens because
      // a deep link means you came here for the room
      disposeInterior();
      interior.current = buildInterior(room);
      v?.enterVenueInstant(interior.current);
      setInside(room);
      setSheet(true);
    } else if (insideRef.current) {
      console.log('[gather] route-effect exit', insideRef.current);
      v?.exitSpace();
      disposeInterior();
      setInside(null);
      setSheet(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route]);

  // Esc — close the sheet, then leave the interior, then the
  // plaza's own Esc handles returning to center
  useEffect(() => {
    const kd = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (visitSlug) { exitVisit(visitSlug); return; }
      if (sheet) { setSheet(false); return; }
      if (insideRef.current) exitRoom();
    };
    window.addEventListener('keydown', kd);
    return () => window.removeEventListener('keydown', kd);
  }, [visitSlug, sheet, exitRoom, exitVisit]);

  return <div className={`gather-host${inside ? ' in-space' : ''}`}>
    <Center ctl={{
      onView: v => { viewRef.current = v; },
      onRoom: room => { void enterRoom(room); },
      onEnter: (spot: PlazaSpot) => navigate(`/c/${spot.slug}`),
      onTool: () => setSheet(true),
      onExit: exitRoom,
      // anything layered over the plaza (interior or visit) owns
      // Esc; the plaza never returns-to-center out from under it
      inside: () => !!viewRef.current?.inSpace() || visitRef.current != null,
    }}/>
    {inside && !sheet && <p className="gather-hint">walk to the desk and press E for the tools · Esc steps out</p>}
    {visitSlug && <div className="visit-layer">
      <Suspense fallback={<div className="visit-veil" role="status">Walking inside…</div>}>
        <VisitView slug={visitSlug} embedded
          onExit={() => exitVisit(visitSlug)}/>
      </Suspense>
    </div>}
    {inside && sheet && <div className="culture-sheet" role="dialog" aria-label={`${inside} tools`}>
      <button className="sheet-close" aria-label="Close the tools" onClick={() => setSheet(false)}>×</button>
      <Culture room={inside}/>
    </div>}
  </div>;
}
