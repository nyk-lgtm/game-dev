import { rarityOf } from '../core/genome';
import type { Element, Genome, Rarity } from '../core/types';
import type { EyeMode } from './face';
import { FAMILY_ART, type Build, type LayerDef } from './families';
import { creaturePalette, ELEMENT_COLORS, rgba, type Pal } from './palette';
import { drawMarking, drawPattern, plates, rand, T } from './parts';
import { Sketch, type Ctx } from './sketch';

export interface CreatureOpts {
  facing?: 1 | -1;
  /** seconds since the creature was tapped: a hop with happy eyes */
  poke?: number;
  /** device pixels per CSS px for the sprite (defaults to the context's scale) */
  dpr?: number;
  /** per-creature phase offset for breathing and blinking */
  seedId?: number;
  /** rarity for the glow/shimmer/aura; defaults to core's rarityOf */
  rarity?: Rarity;
  /** a looping happy bounce */
  happy?: boolean;
  /** skip the rarity effects (e.g. small lists) */
  plain?: boolean;
  /** no breathing or blinking (portraits) */
  still?: boolean;
}

/** the sprite box in creature units (feet at 0,0) */
const BOX = { x0: -78, y0: -138, w: 156, h: 152 };
/** creature units per nominal size */
const UNITS = 90;

interface Rig {
  pal: Pal;
  main: Sketch;
  layers: LayerDef[];
  hover: boolean;
  /** body centre and top of the head, for effects */
  cy: number;
  top: number;
  width: number;
}

export function genomeKey(g: Genome): string {
  const p = g.parts;
  return `${g.family}/${g.chimera ?? ''}/${g.element}/${p.head}${p.body}${p.limbs}${p.tail}${p.crest}${p.pattern}/${p.hue}.${p.hue2}/${g.marking}/${g.mutations >= 2 ? 1 : 0}`;
}

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function buildRig(g: Genome, eye: EyeMode = 'open'): Rig {
  const front = FAMILY_ART[g.family];
  const back = FAMILY_ART[g.chimera ?? g.family];
  const p = g.parts;
  const pal = creaturePalette(g);
  const B = front.shape(p.body % 6, back.clear[p.limbs % 6]);
  const rnd = rand(hashStr(genomeKey(g)));
  const b: Build = {
    pal, eye, rnd, odd: g.mutations >= 2,
    behind: new Sketch(), far: new Sketch(), body: new Sketch(), near: new Sketch(),
    crestBack: new Sketch(), head: new Sketch(), crestFront: new Sketch(), layers: [],
  };
  front.body(b, B, p.body % 6);
  b.body.then((ctx, pl) => {
    if (p.body % 6 === 2 && !B.segs) plates(ctx, pl, B);
    drawPattern(ctx, pl, B, p.pattern % 6, rand(hashStr(genomeKey(g)) ^ 0x51));
    drawMarking(ctx, pl, B, g.marking, rand(hashStr(genomeKey(g)) ^ 0x77));
  });
  back.limbs(b, B, p.limbs % 6);
  front.crest(b, B, p.crest % 6);
  front.head(b, B, p.head % 6);
  back.tail(b, B, p.tail % 6);
  void rnd;
  const main = new Sketch();
  main.groups = [b.behind, b.far, b.body, b.near, b.crestBack, b.head, b.crestFront].flatMap((s) => s.groups).filter((gr) => gr.pieces.length || gr.after.length);
  const top = B.headIn ? Math.min(B.cy - B.ry, B.crest[1]) : B.head.y - B.head.r;
  return { pal, main, layers: b.layers.filter((l) => !l.sk.empty), hover: !!back.hover, cy: B.cy, top, width: B.rx * 2 };
}

// ---------------------------------------------------------------- sprite cache

type Canvas = HTMLCanvasElement | OffscreenCanvas;

export function makeCanvas(w: number, h: number): Canvas {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

const ctx2d = (c: Canvas): Ctx => c.getContext('2d') as Ctx;

const CACHE_MAX = 700;
const cache = new Map<string, Canvas>();

function cached(key: string, make: () => Canvas): Canvas {
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const c = make();
  cache.set(key, c);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string);
  return c;
}

/** sprite resolution buckets: quarter octaves of device px per unit */
export function bucket(pxPerUnit: number): number {
  return 2 ** (Math.ceil(Math.log2(Math.max(0.05, pxPerUnit)) * 4) / 4);
}

interface RigInfo {
  rig: Rig;
  key: string;
  /** drawn extent in units, measured once from a tiny render */
  bounds?: { x0: number; y0: number; x1: number; y1: number };
  /** size normalisation so long and tall plans read about as big */
  nf: number;
  /** cropped sprite boxes: the body, then each layer */
  boxes?: Box[];
}
const rigs = new Map<string, RigInfo>();

function rigOf(g: Genome): RigInfo {
  const key = genomeKey(g);
  let r = rigs.get(key);
  if (!r) {
    r = { rig: buildRig(g), key, nf: 1 };
    measure(r);
    rigs.set(key, r);
    if (rigs.size > CACHE_MAX) rigs.delete(rigs.keys().next().value as string);
  }
  return r;
}

const MS = 0.3;
/** visual mass (sqrt of drawn width × height, in units) every creature is scaled toward */
const MASS = 84;

interface Box {
  x0: number;
  y0: number;
  w: number;
  h: number;
}

/** drawn extent of one sketch in units (from a tiny render), or null when the canvas can't be read */
function extent(sk: Sketch, pal: Pal): Box | null {
  const c = makeCanvas(Math.ceil(BOX.w * MS), Math.ceil(BOX.h * MS));
  const x = ctx2d(c);
  if (!x || typeof x.getImageData !== 'function') return null;
  x.setTransform(MS, 0, 0, MS, -BOX.x0 * MS, -BOX.y0 * MS);
  sk.render(x, pal);
  const d = x.getImageData(0, 0, c.width, c.height)?.data;
  if (!d || !d.length) return null;
  let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
  for (let y = 0; y < c.height; y++)
    for (let xx = 0; xx < c.width; xx++)
      if (d[(y * c.width + xx) * 4 + 3] > 6) {
        if (xx < x0) x0 = xx;
        if (xx > x1) x1 = xx;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  if (x1 < 0) return { x0: 0, y0: 0, w: 1, h: 1 };
  // a margin for antialiasing and glows the tiny render rounds away
  const m = 4;
  return { x0: BOX.x0 + x0 / MS - m, y0: BOX.y0 + y0 / MS - m, w: (x1 - x0 + 1) / MS + m * 2, h: (y1 - y0 + 1) / MS + m * 2 };
}

function measure(info: RigInfo): void {
  const rig = info.rig;
  const main = extent(rig.main, rig.pal);
  if (!main) return;
  info.boxes = [main, ...rig.layers.map((L) => extent(L.sk, rig.pal) ?? BOX)];
  // the body's extent for size normalisation ignores the glow margin
  let x0 = main.x0, y0 = main.y0, x1 = main.x0 + main.w, y1 = main.y0 + main.h;
  for (const b of info.boxes.slice(1)) {
    x0 = Math.min(x0, b.x0);
    y0 = Math.min(y0, b.y0);
    x1 = Math.max(x1, b.x0 + b.w);
    y1 = Math.max(y1, b.y0 + b.h);
  }
  const b = { x0: x0 + 4, y0: y0 + 4, x1: x1 - 4, y1: y1 - 4 };
  info.bounds = b;
  info.nf = Math.max(0.78, Math.min(1.3, MASS / Math.sqrt((b.x1 - b.x0) * (b.y1 - b.y0))));
}

function renderSketch(sk: Sketch, pal: Pal, s: number, box: Box): Canvas {
  const c = makeCanvas(Math.max(1, Math.ceil(box.w * s)), Math.max(1, Math.ceil(box.h * s)));
  const x = ctx2d(c);
  x.setTransform(s, 0, 0, s, -box.x0 * s, -box.y0 * s);
  sk.render(x, pal);
  return c;
}

/** the box a layer's sprite covers (-1 = the body) */
const boxOf = (info: RigInfo, layerIx: number): Box => info.boxes?.[layerIx + 1] ?? BOX;

/** the cache key for one sprite layer (exported for tests) */
export const spriteKey = (g: Genome, s: number, layerIx: number, eye: EyeMode): string => `${genomeKey(g)}|${s}|${layerIx}|${eye}`;

function sprite(g: Genome, info: RigInfo, s: number, layerIx: number, eye: EyeMode): Canvas {
  return cached(spriteKey(g, s, layerIx, eye), () => {
    const box = boxOf(info, layerIx);
    if (layerIx >= 0) return renderSketch(info.rig.layers[layerIx].sk, info.rig.pal, s, box);
    const rig = eye === 'open' ? info.rig : buildRig(g, eye);
    return renderSketch(rig.main, rig.pal, s, box);
  });
}

// ---------------------------------------------------------------- effect sprites

const fx = new Map<string, Canvas>();
function fxSprite(key: string, w: number, h: number, draw: (x: Ctx) => void): Canvas {
  let c = fx.get(key);
  if (!c) {
    c = makeCanvas(w, h);
    draw(ctx2d(c));
    fx.set(key, c);
  }
  return c;
}

const shadowSprite = () => fxSprite('shadow', 96, 32, (x) => {
  const g = x.createRadialGradient(48, 16, 0, 48, 16, 48);
  g.addColorStop(0, 'rgba(20,10,40,0.42)');
  g.addColorStop(0.55, 'rgba(20,10,40,0.2)');
  g.addColorStop(1, 'rgba(20,10,40,0)');
  x.fillStyle = g;
  x.setTransform(1, 0, 0, 1 / 3, 0, 0);
  x.fillRect(0, 0, 96, 96);
});

export const glowSprite = (el: Element, which = 0): Canvas => fxSprite(`glow${el}${which}`, 128, 128, (x) => {
  const c = which ? ELEMENT_COLORS[el].glow2 : ELEMENT_COLORS[el].glow;
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, rgba(c, 0.55));
  g.addColorStop(0.4, rgba(c, 0.25));
  g.addColorStop(1, rgba(c, 0));
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
});

export const sparkSprite = (el: Element): Canvas => fxSprite(`spark${el}`, 48, 48, (x) => {
  const c = ELEMENT_COLORS[el].glow;
  const g = x.createRadialGradient(24, 24, 0, 24, 24, 24);
  g.addColorStop(0, rgba(c, 0.7));
  g.addColorStop(1, rgba(c, 0));
  x.fillStyle = g;
  x.fillRect(0, 0, 48, 48);
  x.fillStyle = '#fff';
  x.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 ? 2.4 : 20;
    const a = (i * T) / 4 - T / 2;
    if (i) x.lineTo(24 + Math.cos(a) * r, 24 + Math.sin(a) * r);
    else x.moveTo(24 + Math.cos(a) * r, 24 + Math.sin(a) * r);
  }
  x.closePath();
  x.fill();
});

// ---------------------------------------------------------------- drawing

function scaleOf(ctx: Ctx, opts?: CreatureOpts): number {
  if (opts?.dpr) return opts.dpr;
  const m = typeof ctx.getTransform === 'function' ? ctx.getTransform() : null;
  const s = m ? Math.hypot(m.a, m.b) : 0;
  return s > 0 ? s : (typeof devicePixelRatio === 'number' ? devicePixelRatio : 1);
}

/** hop curve for a poke: height in units and squash */
function hop(p: number): { h: number; sx: number; sy: number } {
  if (p < 0 || p > 0.9) return { h: 0, sx: 1, sy: 1 };
  if (p < 0.09) {
    const k = p / 0.09;
    return { h: 0, sx: 1 + 0.14 * k, sy: 1 - 0.16 * k };
  }
  if (p < 0.5) {
    const k = (p - 0.09) / 0.41;
    return { h: 26 * Math.sin(k * T), sx: 1 - 0.08 * Math.cos(k * T * 0.5), sy: 1 + 0.12 * Math.cos(k * T * 0.5) };
  }
  const k = (p - 0.5) / 0.4;
  const w = Math.exp(-k * 4) * Math.cos(k * T * 3.5);
  return { h: 0, sx: 1 + 0.13 * w, sy: 1 - 0.15 * w };
}

/** draw a creature standing with its feet at (x, y); size is its nominal height in CSS px */
export function drawCreature(ctx: Ctx, g: Genome, x: number, y: number, size: number, t: number, opts: CreatureOpts = {}): void {
  const info = rigOf(g);
  const rig = info.rig;
  const k = (size / UNITS) * info.nf;
  const dpr = Math.min(scaleOf(ctx, opts), 2);
  const s = bucket(k * dpr);
  const seed = (opts.seedId ?? 0) * 0.6180339 + (hashStr(info.key) % 1000) / 137;
  const ph = (seed % 1) * T * 2;

  const breath = opts.still ? 0 : Math.sin(t * 2.2 + ph);
  let sx = 1 - 0.018 * breath;
  let sy = 1 + 0.024 * breath;
  let lift = rig.hover ? 5 + 4 * Math.sin(t * 1.5 + ph) : 0;
  let eye: EyeMode = 'open';
  let flapK = 1;

  const poke = opts.poke ?? 99;
  if (poke >= 0 && poke < 0.9) {
    const hp = hop(poke);
    lift += hp.h;
    sx *= hp.sx;
    sy *= hp.sy;
    eye = 'happy';
    flapK = 2.5;
  } else if (opts.happy) {
    const hp = hop((t * 1.25 + seed) % 1.1 * 0.82);
    lift += hp.h * 0.45;
    sx *= 1 + (hp.sx - 1) * 0.6;
    sy *= 1 + (hp.sy - 1) * 0.6;
    eye = 'happy';
    flapK = 2;
  } else if (!opts.still) {
    const period = 3.1 + (seed * 7.3) % 2.6;
    const bt = (t + seed * 3) % period;
    if (bt < 0.12 || (period > 4.6 && bt > 0.3 && bt < 0.4)) eye = 'blink';
  }

  const rarity = opts.plain ? 'common' : opts.rarity ?? rarityOf(g);
  const el = g.element;
  const facing = opts.facing ?? 1;

  ctx.save();
  ctx.translate(x, y);
  // contact shadow shrinks as the creature rises
  const sh = Math.max(0.35, 1 - lift / 70);
  const shBase = info.bounds ? Math.min(info.bounds.x1 - info.bounds.x0, 110) * 0.85 : rig.width * 1.25;
  const shw = shBase * k * sh;
  ctx.globalAlpha = sh;
  ctx.drawImage(shadowSprite(), -shw / 2, -shw * 0.17, shw, shw / 3);
  ctx.globalAlpha = 1;
  ctx.scale(k * facing, k);

  if (rarity === 'rare' || rarity === 'epic' || rarity === 'mythic') {
    const big = rarity === 'mythic' ? 1.5 : rarity === 'epic' ? 1.3 : 1.15;
    const r = rig.width * big;
    const cy = (rig.cy + rig.top) / 2 - lift;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = (rarity === 'rare' ? 0.35 : 0.5) + 0.15 * Math.sin(t * 2 + ph);
    ctx.drawImage(glowSprite(el), -r, cy - r, r * 2, r * 2);
    if (rarity === 'mythic') {
      ctx.globalAlpha = 0.35 + 0.25 * Math.sin(t * 1.3 + ph + 1);
      const r2 = r * 1.25;
      ctx.drawImage(glowSprite(el, 1), -r2, cy - r2 * 0.9, r2 * 2, r2 * 2);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  ctx.translate(0, -lift);
  ctx.scale(sx, sy);
  const layers = rig.layers;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < layers.length; i++) {
      const L = layers[i];
      if ((L.z < 0) !== (pass === 0)) continue;
      const sp = sprite(g, info, s, i, 'open');
      const a = L.amp * Math.sin(t * L.speed * (L.motion === 'flap' ? flapK : 1) + ph + i);
      ctx.save();
      ctx.translate(L.pivot[0], L.pivot[1]);
      ctx.rotate(a);
      ctx.translate(-L.pivot[0], -L.pivot[1]);
      const b = boxOf(info, i);
      ctx.drawImage(sp, b.x0, b.y0, b.w, b.h);
      ctx.restore();
    }
    if (pass === 0) {
      const b = boxOf(info, -1);
      ctx.drawImage(sprite(g, info, s, -1, eye), b.x0, b.y0, b.w, b.h);
    }
  }

  if (rarity === 'epic' || rarity === 'mythic') {
    const sp = sparkSprite(el);
    const n = rarity === 'mythic' ? 4 : 3;
    for (let i = 0; i < n; i++) {
      const cyc = t * 0.7 + i / n + seed;
      const f = cyc % 1;
      const j = Math.floor(cyc) * 7 + i * 13;
      const px = (Math.sin(j * 12.9898) * 0.5) * rig.width * 1.3;
      const py = rig.top + (rig.cy - rig.top) * (0.2 + 1.2 * ((Math.sin(j * 78.233) + 1) / 2));
      const a = Math.sin(f * T);
      const r = 9 * a + 2;
      ctx.globalAlpha = a;
      ctx.drawImage(sp, px - r, py - r, r * 2, r * 2);
    }
    ctx.globalAlpha = 1;
  }
  ctx.restore();

  if (rarity === 'mythic') {
    // motes rising around it (drawn unsquashed)
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(k, k);
    const sp = sparkSprite(el);
    for (let i = 0; i < 6; i++) {
      const f = (t * 0.35 + i / 6 + seed) % 1;
      const ang = i * 2.4 + seed * 3;
      const px = Math.cos(ang + t * 0.6) * rig.width * (0.55 + 0.15 * Math.sin(i));
      const py = -f * (Math.abs(rig.top) + 20);
      const a = Math.sin(f * T) * 0.9;
      ctx.globalAlpha = a;
      const r = 4 + 2 * Math.sin(i + t * 3);
      ctx.drawImage(sp, px - r, py - r, r * 2, r * 2);
    }
    ctx.restore();
  }
}

const portraits = new Map<string, Canvas>();

/** a transparent canvas with the creature centred, for DOM use (a fresh element each call, pixels cached) */
export function creaturePortrait(g: Genome, sizePx: number, opts: { rarity?: Rarity; plain?: boolean } = {}): HTMLCanvasElement {
  const dpr = typeof devicePixelRatio === 'number' ? Math.min(3, devicePixelRatio) : 1;
  const key = `${genomeKey(g)}|${sizePx}|${dpr}|${opts.rarity ?? ''}|${opts.plain ? 1 : 0}`;
  let src = portraits.get(key);
  const W = Math.round(sizePx * dpr);
  if (!src) {
    src = makeCanvas(W, W);
    const x = ctx2d(src);
    x.scale(dpr, dpr);
    const info = rigOf(g);
    const b = info.bounds ?? { x0: -50, y0: -90, x1: 50, y1: 4 };
    const fx = opts.plain ? 0.88 : 0.8;
    // fit the drawn extent into the square, then undo drawCreature's own normalisation
    const k = Math.min((sizePx * fx) / (b.x1 - b.x0), (sizePx * fx) / (b.y1 - b.y0));
    const size = (k * UNITS) / info.nf;
    const cx = sizePx / 2 - ((b.x0 + b.x1) / 2) * k;
    const cy = sizePx / 2 - ((b.y0 + b.y1) / 2) * k;
    drawCreature(x, g, cx, cy, size, 0.35, { dpr, plain: opts.plain, rarity: opts.rarity, still: true });
    portraits.set(key, src);
    if (portraits.size > 400) portraits.delete(portraits.keys().next().value as string);
  }
  const c = document.createElement('canvas');
  c.width = W;
  c.height = W;
  c.style.width = `${sizePx}px`;
  c.style.height = `${sizePx}px`;
  c.getContext('2d')?.drawImage(src, 0, 0);
  return c;
}

/** drop cached sprites (e.g. on DPR change) */
export function clearCreatureCache(): void {
  cache.clear();
  rigs.clear();
  portraits.clear();
}

export const creatureCacheSize = (): number => cache.size;
