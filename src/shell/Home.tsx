// SOMEDAY — "Make it real." The entry door: one prompt, real
// starting points, your own saved work one click away. Every
// prompt and card below runs the actual pipeline — nothing here
// is decorative.

import { useEffect, useRef, useState } from 'react';
import { Link } from './router';
import { useRoute } from './route';
import { WORLD_PRESETS } from '../world/presets';
import { listProjects, projectToHistory, saveProject } from '../state/projects';
import { STARTING_POINTS, STARTING_POINT_DOMAINS } from '../data/starting-points';
import { toast } from './toast';
import { AppDock } from './AppDock';
import { routeUniversal } from './input';

const PROMPTS = [
  'a coastal mountain valley at golden hour',
  'a floating archipelago above the clouds',
  'a desert canyon country at dusk',
  'a glacial alpine lake in early summer',
  'a rainy port town under neon',
];

// a typed "surprise me" on an empty world lands as an alternates
// no-op — pick a real world seed instead
const surpriseWorld = () => WORLD_PRESETS[Math.floor(Math.random() * WORLD_PRESETS.length)].id;

// curated lanes — every card is a real starting point: the prompt
// or preset runs the actual pipeline, nothing is a mock
const MACHINES = [
  { label: 'Tower Topple', idea: 'build me a block tower I can knock down', note: 'find the push that does it' },
  { label: 'Ball-to-Basket', idea: 'a machine that launches a ball into a basket', note: 'dial the shot in' },
  { label: 'Marble Run', idea: 'a marble run', note: 'playable physics' },
  { label: 'Rocket Lab', idea: 'a reusable two-stage rocket designed to reach 30 km', note: 'staged flight' },
];

const PRODUCTS = [
  { label: 'Sparkling Water', idea: 'a premium sparkling water brand', note: 'label, cap, counter, photo' },
  { label: 'MX-5, real specs', idea: 'a 2024 Mazda MX-5 to real specs', note: 'grounded — retrieved data' },
  { label: 'Dining Chair', idea: 'a wooden dining chair', note: 'tilt it, tip it, compare' },
  { label: 'Rally Car', idea: 'a rally car', note: 'lap it, tune it' },
];

const PLACES = [
  { label: 'Cliffside Museum', idea: 'a cliffside museum at golden hour', note: 'interior + grounds' },
  { label: 'A City Block', idea: 'ground the city block at 1 Infinite Loop', note: 'real OSM footprints' },
  { label: 'Corner Café', idea: 'a small café with a marble bar and a round table', note: 'walk in' },
  { label: 'Night Market', idea: 'a rainy port town under neon', note: 'weather + light' },
];

export function Home() {
  const { navigate } = useRoute();
  const [text, setText] = useState('');
  const [ph, setPh] = useState(0);
  const [domain, setDomain] = useState<string | null>(null);
  const [worlds] = useState(() => listProjects().sort((a, b) => b.updatedAt - a.updatedAt));
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    timer.current = setInterval(() => setPh((p) => (p + 1) % PROMPTS.length), 3400);
    return () => { if (timer.current) clearInterval(timer.current); };
  }, []);

  const go = (idea: string) => navigate(`/play?idea=${encodeURIComponent(idea)}`);
  const goWorld = (presetId: string) => navigate(`/play?world=${presetId}`);
  const last = worlds[0]; // most recently touched — the one-click continue

  return (
    <div className="home gallery someday-entry">
      <Link to="/" className="wordmark home-brand" aria-label="Someday">someday<span className="wordmark-dot">.</span></Link>
      <div className="home-links">
        <Link to="/center" className="home-legacy">the Center</Link>
        <Link to="/library" className="home-legacy">library</Link>
        <Link to="/legacy" className="home-legacy">classic view →</Link>
      </div>
      <div className="home-center">
        <div className="home-kicker">an imagination engine</div>
        <h1 className="home-h">Make it <em>real.</em></h1>
        <p className="home-sub">Describe an idea. Watch it form. Step inside it. Change it with your hands.</p>
        <form className="home-cmd" onSubmit={(e) => { e.preventDefault(); if (text.trim()) go(text.trim()); }}>
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder={PROMPTS[ph]} aria-label="Describe what you want to make" autoFocus />
          <button type="submit" className="btn primary">Start creating</button>
        </form>
        <div className="home-chips">
          {PROMPTS.slice(0, 4).map((p) => <button key={p} className="chip actionable" onClick={() => go(p)}>{p}</button>)}
          <button className="chip actionable spark" onClick={() => goWorld(surpriseWorld())}>Surprise me</button>
        </div>
        {last && (
          <button className="continue" onClick={() => navigate(`/play/${last.id}`)}>
            {last.frame ? <img src={last.frame} alt="" /> : <span className="continue-glyph">◈</span>}
            <span className="continue-text"><small>continue where you left off</small><strong>{last.name}</strong></span>
            <span className="continue-go">→</span>
          </button>
        )}
      </div>

      <div className="home-lanes">
        <h2 className="lane-title">Other worlds</h2>
        <div className="card-grid">
          <button className="card world-card home-space-card" onClick={() => navigate('/play?home=1')}>
            <div className="thumb world-thumb t-home"><span>◉</span></div>
            <strong>Your space</strong>
            <small>a quiet home — portals appear here for every world you save</small>
          </button>
          {WORLD_PRESETS.map((p) => (
            <button key={p.id} className="card world-card" onClick={() => goWorld(p.id)}>
              <div className={`thumb world-thumb t-${p.id}`}><span>◈</span></div>
              <strong>{p.label}</strong>
              <small>{p.note}</small>
            </button>
          ))}
        </div>

        {worlds.length > 0 && <>
          <h2 className="lane-title">Your worlds</h2>
          <div className="card-grid">
            {worlds.slice(0, 8).map((p) => (
              <div key={p.id} className="card saved-card">
                <button className="saved-open" onClick={() => navigate(`/play/${p.id}`)}>
                  <div className="thumb">
                    {p.frame ? <img src={p.frame} alt="" /> : <span>{p.world.generation ? '◈' : '◇'}</span>}
                  </div>
                  <strong>{p.name}</strong>
                  <small>{p.world.generation ? p.world.generation.spec?.setting ?? 'a world' : 'an object scene'}</small>
                </button>
                <button className="saved-branch" aria-label={`Branch ${p.name} into a copy`}
                  onClick={() => {
                    const copy = saveProject(`${p.name} — branch`, projectToHistory(p), p.world);
                    if (copy) { toast(`Branched “${p.name}”`); navigate(`/play/${copy.id}`); }
                    else toast('Could not branch — storage may be full', { tone: 'warn' });
                  }}>⑂ branch</button>
              </div>
            ))}
          </div>
        </>}

        <h2 className="lane-title">Impossible machines</h2>
        <div className="card-grid">
          {MACHINES.map((c) => (
            <button key={c.label} className="card" onClick={() => go(c.idea)}>
              <div className="thumb"><span>✦</span></div>
              <strong>{c.label}</strong>
              <small>{c.note}</small>
            </button>
          ))}
        </div>

        <h2 className="lane-title">Product concepts</h2>
        <div className="card-grid">
          {PRODUCTS.map((c) => (
            <button key={c.label} className="card" onClick={() => go(c.idea)}>
              <div className="thumb"><span>◆</span></div>
              <strong>{c.label}</strong>
              <small>{c.note}</small>
            </button>
          ))}
        </div>

        <h2 className="lane-title">Future architecture</h2>
        <div className="card-grid">
          {PLACES.map((c) => (
            <button key={c.label} className="card" onClick={() => go(c.idea)}>
              <div className="thumb"><span>◈</span></div>
              <strong>{c.label}</strong>
              <small>{c.note}</small>
            </button>
          ))}
          <button className="card" onClick={() => navigate('/library')}>
            <div className="thumb"><span>▤</span></div>
            <strong>Library</strong>
            <small>everything you have saved</small>
          </button>
        </div>

        {/* a hundred real starting points — every prompt runs the
            actual pipeline (templates, catalog, construct, reach) */}
        <h2 className="lane-title">A hundred starting points</h2>
        <div className="home-chips" role="group" aria-label="Filter by kind">
          <button className={`chip actionable ${domain === null ? 'spark' : ''}`} onClick={() => setDomain(null)}>all</button>
          {STARTING_POINT_DOMAINS.map((d) => (
            <button key={d} className={`chip actionable ${domain === d ? 'spark' : ''}`} onClick={() => setDomain((cur) => cur === d ? null : d)}>{d}</button>
          ))}
        </div>
        <div className="card-grid">
          {STARTING_POINTS.filter((s) => !domain || s.domains.includes(domain)).map((s) => (
            <button key={s.id} className="card" onClick={() => go(s.prompt)}>
              <div className="thumb"><span>◈</span></div>
              <strong>{s.label}</strong>
              <small>{s.domains.join(' · ')}</small>
            </button>
          ))}
        </div>
      </div>

      {/* the one dock — three spaces, one input. Here a bare
          utterance is always an idea: home's whole job is making. */}
      <AppDock space="create" label="Someday spaces"
        onSubmit={(t) => {
          const a = routeUniversal(t);
          if (a.kind === 'space') navigate(a.to);
          else go(a.kind === 'build' ? a.idea : t);
        }} />
    </div>
  );
}
