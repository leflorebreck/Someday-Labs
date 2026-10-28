// SHARE VIEW — a compressed world in the URL. Read-only copy on
// arrival; "Open a copy" remixes it into the visitor's library.

import { useMemo } from 'react';
import { decodeShare } from './share';
import { Link } from './router';
import { useRoute } from './route';
import { Btn, Empty } from './kit';
import { adapter } from '../state/storage';
import { emptyHistory, commit } from '../core/history';

export function ShareView({ payload }: { payload: string }) {
  const { navigate } = useRoute();
  const data = useMemo(() => decodeShare(payload), [payload]);

  if (!data) {
    return (
      <div className="home" style={{ alignItems: 'center', justifyContent: 'center', display: 'flex' }}>
        <Empty title="That link didn't survive the trip"
          hint="It may be truncated — ask for a fresh link or the exported file."
          action={<Btn variant="primary" onClick={() => navigate('/')}>Back to Someday</Btn>} />
      </div>
    );
  }

  const open = () => {
    const h = emptyHistory();
    commit(h, data.w, `shared — ${data.t}`, data.t);
    const p = adapter().save(data.t, h, data.w);
    if (p) navigate(`/play/${p.id}`);
  };

  return (
    <div className="home" style={{ alignItems: 'center', justifyContent: 'center', display: 'flex', flexDirection: 'column', gap: 16 }}>
      <Link to="/" className="wordmark" style={{ fontSize: 20 }}>someday<span className="wordmark-dot">.</span></Link>
      <h1 style={{ fontSize: 28, fontWeight: 600, margin: 0 }}>{data.t || 'a shared world'}</h1>
      <p style={{ color: 'var(--fg-1)', maxWidth: 420, textAlign: 'center' }}>
        Someone shared this world with you — {data.w.objects.length} objects
        {data.w.simulations?.length ? `, ${data.w.simulations.length} recorded runs` : ''}.
        Opening it saves a copy to your library.
      </p>
      <Btn variant="primary" onClick={open}>Open a copy</Btn>
    </div>
  );
}
