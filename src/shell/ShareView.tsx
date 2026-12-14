// SHARE VIEW — a compressed world in the URL. Two honest actions:
//   Open  — view a copy in your library (world snapshot as shared)
//   Remix — fork it into your library with lineage credit
//           (original idea id + revision + sharer label, persisted
//           on the idea doc's origin and the world's remix field)

import { useMemo } from 'react';
import { decodeShare } from './share';
import { Link } from './router';
import { useRoute } from './route';
import { Btn, Empty } from './kit';
import { adapter } from '../state/storage';
import { emptyHistory, commit } from '../core/history';
import { cloneWorld } from '../core/world';
import { remixDoc, headOf } from '../idea/apply';
import { TEMPLATES } from '../idea/templates';
import * as Ideas from '../state/ideas';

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

  const remix = () => {
    const w = cloneWorld(data.w);
    let label = data.t || 'shared idea';
    // an idea-bearing share remixes the DOC — the revision graph is the
    // lineage. The forked doc gets a fresh id and an origin pointer
    // back to the source head; the world's pointer follows.
    if (data.d) {
      const newId = `idea-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
      const doc = remixDoc(data.d, newId, data.by);
      if (!Ideas.saveIdea(doc)) { alert('Could not store the remix — local storage may be full'); return; }
      const head = headOf(doc);
      label = head.state.origin?.label ?? TEMPLATES[head.state.template]?.label ?? label;
      w.idea = { ideaId: doc.ideaId, branchId: doc.current, revision: head.revision, stateHash: head.stateHash };
      w.subjectId = `idea-${doc.ideaId}`;
      w.remix = { by: data.by, label, ideaId: data.d.ideaId };
    } else {
      w.remix = { by: data.by, label, ideaId: data.w.idea?.ideaId };
    }
    const h = emptyHistory();
    commit(h, w, `remixed — ${data.t}`, `remix of ${label}`);
    const p = adapter().save(`${data.t} (remix)`, h, w);
    if (p) navigate(`/play/${p.id}`);
  };

  return (
    <div className="home" style={{ alignItems: 'center', justifyContent: 'center', display: 'flex', flexDirection: 'column', gap: 16 }}>
      <Link to="/" className="wordmark" style={{ fontSize: 20 }}>someday<span className="wordmark-dot">.</span></Link>
      <h1 style={{ fontSize: 28, fontWeight: 600, margin: 0 }}>{data.t || 'a shared world'}</h1>
      <p style={{ color: 'var(--fg-1)', maxWidth: 420, textAlign: 'center' }}>
        {data.by ? <><strong>{data.by}</strong> shared this with you — </> : 'Someone shared this with you — '}
        {data.w.objects.length} objects
        {data.w.simulations?.length ? `, ${data.w.simulations.length} recorded runs` : ''}
        {data.d ? `, an editable idea at revision ${headOf(data.d).revision}` : ''}.
      </p>
      <div style={{ display: 'flex', gap: 10 }}>
        <Btn variant="secondary" onClick={open}>Open a copy</Btn>
        <Btn variant="primary" onClick={remix}>Remix into my library{data.by ? ` — credit: ${data.by}` : ''}</Btn>
      </div>
      <p style={{ color: 'var(--fg-2)', maxWidth: 420, textAlign: 'center', fontSize: 12 }}>
        Open keeps the world as shared. Remix forks it — your copy is fully editable
        and keeps a credit link back to the original{data.by ? ` (${data.by})` : ''}.
      </p>
      <Link to="/center" style={{ color: 'var(--fg-2)', fontSize: 13 }}>walk the Center →</Link>
    </div>
  );
}
