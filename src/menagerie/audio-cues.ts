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
  // drawn from oscillators and noise
  | 'mallet'
  | 'kalimba'
  | 'bell'
  | 'pluck'
  | 'choir'
  | 'pad'
  | 'rise'
  | 'air'
  | 'dust'
  // either
  | 'glass'
  | 'horn'
  | 'flute'
  | 'pop'
  | 'thump'
  | 'shell'
  // recordings only
  | 'wood'
  | 'tok'
  | 'crunch'
  | 'swish'
  | 'swell'
  | 'sand'
  | 'crank'
  | 'bubble'
  | 'twang'
  | 'bonk'
  | 'splash'
  | 'glock'
  | 'marimba'
  | 'harp'
  | 'chime'
  | 'vibes'
  | 'toot'
  | 'strings'
  | 'gliss'
  | 'fall'
  | 'tree'
  | 'crash'
  | 'boom';

export interface Note {
  i: Inst;
  /** seconds after the cue starts */
  at: number;
  /** midi pitch; the band centre for the noise instruments, how fast an unpitched recording runs */
  n: number;
  /** 0..1 */
  v: number;
  /** seconds; a recording is let go after this and rings out */
  d: number;
  /** pitch it glides to */
  to?: number;
  pan?: number;
  /** reverb send, 0..1.5 */
  wet?: number;
  /** seconds a recording takes to fade in */
  rise?: number;
  /** seconds of a recording to leave out at its start */
  skip?: number;
}

/** what a cue may vary on: k rotates small variations, n counts (petals, stars, eggs) or is a strength from 0 to 1 (bonk) */
export interface CueArgs {
  k?: number;
  n?: number;
}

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

export const cue = (gain: number, prio: 0 | 1 | 2, every: number, notes: (a: CueArgs) => Note[], duck?: number): Cue => ({ gain, prio, every, notes, duck });
export const note = (i: Inst, at: number, dg: number, v: number, d: number, x: Partial<Note> = {}): Note => ({ i, at, n: deg(dg), v, d, ...x });
export const run = (i: Inst, degs: number[], gap: number, v: number, d: number, at = 0, x: Partial<Note> = {}): Note[] =>
  degs.map((g, j) => note(i, at + j * gap, g, v, d, x));
export const chord = (i: Inst, degs: number[], at: number, v: number, d: number, x: Partial<Note> = {}): Note[] =>
  degs.map((g, j) => note(i, at + j * 0.012, g, v, d, { pan: (j / Math.max(1, degs.length - 1) - 0.5) * 0.6, ...x }));

// an unpitched recording runs at its own speed on this degree
const DRUM = 2;
const CHINA = 10;
const BREATH = 5;

// drums sit low in the mix: a phone can't play their weight, it only costs headroom
const thump = (at: number, v: number, dg = DRUM) => note('thump', at, dg, v * 0.7, 0.3, { wet: 0.4 });
const tok = (at: number, v: number, dg = 0, pan = 0) => note('tok', at, dg, v, 0.12, { pan, wet: 0.4 });
const shell = (at: number, v: number, dg = CHINA, pan = 0) => note('shell', at, dg, v, 0.3, { pan, wet: 0.35 });
const swish = (at: number, v: number, from: number, to: number) => note('swish', at, from, v, 0.3, { to: deg(to), wet: 0.5 });
const boom = (at: number, v: number) => note('boom', at, 0, v * 0.55, 0.8, { wet: 0.8 });
const crash = (at: number, v: number, dg = BREATH) => note('crash', at, dg, v, 1.4, { wet: 0.9 });

/** a finger drawn along the strings: soft at first, leaning into the last note */
const strum = (degs: number[], at: number, gap: number, v: number, d = 1): Note[] =>
  degs.map((g, j) => note('harp', at + j * gap, g, v * (0.6 + (0.4 * j) / degs.length), d, { pan: (j / degs.length - 0.45) * 0.7, wet: 0.9 }));

/** a few tiny bells, spread over the stereo field */
const sparkle = (at: number, count: number, span: number, v: number, k = 0): Note[] =>
  Array.from({ length: count }, (_, j) => note('glock', at + (span * j) / count, 10 + ((j * 3 + k) % 5), v * (1 - (0.6 * j) / count), 0.6, { pan: j % 2 ? 0.6 : -0.6, wet: 1.2 }));

const v3 = (a: CueArgs) => (a.k ?? 0) % 3;

const petals = (i: Inst, base: number, v: number, d: number) => (a: CueArgs) =>
  Array.from({ length: Math.max(1, Math.min(14, a.n ?? 6)) }, (_, j) => note(i, j * 0.055, base + Math.min(9, j), v * (j % 2 ? 0.75 : 1), d, { pan: j % 2 ? 0.25 : -0.25 }));

export const CUES = {
  // ui
  tap: cue(0.69, 0, 40, (a) => [tok(0, 0.5, [0, 1, -1][v3(a)])]),
  select: cue(0.49, 1, 40, () => [tok(0, 0.3), ...run('wood', [5, 7], 0.055, 0.5, 0.3)]),
  deselect: cue(0.46, 1, 40, () => [tok(0, 0.3, -1), ...run('wood', [7, 5], 0.055, 0.42, 0.25)]),
  sheetOpen: cue(0.47, 1, 120, () => [swish(0, 0.35, 4, 7), ...run('harp', [3, 7], 0.08, 0.4, 0.5, 0.05)]),
  sheetClose: cue(0.39, 1, 120, () => [swish(0, 0.3, 6, 3), tok(0.1, 0.4, -1), note('harp', 0.1, 3, 0.3, 0.3)]),
  error: cue(0.6, 1, 180, () => [note('wood', 0, 1, 0.6, 0.2), tok(0, 0.3, -2), note('wood', 0.13, 0, 0.6, 0.3), thump(0.13, 0.3, 1)]),
  sure: cue(0.56, 1, 180, () => [...run('wood', [3, 3], 0.1, 0.5, 0.2), note('wood', 0.22, 5, 0.6, 0.35)]),
  toggle: cue(0.49, 1, 80, () => run('harp', [5, 7, 8, 10], 0.07, 0.5, 0.7)),

  // eggs
  buyEgg: cue(0.64, 1, 120, () => [note('pop', 0, 5, 0.6, 0.1), tok(0.07, 0.35, 1), ...run('harp', [5, 7, 10], 0.07, 0.5, 0.7, 0.06), swish(0.1, 0.2, 4, 7)]),
  eggLand: cue(0.72, 1, 80, () => [thump(0, 0.4), note('wood', 0, 3, 0.5, 0.35), note('sand', 0.02, 4, 0.15, 0.2), ...run('vibes', [8, 10], 0.1, 0.35, 0.8, 0.09)]),
  wobble: cue(0.78, 0, 260, (a) => [
    ...[0, 1, 0].map((s, j) => note('wood', j * 0.09, s + (v3(a) % 2), 0.45 - j * 0.1, 0.16, { pan: s ? 0.25 : -0.25, wet: 0.4 })),
    shell(0.09, 0.12, 12),
  ]),
  crack: cue(0.72, 0, 260, (a) => [shell(0, 0.7, CHINA + v3(a) - 1, -0.15), shell(0.07 + v3(a) * 0.02, 0.35, 12, 0.2), note('wood', 0, 5, 0.3, 0.12)]),
  hatch: cue(0.86, 1, 90, () => [
    note('crunch', 0, CHINA, 0.75, 0.6, { wet: 0.4 }),
    shell(0.11, 0.35, 11, 0.35),
    note('pop', 0.05, 6, 0.55, 0.1),
    ...strum([5, 7, 8, 10], 0.1, 0.055, 0.6, 0.9),
    note('vibes', 0.32, 12, 0.3, 0.9, { wet: 1.1 }),
  ]),
  layNest: cue(0.51, 0, 400, () => [note('sand', 0, 4, 0.18, 0.18), note('pop', 0.05, 3, 0.45, 0.1), note('wood', 0.13, 5, 0.4, 0.3)]),
  collectNest: cue(0.7, 1, 200, (a) => [
    ...Array.from({ length: Math.max(1, Math.min(5, a.n ?? 3)) }, (_, j) => note('pop', j * 0.085, 4 + j, 0.5, 0.1, { pan: j % 2 ? 0.3 : -0.3 })),
    ...run('harp', [5, 7, 8, 10], 0.085, 0.45, 0.8, 0.04),
  ]),
  nestUp: cue(0.76, 1, 200, () => [
    ...[0, 0.12, 0.24].flatMap((at, j) => [tok(at, 0.55, -1), note('wood', at, [1, 1, 3][j], 0.55, 0.2)]),
    thump(0.24, 0.35),
    ...strum([5, 8, 10, 12], 0.38, 0.03, 0.55, 1.1),
    note('chime', 0.42, 10, 0.35, 1.3),
  ]),

  // the island
  lift: cue(0.6, 1, 120, () => [swish(0, 0.35, 5, 9), note('pop', 0, 6, 0.2, 0.08)]),
  placeGood: cue(0.86, 1, 100, () => [thump(0, 0.55), note('sand', 0, 4, 0.12, 0.2), ...strum([5, 8, 10, 12], 0.03, 0.04, 0.6, 1), note('chime', 0.16, 10, 0.4, 1.2)]),
  placePlain: cue(0.71, 1, 100, () => [thump(0, 0.55), note('sand', 0, 4, 0.12, 0.2), ...run('wood', [5, 7], 0.06, 0.5, 0.35, 0.02)]),
  placeBad: cue(0.64, 1, 100, () => [thump(0, 0.55, 1), ...run('marimba', [3, 1, 0], 0.095, 0.5, 0.3, 0.02), tok(0.02, 0.2, -2)]),
  toPen: cue(0.55, 1, 100, () => [swish(0, 0.3, 6, 3), thump(0.12, 0.4), note('wood', 0.12, 3, 0.45, 0.3)]),
  buyLand: cue(0.55, 1, 200, () => [
    note('sand', 0, 1, 0.6, 0.8),
    thump(0, 0.55, 1),
    ...run('marimba', [0, 2, 3, 5, 7, 8], 0.085, 0.5, 0.35, 0.05),
    thump(0.52, 0.45, 3),
    note('chime', 0.55, 10, 0.3, 1),
  ]),
  landGrown: cue(1, 1, 200, () => [thump(0, 0.5), ...strum([3, 5, 7, 8, 10, 12], 0, 0.045, 0.55, 1.2), ...chord('chime', [8, 13], 0.3, 0.35, 1.4), ...chord('strings', [3, 5], 0.05, 0.25, 0.9, { rise: 0.35 }), ...sparkle(0.4, 3, 0.35, 0.16)]),
  release: cue(0.94, 1, 200, () => [swish(0, 0.25, 4, 9), note('flute', 0.05, 7, 0.4, 0.28), note('flute', 0.36, 10, 0.4, 0.7), ...strum([5, 8, 10, 13], 0.12, 0.13, 0.4, 1.2)]),

  // progress
  star: cue(
    0.73,
    2,
    300,
    (a) => {
      const n = Math.max(1, Math.min(5, a.n ?? 1));
      const last = n * 0.09;
      return [
        ...run('harp', [5, 7, 8, 10, 12, 13].slice(0, n + 1), 0.09, 0.5, 1),
        ...run('chime', [8, 10, 12, 13, 15].slice(0, n), 0.09, 0.4, 1.3, 0.09),
        ...chord('vibes', [5, 8, 10], last, 0.35, 1.3),
        ...sparkle(last + 0.12, 2 + n, 0.4, 0.2),
        ...(n > 2 ? chord('strings', [3, 5], last, 0.3, 0.9, { rise: 0.15 }) : []),
      ];
    },
    1,
  ),
  milestone: cue(
    0.95,
    2,
    600,
    () => [
      thump(0, 0.5),
      ...run('horn', [0, 3, 5], 0.14, 0.5, 0.13),
      ...chord('horn', [0, 3, 5, 7], 0.44, 0.45, 1),
      ...chord('strings', [5, 8, 10], 0.44, 0.35, 1.3, { rise: 0.1 }),
      boom(0.44, 0.6),
      crash(0.44, 0.35),
      ...strum([5, 7, 8, 10, 12, 13], 0.5, 0.06, 0.45, 1.2),
      ...sparkle(0.95, 5, 0.6, 0.2),
    ],
    1.6,
  ),
  newFamily: cue(
    0.8,
    2,
    400,
    () => [...run('toot', [5, 8, 7], 0.14, 0.5, 0.2), note('flute', 0.42, 10, 0.5, 0.6), ...chord('vibes', [5, 8, 12], 0.46, 0.4, 1.4), ...strum([3, 5, 7], 0.02, 0.14, 0.35, 0.9), note('tree', 0.35, BREATH, 0.18, 1.2, { skip: 0.3, wet: 1 })],
    1,
  ),
  bloomLand: cue(0.59, 1, 120, petals('harp', 5, 0.4, 0.4)),
  essenceLand: cue(0.47, 1, 120, petals('vibes', 5, 0.35, 0.5)),

  // the splicer
  charge: cue(
    0.69,
    2,
    400,
    () => [
      note('crank', 0, DRUM, 0.45, 0.74),
      note('swell', 0, BREATH, 0.5, 0.74, { skip: 0.22, wet: 0.6 }),
      ...[0, 0.16, 0.3, 0.41, 0.5, 0.57, 0.63, 0.68].map((at, j) => note('marimba', at, j, 0.28 + j * 0.05, 0.2, { pan: j % 2 ? 0.5 : -0.5 })),
    ],
    1.2,
  ),
  burst: cue(
    1,
    2,
    400,
    () => [
      boom(0, 0.8),
      crash(0, 0.5),
      note('crunch', 0, CHINA, 0.45, 0.6),
      note('pop', 0, 3, 0.4, 0.12),
      ...strum([3, 5, 7, 8, 10, 12], 0.02, 0.03, 0.6, 1.4),
      ...chord('horn', [0, 3, 5], 0, 0.35, 0.5),
      note('tree', 0.05, BREATH, 0.3, 1.4, { skip: 0.4, wet: 1.1 }),
      ...sparkle(0.2, 5, 0.5, 0.2),
    ],
    1,
  ),
  infuse: cue(0.7, 1, 100, () => [...[5, 7, 9].map((g, j) => note('bubble', j * 0.065, g, 0.5, 0.1, { pan: (j - 1) * 0.3 })), ...run('vibes', [7, 10], 0.09, 0.4, 0.9, 0.1)]),

  // the reveal: each rarity brings the next section of the band in, so they can't be mistaken
  inhale: cue(0.64, 1, 200, () => [note('swell', 0, 6, 0.5, 0.34, { skip: 0.55, wet: 0.6 }), ...run('harp', [2, 3, 5, 6], 0.075, 0.2, 0.25)], 0.6),
  revealCommon: cue(0.64, 2, 300, () => [thump(0, 0.45), ...run('wood', [3, 5, 8], 0.085, 0.55, 0.4), note('harp', 0.17, 5, 0.35, 0.9), note('harp', 0.17, 8, 0.4, 0.9)], 1.4),
  revealUncommon: cue(1.03, 2, 300, () => [thump(0, 0.5), ...strum([3, 5, 7, 8, 10], 0, 0.075, 0.6, 1.2), ...chord('vibes', [5, 8], 0.34, 0.4, 1.3), note('chime', 0.36, 12, 0.35, 1.4), tok(0, 0.3)], 1.7),
  revealRare: cue(
    1.04,
    2,
    300,
    () => [
      boom(0, 0.5),
      note('swell', 0, BREATH, 0.3, 0.42, { skip: 0.45 }),
      ...strum([0, 2, 3, 5, 6, 7, 8, 10], 0, 0.045, 0.6, 1.3),
      ...chord('strings', [3, 5, 8], 0.36, 0.38, 1.2, { rise: 0.08 }),
      ...chord('chime', [8, 10, 12], 0.38, 0.4, 1.6),
      note('chime', 0.6, 13, 0.4, 1.6),
      ...sparkle(0.7, 4, 0.5, 0.2),
    ],
    2.1,
  ),
  revealEpic: cue(
    0.95,
    2,
    300,
    () => [
      boom(0, 0.75),
      crash(0, 0.4),
      ...chord('horn', [0, 3, 5], 0, 0.45, 0.4),
      ...strum([0, 2, 3, 5, 6, 7, 8, 10, 11, 12], 0.05, 0.045, 0.5, 1.2),
      ...chord('horn', [0, 3, 5, 7], 0.52, 0.45, 1.1),
      boom(0.52, 0.55),
      ...chord('strings', [5, 8, 10, 12], 0.5, 0.36, 1.6, { rise: 0.12 }),
      ...run('chime', [10, 12, 13], 0.16, 0.42, 1.7, 0.56),
      note('gliss', 0.62, BREATH, 0.25, 1.7, { wet: 1 }),
      ...sparkle(1.05, 6, 0.8, 0.2),
    ],
    2.7,
  ),
  revealMythic: cue(
    1.29,
    2,
    300,
    () => [
      boom(0, 0.8),
      crash(0, 0.35, 3),
      ...chord('horn', [0, 3, 5], 0, 0.42, 0.34),
      ...chord('horn', [1, 4, 6], 0.41, 0.45, 0.36),
      ...chord('strings', [3, 5], 0.02, 0.3, 0.7, { rise: 0.12 }),
      ...strum([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], 0.3, 0.043, 0.5, 1.1),
      note('swell', 0.18, BREATH, 0.5, 0.64, { skip: 0.3 }),
      // the second confetti goes off 820 ms after the first
      boom(0.82, 0.9),
      crash(0.82, 0.55),
      ...chord('horn', [0, 3, 5, 7], 0.82, 0.48, 1.4),
      ...chord('strings', [5, 8, 10, 12], 0.82, 0.42, 2.1, { rise: 0.06 }),
      ...[10, 12, 13, 15].map((g, j) => note('chime', [0.86, 1.04, 1.22, 1.5][j], g, 0.45, 1.65, { wet: 1.1 })),
      note('tree', 0.8, BREATH, 0.3, 1.7, { skip: 0.3, wet: 1.2 }),
      note('fall', 1.3, BREATH, 0.22, 1.7, { wet: 1.2 }),
      ...sparkle(1.55, 9, 1, 0.22),
    ],
    3.6,
  ),

  // expeditions
  setOff: cue(0.67, 1, 300, () => [
    ...[0, 0.13, 0.26, 0.39].map((at, j) => tok(at, 0.5, j % 2 ? 1 : -1, j % 2 ? 0.25 : -0.25)),
    ...run('marimba', [0, 3, 0, 3], 0.13, 0.4, 0.2),
    ...run('toot', [5, 7, 8], 0.13, 0.45, 0.2, 0.13),
    note('flute', 0.52, 10, 0.45, 0.5),
  ]),
  pick: cue(0.54, 1, 120, () => [swish(0, 0.35, 9, 7), tok(0.07, 0.5)]),
  success: cue(0.92, 1, 200, () => [...strum([5, 7, 8, 10], 0, 0.065, 0.6, 1), ...chord('vibes', [10, 12], 0.24, 0.38, 1.2), note('chime', 0.26, 8, 0.35, 1.3)]),
  setback: cue(0.99, 1, 200, () => [thump(0, 0.5, 0), ...run('toot', [5, 3], 0.19, 0.45, 0.2, 0.02), note('flute', 0.4, 2, 0.42, 0.5, { to: deg(1) }), note('marimba', 0.4, 0, 0.3, 0.5)]),
  boon: cue(0.62, 1, 200, () => [...run('vibes', [7, 8, 10, 13], 0.085, 0.45, 1.2), note('harp', 0, 5, 0.35, 1), ...sparkle(0.3, 4, 0.35, 0.18)]),
  finish: cue(
    0.7,
    2,
    400,
    () => [
      ...run('toot', [5, 5, 7, 8], 0.115, 0.5, 0.12),
      ...run('marimba', [0, 3, 0, 3], 0.115, 0.4, 0.2),
      ...chord('horn', [0, 3, 5], 0.46, 0.42, 0.9),
      thump(0.46, 0.5),
      ...strum([5, 7, 8, 10, 12], 0.46, 0.04, 0.55, 1.2),
      ...chord('chime', [10, 13], 0.62, 0.35, 1.4),
      ...sparkle(0.8, 4, 0.4, 0.18),
    ],
    1.4,
  ),
  limp: cue(0.97, 2, 400, () => [...run('flute', [5, 3, 2], 0.22, 0.42, 0.2), note('flute', 0.66, 3, 0.42, 0.7), ...strum([0, 3, 5], 0.66, 0.08, 0.5, 1.2)], 1.4),
  home: cue(0.93, 1, 300, () => [note('chime', 0, 10, 0.5, 1.2), note('chime', 0.2, 8, 0.5, 1.4), ...strum([3, 5, 7, 8], 0.42, 0.06, 0.5, 1.1)]),

  // coming back
  welcome: cue(0.73, 2, 1000, () => [...chord('strings', [0, 3, 5], 0, 0.3, 1.8, { rise: 0.5 }), ...run('harp', [3, 5, 7, 8, 10], 0.17, 0.5, 1.2, 0.1), note('chime', 0.95, 12, 0.35, 1.7), note('vibes', 0.95, 8, 0.35, 1.5)], 2),

  // shove off
  fling: cue(0.75, 1, 80, (a) => [note('twang', 0, 5 + [0, 1, -1][v3(a)], 0.6, 0.35), swish(0.01, 0.4, 5, 10), note('pop', 0, 3, 0.2, 0.08)]),
  // many a second: short, round and never twice the same
  bonk: cue(0.94, 1, 55, (a) => {
    const s = Math.max(0, Math.min(1, a.n ?? 0.5));
    const k = a.k ?? 0;
    return [
      note('bonk', 0, 5 + [0, 2, 1, -1, 1][k % 5] - Math.round(s * 2), 0.35 + 0.4 * s, 0.14, { pan: [0, 0.25, -0.25][k % 3], wet: 0.2 }),
      ...(s > 0.35 ? [thump(0, 0.5 * s, 2)] : []),
      ...(s > 0.75 ? [note('pop', 0.03, 1, 0.35, 0.1)] : []),
    ];
  }),
  ringout: cue(0.96, 2, 90, (a) => {
    const n = Math.max(1, Math.min(5, a.n ?? 1));
    const top = 8 + n;
    return [
      note('flute', 0, top, 0.42, 0.4, { to: deg(top - 7), rise: 0.03, wet: 0.7 }),
      note('splash', 0.43, 3 + n, 0.5, 0.6, { wet: 1 }),
      ...[0, 0.07, 0.15].slice(0, 1 + (n >> 1)).map((at, j) => note('bubble', 0.55 + at, 4 + n + j, 0.3, 0.1, { pan: j % 2 ? 0.4 : -0.4, wet: 0.8 })),
      ...run('vibes', [5, 7, 8, 10, 12].slice(n - 1).slice(0, 1).concat(n > 1 ? [n + 7] : [], n > 3 ? [n + 8] : []), 0.07, 0.4, 0.8, 0.5),
    ];
  }),
  slam: cue(1.21, 2, 120, () => [boom(0, 0.8), thump(0, 0.7, 0), note('sand', 0, 0, 0.45, 0.4), note('crunch', 0.01, 5, 0.3, 0.4, { wet: 0.5 }), shell(0.16, 0.12, 8, 0.4), shell(0.23, 0.08, 9, -0.4)]),
  fuse: cue(
    1.01,
    2,
    400,
    () => [
      // two voices run together, and the hit lands as the screen unfreezes
      note('pop', 0, 3, 0.4, 0.1),
      note('flute', 0, 3, 0.35, 0.24, { to: deg(8), rise: 0.03, pan: -0.5 }),
      note('flute', 0, 13, 0.3, 0.24, { to: deg(8), rise: 0.03, pan: 0.5 }),
      note('swell', 0, 7, 0.5, 0.28, { skip: 0.5 }),
      boom(0.28, 0.85),
      crash(0.28, 0.45),
      ...chord('horn', [0, 3, 5, 7], 0.28, 0.45, 0.6),
      ...chord('strings', [5, 8, 10], 0.28, 0.35, 0.8, { rise: 0.05 }),
      ...strum([5, 7, 8, 10, 12, 13], 0.3, 0.035, 0.55, 1),
      ...sparkle(0.5, 5, 0.4, 0.2),
    ],
    1.2,
  ),
} satisfies Record<string, Cue>;

export type CueName = keyof typeof CUES;

export const REVEAL: Record<Rarity, CueName> = {
  common: 'revealCommon',
  uncommon: 'revealUncommon',
  rare: 'revealRare',
  epic: 'revealEpic',
  mythic: 'revealMythic',
};
