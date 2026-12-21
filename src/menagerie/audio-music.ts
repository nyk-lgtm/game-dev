import { Rng, mixSeed } from '../shared/rng';
import { deg, type Inst, type Note } from './audio-cues';

/** a chord: its soft bed in midi, the strings the harp breaks it over, and where a tune may rest, in scale degrees */
interface Chord {
  bed: number[];
  harp: number[];
  home: number[];
}
// the tune never leaves the five notes; only the harmony under it moves
const D: Chord = { bed: [57, 62, 66], harp: [0, 3, 5, 7], home: [5, 7, 8] };
const G: Chord = { bed: [55, 62, 71], harp: [-1, 4, 5, 9], home: [5, 9, 4] };
const Bm: Chord = { bed: [59, 62, 66], harp: [-1, 2, 5, 7], home: [4, 7, 5] };
const Em: Chord = { bed: [59, 64, 67], harp: [1, 4, 6, 9], home: [6, 9, 4] };
const A: Chord = { bed: [57, 64, 69], harp: [-2, 1, 3, 6], home: [6, 8, 3] };

const SONGS: Chord[][] = [
  [D, G, Bm, A],
  [D, Bm, G, A],
  [G, D, Em, A],
  [Bm, G, D, A],
  [D, Em, G, D],
  [G, A, Bm, G],
];

/** who carries the tune, how long its notes ring, and how loud it is */
const LEADS: [Inst, number, number][] = [
  ['marimba', 0.7, 0.3],
  ['harp', 1.2, 0.3],
  ['vibes', 1.4, 0.24],
  ['flute', 0.62, 0.17],
  ['chime', 1.5, 0.2],
];

/** how far the music sits under the game's sounds */
const UNDER = 0.65;

/** rhythms of a bar and a half, in beats; the rest of the phrase breathes */
const RHYTHMS = [
  [0, 1, 1.5, 2],
  [0, 1.5, 2, 3],
  [0, 0.5, 1, 2.5],
  [0, 2, 3],
  [0, 1, 2, 3, 3.5],
  [0.5, 1, 2],
];
/** which strings of the chord the harp touches on which beat of eight */
const HARPS: [beat: number, string: number][][] = [
  [[0, 0], [2, 1], [4, 2], [6, 1]],
  [[0, 0], [1, 1], [2, 2], [4, 3]],
  [[0, 0], [3, 2], [4, 1]],
  [[0, 0], [4, 2]],
];

/** writes the island's music as it goes: a small tune over four chords, said twice, then only the sea for a while */
export class Composer {
  private rng: Rng;
  private queue: Note[] = [];
  private next = 1;
  private song = 0;
  private lead = 0;
  /** little tunes of the creatures on the island, quoted now and then */
  motifs: number[][] = [];

  constructor(seed: number) {
    this.rng = new Rng(mixSeed(seed, 0x6d7573));
  }

  /** every note that begins before `until` (seconds since the music began) and wasn't returned yet */
  take(until: number): Note[] {
    while (this.next < until) this.piece();
    const n = this.queue.findIndex((x) => x.at >= until);
    return this.queue.splice(0, n < 0 ? this.queue.length : n);
  }

  private piece() {
    const r = this.rng;
    const other = (was: number, n: number) => (was + r.int(1, n - 1)) % n;
    this.song = other(this.song, SONGS.length);
    this.lead = other(this.lead, LEADS.length);
    const chords = SONGS[this.song];
    const [lead, ring, loud] = LEADS[this.lead];
    const beat = 0.6 + r.next() * 0.14;
    const harp = lead === 'harp' ? HARPS[3] : r.pick(HARPS);
    const bed: Inst = r.next() < 0.5 ? 'strings' : 'glass';
    const rhythm = r.pick(RHYTHMS);
    // a tune of small steps with one leap, or something a creature here has been saying
    const quote = this.motifs.length > 0 && r.next() < 0.45 ? r.pick(this.motifs) : null;
    const leap = r.int(1, rhythm.length - 1);
    let s = 0;
    const tune = rhythm.map((_, i) => (quote ? quote[i % quote.length] - quote[0] : i === 0 ? 0 : (s += i === leap ? r.pick([2, 3, -3]) : r.pick([-1, 1, 1, -1, 0]))));
    const start = this.next;
    const at = (b: number) => start + b * beat + (r.next() - 0.5) * 0.024;
    const out: Note[] = [];
    const rounds = 2;
    for (let round = 0; round < rounds; round++) {
      chords.forEach((c, i) => {
        const b0 = (round * chords.length + i) * 8;
        const end = round === rounds - 1 && i === chords.length - 1;
        for (const [j, n] of c.bed.entries()) out.push({ i: bed, at: start + b0 * beat + j * 0.12, n, v: (bed === 'glass' ? 0.07 : 0.085) - j * 0.012, d: beat * (end ? 9 : 7.2), rise: beat * 2.4, wet: 0.9, pan: (j - 1) * 0.4 });
        for (const [b, k] of harp) if (!(end && b > 4)) out.push({ i: 'harp', at: at(b0 + b), n: deg(c.harp[k]), v: 0.17 + r.next() * 0.05, d: 1.3, wet: 1, pan: -0.3 + k * 0.12 });
        // the tune answers itself: said, moved to the next chord, turned round, brought home
        if (round === 0 && i === 0 && r.next() < 0.5) return;
        const from = c.home[(round + (i >> 1)) % c.home.length];
        const say = i === 2 ? tune.map((x) => -x) : tune;
        const cut = i === 3 ? Math.max(2, say.length - 1) : say.length;
        for (let k = 0; k < cut; k++) {
          let g = from + say[k];
          if (k === cut - 1) g = c.home.reduce((a, h) => (Math.abs(h - g) < Math.abs(a - g) ? h : a));
          while (g > 12) g -= 5;
          while (g < 2) g += 5;
          const last = k === cut - 1;
          out.push({ i: lead, at: at(b0 + 1 + rhythm[k]), n: deg(g), v: loud * (0.8 + r.next() * 0.3) * (last ? 0.85 : 1), d: ring * (last ? 1.4 : 1), wet: 1.2, pan: 0.2 });
        }
      });
    }
    this.queue.push(...out.map((x) => ({ ...x, v: x.v * UNDER })));
    this.queue.sort((a, b) => a.at - b.at);
    this.next = start + rounds * chords.length * 8 * beat + 22 + r.next() * 20;
  }
}
