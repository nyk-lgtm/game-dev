import {
  FAMILIES,
  RARITIES,
  type Creature,
  type Egg,
  type Family,
  type GameEvent,
  type Gene,
  type Genome,
  type Rarity,
  type State,
} from './types';
import {
  CHARGE_MAX,
  MAX_STARS,
  MILESTONES,
  OLD_EGG_R,
  STATE_V,
  T_EGG,
  T_NEST,
  T_NEW,
  T_SPLICE,
  TUNE,
  rngFor,
} from './tune';
import {
  cloneGenome,
  mergeGenes,
  mutate,
  nestGenome,
  rarityOf,
  rarityRank,
  speciesKey,
  spliceFamilies,
  spliceGenome,
  tierOf,
  wildGenome,
  bearRarity,
  rollRarity,
} from './genome';
import { biomeFactor, makeTiles, neighbourIndex } from './island';

export type ActionResult = { ok: true; events: GameEvent[]; id?: number } | { ok: false; error: string };

const fail = (error: string): ActionResult => ({ ok: false, error });

/** forced genes of the first wild eggs, so the opening teaches gatherer, nester, tender */
const OPENING_TRAITS = ['gatherer', 'nester', 'tender'] as const;

/** a fresh island: centre + ring owned, one egg on the shore that hatches at once */
export function newGame(seed: number): State {
  const rng = rngFor(seed, T_NEW);
  const first = rng.pick(FAMILIES);
  const second = rng.pick(FAMILIES.filter((f) => f !== first));
  const shore = wildGenome(rng, first, 'gatherer');
  return {
    v: STATE_V,
    seed: seed >>> 0,
    t: 0,
    bloom: 0,
    essence: 0,
    earned: 0,
    creatures: [],
    eggs: [{ id: 1, genome: shore, hatchAt: 0, from: 'visitor' }],
    nextId: 2,
    tiles: makeTiles(seed, shore.element),
    bought: { eggs: 0, tiles: 0, shrines: 0, nests: 0 },
    splices: 0,
    charge: CHARGE_MAX,
    dry: 0,
    bestiary: {},
    known: [first, second],
    rounds: 0,
  };
}

// ---------------------------------------------------------------- costs

const costOf = (c: { b: number; r: number }, n: number) => Math.ceil(c.b * Math.pow(c.r, n));
export const eggCost = (s: State): number => costOf(TUNE.egg, s.bought.eggs);
export const tileCost = (s: State): number => costOf(TUNE.tile, s.bought.tiles);
export const nestCost = (s: State): number => costOf(TUNE.nest, s.bought.nests);
export const nestCap = (s: State): number => TUNE.nestCap + s.bought.nests;
export const releaseRefund = (s: State): number => Math.floor(TUNE.refund * eggCost(s));

// ---------------------------------------------------------------- queries

/** nest eggs wait for collectNest with hatchAt -1 */
export const inNest = (e: Egg): boolean => e.from === 'nest' && e.hatchAt < 0;
export const nestEggs = (s: State): Egg[] => s.eggs.filter(inNest);
export const penned = (s: State): Creature[] => s.creatures.filter((c) => c.tile === null);
export const creatureById = (s: State, id: number): Creature | undefined => s.creatures.find((c) => c.id === id);
export const occupant = (s: State, tile: number): Creature | undefined => s.creatures.find((c) => c.tile === tile);

export function freeTiles(s: State): number[] {
  const used = new Set(s.creatures.map((c) => c.tile));
  return s.tiles.flatMap((t, i) => (t.owned && !used.has(i) ? [i] : []));
}

/** unowned tiles next to an owned one */
export function buyable(s: State): number[] {
  const nb = neighbourIndex(s.tiles);
  return s.tiles.flatMap((t, i) => (!t.owned && nb[i].some((j) => s.tiles[j].owned) ? [i] : []));
}

/** creatures of a family on the island, pen included; chimeras count for both */
export const familyCount = (s: State, f: Family): number =>
  s.creatures.filter((c) => c.genome.family === f || c.genome.chimera === f).length;

/** ×TUNE.milestone for each of the family's milestones reached */
export function familyMult(s: State, f: Family): number {
  const n = familyCount(s, f);
  return Math.pow(TUNE.milestone, MILESTONES[f].filter((m) => n >= m).length);
}

/** the next milestone count for a family, or null past the last */
export const nextMilestone = (s: State, f: Family): number | null =>
  MILESTONES[f].find((m) => familyCount(s, f) < m) ?? null;

export const layEvery = (g: Genome): number => {
  const t = tierOf(g, 'nester');
  return t ? TUNE.layEvery[t - 1] : 0;
};

export interface Output {
  g: number;
  rarity: Rarity;
  R: number;
  F: number;
  /** tender tiers on neighbouring tiles */
  T: number;
  stars: number;
  U: number;
  /** Bloom/s; 0 in the pen */
  total: number;
}

/** the factors of a creature's Bloom/s, as if on `tile` (default: where it is) */
export function outputParts(s: State, c: Creature, tile: number | null = c.tile): Output {
  const g = TUNE.gather[tierOf(c.genome, 'gatherer')];
  const rarity = rarityOf(c.genome);
  const R = TUNE.rarityMult[rarity];
  const stars = s.bestiary[speciesKey(c.genome)]?.stars ?? 0;
  const U = Math.max(familyMult(s, c.genome.family), c.genome.chimera ? familyMult(s, c.genome.chimera) : 0);
  if (tile === null) return { g, rarity, R, F: 1, T: 0, stars, U, total: 0 };
  const F = biomeFactor(c.genome.element, s.tiles[tile].biome);
  let T = 0;
  for (const j of neighbourIndex(s.tiles)[tile]) {
    const n = occupant(s, j);
    if (n && n !== c) T += tierOf(n.genome, 'tender');
  }
  const total = g * R * F * (1 + TUNE.tender * T) * (1 + TUNE.star * stars) * U;
  return { g, rarity, R, F, T, stars, U, total };
}

export const outputOf = (s: State, c: Creature): number => outputParts(s, c).total;

/** island Bloom/s */
export function bloomRate(s: State): number {
  let r = 0;
  for (const c of s.creatures) if (c.tile !== null) r += outputParts(s, c).total;
  return r;
}

// ---------------------------------------------------------------- time

function nextLay(c: Creature, after: number): number {
  const n = layEvery(c.genome);
  let k = Math.floor((after - c.born) / n) + 1;
  while (c.born + k * n <= after) k++;
  return c.born + k * n;
}

/** the best free owned tile for a creature, or null when the island is full */
function bestFreeTile(s: State, c: Creature): number | null {
  let best: number | null = null;
  let bestF = -1;
  for (const i of freeTiles(s)) {
    const f = biomeFactor(c.genome.element, s.tiles[i].biome);
    if (f > bestF) [best, bestF] = [i, f];
  }
  return best;
}

function hatch(s: State, e: Egg, t: number, out: GameEvent[]) {
  s.eggs.splice(s.eggs.indexOf(e), 1);
  const c: Creature = { id: e.id, genome: e.genome, born: t, tile: null };
  const before = FAMILIES.map((f) => familyCount(s, f));
  s.creatures.push(c);
  c.tile = bestFreeTile(s, c);
  const key = speciesKey(c.genome);
  const rarity = rarityOf(c.genome);
  const entry = s.bestiary[key];
  out.push({ k: 'hatch', t, creature: c.id, newSpecies: !entry, key });
  if (!entry) {
    s.bestiary[key] = {
      key,
      family: c.genome.family,
      element: c.genome.element,
      genome: cloneGenome(c.genome),
      found: t,
      stars: 0,
      best: rarity,
    };
  } else {
    if (rarityRank(rarity) > rarityRank(entry.best)) entry.best = rarity;
    if (entry.stars < MAX_STARS) out.push({ k: 'star', t, key, stars: ++entry.stars });
  }
  FAMILIES.forEach((f, i) => {
    const n = familyCount(s, f);
    if (n > before[i] && MILESTONES[f].includes(n)) out.push({ k: 'milestone', t, family: f, count: n });
  });
}

function lay(s: State, c: Creature, t: number, out: GameEvent[]) {
  const k = Math.round((t - c.born) / layEvery(c.genome));
  const egg: Egg = { id: s.nextId++, genome: nestGenome(rngFor(s.seed, T_NEST, c.id, k), c.genome), hatchAt: -1, from: 'nest' };
  s.eggs.push(egg);
  out.push({ k: 'nest', t, egg: egg.id });
}

const accrue = (s: State, dt: number, rate: number) => {
  if (dt <= 0) return;
  s.bloom += rate * dt;
  s.earned += rate * dt;
  s.t += dt;
};

/** runs the island for dt seconds, jumping event to event; exact for any split of dt */
export function advance(s: State, dt: number): GameEvent[] {
  const end = s.t + Math.max(0, dt);
  const out: GameEvent[] = [];
  for (;;) {
    let next = Infinity;
    for (const e of s.eggs) if (!inNest(e)) next = Math.min(next, Math.max(e.hatchAt, s.t));
    const nestOpen = nestEggs(s).length < nestCap(s);
    const lays = new Map<Creature, number>();
    if (nestOpen) for (const c of s.creatures) if (c.tile !== null && layEvery(c.genome) > 0) lays.set(c, nextLay(c, s.t));
    for (const at of lays.values()) next = Math.min(next, at);
    if (next > end) break;
    const rate = bloomRate(s);
    accrue(s, next - s.t, rate);
    s.t = next;
    const due = s.eggs.filter((e) => !inNest(e) && e.hatchAt <= next).sort((a, b) => a.hatchAt - b.hatchAt || a.id - b.id);
    for (const e of due) hatch(s, e, next, out);
    const layers = [...lays].filter(([, at]) => at === next).map(([c]) => c).sort((a, b) => a.id - b.id);
    for (const c of layers) {
      if (!s.creatures.includes(c) || c.tile === null || nestEggs(s).length >= nestCap(s)) continue;
      lay(s, c, next, out);
    }
  }
  accrue(s, end - s.t, bloomRate(s));
  s.t = end;
  return out;
}

// ---------------------------------------------------------------- actions

/** buys a wild egg of a known family */
export function buyEgg(s: State, family: Family): ActionResult {
  if (!s.known.includes(family)) return fail('You have not met that family yet');
  const cost = eggCost(s);
  if (s.bloom < cost) return fail(`Needs ${cost} Bloom`);
  s.bloom -= cost;
  const n = s.bought.eggs++;
  const rng = rngFor(s.seed, T_EGG, s.nextId);
  const rarity = rollRarity(rng, TUNE.wildOdds, s.dry >= TUNE.dryMax ? 'rare' : 'common');
  s.dry = rarityRank(rarity) >= rarityRank('rare') ? 0 : s.dry + 1;
  const g = bearRarity(wildGenome(rng, family), rarity, rng, OPENING_TRAITS[n]);
  const egg: Egg = { id: s.nextId++, genome: g, hatchAt: s.t + TUNE.eggHatch, from: 'shop' };
  s.eggs.push(egg);
  return { ok: true, events: [], id: egg.id };
}

/** bought eggs until one is sure to be rare or better, that one included */
export const eggsToRare = (s: State): number => TUNE.dryMax + 1 - s.dry;

/** hatches every egg in the nest now */
export function collectNest(s: State): ActionResult {
  const eggs = nestEggs(s);
  if (!eggs.length) return fail('The nest is empty');
  for (const e of eggs) e.hatchAt = s.t;
  return { ok: true, events: advance(s, 0) };
}

/** moves a creature to an owned tile (swapping with whoever is there) or to the pen */
export function place(s: State, id: number, tile: number | null): ActionResult {
  const c = creatureById(s, id);
  if (!c) return fail('No such creature');
  if (tile !== null) {
    const t = s.tiles[tile];
    if (!t) return fail('No such tile');
    if (!t.owned) return fail('Buy that tile first');
    const other = occupant(s, tile);
    if (other && other !== c) other.tile = c.tile;
  }
  c.tile = tile;
  return { ok: true, events: [] };
}

/** buys an unowned tile next to the island */
export function buyTile(s: State, tile: number): ActionResult {
  const t = s.tiles[tile];
  if (!t) return fail('No such tile');
  if (t.owned) return fail('Already yours');
  if (!buyable(s).includes(tile)) return fail('Grow the island out to it first');
  const cost = tileCost(s);
  if (s.bloom < cost) return fail(`Needs ${cost} Bloom`);
  s.bloom -= cost;
  s.bought.tiles++;
  t.owned = true;
  return { ok: true, events: [] };
}

/** one more nest slot */
export function buyNest(s: State): ActionResult {
  const cost = nestCost(s);
  if (s.bloom < cost) return fail(`Needs ${cost} Bloom`);
  s.bloom -= cost;
  s.bought.nests++;
  return { ok: true, events: [] };
}

export interface SpliceOdds {
  /** genes the child is sure to have (a mutation can only add to them) */
  genes: Gene[];
  families: Family[];
  /** chance the child is a chimera */
  chimera: number;
  /** chance of a mutation: 1 when the charge is full */
  mutation: number;
  /** rarity without a mutation, and the least it is with one */
  rarity: Rarity;
  rarityMutated: Rarity;
  /** seconds to hatch */
  hatch: number;
}

/** what a splice of a and b promises, for the preview; null if either is missing */
export function spliceOdds(s: State, a: number, b: number): SpliceOdds | null {
  const ca = creatureById(s, a);
  const cb = creatureById(s, b);
  if (!ca || !cb || a === b) return null;
  const genes = mergeGenes(ca.genome.genes, cb.genome.genes);
  const { families, chimera } = spliceFamilies(ca.genome, cb.genome);
  const mutations = Math.max(ca.genome.mutations, cb.genome.mutations);
  const base: Genome = { ...ca.genome, genes, mutations };
  return {
    genes,
    families,
    chimera,
    mutation: s.charge >= CHARGE_MAX ? 1 : TUNE.mutation,
    rarity: rarityOf(base),
    rarityMutated: rarityOf({ ...base, mutations: mutations + 1 }),
    hatch: s.splices === 0 ? 0 : TUNE.spliceHatch,
  };
}

/** uses up a and b for one egg; the first splice hatches at once */
export function splice(s: State, a: number, b: number): ActionResult {
  const ca = creatureById(s, a);
  const cb = creatureById(s, b);
  if (!ca || !cb) return fail('No such creature');
  if (a === b) return fail('Pick two different creatures');
  const rng = rngFor(s.seed, T_SPLICE, s.splices);
  const g = spliceGenome(ca.genome, cb.genome, rng);
  const mutated = s.charge >= CHARGE_MAX || rng.next() < TUNE.mutation;
  // the first splice shows off a marking rather than jumping the economy with a tier
  if (mutated) mutate(g, rng, s.splices === 0 ? 'marking' : undefined);
  s.charge = mutated ? 0 : s.charge + 1;
  s.creatures = s.creatures.filter((c) => c !== ca && c !== cb);
  const first = s.splices === 0;
  s.splices++;
  const egg: Egg = { id: s.nextId++, genome: g, hatchAt: first ? s.t : s.t + TUNE.spliceHatch, from: 'splice' };
  s.eggs.push(egg);
  const key = speciesKey(g);
  const events: GameEvent[] = [
    { k: 'splice', t: s.t, egg: egg.id, mutated, newSpecies: !s.bestiary[key], key, rarity: rarityOf(g) },
  ];
  if (first) events.push(...advance(s, 0));
  return { ok: true, events, id: egg.id };
}

/** lets a creature go for a small refund; the last one stays */
export function release(s: State, id: number): ActionResult {
  const c = creatureById(s, id);
  if (!c) return fail('No such creature');
  if (s.creatures.length + s.eggs.filter((e) => !inNest(e)).length <= 1) return fail('Your last creature stays');
  const refund = releaseRefund(s);
  s.creatures = s.creatures.filter((x) => x !== c);
  s.bloom += refund;
  return { ok: true, events: [] };
}

// ---------------------------------------------------------------- saves

export const serialize = (s: State): string => JSON.stringify(s);

/** a saved state, or null if it isn't one this version can read */
export function deserialize(str: string): State | null {
  let s: State;
  try {
    s = JSON.parse(str);
  } catch {
    return null;
  }
  if (!s || typeof s !== 'object' || s.v !== STATE_V) return null;
  const ok =
    Number.isFinite(s.t) &&
    Number.isFinite(s.bloom) &&
    Array.isArray(s.creatures) &&
    Array.isArray(s.eggs) &&
    Array.isArray(s.tiles) &&
    Array.isArray(s.known) &&
    s.bought &&
    s.bestiary &&
    typeof s.bestiary === 'object';
  if (!ok) return null;
  if (!Number.isInteger(s.rounds) || s.rounds < 0) s.rounds = 0;
  // islands from before eggs had odds only ever hatched commons, so their next egg is a good one
  if (s.dry === undefined) {
    s.dry = TUNE.dryMax;
    // prices climb faster now, so count fewer eggs as bought and the next one costs about what it did
    s.bought.eggs = Math.min(s.bought.eggs, Math.max(OPENING_TRAITS.length, Math.floor((s.bought.eggs * Math.log(OLD_EGG_R)) / Math.log(TUNE.egg.r))));
  }
  return s;
}

export const highestRarity = (s: State): Rarity | null => {
  let best = -1;
  for (const c of s.creatures) best = Math.max(best, rarityRank(rarityOf(c.genome)));
  return best < 0 ? null : RARITIES[best];
};
