import { mixSeed, Rng } from '../../shared/rng';
import { ELEMENT_WORDS, speciesName } from './names';
import { FAMILIES, PART_VARIANTS, TRAITS, type Element, type Family, type Gene, type Genome, type Trait } from './types';

export const STOPS = 8;
export const STAMINA = 3;
/** stops (0-based) that open with a boon offer */
export const BOON_STOPS = [2, 5];
export const NEST_STOP = STOPS - 1;
/** share of the loot an auto run brings home */
export const AUTO_SHARE = 0.6;

export type CardKind = 'forage' | 'chase' | 'brawl' | 'hazard';
export const KIND_TRAIT: Record<CardKind, Trait> = { forage: 'keen', chase: 'swift', brawl: 'strong', hazard: 'hardy' };
const KINDS: CardKind[] = ['forage', 'chase', 'brawl', 'hazard'];

export interface GeneSample {
  trait: Trait;
  tier: number;
}

export interface Loot {
  essence: number;
  genes: GeneSample[];
  eggs: Genome[];
}

export type Reward = { k: 'essence'; n: number } | { k: 'gene'; gene: GeneSample } | { k: 'egg'; genome: Genome };

export interface Card {
  kind: CardKind;
  /** template index into CARDS */
  t: number;
  title: string;
  text: string;
  /** compared with the team's power in the card's trait */
  diff: number;
  reward: Reward;
}

export interface CardView extends Card {
  /** success chance, 5..95 */
  odds: number;
}

export type BoonId =
  | 'brawler'
  | 'forager'
  | 'surefoot'
  | 'tailwind'
  | 'secondwind'
  | 'charm'
  | 'hoard'
  | 'trophies'
  | 'eyes'
  | 'steady'
  | 'reckless'
  | 'scholar';

export interface Boon {
  id: BoonId;
  title: string;
  text: string;
}

export const BOONS: Boon[] = [
  { id: 'brawler', title: 'Scrapper', text: 'Swift counts as Strong in a Brawl.' },
  { id: 'forager', title: 'Full Pouches', text: 'Every Forage also gives 2 Essence, win or lose.' },
  { id: 'surefoot', title: 'Sure Footing', text: '+15% on Hazards.' },
  { id: 'tailwind', title: 'Tailwind', text: '+15% on Chases.' },
  { id: 'secondwind', title: 'Second Wind', text: '+1 stamina now.' },
  { id: 'charm', title: 'Lucky Charm', text: 'The next failure costs no stamina.' },
  { id: 'hoard', title: 'Magpie', text: 'Essence found is worth half again.' },
  { id: 'trophies', title: 'Trophies', text: 'A won Brawl also gives a gene sample.' },
  { id: 'eyes', title: 'Night Eyes', text: 'Keen counts as Hardy on Hazards.' },
  { id: 'steady', title: 'Steady Hands', text: '+10% on any card below 50%.' },
  { id: 'reckless', title: 'Reckless', text: '+20% on everything, but failures cost 2 stamina.' },
  { id: 'scholar', title: 'Field Notes', text: 'Gene samples come one tier higher (max 5).' },
];

interface Template {
  kind: CardKind;
  title: string;
  text: string;
  win: string;
  lose: string;
}

// {who} = the team member best at the card, {ground}/{stuff}/{foe}/{gust}/{season} = the region's words
export const CARDS: Template[] = [
  { kind: 'forage', title: 'Glinting Cache', text: 'Something shiny is wedged deep in {ground}.', win: '{who} digs it free.', lose: '{who} digs until its claws ache, for nothing.' },
  { kind: 'forage', title: 'Hidden Patch', text: 'A ring of {stuff} grows where nobody looks.', win: '{who} spots the ring at once.', lose: 'The team walks past it twice.' },
  { kind: 'forage', title: 'Old Burrow', text: 'An empty den, still smelling of its owner.', win: '{who} sniffs out a stash.', lose: 'The den collapses in a cloud of dust.' },
  { kind: 'forage', title: 'Scent on the Wind', text: 'The {gust} carries something sweet.', win: '{who} follows the trail to its end.', lose: 'The trail fades into {gust}.' },
  { kind: 'forage', title: 'Tangled Hollow', text: 'Roots and {stuff} knot together over a hollow.', win: '{who} picks the knot apart.', lose: 'Thorns snag the team on the way out.' },
  { kind: 'forage', title: 'Moonlit Seeds', text: 'Pale seeds open only for a moment at dusk.', win: '{who} is there when they open.', lose: 'They close before anyone notices.' },
  { kind: 'chase', title: 'Startled Runner', text: 'A small beast bolts with something in its mouth.', win: '{who} overtakes it in three bounds.', lose: 'It vanishes into {ground}.' },
  { kind: 'chase', title: 'Rolling Egg', text: 'An egg tumbles down the slope toward the drop.', win: '{who} catches it at the edge.', lose: 'The team skids after it and tumbles too.' },
  { kind: 'chase', title: 'Thieving Flock', text: 'Birds make off with the team\'s {stuff}.', win: '{who} harries them until they drop it.', lose: 'The flock wheels away, cawing.' },
  { kind: 'chase', title: 'Race the {Gust}', text: 'A wall of {gust} is coming. Outrun it?', win: '{who} leads the team clear, laughing.', lose: 'The {gust} catches them in the open.' },
  { kind: 'chase', title: 'Glimmer Trail', text: 'Lights skip ahead, leaving sparks of essence.', win: '{who} keeps pace with the lights.', lose: 'The lights wink out, one by one.' },
  { kind: 'chase', title: 'Fleeing Herd', text: 'A herd stampedes, shedding as it runs.', win: '{who} weaves through the herd.', lose: 'The herd tramples the path flat.' },
  { kind: 'brawl', title: 'Den Guardian', text: '{Foe} guard a den full of treasures.', win: '{who} sends them scattering.', lose: 'The {foe} chase the team off.' },
  { kind: 'brawl', title: 'Territorial Brute', text: 'A huge beast blocks the only path.', win: '{who} stares it down, then shoves it aside.', lose: 'The brute wins the shoving match.' },
  { kind: 'brawl', title: 'Ambush', text: '{Foe} leap from cover.', win: '{who} turns the ambush around.', lose: 'The team retreats, bruised.' },
  { kind: 'brawl', title: 'Rival Pack', text: 'Another pack wants this ground.', win: '{who} settles it quickly.', lose: 'The rival pack holds the ground.' },
  { kind: 'brawl', title: 'Boulder Gate', text: 'A great stone seals a cave mouth.', win: '{who} rolls the stone away.', lose: 'The stone will not budge an inch.' },
  { kind: 'brawl', title: 'Hungry Shadow', text: 'Something large circles the camp at night.', win: '{who} drives it off before dawn.', lose: 'Nobody sleeps; the shadow takes its fill.' },
  { kind: 'hazard', title: 'Crumbling Ledge', text: 'The only way on is a narrow, cracking ledge.', win: '{who} tests each step and leads across.', lose: 'The ledge gives way underfoot.' },
  { kind: 'hazard', title: 'Stinging {Gust}', text: 'A storm of {gust} rolls in, worse than {season}.', win: '{who} shelters the team until it passes.', lose: 'The {gust} wears the team down.' },
  { kind: 'hazard', title: 'Sinking Ground', text: '{Ground} turns soft and grasping.', win: '{who} finds firm footing.', lose: 'The team struggles free, exhausted.' },
  { kind: 'hazard', title: 'Bitter Spring', text: 'The only water here tastes wrong.', win: '{who} drinks first and shrugs it off.', lose: 'The team spends the day feeling sick.' },
  { kind: 'hazard', title: 'Long Night', text: 'Night falls early and cold.', win: '{who} keeps watch till morning.', lose: 'Morning comes slowly.' },
  { kind: 'hazard', title: 'Spore Cloud', text: 'A burst of spores drifts across the path.', win: '{who} pushes through, sneezing.', lose: 'The spores leave everyone dizzy.' },
];

export interface StopLog {
  stop: number;
  card: Card;
  odds: number;
  ok: boolean;
  text: string;
  /** what this pick added, if anything */
  got: Loot;
  stamina: number;
}

export type NestPrize = { k: 'egg'; genome: Genome; title: string } | { k: 'essence'; n: number; title: string } | { k: 'gene'; gene: GeneSample; title: string };

export interface Expedition {
  seed: number;
  index: number;
  team: Genome[];
  region: Element;
  tier: number;
  known: Family[];
  stop: number;
  phase: 'boon' | 'cards' | 'nest' | 'done';
  stamina: number;
  boons: BoonId[];
  /** a Lucky Charm waiting for the next failure */
  charm: boolean;
  loot: Loot;
  log: StopLog[];
  picks: number[];
  limped: boolean;
}

export interface Rewards {
  loot: Loot;
  limped: boolean;
  /** card stops played */
  stops: number;
  wins: number;
  boons: BoonId[];
}

const T_EXP = 0x657870, T_DEAL = 0x64656c, T_ROLL = 0x726f6c, T_BOON = 0x626f6e, T_NEST = 0x6e7374, T_EGG = 0x656767;

function rngFor(seed: number, ...parts: number[]): Rng {
  let h = seed >>> 0;
  for (const p of parts) h = mixSeed(h, p >>> 0);
  return new Rng(h);
}

const ELEMENT_ID: Record<Element, number> = { tide: 1, ember: 2, moss: 3, frost: 4, spark: 5 };
const expRng = (r: Expedition, ...parts: number[]) => rngFor(r.seed, T_EXP, r.index, ELEMENT_ID[r.region], r.tier, ...parts);

const clampTier = (n: number) => Math.max(1, Math.min(5, Math.round(n)));
const emptyLoot = (): Loot => ({ essence: 0, genes: [], eggs: [] });

/** a full valid wild genome of the region's element */
export function expeditionGenome(rng: Rng, element: Element, tier: number, known: Family[]): Genome {
  const unknown = FAMILIES.filter((f) => !known.includes(f));
  const family = unknown.length && rng.next() < 0.75 ? rng.pick(unknown) : rng.pick(FAMILIES);
  const part = () => rng.int(0, PART_VARIANTS - 1);
  const traits = rng.shuffle([...TRAITS]).slice(0, rng.int(1, Math.min(4, 1 + Math.ceil(tier / 2))));
  const genes: Gene[] = traits.map((trait) => ({ trait, tier: clampTier(tier - 1 + rng.int(0, 1)) }));
  return {
    family,
    element,
    parts: { head: part(), body: part(), limbs: part(), tail: part(), crest: part(), pattern: part(), hue: rng.int(0, 359), hue2: rng.int(0, 359) },
    genes,
    mutations: 0,
    marking: rng.next() < 0.06 ? rng.int(1, 3) : 0,
  };
}

const essenceFor = (tier: number, stop: number) => 3 + tier * 3 + stop;

function dealCard(r: Expedition, rng: Rng, kind: CardKind, stop: number): Card {
  const pool = CARDS.map((c, i) => [c, i] as const).filter(([c]) => c.kind === kind);
  const [tpl, t] = rng.pick(pool);
  const w = ELEMENT_WORDS[r.region];
  const roll = rng.next();
  let reward: Reward;
  if (roll < 0.1 && stop >= 2) reward = { k: 'egg', genome: expeditionGenome(rngFor(rng.int(0, 0x7fffffff), T_EGG), r.region, r.tier, r.known) };
  else if (roll < 0.38) {
    const trait = rng.next() < 0.6 ? KIND_TRAIT[kind] : rng.pick(TRAITS);
    reward = { k: 'gene', gene: { trait, tier: clampTier(r.tier - 1 + rng.int(0, 1)) } };
  } else reward = { k: 'essence', n: Math.round(essenceFor(r.tier, stop) * (0.8 + rng.next() * 0.5)) };
  const fill = (s: string) =>
    s.replace(/\{(\w+)\}/g, (_, k: string) => {
      const v = (w as Record<string, string>)[k.toLowerCase()];
      if (v === undefined) return `{${k}}`;
      const bare = v.replace(/^the /, '');
      return k[0] === k[0].toUpperCase() ? (k === 'Ground' ? v : bare).replace(/^./, (c) => c.toUpperCase()) : v;
    });
  return {
    kind,
    t,
    title: fill(tpl.title),
    text: fill(tpl.text),
    diff: Math.round((r.tier * 0.9 + stop * 0.15 - 0.3 + rng.next() * 0.8) * 10) / 10,
    reward,
  };
}

/** the three cards of a stop; fixed by the seed, whatever was picked before */
function dealStop(r: Expedition, stop: number): Card[] {
  const rng = expRng(r, T_DEAL, stop);
  const kinds = rng.shuffle([...KINDS]).slice(0, 3);
  return kinds.map((k) => dealCard(r, rng, k, stop));
}

/** the team's tier sum in the trait a card tests, with boons that let one trait stand in for another */
export function teamPower(team: Genome[], kind: CardKind, boons: BoonId[]): number {
  const tierOf = (g: Genome, t: Trait) => g.genes.find((x) => x.trait === t)?.tier ?? 0;
  return team.reduce((sum, g) => {
    let p = tierOf(g, KIND_TRAIT[kind]);
    if (kind === 'brawl' && boons.includes('brawler')) p = Math.max(p, tierOf(g, 'swift'));
    if (kind === 'hazard' && boons.includes('eyes')) p = Math.max(p, tierOf(g, 'keen'));
    return sum + p;
  }, 0);
}

/** success chance in percent */
export function oddsOf(r: Expedition, card: Card): number {
  const home = r.team.filter((g) => g.element === r.region).length * 4;
  let o = 60 - 4 * (r.tier - 1) + 11 * (teamPower(r.team, card.kind, r.boons) - card.diff) + home;
  const b = r.boons;
  if (card.kind === 'hazard' && b.includes('surefoot')) o += 15;
  if (card.kind === 'chase' && b.includes('tailwind')) o += 15;
  if (b.includes('reckless')) o += 20;
  if (b.includes('steady') && o < 50) o += 10;
  return Math.max(5, Math.min(95, Math.round(o)));
}

export function newExpedition(seed: number, index: number, team: Genome[], region: Element, tier: number, known: Family[]): Expedition {
  return {
    seed,
    index,
    team: team.slice(0, 3),
    region,
    tier: clampTier(tier),
    known: [...known],
    stop: 0,
    phase: BOON_STOPS.includes(0) ? 'boon' : 'cards',
    stamina: STAMINA,
    boons: [],
    charm: false,
    loot: emptyLoot(),
    log: [],
    picks: [],
    limped: false,
  };
}

/** the stop's cards with odds, or [] outside the card phase */
export function choices(r: Expedition): CardView[] {
  if (r.phase !== 'cards') return [];
  return dealStop(r, r.stop).map((c) => ({ ...c, odds: oddsOf(r, c) }));
}

/** the boons on offer, or [] outside the boon phase */
export function boons(r: Expedition): Boon[] {
  if (r.phase !== 'boon') return [];
  const rng = expRng(r, T_BOON, r.stop);
  return rng.shuffle(BOONS.filter((b) => !r.boons.includes(b.id))).slice(0, 3);
}

/** the Wild Nest's three prizes, or [] before it */
export function nestPrizes(r: Expedition): NestPrize[] {
  if (r.phase !== 'nest') return [];
  const rng = expRng(r, T_NEST);
  const genome = expeditionGenome(rng, r.region, r.tier, r.known);
  const trait = rng.pick(TRAITS);
  const geneTier = clampTier(r.tier + (r.boons.includes('scholar') ? 1 : 0));
  return [
    { k: 'egg', genome, title: `A wild ${genome.family} egg` },
    { k: 'essence', n: essenceFor(r.tier, STOPS) * 4, title: 'The nest\'s hoard' },
    { k: 'gene', gene: { trait, tier: geneTier }, title: `A ${trait} gene sample` },
  ];
}

const bestAt = (r: Expedition, kind: CardKind): Genome => {
  const power = (g: Genome) => teamPower([g], kind, r.boons);
  return r.team.reduce((a, g) => (power(g) > power(a) ? g : a), r.team[0]);
};

function addLoot(to: Loot, from: Loot) {
  to.essence += from.essence;
  to.genes.push(...from.genes);
  to.eggs.push(...from.eggs);
}

function advance(r: Expedition) {
  if (r.stamina <= 0) {
    r.limped = true;
    r.phase = 'done';
    return;
  }
  r.stop++;
  r.phase = r.stop === NEST_STOP ? 'nest' : BOON_STOPS.includes(r.stop) ? 'boon' : 'cards';
}

/** play card i of this stop; mutates the run and returns what happened */
export function pick(r: Expedition, i: number): StopLog {
  const cards = choices(r);
  const card = cards[i];
  if (!card) throw new Error(`no card ${i} at stop ${r.stop} (${r.phase})`);
  const ok = expRng(r, T_ROLL, r.stop, i).int(0, 99) < card.odds;
  const got = emptyLoot();
  const hoard = r.boons.includes('hoard') ? 1.5 : 1;
  const scholar = r.boons.includes('scholar') ? 1 : 0;
  if (card.kind === 'forage' && r.boons.includes('forager')) got.essence += 2;
  if (ok) {
    const rw = card.reward;
    if (rw.k === 'essence') got.essence += Math.round(rw.n * hoard);
    else if (rw.k === 'gene') got.genes.push({ trait: rw.gene.trait, tier: clampTier(rw.gene.tier + scholar) });
    else got.eggs.push(rw.genome);
    if (card.kind === 'brawl' && r.boons.includes('trophies')) {
      const trait = TRAITS[expRng(r, T_ROLL, r.stop, 99).int(0, TRAITS.length - 1)];
      got.genes.push({ trait, tier: clampTier(r.tier - 1 + scholar) });
    }
  } else if (r.charm) r.charm = false;
  else r.stamina = Math.max(0, r.stamina - (r.boons.includes('reckless') ? 2 : 1));
  addLoot(r.loot, got);
  const who = speciesName(r.seed, bestAt(r, card.kind)).word;
  const tpl = CARDS[card.t];
  const text = (ok ? tpl.win : tpl.lose).replace('{who}', who).replace(/\{(\w+)\}/g, (_, k: string) => (ELEMENT_WORDS[r.region] as Record<string, string>)[k] ?? k);
  const log: StopLog = { stop: r.stop, card, odds: card.odds, ok, text, got, stamina: r.stamina };
  r.log.push(log);
  r.picks.push(i);
  advance(r);
  return log;
}

/** take boon i of the offer */
export function pickBoon(r: Expedition, i: number): Boon {
  const b = boons(r)[i];
  if (!b) throw new Error(`no boon ${i} at stop ${r.stop} (${r.phase})`);
  r.boons.push(b.id);
  if (b.id === 'secondwind') r.stamina++;
  if (b.id === 'charm') r.charm = true;
  r.picks.push(i);
  r.phase = 'cards';
  return b;
}

/** take prize i of the Wild Nest; ends the run */
export function pickNest(r: Expedition, i: number): NestPrize {
  const p = nestPrizes(r)[i];
  if (!p) throw new Error(`no nest prize ${i}`);
  if (p.k === 'egg') r.loot.eggs.push(p.genome);
  else if (p.k === 'essence') r.loot.essence += Math.round(p.n * (r.boons.includes('hoard') ? 1.5 : 1));
  else r.loot.genes.push(p.gene);
  r.picks.push(i);
  r.phase = 'done';
  return p;
}

/** apply one recorded pick to whatever the run is waiting for */
export function act(r: Expedition, i: number): void {
  if (r.phase === 'boon') pickBoon(r, i);
  else if (r.phase === 'cards') pick(r, i);
  else if (r.phase === 'nest') pickNest(r, i);
  else throw new Error('expedition is over');
}

/** give up and walk home with the loot so far */
export function retreat(r: Expedition): void {
  r.phase = 'done';
}

export function finish(r: Expedition): Rewards {
  const eggs = [...r.loot.eggs];
  // the first trip always meets someone new, or the hint that sent the player out would lie
  const unknown = FAMILIES.filter((f) => !r.known.includes(f));
  if (r.index === 0 && unknown.length && !eggs.some((g) => unknown.includes(g.family))) {
    const rng = expRng(r, T_EGG, STOPS);
    eggs.push({ ...expeditionGenome(rng, r.region, r.tier, r.known), family: rng.pick(unknown) });
  }
  return {
    loot: { essence: r.loot.essence, genes: [...r.loot.genes], eggs },
    limped: r.limped,
    stops: r.log.length,
    wins: r.log.filter((l) => l.ok).length,
    boons: [...r.boons],
  };
}

export function replayExpedition(seed: number, index: number, team: Genome[], region: Element, tier: number, known: Family[], picks: number[]): Expedition {
  const r = newExpedition(seed, index, team, region, tier, known);
  for (const i of picks) act(r, i);
  return r;
}

/** essence-equivalent worth of loot, for comparing policies */
export function lootValue(l: Loot): number {
  return l.essence + l.genes.reduce((s, g) => s + 4 + 4 * g.tier, 0) + l.eggs.reduce((s, g) => s + 20 + 4 * g.genes.reduce((a, x) => a + x.tier, 0), 0);
}

export type Policy = (r: Expedition) => number;

const rewardValue = (rw: Reward) => lootValue(rw.k === 'essence' ? { essence: rw.n, genes: [], eggs: [] } : rw.k === 'gene' ? { essence: 0, genes: [rw.gene], eggs: [] } : { essence: 0, genes: [], eggs: [rw.genome] });

/** the safest card, the first boon offered, the nest's essence */
export const cautious: Policy = (r) => {
  if (r.phase === 'cards') {
    const cs = choices(r);
    return cs.reduce((b, c, i) => (c.odds > cs[b].odds ? i : b), 0);
  }
  return r.phase === 'nest' ? 1 : 0;
};

/** best expected value card, the nest's most valuable prize */
export const greedy: Policy = (r) => {
  if (r.phase === 'cards') {
    const cs = choices(r);
    const ev = (c: CardView) => (c.odds / 100) * rewardValue(c.reward) - (1 - c.odds / 100) * 4;
    return cs.reduce((b, c, i) => (ev(c) > ev(cs[b]) ? i : b), 0);
  }
  if (r.phase === 'nest') {
    const ps = nestPrizes(r);
    const v = (p: NestPrize) => (p.k === 'egg' ? lootValue({ essence: 0, genes: [], eggs: [p.genome] }) : p.k === 'gene' ? lootValue({ essence: 0, genes: [p.gene], eggs: [] }) : p.n);
    return ps.reduce((b, p, i) => (v(p) > v(ps[b]) ? i : b), 0);
  }
  return 0;
};

export function playOut(r: Expedition, policy: Policy): Expedition {
  while (r.phase !== 'done') act(r, policy(r));
  return r;
}

/** the same route played hands-off by the cautious policy, bringing home AUTO_SHARE of its loot */
export function autoRun(seed: number, index: number, team: Genome[], region: Element, tier: number, known: Family[]): Rewards {
  const r = playOut(newExpedition(seed, index, team, region, tier, known), cautious);
  const out = finish(r);
  // keep every item whose running share crosses a whole number, so the cut is deterministic
  const thin = <T>(xs: T[]) => xs.filter((_, i) => Math.round((i + 1) * AUTO_SHARE) > Math.round(i * AUTO_SHARE));
  out.loot = { essence: Math.round(out.loot.essence * AUTO_SHARE), genes: thin(out.loot.genes), eggs: thin(out.loot.eggs) };
  return out;
}
