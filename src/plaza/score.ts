import type { Piece } from './program';

// Stored note indices must never reorder — pieces persist them.
// 0-5 are the original pentatonic; 6-10 extend the range so real
// themes (a tenth span, leading tones) can be hummed in.
export const pitches = [261.63, 293.66, 329.63, 392, 440, 523.25, 349.23, 493.88, 587.33, 659.25, 783.99];
export const names = ['C', 'D', 'E', 'G', 'A', 'High C', 'F', 'B', 'High D', 'High E', 'High G'];
// keyboard left→right, by pitch height
export const keyOrder = [0, 1, 2, 6, 3, 4, 7, 5, 8, 9, 10];
export const instruments = ['Piano', 'Guitar', 'Drums'];
export const sections = ['Strings', 'Winds', 'Bass'];

export function sound(ctx: AudioContext, track: number, n: number, volume: number, orchestra = false) {
  if (n < 0) return;
  const gain = ctx.createGain(), pan = ctx.createStereoPanner();
  pan.pan.value = [-.48, .5, 0][track];
  const t = ctx.currentTime;
  const drum = !orchestra && track === 2;
  const hz = pitches[n] * (orchestra ? [.5, 1, .25][track] : [1, .5, 1][track]);
  const length = drum ? .18 : orchestra ? .98 : .72;
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(.0015 * volume, t + (orchestra ? .1 : .006));
  gain.gain.exponentialRampToValueAtTime(.00001, t + length);
  gain.connect(pan).connect(ctx.destination);
  const tone = ctx.createOscillator();
  tone.type = drum || track === 0 && !orchestra ? 'sine' : 'triangle';
  tone.frequency.value = drum ? 130 + n * 50 : hz;
  if (drum) tone.frequency.exponentialRampToValueAtTime(38, t + .14);
  tone.connect(gain);
  tone.start(t); tone.stop(t + length);
}

export function playStep(ctx: AudioContext, p: Piece, step: number, orchestra: boolean, focus = -1) {
  p.tracks.forEach((track, i) => {
    if (orchestra && !p.voices[i]) return;
    const note = orchestra && track.every(n => n < 0) ? p.tracks[0][i === 2 ? step - step % 4 : step] : track[step];
    // the conductor's spotlight: the section under the hand comes
    // forward, the others sit back (a gesture, not a score edit)
    const v = focus < 0 || i === focus ? Math.min(140, focus < 0 ? p.volume : p.volume * 1.5) : p.volume * .6;
    sound(ctx, i, note, v, orchestra);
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
