// PREVIEW SOUND — a quiet, scripted soundscape. No assets:
// arrival chime = detuned sine choir, applause = a crowd of
// filtered noise grains, laugh = a low swell, all through one
// master gain. The context stays suspended until the first user
// gesture (autoplay policy); every cue is a no-op before then.

export interface Soundscape {
  /** call from any user-gesture handler — resumes the context */
  ensure(): void;
  setMuted(m: boolean): void;
  muted(): boolean;
  /** the arrival — one warm chord, two seconds */
  arrival(): void;
  /** a crowd ripple — applause or a laugh, radial feel */
  applause(strength?: number): void;
  laugh(): void;
  /** a soft confirm — door opening, action taken */
  chime(): void;
  /** a low knock — a door that stays shut */
  knock(): void;
  /** one piece of a creation settling into place — pitch rises per piece */
  settle(step?: number): void;
  /** the materialize begins — a low warm bloom */
  bloom(): void;
  /** continuous near-silent air — starts after first gesture */
  ambience(): void;
  dispose(): void;
}

export function createSoundscape(): Soundscape {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let noiseBuf: AudioBuffer | null = null;
  let isMuted = false;
  let ambOn = false;

  const ensure = () => {
    if (!ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = isMuted ? 0 : 1;
      master.connect(ctx.destination);
      // 2s white noise buffer, reused by every noise cue
      const len = ctx.sampleRate * 2;
      noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === 'suspended') void ctx.resume();
  };

  const tone = (freq: number, t0: number, dur: number, gain: number, type: OscillatorType = 'sine') => {
    if (!ctx || !master) return;
    const o = ctx.createOscillator();
    o.type = type; o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + dur * 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(master);
    o.start(t0); o.stop(t0 + dur + 0.05);
  };

  const clap = (t0: number, gain: number) => {
    if (!ctx || !master || !noiseBuf) return;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.playbackRate.value = 0.9 + Math.random() * 0.25;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1200 + Math.random() * 2400;
    bp.Q.value = 0.9 + Math.random();
    const g = ctx.createGain();
    const decay = 0.05 + Math.random() * 0.06;
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + decay);
    src.connect(bp); bp.connect(g); g.connect(master);
    src.start(t0, Math.random() * 1.4); src.stop(t0 + decay + 0.05);
  };

  const swell = (t0: number, dur: number, freq: number, gain: number) => {
    if (!ctx || !master || !noiseBuf) return;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf; src.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + dur * 0.4);
    g.gain.linearRampToValueAtTime(0, t0 + dur);
    src.connect(lp); lp.connect(g); g.connect(master);
    src.start(t0); src.stop(t0 + dur + 0.05);
  };

  return {
    ensure,
    setMuted(m) { isMuted = m; if (master && ctx) master.gain.linearRampToValueAtTime(m ? 0 : 1, ctx.currentTime + 0.15); },
    muted: () => isMuted,
    arrival() {
      ensure(); if (!ctx) return;
      const t = ctx.currentTime + 0.02;
      // a warm open chord — C major add9, voices staggered like breath
      const notes = [261.6, 329.6, 392.0, 587.3];
      notes.forEach((f, i) => {
        tone(f * (1 + (i % 2 ? 0.0015 : -0.0015)), t + i * 0.09, 2.2, 0.045);
        tone(f * 0.5, t + i * 0.09, 2.6, 0.02);
      });
    },
    applause(strength = 1) {
      ensure(); if (!ctx) return;
      const t = ctx.currentTime + 0.02;
      const n = Math.round(42 * strength);
      for (let i = 0; i < n; i++) clap(t + Math.random() * 1.6 * (1 / Math.max(0.4, strength)), 0.05 + Math.random() * 0.06 * strength);
      swell(t, 1.8, 900, 0.05 * strength);
    },
    laugh() {
      ensure(); if (!ctx) return;
      const t = ctx.currentTime + 0.02;
      // three falling "ha" swells — laughter reads as rhythm, not pitch
      for (let i = 0; i < 3; i++) {
        swell(t + i * 0.28, 0.34, 1400 - i * 250, 0.07);
        tone(420 - i * 60, t + i * 0.28, 0.22, 0.015, 'triangle');
      }
      for (let i = 0; i < 14; i++) clap(t + 0.9 + Math.random() * 0.8, 0.02);
    },
    chime() {
      ensure(); if (!ctx) return;
      const t = ctx.currentTime + 0.02;
      tone(784, t, 0.7, 0.05); tone(1174.7, t + 0.07, 0.9, 0.035);
    },
    knock() {
      ensure(); if (!ctx) return;
      const t = ctx.currentTime + 0.02;
      tone(96, t, 0.12, 0.12, 'sine');
      tone(72, t + 0.16, 0.14, 0.1, 'sine');
    },
    settle(step = 0) {
      ensure(); if (!ctx) return;
      const t = ctx.currentTime + 0.02;
      // a soft landing thud + a little daylight ping, pitched up per piece
      tone(150 + step * 22, t, 0.22, 0.055, 'sine');
      tone(880 + step * 70, t + 0.04, 0.4, 0.018);
    },
    bloom() {
      ensure(); if (!ctx) return;
      const t = ctx.currentTime + 0.02;
      swell(t, 1.6, 560, 0.05);
      tone(392, t, 1.3, 0.02);
      tone(523.25, t + 0.3, 1.3, 0.018);
    },
    ambience() {
      if (ambOn) return;
      ensure(); if (!ctx || !master || !noiseBuf) return;
      ambOn = true;
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf; src.loop = true;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 320; lp.Q.value = 0.4;
      const g = ctx.createGain(); g.gain.value = 0.012;
      // slow LFO on the filter — wind, not static
      const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07;
      const lfoG = ctx.createGain(); lfoG.gain.value = 120;
      lfo.connect(lfoG); lfoG.connect(lp.frequency);
      src.connect(lp); lp.connect(g); g.connect(master);
      src.start(); lfo.start();
    },
    dispose() { void ctx?.close(); ctx = null; master = null; },
  };
}
