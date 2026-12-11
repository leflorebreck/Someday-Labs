// YOUR SPACES — screen 4. A quiet hall of arched doorways: a
// private space, a shared one with someone inside, an
// organization, and room to begin a new one.

import type { CSSProperties } from 'react';

export function SpacesScreen({ go }: { go: (i: number) => void }) {
  return (
    <section className="pv-screen pv-spaces">
      <header className="pv-title">
        <h1>Your spaces</h1>
        <p>the rooms you keep</p>
      </header>

      <div className="pv-hall">
        <button className="pv-arch pv-arch-ivory" style={{ '--d': 0 } as CSSProperties}>
          <span className="pv-arch-room" />
          <span className="pv-arch-name">Mine</span>
          <span className="pv-arch-sub">only you</span>
        </button>

        <button className="pv-arch pv-arch-warm" style={{ '--d': 1 } as CSSProperties} onClick={() => go(1)}>
          <span className="pv-arch-room" />
          <span className="pv-arch-name">The Cabin</span>
          <span className="pv-arch-sub"><i className="pv-presence" />Mom is inside</span>
        </button>

        <button className="pv-arch pv-arch-cool" style={{ '--d': 2 } as CSSProperties}>
          <span className="pv-arch-room" />
          <span className="pv-arch-name">Atelier North</span>
          <span className="pv-arch-sub">an organization</span>
        </button>

        <button className="pv-arch pv-arch-new" style={{ '--d': 3 } as CSSProperties}>
          <span className="pv-arch-plus">+</span>
          <span className="pv-arch-name">New space</span>
        </button>
      </div>
    </section>
  );
}
