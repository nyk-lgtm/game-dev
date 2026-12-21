import { HELLO } from './audio';
import { CUES, REVEAL, type CueName } from './audio-cues';
import { Composer } from './audio-music';
import { buildRack, playCall, playCue, playNotes, startAir, type Rack } from './audio-synth';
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
];

const FAMILY_NOTE: Record<Family, string> = {
  crawler: 'dry chitter',
  hopper: 'springy boing',
  glider: 'breathy whistle',
  swimmer: 'bubbles',
  burrower: 'low purring grumble',
  stalker: 'mew',
  bloomer: 'sung chimes',
  drifter: 'wavering glass',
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

/** renders a sound off line; for measuring */
async function render(secs: number, play: (r: Rack) => void, rate = 44100): Promise<{ rate: number; ch: Float32Array[] }> {
  const c = new OfflineAudioContext(2, Math.ceil(secs * rate), rate);
  play(buildRack(c));
  const b = await c.startRendering();
  return { rate, ch: [b.getChannelData(0), b.getChannelData(1)] };
}

function playMusic(r: Rack, from: number, to: number, m: Composer) {
  const desk = { ...r, dry: r.bed, wet: r.bedWet };
  for (const n of m.take(to)) playNotes(desk, [{ ...n, at: 0 }], Math.max(r.c.currentTime, from + n.at));
}

const lab = { buildRack, CUES, REVEAL, FAMILIES, ELEMENTS, RARITIES, MOODS, sample, callOf, render, playCue, playCall, playNotes, playMusic, startAir, Composer };
(window as unknown as { __lab: typeof lab }).__lab = lab;

let rack: Rack | null = null;
function desk(): Rack {
  if (!rack) rack = buildRack(new AudioContext());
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
el('p', 'Tap anything to hear it. Say which ones to change by the name on the button. This page plays even when sound is off on the hub.');

let bed: { composer: Composer; t0: number } | null = null;
const music = button('Music, wind and sea<small>off</small>', root, () => {
  const r = desk();
  if (!bed) {
    bed = { composer: new Composer(Date.now() >>> 0), t0: now() - 3 };
    startAir(r, now());
    setInterval(() => playMusic(r, bed!.t0, r.c.currentTime - bed!.t0 + 1.6, bed!.composer), 400);
    r.bed.gain.value = r.bedWet.gain.value = 0;
  }
  const on = music.getAttribute('aria-pressed') !== 'true';
  music.setAttribute('aria-pressed', String(on));
  music.querySelector('small')!.textContent = on ? 'on: soft pads, and a short phrase every several seconds' : 'off';
  for (const g of [r.bed, r.bedWet]) g.gain.setTargetAtTime(on ? 1 : 0, r.c.currentTime, 0.4);
}, 'wide');

const voices = el('section', '');
el('h2', 'Creature voices', voices);
el('p', 'Every creature has one voice, set by its genome. Choose a rarity, an element and an individual, then tap a mood.', voices);
const pick = { rarity: 'common' as Rarity, element: 'moss' as Element, n: 0, chimera: false };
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
  for (const m of MOODS) button(MOOD_NAME[m], row, () => playCall(desk(), callOf(genome(f), m), now(), m === 'idle' ? { gain: 0.3, far: 0.6 } : {}));
}

el('h2', 'Hatch reveals', voices);
el('p', 'The whole moment: the breath in, the sting, then the creature, using the individual chosen above.', voices);
const rv = el('div', '', voices, 'two');
RARITIES.forEach((r, i) =>
  button(`reveal: ${r}`, rv, () => {
    const t = now();
    const g = sample(FAMILIES[(pick.n + i) % FAMILIES.length], pick.element, r, pick.n);
    playCue(desk(), CUES.inhale, t);
    playCue(desk(), CUES[REVEAL[r]], t + 0.33);
    playCall(desk(), callOf(g, 'hatch'), t + 0.33 + HELLO[r]);
  }),
);
button('whole splice<small>wind-up, then the burst</small>', rv, () => {
  const t = now();
  playCue(desk(), CUES.charge, t);
  playCue(desk(), CUES.burst, t + 0.7);
});

for (const [title, list] of GROUPS) {
  el('h2', title);
  const box = el('div', '', root, 'two');
  for (const [name, what, n] of list) button(`${name}<small>${what}</small>`, box, () => playCue(desk(), CUES[name], now(), { k: k++, n }));
}
