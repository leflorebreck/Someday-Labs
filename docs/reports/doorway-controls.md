# Interaction ledger | 2977054

Source sites, not rendered counts. Repeated controls have one entry per template; conditions and dynamic names stay in source form. Includes component primitives, event surfaces, keyboard listeners and diagnostic examples. Not a browser pass. See doorway-audit.md for destinations.

## src/App.tsx (111)

```text
25  img onLoad={(e) => e.currentTarget.classList.add('on')}
75  div aria-label="Imagination view — drag to look around" {poster && <img className="spatial-poster" src={poster} alt="" draggable={false} />}{ onPointerDown={(e) => { downAt.current = { x: e.clientX, y: e.clientY }; d onPointerMove={(e) => { const d = downAt.current; if (!d || !(e.buttons & onPointerUp={(e) => { const d = downAt.current; downAt.current = null; con onPointerLeave={() => { viewRef.current?.cancelDrag(); dragRef.current = null; setDragLabe
161  canvas 
165  button {world.environment.location === 'Engineering laboratory' ? 'Show launch pad' : 'Inspe onPointerDown={(e) => e.stopPropagation()} onClick={() => { const location = world.environment.location === 'Engineering la
181  button step inside onPointerDown={(e) => e.stopPropagation()} onClick={() => { if (viewRef.current?.enterWalkthrough(() => setWalking(false))) setWalkin
187  button step out onPointerDown={(e) => e.stopPropagation()} onClick={() => viewRef.current?.leaveWalkthrough()}
192  button return to the design onClick={() => { setPoseBlock(false); onReturnToDesign(); }}
215  button type="button" aria-label={state === 'listening' ? 'Stop listening' : supported ? 'Speak your thought' : 'Type your thought'} aria-pressed={state === 'listening'} onClick={onClick}
230  div onClick={onClose}
231  div role="dialog" aria-modal="true" aria-label={title} {children} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } 
240  button aria-label={`Close ${title}`} Close onClick={onClose}
250  button aria-pressed={b.active} {b.label} onClick={() => onPick(b.headId)}
253  button aria-current={v.active ? 'step' : undefined} onClick={() => onPick(v.id)}
262  button Stay with this onClick={onClose}
264  button aria-label={`Explore ${n.label}`} {n.frame && n.frameKind === 'final' ? <img src={n.frame} alt={n.label} /> : <div clas onClick={() => onPick(n.id)}
282  button Back to imagining onClick={onClose}
287  button {o.label} onClick={() => onDecide(o.label, question.id)}
288  form onSubmit={(e) => { e.preventDefault(); const answer = String(new FormData(e.currentTarget)
289  input aria-label="Your decision" placeholder="Or say it your way…" 
289  button type="submit" Continue
292  button Prepare a first draft onClick={() => onRun(ready.description)}
295  summary {dev.outputs.length ? `${dev.outputs.length} drafts · the way forward` : 'The rest ca
296  button {d.question} onClick={() => setChoice(d.id)}
297  button Draft now: {ready.description} onClick={() => onRun(ready.description)}
300  summary {o.description.split('\n')[0]}
358  window.addEventListener('pointermove', wake)
359  window.addEventListener('pointerdown', wake)
360  window.addEventListener('keydown', onKey)
407  main {snap.channel === 'spatial' ? <SpatialStage world={w} poster={hasImage || snap. onDragOver={(e) => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); }} onDrop={(e) => { const f = e.dataTransfer?.files?.[0]; if (f) { e.preventDefault(); photoT
410  input type="file" aria-hidden="true" onChange={(e) => { photoTwin(e.target.files?.[0]); e.target.value = ''; }}
413  SpatialStage onReturnToDesign={() => engine.stopSim()} onSelect={(id) => engine.selectEntity(id)} onGesture={(intents, label) => engine.gesture(intents, label)} onIdeaDrag={(end) => engine.gestureIdeaDrag(end)} onIdeaLabel={(g, d) => engine.ideaDragLabel(g.id, g.kind, d.dx, d.dz, d.factor)}
419  button Return to a thought onClick={() => setSurface('library')}
420  button aria-label="Who's here" {snap.presence.length ? <>{snap.me.name} + {snap.presence.length}</> : snap.me.name} onClick={() => setSurface('together')}
429  button aria-label={`Change ${o.name}`} {[...o.descriptors, o.name].join(' ')}{o.location ? `, ${o.location}` : ''} onClick={() => changeEntity(o.name)}
431  div role="status" {snap.materializing ? 'The view is taking form.' : snap.frameKind === 'sketch' ? <>A 
431  button Try the view again onClick={() => engine.retryImage()}
431  button Try the view again onClick={() => engine.retryImage()}
435  div role="status" {hasImage ? 'Your current view' : snap.frameKind === 'sketch' ? 'A rough sketch — the
436  div role="status" 
437  div role="status" {snap.transcript || snap.hint || status}
440  form {empty && <label htmlFor="thought-input" className="invitation-label">A place to begi onSubmit={(e) => { e.preventDefault(); submit(); }}
443  textarea aria-label="Your thought" placeholder={empty ? 'Imagine…' : 'Change something…'} onChange={(e) => setDraft(e.target.value)} onFocus={() => setTyping(true)} onBlur={() => setTyping(false)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { 
446  Orb onClick={() => snap.micSupported ? engine.toggleMic() : inputRef.current?.focus()}
447  button type="button" aria-label="Twin a photo — drop or pick an image" title="Twin a photo — drop an image anywhere, or pick one" ◈ onClick={() => photoRef.current?.click()}
449  button type="submit" aria-label="Express thought" ↗
459  button type="button" {label} onClick={() => express(utterance)}
461  button type="button" surprise me onClick={() => { const pick = ['build me a marble run', 'a reusable two-stage ro
469  button Earlier onClick={() => setSurface('memory')}
470  button aria-label="About this thought" {w.subject ?? 'This thought'} onClick={() => setSurface('thought')}
471  button Capture onClick={() => engine.capture()}
472  button {snap.presence.length ? 'Together' : 'Share'} onClick={() => { if (!snap.collab) engine.shareSpace(); setSurface('together'); }}
476  summary Captures · {snap.captures.length}
477  div role="list" {snap.captures.map((c) => ( <button key={c.id} role="listitem" className={`
479  button role="listitem" title={c.status === 'ready' || c.status === 'ready_with_warning' ? 'Open capture' : (c.status === 'pending' ? 'Rendering…' : 'Capture unavailable')} {c.url ? <img src={c.url} alt={`Capture of revision ${c.revision}`} /> : <span classN onClick={() => c.url && window.open(c.url, '_blank', 'noopener')}
489  Alternates onPick={(id) => engine.chooseAlternate(id)} onClose={() => engine.dismissAlternates()}
490  DevPanel onClose={() => engine.dismissDevelopment()} onRun={(m) => engine.runAction(m)} onDecide={(v, id) => engine.decide(v, id)}
491  SimCard onClose={() => engine.dismissSimulation()}
494  Sheet title="Earlier" onClose={() => setSurface(null)}
496  button {I.undo}Undo onClick={() => engine.undo()}
496  button {I.redo}Redo onClick={() => engine.redo()}
497  Rail onPick={(id) => { engine.restoreVersion(id); setSurface(null); }}
499  Sheet title={w.subject ?? 'This thought'} {w.objects.length > 0 && <div className="entity-words"><p className="eyebrow">Somethi onClose={() => setSurface(null)}
502  button A closer look onClick={() => express('zoom in')}
503  button Inside onClick={() => express('show me the interior')}
504  button Outside onClick={() => express('show me the same concept from the street')}
505  button Other possibilities onClick={() => express('give me three directions')}
506  button Make it real onClick={() => express('make it real')}
508  button {o.name} onClick={() => changeEntity(o.name)}
509  button Remember this onClick={() => { engine.saveCurrent(w.subject ?? undefined); setSurface(null); }}
510  button Remembered thoughts onClick={() => setSurface('library')}
511  button Keep the view onClick={() => { const a = document.createElement('a'); a.href = engine.exportFrame()!; a.
514  Sheet title="Thoughts to return to" {snap.projects.length ? <div className="remembered">{snap.projects.map((p) => <button onClose={() => setSurface(null)}
515  button onClick={() => { engine.resumeProject(p.id); setSurface(null); }}
517  TogetherSheet onClose={() => setSurface(null)} onShare={share} onInvite={() => engine.shareSpace()} onLeave={() => { engine.leaveSpace(); setSurface(null); }} onRename={(n) => engine.renameMe(n)}
539  Sheet title="Together" {subject && <p className="share-thought">{subject}</p>}{snap.collabSupported ? (snap. onClose={onClose}
543  button {naming ? 'done' : 'rename'} onClick={() => setNaming(!naming)}
544  form onSubmit={(e) => { e.preventDefault(); const v = String(new FormData(e.currentTarget).get(
545  input placeholder="Your name" 
554  input onFocus={(e) => e.currentTarget.select()}
555  button {copied ? 'Copied' : 'Copy the link ↗'} onClick={copy}
556  button Come look at this with me ↗ onClick={invite}
565  button A written copy instead onClick={onShare}
566  button Leave the space onClick={onLeave}
632  input onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} onBlur={(e) => commit(e.target.value)}
682  button title={r.opt ? `${r.opt.accepted ? 'accepted' : 'rejected'} — ${r.opt.reason}` : 'Replay this run'} Run {String(i + 1).padStart(2, '0')}{r.opt && <em className={r.opt.accepted ? 'opt-ac onClick={() => engine?.viewSim(r.id)}
690  button title="Compare the last two recorded runs — A plays, B ghosts" ⇄ compare onClick={() => onCompare()}
692  div role="note" stale — the design changed since this run
693  button re-run onClick={() => engine?.type('run the simulation')}
731  MiniChart label={s.label} onSeek={engine ? (tt) => { if (!mine) engine.playSim(sim.id); engine.pauseSim(); engine.se
793  ParamEdit onEdit={(_l, text) => engine.type(text)}
795  button {playing ? 'Pause' : t > 0 && t < dur ? 'Resume' : 'Play trajectory'} onClick={() => playing ? engine.pauseSim() : engine.playSim(sim.id)}
796  input type="range" aria-label="Simulation time" onChange={(e) => { if (!mine) engine.playSim(sim.id); engine.pauseSim(); engine.seekSim(+e
799  select aria-label="Playback speed" {[0.25, 0.5, 1, 2, 4, 8].map((x) => <option key={x} value={x}>{x}×</option>)} onChange={(e) => { if (!mine) engine.playSim(sim.id); engine.pauseSim(); engine.setSimSpee
802  button {k} onClick={() => { if (!mine) engine.playSim(sim.id); engine.pauseSim(); engine.seekSimEvent
803  button Run again onClick={() => engine.type('run the simulation')}
804  button Settle onClick={() => engine.stopSim()}
841  svg role="img" aria-label={`${label} over time`} {target !== undefined && <line x1={X(0)} x2={X(dur)} y1={Y(target)} y2={Y(target)} cl onPointerMove={(e) => { const tt = tOf(e); setHover(tt); if (scrubbing && onSeek) onSeek(t onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setScrubbing(true) onPointerUp={() => setScrubbing(false)} onPointerLeave={() => { setHover(null); setScrubbing(false); }}
881  button close onClick={() => engine?.stopCompare()}
884  button title="View run A — plays on the shared clock" {a.name} onClick={() => engine?.viewSim(a.id)}
888  button title="View run B — renders as the translucent ghost at the same time" {b.name} onClick={() => engine?.viewSim(b.id)}
894  OverlayChart onSeek={engine ? (tt) => { if (pb?.runId !== a.id) engine.playSim(a.id); engine.pauseSim()
909  button keep A onClick={() => engine?.restoreRun(aIdx)}
910  button keep B — the second version onClick={() => engine?.restoreRun(bIdx)}
949  svg role="img" aria-label="Both trajectories on shared axes" {tgt > 0 && <line x1={X(0)} x2={X(dur)} y1={Y(tgt)} y2={Y(tgt)} className="chart-targ onPointerMove={(e) => { const tt = tOf(e); setHover(tt); if (scrubbing && onSeek) onSeek(t onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setScrubbing(true) onPointerUp={() => setScrubbing(false)} onPointerLeave={() => { setHover(null); setScrubbing(false); }}
980  button re-run onClick={() => engine?.type('run the simulation')}
981  button Set aside onClick={onClose}
983  FlightPanel onCompare={engine ? () => engine.compareRuns() : undefined}
1009  summary model inputs & limits{sim.modelVersion !== undefined ? ` · ${sim.model} v${sim.modelV
1042  div role="list" {cands.map((r) => <button key={r.id} role="listitem" className={`opt-cand ${r
1043  button role="listitem" title={r.opt!.reason} {r.opt!.accepted ? '✓' : '✗'}{r.name} onClick={() => engine?.viewSim(r.id)}
1051  button Use this design onClick={() => engine.type('restore the best')}
```

## src/core/operations.ts (14)

```text
13  'create'
13  'modify'
13  'inspect'
13  'explain'
13  'compare'
13  'duplicate'
14  'delete'
14  'move'
14  'resize'
14  'replace'
14  'reinterpret'
14  'branch'
15  'simulate'
15  'export'
```

## src/core/types.ts (105)

```text
489  { type: 'set-grounding'
490  { type: 'build-grounded' }
491  { type: 'imagine'
492  { type: 'describe'
493  { type: 'refine'
494  { type: 'set-location'
495  { type: 'set-time'
496  { type: 'set-weather'
497  { type: 'set-atmosphere'
498  { type: 'set-backdrop'
499  { type: 'set-interior'
500  { type: 'set-era'
501  { type: 'add-object'
502  { type: 'remove-object'
503  { type: 'position-metric'
504  { type: 'dimension-metric'
505  { type: 'add-character'
506  { type: 'add-people'
507  { type: 'set-lighting'
508  { type: 'set-scale'
509  { type: 'set-shot'
510  { type: 'zoom'
511  { type: 'restyle'
512  { type: 'replace'
513  { type: 'replace-object'
514  { type: 'reinterpret' }
515  { type: 'narrate'
516  { type: 'scenario'
517  { type: 'move-object'
518  { type: 'move-entity'
519  { type: 'resize-entity'
520  { type: 'rotate-entity'
521  { type: 'duplicate-entity'
522  { type: 'place-on'
523  { type: 'attach-entity'
524  { type: 'detach-entity'
525  { type: 'place-object'
526  { type: 'unplace-object'
527  { type: 'set-label'
528  { type: 'focus'
529  { type: 'undo' }
530  { type: 'redo' }
531  { type: 'rewind'
532  { type: 'alternate'
533  { type: 'modify-entity'
534  { type: 'set-representation'
535  { type: 'choose'
536  { type: 'combine'
537  { type: 'compare' }
538  { type: 'add-component'
539  { type: 'set-color'
540  { type: 'use-material'
541  { type: 'invite'
542  { type: 'rehearse'
543  { type: 'set-perspective'
544  { type: 'rename-branch'
545  { type: 'delete-branch' }
546  { type: 'space-edit'
547  { type: 'garment'
548  { type: 'garment-edit'
549  { type: 'materialize'
550  { type: 'develop-query'
551  { type: 'run-action'
552  { type: 'decide'
553  { type: 'set-motion'
554  { type: 'sim-assume'
555  { type: 'sim-run' }
556  { type: 'sim-solve'
557  { type: 'sim-analyze'
558  { type: 'sim-optimize'
559  { type: 'sim-reset' }
560  { type: 'sim-restore'
561  { type: 'business-model'
562  { type: 'biz-tier-add'
563  { type: 'biz-tier-remove'
564  { type: 'biz-cost-add'
565  { type: 'explain'
566  { type: 'clarify'
569  { type: 'play-add'
570  { type: 'play-remove'
571  { type: 'play-var'
572  { type: 'play-list' }
573  { type: 'world-variant'
577  { type: 'world-generate'
578  { type: 'spec-update'
579  { type: 'set-laws'
580  { type: 'world-time'
581  { type: 'world-weather'
582  { type: 'sculpt-terrain'
583  { type: 'paint-biome'
584  { type: 'scatter-brush'
585  { type: 'add-spline'
586  { type: 'water-edit'
587  { type: 'name-region'
588  { type: 'regen-region'
589  { type: 'remove-delta'
590  { type: 'set-spawn'
591  { type: 'set-avatar'
592  { type: 'set-reality'
593  { type: 'set-challenge'
594  { type: 'world-restore'
595  { type: 'drive-record'
598  { type: 'save'
599  { type: 'load'
600  { type: 'clear' }
```

## src/plaza/Center.tsx (9)

```text
128  window.addEventListener('keydown', kd)
135  window.addEventListener('pointermove', pm)
175  canvas aria-label="The Center — a walkable plaza of creations" 
177  Link to="/" aria-label="Someday — home" someday
213  div role="status" tonight · {bill.length === 1 ? 'an unveiling waits' : `${bill.length} unveilings wait
220  div role="status" 
222  button {seeding ? 'Filling the plaza…' : 'See it alive'} onClick={() => void seeAlive()}
228  button aria-label="Remove the demo creations" demo — clear onClick={() => void clearDemo()}
234  PlazaDock onCenter={() => void viewRef.current?.returnToCenter()} onDoor={onDoor} onSubmit={submit}
```

## src/plaza/dock.tsx (4)

```text
24  AppDock label="Center navigation" onSubmit={onSubmit}
34  button aria-label="Return to the Center" title="Center" onClick={onCenter}
38  div role="group" aria-label="Your spaces" {doors.map((d) => ( <button key={d.id} className={`plaza-door ${d.share
40  button title={d.name} aria-label={`${d.name}${d.shared ? ' — shared' : ' — private'}`} onClick={() => onDoor(d)}
```

## src/plaza/view.ts (5)

```text
143  window.addEventListener('keydown', kd)
144  window.addEventListener('keyup', ku)
163  canvas.addEventListener('pointerdown', pd)
164  window.addEventListener('pointermove', pm)
165  window.addEventListener('pointerup', pu)
```

## src/share/unveil/Unveil.tsx (14)

```text
75  window.addEventListener('keydown', kd)
109  div role="dialog" aria-modal="false" aria-label="The unveiling" {phase === 'arc' && ( <button className="unveil-skip" onClick={() => setPhase
114  button aria-label="Skip the arc" the unveiling onClick={() => setPhase('card')}
118  div role="form" aria-label="Name and unveil this creation" {parentSlug && <p className="unveil-line-note">built on <em>/c/{parentSlug}</em> — th
121  input onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void unveil()}
126  input placeholder="what it is, in a breath" onChange={(e) => setLine(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void unveil()}
136  select {[district, ...DISTRICTS.filter((d) => d !== district)].map((d) => <option key={d} va onChange={(e) => setDistrict(e.target.value)}
143  button {phase === 'busy' ? 'Unveiling…' : 'Unveil'} onClick={() => void unveil()}
146  Btn aria="Not yet — keep it private" Not yet onClick={onClose}
152  div role="status" aria-label="Published" {storeFor().kind === 'local' && ( <p className="unveil-line-note">kept on
158  button Copy link onClick={copyLink}
159  Btn aria="Visit it" Visit onClick={() => navigate(`/c/${published.snap.slug}`)}
160  Btn aria="See it standing at the Center" the Center onClick={() => navigate('/center')}
161  Btn aria="Done" Done onClick={onClose}
```

## src/share/unveil/VisitView.tsx (12)

```text
133  window.addEventListener('keydown', kd)
177  canvas aria-label={meta ? `${meta.title} — first-person visit` : 'visit'} 
183  Link to="/" aria-label="Someday — home" someday
189  Link to="/" aria-label="Someday — home" someday
192  Btn Back to Someday onClick={() => navigate('/')}
203  Btn aria="Step back inside" Step back inside onClick={() => { setPhase('ready'); setRekey((k) => k + 1); }}
204  Btn aria="Build on this — a private draft, credit kept" Build on this onClick={buildOn}
205  Btn aria="Copy link" Copy link onClick={copyLink}
206  Btn aria="Report" Report onClick={() => setReportOpen((o) => !o)}
207  Btn aria="Leave — back out to the Center" Leave onClick={() => navigate('/center')}
210  div role="group" aria-label="Report this creation" {(['spam', 'unsafe', 'copied'] as const).map((r) => ( <button key={r}
212  button {r} onClick={() => report(r)}
```

## src/shell/Accuracy.tsx (4)

```text
97  canvas 
138  Link to="/" someday
189  input type="number" onChange={(e) => { const v = parseFloat(e.target.value); 
197  button refit with overrides onClick={() => refit(i)}
```

## src/shell/AppDock.tsx (4)

```text
58  div role="group" aria-label={label ?? 'Someday spaces'} {before}
62  button type="button" aria-current={space === s.id ? 'page' : undefined} {s.label} onClick={() => navigate(s.to)}
68  form {trailing} onSubmit={submit}
69  input placeholder={placeholder} aria-label={placeholder} onChange={(e) => setText(e.target.value)}
```

## src/shell/Catalog.tsx (9)

```text
43  button onClick={() => navigate('/play?home=1')}
49  button onClick={() => goWorld(p.id)}
60  button onClick={() => go(c.idea)}
71  button onClick={() => go(c.idea)}
82  button onClick={() => go(c.idea)}
91  div role="group" aria-label="Filter by kind" {STARTING_POINT_DOMAINS.map((d) => ( <button key={d} className={`chip actio
92  button all onClick={() => setDomain(null)}
94  button {d} onClick={() => setDomain((cur) => cur === d ? null : d)}
99  button onClick={() => go(s.prompt)}
```

## src/shell/DeliveredView.tsx (5)

```text
48  Btn Back to Someday onClick={() => navigate('/')}
57  canvas aria-label={`${data.payload.t} — delivered design`} 
67  Chip state hash mismatch — this payload was altered
68  Chip frozen design verified · ships-by was {fmtDate(m.shipBy)}
70  Link to="/" someday
```

## src/shell/DesignPage.tsx (3)

```text
52  button Start creating
53  button Approve — $4,120
79  Link to="/" someday
```

## src/shell/Dock.tsx (23)

```text
68  div role="region" aria-label="Run measurements" {sim.outcomes?.map((o, i) => ( <div key={i} className="mrow"><span classNam
78  div role="region" aria-label="Run history" {runs.map((r, i) => ( <div key={r.id} className={`run-row ${r.id === sim?.i
82  button onClick={() => viewRun(r.id)}
86  Chip stale
87  Btn tip="Keep this design (restores its setup)" aria={`Keep run ${i + 1}`} onClick={() => engine.restoreRun(world.simulations!.indexOf(r))}
96  Btn Stop comparing onClick={() => engine.stopCompare()}
97  Btn Overlay last two onClick={() => engine.compareRuns()}
103  div role="group" aria-label="Playback controls" {!sim ? ( <Btn variant="primary" onClick={release} aria={`${TRIGGER[modelId
109  Btn aria={`${TRIGGER[modelId!] ?? 'Run'} it — run the simulation`} {TRIGGER[modelId!] ?? 'Run'}it onClick={release}
113  Btn tip={pb?.playing ? 'Pause' : 'Play'} kbd="Space" aria={pb?.playing ? 'Pause' : 'Play'} {pb?.playing ? <I.IPause /> : <I.IPlay />} onClick={() => pb?.playing ? engine.pauseSim() : engine.playSim(sim.id)}
116  Btn tip="Replay from t=0" aria="Replay" onClick={() => { if (pb?.runId !== sim.id) engine.playSim(sim.id); engine.seekSim(0); engi
119  Btn tip="Return to design" aria="Reset" onClick={() => engine.stopSim()}
120  div role="tablist" aria-label="Playback speed" {SPEED.map((x) => ( <button key={x} role="tab" aria-selected={(pb?.
122  button role="tab" aria-selected={(pb?.speed ?? 1) === x} {x}× onClick={() => { if (pb?.runId !== sim.id) engine.playSim(sim.id); engine.setSimSpeed(x); 
129  div role="group" aria-label="Timeline" 
130  input type="range" aria-label="Scrub the recorded run" onChange={(e) => seek(+e.target.value)}
142  button title={`seek to ${k}`} {k} onClick={() => { if (pb?.runId !== sim.id) engine.playSim(sim.id); engine.pauseSim(); engi
147  Btn tip="Measurements" aria="Measurements" onClick={() => { setShowData((d) => !d); setShowRuns(false); }}
148  Btn tip={`Runs (${runs.length})`} aria="Run history" onClick={() => { setShowRuns((r) => !r); setShowData(false); }}
150  Btn aria="Run again" Run again onClick={release}
161  div role="region" aria-label="Run comparison" {rows.map((r) => ( <div key={r.key} className="mrow"><span className="mk"
170  Btn aria="Keep run B's design" Keep B onClick={() => engine.restoreRun(world.simulations!.indexOf(b))}
171  Btn aria="Back to one run" Back to A onClick={() => engine.stopCompare()}
```

## src/shell/Embed.tsx (3)

```text
38  Btn Back to Someday onClick={() => location.assign('/')}
46  canvas aria-label={`${data.t} — embedded world`} 
51  Link to={`/s/${payload}`} open in imagine
```

## src/shell/GroundingPanel.tsx (9)

```text
19  input aria-label={`${p.label} value`} placeholder={p.value === null ? 'missing' : undefined} onChange={(e) => setEdit(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { const n = parseFloat(edit ?? ''); onOverride(
38  button spec · {g.entity.label} onClick={() => setOpen(true)}
52  button aria-label="collapse spec panel" — onClick={() => setOpen(false)}
68  button {c.label} onClick={() => engine.type(c.label)}
75  Row onOverride={(v) => { try { set(overrideGrounding(g, p.key, v), `override ${p.lab
84  a {s.title}
95  button {g.status === 'built' ? 'rebuild' : 'build from spec'} onClick={build}
96  button re-ground onClick={reground}
97  button imagine freely onClick={free}
```

## src/shell/Intro.tsx (19)

```text
262  window.addEventListener('keydown', onKey)
294  div role="main" aria-label="Someday intro" {/* gasket leak lives between the canvases — the opaque WebGL layer covers onPointerDown={phase === 'entering' ? () => toWorld() : undefined}
298  canvas aria-hidden="true" 
303  canvas aria-hidden="true" 
310  button Enter onClick={enter}
349  button onClick={() => navigate('/play')}
352  button onClick={() => setOverlay('made')}
355  button onClick={() => setOverlay('makers')}
362  div role="dialog" aria-label="Made" 
372  button onClick={() => navigate(`/play/${p.id}`)}
379  button close onClick={() => setOverlay(null)}
384  div role="dialog" aria-label="Makers" 
390  button close onClick={() => setOverlay(null)}
404  button {c.demo ? <span className="demo-tag">Demonstration</span> : <span>{c.note}</span>} onClick={() => navigate(c.to)}
421  button onClick={() => navigate(`/play/${p.id}`)}
425  button onClick={() => navigate('/library')}
436  button aria-pressed={audioOn} aria-label="Toggle sound" {audioOn ? 'sound on' : 'sound off'} onClick={() => { const on = !audioOn; setAudioOn(on); setIntroSound(on); }}
440  button {skipLabel}→ onClick={() => (phase === 'world' ? (markSeen(), onDone()) : toWorld())}
443  button classic entry onClick={() => { markSeen(); onDone(); }}
```

## src/shell/JourneyPage.tsx (12)

```text
112  root.addEventListener('wheel', bump, { passive: true })
113  root.addEventListener('touchmove', bump, { passive: true })
114  window.addEventListener('keydown', onKey)
262  canvas aria-label="Someday intro — a continuous flight" 
293  form onSubmit={submit}
296  input placeholder={PLACEHOLDERS[ph]} onChange={(e) => setText(e.target.value)}
304  button type="submit" {COPY.makeIt}
306  button type="button" aria-label={COPY.speakInstead} {COPY.speakInstead} onClick={() => introEvent('cta_click', { dest: 'speak-instead' })}
319  button type="button" {COPY.explore} onClick={() => { introEvent('cta_click', { dest: 'explore-first' }); skipToEntry(); }}
324  button type="button" {COPY.replay} onClick={replay}
336  button {act5 ? COPY.enter : COPY.skip} onClick={() => { if (act5 && fieldRef.current) fieldRef.current.focus(); 
344  button aria-pressed={audioOn} {COPY.sound}{audioOn ? ' on' : ''} onClick={() => { const v = !audioOn; setAudioOn(v); setIntroSound(
```

## src/shell/Library.tsx (18)

```text
52  Link to="/" someday
57  input placeholder="Search projects…" aria-label="Search projects" onChange={(e) => setQ(e.target.value)}
59  Btn Import onClick={() => fileRef.current?.click()}
60  input type="file" aria-label="Import an Imagine export" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importF
70  div role="button" {p.project.world?.remix && ( <span className="chip" title={`Remix onClick={() => navigate(`/play/${p.id}`)} onKeyDown={(e) => e.key === 'Enter' && navigate(`/play/${p.id}`)}
91  div onClick={(e) => e.stopPropagation()}
92  Btn tip="Open" aria={`Open ${p.name}`} onClick={() => navigate(`/play/${p.id}`)}
93  Btn tip="Branch into a copy" aria={`Branch ${p.name} into a copy`} onClick={() => { const copy = saveProject(`${p.name} — branch`, pr
99  Btn tip="Delete" aria={`Delete ${p.name}`} onClick={() => del(p)}
106  Btn Imagine something onClick={() => navigate('/')}
115  div role="button" onClick={() => navigate(`/play?space=${s.id}`)} onKeyDown={(e) => e.key === 'Enter' && navigate(`/play?space=${s.id}`)}
130  Slider label="field of view" onChange={(v) => setC({ ...comfort, fov: Math.round(v) })}
132  Toggle label="head bob — off unless you ask for it" onChange={(v) => setC({ ...comfort, bob: v })}
133  Toggle label="motion vignette — dims the edges while you move" onChange={(v) => setC({ ...comfort, vignette: v })}
134  Toggle label="sound — the world's quiet score" onChange={(v) => { if (v) ambience.ensure(); ambience.setMuted(!v); setTick((t) => t + 1);
136  Slider label="volume" onChange={(v) => ambience.setVolume(v)}
139  Btn motion-comfort preset onClick={() => setC({ ...COMFORT_PRESET })}
149  AppDock label="Someday spaces" placeholder="Open a project, or say what to make…" onSubmit={(t) => { const a = routeUniversal(t); if (a.kind === 'space'
```

## src/shell/LookdevPage.tsx (1)

```text
45  canvas aria-label="Lookdev frame — Act 3 boundary" 
```

## src/shell/PerfOverlay.tsx (2)

```text
121  div role="region" aria-label="Performance" 
122  button Export JSON onClick={exportJson}
```

## src/shell/RealizePanel.tsx (21)

```text
162  Drawer title={<span>Make it real <small className="quiet-tag">test mode</small></span>} {/* provider honesty — which test-mode payment path is live. Only shown whe onClose={onClose}
163  input type="file" aria-hidden="true" onChange={(e) => { const f = e.target.files?.[0]; if (f && order) onProofPhoto(f, order); 
170  Chip payments unreachable
172  Chip Stripe · test keys · no real money
173  Chip simulated test provider — no Stripe key set, no real money
189  button Approve design & pay deposit — {money(quote.depositCents)} onClick={() => void approveAndDeposit()}
208  Btn Pay deposit — {money(order.quote.depositCents)} onClick={() => { void (async () => { setBusy(true); 
224  Btn Upload proof photo onClick={() => photoRef.current?.click()}
240  input type="range" aria-label="Ghost overlay scale" onChange={(e) => setGhostScale(+e.target.value)}
243  button Approve proof — charge balance {money(order.quote.balanceCents)} onClick={() => { const r = advance(order, { kind: 'proof_approved' }); if (persist(r.order
251  Btn Charge balance — {money(order.quote.balanceCents)} onClick={() => void chargeBalance(order)}
255  Btn Maker: mark shipped onClick={() => act(order, { kind: 'shipped' }, 'Marked shipped')}
260  Btn Confirm delivery — pays the maker onClick={() => void deliver(order, 'buyer')}
261  Btn Simulate carrier delivered · test onClick={() => void deliver(order, 'carrier')}
269  Btn Release maker payout — {money(order.quote.subtotalCents)} onClick={() => void releasePayout(order)}
275  summary ledger — {order.ledger.length}events
289  button exports — spec sheet · parts list · drawing · glTF · state JSON {exportsOpen ? '▾' : onClick={() => setExportsOpen((x) => !x)}
293  Btn Export all five — r{idea.revision}· {currentHash} onClick={() => void exportAll()}
322  Chip {qr.error}
324  input aria-label="Provenance link" onFocus={(e) => e.target.select()}
325  Btn Copy onClick={() => void navigator.clipboard?.writeText(url).then(() => toast('Provenance link 
```

## src/shell/ShareView.tsx (5)

```text
28  Btn Back to Someday onClick={() => navigate('/')}
66  Link to="/" someday
75  Btn Open a copy onClick={open}
76  Btn Remix into my library{data.by ? ` — credit: ${data.by}` : ''} onClick={remix}
82  Link to="/center" walk the Center →
```

## src/shell/Shell.tsx (1)

```text
48  Link to="/" ← home
```

## src/shell/Workspace.tsx (140)

```text
358  window.addEventListener('keydown', onKey)
842  div role="application" aria-label="Imagination viewport — drag to orbit, click an object to select, drop a photo to twin it" {viewErr && <div className="view-fallback"> {snap?.frame ? <img src={snap.f onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerLeave={() => { viewRef.current?.cancelDrag(); dragRef.current = null; }} onDragOver={(e) => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); }} onDrop={onPhotoDrop}
848  input type="file" aria-hidden="true" onChange={(e) => { const f = e.target.files?.[0]; if (f) photoToTwin(f); e.target.value = 
850  canvas aria-label="3D scene" 
853  Chip Live 3D unavailable on this device{snap?.frame ? ' — showing the latest render' : ''}
871  div role="note" 
874  button got it onClick={dismissOnboard}
879  button onClick={() => cmdRef.current?.focus()}
883  div role="group" aria-label="Starting points" {STARTERS.map((s) => ( <button key={s} className="chip actionable" on
884  button Surprise me onClick={surprise}
886  button {s} onClick={() => { engine.startFresh(); engine.type(s); }}
897  Link to="/" aria-label="Someday — back home" someday
898  input aria-label="Project title" onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
910  span role="group" aria-label="History" 
911  Btn tip="Undo" kbd="⌘Z" aria="Undo" onClick={() => engine.undo()}
912  Btn tip="Redo" kbd="⇧⌘Z" aria="Redo" onClick={() => engine.redo()}
914  span role="group" aria-label="Work with it" 
915  Btn tip="Library" aria="Library" onClick={() => navigate('/library')}
916  Btn tip="Photo → twin — drop a photo or pick one" aria="Photo to twin" onClick={() => photoFileRef.current?.click()}
917  Btn tip="Together" aria="Together" onClick={() => setTogether((t) => !t)}
918  Btn tip="Details" aria="Details" onClick={() => setDetails((d) => !d)}
920  span role="group" aria-label="Send it out" 
921  Btn tip="Share & export" aria="Share and export" onClick={() => shareLink ? setShareLink(null) : share()}
922  Btn tip="Save a draft and unveil it" aria="Unveil" Unveil onClick={save}
924  span role="group" aria-label="The view" 
925  Btn tip="Present — hides the interface" kbd="Tab" aria="Present" onClick={() => setChrome(false)}
928  div role="dialog" aria-label="Share and export" 
930  button aria-label="Close" onClick={() => setShareLink(null)}
933  input aria-label="Share link" onFocus={(e) => e.target.select()}
934  Btn Copy onClick={() => void navigator.clipboard?.writeText(shareLink).then(() => toast('Link copie
937  Btn Save PNG onClick={capturePng}
938  Btn Export JSON onClick={exportJson}
942  Btn tip="Spec sheet · parts list · drawing · glTF · state — stamped to this revision" Make exports ×5 onClick={() => void exportMake()}
944  Btn glTF onClick={() => void exportModel('gltf')}
945  Btn Drawing onClick={() => void exportModel('drawing')}
949  div role="dialog" aria-label="Together" {snap.collab && snap.selectedId && ( <div className="lockbar"> 
951  button aria-label="Close" onClick={() => setTogether(false)}
960  Btn {snap.locks.some((l) => l.mine && l.target === snap.selectedId) ? 'Release my claim' onClick={() => { const mine = snap.locks.some((l) => l.mine && l.target 
981  input aria-label="Invite link" onFocus={(e) => e.target.select()}
982  Btn Copy onClick={() => void navigator.clipboard?.writeText(spaceLink).then(() => toast('Invite cop
983  Btn Come look at this with me onClick={invite}
991  Btn Leave the space onClick={() => { engine.leaveSpace(); setSpaceLink(null); setTogether(false); }}
997  WorldBar onPhoto={() => void takePhoto()}
1002  div role="tablist" aria-label="Build, Be or Drive" {drivableRoot(world) && ( <button role="tab" aria-selected={driving} cl
1003  button role="tab" aria-selected={!be && !driving} Build onClick={() => (be || driving) && leaveWorld()}
1004  button role="tab" aria-selected={be && !driving} Be onClick={() => { if (driving) stopDrive(); if (!be) enterWorld(); }}
1006  button role="tab" aria-selected={driving} Drive onClick={() => !driving && void startDrive()}
1014  div role="tablist" aria-label="Orbit the room or step inside" 
1015  button role="tab" aria-selected={!walkMode} Orbit onClick={() => walkMode && leaveRoom()}
1016  button role="tab" aria-selected={walkMode} Step inside onClick={() => !walkMode && enterRoom()}
1020  div role="status" aria-label="Inside the room" 
1024  Btn aria="Step out of the room" Step out onClick={leaveRoom}
1029  div role="status" aria-label="Driving" {driveHud?.beached && <span className="behud-pos">beached — no traction</span>}
1035  Btn aria="Stop and record the drive" Stop onClick={() => { stopDrive(); sayResult('drive recorded — the run replays your hands', tru
1040  div role="status" aria-label="Inside the world" {places && ( <div className="behud-places" role="list" aria-label="Plac
1045  Btn aria="Places" Places onClick={() => setPlaces((p) => !p)}
1046  Btn aria="Comfort" Comfort onClick={() => { setPrefsOpen((o) => !o); setProfileOpen(false); }}
1047  Btn aria="You — identity" You onClick={() => { setProfileOpen((o) => !o); setPrefsOpen(false); }}
1048  Btn aria="Set spawn here" Set spawn here onClick={() => { const a = worldView()?.avatar(); if (!a) return; 
1053  Btn aria="Leave the world" Leave onClick={leaveWorld}
1056  div role="list" aria-label="Places" {(world?.spawn?.points ?? []).map((p) => ( <button key={p.id} role=
1058  button role="listitem" ◉ {p.name ?? p.id} onClick={() => worldView()?.teleport(p.position[0], p.position[2])}
1061  button role="listitem" ◎ {r.name} onClick={() => worldView()?.teleport(r.bounds.x, r.bounds.z)}
1064  button role="listitem" ⌂ {s.size} onClick={() => worldView()?.teleport(s.x, s.z)}
1070  div role="group" aria-label="Comfort" {!ambience.state.muted && ( <Slider label="volume" min={0} max={1} 
1071  Slider label="field of view" onChange={(v) => { const c = { ...comfort, fov: Math.round(v) }; setComfort(c); saveComfor
1075  button role="switch" aria-checked={comfort.bob} onClick={() => { const c = { ...comfort, bob: !comfort.bob }; setComfort(c); saveComfort(c
1080  button role="switch" aria-checked={comfort.vignette} onClick={() => { const c = { ...comfort, vignette: !comfort.vignette }; setComfort(c); sav
1083  Btn motion-comfort preset onClick={() => { setComfort(COMFORT_PRESET); saveComfort(COMFORT_PRESET); worldView()?.set
1086  button role="switch" aria-checked={!ambience.state.muted} onClick={() => { ambience.ensure(); ambience.setMuted(!ambience.state.muted); setTickAudio
1090  Slider label="volume" onChange={(v) => ambience.setVolume(v)}
1097  div role="group" aria-label="You — how others see you" 
1100  input placeholder="You" aria-label="Display name" onChange={(e) => setMe(setPresence({ name: e.target.value }))}
1108  button aria-label={`Color ${c}`} onClick={() => setMe(setPresence({ color: c }))}
1117  button {e} onClick={() => setMe(setPresence({ emblem: e }))}
1129  div role="toolbar" aria-label="Tools" {!isWorld && <> <Btn variant="icon" tip="Rotate (drag the ring)" kbd="R" 
1130  Btn tip="Select / fly" kbd="V" aria="Select tool" onClick={() => setTool('select')}
1132  Btn tip="Rotate (drag the ring)" kbd="R" aria="Rotate tool" onClick={() => setTool('rotate')}
1133  Btn tip="Duplicate (⌥-drag)" kbd="D" aria="Duplicate tool" onClick={() => setTool('duplicate')}
1136  Btn tip="Raise terrain (drag)" aria="Raise terrain brush" onClick={() => setTool(tool === 'raise' ? 'select' : 'raise')}
1137  Btn tip="Lower terrain (drag)" aria="Lower terrain brush" onClick={() => setTool(tool === 'lower' ? 'select' : 'lower')}
1138  Btn tip="Lake (paint water)" aria="Lake brush" onClick={() => setTool(tool === 'lake' ? 'select' : 'lake')}
1139  Btn tip="Mark a region (click)" aria="Region tool" onClick={() => setTool(tool === 'region' ? 'select' : 'region')}
1142  Btn tip="Reset view" kbd="0" aria="Reset camera" onClick={() => viewRef.current?.resetView()}
1143  Btn tip="Objects" aria="Object list" onClick={() => setOutline((o) => !o)}
1148  div role="list" aria-label="Named regions" {world!.deltas!.regions.map((r) => ( <span key={r.id} className="region
1150  span role="listitem" 
1151  input aria-label={`Rename ${r.name}`} onChange={(e) => bus.apply({ kind: 'name-region', region: { ...r, name: e.target.value } }
1153  button title={`Regenerate ${r.name}`} aria-label={`Regenerate ${r.name}`} ⟳ onClick={() => bus.apply({ kind: 'regen-region', regionId: r.id }, `regenerated ${r.name}`
1155  button title={`Fly to ${r.name}`} aria-label={`Fly to ${r.name}`} ◎ onClick={() => worldView()?.flyTo(r.bounds.x, r.bounds.z, Math.max(r.bounds.w, r.bounds.h)
1157  button title={`Remove ${r.name}`} aria-label={`Remove ${r.name}`} ✕ onClick={() => bus.apply({ kind: 'remove-delta', section: 'regions', id: r.id }, `removed 
1165  div role="toolbar" aria-label={`Actions for ${selObj.name}`} {selObj.parent && <Btn variant="icon" tip="Detach" onClick={() => bus.apply({ kind: '
1167  Btn tip="Focus" kbd="F" aria={`Focus ${selObj.name}`} onClick={() => viewRef.current?.frameEntity(selObj.id)}
1168  Btn tip="Rotate mode" kbd="R" aria="Rotate mode" onClick={() => setTool(tool === 'rotate' ? 'select' : 'rotate')}
1169  Btn tip="Duplicate" kbd="D" aria="Duplicate" onClick={() => engine.gesture([{ type: 'duplicate-entity', id: selObj.id }], `another ${se
1170  Btn tip="Reset position" aria="Reset position" onClick={() => bus.apply({ kind: 'reset-position', id: selObj.id }, `reset ${selObj.name}`
1171  Btn tip="Detach" aria="Detach" onClick={() => bus.apply({ kind: 'detach', id: selObj.id }, `detached ${selObj.name}`)}
1172  Btn tip="Delete" kbd="⌫" aria="Delete" onClick={() => { bus.apply({ kind: 'delete-entity', id: selObj.id }, `removed ${selObj.nam
1176  div role={objects.length ? 'tree' : 'group'} aria-label="Scene objects" 
1180  button role="treeitem" {o.name} onClick={() => engine.selectEntity(o.id)} onDoubleClick={() => { engine.selectEntity(o.id); viewRef.current?.frameEntity(o.id); }}
1191  div role="complementary" aria-label="Inspector" {selObj && <> <div className="insp-sec"> <h4>Transform</h4>
1200  Scrubber label="x" onChange={(v) => bus.apply({ kind: 'transform-entity', id: selObj.id, delta: [v - (selObj.
1202  Scrubber label="z" onChange={(v) => bus.apply({ kind: 'transform-entity', id: selObj.id, delta: [0, 0, v - (s
1204  Scrubber label="°" onChange={(v) => bus.apply({ kind: 'transform-entity', id: selObj.id, rotateY: (v - (selOb
1208  Slider label="scale" onChange={(v) => bus.apply({ kind: 'transform-entity', id: selObj.id, scale: v / (selObj.s
1214  Chip {d}
1220  button title={m.label} aria-label={m.label} onClick={() => bus.apply({ kind: 'set-material', id: selObj.id, material: m.id }, `${selOb
1229  Btn tip="Duplicate" Copy onClick={() => engine.gesture([{ type: 'duplicate-entity', id: selObj.id }], `another ${se
1230  Btn tip="Reset position" Reset onClick={() => bus.apply({ kind: 'reset-position', id: selObj.id }, `reset ${selObj.name}`
1231  Btn tip="Delete" Delete onClick={() => { bus.apply({ kind: 'delete-entity', id: selObj.id }, `removed ${selObj.nam
1232  Chip title="this part is param-owned" plan-owned
1240  Slider label={k} onChange={(nv) => bus.apply({ kind: 'set-param', key: k, value: nv }, `${k} → ${nv}`)}
1250  div role="group" aria-label="Time of day" {([['midday', 'day'], ['golden-hour', 'golden'], ['night', 'night']] as const).map(([
1252  button {l} onClick={() => bus.apply({ kind: 'set-environment', field: 'time', value: v }, `${l} light
1256  div role="group" aria-label="Weather" {(['clear', 'overcast', 'rain'] as const).map((v) => ( <button key=
1258  button {v} onClick={() => bus.apply({ kind: 'set-environment', field: 'weather', value: v }, `${v} sk
1268  Chip {cmdResult.text}{cmdResult.undoable && <button onClick={() => engine.undo()} style={{
1268  button Undo onClick={() => engine.undo()}
1269  Chip {snap.ideaReadback.text}{snap.ideaReadback.alternate ? ` · or ${snap.ideaReadback.alt
1269  button Undo onClick={() => engine.ideaUndo()}
1280  div role="group" aria-label="Next steps" {snap?.accuracyLabel && ( <span className={`chip acc-${snap.accuracyL
1285  button title="the quote comes from the maker's price book — approval freezes this revision" Make it — {money(quote.totalCents)}· ships {fmtDate(quote.shipBy)} onClick={() => setRealize(true)}
1291  button {op} onClick={() => { runCommand(op); }}
1295  AppDock label="Someday spaces — command" placeholder="Tell Someday what to change…" onSubmit={(t) => { const a = routeUniversal(t); if (a.kind ===
1306  Btn tip={snap.listening ? 'Stop listening' : 'Speak — voice command'} aria={snap.listening ? 'Stop listening' : 'Voice input'} onClick={() => engine.toggleMic()}
1319  RealizePanel onClose={() => setRealize(false)}
1335  div role="dialog" aria-label="Choose a direction" 
1338  button {n.frame ? <img src={n.frame} alt="" /> : <span className="altcard-ph" />} onClick={() => engine.chooseAlternate(n.id)}
1344  Btn keep the current one onClick={() => engine.dismissAlternates()}
1349  Drawer title="Details" {readOnly && <Chip tone="warn">read-only shared view</Chip>} onClose={() => setDetails(false)}
1362  button run {i + 1}· {s.model}{typeof s.metrics?.flightT === 'number' ? `· ${(s.metrics.fligh onClick={() => engine.viewSim(s.id)}
1372  button {v.saved && <Chip tone="spark">saved</Chip>}{v.branch !== 'main' && <small className= onClick={() => engine.restoreVersion(v.id)}
1376  Chip saved
1386  button onClick={() => engine.restoreVersion(b.headId)}
1392  Btn New direction onClick={() => engine.type('another version')}
1394  Chip read-only shared view
1399  div role="dialog" aria-label="Keyboard shortcuts" {isWorld && <p className="keysheet-note">Inside the world: WASD move · Space jump · S
1401  button aria-label="Close" onClick={() => setKeys(false)}
1421  button aria-label="Show interface (Tab)" onClick={() => setChrome(true)}
1431  Unveil onClose={() => setUnveil(false)}
```

## src/shell/WorldBar.tsx (8)

```text
31  div role="toolbar" aria-label="World controls" {onPhoto && <button className="iconbtn" title="Photo — a converged frame of this view
37  Segmented aria="Season" onChange={(v) => bus.apply({ kind: 'world-time', time: { season: v } }, `${v}`)}
40  input type="range" aria-label="Time of day" onChange={(e) => setHour(+e.target.value)}
43  button title={time.speed > 0 ? 'Pause world time' : 'Run world time (60×)'} aria-label={time.speed > 0 ? 'Pause world time' : 'Run world time'} {time.speed > 0 ? '❚❚' : '▶'} onClick={() => bus.apply({ kind: 'world-time', time: { speed: time.speed > 0 ? 0 : 60 } },
49  Segmented aria="Weather" onChange={(v) => bus.apply({ kind: 'world-weather', weather: { state: v } }, `${v}`)}
53  Segmented aria="Fidelity" onChange={(v) => { if (v === 'R3') return; // declared, not wired — no fake tier
64  button title="Photo — a converged frame of this view" aria-label="Take a photo" 📷 onClick={onPhoto}
66  Segmented aria="World laws" onChange={(v) => { if (v === 'custom') return; // 'custom' is a state, not a des
```

## src/shell/boot.tsx (1)

```text
24  Intro onDone={() => navigate('/')} onEnter={() => void import('./Shell')}
```

## src/shell/components.tsx (7)

```text
23  a {children}
24  button {children} onClick={onClick}
29  div role="status" {children}
83  input type="range" aria-label="Compare before and after" onChange={(e) => setV(+e.target.value)}
94  div role="status" {action && <button className="toast-act" onClick={action.run}>{action.label}</button>
96  button {action.label} onClick={action.run}
97  button aria-label="dismiss" ✕
```

## src/shell/kit.tsx (15)

```text
18  button type={type ?? 'button'} aria-label={aria} aria-pressed={active || undefined} {loading ? <span className="spin" aria-hidden /> : children} onClick={onClick}
32  div role="tablist" aria-label={aria} {options.map((o) => ( <button key={o.value} role="tab" aria-selected={value =
34  button role="tab" aria-selected={value === o.value} title={o.title} aria-disabled={o.disabled || undefined} {o.label} onClick={() => onChange(o.value)}
50  input type="range" aria-label={label} onChange={(e) => onChange(+e.target.value)}
52  input type="number" aria-label={`${label ?? 'value'} numeric`} onChange={(e) => { const v = +e.target.value; if (Number.isFinite(v)) onChange(Math.min(ma
70  span role="spinbutton" aria-label={label} aria-valuenow={value} {label} onPointerDown={(e) => { drag.current = { x: e.clientX, v: value }; (e.target as HTMLElemen onPointerMove={(e) => { if (drag.current) onChange(clamp(+(drag.current.v + (e.clientX - d onPointerUp={() => { if (drag.current && Math.abs((drag.current.x ?? 0) - 0) === 0) setEdi onKeyDown={(e: KeyboardEvent) => { if (e.key === 'ArrowUp' || e.key === 'ArrowRi
80  input onBlur={(e) => { const v = +e.target.value; if (Number.isFinite(v)) onChange(clamp(v)); se onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.ke
91  button role="switch" aria-checked={checked} aria-label={label} {label && <span className="toggle-label">{label}</span>} onClick={() => onChange(!checked)}
104  button title={title} {children} onClick={onClick}
115  window.addEventListener('keydown', esc)
120  aside role="dialog" aria-label={typeof title === 'string' ? title : 'panel'} 
123  Btn tip="Close" kbd="Esc" aria="Close panel" ✕ onClick={onClose}
138  div role="status" aria-live="polite" {items.map((t) => ( <div key={t.id} className={`toast ${t.tone ?? ''}`} style
142  button {t.action.label} onClick={() => { t.action!.run(); setItems((xs) => xs.filter((x) => x.id !== t.id)); }}
143  button aria-label="dismiss" ✕ onClick={() => setItems((xs) => xs.filter((x) => x.id !== t.id))}
```

## src/shell/router.tsx (1)

```text
32  a {children} onClick={go}
```

## src/space/render.ts (6)

```text
1892  window.addEventListener('keydown', kd)
1893  window.addEventListener('keyup', ku)
1894  canvas.addEventListener('pointerdown', pd)
1895  window.addEventListener('pointermove', pm)
1896  window.addEventListener('pointerup', pu)
1897  canvas.addEventListener('wheel', wh, { passive: false })
```

## src/world/view.ts (6)

```text
2282  el.addEventListener('pointerdown', onDown as EventListener)
2283  el.addEventListener('pointerdown', skipArrive)
2284  window.addEventListener('pointermove', onMove)
2285  window.addEventListener('pointerup', onUp)
2286  window.addEventListener('keydown', kd)
2287  window.addEventListener('keyup', ku)
```
