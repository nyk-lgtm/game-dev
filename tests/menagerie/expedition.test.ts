import { describe, expect, it } from 'vitest';
import {
  BOONS,
  BOON_STOPS,
  CARDS,
  NEST_STOP,
  STAMINA,
  STOPS,
  act,
  autoRun,
  boons,
  cautious,
  choices,
  expeditionGenome,
  finish,
  greedy,
  lootValue,
  nestPrizes,
  newExpedition,
  oddsOf,
  pick,
  pickBoon,
  pickNest,
  playOut,
  replayExpedition,
  type Expedition,
} from '../../src/menagerie/core/expedition';
import { ELEMENTS, FAMILIES, PART_SLOTS, PART_VARIANTS, TRAITS, type Element, type Genome, type Trait } from '../../src/menagerie/core/types';
import { Rng } from '../../src/shared/rng';

const team = (rng: Rng, tier: number, element: Element = 'moss'): Genome[] => [0, 1, 2].map(() => expeditionGenome(rng, element, tier, []));
const withGenes = (g: Genome, genes: [Trait, number][]): Genome => ({ ...g, genes: genes.map(([trait, tier]) => ({ trait, tier })) });

function validGenome(g: Genome) {
  expect(FAMILIES).toContain(g.family);
  expect(ELEMENTS).toContain(g.element);
  expect(g.genes.length).toBeGreaterThanOrEqual(1);
  expect(g.genes.length).toBeLessThanOrEqual(4);
  expect(new Set(g.genes.map((x) => x.trait)).size).toBe(g.genes.length);
  for (const x of g.genes) {
    expect(TRAITS).toContain(x.trait);
    expect(Number.isInteger(x.tier) && x.tier >= 1 && x.tier <= 5).toBe(true);
  }
  for (const s of PART_SLOTS) expect(Number.isInteger(g.parts[s]) && g.parts[s] >= 0 && g.parts[s] < PART_VARIANTS).toBe(true);
  expect(g.parts.hue >= 0 && g.parts.hue < 360 && g.parts.hue2 >= 0 && g.parts.hue2 < 360).toBe(true);
  expect(g.marking >= 0 && g.marking <= 3).toBe(true);
}

describe('expeditions', () => {
  it('deal the same route whatever is picked, and replay exactly', () => {
    const rng = new Rng(1);
    for (let i = 0; i < 30; i++) {
      const t = team(rng, 1 + (i % 5));
      const a = newExpedition(7, i, t, ELEMENTS[i % 5], 1 + (i % 5), ['crawler']);
      const b = newExpedition(7, i, t, ELEMENTS[i % 5], 1 + (i % 5), ['crawler']);
      expect(choices(a)).toEqual(choices(b));
      const r = playOut(a, greedy);
      const again = replayExpedition(7, i, t, ELEMENTS[i % 5], 1 + (i % 5), ['crawler'], r.picks);
      expect(JSON.parse(JSON.stringify(again))).toEqual(JSON.parse(JSON.stringify(r)));
      expect(finish(again)).toEqual(finish(r));
    }
    // a different expedition index deals another route
    const t = team(new Rng(2), 2);
    expect(choices(newExpedition(7, 0, t, 'tide', 2, []))).not.toEqual(choices(newExpedition(7, 1, t, 'tide', 2, [])));
  });

  it('has 8 stops, boons on every 3rd and a Wild Nest last', () => {
    expect(STOPS).toBe(8);
    expect(BOON_STOPS).toEqual([2, 5]);
    expect(CARDS.length).toBeGreaterThanOrEqual(24);
    expect(BOONS.length).toBeGreaterThanOrEqual(12);
    const strong = withGenes(team(new Rng(3), 5)[0], [['keen', 5], ['swift', 5], ['strong', 5], ['hardy', 5]]);
    const r = newExpedition(11, 0, [strong, strong, strong], 'frost', 1, []);
    const phases: string[] = [];
    while (r.phase !== 'done') {
      phases.push(`${r.stop}${r.phase[0]}`);
      if (r.phase === 'cards') {
        const cs = choices(r);
        expect(cs.length).toBe(3);
        expect(new Set(cs.map((c) => c.kind)).size).toBe(3);
        for (const c of cs) expect(c.title + c.text).not.toMatch(/[{}]/);
      }
      if (r.phase === 'boon') expect(boons(r).length).toBe(3);
      act(r, 0);
    }
    expect(phases).toEqual(['0c', '1c', '2b', '2c', '3c', '4c', '5b', '5c', '6c', `${NEST_STOP}n`]);
    expect(r.limped).toBe(false);
  });

  it('shows odds clamped to 5-95 that grow with the matching gene', () => {
    const rng = new Rng(4);
    const base = team(rng, 3);
    const weak = base.map((g) => withGenes(g, [['tender', 1]]));
    const mighty = base.map((g) => withGenes(g, [['keen', 5], ['swift', 5], ['strong', 5], ['hardy', 5]]));
    for (let i = 0; i < 40; i++) {
      const lo = newExpedition(5, i, weak, 'spark', 5, []);
      const hi = newExpedition(5, i, mighty, 'spark', 1, []);
      for (const c of choices(lo)) expect(c.odds).toBe(5);
      for (const c of choices(hi)) expect(c.odds).toBe(95);
    }
    const mid = newExpedition(5, 0, base, 'spark', 3, []);
    for (const c of choices(mid)) {
      const more = { ...mid, team: mid.team.map((g) => withGenes(g, [[{ forage: 'keen', chase: 'swift', brawl: 'strong', hazard: 'hardy' }[c.kind] as Trait, 2]])) };
      const most = { ...mid, team: mid.team.map((g) => withGenes(g, [[{ forage: 'keen', chase: 'swift', brawl: 'strong', hazard: 'hardy' }[c.kind] as Trait, 4]])) };
      expect(oddsOf(most, c)).toBeGreaterThan(oddsOf(more, c));
    }
  });

  it('ends when stamina runs out, keeping the loot', () => {
    const weak = team(new Rng(5), 1).map((g) => withGenes(g, [['tender', 1]]));
    let limped = 0;
    for (let i = 0; i < 40; i++) {
      const r = playOut(newExpedition(9, i, weak, 'ember', 5, []), greedy);
      expect(r.phase).toBe('done');
      if (r.limped) {
        limped++;
        expect(r.stamina).toBe(0);
        expect(r.log.length).toBeLessThan(STOPS);
        expect(nestPrizes(r)).toEqual([]);
        expect(choices(r)).toEqual([]);
        expect(() => act(r, 0)).toThrow();
      }
      expect(finish(r).loot.essence).toBe(r.log.reduce((s, l) => s + l.got.essence, 0));
    }
    expect(limped).toBeGreaterThan(35);
  });

  it('applies boons', () => {
    const rng = new Rng(6);
    const t = team(rng, 2).map((g) => withGenes(g, [['swift', 3], ['keen', 2]]));
    const at = (boon: string): Expedition => {
      const r = newExpedition(3, 0, t, 'tide', 2, []);
      r.boons.push(boon as never);
      return r;
    };
    const plain = newExpedition(3, 0, t, 'tide', 2, []);
    // diffs keep the plain odds clear of the clamp
    const DIFF: Record<string, number> = { brawl: 2, hazard: 2, chase: 9, forage: 6 };
    const odds = (r: Expedition, kind: string) => {
      const c = { ...choices(plain)[0], kind: kind as never, diff: DIFF[kind] };
      return oddsOf(r, c);
    };
    expect(odds(at('brawler'), 'brawl')).toBeGreaterThan(odds(plain, 'brawl'));
    expect(odds(at('eyes'), 'hazard')).toBeGreaterThan(odds(plain, 'hazard'));
    expect(odds(at('surefoot'), 'hazard')).toBe(odds(plain, 'hazard') + 15);
    expect(odds(at('tailwind'), 'chase')).toBe(odds(plain, 'chase') + 15);
    expect(odds(at('reckless'), 'forage')).toBe(odds(plain, 'forage') + 20);

    // pickBoon goes through the offer, and second wind / charm change stamina
    for (let i = 0; i < 60; i++) {
      const r = newExpedition(100 + i, i, t, 'moss', 1, []);
      act(r, cautious(r));
      act(r, cautious(r));
      expect(r.phase).toBe('boon');
      const offer = boons(r);
      const k = offer.findIndex((b) => b.id === 'secondwind');
      if (k < 0) continue;
      const before = r.stamina;
      pickBoon(r, k);
      expect(r.stamina).toBe(before + 1);
      expect(r.boons).toContain('secondwind');
      expect(r.phase).toBe('cards');
      expect(boons(r)).toEqual([]);
      break;
    }
    const charmed = at('charm');
    charmed.charm = true;
    charmed.team = t.map((g) => withGenes(g, [['tender', 1]]));
    charmed.tier = 5;
    const lost = pick(charmed, 0);
    if (!lost.ok) expect(charmed.stamina).toBe(STAMINA);
    expect(charmed.charm).toBe(lost.ok);

    // forager pays on every forage, won or lost
    const fr = at('forager');
    const fi = choices(fr).findIndex((c) => c.kind === 'forage');
    if (fi >= 0) expect(pick(fr, fi).got.essence).toBeGreaterThanOrEqual(2);
  });

  it('offers valid wild genomes at the nest, mostly of unknown families', () => {
    const rng = new Rng(7);
    const known = ['crawler', 'hopper', 'glider'] as const;
    let unknown = 0, n = 0;
    for (let i = 0; i < 200; i++) {
      const g = expeditionGenome(rng, ELEMENTS[i % 5], 1 + (i % 5), [...known]);
      validGenome(g);
      expect(g.element).toBe(ELEMENTS[i % 5]);
      if (!known.includes(g.family as never)) unknown++;
    }
    expect(unknown).toBeGreaterThan(150);
    const strong = withGenes(team(rng, 5)[0], [['keen', 5], ['swift', 5], ['strong', 5], ['hardy', 5]]);
    for (let i = 0; i < 40; i++) {
      const r = newExpedition(i, i, [strong, strong, strong], ELEMENTS[i % 5], 1 + (i % 5), [...known]);
      while (r.phase !== 'nest' && r.phase !== 'done') act(r, cautious(r));
      if (r.phase !== 'nest') continue;
      n++;
      const prizes = nestPrizes(r);
      expect(prizes.map((p) => p.k)).toEqual(['egg', 'essence', 'gene']);
      const egg = prizes[0];
      if (egg.k === 'egg') validGenome(egg.genome);
      const eggs = r.loot.eggs.length;
      pickNest(r, 0);
      expect(r.loot.eggs.length).toBe(eggs + 1);
      expect(r.phase).toBe('done');
    }
    expect(n).toBeGreaterThan(30);
  });

  it('auto runs bring home about 60% of what a greedy player does', () => {
    let active = 0, auto = 0;
    for (let i = 0; i < 200; i++) {
      const rng = new Rng(i + 50);
      const tier = rng.int(1, 5);
      const t = team(rng, tier);
      const region = ELEMENTS[i % 5];
      active += lootValue(playOut(newExpedition(i, i, t, region, tier, []), greedy).loot);
      const a = autoRun(i, i, t, region, tier, []);
      expect(autoRun(i, i, t, region, tier, [])).toEqual(a);
      auto += lootValue(a.loot);
    }
    const ratio = auto / active;
    expect(ratio).toBeGreaterThan(0.5);
    expect(ratio).toBeLessThan(0.7);
  });
});
