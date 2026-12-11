// PREVIEW MAP — one city, eleven places. Every place is a named
// camera anchor in the same world; navigation is always a glide
// or a walk, never a load. Copy lives here too so world.ts stays
// geometry and Preview.tsx stays chrome.
//
// Coordinates: +X east, −Z north, y up. The island is a ~105 m
// disc floating over a cloud sea; the Center is the origin.

export type PlaceId =
  | 'arrival' | 'center' | 'now' | 'drift' | 'sound'
  | 'hood' | 'making' | 'cabin' | 'unveil' | 'live' | 'archive'
  // sub-places — reached by walking, not on the dots
  | 'nowInside' | 'tree' | 'newtoday' | 'org' | 'lot' | 'mineDoor';

export interface Anchor {
  pos: [number, number, number];
  tgt: [number, number, number];
  fov?: number;
}

export interface Place {
  id: PlaceId;
  name: string;
  sub: string;
  anchor: Anchor;
  /** the dot list excludes sub-places */
  dot: boolean;
  /** where walk mode resumes when the script ends */
  walkFrom?: Anchor;
}

export const PLACES: Record<PlaceId, Place> = {
  arrival: {
    id: 'arrival', name: 'Arrival', sub: 'first light', dot: true,
    // the intro's last frame — rail, deck, the risen sun over the sea
    anchor: { pos: [6, 2.0, 92.5], tgt: [200, 6, -150], fov: 52 },
  },
  center: {
    id: 'center', name: 'The Center', sub: 'a daylight world', dot: true,
    anchor: { pos: [0.6, 1.68, 13.6], tgt: [0, 1.6, 0], fov: 52 },
  },
  now: {
    id: 'now', name: 'The Now', sub: 'what the city is making of it', dot: true,
    anchor: { pos: [-32, 1.9, -1.5], tgt: [-47, 1.2, -9], fov: 52 },
  },
  drift: {
    id: 'drift', name: 'Drift', sub: 'lean back — the city comes to you', dot: true,
    anchor: { pos: [30, 7, 6], tgt: [0, 2, 0], fov: 55 },
  },
  sound: {
    id: 'sound', name: "A sound's home", sub: 'where the whistle lives', dot: true,
    anchor: { pos: [20.5, 2.1, 37.5], tgt: [27.5, 1.1, 32.5], fov: 50 },
  },
  hood: {
    id: 'hood', name: 'Your neighborhood', sub: 'the street you keep', dot: true,
    anchor: { pos: [30.5, 2.0, 14.5], tgt: [43.5, 1.8, 2], fov: 54 },
  },
  making: {
    id: 'making', name: 'Making', sub: 'the room that was waiting', dot: true,
    // inside your studio — reached through the private door on the street
    anchor: { pos: [57.6, 1.62, 37.0], tgt: [54, 1.15, 43.8], fov: 52 },
  },
  cabin: {
    id: 'cabin', name: 'The Cabin', sub: 'building together', dot: true,
    anchor: { pos: [49.2, 1.9, 15.6], tgt: [58.5, 1.7, 8], fov: 48 },
  },
  unveil: {
    id: 'unveil', name: 'The unveiling', sub: 'on the Main Stage', dot: true,
    anchor: { pos: [6.8, 2.4, 10.6], tgt: [0, 1.35, 2.2], fov: 50 },
  },
  live: {
    id: 'live', name: 'Live at the Center', sub: "tonight's premiere", dot: true,
    anchor: { pos: [-1.5, 1.9, 11.5], tgt: [0, 1.8, 0], fov: 50 },
  },
  archive: {
    id: 'archive', name: 'The Archive', sub: 'the long memory of a small thing', dot: true,
    anchor: { pos: [0, 1.8, -36.5], tgt: [0, 1.4, -45.5], fov: 50 },
  },

  // ── sub-places ──
  nowInside: {
    id: 'nowInside', name: 'The Now', sub: 'inside a cluster', dot: false,
    anchor: { pos: [-41.5, 1.7, -4.5], tgt: [-45.5, 1.3, -8.5], fov: 50 },
  },
  tree: {
    id: 'tree', name: 'The family tree', sub: 'original → newest remix', dot: false,
    anchor: { pos: [-52.5, 1.8, -13], tgt: [-57, 1.2, -16], fov: 50 },
  },
  newtoday: {
    id: 'newtoday', name: 'New Today', sub: 'landed this morning', dot: false,
    anchor: { pos: [-18.5, 1.9, -30], tgt: [-25, 1.2, -36], fov: 50 },
  },
  org: {
    id: 'org', name: 'Atelier North', sub: 'an organization at work', dot: false,
    anchor: { pos: [49, 1.7, -8], tgt: [56, 1.4, -9], fov: 50 },
  },
  lot: {
    id: 'lot', name: 'A new space', sub: 'begins here', dot: false,
    anchor: { pos: [48, 1.7, 24], tgt: [55, 1.2, 25], fov: 50 },
  },
  mineDoor: {
    id: 'mineDoor', name: 'Your neighborhood', sub: 'yours alone', dot: false,
    anchor: { pos: [38.4, 1.7, 16], tgt: [43.2, 1.7, 16], fov: 52 },
  },
};

// ── The Center ────────────────────────────────────────────────
export const FEATURED = {
  name: 'Ember Set',
  creator: 'June',
  line: 'Cups that keep the morning warm.',
  lineage: 'from Clay Study · version 3',
};

// ── The Now — trend clusters ──────────────────────────────────
export interface Cluster {
  id: string;
  name: string;
  stage: string;            // growth-mindset state
  pos: [number, number];    // xz of cluster centre
  members: number;          // shapes in the cluster
  moments: { name: string; by: string }[];
}
export const CLUSTERS: Cluster[] = [
  {
    id: 'quiet', name: 'Quiet Machines', stage: 'gathering',
    pos: [-45.5, -8.5], members: 9,
    moments: [
      { name: 'the lamp that notices', by: 'Iris' },
      { name: 'kettle, thinking', by: 'Theo' },
      { name: 'a door that asks first', by: 'June' },
    ],
  },
  {
    id: 'choreo', name: 'Tiny Choreographies', stage: 'sprouting',
    pos: [-40.5, -3.5], members: 6,
    moments: [
      { name: 'four cups, one table', by: 'Mara' },
      { name: 'the handshake machine', by: 'Pip' },
    ],
  },
  {
    id: 'clay', name: 'Clay & Light', stage: 'in bloom',
    pos: [-49, -15.5], members: 12,
    moments: [
      { name: 'ember set at dawn', by: 'June' },
      { name: 'kiln-opening day', by: 'Sena' },
      { name: 'glaze experiments no. 9', by: 'Iris' },
    ],
  },
];

// the family tree — one idea, original → newest remix
export const TREE: { name: string; by: string; note: string }[] = [
  { name: 'Clay Study', by: 'June', note: 'the original — a lump, a wheel, an hour' },
  { name: 'Clay Study, glazed', by: 'June', note: 'the first remix — same hands, new skin' },
  { name: 'Ember Set', by: 'June', note: 'it learned to hold heat' },
  { name: 'Ember Set (travel size)', by: 'Theo', note: 'a stranger made it smaller' },
  { name: 'Ember Lamp', by: 'Iris', note: 'newest — the warmth became light' },
];
export const TREE_POS: [number, number][] = [
  [-56, -14.5], [-59.5, -18.5], [-62.5, -23], [-64.5, -28], [-65.5, -33],
];

// ── A sound's home ────────────────────────────────────────────
export const SOUND_HOME = {
  name: 'the kettle whistle',
  creator: 'Ana',
  uses: '12,412',
  line: 'Recorded on a Tuesday. Now it lives in twelve thousand kitchens.',
};

// ── The neighborhood ──────────────────────────────────────────
export interface Door {
  id: string;
  name: string;
  sub: string;
  kind: 'shared' | 'private' | 'org' | 'new';
  z: number;                 // position along the facade (x = 43)
  presence?: string;         // "Mom is inside"
}
export const DOORS: Door[] = [
  { id: 'org', name: 'Atelier North', sub: 'an organization', kind: 'org', z: -8 },
  { id: 'cabin', name: 'The Cabin', sub: 'shared with Mom', kind: 'shared', z: 8, presence: 'Mom is inside' },
  { id: 'mine', name: 'Your studio', sub: 'only you', kind: 'private', z: 16 },
  { id: 'new', name: 'A new space', sub: 'begins here', kind: 'new', z: 24 },
];
export const FACADE_X = 43;

// ── The unveiling ─────────────────────────────────────────────
export const UNVEIL = {
  credited: 'you · June',
  lands: 'New Today',
};

// ── The Program — ?program: five unveiled back to back ────────
// an unveiling hour on the Main Stage: five cloths on the dais,
// each lifted in turn, each creation flying to its own plinth in
// New Today. Distinct archetypes so each reads as different work.
export const PROGRAM: { name: string; by: string; line: string }[] = [
  { name: 'Morning Vessel', by: 'June', line: 'it holds the first light' },
  { name: 'Overhand Knot', by: 'Pip', line: 'two gestures, one shape' },
  { name: 'Cloud Tower', by: 'Sena', line: 'a city for a mantle' },
  { name: 'Ring, twice', by: 'Iris', line: 'worn by the table, not the hand' },
  { name: 'Form Study no. 5', by: 'Theo', line: 'the cone that leans' },
];
// landing plinths on the New Today shelf — local x, z (front row)
export const PROG_SLOTS: [number, number][] = [
  [-3.4, 0.95], [-1.7, 0.95], [0, 0.95], [1.7, 0.95], [3.4, 0.95],
];

// ── Making — your studio, the universal input ─────────────────
// the room: x 46–62, z 34.5–45.9, doorway on the south face at x 57.8
export const STUDIO = { cx: 54, cz: 40.2, doorX: 57.8, doorW: 1.6, z0: 34.5, z1: 45.9 };
export const MAKE_UTTERANCE = 'a reading nook with a walnut shelf and a window';
export const REFINE_UTTERANCE = 'make the window bigger';
export const MAKE_PROMPT = 'what do you want to make?';
// materialize arrivals — order + stagger read as building, not popping
export const MAKE_PIECES = [
  { id: 'rug', label: 'the rug' },
  { id: 'shelf', label: 'the walnut shelf' },
  { id: 'books', label: 'the books' },
  { id: 'chair', label: 'the chair' },
  { id: 'table', label: 'the side table' },
  { id: 'lamp', label: 'the lamp' },
] as const;

// ── Drift — the Moments that come to you ──────────────────────
export interface DriftMoment {
  name: string;
  by: string;
  line: string;
  inside: PlaceId;         // where "Step inside" lands
}
export const MOMENTS: DriftMoment[] = [
  { name: 'Ember Set', by: 'June', line: 'Cups that keep the morning warm.', inside: 'center' },
  { name: 'the kettle whistle', by: 'Ana', line: 'In 12,412 kitchens this morning.', inside: 'sound' },
  { name: 'the handshake machine', by: 'Pip', line: 'Tiny Choreographies, still sprouting.', inside: 'now' },
  { name: 'Ember Lamp', by: 'Iris', line: 'Newest on the family tree.', inside: 'tree' },
  { name: 'tonight at the Center', by: 'the city', line: 'A premiere, when the light is right.', inside: 'live' },
];
// drift loop — a slow circuit over the city, one leg per moment
export const DRIFT_PATH: { pos: [number, number, number]; tgt: [number, number, number] }[] = [
  { pos: [30, 7.5, 8], tgt: [0, 1.5, 0] },
  { pos: [22, 6.5, 26], tgt: [27, 1.5, 31] },
  { pos: [-14, 8, -20], tgt: [-45, 1.5, -9] },
  { pos: [-48, 7, -20], tgt: [-60, 1.5, -26] },
  { pos: [-6, 7.5, 14], tgt: [0, 1.5, 0] },
];

// ── The Archive — one meme's timeline ─────────────────────────
export const ARCHIVE: { when: string; what: string }[] = [
  { when: 'a Tuesday in March', what: 'the first Moment — Clay Study' },
  { when: 'nine days later', what: 'the first remix — glazed' },
  { when: 'that summer', what: 'it reached the Center' },
  { when: 'the peak night', what: '2,140 saw it at once' },
];
export const ARCHIVE_X = [-12, -4, 4, 12];
export const ON_THIS_DAY = 'On this day, one year ago — someone remixed it for the first time.';

// ── copy ──────────────────────────────────────────────────────
export const ARRIVAL_HINT = 'Step in';
export const WALK_HINT = 'W A S D to walk · drag to look · click anything lit to glide to it';
export const DOCK: { id: PlaceId | 'ask'; label: string }[] = [
  { id: 'center', label: 'Center' },
  { id: 'drift', label: 'Drift' },
  { id: 'hood', label: 'Your neighborhood' },
  { id: 'ask', label: 'What do you want to make?' },
];
