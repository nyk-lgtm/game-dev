import { describe, expect, it } from 'vitest';
import {
  advance,
  bankRound,
  bookRound,
  cleanGenome,
  deserialize,
  newGame,
  serialize,
  wildGenome,
  rngFor,
  type Genome,
  type State,
} from '../../src/menagerie/core';
import { TEAM, type Result, type Ticket } from '../../src/menagerie/shove/link';

/** an island with n hatched creatures */
function island(n: number, seed = 3): State {
  const s = newGame(seed);
  advance(s, 0);
  for (let i = 1; i < n; i++) s.creatures.push({ id: 100 + i, genome: wildGenome(rngFor(9, i), 'crawler'), born: 0, tile: null });
  return s;
}

const result = (n: number, extra: Partial<Result> = {}): Result => ({
  n,
  score: 1600,
  stars: 2,
  outs: 9,
  fusions: 1,
  bestCombo: 3,
  fused: null,
  met: ['glider', 'hopper'],
  ...extra,
});

const ticket = (t: Ticket | { error: string }): Ticket => {
  if ('error' in t) throw new Error(t.error);
  return t;
};

describe('menagerie rounds', () => {
  it('books a team of three with copied genomes and a seed per round', () => {
    const s = island(5);
    const ids = s.creatures.slice(0, TEAM).map((c) => c.id);
    const t = ticket(bookRound(s, ids));
    expect(t.n).toBe(0);
    expect(t.team).toEqual(ids);
    expect(t.genomes).toEqual(s.creatures.slice(0, TEAM).map((c) => c.genome));
    t.genomes[0].parts.hue = -1;
    expect(s.creatures[0].genome.parts.hue).not.toBe(-1);
    expect(ticket(bookRound(s, ids)).seed).toBe(t.seed);
    bankRound(s, result(0));
    expect(ticket(bookRound(s, ids)).seed).not.toBe(t.seed);
  });

  it('refuses bad teams and lets a small island send what it has', () => {
    const s = island(5);
    const [a, b, c] = s.creatures.map((x) => x.id);
    expect('error' in bookRound(s, [a, b])).toBe(true);
    expect('error' in bookRound(s, [a, a, b])).toBe(true);
    expect('error' in bookRound(s, [a, b, 999])).toBe(true);
    expect('error' in bookRound(s, [a, b, c, s.creatures[3].id])).toBe(true);
    const two = island(2);
    expect(ticket(bookRound(two, two.creatures.map((x) => x.id))).team).toHaveLength(2);
    expect('error' in bookRound(two, [two.creatures[0].id])).toBe(true);
    const none = newGame(4);
    expect('error' in bookRound(none, [])).toBe(true);
  });

  it('banks deterministically', () => {
    const a = island(4);
    const b = deserialize(serialize(a))!;
    bankRound(a, result(0, { stars: 3 }));
    bankRound(b, result(0, { stars: 3 }));
    expect(serialize(a)).toBe(serialize(b));
  });

  it('pays one egg a star, from the families met, and counts the round', () => {
    for (const stars of [0, 1, 2, 3]) {
      const s = island(4);
      const eggs = s.eggs.length;
      const r = bankRound(s, result(0, { stars, met: ['glider', 'hopper'] }));
      expect(r.ok).toBe(true);
      expect(s.rounds).toBe(1);
      expect(s.eggs.length - eggs).toBe(stars);
      const fresh = s.eggs.slice(eggs);
      expect(fresh.every((e) => e.from === 'round' && e.hatchAt === s.t + 5)).toBe(true);
      expect(fresh.map((e) => e.genome.family)).toEqual(['glider', 'hopper', 'glider'].slice(0, stars));
    }
  });

  it('falls back to known families, leaves the shop pity alone and announces new families', () => {
    const s = island(4);
    s.dry = 2;
    bankRound(s, result(0, { stars: 3, met: [] }));
    expect(s.eggs.slice(-3).every((e) => s.known.includes(e.genome.family))).toBe(true);
    expect(s.dry).toBe(2);
    const t = island(4);
    const fresh = (['crawler', 'hopper', 'glider', 'swimmer'] as const).find((f) => !t.known.includes(f))!;
    const r = bankRound(t, result(0, { stars: 1, met: [fresh, 'nope' as never] }));
    expect(r.ok && r.events).toEqual([{ k: 'family', t: t.t, family: fresh }]);
    expect(t.known).toContain(fresh);
  });

  it('ignores stale, repeated and daily results', () => {
    const s = island(4);
    expect(bankRound(s, result(1)).ok).toBe(false);
    expect(bankRound(s, result(0, { daily: '2026-12-22' })).ok).toBe(false);
    expect(s.rounds).toBe(0);
    expect(bankRound(s, result(0)).ok).toBe(true);
    const eggs = s.eggs.length;
    expect(bankRound(s, result(0)).ok).toBe(false);
    expect(s.eggs.length).toBe(eggs);
    expect(s.rounds).toBe(1);
  });

  it('brings the fused creature home as an egg', () => {
    const s = island(4);
    const fused: Genome = { ...wildGenome(rngFor(5, 1), 'drifter'), chimera: 'stalker', mutations: 2, marking: 1 };
    const r = bankRound(s, result(0, { stars: 1, fused }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const egg = s.eggs.find((e) => e.id === r.fused)!;
    expect(egg.genome).toEqual(fused);
    expect(egg.genome).not.toBe(fused);
    expect(r.eggs).toHaveLength(2);
    expect(s.known).toEqual(expect.arrayContaining(['drifter', 'stalker']));
  });

  it('refuses a malformed fused genome', () => {
    const good = wildGenome(rngFor(5, 2), 'glider');
    const bad: unknown[] = [
      { ...good, family: 'dragon' },
      { ...good, chimera: 'glider' },
      { ...good, parts: { ...good.parts, head: 6 } },
      { ...good, parts: { ...good.parts, hue: 360 } },
      { ...good, genes: [{ trait: 'keen', tier: 1 }, { trait: 'keen', tier: 2 }] },
      { ...good, genes: [{ trait: 'keen', tier: 9 }] },
      { ...good, marking: 4 },
      { ...good, mutations: -1 },
      'glider',
      null,
    ];
    for (const g of bad) {
      expect(cleanGenome(g)).toBeNull();
      const s = island(4);
      const r = bankRound(s, result(0, { stars: 0, fused: g as Genome }));
      expect(r.ok && r.fused).toBeNull();
      expect(s.eggs).toHaveLength(0);
    }
    expect(cleanGenome({ ...good, extra: 1 })).toEqual(good);
  });

  it('loads an old save without a round count', () => {
    const s = island(2);
    const old = JSON.parse(serialize(s));
    delete old.rounds;
    const back = deserialize(JSON.stringify(old))!;
    expect(back.rounds).toBe(0);
    expect(bankRound(back, result(0)).ok).toBe(true);
  });
});
