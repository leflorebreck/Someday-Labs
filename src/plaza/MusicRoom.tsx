import { useEffect, useRef, useState } from 'react';
import { toast } from '../shell/toast';
import type { Piece } from './program';
import type { Performance } from './performance';
import { instruments, keyOrder, names, pitch, sections, sound, type TimbreName } from './score';
import { dropRecording, readRecording, saveRecording } from './recording';

export type Edit = (patch: Partial<Piece>) => void;

// Motion centroid, not a pose model. Only tempo, volume and the
// section spotlight leave this component.
function Conduct({ edit, live, names2 }: { edit: Edit; live: Performance; names2: string[] }) {
  const [enabled, setEnabled] = useState(false);
  const update = useRef(edit);
  const focus = useRef(live.setFocus);
  useEffect(() => { update.current = edit; focus.current = live.setFocus; }, [edit, live]);
  useEffect(() => {
    if (!enabled) return;
    const video = document.createElement('video');
    video.playsInline = video.muted = true;
    const canvas = document.createElement('canvas');
    canvas.width = 64; canvas.height = 48;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    let previous: Uint8ClampedArray | undefined;
    let timer: number | undefined;
    let closed = false;
    let feed: MediaStream | undefined;
    const stop = () => feed?.getTracks().forEach(t => t.stop());
    const sample = () => {
      if (!ctx || video.readyState < 2) return;
      ctx.drawImage(video, 0, 0, 64, 48);
      const frame = ctx.getImageData(0, 0, 64, 48).data;
      let x = 0, y = 0, count = 0;
      if (previous) for (let i = 0; i < 64 * 48; i++) {
        const green = i * 4 + 1;
        if (Math.abs(frame[green] - previous[green]) < 40) continue;
        x += i % 64; y += Math.floor(i / 64); count++;
      }
      previous = frame;
      if (count > 15 && count < 900) {
        // how much you move = tempo; where your hand is = the leading
        // section; how high = volume
        update.current({
          bpm: Math.min(180, 45 + Math.round(count * .25)),
          volume: 100 - Math.round(100 * y / count / 47),
        });
        const zone = x / count / 63;
        focus.current(zone < .36 ? 0 : zone > .64 ? 2 : 1);
      } else focus.current(-1);
    };
    const start = async () => {
      try {
        if (!ctx) throw new Error();
        feed = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
        if (closed) { stop(); return; }
        video.srcObject = feed;
        await video.play();
        if (!closed) timer = window.setInterval(sample, 150);
      } catch {
        if (!closed) { setEnabled(false); toast('Camera unavailable. Drag across the hall instead.'); }
      }
    };
    void start();
    const hide = () => { if (document.hidden) setEnabled(false); };
    document.addEventListener('visibilitychange', hide);
    return () => {
      closed = true; stop(); video.srcObject = null; clearInterval(timer);
      focus.current(-1);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [enabled]);
  return <div className="room-controls">
    <button className="studio-pill" aria-pressed={enabled} onClick={() => setEnabled(!enabled)}>
      {enabled ? 'Stop camera' : 'Conduct with camera'}
    </button>
    {enabled && <span>Move more for tempo, high or low for volume, and rest your hand over a section to bring it forward. Video stays here.</span>}
    {enabled && live.focus >= 0 && <span>{names2[live.focus]} lead</span>}
  </div>;
}

// The visitor's own copy of the real recording — kept in IndexedDB on
// this device, never uploaded, never part of the piece. The conductor
// gestures steer it: tempo rides the playback rate, height rides the
// volume, and the hand position tilts low/high EQ (a mixed file can't
// be split into stems — the label says so).
function YourRecording({ p, live }: { p: Piece; live: Performance }) {
  const [file, setFile] = useState<{ name: string; url: string } | null>(null);
  const [playing, setPlaying] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);
  const chain = useRef<{ gain: GainNode; low: BiquadFilterNode; high: BiquadFilterNode } | null>(null);
  const native = useRef(p.bpm);
  useEffect(() => { void readRecording(p.id).then(setFile); }, [p.id]);
  useEffect(() => () => { audio.current?.pause(); if (file) URL.revokeObjectURL(file.url); }, []);
  // conducting gestures land on the record while it plays
  useEffect(() => {
    const el = audio.current, c = chain.current;
    if (!el || !c || !playing) return;
    el.playbackRate = Math.max(.6, Math.min(1.5, p.bpm / native.current));
    c.gain.gain.value = p.volume / 100 * 1.1;
    c.low.gain.value = live.focus === 2 ? 8 : live.focus === 1 ? -4 : 0;
    c.high.gain.value = live.focus === 0 ? 8 : live.focus === 1 ? -4 : 0;
  }, [p.bpm, p.volume, live.focus, playing]);
  function toggle() {
    if (!file) return;
    if (!audio.current) {
      audio.current = new Audio(file.url);
      audio.current.onended = () => setPlaying(false);
      const ctx = live.enableAudio();
      if (ctx) {
        const src = ctx.createMediaElementSource(audio.current);
        const low = ctx.createBiquadFilter(); low.type = 'lowshelf'; low.frequency.value = 250;
        const high = ctx.createBiquadFilter(); high.type = 'highshelf'; high.frequency.value = 3200;
        const gain = ctx.createGain();
        src.connect(low).connect(high).connect(gain).connect(ctx.destination);
        chain.current = { gain, low, high };
      }
    }
    if (playing) audio.current.pause();
    else { live.cue(false); void audio.current.play(); }
    setPlaying(!playing);
  }
  return <div className="room-controls">
    {file && <button className="studio-pill primary" onClick={toggle}>{playing ? 'Stop the record' : 'Play the record'}</button>}
    <label className="studio-pill" role="button" tabIndex={0}>
      {file ? `Your copy · ${file.name}` : 'Drop in the real recording'}
      <input type="file" accept="audio/*" hidden onChange={e => {
        const f = e.target.files?.[0];
        if (!f) return;
        void saveRecording(p.id, f).then(() => {
          audio.current?.pause(); audio.current = null; chain.current = null; setPlaying(false);
          if (file) URL.revokeObjectURL(file.url);
          void readRecording(p.id).then(setFile);
        }).catch(() => toast('Couldn’t keep the file on this device.'));
        e.target.value = '';
      }}/>
    </label>
    {file && <button className="studio-pill" aria-label="Remove your copy" onClick={() => {
      audio.current?.pause(); audio.current = null; chain.current = null; setPlaying(false);
      URL.revokeObjectURL(file.url); setFile(null);
      void dropRecording(p.id);
    }}>Remove</button>}
    <span>Your file, on this device only. While it plays, the conductor moves it — tempo, volume, and a low/high tilt. A mixed track can't be split into sections, so the hand leans the whole band.</span>
  </div>;
}

function Hall({ orchestra, beat }: { orchestra: boolean; beat: number }) {
  return <svg viewBox="0 0 900 320" role="img" aria-label={orchestra ? 'Concert hall with curved walnut balconies' : 'Recording studio at dusk'}>
    <defs>
      <radialGradient id="amber"><stop stopColor="#ffdc95"/><stop offset=".58" stopColor="#a66035"/><stop offset="1" stopColor="#28171c"/></radialGradient>
      <linearGradient id="boards" x2="0" y2="1"><stop stopColor="#ae6443"/><stop offset="1" stopColor="#24171b"/></linearGradient>
    </defs>
    <rect width="900" height="320" fill="url(#amber)"/>
    <path d="M0 0H900L655 66H245Z" fill="#1c1418"/>
    {Array.from({ length: 49 }, (_, i) => <rect key={i} x={12 + 18 * i} y={12 + Math.sin(i * .26) * 12}
      width="13" height="208" rx="6" fill={i % 4 === 0 ? '#31191a' : '#4e241a'} opacity={.25 + Math.abs(i - 24) / 46}/>)}
    <path d="M0 220H900V320H0Z" fill="url(#boards)"/>
    {orchestra ? <>
      {[0, 1, 2].map(i => <path key={i} d={`M-15 ${i * 52}Q450 ${i * 52 + 203} 915 ${i * 52}`}
        fill="none" stroke="#3f211b" strokeWidth="15"/>)}
      {Array.from({ length: 38 }, (_, i) => <g key={i} transform={`translate(${110 + (i % 19) * 38} ${174 + 28 * Math.floor(i / 19) + 28 * Math.sin(i / 18 * Math.PI)})`}>
        <rect x="-12" y="-8" width="24" height="15" rx="2" fill={i % 8 === beat ? '#fff4ce' : '#251920'}/>
        <path d="M0 7V27" stroke="#24171b" strokeWidth="3"/>
      </g>)}
    </> : <>
      <rect x="277" y="47" width="346" height="141" fill="#28181c"/>
      <rect x="285" y="55" width="330" height="125" fill="#344455"/>
      {Array.from({ length: 32 }, (_, i) => <rect key={i} x={298 + 9.6 * i} y={102 - 12 * Math.sin(i * 1.7)}
        width="5" height={28 + 24 * Math.sin(i * 1.7)} rx="2" fill={Math.floor(i / 4) === beat ? '#fff' : '#f8b476'}/>)}
      {[205, 695].map(x => <g key={x} transform={`translate(${x} 147)`}>
        <rect x="-42" y="-83" width="84" height="158" rx="9" fill="#241d21"/>
        <circle cy="-49" r="13" fill="#b38256"/><circle cy="22" r="33" fill="#0e131a" stroke="#895241" strokeWidth="4"/>
        <circle cy="22" r="13" fill="#4b3936"/>
      </g>)}
    </>}
    {[150, 330, 450, 570, 750].map(x => <g key={x}>
      <path d={`M${x} 0v32`} stroke="#171116" strokeWidth="2"/>
      <ellipse cx={x} cy="32" rx="23" ry="5" fill="#ffedc1"/>
      <path d={`M${x - 20} 34h40l75 186h-190Z`} fill="#ffdb96" opacity=".09"/>
    </g>)}
  </svg>;
}

export function MusicRoom({ p, edit, live, orchestra }: { p: Piece; edit: Edit; live: Performance; orchestra: boolean }) {
  const cast = orchestra ? (p.sections ?? sections) : instruments;
  const [track, setTrack] = useState(0);
  const [recording, setRecording] = useState(false);
  const [cursor, setCursor] = useState(0);
  const [listening, setListening] = useState(false);
  const [command, setCommand] = useState('');
  const cancel = useRef<(() => void) | null>(null);
  useEffect(() => () => cancel.current?.(), []);
  function replace(notes: number[]) {
    // phrases are 8 or 16 beats — pad short captures to fit the bar
    if (notes.length > 8 && notes.length < 16) notes = [...notes, ...Array(16 - notes.length).fill(-1)];
    if (notes.length < 8) notes = [...notes, ...Array(8 - notes.length).fill(-1)];
    // all tracks share a length — pad the others when the phrase grows
    edit({ tracks: p.tracks.map((t, i) => i === track ? notes
      : t.length >= notes.length ? t : [...t, ...Array(notes.length - t.length).fill(-1)]) });
  }
  function key(n: number, index?: number) {
    const ctx = live.enableAudio();
    if (ctx && n !== -1) sound(ctx, track, n, p.volume, instruments[track].toLowerCase() as TimbreName, [1, .5, 1][track]);
    if (p.published || index === undefined && !recording) return;
    const len = p.tracks[track].length;
    replace(p.tracks[track].map((note, i) => i === (index ?? cursor) ? n : note));
    if (index === undefined) {
      setCursor((cursor + 1) % len);
      if (cursor === len - 1) setRecording(false);
    }
  }

  async function hum() {
    const ctx = live.enableAudio();
    if (!ctx) return;
    live.cue(false);
    setListening(true);
    let stream: MediaStream | undefined, timer: number | undefined, stopped = false;
    const close = () => {
      stopped = true;
      clearInterval(timer);
      stream?.getTracks().forEach(t => t.stop());
    };
    cancel.current = close;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (stopped) { close(); return; }
      const analyser = ctx.createAnalyser();
      ctx.createMediaStreamSource(stream).connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      const notes: number[] = [];
      // stopping early keeps the phrase heard so far
      cancel.current = () => {
        close(); setListening(false);
        if (notes.some(n => n >= 0)) replace(notes);
        else toast('No clear notes heard. Try humming closer to the microphone.');
      };
      timer = window.setInterval(() => {
        analyser.getFloatTimeDomainData(samples);
        notes.push(pitch(samples, ctx.sampleRate));
        if (notes.length < 16) return;
        cancel.current?.();
      }, 30000 / p.bpm);
    } catch {
      close(); setListening(false);
      toast('Microphone unavailable. Play the keys instead.');
    }
  }

  function interpret() {
    const text = command.toLowerCase();
    const tempo = text.match(/(\d+)\s*bpm/);
    const part = cast.findIndex(s => text.includes(s.toLowerCase()));
    const instrument = instruments.findIndex(s => text.includes(s.toLowerCase()));
    const patch: Partial<Piece> = {};
    if (tempo) patch.bpm = Math.max(45, Math.min(180, Number(tempo[1])));
    if (/gentl|soft|quiet/.test(text)) patch.volume = 35;
    if (/louder|strong/.test(text)) patch.volume = 90;
    if (part !== -1) patch.voices = p.voices.map((v, i) => i === part ? !/\b(mute|stop|remove)\b/.test(text) : v);
    if (instrument !== -1) {
      const pattern = instrument === 2 ? [0, -1, 5, -1, 0, 1, 5, -1]
        : /nostalgic|sad|gentl|soft/.test(text) ? [5, 4, 3, 2, 1, -1, 2, 0] : [0, 2, 3, 5, 4, 3, 1, 2];
      patch.tracks = p.tracks.map((t, i) => i === instrument ? pattern : t);
      setTrack(instrument);
    }
    if (!Object.keys(patch).length) return toast('Try “soft piano”, “add drums”, “mute strings” or “96 bpm”.');
    edit(patch); setCommand('');
  }

  return <>
    <div className="hall" data-conduct={orchestra && !p.published}
      onPointerDown={e => { if (orchestra && !p.published) e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={e => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const r = e.currentTarget.getBoundingClientRect();
        const unit = (v: number) => Math.min(1, Math.max(0, v));
        edit({ bpm: 45 + Math.round(135 * unit((e.clientX - r.left) / r.width)), volume: Math.round(100 * unit((r.bottom - e.clientY) / r.height)) });
      }}>
      <Hall orchestra={orchestra} beat={live.beat}/>
      {orchestra && <i style={{ left: `${100 * (p.bpm - 45) / 135}%`, bottom: `${p.volume}%` }}/>}
    </div>
    <div className="room-controls">
      <button className="studio-pill primary" onClick={() => live.cue(!live.playing)}>{live.playing ? 'Stop' : orchestra ? 'Play score' : 'Play loop'}</button>
      {cast.map((name, i) => <button className="studio-pill" key={name}
        disabled={listening || orchestra && p.published} aria-pressed={orchestra ? p.voices[i] : track === i}
        onClick={() => {
          if (orchestra) edit({ voices: p.voices.map((v, j) => i === j ? !v : v) });
          else { setTrack(i); setRecording(false); setCursor(0); }
        }}>{name}</button>)}
    </div>
    {!orchestra && <div className="sequence" aria-label="Eight beats">
      {p.tracks[track].map((n, i) => <button key={i} className={i === live.beat ? 'lit' : ''}
        aria-label={`Beat ${i + 1}: ${names[n] ?? 'rest'}`} aria-current={recording && i === cursor ? 'step' : undefined}
        disabled={p.published || listening} onClick={() => key(n === 5 ? -1 : n + 1, i)}>{names[n] ?? '–'}</button>)}
    </div>}
    {!p.published && <>
      {!orchestra && <details className="edit-group">
        <summary>Record {instruments[track].toLowerCase()}</summary>
        <div className="room-controls">
          {keyOrder.map(i => <button className="studio-pill" disabled={listening} key={names[i]} onClick={() => key(i)}>{names[i]}</button>)}
          <button className="studio-pill" disabled={listening} aria-pressed={recording} onClick={() => { setRecording(!recording); setCursor(0); }}>{recording ? `Stop recording (${cursor}/8)` : 'Record notes'}</button>
          {track !== 2 && <button className="studio-pill" disabled={recording} onClick={() => {
            if (listening) { cancel.current?.(); setListening(false); } else void hum();
          }}>{listening ? 'Stop humming' : 'Hum a phrase'}</button>}
        </div>
        <p>Tap a beat to change it, or record eight keys. Humming estimates the nearest notes on this device.</p>
      </details>}
      {orchestra && <YourRecording p={p} live={live}/>}
      {orchestra && <p>Drag across the hall for tempo, up for volume. Select a section to mute it.</p>}
      <details className="edit-group" open={orchestra}>
      <summary>Arrange · {p.bpm} bpm</summary>
      {orchestra && <Conduct edit={edit} live={live} names2={cast}/>}
      <div className="room-controls">
        <label>Tempo · {p.bpm} bpm<input type="range" min={45} max={180} value={p.bpm} onChange={e => edit({ bpm: e.target.valueAsNumber })}/></label>
        <label>Volume · {p.volume}%<input type="range" min={0} max={100} value={p.volume} onChange={e => edit({ volume: e.target.valueAsNumber })}/></label>
      </div>
      <form className="room-controls" onSubmit={e => { e.preventDefault(); interpret(); }}>
        <input aria-label="Arrange the score" placeholder={orchestra ? 'Bring in the strings more gently' : 'Add soft piano at 96 bpm'} value={command} onChange={e => setCommand(e.target.value)}/>
        <button className="studio-pill" disabled={listening}>Arrange</button>
      </form>
      </details>
    </>}
  </>;
}
