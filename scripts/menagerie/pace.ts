// greedy bot over the opening: npx vite-node scripts/menagerie/pace.ts [seeds] [minutes]
import {
  RARITIES,
  TUNE,
  advance,
  bloomRate,
  buyEgg,
  buyNest,
  buyTile,
  buyable,
  collectNest,
  eggCost,
  familyCount,
  freeTiles,
  highestRarity,
  layEvery,
  nestCap,
  nestCost,
  nestEggs,
  newGame,
  outputOf,
  outputParts,
  penned,
  place,
  rarityOf,
  splice,
  spliceOdds,
  tierOf,
  tileCost,
  type Creature,
  type Rarity,
  type State,
} from '../../src/menagerie/core';

export interface Pace {
  seed: number;
  firstCreature: number;
  second: number;
  firstSplice: number;
  firstRare: number;
  firstTender: number;
  firstEpic: number;
  firstMythic: number;
  ten: number;
  /** bloom/s at the given minutes */
  rate: Record<number, number>;
  s: State;
}

const rank = (r: string | null) => (r ? RARITIES.indexOf(r as never) : -1);

function fillTiles(s: State) {
  for (;;) {
    const free = freeTiles(s);
    const pen = penned(s);
    if (!free.length || !pen.length) break;
    let best: [number, number, number] | null = null;
    for (const c of pen)
      for (const i of free) {
        const v = outputParts(s, c, i).total;
        if (!best || v > best[0]) best = [v, c.id, i];
      }
    place(s, best![1], best![2]);
  }
  // swap a pen creature in for a weaker placed one
  for (const c of penned(s)) {
    let worst: [number, number] | null = null;
    for (const p of s.creatures)
      if (p.tile !== null) {
        const gain = outputParts(s, c, p.tile).total - outputOf(s, p);
        if (gain > 1e-9 && (!worst || gain > worst[0])) worst = [gain, p.id];
      }
    if (worst) place(s, c.id, s.creatures.find((x) => x.id === worst![1])!.tile);
  }
}

const geneSum = (genes: { tier: number }[]) => genes.reduce((n, g) => n + g.tier, 0);

/** rough worth of a genome: its output on a plain tile plus progress toward rarer tiers */
const worth = (gath: number, rarity: Rarity, sum: number) => TUNE.gather[gath] * TUNE.rarityMult[rarity] + (Number(process.env.SW) || 3) * sum;

const worthOf = (c: Creature) =>
  worth(tierOf(c.genome, 'gatherer'), rarityOf(c.genome), geneSum(c.genome.genes));

/** the partner whose child gains most over it, with that gain */
function bestPartner(s: State, p: Creature): [Creature, number] | null {
  let best: [Creature, number] | null = null;
  for (const q of s.creatures) {
    if (q === p) continue;
    const o = spliceOdds(s, p.id, q.id)!;
    const rarity = o.mutation >= 1 ? o.rarityMutated : o.rarity;
    const gain = worth(o.genes.find((g) => g.trait === 'gatherer')?.tier ?? 0, rarity, geneSum(o.genes)) - Math.max(worthOf(q), worthOf(p));
    if (!best || gain > best[1]) best = [q, gain];
  }
  return best;
}

const pending = (s: State) => s.eggs.filter((e) => e.hatchAt >= 0).length;

export function stepBot(s: State) {
  if (nestEggs(s).length) collectNest(s);
  fillTiles(s);
  if (s.splices === 0 && s.creatures.length >= 2) {
    splice(s, s.creatures[0].id, s.creatures[1].id);
    fillTiles(s);
  }
  // grow the island while a tile costs no more than a couple of eggs
  while (penned(s).length && !freeTiles(s).length && buyable(s).length && s.bloom >= tileCost(s) && tileCost(s) <= 2 * eggCost(s)) {
    buyTile(s, buyable(s)[0]);
    fillTiles(s);
  }
  // whoever is left in the pen is spliced into the partner it helps most
  for (const p of penned(s).sort((a, b) => worthOf(a) - worthOf(b))) {
    if (!s.creatures.includes(p) || p.tile !== null) continue;
    const q = bestPartner(s, p);
    if (q) splice(s, p.id, q[0].id);
  }
  fillTiles(s);
  const nesting = s.creatures.some((c) => c.tile !== null && layEvery(c.genome) > 0);
  if (nesting && nestEggs(s).length >= nestCap(s) - 1 && s.bloom >= nestCost(s) && nestCost(s) < 2 * eggCost(s)) buyNest(s);
  if (s.bloom >= eggCost(s) && pending(s) + penned(s).length < 2) {
    const fam = [...s.known].sort((a, b) => familyCount(s, b) - familyCount(s, a))[0];
    buyEgg(s, fam);
  }
}

export function runPace(seed: number, minutes = 30, rateAt = [5, 10, 30]): Pace {
  const s = newGame(seed);
  const p: Pace = {
    seed,
    firstCreature: -1,
    second: -1,
    firstSplice: -1,
    firstRare: -1,
    firstTender: -1,
    firstEpic: -1,
    firstMythic: -1,
    ten: -1,
    rate: {},
    s,
  };
  const mark = (k: keyof Pace, ok: boolean) => {
    if (ok && p[k] === -1) (p[k] as number) = s.t;
  };
  for (let sec = 0; sec <= minutes * 60; sec++) {
    if (sec) advance(s, 1);
    else advance(s, 0);
    mark('firstCreature', s.creatures.length >= 1);
    mark('second', s.creatures.length >= 2);
    stepBot(s);
    const top = rank(highestRarity(s));
    mark('firstCreature', s.creatures.length >= 1);
    mark('second', s.creatures.length >= 2);
    mark('firstSplice', s.splices >= 1);
    mark('firstRare', top >= 2);
    mark('firstEpic', top >= 3);
    mark('firstMythic', top >= 4);
    mark('firstTender', s.creatures.some((c) => tierOf(c.genome, 'tender') > 0));
    mark('ten', s.creatures.length >= 10);
    if (rateAt.includes(sec / 60)) p.rate[sec / 60] = bloomRate(s);
  }
  return p;
}

const fmt = (t: number) => (t < 0 ? '  -  ' : `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, '0')}`.padStart(5));

if (!process.env.VITEST) {
  // TUNE=egg.r:1.2,gather.2:2 tries numbers
  for (const kv of (process.env.TUNE ?? '').split(',').filter(Boolean)) {
    const [path, v] = kv.split(':');
    const keys = path.split('.');
    let o: Record<string, unknown> = TUNE as never;
    for (const k of keys.slice(0, -1)) o = o[k] as Record<string, unknown>;
    o[keys[keys.length - 1]] = Number(v);
  }
  const seeds = Number(process.argv[2] ?? 20);
  const minutes = Number(process.argv[3] ?? 30);
  const marks = [5, 10, 30, 60, 90, 120].filter((m) => m <= minutes);
  console.log(`seed  1st   2nd  splice rare tender  epic mythic  ten  ${marks.map((m) => `b/s@${m}`.padStart(9)).join('')}  rarities`);
  const all: Pace[] = [];
  for (let i = 1; i <= seeds; i++) {
    const p = runPace(i, minutes, marks);
    all.push(p);
    const counts = RARITIES.map((r) => p.s.creatures.filter((c) => rarityOf(c.genome) === r).length).join('/');
    console.log(
      `${String(i).padStart(4)} ${fmt(p.firstCreature)} ${fmt(p.second)} ${fmt(p.firstSplice)} ${fmt(p.firstRare)} ${fmt(p.firstTender)} ${fmt(p.firstEpic)} ${fmt(p.firstMythic)} ${fmt(p.ten)}  ${marks.map((m) => (p.rate[m] ?? 0).toFixed(1).padStart(9)).join('')}  ${counts} n=${p.s.creatures.length} splices=${p.s.splices} eggs=${p.s.bought.eggs} tiles=${p.s.bought.tiles} nests=${p.s.bought.nests}`,
    );
  }
  const med = (xs: number[]) => {
    const v = xs.filter((x) => x >= 0).sort((a, b) => a - b);
    return v.length ? fmt(v[Math.floor(v.length / 2)]) + ` (${v.length}/${xs.length})` : '-';
  };
  console.log(`median: 2nd ${med(all.map((p) => p.second))}, splice ${med(all.map((p) => p.firstSplice))}, tender ${med(all.map((p) => p.firstTender))}, epic ${med(all.map((p) => p.firstEpic))}, mythic ${med(all.map((p) => p.firstMythic))}, ten ${med(all.map((p) => p.ten))}`);
}
