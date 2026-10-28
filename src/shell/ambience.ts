// AMBIENCE — original procedural audio for the Someday shell.
// No samples, no libraries: two detuned oscillators through a slow
// filter for the world bed, filtered noise for weather. Created on
// the first user gesture (autoplay policy), muted by pref.

export interface AmbienceState { muted: boolean; volume: number }
const KEY = 'someday.audio';

export function loadAudioPrefs(): AmbienceState {
  try {
    const o = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return { muted: o.muted === true, volume: typeof o.volume === 'number' ? o.volume : 0.6 };
  } catch { return { muted: false, volume: 0.6 }; }
}
export function saveAudioPrefs(s: AmbienceState) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode */ }
}

class Ambience {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private pad: GainNode | null = null;
  private noise: GainNode | null = null;
  private weatherBus: BiquadFilterNode | null = null;
  private started = false;
  state: AmbienceState = loadAudioPrefs();

  /** call from any user gesture — starts the graph once. */
  ensure() {
    if (this.started || typeof AudioContext === 'undefined') return;
    try {
      const ctx = new AudioContext();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.state.muted ? 0 : this.state.volume * 0.14;
      this.master.connect(ctx.destination);

      // the bed — two detuned sines beating slowly, a fifth apart
      this.pad = ctx.createGain(); this.pad.gain.value = 0.5;
      const padFilter = ctx.createBiquadFilter();
      padFilter.type = 'lowpass'; padFilter.frequency.value = 620; padFilter.Q.value = 0.4;
      this.pad.connect(padFilter); padFilter.connect(this.master);
      for (const [freq, g] of [[110, 0.5], [164.8, 0.32], [220.5, 0.18]] as const) {
        const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = freq;
        const og = ctx.createGain(); og.gain.value = g;
        o.connect(og); og.connect(this.pad); o.start();
        // a very slow drift keeps it alive without melody
        const lfo = ctx.createOscillator(); lfo.frequency.value = 0.05 + Math.random() * 0.05;
        const lg = ctx.createGain(); lg.gain.value = 2.4;
        lfo.connect(lg); lg.connect(o.frequency); lfo.start();
      }

      // weather noise — white noise through a bandpass; gain is set
      // by mood() so silence is honest, not a quiet loop
      const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      this.weatherBus = ctx.createBiquadFilter();
      this.weatherBus.type = 'bandpass'; this.weatherBus.frequency.value = 900; this.weatherBus.Q.value = 0.35;
      this.noise = ctx.createGain(); this.noise.gain.value = 0;
      src.connect(this.weatherBus); this.weatherBus.connect(this.noise); this.noise.connect(this.master);
      src.start();
      this.started = true;
    } catch { /* audio unavailable — silent is honest */ }
  }

  /** mood follows the world's real weather/light — 0..1 rain, cold, dark */
  mood(opts: { rain?: number; night?: boolean }) {
    if (!this.started) return;
    const t = this.ctx!.currentTime;
    this.noise!.gain.setTargetAtTime(Math.min(1, (opts.rain ?? 0) * 0.9), t, 1.2);
    this.weatherBus!.frequency.setTargetAtTime(opts.night ? 480 : 900, t, 1.5);
    this.pad!.gain.setTargetAtTime(opts.night ? 0.34 : 0.5, t, 1.5);
  }

  setMuted(m: boolean) {
    this.state.muted = m; saveAudioPrefs(this.state);
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(m ? 0 : this.state.volume * 0.14, this.ctx.currentTime, 0.2);
  }
  setVolume(v: number) {
    this.state.volume = Math.max(0, Math.min(1, v)); saveAudioPrefs(this.state);
    if (this.master && this.ctx && !this.state.muted) this.master.gain.setTargetAtTime(this.state.volume * 0.14, this.ctx.currentTime, 0.2);
  }
}

export const ambience = new Ambience();
