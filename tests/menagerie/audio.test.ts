import { describe, expect, it } from 'vitest';
import { BANKS } from '../../src/menagerie/audio-bank-index';
import { CLASSIC } from '../../src/menagerie/audio-classic';
import { CUES, REVEAL, deg, type Note } from '../../src/menagerie/audio-cues';
import { Composer } from '../../src/menagerie/audio-music';
import { MOODS, callOf, motifOf } from '../../src/menagerie/audio-voice';
import { ELEMENTS, FAMILIES, RARITIES, rarityOf, rngFor, wildGenome, type Genome } from '../../src/menagerie/core';

const SCALE = new Set([2, 4, 6, 9, 11]);
const inKey = (n: number) => Number.isInteger(n) && SCALE.has(n % 12);
const wild = (n: number) => FAMILIES.flatMap((f, i) => Array.from({ length: n }, (_, k) => wildGenome(rngFor(9, i, k), f)));
const withRarity = (g: Genome, i: number): Genome => ({
  ...g,
  genes: [
    { trait: 'gatherer', tier: [1, 4, 3, 4, 5][i] },
    ...(i === 3 ? ([{ trait: 'tender', tier: 4 }, { trait: 'keen', tier: 3 }] as const) : []),
  ],
  mutations: [0, 0, 1, 2, 3][i],
});

describe('cues', () => {
  it('walks D major pentatonic, five degrees an octave', () => {
    expect([0, 1, 2, 3, 4, 5].map(deg)).toEqual([62, 64, 66, 69, 71, 74]);
    expect(deg(-1)).toBe(59);
  });
  it('stay in key, in range and short', () => {
    for (const [name, c] of [...Object.entries(CUES), ...Object.entries(CLASSIC)]) {
      for (const n of name === 'bonk' ? [-0.2, 0, 0.5, 1, 1.4] : [1, 3, 14]) {
        const notes: Note[] = c.notes({ k: Math.ceil(n), n });
        expect(notes.length, name).toBeGreaterThan(0);
        expect(notes.length, name).toBeLessThan(50);
        for (const x of notes) {
          expect(inKey(x.n) && (x.to === undefined || inKey(x.to)), `${name} ${x.i} ${x.n}`).toBe(true);
          expect(x.v > 0 && x.v <= 1 && x.d > 0 && x.at >= 0 && x.at + x.d < 3.2, name).toBe(true);
        }
      }
    }
  });
  it('every cue has a synth stand-in', () => {
    expect(Object.keys(CLASSIC).sort()).toEqual(Object.keys(CUES).sort());
  });
  it('reveals grow with rarity', () => {
    const size = RARITIES.map((r) => {
      const c = CUES[REVEAL[r]];
      return { notes: c.notes({}).length, duck: c.duck! };
    });
    for (let i = 1; i < size.length; i++) {
      expect(size[i].notes).toBeGreaterThan(size[i - 1].notes);
      expect(size[i].duck).toBeGreaterThan(size[i - 1].duck);
    }
  });
});

describe('recordings', () => {
  const clips = Object.values(BANKS).flat();
  const have = new Set<string>(clips.map((c) => c[0]));
  it('hold every instrument the cues, the voices and the music ask for', () => {
    for (const [name, c] of Object.entries(CUES)) for (const n of [0, 1, 5]) for (const x of c.notes({ n })) expect(have.has(x.i), `${name} ${x.i}`).toBe(true);
    for (const f of FAMILIES) expect(have.has(f), f).toBe(true);
    const m = new Composer(3);
    for (const x of m.take(3600)) expect(have.has(x.i), x.i).toBe(true);
  });
  it('never overlap in their file', () => {
    for (const bank of Object.values(BANKS)) {
      const order = [...bank].sort((a, b) => a[2] - b[2]);
      order.forEach(([inst, , at, secs, gain, loop], i) => {
        expect(secs > 0 && gain > 0 && (loop === undefined || (loop >= 0 && loop < secs)), inst).toBe(true);
        if (i) expect(at, inst).toBeGreaterThanOrEqual(order[i - 1][2] + order[i - 1][3]);
      });
    }
  });
});

describe('creature voices', () => {
  it('the same genome always calls the same way', () => {
    for (const g of wild(4)) for (const m of MOODS) expect(callOf(structuredClone(g), m)).toEqual(callOf(g, m));
  });
  it('start and end on the scale and last 0.1 to 0.6 seconds', () => {
    for (const g of wild(60)) {
      for (const m of MOODS) {
        const c = callOf(g, m);
        expect(c.len).toBeGreaterThan(0.1);
        expect(c.len).toBeLessThanOrEqual(0.6001);
        for (const s of c.syl) for (const n of s.n) expect(inKey(n) && n >= 45 && n <= 105, `${g.family} ${m} ${n}`).toBe(true);
        for (const x of c.extra) expect(inKey(x.n) && x.n <= 108, `${g.family} ${m} ${x.n}`).toBe(true);
      }
    }
  });
  it('one species keeps its tune whatever its minor parts', () => {
    const g = wild(1)[2];
    const twin = { ...g, parts: { ...g.parts, limbs: (g.parts.limbs + 1) % 6, tail: (g.parts.tail + 2) % 6, hue: (g.parts.hue + 40) % 360 } };
    const tune = (x: Genome) => callOf(x, 'tap').syl.map((s) => s.n);
    expect(tune(twin)).toEqual(tune(g));
    expect(motifOf(twin)).toEqual(motifOf(g));
  });
  it('most species of a family differ in tune or element', () => {
    for (const f of FAMILIES) {
      const seen = new Set<string>();
      for (const element of ELEMENTS)
        for (let head = 0; head < 6; head++)
          for (let body = 0; body < 6; body++) {
            const g = wild(1)[0];
            const c = callOf({ ...g, family: f, element, parts: { ...g.parts, head, body } }, 'tap');
            seen.add(JSON.stringify([c.element, c.syl.map((s) => s.n)]));
          }
      expect(seen.size, f).toBeGreaterThan(75);
    }
  });
  it('get richer with rarity, and a chimera answers in its other voice', () => {
    const g = wild(1)[5];
    const n = RARITIES.map((r, i) => {
      const x = withRarity(g, i);
      expect(rarityOf(x)).toBe(r);
      return callOf(x, 'tap').extra.length;
    });
    expect(n[0]).toBe(0);
    for (let i = 1; i < n.length; i++) expect(n[i]).toBeGreaterThan(n[i - 1]);
    const c = callOf({ ...g, chimera: 'swimmer' }, 'tap');
    expect(c.syl[c.syl.length - 1].fam).toBe('swimmer');
  });
});

describe('evening music', () => {
  const hour = (seed: number, motifs: number[][] = []) => {
    const m = new Composer(seed);
    m.motifs = motifs;
    const out: Note[] = [];
    for (let t = 0.4; t < 3600; t += 0.4) out.push(...m.take(t));
    return out;
  };
  it('same seed, same evening; each note comes out once and on time', () => {
    const a = hour(4);
    expect(a).toEqual(hour(4));
    expect(a).not.toEqual(hour(5));
    const m = new Composer(4);
    const b = [...m.take(1800), ...m.take(3599.6)];
    const key = (xs: Note[]) => xs.map((n) => `${n.at.toFixed(3)}:${n.n}:${n.i}`).sort();
    expect(key(b)).toEqual(key(a));
  });
  const isBed = (n: Note) => n.rise !== undefined;
  it('stays in key, sparse and soft, with real silences', () => {
    for (const seed of [1, 2, 3]) {
      const notes = hour(seed, [[0, 2, 1, 3]]);
      // only the bed may touch the fourth note of D major
      for (const n of notes) expect((inKey(n.n) || (isBed(n) && n.n % 12 === 7)) && n.v < 0.4, `${n.i} ${n.n}`).toBe(true);
      const lead = notes.filter((n) => !isBed(n)).map((n) => n.at);
      const perMin = lead.length / 60;
      expect(perMin).toBeGreaterThan(20);
      expect(perMin).toBeLessThan(60);
      const gaps = lead.map((t, i) => (i ? t - lead[i - 1] : 0));
      expect(gaps.filter((g) => g > 18).length).toBeGreaterThan(25);
      const bed = notes.filter(isBed);
      for (let t = 30; t < 3500; t += 7) expect(bed.filter((p) => p.at <= t && p.at + p.d > t).length).toBeLessThanOrEqual(6);
    }
  });
  it('never settles into a loop', () => {
    const lead = hour(6).filter((n) => !isBed(n) && n.pan === 0.2);
    const seen = new Map<string, number>();
    for (let i = 3; i < lead.length; i++) {
      const k = lead.slice(i - 3, i + 1).map((n) => n.n).join();
      seen.set(k, (seen.get(k) ?? 0) + 1);
    }
    expect(Math.max(...seen.values()) / lead.length).toBeLessThan(0.02);
  });
});
