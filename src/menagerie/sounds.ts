import { HELLO } from './audio';
import { Bank } from './audio-bank';
import { ClassicComposer } from './audio-classic';
import { CUES, REVEAL, type CueName } from './audio-cues';
import { Composer } from './audio-music';
import { buildRack, classic, playCall, playCue, playNotes, startAir, type Rack } from './audio-synth';
import { MOODS, callOf, type Mood } from './audio-voice';
import { ELEMENTS, FAMILIES, RARITIES, type Element, type Family, type Genome, type Rarity } from './core/types';

const GROUPS: [string, [CueName, string, number?][]][] = [
  [
    'Buttons and sheets',
    [
      ['tap', 'any plain button'],
      ['select', 'pick a creature or region'],
      ['deselect', 'take it back'],
      ['sheetOpen', 'a panel slides up'],
      ['sheetClose', 'a panel goes away'],
      ['error', 'not enough Bloom, no room'],
      ['sure', '“Sure? Tap again”'],
      ['toggle', 'sound switched on'],
    ],
  ],
  [
    'Eggs',
    [
      ['buyEgg', 'buying an egg'],
      ['eggLand', 'it settles on the shore'],
      ['wobble', 'the egg rocks'],
      ['crack', 'the shell cracks'],
      ['hatch', 'it bursts open'],
      ['layNest', 'a nester lays an egg'],
      ['collectNest', 'taking eggs from the nest', 3],
      ['nestUp', 'a bigger nest'],
    ],
  ],
  [
    'The island',
    [
      ['lift', 'picking a creature up'],
      ['placeGood', 'its own biome (×2)'],
      ['placePlain', 'an ordinary tile'],
      ['placeBad', 'the wrong biome (×½)'],
      ['toPen', 'back to the pen'],
      ['buyLand', 'buying a tile'],
      ['landGrown', 'the new tile blooms'],
      ['release', 'letting a creature go'],
      ['bloomLand', 'Bloom petals reach the counter', 12],
      ['essenceLand', 'Essence reaches the counter', 8],
    ],
  ],
  [
    'Splicing',
    [
      ['infuse', 'adding a mutation charge'],
      ['charge', 'the machine winds up'],
      ['burst', 'the hybrid egg appears'],
    ],
  ],
  [
    'Expeditions',
    [
      ['setOff', 'the team sets off'],
      ['pick', 'choosing a card'],
      ['success', 'it worked'],
      ['setback', 'it didn’t'],
      ['boon', 'a boon or nest prize'],
      ['finish', 'expedition complete'],
      ['limp', 'the team limps home'],
      ['home', 'bringing the loot home'],
      ['newFamily', 'a family never met before'],
    ],
  ],
  [
    'Big moments',
    [
      ['star', 'first star', 1],
      ['star', 'fifth star', 5],
      ['milestone', 'family ×2'],
      ['welcome', 'while you were away'],
    ],
  ],
  [
    'Shove Off',
    [
      ['fling', 'letting go of the slingshot'],
      ['bonk', 'a light bump', 0.1],
      ['bonk', 'a hard hit', 1],
      ['ringout', 'one off the edge', 1],
      ['ringout', 'five in a row', 5],
      ['slam', 'landing on your trick'],
      ['fuse', 'fusing with a foe'],
    ],
  ],
];

const FAMILY_NOTE: Record<Family, string> = {
  crawler: 'rolled chirps over a scraped guiro',
  hopper: 'boip, off a little drum',
  glider: 'ocarina whistle with breath',
  swimmer: 'blup, inside a bubble',
  burrower: 'low purring mumble',
  stalker: 'mew',
  bloomer: 'two tiny singers and a chime',
  drifter: 'far-off hum on a wine glass',
};

/** a genome of the asked rarity; `n` picks the individual */
export function sample(family: Family, element: Element, rarity: Rarity, n = 0, chimera?: Family): Genome {
  const tiers = { common: 1, uncommon: 4, rare: 2, epic: 4, mythic: 5 }[rarity];
  const g: Genome = {
    family,
    element,
    parts: { head: n % 6, body: (n * 5 + 2) % 6, limbs: n % 5, tail: (n * 2) % 6, crest: (n * 3) % 6, pattern: n % 4, hue: (n * 47) % 360, hue2: 0 },
    genes: [{ trait: 'gatherer', tier: tiers }],
    mutations: { common: 0, uncommon: 0, rare: 1, epic: 2, mythic: 3 }[rarity],
    marking: 0,
  };
  if (rarity === 'epic') g.genes.push({ trait: 'tender', tier: 4 }, { trait: 'keen', tier: 3 });
  if (chimera) g.chimera = chimera;
  return g;
}

const bank = new Bank();
const loading = bank.load(new OfflineAudioContext(1, 1, 48000));

/** renders a sound off line; for measuring */
async function render(secs: number, play: (r: Rack) => void, rate = 44100): Promise<{ rate: number; ch: Float32Array[] }> {
  const c = new OfflineAudioContext(2, Math.ceil(secs * rate), rate);
  play({ ...buildRack(c), bank });
  const b = await c.startRendering();
  return { rate, ch: [b.getChannelData(0), b.getChannelData(1)] };
}

function playMusic(r: Rack, from: number, to: number, m: Composer | ClassicComposer) {
  const desk = { ...(m instanceof ClassicComposer ? classic(r) : r), dry: r.bed, wet: r.bedWet };
  for (const n of m.take(to)) playNotes(desk, [{ ...n, at: 0 }], Math.max(r.c.currentTime, from + n.at));
}

const lab = { buildRack, CUES, REVEAL, FAMILIES, ELEMENTS, RARITIES, MOODS, sample, callOf, render, playCue, playCall, playNotes, playMusic, startAir, Composer, ClassicComposer, classic, loading };
(window as unknown as { __lab: typeof lab }).__lab = lab;

let rack: Rack | null = null;
function desk(): Rack {
  if (!rack) rack = { ...buildRack(new AudioContext()), bank };
  const c = rack.c as AudioContext;
  if (c.state !== 'running') void c.resume();
  return rack;
}
const now = () => desk().c.currentTime + 0.03;
let k = 0;

const root = document.getElementById('root')!;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, html: string, to: HTMLElement = root, cls = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  e.innerHTML = html;
  e.className = cls;
  to.append(e);
  return e;
};
const button = (html: string, to: HTMLElement, on: () => void, cls = '') => {
  const b = el('button', html, to, cls);
  b.onclick = () => {
    on();
    b.classList.add('hit');
    setTimeout(() => b.classList.remove('hit'), 180);
  };
  return b;
};

el('h1', 'Menagerie sounds');
el('p', 'Tap a sound for the new version and “old” for the one before. Say which to change by the name on the button. This page plays even when sound is off on the hub.');
const state = el('p', 'Loading the recordings…');
void loading.then((ok) => (state.textContent = ok ? 'Recordings loaded.' : 'The recordings did not load, so every button plays the old sound. Reload to try again.'));

/** the desk for the new sounds or the old ones */
const pickDesk = (old: boolean) => (old ? classic(desk()) : desk());
const pair = (name: string, what: string, to: HTMLElement, play: (d: Rack, t: number) => void) => {
  const box = el('div', '', to, 'pair');
  button(`${name}<small>${what}</small>`, box, () => play(pickDesk(false), now()));
  button('old', box, () => play(pickDesk(true), now()), 'old');
};

/** two beds of music, each on its own faders so they can swap */
const beds = [false, true].map((old) => ({ old, on: false, t0: 0, rack: null as Rack | null, composer: null as Composer | ClassicComposer | null, b: null as HTMLButtonElement | null }));
const bedRow = el('div', '', root, 'pair');
for (const m of beds) {
  m.b = button(m.old ? 'old' : 'Music and sea<small>a small tune, twice, then a rest</small>', bedRow, () => {
    const r = pickDesk(m.old);
    if (!m.composer) {
      const fader = (to: AudioNode) => {
        const g = r.c.createGain();
        g.gain.value = 0;
        g.connect(to);
        return g;
      };
      m.rack = { ...r, bed: fader(r.dry), bedWet: fader(r.wet) };
      m.composer = m.old ? new ClassicComposer(Date.now() >>> 0) : new Composer(Date.now() >>> 0);
      m.t0 = now();
      startAir(m.rack, now());
      setInterval(() => m.on && playMusic(m.rack!, m.t0, r.c.currentTime - m.t0 + 1.6, m.composer!), 400);
    }
    for (const x of beds) {
      x.on = x === m && !m.on;
      x.b!.setAttribute('aria-pressed', String(x.on));
      if (x.rack) for (const g of [x.rack.bed, x.rack.bedWet]) g.gain.setTargetAtTime(x.on ? 1 : 0, r.c.currentTime, 0.3);
    }
  }, m.old ? 'old' : '');
}

const voices = el('section', '');
el('h2', 'Creature voices', voices);
el('p', 'Every creature has one voice, set by its genome. Choose new or old, a rarity, an element and an individual, then tap a mood.', voices);
const pick = { sound: 'new' as 'new' | 'old', rarity: 'common' as Rarity, element: 'moss' as Element, n: 0, chimera: false };
const bar = el('div', '', voices, 'bar');
const choices = <T extends string>(xs: readonly T[], get: () => T, set: (x: T) => void) => {
  const row = el('div', '', bar, 'row');
  const bs = xs.map((x) =>
    button(x, row, () => {
      set(x);
      bs.forEach((b, i) => b.setAttribute('aria-pressed', String(xs[i] === get())));
    }),
  );
  bs.forEach((b, i) => b.setAttribute('aria-pressed', String(xs[i] === get())));
};
choices(['new', 'old'] as const, () => pick.sound, (x) => (pick.sound = x));
choices(RARITIES, () => pick.rarity, (x) => (pick.rarity = x));
choices(ELEMENTS, () => pick.element, (x) => (pick.element = x));
const who = el('div', '', bar, 'row');
const next = button('Another individual (1)', who, () => {
  pick.n = (pick.n + 1) % 36;
  next.textContent = `Another individual (${pick.n + 1})`;
});
const chim = button('Chimera', who, () => {
  pick.chimera = !pick.chimera;
  chim.setAttribute('aria-pressed', String(pick.chimera));
});
const genome = (f: Family) => sample(f, pick.element, pick.rarity, pick.n, pick.chimera ? FAMILIES[(FAMILIES.indexOf(f) + 3) % FAMILIES.length] : undefined);
const MOOD_NAME: Record<Mood, string> = { tap: 'happy', lift: 'lifted', put: 'put down', hatch: 'hatched', idle: 'chirp' };
for (const f of FAMILIES) {
  const box = el('div', `<b>${f} <span>${FAMILY_NOTE[f]}</span></b>`, voices, 'fam');
  const row = el('div', '', box, 'row');
  for (const m of MOODS) button(MOOD_NAME[m], row, () => playCall(pickDesk(pick.sound === 'old'), callOf(genome(f), m), now(), m === 'idle' ? { gain: 0.3, far: 0.6 } : {}));
}

el('h2', 'Hatch reveals', voices);
el('p', 'The whole moment: the breath in, the sting, then the creature, using the individual chosen above.', voices);
const rv = el('div', '', voices, 'two');
const RARITY_NOTE: Record<Rarity, string> = {
  common: 'wood and one harp string',
  uncommon: 'a harp run, chimes',
  rare: 'a sweep, then strings',
  epic: 'horns, drum and bells',
  mythic: 'a wait, then the whole band',
};
RARITIES.forEach((r, i) =>
  pair(`reveal: ${r}`, RARITY_NOTE[r], rv, (d, t) => {
    const g = sample(FAMILIES[(pick.n + i) % FAMILIES.length], pick.element, r, pick.n);
    playCue(d, 'inhale', t);
    playCue(d, REVEAL[r], t + 0.33);
    playCall(d, callOf(g, 'hatch'), t + 0.33 + HELLO[r]);
  }),
);
pair('whole splice', 'wind-up, then the burst', rv, (d, t) => {
  playCue(d, 'charge', t);
  playCue(d, 'burst', t + 0.7);
});

/** what the arcade round played before it had sounds of its own */
const BEFORE: Partial<Record<CueName, CueName>> = { fling: 'lift', bonk: 'placePlain', ringout: 'star', slam: 'landGrown', fuse: 'burst' };

for (const [title, list] of GROUPS) {
  el('h2', title);
  const box = el('div', '', root, 'two');
  for (const [name, what, n] of list) pair(name, what, box, (d, t) => playCue(d, d.bank ? name : (BEFORE[name] ?? name), t, { k: k++, n }));
}
button('ten bonks in a second<small>how it holds up in a crowd</small>', root, () => {
  const t = now();
  for (let i = 0; i < 10; i++) playCue(desk(), 'bonk', t + i * 0.1, { k: k++, n: (i * 0.37) % 1 });
}, 'wide');

el('p', 'Recordings: VCSL and VSCO 2 Community Edition by Versilian Studios (Sam Gossner, Simon Dalzell), CC0. The full list is in src/menagerie/sounds/CREDITS.txt.', root, 'wide');
