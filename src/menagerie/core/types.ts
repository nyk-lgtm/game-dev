// shared contract for the menagerie prototype: core, render, names and the page all build against these types

export const FAMILIES = ['crawler', 'hopper', 'glider', 'swimmer', 'burrower', 'stalker', 'bloomer', 'drifter'] as const;
export type Family = (typeof FAMILIES)[number];

export const ELEMENTS = ['tide', 'ember', 'moss', 'frost', 'spark'] as const;
export type Element = (typeof ELEMENTS)[number];
export type Biome = Element | 'plain';

export const TRAITS = ['gatherer', 'nester', 'tender', 'strong', 'swift', 'hardy', 'keen'] as const;
export type Trait = (typeof TRAITS)[number];

export interface Gene {
  trait: Trait;
  /** 1..5 */
  tier: number;
}

export const PART_SLOTS = ['head', 'body', 'limbs', 'tail', 'crest', 'pattern'] as const;
export type PartSlot = (typeof PART_SLOTS)[number];
/** variants per slot; every family's art draws indices 0..PART_VARIANTS-1 for every slot */
export const PART_VARIANTS = 6;

export interface Parts {
  head: number;
  body: number;
  limbs: number;
  tail: number;
  crest: number;
  pattern: number;
  /** main and accent hue, 0..359 */
  hue: number;
  hue2: number;
}

export interface Genome {
  family: Family;
  /** a chimera's second body plan; absent for ordinary creatures */
  chimera?: Family;
  element: Element;
  parts: Parts;
  /** at most 4, no trait twice */
  genes: Gene[];
  /** mutations in its line so far */
  mutations: number;
  /** 0 none, 1..3 a rare marking drawn on the body */
  marking: number;
}

export const RARITIES = ['common', 'uncommon', 'rare', 'epic', 'mythic'] as const;
export type Rarity = (typeof RARITIES)[number];

export interface Creature {
  id: number;
  genome: Genome;
  /** sim seconds when it hatched */
  born: number;
  /** index into State.tiles, or null when resting in the pen */
  tile: number | null;
}

export interface Tile {
  q: number;
  r: number;
  biome: Biome;
  /** bought tiles hold a creature; unbought ones are shown as the next tiles to buy */
  owned: boolean;
}

export interface Egg {
  id: number;
  genome: Genome;
  /** sim seconds when it hatches */
  hatchAt: number;
  /** where it came from, for the hatch card */
  from: 'shop' | 'nest' | 'splice' | 'visitor' | 'round';
}

export interface BestiaryEntry {
  key: string;
  family: Family;
  element: Element;
  /** first genome seen, used for the portrait */
  genome: Genome;
  /** sim seconds when first found */
  found: number;
  /** 0..5, +1 each time the species is made again */
  stars: number;
  best: Rarity;
}

export interface State {
  v: number;
  seed: number;
  /** sim clock in seconds */
  t: number;
  bloom: number;
  essence: number;
  /** lifetime Bloom this migration (for Lineage later) */
  earned: number;
  creatures: Creature[];
  eggs: Egg[];
  nextId: number;
  tiles: Tile[];
  /** purchases so far, for cost growth */
  bought: { eggs: number; tiles: number; shrines: number; nests: number };
  /** splices done; seeds each splice's rng */
  splices: number;
  /** mutation charge 0..CHARGE_MAX; full guarantees a mutation */
  charge: number;
  /** bought eggs in a row that were below rare */
  dry: number;
  bestiary: Record<string, BestiaryEntry>;
  /** families the player can buy eggs of */
  known: Family[];
  /** rounds banked so far; a round's ticket carries it so only its own result counts */
  rounds: number;
}

/** what the page animates and lists on the return card; produced by core's advance and actions */
export type GameEvent =
  | { k: 'hatch'; t: number; creature: number; newSpecies: boolean; key: string }
  | { k: 'nest'; t: number; egg: number }
  | { k: 'splice'; t: number; egg: number; mutated: boolean; newSpecies: boolean; key: string; rarity: Rarity }
  | { k: 'star'; t: number; key: string; stars: number }
  | { k: 'milestone'; t: number; family: Family; count: number }
  | { k: 'family'; t: number; family: Family };
