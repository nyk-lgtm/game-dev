import { FAMILIES, bearRarity, rarityOf, rarityRank, rngFor, tierOf, wildGenome, type Family, type Genome, type Rarity, type Trait } from '../core';
import type { Rng } from '../../shared/rng';

/** sim steps a second */
export const HZ = 120;
const DT = 1 / HZ;
export const ROUND = 75;
export const LIVES = 3;
/** the order the cast is built in; the first four came first, so their cast genomes stay as they were */
export const MOVERS: readonly Family[] = ['hopper', 'glider', 'burrower', 'stalker', 'crawler', 'swimmer', 'bloomer', 'drifter'];
export type Mover = Family;

export const TUNE = {
  /** launch speed at full pull */
  launch: 11.5,
  /** slowing in units/s² */
  drag: 9.5,
  /** your slowing once a dash has hit someone */
  hitDrag: 19,
  dazedDrag: 5.5,
  walkDrag: 14,
  /** below this speed you catch yourself at the rim instead of sliding off */
  grip: 5,
  /** extra shove a dash gives on top of the bounce */
  shove: 2.6,
  /** above this speed you are dashing: you shove, and lunges don't move you */
  dash: 3,
  lunge: 6.6,
  wind: 0.75,
  /** ring-outs that fill the fuse meter, by fusions so far */
  fuse: [3, 5, 6, 7],
  /** at most this long between ring-outs of one combo */
  combo: 1.7,
  brutes: [28, 52],
  crumbleFrom: 20,
  crumbleEvery: 7,
  crumbleWarn: 2,
  /** tiles that never fall */
  keep: 13,
  curl: 1.1,
  curlMass: 2.8,
  skid: 1.4,
  skidDrag: 3,
  bloom: 4,
  bloomR: 0.42,
  bloomKick: 4.5,
  float: 0.8,
  pull: 16,
  /** slam radius and force of each move that lands one */
  leapR: 2,
  leapF: 10,
  dig: 0.6,
  digV: 6,
  digR: 1.4,
  digF: 10,
  driftR: 2.2,
  driftF: 10.5,
  /** per tier of each gene */
  swift: 0.06,
  strong: 0.12,
  heavy: 0.08,
  tender: 0.3,
};

export type Mode = 'drop' | 'walk' | 'wind' | 'lunge' | 'dazed' | 'fall';

export interface Body {
  id: number;
  genome: Genome;
  brute: boolean;
  x: number;
  z: number;
  y: number;
  vx: number;
  vz: number;
  r: number;
  m: number;
  mode: Mode;
  /** seconds left in, or since the start of, the mode */
  t: number;
  /** seconds spent off the ground's edge */
  off: number;
  face: number;
}

export interface You extends Body {
  lives: number;
  /** seconds left of each trick */
  air: number;
  under: number;
  hover: number;
  curl: number;
  skid: number;
  float: number;
  /** rim bounces left in this skid */
  bounces: number;
  /** a hardy one has already been caught once */
  caught: boolean;
  safe: number;
  /** tricks used since the last launch */
  used: number;
  /** this dash has hit someone */
  spent: boolean;
}

export interface Tile {
  q: number;
  r: number;
  x: number;
  z: number;
  /** 'warn' shakes for a while before it is gone */
  s: 'ok' | 'warn' | 'gone';
  t: number;
}

export type Ev =
  | { k: 'launch'; p: number }
  | { k: 'hit'; id: number; x: number; z: number; f: number }
  | { k: 'hurt'; x: number; z: number; f: number }
  | { k: 'wind'; id: number }
  | { k: 'out'; id: number; x: number; z: number; combo: number; pts: number; brute: boolean }
  | { k: 'fell'; saved: boolean }
  | { k: 'back'; next: boolean }
  | { k: 'bloom'; x: number; z: number }
  | { k: 'boing'; x: number; z: number; mine: boolean }
  | { k: 'bounce'; x: number; z: number }
  | { k: 'spawn'; id: number; brute: boolean }
  | { k: 'move'; m: Mover; x: number; z: number }
  | { k: 'slam'; m: Mover; x: number; z: number }
  | { k: 'ready' }
  | { k: 'fuse'; id: number; x: number; z: number }
  | { k: 'warn'; tile: number }
  | { k: 'crumble'; tile: number }
  | { k: 'over'; won: boolean };

export interface Bloom {
  x: number;
  z: number;
  /** seconds left */
  t: number;
  /** you are still standing in it, so it lets you go */
  under: boolean;
}

export interface Round {
  seed: number;
  /** in drop-in order; you play team[member] */
  team: Genome[];
  member: number;
  blooms: Bloom[];
  /** the last creature you fused into, which goes home even if it fell */
  fused: Genome | null;
  /** families shoved off */
  met: Family[];
  tick: number;
  /** round clock; runs from the first launch */
  t: number;
  started: boolean;
  over: boolean;
  you: You;
  foes: Body[];
  tiles: Tile[];
  score: number;
  outs: number;
  combo: number;
  bestCombo: number;
  comboT: number;
  meter: number;
  fusions: number;
  nextId: number;
  spawnT: number;
  crumbleT: number;
  brutes: number;
  rng: Rng;
  ev: Ev[];
}

const SQ3 = Math.sqrt(3);
/** columns of 4, 5, 6, 5, 4 hexes */
const COLS: [number, number][] = [
  [-2, 4],
  [-1, 5],
  [0, 6],
  [1, 5],
  [2, 4],
];

function makeTiles(): Tile[] {
  return COLS.flatMap(([q, n]) =>
    Array.from({ length: n }, (_, i): Tile => {
      const r = i - (n - 1) / 2 - q / 2 - 0.5;
      return { q, r, x: 1.5 * q, z: SQ3 * (r + q / 2), s: 'ok', t: 0 };
    }),
  );
}

/** the creatures a round can send, two of each mover; fixed so the page can build them ahead */
export function cast(seed: number): Genome[] {
  return MOVERS.flatMap((f, i) => [0, 1].map((k) => wildGenome(rngFor(seed, 0x636173, i, k), f)));
}

export function bruteGenome(seed: number): Genome {
  const rng = rngFor(seed, 0x627274);
  return bearRarity(wildGenome(rng, 'stalker'), 'epic', rng);
}

export function starter(f: Mover): Genome {
  return wildGenome(rngFor(77, 0x737472, MOVERS.indexOf(f)), f);
}

/** a practice team: the picked starter, then the next two */
export function starterTeam(f: Mover): Genome[] {
  const i = MOVERS.indexOf(f);
  return [0, 1, 2].map((k) => starter(MOVERS[(i + k) % MOVERS.length]));
}

/** the day's fixed team: three families, one common, one uncommon, one rare */
export function dailyTeam(seed: number): Genome[] {
  const rng = rngFor(seed, 0x647479);
  const fams = rng.shuffle([...FAMILIES]).slice(0, 3);
  const rs: Rarity[] = ['rare', 'uncommon', 'common'];
  return fams.map((f, i) => bearRarity(wildGenome(rng, f), rs[i], rng));
}

const body = (id: number, genome: Genome, x: number, z: number): Body => ({
  id, genome, brute: false, x, z, y: 0, vx: 0, vz: 0, r: 0.44, m: 1, mode: 'walk', t: 0, off: 0, face: 0,
});

const geneOf = (s: Round, t: Trait) => tierOf(s.you.genome, t);
const massOf = (g: Genome) => 1 + TUNE.heavy * tierOf(g, 'strong');
export const launchSpeed = (s: Round): number => TUNE.launch * (1 + TUNE.swift * geneOf(s, 'swift'));
export const comboWindow = (s: Round): number => TUNE.combo + TUNE.tender * geneOf(s, 'tender');
/** epic and mythic creatures can use each move twice a launch */
export const usesOf = (g: Genome): number => (rarityRank(rarityOf(g)) >= rarityRank('epic') ? 2 : 1);

export function newRound(seed: number, team: Genome[]): Round {
  const me = team[0];
  const s: Round = {
    seed, team, member: 0, blooms: [], fused: null, met: [], tick: 0, t: 0, started: false, over: false,
    you: {
      ...body(0, me, 0, 1.2), m: massOf(me), lives: team.length, air: 0, under: 0, hover: 0, curl: 0, skid: 0, float: 0, bounces: 0,
      caught: false, safe: 0, used: 0, spent: false, face: Math.PI,
    },
    foes: [], tiles: makeTiles(), score: 0, outs: 0, combo: 0, bestCombo: 0, comboT: 0, meter: 0, fusions: 0,
    nextId: 1, spawnT: 0.2, crumbleT: TUNE.crumbleFrom, brutes: 0, rng: rngFor(seed, 0x736876), ev: [],
  };
  // the first one waits at the rim, straight ahead
  const pool = cast(seed).filter((g) => g.family !== me.family);
  s.foes.push({ ...body(s.nextId++, pool[s.rng.int(0, pool.length - 1)], 0, -4.1) });
  return s;
}

export function tileAt(s: Round, x: number, z: number): Tile | null {
  let best: Tile | null = null;
  let bd = 1;
  for (const t of s.tiles) {
    if (t.s === 'gone') continue;
    const dx = Math.abs(x - t.x), dz = Math.abs(z - t.z);
    // flat-top hex of radius 1, as a norm: 1 on its edge
    const d = Math.max(dz / (SQ3 / 2), dx + dz / SQ3);
    if (d <= bd) [best, bd] = [t, d];
  }
  return best;
}

export const onGround = (s: Round, x: number, z: number): boolean => tileAt(s, x, z) !== null;

/** the moves you have, in the order taps use them */
export function movesOf(g: Genome): Mover[] {
  return g.chimera ? [g.family, g.chimera] : [g.family];
}

/** every tap of one launch, in order: an epic fused one goes a, b, a, b */
export const tapsOf = (g: Genome): Mover[] => Array.from({ length: usesOf(g) }, () => movesOf(g)).flat();

/** a keen one needs one fewer ring-out, two fewer from tier 4 */
export const fuseNeed = (s: Round): number => {
  const k = geneOf(s, 'keen');
  return Math.max(2, TUNE.fuse[Math.min(s.fusions, TUNE.fuse.length - 1)] - (k >= 1 ? 1 : 0) - (k >= 4 ? 1 : 0));
};
export const fuseReady = (s: Round): boolean => s.meter >= fuseNeed(s);
/** a dash into this one fuses instead of shoving */
export const canFuse = (s: Round, b: Body): boolean =>
  fuseReady(s) && !b.brute && b.mode !== 'drop' && b.mode !== 'fall' && !movesOf(s.you.genome).includes(b.genome.family);

export const speedOf = (b: Body): number => Math.hypot(b.vx, b.vz);
export const canLaunch = (s: Round): boolean =>
  !s.over && s.you.mode !== 'fall' && s.you.mode !== 'drop' && s.you.air <= 0 && s.you.under <= 0 && s.you.float <= 0;
export const canMove = (s: Round): boolean => canLaunch(s) && s.started && s.you.used < tapsOf(s.you.genome).length;

/** where a launch would carry you if nothing is in the way, and whether you'd stay on */
export function reach(s: Round, angle: number, power: number): { x: number; z: number; safe: boolean } {
  const d = (launchSpeed(s) * power) ** 2 / (2 * TUNE.drag);
  const at = (k: number): [number, number] => [s.you.x + Math.sin(angle) * k, s.you.z + Math.cos(angle) * k];
  let safe = onGround(s, ...at(d));
  // a crumbled tile on the way is as deadly as the rim
  for (let k = 0.2, gap = 0; k < d && safe; k += 0.2) {
    gap = onGround(s, ...at(k)) ? 0 : gap + 1;
    if (gap > 3) safe = false;
  }
  const [x, z] = at(d);
  return { x, z, safe };
}

export function launch(s: Round, angle: number, power: number): boolean {
  if (!canLaunch(s)) return false;
  const u = s.you;
  const v = launchSpeed(s) * Math.min(1, Math.max(0.15, power));
  u.vx = Math.sin(angle) * v;
  u.vz = Math.cos(angle) * v;
  u.face = angle;
  uncurl(u);
  u.skid = 0;
  u.used = 0;
  u.spent = false;
  u.mode = 'walk';
  s.started = true;
  s.ev.push({ k: 'launch', p: power });
  return true;
}

const live = (b: Body) => b.mode !== 'fall' && b.mode !== 'drop';

function uncurl(u: You) {
  u.curl = 0;
  u.m = massOf(u.genome);
}

/** slows you until where you'd stop is on the island, or you are slow enough to grip the rim */
function keepOn(s: Round) {
  const u = s.you;
  while (speedOf(u) > TUNE.grip && !reach(s, u.face, speedOf(u) / launchSpeed(s)).safe) [u.vx, u.vz] = [u.vx * 0.9, u.vz * 0.9];
}

function nearest(s: Round, far: number): Body | null {
  let best: Body | null = null;
  let bd = far;
  for (const b of s.foes) {
    const d = Math.hypot(b.x - s.you.x, b.z - s.you.z);
    // one already flying isn't worth following
    if (live(b) && d < bd && !(b.mode === 'dazed' && speedOf(b) > 2.5)) [best, bd] = [b, d];
  }
  return best;
}

/** uses the next body move of this launch */
export function move(s: Round): Mover | null {
  if (!canMove(s)) return null;
  const u = s.you;
  const m = tapsOf(u.genome)[u.used++];
  u.spent = false;
  const toward = (v: number, b: Body | null) => {
    if (b) u.face = Math.atan2(b.x - u.x, b.z - u.z);
    else if (speedOf(u) > 0.5) u.face = Math.atan2(u.vx, u.vz);
    u.vx = Math.sin(u.face) * v;
    u.vz = Math.cos(u.face) * v;
  };
  if (m === 'hopper') {
    toward(Math.min(6, Math.max(3.5, speedOf(u))), speedOf(u) > 0.5 ? null : nearest(s, 5));
    u.air = 0.5;
    // lands short rather than out over the drop
    for (let i = 0; i < 6 && !onGround(s, u.x + u.vx * 0.5, u.z + u.vz * 0.5); i++) [u.vx, u.vz] = [u.vx * 0.75, u.vz * 0.75];
  } else if (m === 'glider') {
    toward(9, nearest(s, 6));
    u.hover = 1;
  } else if (m === 'burrower') {
    toward(TUNE.digV, nearest(s, 5));
    u.under = TUNE.dig;
  } else if (m === 'stalker') {
    const b = nearest(s, 6);
    const d = b ? Math.hypot(b.x - u.x, b.z - u.z) : 1.5;
    // enough way to hit hard, not to follow them over
    toward(Math.min(11, Math.sqrt(2 * TUNE.drag * d + 36)), b);
    keepOn(s);
  } else if (m === 'crawler') {
    // a heavy ball that keeps its way through a crowd and stops dead at any edge
    toward(8.5, nearest(s, 6));
    u.curl = TUNE.curl;
    u.m = massOf(u.genome) * TUNE.curlMass;
  } else if (m === 'swimmer') {
    toward(10.5, speedOf(u) > 0.5 ? null : nearest(s, 6));
    u.skid = TUNE.skid;
    u.bounces = 1;
  } else if (m === 'bloomer') {
    if (onGround(s, u.x, u.z)) {
      s.blooms.push({ x: u.x, z: u.z, t: TUNE.bloom, under: true });
      if (s.blooms.length > 3) s.blooms.shift();
      s.ev.push({ k: 'bloom', x: u.x, z: u.z });
    }
    slam(s, m, 1.3, 6);
    toward(6, speedOf(u) > 0.5 ? null : nearest(s, 5));
    keepOn(s);
  } else {
    u.float = TUNE.float;
    u.vx *= 0.3;
    u.vz *= 0.3;
  }
  s.ev.push({ k: 'move', m, x: u.x, z: u.z });
  return m;
}

/** throws everyone near you outward */
function slam(s: Round, m: Mover, radius: number, force: number) {
  const u = s.you;
  s.ev.push({ k: 'slam', m, x: u.x, z: u.z });
  for (const b of s.foes) {
    if (!live(b)) continue;
    const dx = b.x - u.x, dz = b.z - u.z;
    const d = Math.hypot(dx, dz) || 1e-6;
    if (d > radius + b.r) continue;
    const f = (force * (1 - 0.45 * (d / (radius + b.r)))) / Math.sqrt(b.m);
    b.vx += (dx / d) * f;
    b.vz += (dz / d) * f;
    daze(b, 1.3);
    s.ev.push({ k: 'hit', id: b.id, x: b.x, z: b.z, f });
  }
}

function daze(b: Body, t: number) {
  // a brute shrugs off light knocks mid-lunge
  b.mode = 'dazed';
  b.t = b.brute ? t * 0.6 : t;
}

function fuse(s: Round, b: Body) {
  const u = s.you;
  s.foes = s.foes.filter((x) => x !== b);
  s.meter = 0;
  s.fusions++;
  const g: Genome = { ...u.genome, parts: { ...u.genome.parts, crest: b.genome.parts.crest, tail: b.genome.parts.tail, hue2: b.genome.parts.hue }, chimera: b.genome.family };
  g.mutations = Math.min(9, g.mutations + 1);
  g.marking = Math.min(3, g.marking + 1);
  g.element = b.genome.element;
  u.genome = g;
  u.m = u.curl > 0 ? massOf(g) * TUNE.curlMass : massOf(g);
  s.fused = g;
  u.used = 0;
  s.score += 25;
  s.ev.push({ k: 'fuse', id: b.id, x: b.x, z: b.z });
  const at = movesOf(g)[1] ?? 'hopper';
  slam(s, at, 1.8, 7);
}

function spawn(s: Round, brute: boolean) {
  const spots = s.tiles.filter((t) => t.s === 'ok' && Math.hypot(t.x - s.you.x, t.z - s.you.z) > 2.2 && !s.foes.some((b) => Math.hypot(t.x - b.x, t.z - b.z) < 1));
  if (!spots.length) return;
  const t = s.rng.pick(spots);
  // once the meter is full there is always someone new to fuse with
  const mine = movesOf(s.you.genome);
  const pool = cast(s.seed).filter((g) => !fuseReady(s) || !mine.includes(g.family));
  const b = body(s.nextId++, brute ? bruteGenome(s.seed) : s.rng.pick(pool), t.x, t.z);
  Object.assign(b, { mode: 'drop', t: brute ? 1.1 : 0.7, brute, r: brute ? 0.8 : 0.44, m: brute ? 4.5 : 1, face: s.rng.next() * 6.28 });
  s.foes.push(b);
  s.ev.push({ k: 'spawn', id: b.id, brute });
}

function crumble(s: Round, dt: number) {
  for (let i = 0; i < s.tiles.length; i++) {
    const t = s.tiles[i];
    if (t.s !== 'warn') continue;
    t.t -= dt;
    if (t.t <= 0) {
      t.s = 'gone';
      s.ev.push({ k: 'crumble', tile: i });
    }
  }
  if (s.t < s.crumbleT) return;
  s.crumbleT = s.t + TUNE.crumbleEvery;
  const left = s.tiles.filter((t) => t.s === 'ok');
  if (left.length <= TUNE.keep) return;
  const near = (a: Tile, b: Tile) => a !== b && Math.hypot(a.x - b.x, a.z - b.z) < 1.9;
  const rim = left.filter((t) => {
    if (left.filter((o) => near(t, o)).length > 4) return false;
    const rest = left.filter((o) => o !== t);
    const seen = new Set([rest[0]]);
    for (const a of seen) for (const b of rest) if (near(a, b)) seen.add(b);
    return seen.size === rest.length;
  });
  if (!rim.length) return;
  const t = s.rng.pick(rim);
  t.s = 'warn';
  t.t = TUNE.crumbleWarn;
  s.ev.push({ k: 'warn', tile: s.tiles.indexOf(t) });
}

function slow(b: Body, k: number, dt: number) {
  const v = speedOf(b);
  const f = v > 0 ? Math.max(0, v - k * dt) / v : 0;
  b.vx *= f;
  b.vz *= f;
}

function think(s: Round, b: Body, dt: number) {
  const u = s.you;
  b.t -= dt;
  if (b.mode === 'dazed') {
    slow(b, TUNE.dazedDrag, dt);
    if (b.t <= 0 && speedOf(b) < 0.4) [b.mode, b.t] = ['walk', 0.4 + s.rng.next()];
    return;
  }
  if (b.mode === 'lunge') {
    slow(b, b.brute ? 6 : 8, dt);
    if (speedOf(b) < 0.3) [b.mode, b.t] = ['walk', 1 + s.rng.next() * 1.5];
    return;
  }
  slow(b, TUNE.walkDrag, dt);
  if (!s.started) return;
  const dx = u.x - b.x, dz = u.z - b.z, d = Math.hypot(dx, dz) || 1;
  if (b.mode === 'wind') {
    if (b.t > 0.2) b.face = Math.atan2(dx, dz);
    if (b.t <= 0) {
      const v = TUNE.lunge * (b.brute ? 1.35 : 1);
      b.vx = Math.sin(b.face) * v;
      b.vz = Math.cos(b.face) * v;
      b.mode = 'lunge';
    }
    return;
  }
  b.face = Math.atan2(dx, dz);
  if (d < (b.brute ? 4 : 2.6) && b.t <= 0 && u.mode === 'walk' && u.safe <= 0) {
    b.mode = 'wind';
    b.t = b.brute ? TUNE.wind * 1.5 : TUNE.wind;
    s.ev.push({ k: 'wind', id: b.id });
    return;
  }
  const v = (b.brute ? 0.8 : 1.1 + 0.5 * Math.min(1, s.t / ROUND)) * dt;
  const nx = b.x + (dx / d) * v, nz = b.z + (dz / d) * v;
  const under = tileAt(s, nx + (dx / d) * b.r, nz + (dz / d) * b.r);
  // they walk round holes and off shaking tiles when they can
  if (d > 1 && under && under.s === 'ok') [b.x, b.z] = [nx, nz];
  else if (tileAt(s, b.x, b.z)?.s === 'warn') {
    b.x -= Math.sign(b.x) * v;
    b.z -= Math.sign(b.z) * v;
  }
}

function collide(s: Round, a: Body, b: Body) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const d = Math.hypot(dx, dz) || 1e-6;
  const lap = a.r + b.r - d;
  if (lap <= 0) return;
  const nx = dx / d, nz = dz / d;
  const u = s.you;
  const mine = a === u;
  const vn = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
  const dashing = mine && speedOf(u) > TUNE.dash;
  if (dashing && vn > 0 && canFuse(s, b)) return fuse(s, b);
  const im = 1 / a.m + 1 / b.m;
  a.x -= (nx * lap) / a.m / im;
  a.z -= (nz * lap) / a.m / im;
  b.x += (nx * lap) / b.m / im;
  b.z += (nz * lap) / b.m / im;
  if (vn <= 0) return;
  const j = (1.85 * vn) / im;
  if (mine && !dashing && b.mode === 'lunge' && u.safe <= 0) {
    const f = b.brute ? 8.5 : 5.6;
    u.vx = -nx * f;
    u.vz = -nz * f;
    b.vx *= -0.2;
    b.vz *= -0.2;
    s.ev.push({ k: 'hurt', x: u.x + nx * u.r, z: u.z + nz * u.r, f });
    return;
  }
  const [ovx, ovz] = [a.vx, a.vz];
  a.vx -= (nx * j) / a.m;
  a.vz -= (nz * j) / a.m;
  b.vx += (nx * j) / b.m;
  b.vz += (nz * j) / b.m;
  const f = j / b.m;
  if (dashing) {
    const k = (1 + TUNE.strong * tierOf(u.genome, 'strong')) * (u.curl > 0 ? 1.5 : 1);
    b.vx += (nx * TUNE.shove * k) / Math.sqrt(b.m);
    b.vz += (nz * TUNE.shove * k) / Math.sqrt(b.m);
    // you keep some way on, so one dash can plough through several
    a.vx += ovx * 0.22;
    a.vz += ovz * 0.22;
    if (u.curl <= 0) u.spent = true;
  }
  if (f > 2.2) {
    daze(b, 1.2);
    if (!mine && a.mode !== 'lunge') daze(a, Math.max(a.t, 0.6));
    s.ev.push({ k: 'hit', id: b.id, x: a.x + nx * a.r, z: a.z + nz * a.r, f });
  }
}

/** one 1/120 s step; what happened is appended to s.ev, which the caller empties */
export function step(s: Round): void {
  if (s.over) return;
  s.tick++;
  const u = s.you;
  if (s.started) {
    s.t += DT;
    crumble(s, DT);
    s.comboT -= DT;
    if (s.comboT <= 0) s.combo = 0;
    s.spawnT -= DT;
    const want = Math.min(7, 2 + Math.floor(s.t / 11));
    if (s.spawnT <= 0 && s.foes.length < want) {
      spawn(s, false);
      s.spawnT = 0.9;
    }
    if (s.brutes < TUNE.brutes.length && s.t >= TUNE.brutes[s.brutes]) {
      spawn(s, true);
      s.brutes++;
    }
  }

  // you
  u.safe -= DT;
  if (u.mode === 'fall') {
    u.t += DT;
    if (u.t > 0.9) {
      const spots = s.tiles.filter((t) => t.s === 'ok');
      const at = spots.reduce((a, b) => (Math.hypot(a.x, a.z) <= Math.hypot(b.x, b.z) ? a : b));
      // a hardy one climbs back; anyone else is out and the next of the team drops in
      const next = s.member < s.team.length - u.lives;
      if (next) {
        s.member = s.team.length - u.lives;
        u.genome = s.team[s.member];
        u.caught = false;
      }
      Object.assign(u, { x: at.x, z: at.z, vx: 0, vz: 0, mode: 'drop', t: 0.5, off: 0, used: 0, air: 0, under: 0, hover: 0, skid: 0, float: 0 });
      uncurl(u);
      s.ev.push({ k: 'back', next });
    }
  } else if (u.mode === 'drop') {
    u.t -= DT;
    if (u.t <= 0) {
      u.mode = 'walk';
      u.safe = 1.4;
      slam(s, 'hopper', 1.4, 5);
    }
  } else {
    if (u.air > 0) {
      u.air -= DT;
      if (u.air <= 0) {
        if (onGround(s, u.x, u.z)) slam(s, 'hopper', TUNE.leapR, TUNE.leapF);
        u.vx *= 0.35;
        u.vz *= 0.35;
      }
    } else if (u.under > 0) {
      u.under -= DT;
      const below = s.foes.some((b) => live(b) && Math.hypot(b.x - u.x, b.z - u.z) < 0.5);
      if (u.under <= 0 || (below && u.under < TUNE.dig - 0.1)) {
        u.under = 0;
        slam(s, 'burrower', TUNE.digR, TUNE.digF);
        u.vx = u.vz = 0;
      }
    } else if (u.float > 0) {
      u.float -= DT;
      for (const b of s.foes) {
        if (!live(b)) continue;
        const dx = u.x - b.x, dz = u.z - b.z, d = Math.hypot(dx, dz);
        if (d > 3.2 || d < 0.3) continue;
        const k = (TUNE.pull * DT) / (b.brute ? 2 : 1);
        b.vx += (dx / d) * k;
        b.vz += (dz / d) * k;
        if (b.mode !== 'dazed') daze(b, 0.3);
      }
      homeward(s);
      slow(u, 6, DT);
      if (u.float <= 0) {
        if (onGround(s, u.x, u.z)) {
          slam(s, 'drifter', TUNE.driftR, TUNE.driftF);
          u.vx = u.vz = 0;
        } else u.float = 0.05;
      }
    } else {
      if (u.hover > 0) {
        u.hover -= DT;
        const b = nearest(s, 6);
        if (b && u.hover > 0.4) {
          const v = speedOf(u);
          const want = Math.atan2(b.x - u.x, b.z - u.z);
          const cur = Math.atan2(u.vx, u.vz);
          const turn = Math.atan2(Math.sin(want - cur), Math.cos(want - cur));
          const a = cur + Math.max(-7 * DT, Math.min(7 * DT, turn));
          u.vx = Math.sin(a) * v;
          u.vz = Math.cos(a) * v;
        }
        // out over the drop it banks home, and flies on until it is there
        if (homeward(s)) u.hover = Math.max(u.hover, 0.15);
        slow(u, 5, DT);
      } else if (u.curl > 0) {
        u.curl -= DT;
        slow(u, 3.5, DT);
        if (u.curl <= 0 || speedOf(u) < 1) uncurl(u);
      } else if (u.skid > 0) {
        u.skid -= DT;
        slow(u, TUNE.skidDrag, DT);
        if (speedOf(u) < 1.5) u.skid = 0;
      } else slow(u, u.spent ? TUNE.hitDrag : TUNE.drag, DT);
    }
    let nx = u.x + u.vx * DT, nz = u.z + u.vz * DT;
    if (u.skid > 0 && !onGround(s, nx, nz)) {
      // off the rim's edge: bounce back once, then just stop
      const t = tileAt(s, u.x, u.z);
      if (t && u.bounces > 0) {
        u.bounces--;
        const a = Math.PI / 6 + (Math.PI / 3) * Math.round((Math.atan2(nz - t.z, nx - t.x) - Math.PI / 6) / (Math.PI / 3));
        const ex = Math.cos(a), ez = Math.sin(a);
        const vn = u.vx * ex + u.vz * ez;
        if (vn > 0) [u.vx, u.vz] = [(u.vx - 2 * vn * ex) * 0.85, (u.vz - 2 * vn * ez) * 0.85];
        s.ev.push({ k: 'bounce', x: u.x, z: u.z });
      } else u.vx = u.vz = u.skid = 0;
      [nx, nz] = [u.x + u.vx * DT, u.z + u.vz * DT];
    }
    const gripping = u.under > 0 || u.curl > 0 || u.skid > 0 || (u.air <= 0 && u.hover <= 0 && u.float <= 0 && speedOf(u) < TUNE.grip && onGround(s, u.x, u.z));
    if (gripping && !onGround(s, nx, nz)) u.vx = u.vz = 0;
    else [u.x, u.z] = [nx, nz];
    if (speedOf(u) > 0.5) u.face = Math.atan2(u.vx, u.vz);
    u.off = u.air > 0 || u.under > 0 || u.hover > 0 || u.float > 0 || onGround(s, u.x, u.z) ? 0 : u.off + DT;
    if (u.off > 0.13) {
      u.mode = 'fall';
      u.t = 0;
      s.combo = 0;
      const saved = !u.caught && tierOf(u.genome, 'hardy') > 0;
      if (saved) u.caught = true;
      else u.lives--;
      s.ev.push({ k: 'fell', saved });
      if (u.lives <= 0) return end(s, false);
    }
  }

  blooms(s);

  for (const b of s.foes) {
    if (b.mode === 'drop') {
      b.t -= DT;
      if (b.t <= 0) {
        [b.mode, b.t] = ['walk', 0.5 + s.rng.next() * 0.8];
        if (!onGround(s, b.x, b.z)) b.off = 1;
      }
      continue;
    }
    if (b.mode === 'fall') {
      b.t += DT;
      continue;
    }
    think(s, b, DT);
    b.x += b.vx * DT;
    b.z += b.vz * DT;
    b.off = onGround(s, b.x, b.z) ? 0 : b.off + DT;
    if (b.off > 0.06) {
      b.mode = 'fall';
      b.t = 0;
      s.combo++;
      s.comboT = comboWindow(s);
      if (!s.met.includes(b.genome.family)) s.met.push(b.genome.family);
      s.bestCombo = Math.max(s.bestCombo, s.combo);
      s.outs++;
      const pts = (b.brute ? 100 : 10) * Math.min(9, s.combo);
      s.score += pts;
      const was = fuseReady(s);
      s.meter = Math.min(fuseNeed(s), s.meter + 1);
      s.ev.push({ k: 'out', id: b.id, x: b.x, z: b.z, combo: s.combo, pts, brute: b.brute });
      if (!was && fuseReady(s)) s.ev.push({ k: 'ready' });
    }
  }
  s.foes = s.foes.filter((b) => b.mode !== 'fall' || b.t < 1);

  const touchable = u.mode === 'walk' && u.air <= 0 && u.under <= 0 && u.float <= 0;
  if (touchable) for (const b of [...s.foes]) if (live(b) && s.foes.includes(b)) collide(s, u, b);
  for (let i = 0; i < s.foes.length; i++)
    for (let k = i + 1; k < s.foes.length; k++) {
      const [a, b] = [s.foes[i], s.foes[k]];
      if (!live(a) || !live(b)) continue;
      // the faster one is the one that does the shoving
      if (speedOf(a) >= speedOf(b)) collide(s, a, b);
      else collide(s, b, a);
    }

  if (s.t >= ROUND) end(s, true);
}

/** pulls you back toward the middle while you are over the drop; says whether you were */
function homeward(s: Round): boolean {
  const u = s.you;
  if (onGround(s, u.x, u.z)) return false;
  const d = Math.hypot(u.x, u.z + 0.87) || 1;
  u.vx -= (u.x / d) * 24 * DT;
  u.vz -= ((u.z + 0.87) / d) * 24 * DT;
  return true;
}

/** flowers kick whoever runs into them back the way they came */
function blooms(s: Round) {
  const u = s.you;
  for (const f of s.blooms) f.t -= DT;
  s.blooms = s.blooms.filter((f) => f.t > 0 && onGround(s, f.x, f.z));
  const touchable = u.mode === 'walk' && u.air <= 0 && u.under <= 0 && u.float <= 0;
  for (const f of s.blooms)
    for (const b of touchable ? [u, ...s.foes] : s.foes) {
      if (!live(b)) continue;
      const dx = b.x - f.x, dz = b.z - f.z, d = Math.hypot(dx, dz) || 1e-6;
      if (b === u && f.under) f.under = d <= b.r + TUNE.bloomR;
      if (d > b.r + TUNE.bloomR || (b === u && f.under)) continue;
      const nx = dx / d, nz = dz / d;
      const px = f.x + nx * (b.r + TUNE.bloomR), pz = f.z + nz * (b.r + TUNE.bloomR);
      // pushing you out must never put you past the rim
      if (b === u && !onGround(s, px, pz)) continue;
      [b.x, b.z] = [px, pz];
      const vn = b.vx * nx + b.vz * nz;
      // only on the way in, or it would kick every step it touches
      if (vn > (b === u ? -0.5 : 1.5)) continue;
      if (b === u) {
        // you only bounce, and never over the rim
        b.vx -= 1.8 * vn * nx;
        b.vz -= 1.8 * vn * nz;
        u.face = Math.atan2(u.vx, u.vz);
        keepOn(s);
      } else {
        const kick = TUNE.bloomKick / Math.sqrt(b.m);
        b.vx += nx * (kick - 1.8 * Math.min(0, vn));
        b.vz += nz * (kick - 1.8 * Math.min(0, vn));
        daze(b, 1);
      }
      s.ev.push({ k: 'boing', x: f.x + nx * TUNE.bloomR, z: f.z + nz * TUNE.bloomR, mine: b === u });
    }
}

function end(s: Round, won: boolean) {
  s.over = true;
  if (won) s.score += s.you.lives * 50;
  s.ev.push({ k: 'over', won });
}
