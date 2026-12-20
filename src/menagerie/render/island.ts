import { fromPixel } from '../../shared/hex';
import type { Biome, Tile } from '../core/types';
import { makeCanvas, sparkSprite } from './creature';
import { ELEMENT_COLORS, rgba } from './palette';
import { rand, T } from './parts';
import type { Ctx } from './sketch';

const SQ3 = Math.sqrt(3);
/** vertical squash of the hex tops (a gentle 3/4 view) */
const SQ = 0.74;
/** tile thickness and underside depth, in hex sizes */
const THICK = 0.38;
const UNDER = 1.9;

export interface IslandLayout {
  size: number;
  ox: number;
  oy: number;
  centres: { x: number; y: number }[];
  pick(x: number, y: number): number | null;
  bounds: { x0: number; y0: number; x1: number; y1: number };
  /** vertical squash of the tops, so callers can draw on a tile's plane */
  sq: number;
}

export function makeIslandLayout(tiles: Tile[], width: number, height: number, top = 0, bottom = height): IslandLayout {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const t of tiles) {
    const x = 1.5 * t.q, y = SQ3 * (t.r + t.q / 2);
    minX = Math.min(minX, x - 1);
    maxX = Math.max(maxX, x + 1);
    minY = Math.min(minY, y - SQ3 / 2);
    maxY = Math.max(maxY, y + SQ3 / 2);
  }
  if (!tiles.length) minX = maxX = minY = maxY = 0;
  const pad = 6;
  const wU = Math.max(1, maxX - minX);
  const hU = (maxY - minY) * SQ + THICK + UNDER;
  const size = Math.max(4, Math.min((width - pad * 2) / wU, (bottom - top - pad * 2) / hU));
  const H = hU * size;
  const ox = width / 2 - ((minX + maxX) / 2) * size;
  const oy = top + (bottom - top - H) / 2 - minY * SQ * size;
  const centres = tiles.map((t) => ({ x: ox + 1.5 * t.q * size, y: oy + SQ3 * (t.r + t.q / 2) * size * SQ }));
  const at = new Map(tiles.map((t, i) => [`${t.q},${t.r}`, i]));
  return {
    size, ox, oy, centres, sq: SQ,
    pick(x, y) {
      const h = fromPixel(x - ox, (y - oy) / SQ, size);
      return at.get(`${h.q},${h.r}`) ?? null;
    },
    bounds: { x0: ox + minX * size, y0: oy + minY * SQ * size, x1: ox + maxX * size, y1: oy + minY * SQ * size + H },
  };
}

/** a squashed flat-top hex with softly rounded corners */
function hexTop(ctx: Ctx | Path2D, x: number, y: number, s: number, round = 0.18): void {
  const c: [number, number][] = [];
  for (let i = 0; i < 6; i++) c.push([x + s * Math.cos((i * T) / 3), y + s * Math.sin((i * T) / 3) * SQ]);
  const mid = (a: [number, number], b: [number, number], k: number): [number, number] => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  const start = mid(c[5], c[0], 1 - round);
  ctx.moveTo(start[0], start[1]);
  for (let i = 0; i < 6; i++) {
    const a = c[i], b = c[(i + 1) % 6];
    const p = mid(a, b, round);
    ctx.quadraticCurveTo(a[0], a[1], p[0], p[1]);
    const q = mid(a, b, 1 - round);
    ctx.lineTo(q[0], q[1]);
  }
  ctx.closePath();
}

function hexPath(x: number, y: number, s: number, round?: number): Path2D {
  const p = new Path2D();
  hexTop(p, x, y, s, round);
  return p;
}

interface BiomeLook {
  top: [string, string];
  side: [string, string];
  lip: string;
}

const LOOK: Record<Biome, BiomeLook> = {
  plain: { top: ['#c4e294', '#8cc072'], side: ['#9a7258', '#5e3f4a'], lip: '#79a862' },
  moss: { top: ['#72cf74', '#2f8f5a'], side: ['#7e5f4c', '#4a3042'], lip: '#2c7f50' },
  tide: { top: ['#7ae6e4', '#2b97c6'], side: ['#c8a878', '#6e5068'], lip: '#d9c28f' },
  ember: { top: ['#b0604a', '#5e2a36'], side: ['#6a3238', '#2e1a2c'], lip: '#4a2030' },
  frost: { top: ['#ffffff', '#c3d8f2'], side: ['#9fb4d2', '#5a5f8c'], lip: '#e6f0ff' },
  spark: { top: ['#9a7ae0', '#5b3ea6'], side: ['#5f4688', '#2f2250'], lip: '#4b3390' },
};

function drawTileTop(x: Ctx, t: Tile, cx: number, cy: number, s: number, seed: number): void {
  const look = LOOK[t.biome];
  const top = hexPath(cx, cy, s * 0.985);
  const g = x.createLinearGradient(cx - s * 0.6, cy - s * SQ, cx + s * 0.5, cy + s * SQ);
  g.addColorStop(0, look.top[0]);
  g.addColorStop(1, look.top[1]);
  x.fillStyle = g;
  x.fill(top);
  x.save();
  x.clip(top);
  const rnd = rand(seed);
  const R = (a: number, b: number) => a + rnd() * (b - a);
  const inHex = (): [number, number] => {
    for (;;) {
      const px = R(-0.8, 0.8), py = R(-0.75, 0.75);
      if (Math.abs(py) < 0.866 * (1 - Math.abs(px) / 2 + 0.25) && Math.abs(px) < 0.82) return [cx + px * s, cy + py * s * SQ];
    }
  };
  x.lineCap = 'round';
  if (t.biome === 'plain' || t.biome === 'moss') {
    const lush = t.biome === 'moss';
    // soft dapples
    for (let i = 0; i < 5; i++) {
      const [px, py] = inHex();
      x.fillStyle = lush ? 'rgba(20,80,50,0.18)' : 'rgba(255,255,220,0.16)';
      x.beginPath();
      x.ellipse(px, py, s * R(0.15, 0.3), s * R(0.08, 0.14), 0, 0, T * 2);
      x.fill();
    }
    const blades = lush ? 9 : 7;
    for (let i = 0; i < blades; i++) {
      const [px, py] = inHex();
      const h = s * (lush ? R(0.13, 0.22) : R(0.08, 0.13));
      const n = lush ? 5 : 3;
      for (let k = 0; k < n; k++) {
        const dx = (k - (n - 1) / 2) * s * 0.035;
        x.strokeStyle = k % 2 ? (lush ? '#9ae68a' : '#a8d47e') : lush ? '#2a7a48' : '#6c9e58';
        x.lineWidth = Math.max(1, s * 0.03);
        x.beginPath();
        x.moveTo(px + dx, py);
        x.quadraticCurveTo(px + dx * 2, py - h * 0.6, px + dx * 3.2, py - h);
        x.stroke();
      }
    }
    const flowers = lush ? 2 : 5;
    for (let i = 0; i < flowers; i++) {
      const [px, py] = inHex();
      const col = lush ? '#ff6f61' : ['#ffffff', '#ffe46a', '#ffb3d1', '#c9b8ff'][Math.floor(rnd() * 4)];
      if (lush) {
        // a tiny toadstool
        x.fillStyle = '#fff3e0';
        x.fillRect(px - s * 0.015, py - s * 0.07, s * 0.03, s * 0.07);
        x.fillStyle = col;
        x.beginPath();
        x.ellipse(px, py - s * 0.07, s * 0.055, s * 0.04, 0, T, T * 2);
        x.fill();
        x.fillStyle = '#fff';
        x.beginPath();
        x.arc(px - s * 0.015, py - s * 0.09, s * 0.01, 0, T * 2);
        x.fill();
      } else {
        x.fillStyle = col;
        for (let k = 0; k < 5; k++) {
          const a = (k * T * 2) / 5;
          x.beginPath();
          x.arc(px + Math.cos(a) * s * 0.025, py + Math.sin(a) * s * 0.02, s * 0.022, 0, T * 2);
          x.fill();
        }
        x.fillStyle = '#ffcf4a';
        x.beginPath();
        x.arc(px, py, s * 0.017, 0, T * 2);
        x.fill();
      }
    }
  } else if (t.biome === 'tide') {
    // sandy shore ring, then the pool
    x.fillStyle = look.lip;
    x.fill(top);
    const pool = hexPath(cx + s * 0.02, cy + s * 0.02, s * 0.8, 0.35);
    const wg = x.createRadialGradient(cx - s * 0.2, cy - s * 0.2 * SQ, s * 0.05, cx, cy, s * 0.9);
    wg.addColorStop(0, '#8ff2ee');
    wg.addColorStop(0.5, '#3cbcd6');
    wg.addColorStop(1, '#2378b0');
    x.fillStyle = wg;
    x.fill(pool);
    x.strokeStyle = 'rgba(255,255,255,0.55)';
    x.lineWidth = Math.max(1, s * 0.035);
    x.stroke(pool);
    x.save();
    x.clip(pool);
    x.strokeStyle = 'rgba(255,255,255,0.28)';
    x.lineWidth = Math.max(1, s * 0.025);
    for (let i = 0; i < 6; i++) {
      const [px, py] = inHex();
      x.beginPath();
      x.moveTo(px - s * 0.1, py);
      x.quadraticCurveTo(px, py - s * 0.05, px + s * 0.1, py);
      x.stroke();
    }
    if (rnd() < 0.7) {
      const [px, py] = [cx + s * R(-0.3, 0.3), cy + s * R(-0.2, 0.2) * SQ];
      x.fillStyle = '#4fae5e';
      x.beginPath();
      x.ellipse(px, py, s * 0.16, s * 0.1, 0, 0.35, T * 2);
      x.lineTo(px, py);
      x.fill();
      x.fillStyle = '#ffa6c9';
      x.beginPath();
      x.arc(px + s * 0.05, py - s * 0.02, s * 0.045, 0, T * 2);
      x.fill();
    }
    x.restore();
    for (let i = 0; i < 3; i++) {
      const a = R(0, T * 2);
      x.fillStyle = ['#b4a6c8', '#e3d2b0', '#9e94b4'][i];
      x.beginPath();
      x.ellipse(cx + Math.cos(a) * s * 0.86, cy + Math.sin(a) * s * 0.86 * SQ, s * 0.06, s * 0.04, 0, 0, T * 2);
      x.fill();
    }
  } else if (t.biome === 'ember') {
    x.strokeStyle = 'rgba(30,10,20,0.5)';
    x.lineWidth = Math.max(1, s * 0.03);
    for (let i = 0; i < 6; i++) {
      const [px, py] = inHex();
      x.fillStyle = i % 2 ? '#a35a48' : '#3a1c2a';
      x.beginPath();
      x.ellipse(px, py, s * R(0.06, 0.12), s * R(0.04, 0.07), 0, 0, T * 2);
      x.fill();
    }
    x.shadowColor = 'rgba(255,120,40,1)';
    x.shadowBlur = s * 0.25;
    // a warm glow welling up from below
    const hg = x.createRadialGradient(cx, cy, 0, cx, cy, s);
    hg.addColorStop(0, 'rgba(255,120,50,0.35)');
    hg.addColorStop(1, 'rgba(255,120,50,0)');
    x.fillStyle = hg;
    x.fill(top);
    for (let j = 0; j < 4; j++) {
      let [px, py] = inHex();
      x.strokeStyle = j % 2 ? '#ff9a3c' : '#ffd36a';
      x.lineWidth = Math.max(1, s * (j ? 0.035 : 0.045));
      x.beginPath();
      x.moveTo(px, py);
      for (let k = 0; k < 4; k++) {
        px += s * R(0.08, 0.16) * (j % 2 ? -1 : 1);
        py += s * R(-0.09, 0.09);
        x.lineTo(px, py);
      }
      x.stroke();
    }
    x.shadowBlur = 0;
  } else if (t.biome === 'frost') {
    for (let i = 0; i < 4; i++) {
      const [px, py] = inHex();
      x.fillStyle = 'rgba(150,180,230,0.35)';
      x.beginPath();
      x.ellipse(px, py, s * R(0.18, 0.3), s * R(0.06, 0.1), 0, 0, T * 2);
      x.fill();
    }
    for (let i = 0; i < 3; i++) {
      const [px, py] = inHex();
      for (let k = 0; k < 3; k++) {
        const a = -T / 2 + (k - 1) * 0.45;
        const l = s * (k === 1 ? 0.24 : 0.15);
        const w = s * 0.05;
        const ex = px + Math.cos(a) * l, ey = py + Math.sin(a) * l;
        x.fillStyle = k === 1 ? '#e6fbff' : '#a9e6fb';
        x.strokeStyle = 'rgba(70,110,170,0.8)';
        x.lineWidth = Math.max(0.8, s * 0.018);
        x.beginPath();
        x.moveTo(px - w, py);
        x.lineTo(ex - w * 0.6, ey + w);
        x.lineTo(ex, ey);
        x.lineTo(ex + w * 0.6, ey + w);
        x.lineTo(px + w, py);
        x.closePath();
        x.fill();
        x.stroke();
      }
    }
  } else if (t.biome === 'spark') {
    for (let i = 0; i < 5; i++) {
      const [px, py] = inHex();
      x.strokeStyle = 'rgba(40,20,80,0.4)';
      x.lineWidth = Math.max(1, s * 0.025);
      x.beginPath();
      x.moveTo(px, py);
      x.lineTo(px + s * 0.02, py - s * 0.12);
      x.stroke();
      x.shadowColor = i % 2 ? 'rgba(255,220,90,1)' : 'rgba(200,140,255,1)';
      x.shadowBlur = s * 0.2;
      x.fillStyle = i % 2 ? '#ffe680' : '#e2c4ff';
      const fy = py - s * 0.14;
      x.beginPath();
      x.moveTo(px + s * 0.02, fy - s * 0.08);
      x.lineTo(px + s * 0.06, fy);
      x.lineTo(px + s * 0.02, fy + s * 0.04);
      x.lineTo(px - s * 0.03, fy);
      x.closePath();
      x.fill();
      x.shadowBlur = 0;
    }
  }
  // soft rim: lit back edge, shaded front edge
  const rg = x.createLinearGradient(cx, cy - s * SQ, cx, cy + s * SQ);
  rg.addColorStop(0, 'rgba(255,240,220,0.55)');
  rg.addColorStop(0.5, 'rgba(255,255,255,0)');
  rg.addColorStop(1, 'rgba(40,20,60,0.35)');
  x.strokeStyle = rg;
  x.lineWidth = s * 0.09;
  x.stroke(top);
  x.restore();
}

function drawTileSide(x: Ctx, t: Tile, cx: number, cy: number, s: number): void {
  const look = LOOK[t.biome];
  const d = s * THICK;
  const c = [0, 1, 2, 3].map((i) => [cx + s * 0.985 * Math.cos((i * T) / 3), cy + s * 0.985 * Math.sin((i * T) / 3) * SQ]);
  const p = new Path2D();
  p.moveTo(c[0][0], c[0][1]);
  for (const q of c.slice(1)) p.lineTo(q[0], q[1]);
  for (const q of c.slice().reverse()) p.lineTo(q[0], q[1] + d);
  p.closePath();
  const g = x.createLinearGradient(0, cy, 0, cy + s * SQ + d);
  g.addColorStop(0, look.side[0]);
  g.addColorStop(1, look.side[1]);
  x.fillStyle = g;
  x.fill(p);
  // a darker lip of the top's material
  x.strokeStyle = look.lip;
  x.lineWidth = s * 0.12;
  x.beginPath();
  x.moveTo(c[0][0], c[0][1] + s * 0.04);
  for (const q of c.slice(1)) x.lineTo(q[0], q[1] + s * 0.04);
  x.stroke();
  // facet shading: the right face catches less light
  x.fillStyle = 'rgba(30,10,50,0.22)';
  x.beginPath();
  x.moveTo(c[0][0], c[0][1]);
  x.lineTo(c[1][0], c[1][1]);
  x.lineTo(c[1][0], c[1][1] + d);
  x.lineTo(c[0][0], c[0][1] + d);
  x.closePath();
  x.fill();
}

/** one earthen mass under all owned tiles: its top follows the tiles' lower edge, its bottom tapers to a point */
function drawUnderside(x: Ctx, owned: { x: number; y: number }[], s: number): void {
  const minX = Math.min(...owned.map((o) => o.x)) - s;
  const maxX = Math.max(...owned.map((o) => o.x)) + s;
  const n = 28;
  const top: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const px = minX + ((maxX - minX) * i) / n;
    let y = -Infinity;
    for (const o of owned) {
      const dx = Math.abs(px - o.x);
      if (dx > s) continue;
      // lower edge of the hex top (flat between ±s/2, sloping to the corners) plus the tile's thickness
      const e = dx <= s / 2 ? SQ3 / 2 : (SQ3 / 2) * (1 - (dx - s / 2) / (s / 2));
      y = Math.max(y, o.y + e * s * SQ + s * THICK);
    }
    top.push([px, y === -Infinity ? NaN : y]);
  }
  for (let i = 0; i <= n; i++) if (Number.isNaN(top[i][1])) top[i][1] = top[Math.max(0, i - 1)][1] || top[Math.min(n, i + 1)][1];
  // a smoothed copy for the strata, so they don't zigzag with the tile edges
  let smooth = top.map((t) => t[1]);
  for (let pass = 0; pass < 4; pass++) smooth = smooth.map((v, i) => (smooth[Math.max(0, i - 1)] + v * 2 + smooth[Math.min(n, i + 1)]) / 4);
  const mid = (minX + maxX) / 2;
  const half = (maxX - minX) / 2;
  const deep = s * (0.9 + 0.4 * Math.min(4, half / s));
  const rnd = rand(owned.length * 131 + Math.round(half));
  const bot: [number, number][] = top.map(([px, py], i) => {
    const u = (px - mid) / half;
    const k = Math.max(0, 1 - u * u) ** 0.8;
    const jag = i % 2 ? rnd() * 0.18 : -rnd() * 0.1;
    return [px + (mid - px) * 0.12 * k, py + s * 0.25 + deep * k * (1 + jag)];
  });
  const p = new Path2D();
  p.moveTo(top[0][0], top[0][1] - s * 0.3);
  for (const [px, py] of top) p.lineTo(px, py - s * 0.3);
  for (let i = bot.length - 1; i >= 0; i--) p.lineTo(bot[i][0], bot[i][1]);
  p.closePath();
  const yTop = Math.min(...top.map((t) => t[1]));
  const yBot = Math.max(...bot.map((b) => b[1]));
  const g = x.createLinearGradient(0, yTop, 0, yBot);
  g.addColorStop(0, '#9a6650');
  g.addColorStop(0.3, '#6e3e4e');
  g.addColorStop(0.75, '#3a2244');
  g.addColorStop(1, '#22163a');
  x.fillStyle = g;
  x.fill(p);
  x.save();
  x.clip(p);
  // rock strata and a warm sunset rim on the left
  x.lineCap = 'round';
  for (let j = 1; j < 6; j++) {
    x.strokeStyle = j % 2 ? 'rgba(255,190,150,0.13)' : 'rgba(20,0,30,0.2)';
    x.lineWidth = s * (0.05 + rnd() * 0.05);
    x.beginPath();
    top.forEach(([px], i) => {
      const py = smooth[i];
      const yy = py + (bot[i][1] - py) * (j / 6) + Math.sin(i * 0.9 + j) * s * 0.06;
      if (i) x.lineTo(px, yy);
      else x.moveTo(px, yy);
    });
    x.stroke();
  }
  const rim = x.createLinearGradient(minX, 0, mid, 0);
  rim.addColorStop(0, 'rgba(255,170,120,0.45)');
  rim.addColorStop(1, 'rgba(255,170,120,0)');
  x.fillStyle = rim;
  x.fillRect(minX, yTop, half, yBot - yTop);
  const shade = x.createLinearGradient(mid, 0, maxX, 0);
  shade.addColorStop(0, 'rgba(40,20,90,0)');
  shade.addColorStop(1, 'rgba(40,20,90,0.4)');
  x.fillStyle = shade;
  x.fillRect(mid, yTop, half, yBot - yTop);
  // crystals studded in the rock
  for (let k = 0; k < Math.max(2, owned.length / 3); k++) {
    const i = 2 + Math.floor(rnd() * (n - 4));
    const cx = top[i][0], cy = top[i][1] + (bot[i][1] - top[i][1]) * (0.3 + rnd() * 0.4);
    const el = ELEMENT_COLORS[(['tide', 'ember', 'moss', 'frost', 'spark'] as const)[Math.floor(rnd() * 5)]];
    x.shadowColor = rgba(el.glow, 1);
    x.shadowBlur = s * 0.4;
    x.fillStyle = el.light;
    const r = s * (0.08 + rnd() * 0.06);
    x.beginPath();
    x.moveTo(cx, cy - r * 1.8);
    x.lineTo(cx + r, cy);
    x.lineTo(cx, cy + r * 1.1);
    x.lineTo(cx - r, cy);
    x.closePath();
    x.fill();
    x.shadowBlur = 0;
  }
  x.restore();
  // hanging roots and vines
  for (let k = 0; k < Math.max(3, owned.length / 2); k++) {
    const i = 1 + Math.floor(rnd() * (n - 2));
    const sx = top[i][0], sy = top[i][1] + (bot[i][1] - top[i][1]) * (0.2 + rnd() * 0.3);
    const len = (bot[i][1] - sy) * (0.7 + rnd() * 0.7);
    x.strokeStyle = rnd() < 0.55 ? '#5d9a52' : '#8a5e4a';
    x.lineWidth = Math.max(1, s * 0.04);
    x.beginPath();
    x.moveTo(sx, sy);
    x.bezierCurveTo(sx + s * 0.2, sy + len * 0.4, sx - s * 0.2, sy + len * 0.7, sx + s * 0.05, sy + len);
    x.stroke();
    if (rnd() < 0.5) {
      x.fillStyle = '#7fc46a';
      x.beginPath();
      x.ellipse(sx + s * 0.05, sy + len * 0.6, s * 0.06, s * 0.035, 0.6, 0, T * 2);
      x.fill();
    }
  }
}

const islandCache = new Map<string, { c: HTMLCanvasElement | OffscreenCanvas; x: number; y: number; w: number; h: number }>();

function scaleOf(ctx: Ctx): number {
  const m = typeof ctx.getTransform === 'function' ? ctx.getTransform() : null;
  const s = m ? Math.hypot(m.a, m.b) : 0;
  return s > 0 ? s : 1;
}

function islandSprite(tiles: Tile[], L: IslandLayout, dpr: number) {
  const key = `${tiles.map((t) => `${t.q},${t.r}${t.biome[0]}${t.owned ? 1 : 0}`).join(';')}|${L.size.toFixed(2)}|${L.ox.toFixed(1)}|${L.oy.toFixed(1)}|${dpr}`;
  let hit = islandCache.get(key);
  if (hit) return hit;
  const s = L.size;
  const pad = s * 0.5;
  const bx = L.bounds.x0 - pad, by = L.bounds.y0 - pad;
  const bw = L.bounds.x1 - L.bounds.x0 + pad * 2, bh = L.bounds.y1 - L.bounds.y0 + pad * 2;
  const c = makeCanvas(Math.ceil(bw * dpr), Math.ceil(bh * dpr));
  const x = c.getContext('2d') as Ctx;
  x.setTransform(dpr, 0, 0, dpr, -bx * dpr, -by * dpr);
  const owned = tiles.map((t, i) => ({ t, i, ...L.centres[i] })).filter((o) => o.t.owned);
  owned.sort((a, b) => a.y - b.y || a.x - b.x);
  // ghost outlines for tiles you could buy next
  const ownedAt = new Set(owned.map((o) => `${o.t.q},${o.t.r}`));
  const nb = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
  x.setLineDash([s * 0.12, s * 0.1]);
  tiles.forEach((t, i) => {
    if (t.owned || !nb.some(([dq, dr]) => ownedAt.has(`${t.q + dq},${t.r + dr}`))) return;
    const { x: cx, y: cy } = L.centres[i];
    const p = hexPath(cx, cy, s * 0.9, 0.22);
    x.fillStyle = 'rgba(220,210,255,0.08)';
    x.fill(p);
    x.strokeStyle = 'rgba(235,225,255,0.45)';
    x.lineWidth = Math.max(1, s * 0.04);
    x.stroke(p);
  });
  x.setLineDash([]);
  if (owned.length) drawUnderside(x, owned, s);
  for (const o of owned) {
    drawTileSide(x, o.t, o.x, o.y, s);
    drawTileTop(x, o.t, o.x, o.y, s, o.t.q * 73 + o.t.r * 151 + 7);
  }
  hit = { c, x: bx, y: by, w: bw, h: bh };
  islandCache.set(key, hit);
  if (islandCache.size > 8) islandCache.delete(islandCache.keys().next().value as string);
  return hit;
}

// ---------------------------------------------------------------- sky

const skyCache = new Map<string, HTMLCanvasElement | OffscreenCanvas>();

function skySprite(w: number, h: number, dpr: number) {
  const key = `${w}x${h}@${dpr}`;
  let c = skyCache.get(key);
  if (c) return c;
  c = makeCanvas(Math.ceil(w * dpr), Math.ceil(h * dpr));
  const x = c.getContext('2d') as Ctx;
  x.scale(dpr, dpr);
  const hz = h * 0.7;
  const g = x.createLinearGradient(0, 0, 0, hz);
  g.addColorStop(0, '#171a44');
  g.addColorStop(0.35, '#3b2f6e');
  g.addColorStop(0.68, '#8c4f8c');
  g.addColorStop(0.88, '#e0808a');
  g.addColorStop(1, '#ffc48a');
  x.fillStyle = g;
  x.fillRect(0, 0, w, hz + 1);
  const sun = x.createRadialGradient(w * 0.22, hz, 0, w * 0.22, hz, w * 0.7);
  sun.addColorStop(0, 'rgba(255,230,170,0.85)');
  sun.addColorStop(0.15, 'rgba(255,190,140,0.45)');
  sun.addColorStop(1, 'rgba(255,150,140,0)');
  x.fillStyle = sun;
  x.fillRect(0, 0, w, hz);
  const rnd = rand(Math.round(w * 13 + h));
  for (let i = 0; i < 70; i++) {
    const sy = rnd() * hz * 0.6;
    x.fillStyle = `rgba(255,255,255,${(0.15 + rnd() * 0.6) * (1 - sy / (hz * 0.6))})`;
    x.beginPath();
    x.arc(rnd() * w, sy, 0.4 + rnd() * 0.9, 0, T * 2);
    x.fill();
  }
  const sea = x.createLinearGradient(0, hz, 0, h);
  sea.addColorStop(0, '#d98a8e');
  sea.addColorStop(0.08, '#7a5a8e');
  sea.addColorStop(0.5, '#3a3a72');
  sea.addColorStop(1, '#1d2150');
  x.fillStyle = sea;
  x.fillRect(0, hz, w, h - hz);
  // the sun's path on the water
  for (let i = 0; i < 40; i++) {
    const f = i / 40;
    const y = hz + 2 + f * f * (h - hz);
    const ww = (6 + f * 60) * (0.3 + rnd() * 0.9);
    x.fillStyle = `rgba(255,214,170,${0.5 * (1 - f) * (0.4 + rnd() * 0.6)})`;
    x.fillRect(w * 0.22 - ww / 2 + (rnd() - 0.5) * (10 + f * 70), y, ww, 1 + f * 1.5);
  }
  skyCache.set(key, c);
  if (skyCache.size > 4) skyCache.delete(skyCache.keys().next().value as string);
  return c;
}

const cloudCache = new Map<number, HTMLCanvasElement | OffscreenCanvas>();
function cloudSprite(i: number) {
  let c = cloudCache.get(i);
  if (c) return c;
  c = makeCanvas(240, 90);
  const x = c.getContext('2d') as Ctx;
  const rnd = rand(i * 31 + 9);
  const puffs: [number, number, number][] = [];
  for (let k = 0; k < 7; k++) puffs.push([40 + k * 26 + rnd() * 10, 58 - Math.sin((k / 6) * T) * 22 - rnd() * 8, 16 + Math.sin((k / 6) * T) * 14 + rnd() * 6]);
  for (const [px, py, r] of puffs) {
    const g = x.createLinearGradient(0, py - r, 0, py + r);
    g.addColorStop(0, 'rgba(255,214,226,0.95)');
    g.addColorStop(0.6, 'rgba(220,160,200,0.9)');
    g.addColorStop(1, 'rgba(150,110,170,0.85)');
    x.fillStyle = g;
    x.beginPath();
    x.arc(px, py, r, 0, T * 2);
    x.fill();
  }
  x.fillStyle = 'rgba(150,110,170,0.85)';
  x.fillRect(40, 62, 170, 12);
  cloudCache.set(i, c);
  return c;
}

let rockSpr: HTMLCanvasElement | OffscreenCanvas | null = null;
function rockSprite() {
  if (rockSpr) return rockSpr;
  rockSpr = makeCanvas(80, 80);
  const x = rockSpr.getContext('2d') as Ctx;
  const g = x.createLinearGradient(0, 20, 0, 75);
  g.addColorStop(0, '#8a5a4a');
  g.addColorStop(1, '#2a1a36');
  x.fillStyle = g;
  x.beginPath();
  x.moveTo(10, 30);
  x.quadraticCurveTo(20, 60, 42, 76);
  x.quadraticCurveTo(62, 55, 70, 30);
  x.closePath();
  x.fill();
  x.fillStyle = '#8cc072';
  x.beginPath();
  x.ellipse(40, 30, 31, 11, 0, 0, T * 2);
  x.fill();
  x.fillStyle = '#c4e294';
  x.beginPath();
  x.ellipse(36, 27, 22, 6, 0, 0, T * 2);
  x.fill();
  return rockSpr;
}

/** the static dusk sky and sea as a canvas, for a page that shows it behind a transparent board (then pass sky: false) */
export function islandBackdrop(w: number, h: number, dpr = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1): HTMLCanvasElement | OffscreenCanvas {
  return skySprite(w, h, Math.min(3, dpr));
}

/** sky, sea, clouds and the island with its tile effects, over the whole w×h canvas */
export function drawIsland(ctx: Ctx, tiles: Tile[], L: IslandLayout, t: number, w: number, h: number, opts: { sky?: boolean } = {}): void {
  const dpr = Math.min(3, scaleOf(ctx));
  if (opts.sky !== false) ctx.drawImage(skySprite(w, h, dpr), 0, 0, w, h);
  const hz = h * 0.7;
  // slow clouds: far ones near the horizon, nearer ones larger and faster
  for (let i = 0; i < 5; i++) {
    const far = i < 3;
    const cw = (far ? 150 : 220) * (0.8 + (i % 2) * 0.3);
    const ch = cw * 0.375;
    const speed = far ? 3 + i : 6 + i;
    const span = w + cw;
    const cx = (((i * 0.37 * span + t * speed) % span) + span) % span - cw;
    const cy = far ? hz - ch * 0.75 - i * 10 : i === 3 ? h * 0.12 : hz + 8;
    ctx.globalAlpha = far ? 0.7 : 0.55;
    ctx.drawImage(cloudSprite(i % 3), cx, cy, cw, ch);
  }
  ctx.globalAlpha = 1;
  // sea glints
  ctx.fillStyle = 'rgba(255,225,190,0.7)';
  for (let i = 0; i < 10; i++) {
    const a = Math.sin(t * 1.7 + i * 2.3);
    if (a < 0.6) continue;
    const gx = ((i * 0.618) % 1) * w;
    const gy = hz + 6 + ((i * 0.37) % 1) * (h - hz - 10);
    ctx.globalAlpha = (a - 0.6) * 2.5;
    ctx.fillRect(gx, gy, 6, 1);
  }
  ctx.globalAlpha = 1;
  // little floating islets bob beside the island
  const b = L.bounds;
  const rs = L.size * 1.1;
  for (const [fx, fy, k, ph] of [[-0.06, 0.55, 0.8, 0], [1.04, 0.42, 0.6, 2], [0.98, 0.92, 0.45, 4]] as const) {
    const rx = b.x0 + (b.x1 - b.x0) * fx;
    const ry = b.y0 + (b.y1 - b.y0) * fy + Math.sin(t * 0.9 + ph) * 3;
    ctx.drawImage(rockSprite(), rx - (rs * k), ry - rs * k * 0.5, rs * k * 2, rs * k * 2);
  }
  const spr = islandSprite(tiles, L, dpr);
  ctx.drawImage(spr.c, spr.x, spr.y, spr.w, spr.h);
  drawTileFx(ctx, tiles, L, t);
}

function drawTileFx(ctx: Ctx, tiles: Tile[], L: IslandLayout, t: number): void {
  const s = L.size;
  for (let i = 0; i < tiles.length; i++) {
    const tl = tiles[i];
    if (!tl.owned) continue;
    const { x, y } = L.centres[i];
    const ph = (((tl.q * 1.7 + tl.r * 2.9) % 6.28) + 6.28) % 6.28;
    if (tl.biome === 'tide') {
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = Math.max(0.8, s * 0.03);
      for (let k = 0; k < 2; k++) {
        const f = (t * 0.4 + k * 0.5 + ph) % 1;
        ctx.globalAlpha = (1 - f) * 0.8;
        ctx.beginPath();
        ctx.ellipse(x + s * 0.18 * (k ? -1 : 1), y + s * 0.08 * (k ? 1 : -1), s * (0.05 + f * 0.3), s * (0.05 + f * 0.3) * SQ, 0, 0, T * 2);
        ctx.stroke();
      }
    } else if (tl.biome === 'ember') {
      ctx.fillStyle = '#ffb04a';
      for (let k = 0; k < 3; k++) {
        const f = (t * 0.45 + k / 3 + ph) % 1;
        ctx.globalAlpha = Math.sin(f * T) * 0.95;
        const ex = x + Math.sin(k * 2.1 + ph) * s * 0.45 + Math.sin(t * 2 + k) * s * 0.06;
        const ey = y + s * 0.2 * SQ - f * s * 1.2;
        const r = Math.max(0.8, s * 0.035 * (1 - f * 0.5));
        ctx.fillRect(ex - r, ey - r, r * 2, r * 2);
      }
    } else if (tl.biome === 'frost' || tl.biome === 'spark') {
      const sp = sparkSprite(tl.biome);
      for (let k = 0; k < 2; k++) {
        const f = (t * 0.5 + k * 0.5 + ph * 0.3) % 1;
        const a = Math.sin(f * T);
        const r = s * 0.16 * a;
        if (r < 0.5) continue;
        const j = Math.floor(t * 0.5 + k * 0.5 + ph * 0.3) * 3 + k;
        const sx = x + Math.sin(j * 4.7 + ph) * s * 0.5;
        const sy = y + Math.cos(j * 3.1 + ph) * s * 0.4 * SQ - s * 0.08;
        ctx.globalAlpha = a;
        ctx.drawImage(sp, sx - r, sy - r, r * 2, r * 2);
      }
    } else if (tl.biome === 'moss') {
      // a firefly wandering at dusk
      const fx = x + Math.sin(t * 0.7 + ph) * s * 0.5;
      const fy = y - s * 0.3 + Math.sin(t * 1.1 + ph * 2) * s * 0.18;
      const a = 0.5 + 0.5 * Math.sin(t * 3 + ph);
      ctx.globalAlpha = a;
      ctx.drawImage(sparkSprite('moss'), fx - s * 0.12, fy - s * 0.12, s * 0.24, s * 0.24);
    }
  }
  ctx.globalAlpha = 1;
}

/** a pulsing highlight on one tile's top, for drop targets */
export function drawTileGlow(ctx: Ctx, L: IslandLayout, i: number, color: string, t: number): void {
  const c = L.centres[i];
  if (!c) return;
  const a = 0.55 + 0.35 * Math.sin(t * 5);
  ctx.save();
  const p = hexPath(c.x, c.y, L.size * 0.92, 0.22);
  ctx.globalAlpha = a * 0.35;
  ctx.fillStyle = color;
  ctx.fill(p);
  ctx.globalAlpha = a;
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, L.size * 0.08);
  ctx.shadowColor = color;
  ctx.shadowBlur = L.size * 0.4;
  ctx.stroke(p);
  ctx.restore();
}
