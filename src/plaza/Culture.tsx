import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from '../shell/router';
import { rooms, useRoute, type Room } from '../shell/route';
import { toast } from '../shell/toast';
import { listProjects, type SavedProject } from '../state/projects';
import { MusicRoom, type Edit } from './MusicRoom';
import { canJam, usePerformance, type Performance } from './performance';
import { piecePath, program, programKey, readPiece, sample, shot, storePiece, themes, type Piece, type Shot } from './program';
import { readScore, saveScore } from './recording';
import { decodeScore, type ScoreData } from './scoreFile';
import './culture.css';

const invitation = {
  Music: 'Play a part. Hear all three together.',
  Film: 'Your scenes, set to your score.',
  Story: 'One beginning. Two ways home.',
  Orchestra: 'Bring the score in, one section at a time.',
};

const formats = {
  Music: 'audio/*', Orchestra: 'audio/*', Film: 'video/*', Story: 'text/plain,.txt',
};

function Coast({ progress }: { progress: number }) {
  const dusk = Math.min(1, progress * 2);
  return <svg className="coast" viewBox="0 0 1000 500" role="img" aria-label="A sailboat offshore, a lamp on the headland and the last sun over the sea">
    <defs>
      <linearGradient id="sky" x2="0" y2="1">
        <stop stopColor="#476580"/><stop offset=".5" stopColor="#f6b18b"/><stop offset=".7" stopColor="#ffdfa6"/>
      </linearGradient>
      <linearGradient id="sea" x2="0" y2="1">
        <stop stopColor="#77919a"/><stop offset="1" stopColor="#112939"/>
      </linearGradient>
      <linearGradient id="beam">
        <stop stopColor="#ffe7a1" stopOpacity="0"/><stop offset="1" stopColor="#fff0bd" stopOpacity=".9"/>
      </linearGradient>
    </defs>
    <rect width="1000" height="500" fill="url(#sky)"/>
    <circle cx="304" cy={187 + 173 * progress} r="63" fill="#fff0c5"/>
    <path d="M0 225L82 263L120 267L218 310L550 314L774 255L915 227L1000 169V350H0Z" fill="#765a65" opacity=".48"/>
    <path d="M0 275L160 304L224 320H590L720 303L1000 223V360H0Z" fill="#444d62"/>
    <rect y="320" width="1000" height="180" fill="url(#sea)"/>
    {Array.from({ length: 60 }, (_, i) =>
      <rect key={i} x={304 + Math.sin(i * 12 + progress * 12) * i - 35} y={320 + 3 * i}
        width={38 + i} height="1.7" fill="#ffce8f" opacity=".68"/>)}
    <rect width="1000" height="500" fill="#102544" opacity={dusk * .73}/>
    <g opacity={dusk}>
      {Array.from({ length: 63 }, (_, i) => <circle key={i} cx={(i * 277) % 1000} cy={(i * i * 19) % 197} r={i % 3 ? .85 : 1.5} fill="#fff2da"/>)}
    </g>
    <g transform={`translate(${65 + 676 * progress} ${381 - progress * 22})`}>
      <path d="M-37 0H39L25 12H-24Z" fill="#091d29"/>
      <path d="M-3 -4V-75L-34 -4Z M1 -4V-56L28 -4Z" fill="#ffe9c6"/>
    </g>
    <path d="M610 500L677 433L782 390L843 342L1000 311V500Z" fill="#101f2b"/>
    <path d="M741 423L820 321L856 289L925 308L1000 288V389Z" fill="#1d3440"/>
    <path d="M830 316L845 165H875L891 308Z" fill="#ffe2bd"/>
    <path d="M860 165H875L891 308L858 313Z" fill="#9a7369"/>
    <path d="M833 165H886M843 165V133H877V165M859 116V101" fill="none" stroke="#122936" strokeWidth="6"/>
    <path d="M833 134L860 111L887 134Z" fill="#122936"/>
    <g opacity={Math.min(1, Math.max(0, (progress - .3) * 10))}>
      <path d={`M860 149L0 ${85 + progress * 112}V${305 + progress * 155}Z`} fill="url(#beam)"/>
      <circle cx="860" cy="149" r="12" fill="#fff6bf"/>
    </g>
  </svg>;
}

function SetView({ project, camera }: { project: SavedProject; camera: Shot }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  const [frame, setFrame] = useState(project.frame);
  const world = project.world;
  const generated = world.generation;
  useEffect(() => {
    let dead = false;
    let dispose: (() => void) | undefined;
    if (generated) {
      void import('../world/view').then(({ WorldView }) => {
        if (dead || !canvas.current) return;
        const view = new WorldView(canvas.current, world);
        const size = generated.extents.sizeMeters;
        view.flyTo(size * (.5 + camera.pan / 200), size * .5, Math.max(80, size * .35) / camera.zoom);
        dispose = () => view.dispose();
      }).catch(() => { if (!dead) setFailed(true); });
    } else if (!project.frame) {
      void import('../space/render').then(m => m.renderSceneSnapshot(world, 960, 480))
        .then(url => { if (!dead) { if (url) setFrame(url); else setFailed(true); } })
        .catch(() => { if (!dead) setFailed(true); });
    }
    return () => { dead = true; dispose?.(); };
  }, [world, generated, project.frame, camera.zoom, camera.pan]);
  if (failed) return <p role="alert">This set couldn’t be rendered.</p>;
  if (generated) return <canvas ref={canvas} aria-label={project.name}/>;
  return frame ? <img src={frame} alt={project.name} style={{ transform: `scale(${camera.zoom})`, transformOrigin: `${50 + camera.pan}% center` }}/>
    : <p role="status">Lighting the set…</p>;
}

function Film({ p, edit, live }: { p: Piece; edit: Edit; live: Performance }) {
  const projects = useMemo(() => listProjects(), []);
  const [command, setCommand] = useState('');
  const { duration, playing, length, cue } = live;
  const index = Math.min(p.shots.length - 1, Math.floor(duration / 4));
  const camera = p.shots[index];
  const project = projects.find(s => s.id === camera.project);
  function update(change: Partial<Shot>) {
    edit({ shots: p.shots.map((s, i) => i === index ? { ...s, ...change } : s) });
  }
  function move(to: number) {
    const shots = [...p.shots];
    shots.splice(index, 1);
    shots.splice(to, 0, camera);
    edit({ shots });
    cue(false, to * 4);
  }
  return <>
    <div className="screen">
      {project ? <SetView key={project.id} project={project} camera={camera}/> : camera.project
        ? <p>That saved set isn’t available on this device.</p>
        : <div style={{ transform: `scale(${camera.zoom})`, transformOrigin: `${50 + camera.pan}% center` }}>
          <Coast progress={duration / length}/>
        </div>}
      {camera.caption && <div className="subtitle">{camera.character && <b>{camera.character}: </b>}{camera.caption}</div>}
    </div>
    <div className="room-controls">
      <button className="studio-pill primary" onClick={() => cue(!playing, duration >= length ? 0 : duration)}>{playing ? 'Pause' : duration === length ? 'Replay' : 'Play film'}</button>
      <input type="range" aria-label="Film position in seconds" min="0" max={length} step=".1" value={duration}
        onChange={e => cue(false, e.target.valueAsNumber)}/>
      <span>{Math.floor(duration)} / {length} s</span>
    </div>
    <div className="room-controls">
      {p.shots.map((_, i) => <button className="studio-pill" key={i} aria-pressed={index === i} onClick={() => cue(false, i * 4)}>Scene {i + 1}</button>)}
      {!p.published && <button className="studio-pill" onClick={() => { edit({ shots: [...p.shots, shot()] }); cue(false, length); }}>+ Scene</button>}
    </div>
    {!p.published && <details className="edit-group">
      <summary>{playing ? 'Pause to direct a scene' : `Direct scene ${index + 1}`}</summary>
      <fieldset disabled={playing}>
      <legend>Set and dialogue</legend>
      <div className="room-controls">
        <select aria-label="Scene set" value={camera.project} onChange={e => update({ project: e.target.value })}>
          <option value="">Lighthouse</option>
          {projects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <input placeholder="Character" aria-label="Character" value={camera.character} onChange={e => update({ character: e.target.value })}/>
        <input placeholder="Dialogue or caption" aria-label="Dialogue or caption" value={camera.caption} onChange={e => update({ caption: e.target.value })}/>
      </div>
      <form className="room-controls" onSubmit={e => {
        e.preventDefault();
        if (/closer|zoom in/i.test(command)) update({ zoom: Math.min(3, camera.zoom + .5) });
        else if (/wide|back|zoom out/i.test(command)) update({ zoom: Math.max(1, camera.zoom - .5) });
        else if (/left|right/i.test(command)) update({ pan: /left/i.test(command) ? -40 : 40, zoom: Math.max(camera.zoom, 1.5) });
        else return toast('Try “move closer”, “go wide”, “pan left” or “pan right”.');
        setCommand('');
      }}>
        <input aria-label="Camera direction" value={command} placeholder="Move the camera closer" onChange={e => setCommand(e.target.value)}/>
        <button className="studio-pill">Direct</button>
      </form>
      <div className="room-controls">
        <button className="studio-pill" disabled={!index} onClick={() => move(index - 1)}>Move earlier</button>
        <button className="studio-pill" disabled={index === p.shots.length - 1} onClick={() => move(index + 1)}>Move later</button>
        <button className="studio-pill" disabled={p.shots.length === 1} onClick={() => {
          edit({ shots: p.shots.filter((_, i) => i !== index) }); cue(false, Math.min(index, p.shots.length - 2) * 4);
        }}>Remove scene</button>
      </div>
    </fieldset></details>}
  </>;
}

function Story({ p, edit }: { p: Piece; edit: Edit }) {
  const [ending, choose] = useState(0);
  const [writing, setWriting] = useState(false);
  const [reading, setReading] = useState(false);
  const text = p.chapters[ending];
  const { navigate } = useRoute();
  useEffect(() => () => window.speechSynthesis?.cancel(), []);
  function read() {
    if (!window.speechSynthesis) return toast('This browser doesn’t support narration.');
    if (reading) { speechSynthesis.cancel(); setReading(false); return; }
    const voice = new SpeechSynthesisUtterance(text);
    voice.onend = voice.onerror = () => setReading(false);
    speechSynthesis.speak(voice);
    setReading(true);
  }
  return <>
    <div className="book">
      <Coast progress={[.44, 1, .22][ending]}/>
      {writing ? <textarea aria-label="Chapter text" value={text}
        onChange={e => edit({ chapters: p.chapters.map((t, i) => i === ending ? e.target.value : t) })}/>
        : <article aria-live="polite">{text}</article>}
    </div>
    <div className="room-controls">
      {ending ? <button className="studio-pill" onClick={() => { if (reading) read(); choose(0); }}>Choose again</button>
        : p.choices.map((choice, i) => <button className="studio-pill primary" key={i} onClick={() => { if (reading) read(); choose(i + 1); }}>{choice || `Ending ${i + 1}`}</button>)}
    </div>
    {writing && !ending && <div className="room-controls">{p.choices.map((choice, i) =>
      <input key={i} aria-label={`Choice ${i + 1}`} value={choice} onChange={e => edit({ choices: p.choices.map((s, j) => i === j ? e.target.value : s) })}/>)}</div>}
    <div className="room-controls">
      <button className="studio-pill" onClick={read}>{reading ? 'Stop reading' : 'Read aloud'}</button>
      {!p.published && <>
        <button className="studio-pill" onClick={() => setWriting(!writing)}>{writing ? 'Done writing' : 'Write'}</button>
      </>}
    </div>
    <details className="edit-group"><summary>Turn this chapter into a scene</summary>
      <div className="room-controls">
      {!p.published &&
        <button className="studio-pill" onClick={() => {
          edit({ shots: [...p.shots, shot(text)] });
          navigate(piecePath(p, 'Film'));
        }}>Add to film</button>}
      <button className="studio-pill" onClick={() => navigate(`/play?idea=${encodeURIComponent(text)}`)}>Build this scene</button>
      </div>
    </details>
  </>;
}

function LocalPiece({ room, file }: { room: Room; file: File }) {
  const [content, setContent] = useState('');
  const [failed, setFailed] = useState(false);
  const media = useRef<HTMLVideoElement>(null);
  const sound = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    if (room === 'Story') {
      let live = true;
      void file.text().then(text => { if (live) setContent(text); }, () => { if (live) setFailed(true); });
      return () => { live = false; };
    }
    const player = media.current ?? sound.current;
    if (!player) return;
    const url = URL.createObjectURL(file);
    player.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file, room]);
  if (failed) return <p role="alert">This browser can’t open that file. Try another {room === 'Film' ? 'video' : room === 'Story' ? 'text' : 'audio'} file.</p>;
  if (room === 'Story') return <article className="local-story">{content || 'No text to show.'}</article>;
  return room === 'Film' ? <video ref={media} controls playsInline onError={() => setFailed(true)}/>
    : <audio ref={sound} controls onError={() => setFailed(true)}/>;
}

export default function Culture({ room }: { room: Room }) {
  const id = new URLSearchParams(location.search).get('piece') || sample.id;
  return <Production key={id} id={id} room={room}/>;
}

function Production({ room, id }: { room: Room; id: string }) {
  const [piece, setPiece] = useState(() => readPiece(id) ?? [sample, ...themes].find(t => t.id === id) ?? null);
  const [unsaved, setUnsaved] = useState(false);
  // decoded scores live in IndexedDB (dropped files) or under
  // /public (bundled pieces) — attach them at runtime
  useEffect(() => {
    if (piece?.score || !piece) return;
    const wanted = piece.id;
    if (piece.scoreId) void readScore<ScoreData>(piece.scoreId).then(s => {
      if (s) setPiece(cur => cur?.id === wanted ? { ...cur, score: s } : cur);
    });
    else if (piece.scoreFile) void fetch(piece.scoreFile).then(r => r.blob()).then(b =>
      decodeScore(new File([b], piece.scoreFile!))).then(s => {
        if (s) setPiece(cur => cur?.id === wanted ? { ...cur, score: s } : cur);
      });
  }, [piece?.id, piece?.scoreId, piece?.scoreFile, piece?.score]);
  useEffect(() => {
    const sync = (e: StorageEvent) => {
      if (!unsaved && e.key === programKey + id) setPiece(readPiece(id));
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [id, unsaved]);
  if (!piece) return <main className="culture"><h1>This piece isn’t on this device.</h1><Link className="studio-pill" to="/center">Back to Gather</Link></main>;
  const edit: Edit = patch => {
    if (piece.published) return;
    const next = { ...(!unsaved && readPiece(id) || piece), room, updated: Date.now(), ...patch };
    if (piece === sample || themes.includes(piece)) { next.credit = patch.credit ?? 'You'; next.parent = `${piece.title} by ${piece.credit}`; }
    setUnsaved(!storePiece(next));
    setPiece(next);
  };
  return <RoomView key={room} room={room} p={piece} edit={edit} unsaved={unsaved}/>;
}

function RoomView({ room, p, edit, unsaved }: { room: Room; p: Piece; edit: Edit; unsaved: boolean }) {
  const { navigate } = useRoute();
  const [file, setFile] = useState<File | null>(null);
  const [invite, setInvite] = useState(false);
  const [projectOpen, setProjectOpen] = useState(false);
  const live = usePerformance(p, room);
  const picker = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  const link = location.origin + piecePath(p, room);
  function copy(kind: 'publish' | 'remix' | 'save' | 'new') {
    const id = Array.from(crypto.getRandomValues(new Uint32Array(3)), n => n.toString(36)).join('-');
    const next = { ...p, room, id, updated: Date.now(), published: kind === 'publish' };
    if (kind === 'remix') {
      next.title = `${p.title} — remix`; next.credit = 'You'; next.parent = `${p.title} by ${p.credit}`;
    } else if (kind === 'new') {
      next.title = 'Untitled'; next.credit = 'You'; next.parent = undefined;
      next.tracks = instrumentsBlank();
      next.shots = [shot()]; next.chapters = ['', '', '']; next.choices = ['First ending', 'Second ending'];
    }
    if (!storePiece(next)) return toast('This device couldn’t save another copy. Your work is still here.', { tone: 'warn' });
    if (kind === 'save') return toast('Saved in Yours.');
    navigate(piecePath(next));
    if (next.published) toast('On stage in Gather on this device.');
  }
  return <main className={`culture room-${room.toLowerCase()}`} onKeyDown={e => {
    if (e.key === 'Escape' && !document.fullscreenElement) {
      if (invite || projectOpen) { setInvite(false); setProjectOpen(false); } else navigate('/center');
    }
  }}>
    <header>
      <div className="room-controls">
        <Link className="studio-pill" to="/center">Gather</Link>
        {!file && <button className="studio-pill" aria-expanded={projectOpen} onClick={() => { setProjectOpen(!projectOpen); setInvite(false); }}>Project ⌄</button>}
      </div>
      <nav className="room-doors" aria-label="Culture rooms">
        {rooms.map(r => <Link key={r} aria-current={room === r ? 'page' : undefined} to={piecePath(p, r)}>{r}</Link>)}
      </nav>
      <div className="room-controls">
        {!file && <button className="studio-pill" aria-expanded={invite} onClick={() => { setInvite(!invite); setProjectOpen(false); }}>Invite{live.others ? ` (${live.others})` : ''}</button>}
        {!file && !p.published && <button className="studio-pill primary" onClick={() => copy('publish')}>Premiere</button>}
      </div>
      <input hidden ref={picker} type="file" accept={formats[room]} onChange={e => {
        const next = e.target.files?.[0];
        if (next) { live.cue(false); setFile(next); setInvite(false); setProjectOpen(false); }
        e.target.value = '';
      }}/>
    </header>
    {projectOpen && <aside className="project-menu" aria-label="Project">
      {!p.published && <>
        <label>Title<input maxLength={90} value={p.title} placeholder="Untitled" onChange={e => edit({ title: e.target.value })}/></label>
        <label>Created by<input maxLength={60} value={p.credit} onChange={e => edit({ credit: e.target.value })}/></label>
        <button onClick={() => copy('new')}>+ New project</button>
        <button onClick={() => picker.current?.click()}>Open a file</button>
      </>}
      <Link to="/library">Open Yours</Link>
      <button onClick={() => setProjectOpen(false)}>Close</button>
    </aside>}
    {invite && <aside className="invitation">
      {canJam() ? <>
        <p>{p.published ? 'Watch together' : 'Edit together'} in another tab of this browser. This link doesn’t work on other devices.</p>
        <div className="room-controls">
          <input readOnly aria-label="Invitation link" value={link} onFocus={e => e.target.select()}/>
          <button className="studio-pill" onClick={async () => {
            try { await navigator.clipboard.writeText(link); toast('Invitation copied.'); }
            catch { toast('Select the address and copy it.'); }
          }}>Copy link</button>
          <a className="studio-pill" href={link} target="_blank" rel="noopener">Open a seat</a>
        </div>
      </> : <p>Live seats aren’t enabled in this build.</p>}
    </aside>}
    <section key={room} aria-label={`${room} — ${p.title || 'Untitled'}`}>
      <small>{room} room · {file ? 'Private preview' : p.published ? `On stage here · ${p.credit}` : unsaved ? 'Not saved — storage unavailable' : p === sample ? 'Someday original' : 'Saved on this device'}</small>
      <h1 ref={heading} tabIndex={-1}>{file?.name ?? (p.title || 'Untitled')}</h1>
      {file ? <>
        <LocalPiece key={`${file.name}-${file.lastModified}`} room={room} file={file}/>
        <button className="studio-pill" onClick={() => setFile(null)}>Return to {p.title || 'Untitled'}</button>
      </> : <>
        <p>{p.published ? 'A performance on this device.' : invitation[room]}</p>
        {room === 'Orchestra' && !file && <div className="room-controls">
          <label className="orchestrate-picker">Orchestrate
            <select aria-label="Choose the piece to orchestrate" value={p.id}
              onChange={e => navigate(`/center/orchestra?piece=${encodeURIComponent(e.target.value)}`)}>
              {[sample, ...themes, ...program().filter(x => x.id !== sample.id && !themes.some(t => t.id === x.id))]
                .map(x => <option key={x.id} value={x.id}>{x.title} · {x.credit}</option>)}
            </select>
          </label>
          <label className="studio-pill" role="button" tabIndex={0}>Drop in the score
            <input type="file" accept=".mid,.midi,.musicxml,.xml" hidden onChange={e => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              void decodeScore(f).then(async score => {
                if (!score) return toast('Couldn’t read that score — a .mid or uncompressed .musicxml works.');
                const id = `score-${Array.from(crypto.getRandomValues(new Uint32Array(3)), n => n.toString(36)).join('-')}`;
                const next: Piece = {
                  id, scoreId: `score-${id}`, title: f.name.replace(/\.\w+$/, ''), credit: 'Your score · on this device',
                  room: 'Orchestra', updated: Date.now(), published: false,
                  bpm: score.bpm, volume: 70, tracks: instrumentsBlank(),
                  voices: score.parts.map(() => true),
                  timbres: score.parts.map(x => x.timbre) as Piece['timbres'],
                  sections: score.parts.map(x => x.name),
                  chapters: [], choices: [], shots: [shot()],
                };
                await saveScore(next.scoreId!, score);
                if (!storePiece(next)) return toast('This device couldn’t save the piece.');
                navigate(piecePath(next));
              }).catch(() => toast('Couldn’t read that score — a .mid or uncompressed .musicxml works.'));
            }}/>
          </label>
        </div>}
        {live.playing && !live.audible && <button className="studio-pill" onClick={() => live.enableAudio()}>Turn on sound</button>}
        {room === 'Film' ? <Film p={p} live={live} edit={edit}/> : room === 'Story' ? <Story p={p} edit={edit}/> :
          <MusicRoom p={p} live={live} edit={edit} orchestra={room === 'Orchestra'}/>}
        {p.published && <footer className="room-controls">
            <button className="studio-pill" onClick={live.applaud}>Applaud · {live.claps}</button>
            <button className="studio-pill" onClick={() => copy('save')}>Save to Yours</button>
            <button className="studio-pill" onClick={() => copy('remix')}>Remix</button>
        </footer>}
        {p.parent && <p>Based on {p.parent}</p>}
      </>}
    </section>
  </main>;
}

function instrumentsBlank() {
  return Array.from({ length: 3 }, () => Array<number>(8).fill(-1));
}
