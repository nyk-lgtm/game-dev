import { mixSeed, Rng } from '../../shared/rng';
import { makeLanguage, type Glyph, type Language, type Stroke } from '../../unspoken/core/lang';
import { ELEMENTS, FAMILIES, type Element, type Family, type Genome, type Trait } from './types';

export interface SpeciesName {
  /** romanised, capitalised */
  word: string;
  gloss: string;
  /** syllables in writing order: element, family, [chimera family], form (head consonant + body vowel) */
  roots: string[];
}

export interface Root {
  syl: string;
  /** the unspoken concept whose glyph writes this root */
  concept: string;
  en: string;
}

export interface IslandLanguage {
  lang: Language;
  element: Record<Element, Root>;
  family: Record<Family, Root>;
  /** per head variant: an onset consonant written with a concept's glyph */
  head: Root[];
  /** per body variant: a vowel, maybe closed by the coda */
  body: string[];
  /** place syllables for region names */
  place: Record<Element, Root>;
  /** syllables that deepen a region's name with its tier */
  deep: string[];
  island: string;
}

/** a written root: a glyph, with a small mark under it for the body */
export interface NameGlyph {
  glyph: Glyph;
  under?: Stroke[];
}

// glyph concepts chosen so the script's radicals hint at the meaning
const ELEMENT_CONCEPT: Record<Element, string> = { tide: 'river', ember: 'fire', moss: 'tree', frost: 'moon', spark: 'sun' };
const FAMILY_CONCEPT: Record<Family, string> = {
  crawler: 'stone',
  hopper: 'goat',
  glider: 'bird',
  swimmer: 'fish',
  burrower: 'mountain',
  stalker: 'see',
  bloomer: 'new',
  drifter: 'go',
};
const HEAD_CONCEPTS = ['big', 'small', 'old', 'dark', 'lamp', 'basket'];
const PLACE_CONCEPTS: Record<Element, string> = { tide: 'boat', ember: 'house', moss: 'market', frost: 'rain', spark: 'break' };

const ELEMENT_ADJ: Record<Element, string> = {
  tide: 'tide-born',
  ember: 'ember-blooded',
  moss: 'moss-backed',
  frost: 'frost-furred',
  spark: 'spark-tailed',
};
export const HEAD_EN = ['bright-eyed', 'starry-eyed', 'sleepy', 'fanged', 'doe-eyed', 'cheeky'];
export const BODY_EN = ['plump', 'slender', 'plated', 'long', 'stout', 'fluffy'];
const PLACE_EN: Record<Element, string> = { tide: 'Shoals', ember: 'Cinders', moss: 'Deepwood', frost: 'Rime', spark: 'Stormreach' };

// one tick per body variant, drawn under the head glyph (unit box)
const BODY_MARKS: Stroke[][] = [
  [{ k: 'D', x: 0.5, y: 0.5 }],
  [{ k: 'L', x1: 0.25, y1: 0.5, x2: 0.75, y2: 0.5 }],
  [{ k: 'D', x: 0.3, y: 0.5 }, { k: 'D', x: 0.7, y: 0.5 }],
  [{ k: 'L', x1: 0.25, y1: 0.3, x2: 0.5, y2: 0.7 }, { k: 'L', x1: 0.5, y1: 0.7, x2: 0.75, y2: 0.3 }],
  [{ k: 'O', x: 0.5, y: 0.5, r: 0.22 }],
  [{ k: 'L', x1: 0.25, y1: 0.35, x2: 0.75, y2: 0.35 }, { k: 'L', x1: 0.25, y1: 0.65, x2: 0.75, y2: 0.65 }],
];

const CONS_RE = /(sh|[bcdfghjklmnpqrstvwxyz])(ei|[aeiou])/g;

/** onset consonants and vowels the language's words use, in first-seen order */
function sounds(lang: Language): { cons: string[]; vows: string[] } {
  const cons: string[] = [];
  const vows: string[] = [];
  for (const w of Object.values(lang.words)) {
    for (const m of w.matchAll(CONS_RE)) {
      if (!cons.includes(m[1])) cons.push(m[1]);
      if (!vows.includes(m[2])) vows.push(m[2]);
    }
  }
  return { cons, vows };
}

const firstSyllable = (w: string) => w.match(/^(sh|[bcdfghjklmnpqrstvwxyz])(ei|[aeiou])/)?.[0] ?? '';

const cache = new Map<number, IslandLanguage>();

/** the save's invented language with its name roots, cached per seed */
export function islandLanguage(seed: number): IslandLanguage {
  const hit = cache.get(seed >>> 0);
  if (hit) return hit;
  const lang = makeLanguage(mixSeed(seed, 0x6d656e));
  const rng = new Rng(mixSeed(seed, 0x726f6f));
  const { cons, vows } = sounds(lang);
  const pool = rng.shuffle(cons.flatMap((c) => vows.map((v) => c + v))).sort((a, b) => a.length - b.length);
  const used = new Set<string>();
  // element and family roots are two letters, so a chimera's four syllables stay within 12 letters
  const root = (concept: string, en: string, max: number): Root => {
    const own = firstSyllable(lang.words[concept] ?? '');
    const syl = own && own.length <= max && !used.has(own) ? own : pool.find((s) => !used.has(s) && s.length <= max) ?? pool.find((s) => !used.has(s))!;
    used.add(syl);
    return { syl, concept, en };
  };
  const element = {} as Record<Element, Root>;
  for (const e of ELEMENTS) element[e] = root(ELEMENT_CONCEPT[e], e, 2);
  const family = {} as Record<Family, Root>;
  for (const f of FAMILIES) family[f] = root(FAMILY_CONCEPT[f], f, 2);
  const singles = rng.shuffle(cons.filter((c) => c.length === 1));
  const head = HEAD_CONCEPTS.map((concept, i) => ({ syl: singles[i % singles.length], concept, en: HEAD_EN[i] }));
  const coda = rng.pick(['n', 'r', 'l', 's']);
  const body = BODY_EN.map((_, b) => vows[b % vows.length] + (Math.floor(b / vows.length) % 2 ? coda : ''));
  const place = {} as Record<Element, Root>;
  for (const e of ELEMENTS) place[e] = root(PLACE_CONCEPTS[e], PLACE_EN[e], 3);
  const deep = [root('old', 'old', 3).syl, root('big', 'big', 3).syl];
  const isle = cap(element[ELEMENTS[rng.int(0, 4)]].syl + rng.pick(pool.filter((s) => !used.has(s))) + rng.pick(['n', 'r', 'l', 'th', 'a']));
  const out: IslandLanguage = { lang, element, family, head, body, place, deep, island: isle };
  cache.set(seed >>> 0, out);
  return out;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const variant = (n: number) => ((Math.round(n) % 6) + 6) % 6;

/** roots in writing order; the last is the form, written with the head's glyph */
function speciesRoots(seed: number, g: Genome): Root[] {
  const L = islandLanguage(seed);
  const out = [L.element[g.element], L.family[g.family]];
  if (g.chimera) out.push(L.family[g.chimera]);
  const h = L.head[variant(g.parts.head)];
  out.push({ ...h, syl: h.syl + L.body[variant(g.parts.body)] });
  return out;
}

/** a species' name from the fields of its key (family, chimera, element, head, body) */
export function speciesName(seed: number, g: Genome): SpeciesName {
  const roots = speciesRoots(seed, g).map((r) => r.syl);
  const fam = g.chimera ? `${g.family}-${g.chimera}` : g.family;
  return {
    word: cap(roots.join('')),
    gloss: `${BODY_EN[variant(g.parts.body)]} ${HEAD_EN[variant(g.parts.head)]} ${ELEMENT_ADJ[g.element]} ${fam}`,
    roots,
  };
}

/** glyphs for the name's roots, in writing order */
export function nameGlyphs(seed: number, g: Genome): NameGlyph[] {
  const L = islandLanguage(seed);
  const rs = speciesRoots(seed, g);
  return rs.map((r, i) => (i === rs.length - 1 ? { glyph: L.lang.glyphs[r.concept], under: BODY_MARKS[variant(g.parts.body)] } : { glyph: L.lang.glyphs[r.concept] }));
}

/** what one written root means, for a legend under the name */
export function rootMeanings(seed: number, g: Genome): { syl: string; en: string }[] {
  const rs = speciesRoots(seed, g);
  return rs.map((r, i) => ({ syl: r.syl, en: i === rs.length - 1 ? `${BODY_EN[variant(g.parts.body)]}, ${r.en}` : r.en }));
}

export const islandName = (seed: number): string => islandLanguage(seed).island;

/** a region's place name, e.g. "Tavo Shoals"; higher tiers add a syllable */
export function regionName(seed: number, element: Element, tier = 1): string {
  const L = islandLanguage(seed);
  const deep = tier >= 4 ? L.deep[1] : tier >= 2 ? L.deep[0] : '';
  return `${cap(L.element[element].syl + deep + L.place[element].syl)} ${PLACE_EN[element]}`;
}

// ---------------------------------------------------------------- lore

/** element vocabulary shared with expedition cards */
export const ELEMENT_WORDS: Record<Element, { ground: string; stuff: string; foe: string; gust: string; season: string }> = {
  tide: { ground: 'the tidepools', stuff: 'kelp', foe: 'reef-crabs', gust: 'spray', season: 'the spring tides' },
  ember: { ground: 'the ash fields', stuff: 'cinder-seeds', foe: 'slag beetles', gust: 'hot wind', season: 'the dry moons' },
  moss: { ground: 'the deep moss', stuff: 'spore-pods', foe: 'thorn boars', gust: 'pollen', season: 'the long rains' },
  frost: { ground: 'the snowfields', stuff: 'ice-berries', foe: 'rime wolves', gust: 'sleet', season: 'the white weeks' },
  spark: { ground: 'the storm ridge', stuff: 'glass-beads', foe: 'static wasps', gust: 'thunder', season: 'the storm months' },
};

const TRAIT_ADJ: Record<Trait, string[]> = {
  gatherer: ['Busy', 'Thrifty', 'Hoarding', 'Tireless', 'Bountiful'],
  nester: ['Snug', 'Homely', 'Brooding', 'Doting', 'Devoted'],
  tender: ['Gentle', 'Soothing', 'Mending', 'Healing', 'Saintly'],
  strong: ['Sturdy', 'Strong', 'Mighty', 'Titan', 'Colossal'],
  swift: ['Quick', 'Swift', 'Fleet', 'Blurring', 'Lightning'],
  hardy: ['Tough', 'Hardy', 'Weathered', 'Ironhide', 'Unbreaking'],
  keen: ['Watchful', 'Keen', 'Sharp', 'Farsighted', 'Allseeing'],
};

const TRAIT_LORE: Record<Trait, string[]> = {
  gatherer: [
    'Its {A} paws fill every hollow with {stuff}.',
    'It counts its {stuff} twice before sleeping.',
    'A {A} forager: no {stuff} in {ground} goes unclaimed.',
    'In {season} it lives off the {stuff} it hid.',
  ],
  nester: [
    'It lines its nest with {stuff} before {season}.',
    'Its {A} brood never strays far from the nest.',
    'Eggs laid near it hatch a little sooner.',
    'It guards any egg as if it were its own.',
  ],
  tender: [
    'Its {A} hum calms anything caught in {gust}.',
    'It licks the wounds of creatures not its own.',
    'Wounded {foe} have been seen sleeping beside it.',
    'Sick hatchlings are brought to it first.',
  ],
  strong: [
    'Its {A} jaws can crack the shells of {foe}.',
    'It shoulders boulders aside to reach {stuff}.',
    'Even {foe} give it the path.',
    'Its {A} shoulders carry stones twice its size.',
  ],
  swift: [
    'Its {A} legs outrun the {gust} itself.',
    'It is gone before the {foe} turn their heads.',
    'Few have seen it standing still.',
    'It crosses {ground} in a few {A} bounds.',
  ],
  hardy: [
    'It sleeps through {season} without stirring.',
    'Its {A} hide shrugs off {gust} and worse.',
    'It wades through {ground} as if strolling.',
    '{gust} and {foe} alike leave it unbothered.',
  ],
  keen: [
    'Its {A} eyes find {stuff} in {ground}.',
    'It hears {foe} long before they arrive.',
    'Nothing hides from its {A} gaze in {gust}.',
    'It spots {foe} hiding in {gust}.',
  ],
};

const PART_LORE = [
  'Its {head} face turns toward any sound.',
  'Its {body} body stays warm through {season}.',
  'It shakes {gust} from its coat at dusk.',
  'It naps in {ground} with one eye open.',
  'It hums to itself whenever it finds {stuff}.',
  'Young ones follow its {body} shape everywhere.',
];

const hashGenome = (g: Genome) => {
  let h = mixSeed(g.parts.head, g.parts.body);
  for (const v of [g.parts.limbs, g.parts.tail, g.parts.crest, g.parts.pattern, g.parts.hue, g.parts.hue2, g.mutations, g.marking]) h = mixSeed(h, v);
  for (const x of g.genes) h = mixSeed(h, x.tier * 16 + x.trait.length * 131 + x.trait.charCodeAt(0));
  return h;
};

const at = <T>(xs: readonly T[], i: number) => xs[((i % xs.length) + xs.length) % xs.length];

/** every distinct lore line a genome could get: its genes' lines first, strongest gene first */
function loreLines(g: Genome): string[] {
  const w = ELEMENT_WORDS[g.element];
  const genes = [...g.genes].sort((a, b) => b.tier - a.tier);
  const out: string[] = [];
  const add = (tpl: string, A: string) => {
    const fill: Record<string, string> = { ...w, A, head: at(HEAD_EN, g.parts.head), body: at(BODY_EN, g.parts.body) };
    const line = cap(tpl.replace(/\{(\w+)\}/g, (_, k: string) => fill[k] ?? k));
    if (!out.includes(line)) out.push(line);
  };
  for (const x of genes) for (const tpl of TRAIT_LORE[x.trait]) add(tpl, TRAIT_ADJ[x.trait][Math.min(4, Math.max(0, x.tier - 1))]);
  for (const tpl of PART_LORE) add(tpl, '');
  return out;
}

/** one line of flavour from a creature's genes and parts; individuals of a species mostly get different lines */
export function creatureLore(seed: number, g: Genome): string {
  const lines = loreLines(g);
  const rng = new Rng(mixSeed(seed, hashGenome(g)));
  // lean on the strongest gene's lines, the rest for variety
  const top = g.genes.length ? TRAIT_LORE[g.genes.reduce((a, b) => (b.tier > a.tier ? b : a)).trait].length : 0;
  return rng.next() < 0.6 && top ? lines[rng.int(0, top - 1)] : rng.pick(lines);
}

/** n different lore lines for one creature, for a bestiary page */
export function speciesLore(seed: number, g: Genome, n: number): string[] {
  const lines = loreLines(g);
  const first = creatureLore(seed, g);
  const rest = new Rng(mixSeed(seed, hashGenome(g) ^ 0x6c6f72)).shuffle(lines.filter((l) => l !== first));
  return [first, ...rest].slice(0, n);
}
