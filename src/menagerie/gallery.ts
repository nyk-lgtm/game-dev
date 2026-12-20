import { Rng } from '../shared/rng';
import { rarityOf } from './core/genome';
import { makeTiles } from './core/island';
import { ELEMENTS, FAMILIES, PART_SLOTS, RARITIES, TRAITS, type Family, type Genome, type Rarity, type Tile } from './core/types';
import { creaturePortrait, drawCreature, drawEgg, drawHatchBurst, drawIsland, drawTileGlow, makeIslandLayout, RARITY_STYLE } from './render';

const q = new URLSearchParams(location.search);
const seed = Number(q.get('seed') ?? 1) >>> 0;
const root = document.getElementById('root')!;

/** a random genome; rarity-ish extras by chance */
function randomGenome(rng: Rng, family?: Family): Genome {
  const hue = rng.int(0, 359);
  const fam = family ?? rng.pick(FAMILIES);
  const chimera = rng.next() < 0.12 ? rng.pick(FAMILIES.filter((f) => f !== fam)) : undefined;
  const nGenes = rng.int(1, 4);
  const traits = rng.shuffle([...TRAITS]).slice(0, nGenes);
  return {
    family: fam,
    chimera,
    element: rng.pick(ELEMENTS),
    parts: {
      head: rng.int(0, 5), body: rng.int(0, 5), limbs: rng.int(0, 5), tail: rng.int(0, 5), crest: rng.int(0, 5), pattern: rng.int(0, 5),
      hue, hue2: (hue + rng.int(90, 270)) % 360,
    },
    genes: traits.map((trait) => ({ trait, tier: Math.min(5, 1 + Math.floor(rng.next() ** 2.5 * 5)) })),
    mutations: rng.next() < 0.2 ? rng.int(1, 3) : 0,
    marking: rng.next() < 0.15 ? rng.int(1, 3) : 0,
  };
}

interface Anim {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  draw(t: number): void;
  visible: boolean;
  tap?(x: number, y: number, t: number): void;
}

const anims: Anim[] = [];
const io = new IntersectionObserver((es) => {
  for (const e of es) {
    const a = anims.find((x) => x.canvas === e.target);
    if (a) a.visible = e.isIntersecting;
  }
});

function animCanvas(w: number, h: number, draw: (ctx: CanvasRenderingContext2D, t: number) => void, parent: HTMLElement = root): Anim {
  const c = document.createElement('canvas');
  const dpr = devicePixelRatio || 1;
  c.width = Math.round(w * dpr);
  c.height = Math.round(h * dpr);
  c.style.width = `${w}px`;
  c.style.height = `${h}px`;
  c.className = 'wide';
  parent.appendChild(c);
  const ctx = c.getContext('2d')!;
  const a: Anim = {
    canvas: c, ctx, w, h, visible: true,
    draw(t) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      draw(ctx, t);
    },
  };
  c.addEventListener('pointerdown', (e) => {
    const r = c.getBoundingClientRect();
    a.tap?.(e.clientX - r.left, e.clientY - r.top, performance.now() / 1000);
  });
  anims.push(a);
  io.observe(c);
  return a;
}

function heading(text: string, tag = 'h2'): void {
  const h = document.createElement(tag);
  h.textContent = text;
  root.appendChild(h);
}

const W = Math.min(innerWidth, 420);

function islandScene(tiles: Tile[], creatures: Genome[], h: number, perf = false): Anim {
  const pokes = new Map<number, number>();
  const a = animCanvas(W, h, (ctx, t) => {
    const L = makeIslandLayout(tiles, W, h, perf ? 40 : 16, h - 10);
    const what = q.get('what');
    const t0 = performance.now();
    if (what !== 'creatures' && what !== 'none') drawIsland(ctx, tiles, L, t, W, h);
    const t1 = performance.now();
    if (!perf) drawTileGlow(ctx, L, 1, '#ffe27a', t);
    const spots = tiles.map((tl, i) => ({ tl, i })).filter((o) => o.tl.owned);
    const placed = creatures.map((g, k) => {
      const o = spots[k % spots.length];
      const c = L.centres[o.i];
      const extra = k >= spots.length ? (k - spots.length + 1) * 0.3 : 0;
      return { g, k, x: c.x + extra * L.size, y: c.y + L.size * 0.25 * L.sq + extra * L.size * 0.2 };
    });
    placed.sort((p1, p2) => p1.y - p2.y);
    if (what !== 'island' && what !== 'none')
      for (const p of placed) {
        const pk = pokes.get(p.k);
        drawCreature(ctx, p.g, p.x, p.y, L.size * 1.25, t, { seedId: p.k, facing: p.k % 3 ? 1 : -1, poke: pk === undefined ? undefined : t - pk });
      }
    if (perf) (window as unknown as { __js: unknown }).__js = { island: t1 - t0, creatures: performance.now() - t1 };
    a.tap = (x, y, now) => {
      let best = -1, bd = 1e9;
      for (const p of placed) {
        const d = Math.hypot(p.x - x, p.y - L.size * 0.5 - y);
        if (d < bd) { bd = d; best = p.k; }
      }
      if (best >= 0 && bd < L.size * 1.2) pokes.set(best, now);
    };
  });
  return a;
}

function perfMode(): void {
  document.body.style.padding = '0';
  const rng = new Rng(seed);
  const tiles = makeTiles(seed, 'moss').map((t) => ({ ...t, owned: true }));
  const creatures = Array.from({ length: 40 }, () => randomGenome(rng));
  const h = innerHeight;
  islandScene(tiles, creatures, h, true);
  const box = document.createElement('div');
  box.id = 'perf';
  document.body.appendChild(box);
  const times: number[] = [];
  let last = performance.now();
  const tick = (now: number) => {
    times.push(now - last);
    last = now;
    if (times.length > 120) times.shift();
    const avg = times.reduce((n, v) => n + v, 0) / times.length;
    (window as unknown as { __perf: unknown }).__perf = { fps: 1000 / avg, avgMs: avg, worst: Math.max(...times) };
    box.textContent = `${(1000 / avg).toFixed(1)} fps · ${avg.toFixed(1)} ms`;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function galleryMode(): void {
  const rng = new Rng(seed);
  const nav = document.createElement('div');
  nav.style.padding = '8px 10px 0';
  nav.innerHTML = `seed ${seed} · <a href="?seed=${seed + 1}">next set</a> · <a href="?seed=${seed}&perf=1">perf</a>`;
  root.appendChild(nav);

  heading('Island at dusk (tap a creature)');
  const tiles = makeTiles(seed, 'tide');
  const r2 = new Rng(seed ^ 0x55);
  tiles.forEach((t, i) => {
    if (!t.owned && Math.max(Math.abs(t.q), Math.abs(t.r), Math.abs(t.q + t.r)) === 2 && r2.next() < 0.6 && i % 2) t.owned = true;
  });
  const islandCreatures = Array.from({ length: tiles.filter((t) => t.owned).length }, () => randomGenome(rng));
  islandScene(tiles, islandCreatures, 470);

  heading('40 random creatures (animated, tap to poke)');
  const crowd = Array.from({ length: 40 }, () => randomGenome(rng));
  const cols = 4, cw = W / cols, chh = 112;
  const pokes = new Map<number, number>();
  const grid = animCanvas(W, Math.ceil(crowd.length / cols) * chh, (ctx, t) => {
    crowd.forEach((g, i) => {
      const cx = (i % cols + 0.5) * cw, cy = Math.floor(i / cols) * chh + chh - 22;
      const pk = pokes.get(i);
      drawCreature(ctx, g, cx, cy, 64, t, { seedId: i, poke: pk === undefined ? undefined : t - pk });
      const r = RARITY_STYLE[rarityOf(g)];
      ctx.fillStyle = r.color;
      ctx.font = '9px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText(`${g.chimera ? g.family.slice(0, 4) + '+' + g.chimera.slice(0, 4) : g.family} ${r.label}`, cx, cy + 16);
    });
  });
  grid.tap = (x, y, now) => {
    const i = Math.floor(y / chh) * cols + Math.floor(x / cw);
    pokes.set(i, now);
  };

  heading('Close-ups');
  const hero = [0, 1, 2].map((i) => randomGenome(new Rng(seed * 977 + i)));
  animCanvas(W, 190, (ctx, t) => hero.forEach((g, i) => drawCreature(ctx, g, (i + 0.5) * (W / 3), 170, 118, t, { seedId: i })));

  heading('Rarities, markings and mutations');
  const rareRow: { g: Genome; r: Rarity }[] = RARITIES.map((r, i) => {
    const g = randomGenome(new Rng(seed * 7 + i));
    g.marking = i >= 2 ? i - 1 : 0;
    g.mutations = i >= 3 ? 2 : 0;
    return { g, r };
  });
  animCanvas(W, 130, (ctx, t) => {
    rareRow.forEach(({ g, r }, i) => {
      const cx = (i + 0.5) * (W / 5);
      drawCreature(ctx, g, cx, 100, 58, t, { seedId: i, rarity: r });
      ctx.fillStyle = RARITY_STYLE[r].color;
      ctx.font = '10px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText(RARITY_STYLE[r].label, cx, 122);
    });
  });

  heading('Chimeras');
  const chim = animCanvas(W, 260, () => {});
  const chimeras = FAMILIES.map((f, i) => {
    const g = randomGenome(new Rng(seed * 13 + i), f);
    g.chimera = FAMILIES[(i + 3) % 8];
    return g;
  });
  chim.draw = function (t) {
    const ctx = this.ctx;
    ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    ctx.clearRect(0, 0, W, 260);
    chimeras.forEach((g, i) => {
      const cx = ((i % 4) + 0.5) * (W / 4), cy = Math.floor(i / 4) * 130 + 105;
      drawCreature(ctx, g, cx, cy, 62, t, { seedId: i });
      ctx.fillStyle = '#b9a8e8';
      ctx.font = '9px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText(`${g.family}+${g.chimera}`, cx, cy + 18);
    });
  };

  heading('Eggs: crack 0 · 0.4 · 0.75 · 0.97, then a hatch');
  const eggFams = FAMILIES.map((f, i) => randomGenome(new Rng(seed * 3 + i), f));
  animCanvas(W, 8 * 74 / 2 + 20, (ctx, t) => {
    eggFams.forEach((g, i) => {
      const half = i % 2;
      const row = Math.floor(i / 2);
      const y = row * 74 + 64;
      const x0 = half * (W / 2);
      [0, 0.4, 0.75, 0.97].forEach((cr, j) => drawEgg(ctx, g, x0 + 22 + j * 38, y, 44, t + i, cr));
    });
  });
  animCanvas(W, 120, (ctx, t) => {
    const p = (t % 2.2) / 1.6;
    const g = eggFams[Math.floor(t / 2.2) % 8];
    if (p < 1) drawHatchBurst(ctx, W / 2, 100, 60, p, g.element);
    if (p > 0.15) drawCreature(ctx, g, W / 2, 100, 56, t, { poke: (p - 0.15) * 1.6 });
    else drawEgg(ctx, g, W / 2, 100, 50, t * 3, 0.99);
  });

  heading('Part variants: each family, each slot 0-5');
  for (const fam of FAMILIES) {
    heading(fam, 'h3');
    const base = randomGenome(new Rng(seed * 101 + FAMILIES.indexOf(fam)), fam);
    base.chimera = undefined;
    base.marking = 0;
    base.mutations = 0;
    for (const slot of PART_SLOTS) {
      const row = document.createElement('div');
      row.className = 'row';
      for (let v = 0; v < 6; v++) {
        const g: Genome = { ...base, parts: { ...base.parts, [slot]: v } };
        const cell = document.createElement('div');
        cell.className = 'cell';
        cell.appendChild(creaturePortrait(g, 60, { plain: true }));
        const tag = document.createElement('div');
        tag.className = 'tag';
        tag.textContent = `${slot} ${v}`;
        cell.appendChild(tag);
        row.appendChild(cell);
      }
      root.appendChild(row);
    }
  }
}

if (q.has('perf')) perfMode();
else galleryMode();

const t0 = performance.now();
function frame(now: number): void {
  const t = Math.max(0, now - t0) / 1000;
  for (const a of anims) if (a.visible) a.draw(t);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
(window as unknown as { __gallery: unknown }).__gallery = { anims };
