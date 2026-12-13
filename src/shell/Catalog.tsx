// STARTING POINTS — the catalog that used to own the home page.
// It lives in YOURS now: every card still runs the real pipeline
// (a prompt or preset → /play), nothing here is decorative.

import { useState } from 'react';
import { useRoute } from './route';
import { WORLD_PRESETS } from '../world/presets';
import { STARTING_POINTS, STARTING_POINT_DOMAINS } from '../data/starting-points';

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

export function CatalogLanes() {
  const { navigate } = useRoute();
  const [domain, setDomain] = useState<string | null>(null);
  const go = (idea: string) => navigate(`/play?idea=${encodeURIComponent(idea)}`);
  const goWorld = (presetId: string) => navigate(`/play?world=${presetId}`);

  return (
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
      </div>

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
  );
}
