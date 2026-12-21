import { mixSeed } from '../shared/rng';
import { deg, type Note } from './audio-cues';
import { rarityOf, rarityRank } from './core/genome';
import { ELEMENTS, FAMILIES, type Element, type Family, type Genome } from './core/types';

export type Mood = 'tap' | 'lift' | 'put' | 'hatch' | 'idle';
export const MOODS: Mood[] = ['tap', 'lift', 'put', 'hatch', 'idle'];

export interface Syllable {
  fam: Family;
  at: number;
  d: number;
  /** pitch points in midi, spread evenly over the syllable */
  n: number[];
  v: number;
}

/** one call, ready for the synth */
export interface Call {
  element: Element;
  /** 0 common .. 4 mythic */
  rank: number;
  syl: Syllable[];
  /** the body's length without the sparkle, in seconds */
  len: number;
  /** what a rarer creature adds around its voice */
  extra: Note[];
  /** cents off the scale, so siblings of a species differ a little */
  detune: number;
  gain: number;
  /** which of the family's recorded words it says */
  word: number;
}

interface Kind {
  /** scale degree an average body speaks at */
  home: number;
  /** syllables: fewest, most */
  count: [number, number];
  d: number;
  gap: number;
  /** trims every family to the same loudness; set from measured renders */
  gain: number;
}

export const KINDS: Record<Family, Kind> = {
  crawler: { home: 7, count: [2, 3], d: 0.1, gap: 0.03, gain: 1.37 },
  hopper: { home: 5, count: [2, 2], d: 0.13, gap: 0.05, gain: 0.62 },
  glider: { home: 9, count: [1, 1], d: 0.46, gap: 0, gain: 0.50 },
  swimmer: { home: 4, count: [3, 4], d: 0.075, gap: 0.035, gain: 0.75 },
  burrower: { home: -3, count: [1, 2], d: 0.19, gap: 0.05, gain: 1.48 },
  stalker: { home: 1, count: [1, 1], d: 0.44, gap: 0, gain: 0.83 },
  bloomer: { home: 5, count: [2, 3], d: 0.17, gap: -0.02, gain: 0.64 },
  drifter: { home: 6, count: [1, 2], d: 0.32, gap: -0.06, gain: 0.61 },
};

/** evens out how loud each element's colouring leaves a voice; measured too */
const TINT_GAIN: Record<Element, number> = { tide: 0.85, ember: 0.90, moss: 0.87, frost: 0.90, spark: 1.64 };

/** melodic shapes in scale degrees; the head picks one */
const SHAPES = [
  [0, 2, 1, 3],
  [2, 0, 3, 2],
  [0, 1, 3, 2],
  [1, 3, 0, 2],
  [3, 2, 0, 1],
  [0, 3, 2, 4],
];

const hash = (...xs: number[]) => xs.reduce((h, x) => mixSeed(h, x), 0x766f78);

/** what makes a species sound like itself: its tune, how high it speaks and how many syllables it has */
export function voiceOf(g: Genome) {
  const k = KINDS[g.family];
  const h = hash(FAMILIES.indexOf(g.family), ELEMENTS.indexOf(g.element), g.parts.head, g.parts.body);
  const count = k.count[0] + (h % (k.count[1] - k.count[0] + 1));
  // big bodies speak lower
  const base = k.home + [1, -1, 0, 2, -2, 1][g.parts.body];
  const lilt = hash(g.parts.limbs, g.parts.tail, g.parts.crest, g.parts.pattern, g.parts.hue);
  return { base, count, word: (h >>> 9) % 2, shape: SHAPES[g.parts.head], pace: 0.92 + (lilt % 17) / 100, detune: ((lilt >>> 8) % 25) - 12 };
}

/** the creature's own little tune in scale degrees; the island's music quotes it */
export const motifOf = (g: Genome): number[] => {
  const v = voiceOf(g);
  return v.shape.slice(0, Math.max(3, v.count + 1)).map((s) => (((v.base % 5) + 5) % 5) + s);
};

/** the call a creature makes in a mood; the same genome always sounds the same */
export function callOf(g: Genome, mood: Mood): Call {
  const k = KINDS[g.family];
  const v = voiceOf(g);
  const rank = rarityRank(rarityOf(g));
  const long = k.count[1] === 1;
  let count = v.count;
  let pace = v.pace;
  let up = 0;
  if (mood === 'lift') {
    count = 1;
    pace *= long ? 0.62 : k.d < 0.12 ? 2 : 1.3;
    up = 1;
  } else if (mood === 'put') {
    count = Math.min(2, count);
    pace *= long ? 0.7 : 1;
  } else if (mood === 'hatch') {
    count = Math.min(4, count + (long ? 0 : 1));
    up = 2;
  } else if (mood === 'idle') {
    count = Math.min(2, count);
    pace *= 1.1;
  }
  const d = k.d * pace;
  const gap = k.gap * pace;
  const last = SHAPES[g.parts.head].length;
  const syl: Syllable[] = Array.from({ length: count }, (_, i) => {
    const a = v.base + up + v.shape[i % last];
    const b = v.base + up + v.shape[(i + 1) % last];
    // a question when picked up, a settling sigh when put down
    const n =
      mood === 'lift'
        ? [deg(v.base), deg(v.base + 3)]
        : mood === 'put'
          ? count > 1
            ? [deg(v.base + (count - 1 - i) * 2)]
            : [deg(v.base + 2), deg(v.base)]
          : long
            ? [deg(a), deg(Math.max(a, b) + 1), deg(b)]
            : [deg(a)];
    return { fam: g.family, at: i * (d + gap), d, n, v: 1 - i * 0.08 };
  });
  let len = count * d + (count - 1) * gap;
  // a chimera's other half answers with its last word
  if (g.chimera && g.chimera !== g.family && mood !== 'lift' && mood !== 'put') {
    const o = KINDS[g.chimera];
    const od = Math.min(0.2, o.d * 0.8);
    syl.push({ fam: g.chimera, at: len + 0.02, d: od, n: [deg(o.home + v.shape[1])], v: 0.75 });
    len += 0.02 + od;
  }
  // keep even the longest call inside 0.6 s
  const squeeze = Math.min(1, 0.6 / len);
  for (const s of syl) {
    s.at *= squeeze;
    s.d *= squeeze;
  }
  len *= squeeze;
  const extra: Note[] = [];
  const top = v.base + up + 5 + (v.base < 0 ? 5 : 0) - (v.base > 9 ? 5 : 0);
  const quiet = mood === 'idle' ? 0.5 : 1;
  if (rank >= 1) syl.slice(0, 2).forEach((s, i) => extra.push({ i: 'glass', at: s.at, n: deg(top + v.shape[i]), v: (0.45 + rank * 0.08) * quiet, d: 0.25 + rank * 0.08, wet: 1 }));
  if (rank >= 2) extra.push({ i: 'bell', at: len * 0.7, n: deg(top + 3), v: 0.5 * quiet, d: 0.5, wet: 1 });
  if (rank >= 3) for (let i = 0; i < 3; i++) extra.push({ i: 'bell', at: len * 0.75 + (i + 1) * 0.07, n: deg(top + 4 + i), v: 0.42 * quiet, d: 0.5, pan: i % 2 ? 0.5 : -0.5, wet: 1.2 });
  if (rank >= 4) extra.push({ i: 'choir', at: 0, n: deg(top - 5), v: 0.5 * quiet, d: 0.8, wet: 1 }, { i: 'choir', at: 0, n: deg(top - 2), v: 0.42 * quiet, d: 0.8, wet: 1 });
  return { element: g.element, rank, syl, len, extra, detune: v.detune, gain: k.gain * TINT_GAIN[g.element], word: v.word };
}
