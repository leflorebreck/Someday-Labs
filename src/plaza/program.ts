import { rooms, type Room } from '../shell/route';

export interface Shot {
  caption: string;
  project: string;
  zoom: number;
  pan: number;
  character: string;
}

export interface Piece {
  id: string;
  title: string;
  credit: string;
  parent?: string;
  room: Room;
  updated: number;
  published: boolean;
  bpm: number;
  volume: number;
  tracks: number[][];
  voices: boolean[];
  timbres?: import('./score').TimbreName[];
  sections?: string[];
  scoreId?: string;
  score?: import('./scoreFile').ScoreData;
  chapters: string[];
  choices: string[];
  shots: Shot[];
}

export const shot = (caption = ''): Shot => ({ caption, project: '', zoom: 1, pan: 0, character: '' });
export const sample: Piece = {
  id: 'last-light', title: 'Last Light', credit: 'Someday', room: 'Music', updated: 0, published: false,
  bpm: 84, volume: 65, voices: [true, true, true],
  tracks: [[0, 2, 3, 4, 3, 2, 1, 3], Array(8).fill(-1), Array(8).fill(-1)],
  chapters: [
    'One match left. Through the salt on the glass, Nell saw a sail. Then she heard a knock at the lighthouse door.',
    'Nell lit the lamp. The sail turned for home. Downstairs, a wet dog shook off the sea and settled in to wait for its captain.',
    'Nell opened the door. Her father stood there with a box of matches. “I saw your sail,” she said. “Then who,” he asked, “is out in my boat?”',
  ],
  choices: ['Light the lamp', 'Open the door'],
  shots: ['The sun slips toward the water.', 'The lighthouse sends a beam across the bay.', 'A single sail reaches the sheltered cove.'].map(shot),
};

// House themes — the actual opening melodies, transcribed onto our
// chromatic palette (indices into score.ts `pitches`; -1 = rest).
// Melodies © their composers; only the opening phrases are carried.
export const themes: Piece[] = [
  {
    id: 'yoda', title: "Yoda's Theme", credit: 'J. Williams', room: 'Orchestra',
    updated: 0, published: false, bpm: 66, volume: 60, voices: [true, true, true],
    timbres: ['horn', 'strings', 'bass'], sections: ['Horn', 'Strings', 'Bass'],
    // the horn incipit: A A A G F Eb E F# G — then the second call;
    // strings hold the pad under it, bass walks the roots
    tracks: [
      [4, 4, 4, 3, 6, 11, 2, 12, 3, 4, 4, 4, 3, 6, 11, 12],
      [9, -1, -1, -1, 5, -1, -1, -1, 9, -1, -1, -1, 8, -1, -1, -1],
      [4, -1, -1, -1, 6, -1, -1, -1, 4, -1, -1, -1, -1, -1, 11, -1],
    ],
    chapters: [], choices: [], shots: [shot('A quiet theme for a small green master.')],
  },
  {
    id: 'amore-mio-aiutami', title: 'Amore mio aiutami', credit: 'P. Piccioni', room: 'Orchestra',
    updated: 0, published: false, bpm: 58, volume: 65, voices: [true, true, true],
    timbres: ['vibes', 'strings', 'bass'], sections: ['Vibraphone', 'Strings', 'Bass'],
    // the lounge sigh: C / G Ab C Eb G / F / G Ab C Eb / Db C Bb C
    tracks: [
      [5, 3, 13, 5, 16, 10, 17, -1, 3, 13, 5, 16, 15, 5, 14, 5],
      [-1, -1, -1, -1, -1, 16, -1, -1, -1, -1, -1, -1, 16, -1, -1, -1],
      [0, -1, -1, -1, -1, -1, -1, -1, 13, -1, -1, -1, -1, -1, -1, -1],
    ],
    chapters: [], choices: [], shots: [shot('A melancholy film theme, long-lined and tender.')],
  },
];

export const programKey = 'someday.culture.v1.';
export function readPiece(id: string): Piece | null {
  try {
    const p = JSON.parse(localStorage.getItem(programKey + id) ?? 'null');
    if (p?.id === id && rooms.includes(p.room) && typeof p.title === 'string' && typeof p.credit === 'string'
      && p.tracks?.length === 3 && p.tracks.every((t: number[]) => Array.isArray(t) && (t.length === 8 || t.length === 16))
      && Array.isArray(p.shots) && p.shots.length && Array.isArray(p.chapters) && Array.isArray(p.choices)
      && Array.isArray(p.voices)) return p;
  } catch { /* unavailable storage */ }
  return null;
}

export function program() {
  const result: Piece[] = [];
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(programKey)) continue;
      const piece = readPiece(key.slice(programKey.length));
      if (piece) result.push(piece);
    }
  } catch { /* private mode */ }
  return result.sort((a, b) => b.updated - a.updated);
}

export function storePiece(p: Piece) {
  try {
    // the decoded score body lives in IndexedDB, keyed by scoreId —
    // the localStorage record only carries the marker
    const { score: _score, ...rest } = p;
    localStorage.setItem(programKey + p.id, JSON.stringify(rest));
    // same-tab listeners — 'storage' only fires on OTHER documents
    window.dispatchEvent(new Event('someday:pieces'));
    return true;
  } catch { return false; }
}

export function piecePath(p: Piece, room = p.room) {
  return `/center/${room.toLowerCase()}?piece=${encodeURIComponent(p.id)}`;
}
