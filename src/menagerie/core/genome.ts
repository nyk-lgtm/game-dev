import type { Rng } from '../../shared/rng';
import {
  ELEMENTS,
  FAMILIES,
  PART_SLOTS,
  PART_VARIANTS,
  RARITIES,
  TRAITS,
  type Element,
  type Family,
  type Gene,
  type Genome,
  type Parts,
  type Rarity,
  type Trait,
} from './types';
import { MAX_GENES, MAX_TIER, TUNE } from './tune';

export const geneSum = (g: Genome): number => g.genes.reduce((n, x) => n + x.tier, 0);

export const tierOf = (g: Genome, trait: Trait): number => g.genes.find((x) => x.trait === trait)?.tier ?? 0;

/** rarity from gene tiers, mutations and chimera */
export function rarityOf(g: Genome): Rarity {
  const sum = geneSum(g);
  const m = g.mutations;
  if (sum >= 14 || g.genes.some((x) => x.tier >= 5) || (g.chimera && m >= 3)) return 'mythic';
  if (sum >= 10 && m >= 2) return 'epic';
  if (sum >= 7 || m >= 1) return 'rare';
  if (sum >= 4) return 'uncommon';
  return 'common';
}

export const rarityRank = (r: Rarity): number => RARITIES.indexOf(r);

/** family (+chimera), element, head and body: what makes a species look the same */
export const speciesKey = (g: Genome): string =>
  `${g.family}${g.chimera ? '+' + g.chimera : ''}.${g.element}.${g.parts.head}${g.parts.body}`;

const traitRank = (t: Trait) => TRAITS.indexOf(t);

/** best tiers first, ties in TRAITS order */
export const sortGenes = (genes: Gene[]): Gene[] =>
  genes.sort((a, b) => b.tier - a.tier || traitRank(a.trait) - traitRank(b.trait));

/** union of both gene sets; a trait both carry at the same tier goes up one, else the better tier stays; best MAX_GENES kept */
export function mergeGenes(a: Gene[], b: Gene[]): Gene[] {
  const tiers = new Map<Trait, number>();
  for (const x of a) tiers.set(x.trait, x.tier);
  for (const x of b) {
    const t = tiers.get(x.trait);
    tiers.set(x.trait, t === undefined ? x.tier : t === x.tier ? Math.min(MAX_TIER, t + 1) : Math.max(t, x.tier));
  }
  return sortGenes([...tiers].map(([trait, tier]) => ({ trait, tier }))).slice(0, MAX_GENES);
}

function weightedTrait(rng: Rng): Trait {
  const w = TUNE.traitWeights;
  let x = rng.next() * w.reduce((n, v) => n + v, 0);
  for (let i = 0; i < TRAITS.length; i++) if ((x -= w[i]) < 0) return TRAITS[i];
  return TRAITS[TRAITS.length - 1];
}

function randomParts(rng: Rng): Parts {
  const hue = rng.int(0, 359);
  return {
    head: rng.int(0, PART_VARIANTS - 1),
    body: rng.int(0, PART_VARIANTS - 1),
    limbs: rng.int(0, PART_VARIANTS - 1),
    tail: rng.int(0, PART_VARIANTS - 1),
    crest: rng.int(0, PART_VARIANTS - 1),
    pattern: rng.int(0, PART_VARIANTS - 1),
    hue,
    hue2: (hue + rng.int(90, 270)) % 360,
  };
}

/** gene tiers of a hatchling of each rarity */
const BORN_TIERS: Record<Rarity, number[]> = {
  common: [1],
  uncommon: [2, 2],
  rare: [2, 2, 1],
  epic: [3, 3, 2, 2],
  mythic: [4, 4, 3, 3],
};
/** rares and up are born mutated and marked, so they look special without the gene tiers that splicing would compound */
const BORN_MUTATIONS: Record<Rarity, number> = { common: 0, uncommon: 0, rare: 1, epic: 2, mythic: 3 };
const BORN_MARKING: Record<Rarity, number> = { common: 0, uncommon: 0, rare: 1, epic: 2, mythic: 3 };

/** a rarity drawn from odds in %, no lower than `least` */
export function rollRarity(rng: Rng, odds: Record<Rarity, number>, least: Rarity = 'common'): Rarity {
  const pool = RARITIES.slice(rarityRank(least));
  let x = rng.next() * pool.reduce((n, r) => n + odds[r], 0);
  for (const r of pool) if ((x -= odds[r]) < 0) return r;
  return pool[pool.length - 1];
}

/** gives a genome the genes, mutations and marking of a hatchling of rarity r; `trait` is always among them */
export function bearRarity(g: Genome, r: Rarity, rng: Rng, trait?: Trait): Genome {
  const tiers = rng.shuffle([...BORN_TIERS[r]]);
  const traits: Trait[] = trait ? [trait] : [];
  while (traits.length < tiers.length) {
    const t = weightedTrait(rng);
    if (!traits.includes(t)) traits.push(t);
  }
  g.genes = sortGenes(traits.map((t, i) => ({ trait: t, tier: tiers[i] })));
  g.mutations = BORN_MUTATIONS[r];
  g.marking = BORN_MARKING[r];
  return g;
}

/** a common with one tier-1 gene; `trait` forces the gene */
export function wildGenome(rng: Rng, family: Family, trait?: Trait, element?: Element): Genome {
  const el = rng.pick(ELEMENTS);
  const parts = randomParts(rng);
  const t = weightedTrait(rng);
  return { family, element: element ?? el, parts, genes: [{ trait: trait ?? t, tier: 1 }], mutations: 0, marking: 0 };
}

/** a nest egg: the parent's species with fresh minor parts and its own rarity */
export function nestGenome(rng: Rng, parent: Genome): Genome {
  const g = wildGenome(rng, parent.family, undefined, parent.element);
  g.chimera = parent.chimera;
  if (!g.chimera) delete g.chimera;
  g.parts.head = parent.parts.head;
  g.parts.body = parent.parts.body;
  return bearRarity(g, rollRarity(rng, TUNE.nestOdds), rng);
}

/** circular midpoint of two hues plus a little jitter */
function blendHue(a: number, b: number, rng: Rng): number {
  let d = b - a;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return (((Math.round(a + d / 2 + rng.int(-8, 8)) % 360) + 360) % 360);
}

const MUTATION_KINDS = ['gene', 'tier', 'part', 'marking'] as const;
export type MutationKind = (typeof MUTATION_KINDS)[number];
const MUTATION_WEIGHTS = [3, 3, 2, 2];

/** applies one mutation in place (of kind `force` if given) and returns what changed */
export function mutate(g: Genome, rng: Rng, force?: MutationKind): MutationKind {
  const missing = TRAITS.filter((t) => !g.genes.some((x) => x.trait === t));
  const ok = [
    g.genes.length < MAX_GENES && missing.length > 0,
    g.genes.some((x) => x.tier < MAX_TIER),
    true,
    g.marking < 3,
  ];
  const w = MUTATION_WEIGHTS.map((v, i) => (ok[i] ? v : 0));
  let x = rng.next() * w.reduce((n, v) => n + v, 0);
  let k = 0;
  while (k < w.length - 1 && (x -= w[k]) >= 0) k++;
  const kind = force ?? MUTATION_KINDS[k];
  if (kind === 'gene') g.genes.push({ trait: rng.pick(missing), tier: 1 });
  else if (kind === 'tier') {
    const up = g.genes.filter((x) => x.tier < MAX_TIER);
    rng.pick(up).tier++;
  } else if (kind === 'part') {
    const slot = rng.pick(PART_SLOTS);
    const v = g.parts[slot];
    g.parts[slot] = (v + rng.int(1, PART_VARIANTS - 1)) % PART_VARIANTS;
  } else g.marking++;
  sortGenes(g.genes);
  g.mutations++;
  return kind;
}

/** families the child of a and b can have, and its chimera chance */
export function spliceFamilies(a: Genome, b: Genome): { families: Family[]; chimera: number } {
  const families = a.family === b.family ? [a.family] : [a.family, b.family];
  const chanceWith = (p: Genome, o: Genome) =>
    [p.chimera, o.chimera].some((f) => f && f !== p.family) ? 1 : o.family !== p.family ? TUNE.chimera : 0;
  return { families, chimera: (chanceWith(a, b) + chanceWith(b, a)) / 2 };
}

/** the child genome before any mutation; draws a fixed number of values from rng */
export function spliceGenome(a: Genome, b: Genome, rng: Rng): Genome {
  const fromA = rng.next() < 0.5;
  const primary = fromA ? a : b;
  const other = fromA ? b : a;
  const chimeraRoll = rng.next();
  // a parent's second body plan breeds true unless it would equal the primary family
  const chimera = [primary.chimera, other.chimera, other.family].find(
    (f, i) => f && f !== primary.family && (i < 2 || chimeraRoll < TUNE.chimera),
  );
  const element = rng.next() < 0.5 ? a.element : b.element;
  const parts = { ...a.parts };
  for (const slot of PART_SLOTS) parts[slot] = rng.next() < 0.5 ? a.parts[slot] : b.parts[slot];
  parts.hue = blendHue(a.parts.hue, b.parts.hue, rng);
  parts.hue2 = blendHue(a.parts.hue2, b.parts.hue2, rng);
  const g: Genome = {
    family: primary.family,
    element,
    parts,
    genes: mergeGenes(a.genes, b.genes),
    mutations: Math.max(a.mutations, b.mutations),
    marking: Math.max(a.marking, b.marking),
  };
  if (chimera) g.chimera = chimera;
  return g;
}

export const cloneGenome = (g: Genome): Genome => ({
  ...g,
  parts: { ...g.parts },
  genes: g.genes.map((x) => ({ ...x })),
});

const isInt = (v: unknown, lo: number, hi: number): v is number => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;

/** a fresh copy of a genome read from outside (storage, another page), or null if it isn't a well-formed one */
export function cleanGenome(x: unknown): Genome | null {
  if (!x || typeof x !== 'object') return null;
  const g = x as Record<string, unknown>;
  const p = g.parts as Record<string, unknown> | null;
  if (!FAMILIES.includes(g.family as Family) || !ELEMENTS.includes(g.element as Element)) return null;
  if (g.chimera !== undefined && (!FAMILIES.includes(g.chimera as Family) || g.chimera === g.family)) return null;
  if (!p || typeof p !== 'object' || !PART_SLOTS.every((k) => isInt(p[k], 0, PART_VARIANTS - 1))) return null;
  if (!isInt(p.hue, 0, 359) || !isInt(p.hue2, 0, 359)) return null;
  if (!Array.isArray(g.genes) || g.genes.length > MAX_GENES) return null;
  const genes: Gene[] = [];
  for (const raw of g.genes as unknown[]) {
    const x = raw as Partial<Gene> | null;
    if (!x || !TRAITS.includes(x.trait as Trait) || !isInt(x.tier, 1, MAX_TIER) || genes.some((y) => y.trait === x.trait)) return null;
    genes.push({ trait: x.trait as Trait, tier: x.tier });
  }
  if (!isInt(g.mutations, 0, 255) || !isInt(g.marking, 0, 3)) return null;
  const parts = Object.fromEntries([...PART_SLOTS, 'hue', 'hue2'].map((k) => [k, p[k]])) as unknown as Parts;
  const out: Genome = { family: g.family as Family, element: g.element as Element, parts, genes: sortGenes(genes), mutations: g.mutations, marking: g.marking };
  if (g.chimera !== undefined) out.chimera = g.chimera as Family;
  return out;
}
