// PREVIEW — the /preview route. Four Someday screens on a single
// axis; arrow keys, the edge dots, and each screen's own actions
// move between them. Mock data only — no engine, no backend.

import { useCallback, useEffect, useState } from 'react';
import './preview.css';
import { CenterScreen } from './Center';
import { CabinScreen } from './Cabin';
import { UnveilScreen } from './Unveil';
import { SpacesScreen } from './Spaces';

const NAMES = ['The Center', 'The Cabin', 'The unveiling', 'Your spaces'];

export function PreviewPage() {
  const [i, setI] = useState(0);
  const go = useCallback((n: number) =>
    setI(((n % NAMES.length) + NAMES.length) % NAMES.length), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); setI((v) => (v + 1) % NAMES.length); }
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); setI((v) => (v + NAMES.length - 1) % NAMES.length); }
      else if (/^[1-4]$/.test(e.key)) setI(+e.key - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="pv-root">
      <span className="pv-mark">Someday</span>

      {i === 0 && <CenterScreen go={go} />}
      {i === 1 && <CabinScreen go={go} />}
      {i === 2 && <UnveilScreen />}
      {i === 3 && <SpacesScreen go={go} />}

      <nav className="pv-dots" aria-label="Preview screens">
        {NAMES.map((n, k) => (
          <button
            key={n}
            className={k === i ? 'on' : ''}
            aria-label={n}
            aria-current={k === i}
            onClick={() => go(k)}
          />
        ))}
      </nav>
    </div>
  );
}
