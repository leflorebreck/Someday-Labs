import type { Piece } from './program';
import { play as playSample, prime as primeSamples } from './sampler';

// Stored note indices must never reorder — pieces persist them.
// 0-5 are the original pentatonic; 6-10 extend the range so real
// themes (a tenth span, leading tones) can be hummed in.
// 11-17 add the chromatics Yoda's Theme and Amore mio aiutami need.
export const pitches = [261.63, 293.66, 329.63, 392, 440, 523.25, 349.23, 493.88, 587.33, 659.25, 783.99,
  311.13, 369.99, 415.30, 466.16, 554.37, 622.25, 698.46];
export const names = ['C', 'D', 'E', 'G', 'A', 'High C', 'F', 'B', 'High D', 'High E', 'High G',
  'E♭', 'F♯', 'A♭', 'B♭', 'High D♭', 'High E♭', 'High F'];
// keyboard left→right, by pitch height — full chromatic C4→G5
export const keyOrder = [0, 1, 11, 2, 6, 12, 3, 13, 4, 14, 7, 5, 15, 8, 16, 9, 17, 10];
// midi note per index, aligned with `pitches`
export const midis = [60, 62, 64, 67, 69, 72, 65, 71, 74, 76, 79, 63, 66, 68, 70, 73, 75, 77];
export const instruments = ['Piano', 'Guitar', 'Drums'];
export const sections = ['Strings', 'Winds', 'Bass'];

export type TimbreName = 'piano' | 'guitar' | 'drums' | 'strings' | 'horn' | 'winds' | 'vibes' | 'bass';
interface Partial { wave: OscillatorType; ratio: number; gain: number }
interface Timbre {
  partials: Partial[];
  attack: number;
  decay: number;
  lp?: number;                 // lowpass Hz
  vib?: [number, number];      // rate Hz, depth cents
  trem?: [number, number];     // rate Hz, depth 0-1
  drum?: boolean;
}
// Small additive bank — the instruments the pieces actually call for.
const timbres: Record<TimbreName, Timbre> = {
  piano: { partials: [{ wave: 'triangle', ratio: 1, gain: 1 }, { wave: 'sine', ratio: 2, gain: .3 }, { wave: 'sine', ratio: 3, gain: .12 }], attack: .004, decay: .7 },
  guitar: { partials: [{ wave: 'sawtooth', ratio: 1, gain: .6 }, { wave: 'triangle', ratio: 2, gain: .25 }], attack: .005, decay: .45, lp: 2400 },
  drums: { partials: [], attack: .002, decay: .18, drum: true },
  strings: { partials: [{ wave: 'sawtooth', ratio: 1, gain: .45 }, { wave: 'sawtooth', ratio: 1.007, gain: .35 }, { wave: 'sawtooth', ratio: .993, gain: .35 }, { wave: 'triangle', ratio: 2, gain: .12 }], attack: .15, decay: 1.05, lp: 1500, vib: [5.4, 7] },
  horn: { partials: [{ wave: 'sawtooth', ratio: 1, gain: .8 }, { wave: 'sawtooth', ratio: 1.004, gain: .4 }, { wave: 'sine', ratio: .5, gain: .35 }, { wave: 'triangle', ratio: 2, gain: .15 }], attack: .1, decay: 1, lp: 850, vib: [4.6, 5] },
  winds: { partials: [{ wave: 'sine', ratio: 1, gain: 1 }, { wave: 'sine', ratio: 2, gain: .14 }, { wave: 'triangle', ratio: 1, gain: .18 }], attack: .09, decay: .9, vib: [5.2, 9] },
  vibes: { partials: [{ wave: 'sine', ratio: 1, gain: 1 }, { wave: 'sine', ratio: 4.01, gain: .26 }, { wave: 'sine', ratio: 9.9, gain: .05 }], attack: .003, decay: 1.5, trem: [5.5, .5] },
  bass: { partials: [{ wave: 'sine', ratio: 1, gain: 1 }, { wave: 'triangle', ratio: 1, gain: .55 }, { wave: 'sine', ratio: 2, gain: .12 }], attack: .008, decay: .55 },
};

function synth(ctx: AudioContext, pan: StereoPannerNode, inst: Timbre, hz: number, volume: number) {
  const t = ctx.currentTime;
  const amp = ctx.createGain();
  amp.connect(pan);
  const life = inst.attack + inst.decay;
  const norm = inst.partials.reduce((s, p) => s + p.gain, 0) || 1;
  const peak = .0032 * volume / Math.sqrt(norm);
  amp.gain.setValueAtTime(0, t);
  amp.gain.linearRampToValueAtTime(peak, t + inst.attack);
  amp.gain.exponentialRampToValueAtTime(.00001, t + life);
  if (inst.trem) {
    const lfo = ctx.createOscillator(), depth = ctx.createGain();
    lfo.frequency.value = inst.trem[0];
    depth.gain.value = peak * inst.trem[1];
    lfo.connect(depth).connect(amp.gain);
    lfo.start(t); lfo.stop(t + life + .1);
  }
  let dest: AudioNode = amp;
  if (inst.lp) {
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = inst.lp; f.Q.value = .5;
    f.connect(amp); dest = f;
  }
  for (const p of inst.partials) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = p.wave;
    o.frequency.value = hz * p.ratio;
    g.gain.value = p.gain;
    o.connect(g).connect(dest);
    if (inst.vib) {
      const lfo = ctx.createOscillator(), depth = ctx.createGain();
      lfo.frequency.value = inst.vib[0];
      depth.gain.value = inst.vib[1];
      lfo.connect(depth).connect(o.detune);
      lfo.start(t); lfo.stop(t + life + .1);
    }
    o.start(t); o.stop(t + life + .1);
  }
}

export function sound(ctx: AudioContext, track: number, n: number, volume: number, timbre: TimbreName = 'piano', mul = 1, dur = .5) {
  if (!(n >= 0)) return;
  const inst = timbres[timbre];
  const t = ctx.currentTime;
  const pan = ctx.createStereoPanner();
  pan.pan.value = [-.48, .5, 0][track];
  if (!inst.drum) {
    // a real sample answers when its zone is decoded; synth otherwise
    const midi = midis[n] + Math.round(12 * Math.log2(mul));
    if (playSample(ctx, pan, timbre, midi, volume, dur)) {
      pan.connect(ctx.destination);
      return;
    }
  }
  const amp = ctx.createGain();
  amp.connect(pan).connect(ctx.destination);
  if (inst.drum) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(.0015 * volume, t + .004);
    g.gain.exponentialRampToValueAtTime(.00001, t + .18);
    g.connect(amp);
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(130 + n * 50, t);
    o.frequency.exponentialRampToValueAtTime(38, t + .14);
    o.connect(g); o.start(t); o.stop(t + .2);
    return;
  }
  const hz = pitches[n] * mul;
  synth(ctx, pan, inst, hz, volume);
}

// Score playback — arbitrary midi at an arbitrary pan, for decoded
// scores whose parts don't sit on the three music-room tracks.
export function soundMidi(ctx: AudioContext, panX: number, midi: number, volume: number, timbre: TimbreName = 'piano', dur = .5) {
  const pan = ctx.createStereoPanner();
  pan.pan.value = panX;
  if (playSample(ctx, pan, timbre, midi, volume, dur)) {
    pan.connect(ctx.destination);
    return;
  }
  synth(ctx, pan, timbres[timbre], 440 * Math.pow(2, (midi - 69) / 12), volume);
}

const octaves = [[1, .5, 1], [.5, 1, .25]];

export function playStep(ctx: AudioContext, p: Piece, step: number, orchestra: boolean, focus = -1) {
  const cast: TimbreName[] = orchestra
    ? (p.timbres ?? ['strings', 'winds', 'bass'])
    : [instruments[0], instruments[1], instruments[2]].map(s => s.toLowerCase() as TimbreName);
  const dur = 30 / p.bpm + .2;
  const mul = octaves[+orchestra];
  // get the samples moving before they're needed
  primeSamples(ctx, cast, p.tracks.flatMap((t, i) => t.filter(n => n >= 0).map(n => midis[n] + Math.round(12 * Math.log2(mul[i])))));
  p.tracks.forEach((track, i) => {
    if (orchestra && !p.voices[i]) return;
    const note = orchestra && track.every(n => n < 0) ? p.tracks[0][i === 2 ? step - step % 4 : step] : track[step];
    // the conductor's spotlight: the section under the hand comes
    // forward, the others sit back (a gesture, not a score edit)
    const v = focus < 0 || i === focus ? Math.min(140, focus < 0 ? p.volume : p.volume * 1.5) : p.volume * .6;
    sound(ctx, i, note, v, cast[i], mul[i], dur);
  });
}

// Estimate a monophonic hum from the first strong autocorrelation peak.
// Only note numbers are kept, never the microphone signal.
export function pitch(samples: Float32Array, rate: number) {
  let best = .72, period = 0;
  for (let lag = Math.floor(rate / 600); lag < rate / 85; lag++) {
    let sum = 0, energy = 0;
    for (let i = 0; i < samples.length - lag; i++) {
      const a = samples[i], b = samples[i + lag];
      sum += 2 * a * b;
      energy += a * a + b * b;
    }
    const correlation = energy > .3 ? sum / energy : 0;
    if (correlation > best) { best = correlation; period = lag; }
    else if (period && correlation < best - .04) break;
  }
  if (!period) return -1;
  let frequency = rate / period;
  while (frequency < 254) frequency *= 2;
  return pitches.reduce((best, hz, i) => Math.abs(hz - frequency) < Math.abs(pitches[best] - frequency) ? i : best, 0);
}
