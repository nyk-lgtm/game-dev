import { describe, expect, it } from 'vitest';
import { creatureLore, islandLanguage, islandName, regionName, speciesLore, speciesName } from '../../src/menagerie/core/names';
import { speciesKey } from '../../src/menagerie/core/genome';
import { ELEMENTS, FAMILIES, PART_VARIANTS, TRAITS, type Genome } from '../../src/menagerie/core/types';
import { Rng } from '../../src/shared/rng';

function genome(rng: Rng, over: Partial<Genome> = {}): Genome {
  const p = () => rng.int(0, PART_VARIANTS - 1);
  const traits = rng.shuffle([...TRAITS]).slice(0, rng.int(1, 4));
  return {
    family: rng.pick(FAMILIES),
    element: rng.pick(ELEMENTS),
    parts: { head: p(), body: p(), limbs: p(), tail: p(), crest: p(), pattern: p(), hue: rng.int(0, 359), hue2: rng.int(0, 359) },
    genes: traits.map((trait) => ({ trait, tier: rng.int(1, 5) })),
    mutations: 0,
    marking: 0,
    ...over,
  };
}

/** every species a save can hold: family × chimera × element × head × body */
function allSpecies(): Genome[] {
  const out: Genome[] = [];
  const rng = new Rng(1);
  for (const family of FAMILIES)
    for (const chimera of [undefined, ...FAMILIES.filter((f) => f !== family)])
      for (const element of ELEMENTS)
        for (let head = 0; head < PART_VARIANTS; head++)
          for (let body = 0; body < PART_VARIANTS; body++) {
            const g = genome(rng, { family, element, ...(chimera ? { chimera } : {}) });
            g.parts.head = head;
            g.parts.body = body;
            out.push(g);
          }
  return out;
}

const SEEDS = [1, 42, 777, 123456, 0xdeadbeef, 9, 31337, 2024];

describe('species names', () => {
  it('are deterministic and depend only on the species key', () => {
    const rng = new Rng(5);
    for (const seed of SEEDS) {
      const g = genome(rng);
      const twin = genome(rng, { family: g.family, element: g.element });
      twin.parts.head = g.parts.head;
      twin.parts.body = g.parts.body;
      expect(speciesKey(twin)).toBe(speciesKey(g));
      expect(speciesName(seed, twin)).toEqual(speciesName(seed, g));
      expect(speciesName(seed, g)).toEqual(speciesName(seed, structuredClone(g)));
    }
  });

  it('never collide within a save, over every possible species', () => {
    const all = allSpecies();
    expect(all.length).toBeGreaterThan(500);
    for (const seed of SEEDS) {
      const byWord = new Map<string, string>();
      for (const g of all) byWord.set(speciesName(seed, g).word, speciesKey(g));
      expect(byWord.size).toBe(all.length);
    }
  });

  it('share the element and family roots', () => {
    const rng = new Rng(8);
    for (const seed of SEEDS) {
      const L = islandLanguage(seed);
      for (let i = 0; i < 200; i++) {
        const g = genome(rng, rng.next() < 0.3 ? { chimera: rng.pick(FAMILIES) } : {});
        const n = speciesName(seed, g);
        expect(n.roots[0]).toBe(L.element[g.element].syl);
        expect(n.roots[1]).toBe(L.family[g.family].syl);
        if (g.chimera) expect(n.roots[2]).toBe(L.family[g.chimera].syl);
        expect(n.word.toLowerCase()).toBe(n.roots.join(''));
        expect(n.gloss).toContain(g.family);
      }
      const roots = [...Object.values(L.element), ...Object.values(L.family)].map((r) => r.syl);
      expect(new Set(roots).size).toBe(roots.length);
    }
  });

  it('are pronounceable: 3-4 open syllables, 12 letters at most, capitalised', () => {
    const all = allSpecies();
    const bad: string[] = [];
    for (const seed of [...SEEDS, ...Array.from({ length: 40 }, (_, i) => i * 7919 + 3)]) {
      for (const g of all.filter((_, i) => i % 13 === 0)) {
        const { word, roots } = speciesName(seed, g);
        // never three consonants or three vowels in a row
        const ok = word.length <= 12 && roots.length >= 3 && roots.length <= 4 && /^[A-Z][a-z]+$/.test(word) && !/[^aeiou]{3}|[aeiou]{3}/.test(word.toLowerCase());
        if (!ok) bad.push(`${seed}: ${word}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('give the island and its regions names', () => {
    for (const seed of SEEDS) {
      expect(islandName(seed)).toMatch(/^[A-Z][a-z]+$/);
      const regions = ELEMENTS.map((e) => regionName(seed, e));
      expect(new Set(regions).size).toBe(ELEMENTS.length);
      for (const e of ELEMENTS) expect(regionName(seed, e, 5)).not.toBe(regionName(seed, e, 1));
    }
  });
});

describe('lore', () => {
  it('is deterministic, filled in and varied within a species', () => {
    const rng = new Rng(3);
    const base = genome(rng);
    const lines = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const g = genome(rng, { family: base.family, element: base.element });
      g.parts.head = base.parts.head;
      g.parts.body = base.parts.body;
      const line = creatureLore(42, g);
      expect(line).toBe(creatureLore(42, structuredClone(g)));
      expect(line).not.toMatch(/[{}]/);
      expect(line).toMatch(/^[A-Z].*\.$/);
      lines.add(line);
    }
    expect(lines.size).toBeGreaterThanOrEqual(15);
  });

  it('lists distinct lines for a bestiary page', () => {
    const rng = new Rng(4);
    for (let i = 0; i < 50; i++) {
      const g = genome(rng);
      const ls = speciesLore(7, g, 4);
      expect(ls[0]).toBe(creatureLore(7, g));
      expect(new Set(ls).size).toBe(ls.length);
      expect(ls.length).toBe(4);
    }
  });
});
