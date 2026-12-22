import { Rng, mixSeed } from '../../shared/rng';
import type { Element, Family, Rarity } from './types';

export const STATE_V = 1;
export const CHARGE_MAX = 5;
export const MAX_GENES = 4;
export const MAX_TIER = 5;
export const MAX_STARS = 5;
/** island radius in hex rings around the centre */
export const ISLAND_RADIUS = 3;

export const TUNE = {
  /** Bloom/s by gatherer tier; index 0 = no gatherer gene */
  gather: [0.2, 1, 3, 8, 20, 50],
  rarityMult: { common: 1, uncommon: 1.5, rare: 2.5, epic: 5, mythic: 12 } as Record<Rarity, number>,
  /** element factor on its own biome / the opposed one */
  own: 2,
  opposed: 0.5,
  /** per tender tier on a neighbour */
  tender: 0.25,
  /** per bestiary star of the species */
  star: 0.1,
  /** cost_n = b · r^n */
  egg: { b: 40, r: 1.25 },
  tile: { b: 50, r: 1.6 },
  nest: { b: 200, r: 1.9 },
  eggHatch: 5,
  spliceHatch: 8,
  mutation: 0.2,
  chimera: 0.08,
  nestCap: 3,
  /** seconds between nest eggs by nester tier 1..5 */
  layEvery: [240, 180, 120, 75, 45],
  /** release refund as a share of the next wild egg's price */
  refund: 0.25,
  /** output multiplier for each family milestone reached */
  milestone: 2,
  /** chance in % of each rarity from a bought egg, and from one laid in the nest */
  wildOdds: { common: 45, uncommon: 33, rare: 18, epic: 3.5, mythic: 0.5 } as Record<Rarity, number>,
  nestOdds: { common: 75, uncommon: 20, rare: 4.5, epic: 0.5, mythic: 0 } as Record<Rarity, number>,
  /** at most this many bought eggs in a row below rare */
  dryMax: 5,
  /** wild egg trait weights, in TRAITS order */
  traitWeights: [3, 1, 1, 1, 1, 1, 1],
};

/** creatures of a family (chimeras count for both) needed for each ×milestone */
export const MILESTONES: Record<Family, number[]> = {
  crawler: [8, 20, 40],
  hopper: [10, 24, 48],
  glider: [12, 28, 56],
  swimmer: [10, 25, 50],
  burrower: [8, 22, 45],
  stalker: [12, 30, 60],
  bloomer: [9, 24, 50],
  drifter: [11, 26, 52],
};

/** the biome each element suffers on (spark shorts out in water) */
export const OPPOSED: Record<Element, Element> = {
  tide: 'ember',
  ember: 'tide',
  moss: 'frost',
  frost: 'moss',
  spark: 'tide',
};

/** egg price growth on islands saved before eggs had odds */
export const OLD_EGG_R = 1.12;

export const T_NEW = 0x6e6577, T_TILES = 0x74696c, T_EGG = 0x656767, T_NEST = 0x6e7374, T_SPLICE = 0x73706c, T_ROUND = 0x726e64;

/** a stream per purpose: each part is hashed in turn so (a, b) never collides with (a + b) */
export function rngFor(seed: number, ...parts: number[]): Rng {
  let h = seed >>> 0;
  for (const p of parts) h = mixSeed(h, p >>> 0);
  return new Rng(h);
}
