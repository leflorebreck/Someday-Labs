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

// House themes — short incipit sketches, diatonic approximations of
// the famous openings (our palette has no chromatics; the real
// scores are chromatic/Lydian). Melodies copyright their composers;
// these teach the orchestra, not reproduce the scores.
export const themes: Piece[] = [
  {
    id: 'theme-yoda', title: "Yoda's Theme (sketch)", credit: 'J. Williams · sketch', room: 'Orchestra',
    updated: 0, published: false, bpm: 66, volume: 60, voices: [true, true, true],
    // the pastoral rising arc — E→B fifths with the Lydian lift
    tracks: [
      [2, 3, 7, 5, 8, 5, 7, 4, 3, 4, 7, 5, 8, 9, 8, 7],
      [-1, -1, 5, -1, -1, -1, 5, -1, -1, -1, 5, -1, -1, -1, 9, -1],
      [0, -1, -1, -1, 4, -1, -1, -1, 0, -1, -1, -1, 2, -1, -1, -1],
    ],
    chapters: [], choices: [], shots: [shot('A quiet theme for a small green master.')],
  },
  {
    id: 'theme-amore', title: 'Amore mio aiutami (sketch)', credit: 'P. Piccioni · sketch', room: 'Orchestra',
    updated: 0, published: false, bpm: 60, volume: 65, voices: [true, true, true],
    // Piccioni's chromatic descent, flattened to the diatonic palette
    tracks: [
      [1, 2, 7, 0, 3, 4, 2, 6, 0, 1, 4, 7, 6, 3, 1, 2],
      [-1, -1, 0, -1, -1, -1, 0, -1, -1, -1, 0, -1, -1, -1, 0, -1],
      [0, -1, -1, -1, 3, -1, -1, -1, 0, -1, -1, -1, 3, -1, -1, -1],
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
    localStorage.setItem(programKey + p.id, JSON.stringify(p));
    // same-tab listeners — 'storage' only fires on OTHER documents
    window.dispatchEvent(new Event('someday:pieces'));
    return true;
  } catch { return false; }
}

export function piecePath(p: Piece, room = p.room) {
  return `/center/${room.toLowerCase()}?piece=${encodeURIComponent(p.id)}`;
}
