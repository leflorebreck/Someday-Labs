// Decode a machine-readable score — Standard MIDI File or uncompressed
// MusicXML — into note events the orchestra performs. The visitor's own
// file; the decoded score stays in IndexedDB on this device.
export interface ScoreNote { t: number; dur: number; midi: number; vel: number }
export interface ScorePart { name: string; timbre: string; notes: ScoreNote[] }
export interface ScoreData { bpm: number; beats: number; parts: ScorePart[]; tempos: { beat: number; bpm: number }[] }

// Score-beats → seconds through the tempo map (rubato preserved).
export function secAt(s: ScoreData, beat: number) {
  let sec = 0, prev = 0, bpm = s.tempos[0]?.bpm ?? s.bpm;
  for (const seg of s.tempos) {
    if (seg.beat >= beat) break;
    sec += (seg.beat - prev) * 60 / bpm;
    prev = seg.beat; bpm = seg.bpm;
  }
  return sec + (beat - prev) * 60 / bpm;
}

// GM program → our timbre bank
export function gmTimbre(program: number): string {
  if (program >= 0 && program <= 7) return 'piano';
  if (program >= 8 && program <= 15) return program === 11 ? 'vibes' : 'piano';
  if (program >= 24 && program <= 31) return 'guitar';
  if (program >= 32 && program <= 39) return 'bass';
  if (program >= 40 && program <= 51) return 'strings';
  if (program >= 56 && program <= 63) return program === 60 || program === 61 ? 'horn' : 'horn';
  if (program >= 64 && program <= 79) return 'winds';
  return 'piano';
}

const instrumentTimbre = (name: string): string => {
  const s = name.toLowerCase();
  if (/vibra|vibes/.test(s)) return 'vibes';
  if (/horn|brass|trumpet|trombon/.test(s)) return 'horn';
  if (/flute|oboe|clarinet|wind|piccolo|sax|bassoon/.test(s)) return 'winds';
  if (/violin|viola|cello|string|contrabass/.test(s)) return 'strings';
  if (/bass/.test(s)) return 'bass';
  if (/guitar/.test(s)) return 'guitar';
  return 'piano';
};

export function parseMidi(buf: ArrayBuffer): ScoreData | null {
  const v = new DataView(buf);
  const str = (o: number, n: number) => String.fromCharCode(...new Uint8Array(buf, o, n));
  if (buf.byteLength < 14 || str(0, 4) !== 'MThd') return null;
  const tracks = v.getUint16(10), division = v.getUint16(12);
  if (division & 0x8000) return null; // SMPTE timing — rare, skip
  let bpm = 120;
  const tempos: { beat: number; bpm: number }[] = [];
  const parts: ScorePart[] = [];
  let off = 8 + v.getUint32(4);
  for (let t = 0; t < tracks; t++) {
    if (str(off, 4) !== 'MTrk') break;
    const end = off + 8 + v.getUint32(off + 4);
    let pos = off + 8, tick = 0, status = 0, channel = -1, program = 0;
    let name = '';
    const open = new Map<number, { t: number; vel: number }>();
    const notes: ScoreNote[] = [];
    const chanProgram = new Map<number, number>(), chanNotes = new Map<number, ScoreNote[]>();
    const varint = () => { let n = 0, b: number; do { b = v.getUint8(pos++); n = (n << 7) | (b & 0x7f); } while (b & 0x80); return n; };
    const closeNote = (key: number, at: number, list = notes) => {
      const o = open.get(key);
      if (o) { list.push({ t: o.t / division, dur: Math.max(.05, (at - o.t) / division), midi: key % 128, vel: o.vel }); open.delete(key); }
    };
    while (pos < end) {
      tick += varint();
      let e = v.getUint8(pos);
      if (e < 0x80) e = status; else { status = e; pos++; }
      const kind = e & 0xf0, ch = e & 0x0f;
      if (kind === 0x90 || kind === 0x80) {
        const midi = v.getUint8(pos++), vel = v.getUint8(pos++);
        if (channel === -1) channel = ch;
        if (chanProgram.get(ch) !== undefined && chanProgram.get(ch) !== program) {
          // multi-channel track: bucket notes per channel
          if (!chanNotes.has(ch)) chanNotes.set(ch, []);
        }
        const list = chanNotes.get(ch) ?? notes;
        if (kind === 0x90 && vel > 0) open.set(ch * 128 + midi, { t: tick, vel });
        else closeNote(ch * 128 + midi, tick, list);
      } else if (kind === 0xc0) {
        program = v.getUint8(pos++);
        chanProgram.set(ch, program);
      } else if (kind === 0xd0) pos++;
      else if (e === 0xff) {
        const type = v.getUint8(pos++), len = varint();
        if (type === 0x51) tempos.push({ beat: tick / division, bpm: 60000000 / (((v.getUint8(pos) << 16) | (v.getUint8(pos + 1) << 8) | v.getUint8(pos + 2)) || 500000) });
        if (type === 0x03 && !name) name = str(pos, len).replace(/\0.*$/, '');
        pos += len;
      } else if (e === 0xf0 || e === 0xf7) { pos += varint(); }
      else if (kind === 0xa0 || kind === 0xb0 || kind === 0xe0) pos += 2;
      else pos++;
    }
    for (const key of [...open.keys()]) closeNote(key, tick, chanNotes.get(Math.floor(key / 128)) ?? notes);
    off = end;
    if (notes.length) parts.push({ name: name || `Part ${parts.length + 1}`, timbre: gmTimbre(program), notes });
    for (const [ch, list] of chanNotes) if (list.length) parts.push({ name: `Part ${parts.length + 1} · ch ${ch + 1}`, timbre: gmTimbre(chanProgram.get(ch) ?? program), notes: list });
  }
  const beats = Math.max(0, ...parts.flatMap(p => p.notes.map(n => n.t + n.dur)));
  // dedupe: format-1 files often repeat the tempo map in every track
  const seen = new Set<string>();
  tempos.sort((a, b) => a.beat - b.beat).forEach(t => { t.bpm = Math.round(t.bpm * 100) / 100; });
  const map = tempos.filter(t => { const k = `${t.beat}:${t.bpm}`; if (seen.has(k)) return false; seen.add(k); return true; });
  if (map.length) bpm = map[0].bpm;
  return parts.length ? { bpm, beats, parts, tempos: map } : null;
}

const semitones: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export function parseMusicXML(text: string): ScoreData | null {
  const doc = new DOMParser().parseFromString(text, 'text/xml');
  if (!doc.querySelector('part-list')) return null;
  const partNames = [...doc.querySelectorAll('part-list > score-part')].map(p => ({
    id: p.getAttribute('id') ?? '',
    name: p.querySelector('part-name')?.textContent?.trim() || 'Part',
  }));
  let bpm = 0;
  const parts: ScorePart[] = [];
  for (const part of doc.querySelectorAll('score-partwise > part, partwise > part, part')) {
    const meta = partNames.find(n => n.id === part.getAttribute('id'));
    let divisions = 1, beat = 0, lastDur = 0;
    const notes: ScoreNote[] = [], tied = new Map<number, number>();
    for (const el of part.querySelectorAll('measure > *')) {
      if (el.tagName === 'attributes') {
        const d = el.querySelector('divisions');
        if (d) divisions = Number(d.textContent) || 1;
      } else if (el.tagName === 'direction') {
        const tempo = el.querySelector('sound[tempo]')?.getAttribute('tempo');
        if (tempo && !bpm) bpm = Number(tempo);
      } else if (el.tagName === 'sound') {
        const tempo = el.getAttribute('tempo');
        if (tempo && !bpm) bpm = Number(tempo);
      } else if (el.tagName === 'forward') {
        beat += Number(el.querySelector('duration')?.textContent ?? 0) / divisions;
      } else if (el.tagName === 'backup') {
        beat -= Number(el.querySelector('duration')?.textContent ?? 0) / divisions;
      } else if (el.tagName === 'note') {
        const dur = Number(el.querySelector('duration')?.textContent ?? 0) / divisions;
        const isChord = !!el.querySelector('chord');
        const rest = !!el.querySelector('rest');
        const start = isChord ? beat - lastDur : beat;
        if (!isChord) lastDur = dur;
        if (!rest) {
          const p = el.querySelector('pitch');
          const step = p?.querySelector('step')?.textContent ?? 'C';
          const alter = Number(p?.querySelector('alter')?.textContent ?? 0);
          const octave = Number(p?.querySelector('octave')?.textContent ?? 4);
          const midi = (octave + 1) * 12 + (semitones[step] ?? 0) + alter;
          const tie = el.querySelector('tie[type="stop"]') ? 'stop' : el.querySelector('tie[type="start"]') ? 'start' : '';
          if (tie === 'stop' && tied.has(midi)) {
            const i = tied.get(midi)!;
            notes[i].dur += dur; tied.delete(midi);
            if (el.querySelector('tie[type="start"]')) tied.set(midi, i);
          } else {
            notes.push({ t: start, dur: dur || .25, midi, vel: 90 });
            if (tie === 'start') tied.set(midi, notes.length - 1);
          }
        }
        if (!isChord) beat += dur;
      }
    }
    const name = meta?.name ?? `Part ${parts.length + 1}`;
    if (notes.length) parts.push({ name, timbre: instrumentTimbre(name), notes });
  }
  const beats = Math.max(0, ...parts.flatMap(p => p.notes.map(n => n.t + n.dur)));
  const out = { bpm: bpm || 100, beats, parts, tempos: [] as { beat: number; bpm: number }[] };
  if (bpm) out.tempos = [{ beat: 0, bpm: out.bpm }];
  return parts.length ? out : null;
}

export async function decodeScore(file: File): Promise<ScoreData | null> {
  if (/\.(mid|midi)$/i.test(file.name)) return parseMidi(await file.arrayBuffer());
  return parseMusicXML(await file.text());
}
