import type { Rarity } from './core/types';

/** everything sits in D major pentatonic, so any overlap still harmonises */
export const ROOT = 62;
const STEPS = [0, 2, 4, 7, 9];

/** midi note of a scale degree; 0 = D4, five degrees an octave */
export function deg(n: number): number {
  const o = Math.floor(n / 5);
  return ROOT + 12 * o + STEPS[n - o * 5];
}

export type Inst =
  | 'mallet'
  | 'kalimba'
  | 'bell'
  | 'glass'
  | 'pluck'
  | 'horn'
  | 'choir'
  | 'pad'
  | 'flute'
  | 'pop'
  | 'thump'
  | 'rise'
  | 'air'
  | 'shell'
  | 'dust';

export interface Note {
  i: Inst;
  /** seconds after the cue starts */
  at: number;
  /** midi pitch; the band centre for the noise instruments */
  n: number;
  /** 0..1 */
  v: number;
  /** seconds */
  d: number;
  /** pitch it glides to */
  to?: number;
  pan?: number;
  /** reverb send, 0..1.5 */
  wet?: number;
}

/** what a cue may vary on: k rotates small variations, n counts (petals, stars, eggs) */
export interface CueArgs {
  k?: number;
  n?: number;
}

const note = (i: Inst, at: number, dg: number, v: number, d: number, x: Partial<Note> = {}): Note => ({ i, at, n: deg(dg), v, d, ...x });
const run = (i: Inst, degs: number[], gap: number, v: number, d: number, at = 0, x: Partial<Note> = {}): Note[] =>
  degs.map((g, j) => note(i, at + j * gap, g, v, d, x));
const chord = (i: Inst, degs: number[], at: number, v: number, d: number, x: Partial<Note> = {}): Note[] =>
  degs.map((g, j) => note(i, at + j * 0.012, g, v, d, { pan: (j / Math.max(1, degs.length - 1) - 0.5) * 0.6, ...x }));

/** a shower of tiny high notes, spread over the stereo field */
const sparkle = (at: number, count: number, span: number, v: number, k = 0): Note[] =>
  Array.from({ length: count }, (_, j) => note('bell', at + (span * j) / count, 11 + ((j * 3 + k) % 5), v * (1 - (0.6 * j) / count), 0.5, { pan: j % 2 ? 0.6 : -0.6, wet: 1.2 }));

export interface Cue {
  /** trims the cue to its loudness target; set from measured renders */
  gain: number;
  /** 0 is dropped first when many play, 2 always plays */
  prio: 0 | 1 | 2;
  /** shortest time between two of these, in ms */
  every: number;
  /** quiets the music under it for this many seconds */
  duck?: number;
  notes: (a: CueArgs) => Note[];
}

const cue = (gain: number, prio: 0 | 1 | 2, every: number, notes: (a: CueArgs) => Note[], duck?: number): Cue => ({ gain, prio, every, notes, duck });
const v3 = (a: CueArgs) => (a.k ?? 0) % 3;

const petals = (i: Inst, base: number, v: number, d: number) => (a: CueArgs) =>
  Array.from({ length: Math.max(1, Math.min(14, a.n ?? 6)) }, (_, j) => note(i, j * 0.055, base + Math.min(9, j), v * (j % 2 ? 0.8 : 1), d, { pan: j % 2 ? 0.25 : -0.25 }));

export const CUES = {
  // ui
  tap: cue(1.2, 0, 40, (a) => [note('mallet', 0, 5 + [0, 1, 3][v3(a)], 0.5, 0.1)]),
  select: cue(0.88, 1, 40, () => run('kalimba', [6, 8], 0.05, 0.5, 0.22)),
  deselect: cue(0.91, 1, 40, () => run('kalimba', [8, 6], 0.05, 0.42, 0.18)),
  sheetOpen: cue(0.88, 1, 120, () => [note('air', 0, 8, 0.35, 0.22, { to: deg(15) }), ...run('kalimba', [3, 6], 0.07, 0.42, 0.3)]),
  sheetClose: cue(0.97, 1, 120, () => [note('air', 0, 14, 0.3, 0.2, { to: deg(7) }), ...run('kalimba', [6, 3], 0.06, 0.36, 0.25)]),
  error: cue(1.35, 1, 180, () => [note('mallet', 0, 2, 0.7, 0.16), note('mallet', 0.11, 1, 0.7, 0.22), note('thump', 0.11, 0, 0.25, 0.12)]),
  sure: cue(0.9, 1, 180, () => run('mallet', [3, 3, 4], 0.09, 0.6, 0.16)),
  toggle: cue(0.9, 1, 80, () => run('kalimba', [5, 8, 10], 0.07, 0.5, 0.35)),

  // eggs
  buyEgg: cue(0.93, 1, 120, () => [note('pop', 0, 3, 0.6, 0.09, { to: deg(8) }), ...run('pluck', [5, 7, 10], 0.065, 0.5, 0.35, 0.05), note('air', 0.08, 9, 0.22, 0.45, { to: deg(16) })]),
  eggLand: cue(1.11, 1, 80, () => [note('thump', 0, 3, 0.5, 0.16), note('mallet', 0, 5, 0.5, 0.2), ...run('bell', [8, 10], 0.09, 0.4, 0.7, 0.07)]),
  wobble: cue(1.34, 0, 260, (a) => [0, 1, 0].map((s, j) => note('mallet', j * 0.075, 3 + s + (v3(a) % 2), 0.5 - j * 0.12, 0.09, { pan: s ? 0.2 : -0.2 }))),
  crack: cue(1.68, 0, 260, (a) => [note('shell', 0, 13 + v3(a), 0.7, 0.05), note('shell', 0.045, 15, 0.45, 0.04), note('mallet', 0, 7, 0.35, 0.08)]),
  hatch: cue(0.98, 1, 90, () => [
    ...[0, 0.03, 0.07, 0.12].map((at, j) => note('shell', at, 12 + j, 0.8 - j * 0.15, 0.06, { pan: j % 2 ? 0.4 : -0.4 })),
    note('pop', 0.02, 2, 0.7, 0.12, { to: deg(9) }),
    ...run('kalimba', [5, 8, 10], 0.06, 0.5, 0.5, 0.08),
  ]),
  layNest: cue(0.71, 0, 400, () => [note('pop', 0, 2, 0.45, 0.1, { to: deg(5) }), note('mallet', 0.09, 6, 0.4, 0.18)]),
  collectNest: cue(0.74, 1, 200, (a) => [
    ...Array.from({ length: Math.max(1, Math.min(5, a.n ?? 3)) }, (_, j) => note('pop', j * 0.08, 3 + j, 0.55, 0.1, { to: deg(7 + j) })),
    ...run('kalimba', [5, 7, 8, 10], 0.08, 0.5, 0.5, 0.04),
  ]),
  nestUp: cue(1.05, 1, 200, () => [...run('mallet', [3, 3, 5], 0.1, 0.7, 0.14), ...chord('bell', [5, 8, 10], 0.32, 0.4, 0.8)]),

  // the island
  lift: cue(3.57, 1, 120, () => [note('air', 0, 7, 0.3, 0.16, { to: deg(13) })]),
  placeGood: cue(0.98, 1, 100, () => [note('thump', 0, 4, 0.6, 0.15), ...run('kalimba', [5, 8, 10], 0.045, 0.6, 0.55, 0.02), ...chord('glass', [10, 13], 0.12, 0.35, 0.8)]),
  placePlain: cue(0.88, 1, 100, () => [note('thump', 0, 4, 0.6, 0.15), ...run('kalimba', [5, 7], 0.05, 0.55, 0.4, 0.02)]),
  placeBad: cue(1.04, 1, 100, () => [note('thump', 0, 2, 0.6, 0.18), ...run('mallet', [5, 3, 1], 0.075, 0.55, 0.2, 0.02)]),
  toPen: cue(0.88, 1, 100, () => [note('air', 0, 12, 0.25, 0.2, { to: deg(6) }), note('thump', 0.08, 3, 0.4, 0.12), note('mallet', 0.08, 5, 0.45, 0.16)]),
  buyLand: cue(1.06, 1, 200, () => [note('dust', 0, 3, 0.6, 0.75, { to: deg(9) }), note('thump', 0, 3, 0.6, 0.25), ...run('mallet', [0, 2, 3, 5, 7, 8], 0.085, 0.55, 0.2, 0.05)]),
  landGrown: cue(1.15, 1, 200, () => [note('thump', 0, 4, 0.5, 0.2), ...chord('kalimba', [5, 8, 10, 12], 0, 0.5, 0.9), ...chord('glass', [10, 13], 0.05, 0.4, 1.1), ...sparkle(0.12, 4, 0.3, 0.2)]),
  release: cue(0.85, 1, 200, () => [note('air', 0, 8, 0.3, 0.6, { to: deg(17) }), ...run('glass', [8, 10, 12, 13], 0.12, 0.45, 0.6)]),

  // progress
  star: cue(
    1,
    2,
    300,
    (a) => {
      const n = Math.max(1, Math.min(5, a.n ?? 1));
      return [...run('bell', [8, 10, 11, 13, 15].slice(0, n + 1), 0.085, 0.55, 0.9), ...chord('glass', [5, 8, 10], n * 0.085, 0.35, 1), ...sparkle(n * 0.085 + 0.1, 3 + n, 0.4, 0.2)];
    },
    1,
  ),
  milestone: cue(
    1.43,
    2,
    600,
    () => [...run('horn', [0, 3, 5], 0.13, 0.5, 0.22), ...chord('horn', [3, 5, 7, 8], 0.42, 0.45, 0.9), ...run('bell', [8, 10, 12, 13, 15], 0.07, 0.4, 0.8, 0.45), ...sparkle(0.85, 6, 0.6, 0.2)],
    1.6,
  ),
  newFamily: cue(1.05, 2, 400, () => [...run('flute', [5, 8, 7, 10], 0.13, 0.5, 0.2), ...chord('glass', [8, 10, 13], 0.5, 0.35, 1), ...sparkle(0.5, 4, 0.3, 0.2)], 1),
  bloomLand: cue(1.24, 1, 120, petals('kalimba', 5, 0.4, 0.25)),
  essenceLand: cue(1.12, 1, 120, petals('bell', 8, 0.35, 0.4)),

  // the splicer
  charge: cue(1.25, 2, 400, () => [
    note('rise', 0, 0, 0.6, 0.72, { to: deg(10) }),
    note('air', 0, 5, 0.35, 0.72, { to: deg(17) }),
    ...[0, 0.16, 0.3, 0.41, 0.5, 0.57, 0.63, 0.68].map((at, j) => note('kalimba', at, 3 + j, 0.25 + j * 0.05, 0.16, { pan: j % 2 ? 0.5 : -0.5 })),
  ], 1.2),
  burst: cue(1.2, 2, 400, () => [
    note('thump', 0, 5, 0.9, 0.3),
    note('air', 0, 16, 0.5, 0.5, { to: deg(6) }),
    ...chord('glass', [5, 8, 10, 12], 0, 0.5, 1.1),
    ...chord('horn', [3, 5], 0, 0.3, 0.35),
    ...sparkle(0.05, 8, 0.5, 0.32),
  ], 1),
  infuse: cue(0.7, 1, 100, () => [note('pop', 0, 5, 0.4, 0.1, { to: deg(10) }), ...run('glass', [8, 10, 13], 0.07, 0.45, 0.5, 0.03)]),

  // the reveal
  inhale: cue(1.73, 1, 200, () => [note('air', 0, 6, 0.5, 0.34, { to: deg(15) }), ...run('bell', [3, 5, 6, 8], 0.075, 0.2, 0.2)], 0.6),
  revealCommon: cue(1.22, 2, 300, () => [note('thump', 0, 4, 0.5, 0.18), ...run('bell', [5, 8, 10], 0.07, 0.5, 0.9), ...chord('glass', [3, 5], 0, 0.3, 0.9)], 1.4),
  revealUncommon: cue(1.21, 2, 300, () => [note('thump', 0, 4, 0.55, 0.18), ...run('bell', [5, 7, 8, 10], 0.07, 0.5, 1), ...chord('glass', [3, 5, 8], 0, 0.35, 1.2), ...sparkle(0.35, 3, 0.25, 0.2)], 1.7),
  revealRare: cue(
    1.07,
    2,
    300,
    () => [note('thump', 0, 4, 0.65, 0.22), ...run('bell', [3, 5, 7, 8, 10, 12], 0.065, 0.5, 1.1), ...chord('glass', [3, 5, 8, 10], 0, 0.4, 1.5), ...chord('horn', [0, 3, 5], 0, 0.28, 0.7), ...sparkle(0.42, 6, 0.5, 0.25)],
    2.1,
  ),
  revealEpic: cue(
    1.23,
    2,
    300,
    () => [
      note('thump', 0, 3, 0.8, 0.3),
      note('air', 0, 15, 0.4, 0.6, { to: deg(8) }),
      ...chord('horn', [0, 3, 5, 7], 0, 0.4, 0.55),
      ...chord('horn', [3, 5, 8], 0.5, 0.42, 1),
      ...chord('choir', [3, 5, 8, 10], 0.02, 0.4, 1.7),
      ...run('bell', [3, 5, 7, 8, 10, 12, 13, 15], 0.06, 0.5, 1.2, 0.04),
      ...sparkle(0.55, 9, 0.8, 0.27),
    ],
    2.7,
  ),
  revealMythic: cue(
    1.32,
    2,
    300,
    () => [
      note('thump', 0, 3, 0.9, 0.35),
      note('air', 0, 15, 0.45, 0.8, { to: deg(7) }),
      ...chord('horn', [0, 3, 5, 7], 0, 0.4, 0.4),
      ...chord('horn', [1, 4, 6, 8], 0.41, 0.4, 0.4),
      ...chord('choir', [3, 5, 7, 8], 0.02, 0.38, 0.9),
      ...run('bell', [3, 5, 6, 8, 10, 11, 13, 15], 0.075, 0.45, 1.1, 0.04),
      // the second confetti goes off 820 ms after the first
      note('thump', 0.82, 5, 0.8, 0.3),
      ...chord('horn', [3, 5, 8, 10], 0.82, 0.45, 1.3),
      ...chord('choir', [5, 8, 10, 13], 0.84, 0.42, 2),
      ...chord('glass', [8, 10, 13, 15], 0.84, 0.35, 2),
      ...sparkle(0.9, 14, 1.5, 0.32),
    ],
    3.6,
  ),

  // expeditions
  setOff: cue(0.78, 1, 300, () => [...run('mallet', [0, 3, 0, 3], 0.12, 0.5, 0.12), ...run('flute', [5, 7, 8], 0.12, 0.5, 0.2, 0.12), note('flute', 0.48, 10, 0.5, 0.5)]),
  pick: cue(1.21, 1, 120, () => [note('air', 0, 13, 0.4, 0.1, { to: deg(9) }), note('mallet', 0.03, 5, 0.5, 0.14)]),
  success: cue(1.08, 1, 200, () => [...run('pluck', [5, 8, 10], 0.07, 0.55, 0.35), ...chord('bell', [10, 12, 13], 0.21, 0.4, 0.8)]),
  setback: cue(1.18, 1, 200, () => [note('thump', 0, 1, 0.55, 0.22), note('flute', 0.02, 5, 0.5, 0.2), note('flute', 0.2, 3, 0.45, 0.2), note('flute', 0.38, 2, 0.42, 0.42, { to: deg(1) })]),
  boon: cue(0.69, 1, 200, () => [...run('glass', [8, 10, 13], 0.08, 0.5, 0.8), ...sparkle(0.2, 5, 0.35, 0.25)]),
  finish: cue(
    1.35,
    2,
    400,
    () => [...run('flute', [5, 5, 7, 8], 0.11, 0.5, 0.14), ...chord('horn', [3, 5, 8], 0.44, 0.4, 0.8), ...chord('kalimba', [5, 8, 10, 12], 0.44, 0.45, 0.9), ...sparkle(0.6, 5, 0.4, 0.22)],
    1.4,
  ),
  limp: cue(1.08, 2, 400, () => [...run('flute', [5, 3, 2], 0.2, 0.45, 0.24), note('flute', 0.6, 3, 0.45, 0.6), ...chord('kalimba', [0, 3, 5], 0.62, 0.4, 0.9)], 1.4),
  home: cue(1.26, 1, 300, () => [...run('bell', [10, 8], 0.16, 0.5, 0.8), ...chord('kalimba', [3, 5, 7, 8], 0.34, 0.45, 0.9)]),

  // coming back
  welcome: cue(1.24, 2, 1000, () => [...chord('choir', [0, 3, 5], 0, 0.3, 1.9), ...run('kalimba', [5, 7, 8, 10], 0.17, 0.5, 0.8, 0.1), ...run('bell', [8, 12], 0.24, 0.35, 1.1, 0.85)], 2),
} satisfies Record<string, Cue>;

export type CueName = keyof typeof CUES;

export const REVEAL: Record<Rarity, CueName> = {
  common: 'revealCommon',
  uncommon: 'revealUncommon',
  rare: 'revealRare',
  epic: 'revealEpic',
  mythic: 'revealMythic',
};
