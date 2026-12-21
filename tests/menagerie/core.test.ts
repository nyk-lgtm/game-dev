import { describe, expect, it } from 'vitest';
import {
  CHARGE_MAX,
  FAMILIES,
  MAX_STARS,
  OPPOSED,
  RARITIES,
  TUNE,
  advance,
  bearRarity,
  biomeFactor,
  bloomRate,
  buyEgg,
  buyTile,
  buyable,
  collectNest,
  decodeGenome,
  deserialize,
  eggCost,
  eggsToRare,
  encodeGenome,
  mergeGenes,
  nestCap,
  nestEggs,
  newGame,
  place,
  rarityOf,
  release,
  rollRarity,
  rngFor,
  serialize,
  speciesKey,
  splice,
  spliceOdds,
  wildGenome,
  type Creature,
  type GameEvent,
  type Gene,
  type Genome,
  type State,
} from '../../src/menagerie/core';
import { runPace } from '../../scripts/menagerie/pace';

const genome = (genes: [Gene['trait'], number][], mutations = 0, extra: Partial<Genome> = {}): Genome => ({
  family: 'crawler',
  element: 'tide',
  parts: { head: 1, body: 2, limbs: 3, tail: 4, crest: 5, pattern: 0, hue: 120, hue2: 300 },
  genes: genes.map(([trait, tier]) => ({ trait, tier })),
  mutations,
  marking: 0,
  ...extra,
});

const clone = (s: State) => deserialize(serialize(s))!;

/** a started island with a few creatures, two nesters and an egg on the way */
function busyIsland(seed = 7): State {
  const s = newGame(seed);
  advance(s, 0);
  let id = 100;
  const add = (g: Genome, tile: number | null) => {
    const c: Creature = { id: id++, genome: g, born: 3.3 * id, tile };
    s.creatures.push(c);
    return c;
  };
  add(genome([['nester', 1], ['gatherer', 2]]), 2);
  add(genome([['nester', 3], ['tender', 2]], 1, { element: 'moss' }), 3);
  add(genome([['gatherer', 3]], 2, { element: 'ember' }), 4);
  add(genome([['keen', 1]]), null);
  s.nextId = id;
  s.bloom = 500;
  buyEgg(s, s.known[0]);
  return s;
}

describe('menagerie core', () => {
  it('starts with a shore egg that hatches at once onto its own element', () => {
    const s = newGame(1);
    expect(s.tiles.filter((t) => t.owned)).toHaveLength(7);
    expect(s.charge).toBe(CHARGE_MAX);
    const ev = advance(s, 0);
    expect(ev[0]).toMatchObject({ k: 'hatch', newSpecies: true });
    expect(s.creatures).toHaveLength(1);
    const c = s.creatures[0];
    expect(c.tile).not.toBeNull();
    expect(s.tiles[c.tile!].biome).toBe(c.genome.element);
    expect(bloomRate(s)).toBeCloseTo(2);
    for (let seed = 1; seed < 50; seed++) {
      const ring = newGame(seed).tiles.slice(1, 7).map((t) => t.biome);
      expect(new Set(ring.filter((b) => b !== 'plain')).size).toBeGreaterThanOrEqual(2);
    }
  });

  it('is deterministic: same seed and actions give the same state', () => {
    const a = runPace(11, 8).s;
    const b = runPace(11, 8).s;
    expect(serialize(a)).toBe(serialize(b));
    expect(serialize(newGame(5))).toBe(serialize(newGame(5)));
    expect(serialize(newGame(5))).not.toBe(serialize(newGame(6)));
  });

  it('advances offline exactly: one long step equals many short ones', () => {
    for (const seed of [7, 8, 9]) {
      const a = busyIsland(seed);
      const b = clone(a);
      const evA = advance(a, 3600);
      const evB: GameEvent[] = [];
      for (let i = 0; i < 3600; i++) evB.push(...advance(b, 1));
      expect(evA.length).toBeGreaterThan(3);
      expect(evB).toEqual(evA);
      expect(Math.abs(a.bloom - b.bloom) / a.bloom).toBeLessThan(1e-9);
      expect(Math.abs(a.earned - b.earned) / a.earned).toBeLessThan(1e-9);
      a.bloom = b.bloom = a.earned = b.earned = a.t = b.t = 0;
      expect(serialize(a)).toBe(serialize(b));
    }
  });

  it('runs a week offline in under 50 ms', () => {
    const s = runPace(3, 20).s;
    s.creatures.push({ id: 9999, genome: genome([['nester', 4]]), born: 1, tile: null });
    const t0 = performance.now();
    advance(s, 7 * 86400);
    expect(performance.now() - t0).toBeLessThan(50);
  });

  it('lays nest eggs up to the cap and hatches them on collect', () => {
    const s = busyIsland();
    advance(s, 3 * 3600);
    expect(nestEggs(s)).toHaveLength(nestCap(s));
    const n = s.creatures.length;
    const r = collectNest(s);
    expect(r.ok).toBe(true);
    expect(s.creatures.length).toBe(n + nestCap(s));
    expect(nestEggs(s)).toHaveLength(0);
    expect(collectNest(s).ok).toBe(false);
  });

  it('merges genes: a shared trait at the same tier goes up, else the better tier stays, best four kept', () => {
    expect(mergeGenes([{ trait: 'gatherer', tier: 2 }], [{ trait: 'gatherer', tier: 2 }])).toEqual([{ trait: 'gatherer', tier: 3 }]);
    expect(mergeGenes([{ trait: 'gatherer', tier: 3 }], [{ trait: 'gatherer', tier: 1 }])).toEqual([{ trait: 'gatherer', tier: 3 }]);
    expect(mergeGenes([{ trait: 'gatherer', tier: 5 }], [{ trait: 'gatherer', tier: 5 }])).toEqual([{ trait: 'gatherer', tier: 5 }]);
    const g = mergeGenes(genome([['gatherer', 2], ['tender', 1], ['keen', 1]]).genes, genome([['swift', 3], ['hardy', 1], ['tender', 1]]).genes);
    expect(g).toEqual([
      { trait: 'swift', tier: 3 },
      { trait: 'gatherer', tier: 2 },
      { trait: 'tender', tier: 2 },
      { trait: 'hardy', tier: 1 },
    ]);
  });

  it('splices: parents used up, first splice is a rare that hatches at once, charge guarantees a mutation', () => {
    const s = newGame(4);
    advance(s, 0);
    advance(s, 20);
    expect(buyEgg(s, s.known[0]).ok).toBe(true);
    advance(s, 10);
    const [a, b] = s.creatures;
    const odds = spliceOdds(s, a.id, b.id)!;
    expect(odds.mutation).toBe(1);
    expect(odds.hatch).toBe(0);
    const r = splice(s, a.id, b.id);
    if (!r.ok) throw new Error(r.error);
    expect(r.events[0]).toMatchObject({ k: 'splice', mutated: true, rarity: 'rare' });
    expect(r.events.some((e) => e.k === 'hatch')).toBe(true);
    expect(s.creatures).toHaveLength(1);
    expect(s.creatures.some((c) => c.id === a.id || c.id === b.id)).toBe(false);
    expect(rarityOf(s.creatures[0].genome)).toBe('rare');
    expect(s.charge).toBe(0);

    // charge climbs without a mutation and a full charge always mutates
    let seen = 0;
    for (let k = 0; k < 40; k++) {
      const t = clone(s);
      t.splices = 1 + k;
      t.charge = 0;
      t.creatures.push({ id: 500, genome: genome([['keen', 1]]), born: 0, tile: null });
      t.creatures.push({ id: 501, genome: genome([['hardy', 1]]), born: 0, tile: null });
      const rr = splice(t, 500, 501);
      if (!rr.ok) throw new Error(rr.error);
      const ev = rr.events[0] as Extract<GameEvent, { k: 'splice' }>;
      expect(t.charge).toBe(ev.mutated ? 0 : 1);
      if (!ev.mutated) seen++;
      const full = clone(s);
      full.splices = 1 + k;
      full.charge = CHARGE_MAX;
      full.creatures.push({ id: 500, genome: genome([['keen', 1]]), born: 0, tile: null });
      full.creatures.push({ id: 501, genome: genome([['hardy', 1]]), born: 0, tile: null });
      const fr = splice(full, 500, 501);
      expect(fr.ok && (fr.events[0] as Extract<GameEvent, { k: 'splice' }>).mutated).toBe(true);
    }
    expect(seen).toBeGreaterThan(20);
    expect(splice(s, 1, 1).ok).toBe(false);
  });

  it('computes rarity from gene tiers and mutations', () => {
    expect(rarityOf(genome([['gatherer', 1]]))).toBe('common');
    expect(rarityOf(genome([['gatherer', 2], ['keen', 1]]))).toBe('common');
    expect(rarityOf(genome([['gatherer', 2], ['keen', 2]]))).toBe('uncommon');
    expect(rarityOf(genome([['gatherer', 3], ['keen', 3]]))).toBe('uncommon');
    expect(rarityOf(genome([['gatherer', 4], ['keen', 3]]))).toBe('rare');
    expect(rarityOf(genome([['gatherer', 1]], 1))).toBe('rare');
    expect(rarityOf(genome([['gatherer', 4], ['keen', 3], ['swift', 3]], 1))).toBe('rare');
    expect(rarityOf(genome([['gatherer', 4], ['keen', 3], ['swift', 3]], 2))).toBe('epic');
    expect(rarityOf(genome([['gatherer', 4], ['keen', 4], ['swift', 3], ['hardy', 3]]))).toBe('mythic');
    expect(rarityOf(genome([['gatherer', 5]]))).toBe('mythic');
    expect(rarityOf(genome([['gatherer', 1]], 3, { chimera: 'hopper' }))).toBe('mythic');
    expect(rarityOf(genome([['gatherer', 1]], 2, { chimera: 'hopper' }))).toBe('rare');
  });

  it('adds a bestiary entry for a new species and a star each time it is made again', () => {
    const s = newGame(2);
    advance(s, 0);
    const g = genome([['gatherer', 1]]);
    const key = speciesKey(g);
    expect(key).toBe('crawler.tide.12');
    expect(speciesKey({ ...g, chimera: 'hopper' })).toBe('crawler+hopper.tide.12');
    for (let i = 0; i < 8; i++) s.eggs.push({ id: s.nextId++, genome: { ...g, parts: { ...g.parts, tail: i % 6 } }, hatchAt: s.t, from: 'visitor' });
    const ev = advance(s, 1);
    expect(s.bestiary[key].stars).toBe(MAX_STARS);
    expect(ev.filter((e) => e.k === 'star')).toHaveLength(MAX_STARS);
    expect(ev.filter((e) => e.k === 'hatch' && e.newSpecies)).toHaveLength(1);
  });

  it('applies element factors and the opposition table', () => {
    expect(biomeFactor('tide', 'tide')).toBe(2);
    expect(biomeFactor('tide', OPPOSED.tide)).toBe(0.5);
    expect(biomeFactor('tide', 'plain')).toBe(1);
    expect(OPPOSED.tide).toBe('ember');
    expect(OPPOSED.ember).toBe('tide');
  });

  it('round-trips genome codes and refuses broken ones', () => {
    for (let i = 0; i < 300; i++) {
      const rng = rngFor(99, i);
      const g = wildGenome(rng, FAMILIES[i % 8]);
      g.genes = mergeGenes(g.genes, [
        { trait: 'tender', tier: 1 + (i % 5) },
        { trait: 'keen', tier: 1 + ((i * 3) % 5) },
      ]);
      g.mutations = i % 40;
      g.marking = i % 4;
      if (i % 3 === 0) g.chimera = FAMILIES[(i + 1) % 8];
      const code = encodeGenome(g);
      expect(code).toMatch(/^[A-Za-z0-9_-]{16}$/);
      expect(decodeGenome(code)).toEqual(g);
    }
    const code = encodeGenome(genome([['gatherer', 3], ['tender', 1]], 2));
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    let refused = 0;
    for (let p = 0; p < code.length; p++)
      for (let d = 1; d < 4; d++) {
        const ch = alphabet[(alphabet.indexOf(code[p]) + d) % 64];
        if (decodeGenome(code.slice(0, p) + ch + code.slice(p + 1)) === null) refused++;
      }
    expect(refused).toBeGreaterThanOrEqual(code.length * 3 - 1);
    expect(decodeGenome(code.slice(1))).toBeNull();
    expect(decodeGenome(code.slice(0, 15) + '!')).toBeNull();
    expect(decodeGenome('')).toBeNull();
  });

  it('hatches every rarity from bought eggs near the shown odds, and a rare after a dry spell', () => {
    for (const odds of [TUNE.wildOdds, TUNE.nestOdds]) expect(Object.values(odds).reduce((a, b) => a + b, 0)).toBeCloseTo(100);
    const n = { common: 0, uncommon: 0, rare: 0, epic: 0, mythic: 0 };
    for (let i = 0; i < 6000; i++) n[rollRarity(rngFor(5, i), TUNE.wildOdds)]++;
    for (const r of RARITIES) expect(Math.abs(n[r] / 60 - TUNE.wildOdds[r])).toBeLessThan(2);
    for (const r of RARITIES)
      for (let i = 0; i < 40; i++) {
        const rng = rngFor(6, i);
        const g = bearRarity(wildGenome(rng, 'hopper'), r, rng, 'tender');
        expect(rarityOf(g)).toBe(r);
        expect(new Set(g.genes.map((x) => x.trait)).size).toBe(g.genes.length);
        expect(g.genes.some((x) => x.trait === 'tender')).toBe(true);
      }
    for (let seed = 1; seed <= 20; seed++) {
      const s = newGame(seed);
      let dry = 0;
      for (let i = 0; i < 40; i++) {
        s.bloom = 1e12;
        const left = eggsToRare(s);
        buyEgg(s, s.known[0]);
        const good = RARITIES.indexOf(rarityOf(s.eggs[s.eggs.length - 1].genome)) >= 2;
        if (left === 1) expect(good).toBe(true);
        dry = good ? 0 : dry + 1;
        expect(dry).toBeLessThanOrEqual(TUNE.dryMax);
      }
    }
  });

  it('opens an island from before eggs had odds: a similar price and a good next egg', () => {
    const s = newGame(12);
    s.bought.eggs = 40;
    const old = JSON.parse(serialize(s));
    delete old.dry;
    const t = deserialize(JSON.stringify(old))!;
    const was = 40 * 1.12 ** 40;
    expect(eggCost(t)).toBeLessThanOrEqual(was);
    expect(eggCost(t)).toBeGreaterThan(was / 1.3);
    expect(eggsToRare(t)).toBe(1);
  });

  it('saves and loads, refusing other versions', () => {
    const s = busyIsland();
    advance(s, 500);
    expect(deserialize(serialize(s))).toEqual(s);
    expect(deserialize(serialize({ ...s, v: 999 }))).toBeNull();
    expect(deserialize('{nope')).toBeNull();
  });

  it('checks actions and reports errors', () => {
    const s = newGame(3);
    advance(s, 0);
    const unknown = FAMILIES.find((f) => !s.known.includes(f))!;
    expect(buyEgg(s, unknown).ok).toBe(false);
    expect(buyEgg(s, s.known[0]).ok).toBe(false);
    s.bloom = 1e6;
    const far = s.tiles.findIndex((t, i) => !t.owned && !buyable(s).includes(i));
    expect(buyTile(s, far).ok).toBe(false);
    expect(place(s, s.creatures[0].id, far).ok).toBe(false);
    expect(buyTile(s, buyable(s)[0]).ok).toBe(true);
    expect(release(s, s.creatures[0].id).ok).toBe(false);
    const before = eggCost(s);
    buyEgg(s, s.known[0]);
    expect(eggCost(s)).toBeGreaterThan(before);
    advance(s, 10);
    const [a, b] = s.creatures;
    place(s, b.id, a.tile);
    expect(b.tile).not.toBeNull();
    const bloom = s.bloom;
    expect(release(s, a.id).ok).toBe(true);
    expect(s.bloom).toBeGreaterThan(bloom);
  });

  it('keeps the opening pace on 10 seeds', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const p = runPace(seed, 10);
      expect(p.firstCreature).toBe(0);
      expect(p.second).toBeLessThanOrEqual(35);
      expect(p.firstSplice).toBeLessThanOrEqual(90);
      expect(p.firstRare).toBeLessThanOrEqual(90);
      expect(p.firstTender).toBeGreaterThan(0);
      expect(p.firstTender).toBeLessThanOrEqual(180);
      expect(p.rate[5]).toBeGreaterThan(10);
    }
  });
});
