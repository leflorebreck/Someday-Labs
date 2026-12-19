import { useEffect, useRef, useState } from 'react';
import { sharedWorldApproved } from '../state/flags';
import type { Room } from '../shell/route';
import { toast } from '../shell/toast';
import type { Piece } from './program';
import { playStep, soundMidi, type TimbreName } from './score';
import { secAt } from './scoreFile';

interface Clock { at: number; offset: number; playing: boolean }
const resting: Clock = { at: 0, offset: 0, playing: false };
export const canJam = () => sharedWorldApproved() && typeof BroadcastChannel !== 'undefined';

export function usePerformance(piece: Piece, room: Room) {
  const audio = useRef<AudioContext | null>(null);
  const channel = useRef<BroadcastChannel | null>(null);
  const clock = useRef(resting);
  const [elapsed, setElapsed] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [audible, setAudible] = useState(false);
  const [others, setOthers] = useState(0);
  const [claps, setClaps] = useState(0);
  const [focus, _setFocus] = useState(-1);
  const focusRef = useRef(-1);
  const setFocus = (i: number) => { focusRef.current = i; _setFocus(i); };
  const latest = useRef(piece);
  useEffect(() => { latest.current = piece; }, [piece]);
  const film = room === 'Film';
  const length = film ? piece.shots.length * 4 : Infinity;
  const duration = film ? Math.min(length, elapsed) : elapsed;
  const beat = playing ? Math.floor(duration * piece.bpm / 30) % piece.tracks[0].length : -1;
  const cursors = useRef<{ at: number; idx: number[] } | null>(null);

  function enableAudio() {
    try {
      const ctx = audio.current ??= new AudioContext();
      void ctx.resume().then(() => setAudible(true), () => toast('Your browser blocked audio.'));
      return ctx;
    } catch { toast('Audio is unavailable in this browser.'); return null; }
  }

  function apply(c: Clock) {
    clock.current = c;
    setPlaying(c.playing);
    setElapsed(c.offset);
  }

  function cue(play: boolean, offset = 0) {
    if (play) enableAudio();
    const c = { playing: play, offset, at: Date.now() };
    apply(c);
    channel.current?.postMessage({ type: 'cue', clock: c });
  }

  function applaud() {
    setClaps(n => n + 1);
    channel.current?.postMessage({ type: 'applause' });
  }

  useEffect(() => {
    if (!canJam()) return;
    const bus = new BroadcastChannel(`someday.performance.${piece.id}.${room}`);
    channel.current = bus;
    const id = crypto.getRandomValues(new Uint32Array(3)).join('-');
    const peers = new Map<string, number>();
    bus.onmessage = ({ data }) => {
      if (data.type === 'cue' || data.type === 'sync' && data.to === id && data.clock.at > clock.current.at) {
        apply(data.clock);
      } else if (data.type === 'applause') setClaps(n => n + 1);
      else if (data.type === 'leave') peers.delete(data.id);
      else if (data.type === 'hello' || data.type === 'here') {
        peers.set(data.id, Date.now());
        if (data.type === 'hello') {
          bus.postMessage({ type: 'here', id });
          if (clock.current.playing) bus.postMessage({ type: 'sync', clock: clock.current, to: data.id });
        }
      }
      setOthers(peers.size);
    };
    bus.postMessage({ type: 'hello', id });
    const pulse = setInterval(() => {
      bus.postMessage({ type: 'here', id });
      for (const [peer, time] of peers) if (Date.now() - time > 12000) peers.delete(peer);
      setOthers(peers.size);
    }, 3000);
    return () => {
      clearInterval(pulse);
      bus.postMessage({ type: 'leave', id });
      bus.close();
      channel.current = null;
    };
  }, [piece.id, room]);

  useEffect(() => () => { void audio.current?.close(); audio.current = null; }, []);
  useEffect(() => {
    if (!playing) return;
    // Derive the position from the shared start, not the number of timer
    // callbacks. A sleeping tab catches up without replaying missed beats.
    let last = -1;
    const tick = () => {
      const c = clock.current;
      if (!c.playing) return;
      const time = Math.max(0, c.offset + (Date.now() - c.at) / 1000);
      if (time >= length) { apply({ ...c, playing: false, offset: length }); return; }
      const p = latest.current;
      if (p.score && audio.current?.state === 'running') {
        // a decoded score: notes are on a tempo map (rubato kept), and
        // conducting scales the whole map — p.bpm / native bpm = rate.
        const score = p.score;
        const rate = p.bpm / score.bpm;
        const target = time * rate;   // score-seconds
        const cur = cursors.current ??= { at: -1, idx: score.parts.map(() => 0) };
        if (target < cur.at) { cur.idx = score.parts.map(() => 0); cur.at = target; }
        score.parts.forEach((part, i) => {
          const ns = part.notes;
          while (cur.idx[i] < ns.length && secAt(score, ns[cur.idx[i]].t) <= target) {
            const n = ns[cur.idx[i]++];
            if (!p.voices[i]) continue;
            const focus = focusRef.current;
            const group = Math.floor(i * 3 / Math.max(1, score.parts.length));
            const v = focus < 0 || group === focus ? Math.min(140, focus < 0 ? p.volume : p.volume * 1.5) : p.volume * .6;
            const pan = score.parts.length > 1 ? i / (score.parts.length - 1) * 1.4 - .7 : 0;
            soundMidi(audio.current!, pan, n.midi, v * n.vel / 100, part.timbre as TimbreName, (secAt(score, n.t + n.dur) - secAt(score, n.t)) / rate);
          }
        });
        cur.at = target;
        if (target >= secAt(score, score.beats)) apply({ ...c, playing: false, offset: 0 });
        else if (!film) setElapsed(time);
        if (film) setElapsed(time);
        return;
      }
      const step = Math.floor(time * p.bpm / 30);
      if (step !== last) {
        if (audio.current?.state === 'running')
          playStep(audio.current, p, step % p.tracks[0].length, room !== 'Music', focusRef.current);
        last = step;
        if (!film) setElapsed(time);
      }
      if (film) setElapsed(time);
    };
    const timer = setInterval(tick, 32);
    return () => clearInterval(timer);
  }, [playing, length, room, film]);
  return { enableAudio, cue, playing, duration, length, beat, audible, others, claps, applaud, focus, setFocus };
}

export type Performance = ReturnType<typeof usePerformance>;
