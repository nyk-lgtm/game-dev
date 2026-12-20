import { makeStore } from '../shared/storage';
import { toast } from '../shared/debug';
import * as C from './core';
import type { Creature, Element, Family, GameEvent, Genome, Rarity, State } from './core';
import { creatureLore, islandName, regionName, rootMeanings, speciesLore, speciesName } from './core/names';
import * as X from './core/expedition';
import {
  ELEMENT_COLORS,
  RARITY_STYLE,
  creaturePortrait,
  drawCreature,
  drawEgg,
  drawHatchBurst,
  drawIsland,
  drawTileGlow,
  eggPortrait,
  makeIslandLayout,
  type IslandLayout,
} from './render';
import { drawName, nameScriptWidth } from './render/script';

export const store = makeStore('menagerie.');

interface Extras {
  exp: number;
  tiers: Partial<Record<Element, number>>;
  auto: { at: number; region: Element; loot: X.Loot }[];
}
interface Float {
  x: number;
  y: number;
  text: string;
  color: string;
  t0: number;
}
interface Drag {
  id: number;
  x: number;
  y: number;
  sx: number;
  sy: number;
  moved: boolean;
  from: 'island' | 'pen';
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V'];
const INFUSE = 30;
const AUTO_SECS = 1800;
const ELEMENTS = C.ELEMENTS;

export function fmt(n: number): string {
  if (n < 1000) return n < 10 && n % 1 ? n.toFixed(1) : Math.floor(n).toString();
  const units = ['K', 'M', 'B', 'T', 'Qa', 'Qi'];
  let u = -1;
  while (n >= 1000 && u < units.length - 1) {
    n /= 1000;
    u++;
  }
  return (n < 100 ? n.toFixed(1) : Math.floor(n).toString()) + units[u];
}

const cap = (w: string) => w[0].toUpperCase() + w.slice(1);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 || w.endsWith('s') ? '' : 's'}`;

function away(secs: number): string {
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}m`;
}

const portraits = new Map<string, string>();
/** a data URL of a creature or egg portrait, cached for DOM use */
function portrait(g: Genome, px: number, egg = false): string {
  const key = `${egg ? 'e' : 'c'}${px}:${C.encodeGenome(g)}`;
  let url = portraits.get(key);
  if (!url) {
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    url = (egg ? eggPortrait(g, px * dpr) : creaturePortrait(g, px * dpr)).toDataURL();
    portraits.set(key, url);
  }
  return url;
}

function rarityBadge(r: Rarity): string {
  return `<span class="badge r-${r}">${RARITY_STYLE[r]?.label ?? r}</span>`;
}

function genesHtml(g: Genome): string {
  if (!g.genes.length) return '<div class="genes"><span class="gene">no genes</span></div>';
  return `<div class="genes">${g.genes.map((x) => `<span class="gene">${cap(x.trait)}<i>${ROMAN[x.tier]}</i></span>`).join('')}</div>`;
}

const stars = (n: number) => (n ? `<span class="stars">${'★'.repeat(n)}${'☆'.repeat(C.MAX_STARS - n)}</span>` : '');

export class Game {
  s!: State;
  x: Extras = { exp: 0, tiers: {}, auto: [] };
  canvas = $<HTMLCanvasElement>('board');
  ctx = this.canvas.getContext('2d')!;
  w = 0;
  h = 0;
  dpr = 1;
  layout!: IslandLayout;
  last = performance.now();
  clock = 0;
  floats: Float[] = [];
  pos = new Map<number, { x: number; y: number }>();
  pokes = new Map<number, number>();
  drag: Drag | null = null;
  selected: number | null = null;
  reveals: { id: number; genome: Genome; newSpecies: boolean; spliced: boolean }[] = [];
  spliced = new Set<number>();
  splA: number | null = null;
  splB: number | null = null;
  run: X.Expedition | null = null;
  team: number[] = [];
  region: Element = 'moss';
  lastOutcome: X.StopLog | null = null;
  sheetKind = '';
  hudAt = 0;
  bloomShown = -1;
  popAt = new Map<number, number>();
  saveAt = 0;
  shownTiles = 0;

  constructor() {
    addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => document.hidden && this.save());
    addEventListener('pagehide', () => this.save());
    this.canvas.addEventListener('pointerdown', (e) => this.down(e));
    addEventListener('pointermove', (e) => this.move(e));
    addEventListener('pointerup', (e) => this.up(e));
    addEventListener('pointercancel', () => (this.drag = null));
    $('scrim').onclick = () => this.closeSheet();
    $('sheetX').onclick = () => this.closeSheet();
    $('eggsBtn').onclick = () => this.openEggs();
    $('spliceBtn').onclick = () => this.openSplicer();
    $('bookBtn').onclick = () => this.openBook();
    $('expBtn').onclick = () => this.openExpedition();
    $('nestPill').onclick = () => {
      if (C.nestEggs(this.s).length) this.act(C.collectNest(this.s));
      else toast('Nesters lay eggs here while they sit on a tile');
    };
  }

  // ---------------------------------------------------------------- lifecycle

  start(s: State, x?: Extras, awaySecs = 0) {
    this.s = s;
    if (x) this.x = x;
    $('islandName').textContent = islandName(s.seed);
    this.resize();
    if (awaySecs > 0) this.catchUp(awaySecs);
    this.save();
    requestAnimationFrame((t) => this.frame(t));
  }

  save() {
    if (!this.s) return;
    store.save('save', { state: C.serialize(this.s), at: Date.now(), x: this.x });
    store.save('card', { species: Object.keys(this.s.bestiary).length, creatures: this.s.creatures.length, island: islandName(this.s.seed) });
  }

  /** advances the island by time spent away and shows what happened */
  catchUp(secs: number) {
    const before = { bloom: this.s.bloom, n: this.s.creatures.length, species: Object.keys(this.s.bestiary).length };
    const ev = C.advance(this.s, secs);
    this.deliverAuto();
    if (secs < 60) {
      this.handle(ev, true);
      return;
    }
    const hatched = ev.filter((e) => e.k === 'hatch').length;
    const fresh = ev.filter((e): e is Extract<GameEvent, { k: 'hatch' }> => e.k === 'hatch' && e.newSpecies);
    const nest = C.nestEggs(this.s).length;
    const names = fresh.map((e) => {
      const c = C.creatureById(this.s, e.creature);
      return c ? speciesName(this.s.seed, c.genome).word : '';
    });
    this.openSheet(
      'away',
      `<h2>While you were away</h2><p class="sub">${away(secs)} on ${islandName(this.s.seed)}</p>
      <div class="odds">
        <div><b class="cost">${fmt(this.s.bloom - before.bloom)}</b> Bloom gathered</div>
        ${hatched ? `<div><b>${hatched}</b> ${hatched === 1 ? 'egg' : 'eggs'} hatched${names.length ? `: new species <b>${names.join(', ')}</b>` : ''}</div>` : ''}
        ${nest ? `<div><b>${nest}</b> ${nest === 1 ? 'egg waits' : 'eggs wait'} in the nest</div>` : ''}
      </div>
      <button id="awayOk" class="big">Lovely</button>`,
      () => ($('awayOk').onclick = () => this.closeSheet()),
    );
  }

  resize() {
    this.dpr = Math.min(3, window.devicePixelRatio || 1);
    const r = this.canvas.getBoundingClientRect();
    this.w = r.width;
    this.h = r.height;
    this.canvas.width = Math.round(r.width * this.dpr);
    this.canvas.height = Math.round(r.height * this.dpr);
    this.relayout();
  }

  relayout() {
    const tiles = this.s.tiles;
    const shown = new Set([...tiles.keys()].filter((i) => tiles[i].owned).concat(C.buyable(this.s)));
    const sub = [...shown];
    const L = makeIslandLayout(
      sub.map((i) => tiles[i]),
      this.w,
      this.h,
      108,
      this.h - 190,
    );
    const SQ3 = Math.sqrt(3);
    const centres = tiles.map((t) => ({ x: L.ox + 1.5 * t.q * L.size, y: L.oy + SQ3 * (t.r + t.q / 2) * L.size * L.sq }));
    this.layout = { ...L, centres, pick: (x, y) => { const i = L.pick(x, y); return i === null ? null : sub[i]; } };
    this.shownTiles = shown.size;
  }

  frame(now: number) {
    const dt = Math.max(0, (now - this.last) / 1000);
    this.last = now;
    this.clock += Math.min(dt, 0.1);
    if (dt > 60) this.catchUp(dt);
    else {
      this.handle(C.advance(this.s, dt));
      this.deliverAuto();
    }
    if (this.s.tiles.filter((t) => t.owned).length + C.buyable(this.s).length !== this.shownTiles) this.relayout();
    this.draw();
    if (now - this.hudAt > 200) {
      this.hud();
      this.hudAt = now;
    }
    if (now - this.saveAt > 5000) {
      this.save();
      this.saveAt = now;
    }
    requestAnimationFrame((t) => this.frame(t));
  }

  // ---------------------------------------------------------------- events

  handle(ev: GameEvent[], quiet = false) {
    let penChanged = false;
    for (const e of ev) {
      if (e.k === 'hatch') {
        const c = C.creatureById(this.s, e.creature);
        if (!c) continue;
        penChanged = true;
        const spliced = this.spliced.delete(c.id);
        if (!quiet && (e.newSpecies || spliced)) this.reveals.push({ id: c.id, genome: c.genome, newSpecies: e.newSpecies, spliced });
        else if (!quiet) this.float(c, 'hatched!', '#ffe9c9');
        this.pokes.set(c.id, this.clock);
      } else if (e.k === 'star' && !quiet) {
        const entry = this.s.bestiary[e.key];
        if (entry) toast(`${speciesName(this.s.seed, entry.genome).word}: ${'★'.repeat(e.stars)} (+${e.stars * 10}% Bloom)`);
      } else if (e.k === 'milestone' && !quiet) {
        toast(`${cap(e.family)}s ×2 Bloom: ${e.count} on the island!`);
      } else if (e.k === 'nest') {
        $('eggsBtn').querySelector('.dot')!.classList.remove('hidden');
      }
    }
    if (penChanged) this.renderPen();
    if (this.reveals.length && $('reveal').classList.contains('hidden') && !this.drag && !this.sheetKind) this.showReveal();
  }

  deliverAuto() {
    const due = this.x.auto.filter((a) => a.at <= this.s.t);
    if (!due.length) return;
    this.x.auto = this.x.auto.filter((a) => a.at > this.s.t);
    for (const a of due) {
      this.bank(a.loot);
      toast(`The team is back from ${regionName(this.s.seed, a.region)}: +${a.loot.essence} Essence${a.loot.eggs.length ? ', an egg' : ''}`);
    }
  }

  float(c: Creature, text: string, color: string) {
    const p = this.pos.get(c.id);
    if (p) this.floats.push({ x: p.x, y: p.y - this.layout.size * 0.8, text, color, t0: this.clock });
  }

  // ---------------------------------------------------------------- hud

  hud() {
    const s = this.s;
    const bloom = Math.floor(s.bloom);
    if (bloom !== this.bloomShown) {
      $('bloom').textContent = fmt(s.bloom);
      this.bloomShown = bloom;
    }
    $('rate').textContent = `${fmt(C.bloomRate(s))} / s`;
    $('essence').textContent = fmt(s.essence);
    $('essencePill').classList.toggle('hidden', s.essence <= 0 && this.x.exp === 0);
    const pips = $('chargePips');
    pips.innerHTML = Array.from({ length: C.CHARGE_MAX }, (_, i) => `<b class="${i < s.charge ? 'on' : ''}"></b>`).join('');
    $('bookCount').textContent = String(Object.keys(s.bestiary).length || '');
    const nest = C.nestEggs(s).length;
    $('nest').textContent = `${nest}/${C.nestCap(s)}`;
    $('nestPill').classList.toggle('full', nest >= C.nestCap(s));
    $('nestPill').classList.toggle('hidden', !s.creatures.some((c) => C.layEvery(c.genome) > 0) && !nest);
    $('eggsBtn').querySelector('.dot')!.classList.toggle('hidden', !(nest > 0 || s.bloom >= C.eggCost(s)));
    $('spliceBtn').classList.toggle('locked', s.creatures.length < 2);
    $('expBtn').classList.toggle('locked', s.creatures.length < 3);
    this.hint();
    if (this.sheetKind === 'eggs') this.refreshCosts();
  }

  hint() {
    const s = this.s;
    let text = '';
    const hatching = s.eggs.some((e) => !C.inNest(e));
    if (!s.creatures.length && hatching) text = 'Your first egg is hatching…';
    else if (C.penned(s).length && C.freeTiles(s).length && s.splices === 0) text = 'Drag a creature from the pen onto a tile';
    else if (s.creatures.length + s.eggs.filter((e) => !C.inNest(e)).length < 2)
      text = s.bloom >= C.eggCost(s) ? 'Tap Eggs and hatch a second creature' : `Gathering Bloom… a second egg costs ${C.eggCost(s)}`;
    else if (s.splices === 0 && s.creatures.length >= 2) text = 'Open Splice: the charge is full, so a mutation is certain';
    else if (s.splices > 0 && this.x.exp === 0 && s.creatures.length >= 3 && s.t < 1200) text = 'Send a team on an Expedition to meet new families';
    const el = $('hint');
    if (this.sheetKind || !text || !$('reveal').classList.contains('hidden')) el.classList.add('hidden');
    else {
      if (el.textContent !== text) el.textContent = text;
      el.classList.remove('hidden');
    }
  }

  renderPen() {
    const list = $('penList');
    const pen = C.penned(this.s);
    list.innerHTML = pen
      .map(
        (c) => `<div class="pen-card${this.selected === c.id ? ' sel' : ''}" data-id="${c.id}">
          <i class="rar" style="background:${RARITY_STYLE[C.rarityOf(c.genome)]?.color ?? '#fff'}"></i>
          <img src="${portrait(c.genome, 58)}" alt=""></div>`,
      )
      .join('');
    list.querySelectorAll<HTMLElement>('.pen-card').forEach((el) => {
      el.onpointerdown = (e) => {
        const id = Number(el.dataset.id);
        this.drag = { id, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: false, from: 'pen' };
      };
    });
  }

  // ---------------------------------------------------------------- input

  local(e: PointerEvent) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  creatureAt(x: number, y: number): Creature | null {
    let best: Creature | null = null;
    let bd = Infinity;
    const R = this.layout.size * 0.9;
    for (const c of this.s.creatures) {
      const p = this.pos.get(c.id);
      if (!p || c.tile === null) continue;
      const d = Math.hypot(x - p.x, y - (p.y - R * 0.6));
      if (d < R && d < bd) [best, bd] = [c, d];
    }
    return best;
  }

  down(e: PointerEvent) {
    if (this.sheetKind) return;
    const p = this.local(e);
    const c = this.creatureAt(p.x, p.y);
    if (c) this.drag = { id: c.id, x: p.x, y: p.y, sx: p.x, sy: p.y, moved: false, from: 'island' };
    else this.drag = { id: -1, x: p.x, y: p.y, sx: p.x, sy: p.y, moved: false, from: 'island' };
  }

  move(e: PointerEvent) {
    const d = this.drag;
    if (!d) return;
    const p = d.from === 'pen' ? { x: e.clientX, y: e.clientY } : this.local(e);
    d.x = p.x;
    d.y = p.y;
    if (!d.moved && Math.hypot(d.x - d.sx, d.y - d.sy) > 9 && d.id >= 0) d.moved = true;
  }

  up(e: PointerEvent) {
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    const p = d.from === 'pen' ? { x: e.clientX, y: e.clientY } : this.local(e);
    if (d.moved) {
      const tile = this.layout.pick(p.x, p.y);
      const penTop = $('pen').getBoundingClientRect().top - 10;
      if (tile !== null && this.s.tiles[tile].owned) this.act(C.place(this.s, d.id, tile), () => this.pokes.set(d.id, this.clock));
      else if (p.y > penTop && d.from === 'island') this.act(C.place(this.s, d.id, null));
      this.renderPen();
      if (this.reveals.length) this.showReveal();
      return;
    }
    if (d.from === 'pen') {
      if (this.selected === d.id) this.openDetail(d.id);
      else this.selected = d.id;
      this.renderPen();
      return;
    }
    if (d.id >= 0) {
      this.pokes.set(d.id, this.clock);
      this.openDetail(d.id);
      return;
    }
    const tile = this.layout.pick(p.x, p.y);
    if (tile === null) {
      this.selected = null;
      this.renderPen();
      return;
    }
    const t = this.s.tiles[tile];
    if (!t.owned) {
      if (C.buyable(this.s).includes(tile)) this.openBuyTile(tile);
      return;
    }
    if (this.selected !== null && !C.occupant(this.s, tile)) {
      const id = this.selected;
      this.selected = null;
      this.act(C.place(this.s, id, tile), () => this.pokes.set(id, this.clock));
      this.renderPen();
    }
  }

  act(r: C.ActionResult, ok?: () => void): boolean {
    if (!r.ok) {
      toast(r.error);
      return false;
    }
    this.handle(r.events);
    ok?.();
    this.save();
    return true;
  }

  // ---------------------------------------------------------------- drawing

  draw() {
    const { ctx, s, layout } = this;
    const t = this.clock;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    drawIsland(ctx, s.tiles, layout, t, this.w, this.h);

    const dragging = this.drag?.moved ? C.creatureById(s, this.drag.id) : null;
    const showFor = dragging ?? (this.selected !== null ? C.creatureById(s, this.selected) : null);
    if (showFor) {
      s.tiles.forEach((tile, i) => {
        if (!tile.owned) return;
        const f = C.biomeFactor(showFor.genome.element, tile.biome);
        drawTileGlow(ctx, layout, i, f > 1 ? 'rgba(126,240,200,0.8)' : f < 1 ? 'rgba(255,120,140,0.7)' : 'rgba(255,255,255,0.45)', t);
      });
    } else {
      for (const i of C.buyable(s)) if (s.bloom >= C.tileCost(s)) drawTileGlow(ctx, layout, i, 'rgba(255,211,110,0.35)', t);
    }

    this.drawEggs();

    const size = layout.size * 1.05;
    const placed = s.creatures.filter((c) => c.tile !== null && c !== dragging);
    for (const c of placed) {
      const ctr = layout.centres[c.tile!];
      const wob = Math.sin(t * 0.4 + c.id * 1.7) * size * 0.1;
      const target = { x: ctr.x + wob, y: ctr.y + size * 0.28 };
      const p = this.pos.get(c.id) ?? { ...target };
      p.x += (target.x - p.x) * 0.15;
      p.y += (target.y - p.y) * 0.15;
      this.pos.set(c.id, p);
    }
    placed.sort((a, b) => this.pos.get(a.id)!.y - this.pos.get(b.id)!.y);
    for (const c of placed) {
      const p = this.pos.get(c.id)!;
      const pk = this.pokes.get(c.id);
      const facing = Math.cos(t * 0.4 + c.id * 1.7) > 0 ? 1 : -1;
      drawCreature(ctx, c.genome, p.x, p.y, size, t, {
        facing,
        poke: pk !== undefined ? t - pk : undefined,
        dpr: this.dpr,
        seedId: c.id,
        rarity: C.rarityOf(c.genome),
      });
      this.bloomPop(c, p, t);
    }
    if (dragging && this.drag) {
      drawCreature(ctx, dragging.genome, this.drag.x, this.drag.y + size * 0.4, size * 1.15, t, { happy: true, dpr: this.dpr, seedId: dragging.id, rarity: C.rarityOf(dragging.genome) });
      this.pos.set(dragging.id, { x: this.drag.x, y: this.drag.y + size * 0.4 });
    }

    ctx.textAlign = 'center';
    ctx.font = '800 15px ui-rounded, system-ui, sans-serif';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(30, 16, 48, 0.75)';
    this.floats = this.floats.filter((f) => t - f.t0 < 1.4);
    for (const f of this.floats) {
      const k = (t - f.t0) / 1.4;
      ctx.globalAlpha = 1 - k * k;
      ctx.fillStyle = f.color;
      ctx.strokeText(f.text, f.x, f.y - k * 30);
      ctx.fillText(f.text, f.x, f.y - k * 30);
    }
    ctx.globalAlpha = 1;
  }

  bloomPop(c: Creature, p: { x: number; y: number }, t: number) {
    const out = C.outputOf(this.s, c);
    if (out <= 0) return;
    const at = this.popAt.get(c.id) ?? t + (c.id % 7) * 0.4;
    if (t < at) {
      this.popAt.set(c.id, at);
      return;
    }
    this.popAt.set(c.id, t + 3);
    this.floats.push({ x: p.x, y: p.y - this.layout.size * 0.7, text: `+${fmt(out * 3)}`, color: '#ffc4d4', t0: t });
  }

  drawEggs() {
    const hatching = this.s.eggs.filter((e) => !C.inNest(e));
    if (!hatching.length) return;
    const L = this.layout;
    const size = L.size * 0.9;
    let front = 0;
    this.s.tiles.forEach((t, i) => t.owned && (front = Math.max(front, L.centres[i].y)));
    const b = L.bounds;
    const cx = (b.x0 + b.x1) / 2;
    hatching.forEach((e, i) => {
      const x = cx + (i - (hatching.length - 1) / 2) * size * 0.9;
      const y = front + L.size * L.sq * 0.95;
      const total = e.from === 'splice' ? C.TUNE.spliceHatch : C.TUNE.eggHatch;
      const crack = Math.min(1, Math.max(0, 1 - (e.hatchAt - this.s.t) / total));
      drawEgg(this.ctx, e.genome, x, y, size, this.clock + i, crack);
    });
  }

  // ---------------------------------------------------------------- sheets

  openSheet(kind: string, html: string, mount?: () => void) {
    this.sheetKind = kind;
    $('sheetBody').innerHTML = html;
    $('sheet').classList.remove('hidden');
    $('scrim').classList.remove('hidden');
    document.querySelectorAll('.dock-btn').forEach((b) => b.classList.remove('on'));
    mount?.();
    $('hint').classList.add('hidden');
  }

  closeSheet() {
    if (this.run && this.run.phase !== 'done' && this.sheetKind === 'exp') {
      toast('The expedition waits for you');
    }
    this.sheetKind = '';
    $('sheet').classList.add('hidden');
    $('scrim').classList.add('hidden');
    this.renderPen();
    if (this.reveals.length) this.showReveal();
  }

  // eggs + nest
  openEggs() {
    const s = this.s;
    const known = s.known;
    const nest = C.nestEggs(s);
    this.openSheet(
      'eggs',
      `<h2>Eggs</h2><p class="sub">Wild eggs of the families you have met. Each hatches in ${C.TUNE.eggHatch} seconds.</p>
      <div class="grid">${known
        .map((f) => {
          const g = C.wildGenome(C.rngFor(s.seed, 0x707276, C.FAMILIES.indexOf(f)), f);
          return `<button class="card" data-f="${f}"><img src="${portrait(g, 76, true)}" alt=""><div class="nm">${cap(f)}</div><div class="cost" data-cost></div></button>`;
        })
        .join('')}</div>
      <h2 style="margin-top:18px">Nest</h2>
      <p class="sub">Creatures with the Nester gene lay eggs here while you play or are away. ${nest.length}/${C.nestCap(s)} waiting.</p>
      <div class="row"><button id="collect" class="big" ${nest.length ? '' : 'disabled'}>Hatch ${plural(nest.length, 'nest egg')}</button></div>
      <div class="row" style="margin-top:10px"><button id="nestUp" class="ghost" style="flex:1">Bigger nest: <span class="cost" id="nestCost"></span></button></div>
      <p class="sub" style="margin-top:14px">Tap a glowing gold tile at the island's edge to grow the island.</p>`,
      () => {
        document.querySelectorAll<HTMLElement>('#sheetBody .card[data-f]').forEach((el) => {
          el.onclick = () => {
            const r = C.buyEgg(this.s, el.dataset.f as Family);
            if (this.act(r)) {
              this.closeSheet();
              toast('An egg is warming on the shore');
            }
          };
        });
        $('collect').onclick = () => {
          if (this.act(C.collectNest(this.s))) this.closeSheet();
        };
        $('nestUp').onclick = () => this.act(C.buyNest(this.s), () => this.openEggs());
        this.refreshCosts();
      },
    );
  }

  refreshCosts() {
    const cost = C.eggCost(this.s);
    document.querySelectorAll<HTMLElement>('#sheetBody [data-cost]').forEach((el) => {
      el.textContent = fmt(cost);
      el.classList.toggle('short', this.s.bloom < cost);
    });
    const n = document.getElementById('nestCost');
    if (n) {
      n.textContent = fmt(C.nestCost(this.s));
      n.classList.toggle('short', this.s.bloom < C.nestCost(this.s));
    }
  }

  openBuyTile(tile: number) {
    const t = this.s.tiles[tile];
    const cost = C.tileCost(this.s);
    this.openSheet(
      'tile',
      `<h2>Grow the island</h2><p class="sub">A ${t.biome === 'plain' ? 'plain meadow' : `${t.biome} tile`}: room for one more creature.${
        t.biome !== 'plain' ? ` ${cap(t.biome)} creatures gather twice as fast here.` : ''
      }</p>
      <button id="buyTile" class="big" ${this.s.bloom < cost ? 'disabled' : ''}>Buy for <span class="cost">${fmt(cost)}</span></button>`,
      () => ($('buyTile').onclick = () => this.act(C.buyTile(this.s, tile), () => this.closeSheet())),
    );
  }

  // creature detail
  openDetail(id: number) {
    const c = C.creatureById(this.s, id);
    if (!c) return;
    const g = c.genome;
    const nm = speciesName(this.s.seed, g);
    const o = C.outputParts(this.s, c);
    const why: string[] = [];
    if (c.tile !== null) {
      if (o.F > 1) why.push('own biome ×2');
      if (o.F < 1) why.push('wrong biome ×½');
      if (o.T) why.push(`tender neighbours +${o.T * 25}%`);
      if (o.stars) why.push(`${o.stars}★ +${o.stars * 10}%`);
      if (o.U > 1) why.push(`family ×${o.U}`);
    }
    const entry = this.s.bestiary[C.speciesKey(g)];
    this.openSheet(
      'detail',
      `<div class="detail">
        <img src="${portrait(g, 150)}" alt="">
        <canvas id="nameScript" height="28"></canvas>
        <h2>${nm.word}</h2>
        <div class="stat-line">${nm.gloss}</div>
        <div class="row">${rarityBadge(o.rarity)} ${stars(entry?.stars ?? 0)}</div>
        ${genesHtml(g)}
        <div class="stat-line">${c.tile === null ? 'Resting in the pen: place it on a tile to gather' : `Gathers <b>${fmt(o.total)}</b> Bloom/s${why.length ? ` (${why.join(', ')})` : ''}`}</div>
        <p class="lore" style="margin:6px 0 0;color:#e2d9ff;font-style:italic;font-size:14px">${creatureLore(this.s.seed, g)}</p>
        <div class="btn-row">
          <button id="dSplice" class="ghost">Splice…</button>
          <button id="dMove" class="ghost">${c.tile === null ? 'Place' : 'To pen'}</button>
          <button id="dRelease" class="ghost">Release <span class="cost">${fmt(C.releaseRefund(this.s))}</span></button>
        </div>
      </div>`,
      () => {
        this.paintScript($<HTMLCanvasElement>('nameScript'), g, 28);
        $('dSplice').onclick = () => {
          this.splA = id;
          this.splB = null;
          this.openSplicer();
        };
        $('dMove').onclick = () => {
          if (c.tile === null) {
            const free = C.freeTiles(this.s);
            if (!free.length) return toast('No free tile: grow the island or move someone to the pen');
            this.selected = id;
            this.closeSheet();
            toast('Tap a tile, or drag it from the pen');
          } else {
            this.act(C.place(this.s, id, null), () => this.closeSheet());
          }
        };
        $('dRelease').onclick = () => {
          const b = $('dRelease');
          if (b.dataset.sure) this.act(C.release(this.s, id), () => this.closeSheet());
          else {
            b.dataset.sure = '1';
            b.textContent = 'Sure? Tap again';
          }
        };
      },
    );
  }

  paintScript(cv: HTMLCanvasElement, g: Genome, h: number, color = '#f6f1ff') {
    const w = Math.ceil(nameScriptWidth(this.s.seed, g, h)) + 4;
    const dpr = this.dpr;
    cv.width = w * dpr;
    cv.height = (h + 6) * dpr;
    cv.style.width = `${w}px`;
    cv.style.height = `${h + 6}px`;
    const c = cv.getContext('2d')!;
    c.scale(dpr, dpr);
    drawName(c, this.s.seed, g, 2, 2, h, color);
  }

  // splicer
  openSplicer() {
    const s = this.s;
    if (s.creatures.length < 2) return toast('You need two creatures to splice');
    for (const k of ['splA', 'splB'] as const) if (this[k] !== null && !C.creatureById(s, this[k]!)) this[k] = null;
    const a = this.splA !== null ? C.creatureById(s, this.splA) : undefined;
    const b = this.splB !== null ? C.creatureById(s, this.splB) : undefined;
    const odds = a && b ? C.spliceOdds(s, a.id, b.id) : null;
    const slot = (c: Creature | undefined, k: string) =>
      c
        ? `<button class="slot full" data-slot="${k}"><img src="${portrait(c.genome, 92)}" alt=""><b>${speciesName(s.seed, c.genome).word}</b></button>`
        : `<button class="slot" data-slot="${k}">pick a creature</button>`;
    const fam = odds ? odds.families.map(cap).join(' or ') + (odds.chimera > 0 ? `, ${Math.round(odds.chimera * 100)}% a chimera` : '') : '';
    this.openSheet(
      'splice',
      `<h2>Splicer</h2><p class="sub">Two creatures go in; one hybrid egg comes out. Both parents are used up.</p>
      <div class="splice-slots">${slot(a, 'a')}<span class="plus">+</span>${slot(b, 'b')}</div>
      ${
        odds
          ? `<div class="odds">
          <div>Body: <b>${fam}</b></div>
          <div>Certain genes:</div>${odds.genes.length ? `<div class="genes" style="justify-content:flex-start;margin:4px 0">${odds.genes
            .map((x) => `<span class="gene">${cap(x.trait)}<i>${ROMAN[x.tier]}</i></span>`)
            .join('')}</div>` : ' none'}
          <div>Mutation: <b>${odds.mutation >= 1 ? 'certain' : `${Math.round(odds.mutation * 100)}%`}</b> · rarity <b class="r-${odds.rarity}">${RARITY_STYLE[odds.rarity]?.label ?? odds.rarity}</b>${
            odds.rarityMutated !== odds.rarity ? `, <b class="r-${odds.rarityMutated}">${RARITY_STYLE[odds.rarityMutated]?.label ?? odds.rarityMutated}</b> if it mutates` : ''
          }</div></div>`
          : ''
      }
      <div class="row" style="justify-content:space-between;margin-bottom:12px">
        <div class="charge">Charge ${Array.from({ length: C.CHARGE_MAX }, (_, i) => `<b class="${i < s.charge ? 'on' : ''}"></b>`).join('')}</div>
        <button id="infuse" class="ghost" ${s.charge >= C.CHARGE_MAX || s.essence < INFUSE ? 'disabled' : ''}>+1 for ${INFUSE} Essence</button>
      </div>
      <button id="doSplice" class="big" ${odds ? '' : 'disabled'}>Splice</button>
      <p class="sub" style="margin-top:16px">Your creatures</p>
      <div class="grid">${s.creatures
        .map((c) => {
          const sel = c.id === this.splA || c.id === this.splB;
          return `<button class="card${sel ? ' sel' : ''}" data-id="${c.id}"><img src="${portrait(c.genome, 76)}" alt="">
            <div class="nm">${speciesName(s.seed, c.genome).word}</div>${rarityBadge(C.rarityOf(c.genome))}${genesHtml(c.genome)}</button>`;
        })
        .join('')}</div>`,
      () => {
        document.querySelectorAll<HTMLElement>('#sheetBody .card[data-id]').forEach((el) => {
          el.onclick = () => {
            const id = Number(el.dataset.id);
            if (id === this.splA) this.splA = null;
            else if (id === this.splB) this.splB = null;
            else if (this.splA === null) this.splA = id;
            else this.splB = id;
            this.openSplicer();
          };
        });
        document.querySelectorAll<HTMLElement>('#sheetBody .slot').forEach((el) => {
          el.onclick = () => {
            if (el.dataset.slot === 'a') this.splA = null;
            else this.splB = null;
            this.openSplicer();
          };
        });
        $('infuse').onclick = () => {
          if (this.s.essence < INFUSE || this.s.charge >= C.CHARGE_MAX) return;
          this.s.essence -= INFUSE;
          this.s.charge++;
          this.openSplicer();
        };
        $('doSplice').onclick = () => {
          if (this.splA === null || this.splB === null) return;
          const r = C.splice(this.s, this.splA, this.splB);
          if (r.ok && r.id !== undefined) this.spliced.add(r.id);
          this.splA = this.splB = null;
          if (r.ok) {
            this.closeSheet();
            if (r.id !== undefined && this.s.eggs.some((e) => e.id === r.id)) toast('The hybrid egg is warming on the shore');
          }
          this.act(r);
        };
      },
    );
  }

  // bestiary
  openBook() {
    const s = this.s;
    const entries = Object.values(s.bestiary);
    const byFam = new Map<Family, C.BestiaryEntry[]>();
    for (const e of entries) {
      const f = e.genome.chimera ? 'chimera' : e.family;
      if (!byFam.has(f as Family)) byFam.set(f as Family, []);
      byFam.get(f as Family)!.push(e);
    }
    const sections = C.FAMILIES.map((f) => {
      const list = byFam.get(f) ?? [];
      const met = s.known.includes(f);
      if (!list.length && !met) {
        return `<p class="sub" style="margin:14px 0 6px">${cap(f)}s · not met yet</p>
          <div class="grid"><div class="card silhouette"><img src="${portrait(C.wildGenome(C.rngFor(s.seed, 0x736c68, C.FAMILIES.indexOf(f)), f), 76)}" alt=""><div class="gl">found on expeditions</div></div></div>`;
      }
      return `<p class="sub" style="margin:14px 0 6px">${cap(f)}s · ${plural(list.length, 'species')}</p>
        <div class="grid">${list
          .map((e) => {
            const nm = speciesName(s.seed, e.genome);
            return `<button class="card" data-key="${e.key}"><img src="${portrait(e.genome, 76)}" alt=""><div class="nm">${nm.word}</div><div class="gl">${nm.gloss}</div>${rarityBadge(e.best)}${stars(e.stars)}</button>`;
          })
          .join('')}${list.length ? '' : '<div class="card silhouette"><div class="gl">splice one to fill this page</div></div>'}</div>`;
    });
    const chim = byFam.get('chimera' as Family);
    if (chim?.length)
      sections.push(
        `<p class="sub" style="margin:14px 0 6px">Chimeras · ${plural(chim.length, 'species')}</p><div class="grid">${chim
          .map((e) => `<button class="card" data-key="${e.key}"><img src="${portrait(e.genome, 76)}" alt=""><div class="nm">${speciesName(s.seed, e.genome).word}</div>${rarityBadge(e.best)}${stars(e.stars)}</button>`)
          .join('')}</div>`,
      );
    this.openSheet(
      'book',
      `<h2>Bestiary of ${islandName(s.seed)}</h2><p class="sub">${plural(entries.length, 'species')} found. Each species made again earns a star: +10% Bloom for all of its kind.</p>${sections.join('')}`,
      () => {
        document.querySelectorAll<HTMLElement>('#sheetBody .card[data-key]').forEach((el) => {
          el.onclick = () => this.openEntry(el.dataset.key!);
        });
      },
    );
  }

  openEntry(key: string) {
    const e = this.s.bestiary[key];
    if (!e) return;
    const g = e.genome;
    const nm = speciesName(this.s.seed, g);
    const roots = rootMeanings(this.s.seed, g);
    this.openSheet(
      'entry',
      `<div class="detail">
        <img src="${portrait(g, 150)}" alt="">
        <canvas id="nameScript" height="28"></canvas>
        <h2>${nm.word}</h2>
        <div class="stat-line">${nm.gloss}</div>
        <div class="row">${rarityBadge(e.best)} ${stars(e.stars)}</div>
        <div class="genes" style="margin-top:6px">${roots.map((r) => `<span class="gene">${r.syl}<i>${r.en}</i></span>`).join('')}</div>
        ${speciesLore(this.s.seed, g, 3)
          .map((l) => `<p style="margin:6px 0 0;color:#e2d9ff;font-style:italic;font-size:14px">${l}</p>`)
          .join('')}
        <div class="btn-row"><button id="back" class="ghost">Back to the bestiary</button></div>
      </div>`,
      () => {
        this.paintScript($<HTMLCanvasElement>('nameScript'), g, 28);
        $('back').onclick = () => this.openBook();
      },
    );
  }

  // expeditions
  openExpedition() {
    if (this.s.creatures.length < 3 && !this.run) return toast('You need three creatures for a team');
    if (this.run) return this.renderRun();
    const s = this.s;
    this.team = this.team.filter((id) => C.creatureById(s, id));
    const tier = (e: Element) => this.x.tiers[e] ?? 1;
    const busy = this.x.auto.length > 0;
    this.openSheet(
      'exp',
      `<h2>Expedition</h2><p class="sub">Pick a region and a team of three. Every stop shows the odds before you choose.</p>
      <div class="regions">${ELEMENTS.map(
        (e) =>
          `<button class="region${this.region === e ? ' sel' : ''}" data-region="${e}" style="--el:${ELEMENT_COLORS[e].main}"><b>${regionName(s.seed, e, tier(e))}</b><span>${cap(e)} · tier ${tier(e)}</span></button>`,
      ).join('')}</div>
      <p class="sub" style="margin-top:14px">Team: ${this.team.length}/3 · creatures of the region's element get an edge</p>
      <div class="grid">${s.creatures
        .map((c) => {
          const sel = this.team.includes(c.id);
          return `<button class="card${sel ? ' sel' : ''}" data-id="${c.id}"><img src="${portrait(c.genome, 76)}" alt=""><div class="nm">${speciesName(s.seed, c.genome).word}</div>${genesHtml(c.genome)}</button>`;
        })
        .join('')}</div>
      <div class="btn-row" style="margin-top:14px">
        <button id="auto" class="ghost" ${this.team.length === 3 && !busy ? '' : 'disabled'}>${busy ? 'A team is out' : 'Send on auto (30 min)'}</button>
        <button id="go" class="big" style="flex:1.3" ${this.team.length === 3 ? '' : 'disabled'}>Set off</button>
      </div>`,
      () => {
        document.querySelectorAll<HTMLElement>('#sheetBody [data-region]').forEach((el) => {
          el.onclick = () => {
            this.region = el.dataset.region as Element;
            this.openExpedition();
          };
        });
        document.querySelectorAll<HTMLElement>('#sheetBody .card[data-id]').forEach((el) => {
          el.onclick = () => {
            const id = Number(el.dataset.id);
            if (this.team.includes(id)) this.team = this.team.filter((x) => x !== id);
            else if (this.team.length < 3) this.team.push(id);
            this.openExpedition();
          };
        });
        $('go').onclick = () => {
          const team = this.team.map((id) => C.creatureById(s, id)!.genome);
          this.run = X.newExpedition(s.seed, this.x.exp++, team, this.region, tier(this.region), s.known);
          this.lastOutcome = null;
          this.renderRun();
        };
        $('auto').onclick = () => {
          const team = this.team.map((id) => C.creatureById(s, id)!.genome);
          const r = X.autoRun(s.seed, this.x.exp++, team, this.region, tier(this.region), s.known);
          this.x.auto.push({ at: s.t + AUTO_SECS, region: this.region, loot: r.loot });
          this.save();
          this.closeSheet();
          toast(`The team set off for ${regionName(s.seed, this.region)}; back in 30 minutes`);
        };
      },
    );
  }

  renderRun() {
    const r = this.run!;
    const s = this.s;
    const trail = Array.from({ length: X.STOPS }, (_, i) => `<b class="${i < r.stop ? 'done' : i === r.stop ? 'now' : ''}"></b>`).join('');
    const out = this.lastOutcome
      ? `<div class="outcome ${this.lastOutcome.ok ? 'win' : 'lose'}"><b>${this.lastOutcome.ok ? 'Success' : 'Setback'} (${this.lastOutcome.odds}%)</b> · ${this.lastOutcome.text}</div>`
      : '';
    const rewardText = (w: X.Reward) =>
      w.k === 'essence' ? `${w.n} Essence` : w.k === 'gene' ? `${cap(w.gene.trait)} ${ROMAN[w.gene.tier]} sample` : `a ${w.genome.family} egg`;
    let body = '';
    if (r.phase === 'cards') {
      body = X.choices(r)
        .map(
          (c, i) =>
            `<button class="choice" data-i="${i}"><span class="t">${c.title}</span><span class="p">${c.odds}%</span><span class="d">${c.text} · ${cap(c.kind)} (${cap(X.KIND_TRAIT[c.kind])}) · ${rewardText(c.reward)}</span></button>`,
        )
        .join('');
    } else if (r.phase === 'boon') {
      body = `<p class="sub">Choose a boon for this run:</p>${X.boons(r)
        .map((b, i) => `<button class="choice" data-i="${i}"><span class="t">${b.title}</span><span class="d">${b.text}</span></button>`)
        .join('')}`;
    } else if (r.phase === 'nest') {
      body = `<p class="sub">A wild nest! Take one prize home:</p>${X.nestPrizes(r)
        .map((p, i) => `<button class="choice" data-i="${i}">${p.k === 'egg' ? `<img src="${portrait(p.genome, 56, true)}" alt="" style="grid-row:1/span 2;width:48px;height:48px">` : ''}<span class="t">${p.title}</span><span class="d">${
          p.k === 'egg' ? `${cap(p.genome.family)}${s.known.includes(p.genome.family) ? '' : ' · a family you have not met!'}` : p.k === 'essence' ? `${p.n} Essence` : `${cap(p.gene.trait)} ${ROMAN[p.gene.tier]} sample`
        }</span></button>`)
        .join('')}`;
    } else {
      const l = X.finish(r).loot;
      body = `<div class="odds"><div><b>${l.essence}</b> Essence</div>${l.genes.length ? `<div><b>${plural(l.genes.length, 'gene sample')}</b> (turned into ${this.geneEssence(l)} Essence)</div>` : ''}${
        l.eggs.length ? `<div><b>${plural(l.eggs.length, 'wild egg')}</b>: ${l.eggs.map((g) => cap(g.family)).join(', ')}</div>` : ''
      }${r.stamina <= 0 ? '<div>The team limped home early.</div>' : ''}</div><button id="home" class="big">Bring it home</button>`;
    }
    this.openSheet(
      'exp',
      `<div class="exp-head"><h2>${regionName(s.seed, r.region, r.tier)}</h2><span class="stamina">${'♥'.repeat(Math.max(0, r.stamina))}${'♡'.repeat(Math.max(0, X.STAMINA - r.stamina))}</span></div>
      <div class="trail">${trail}</div>${out}${body}
      ${r.phase !== 'done' ? '<button id="retreat" class="ghost" style="width:100%;margin-top:6px">Head home now</button>' : ''}`,
      () => {
        document.querySelectorAll<HTMLElement>('#sheetBody .choice').forEach((el) => {
          el.onclick = () => {
            const i = Number(el.dataset.i);
            if (r.phase === 'cards') this.lastOutcome = X.pick(r, i);
            else {
              X.act(r, i);
              this.lastOutcome = null;
            }
            this.renderRun();
          };
        });
        document.getElementById('retreat')?.addEventListener('click', () => {
          X.retreat(r);
          this.lastOutcome = null;
          this.renderRun();
        });
        document.getElementById('home')?.addEventListener('click', () => {
          const rw = X.finish(r);
          this.bank(rw.loot);
          if (!rw.limped && r.stop >= X.NEST_STOP) this.x.tiers[r.region] = Math.min(5, (this.x.tiers[r.region] ?? 1) + 1);
          this.run = null;
          this.lastOutcome = null;
          this.save();
          this.closeSheet();
        });
      },
    );
  }

  geneEssence(l: X.Loot) {
    return l.genes.reduce((n, g) => n + g.tier * 8, 0);
  }

  /** adds expedition loot to the island */
  bank(l: X.Loot) {
    const s = this.s;
    s.essence += l.essence + this.geneEssence(l);
    for (const g of l.eggs) {
      s.eggs.push({ id: s.nextId++, genome: g, hatchAt: s.t + C.TUNE.eggHatch, from: 'visitor' });
      if (!s.known.includes(g.family)) {
        s.known.push(g.family);
        toast(`New family: ${cap(g.family)}s! Their eggs are in the shop now`);
      }
    }
  }

  // ---------------------------------------------------------------- reveal

  showReveal() {
    const next = this.reveals.shift();
    if (!next) return;
    const s = this.s;
    const c = C.creatureById(s, next.id);
    const g = next.genome;
    const nm = speciesName(s.seed, g);
    const r = C.rarityOf(g);
    const entry = s.bestiary[C.speciesKey(g)];
    const where =
      c?.tile !== null && c?.tile !== undefined ? `Settled on a ${s.tiles[c.tile].biome} tile` : 'Resting in the pen: drag it onto a tile';
    const el = $('reveal');
    el.innerHTML = `<canvas class="burst"></canvas>
      <div class="new">${next.newSpecies ? 'New species' : `${'★'.repeat(entry?.stars ?? 0)} another of its kind`}</div>
      <img class="portrait" src="${portrait(g, 220)}" alt="">
      <canvas class="script"></canvas>
      <h1>${nm.word}</h1>
      <div class="gloss">${nm.gloss}</div>
      <div class="row" style="margin-top:6px">${rarityBadge(r)}${g.mutations && next.spliced ? '<span class="badge r-epic">mutated</span>' : ''}</div>
      ${genesHtml(g)}
      <div class="lore">${creatureLore(s.seed, g)}</div>
      <div class="gloss">${where}</div>
      <div class="actions"><button id="revealOk" class="big">Wonderful</button></div>`;
    el.classList.remove('hidden');
    this.paintScript(el.querySelector('canvas.script') as HTMLCanvasElement, g, 30);
    const burst = el.querySelector('canvas.burst') as HTMLCanvasElement;
    const bw = el.clientWidth;
    const bh = el.clientHeight;
    burst.width = bw * this.dpr;
    burst.height = bh * this.dpr;
    const bc = burst.getContext('2d')!;
    const t0 = performance.now();
    const img = el.querySelector('img.portrait') as HTMLElement;
    const anim = (now: number) => {
      if (el.classList.contains('hidden')) return;
      const k = Math.min(1, (now - t0) / 1100);
      const ir = img.getBoundingClientRect();
      const er = el.getBoundingClientRect();
      bc.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      bc.clearRect(0, 0, bw, bh);
      drawHatchBurst(bc, ir.left - er.left + ir.width / 2, ir.top - er.top + ir.height * 0.6, ir.width * 0.8, k, g.element);
      if (k < 1) requestAnimationFrame(anim);
    };
    requestAnimationFrame(anim);
    $('revealOk').onclick = () => {
      el.classList.add('hidden');
      el.innerHTML = '';
      this.renderPen();
      if (this.reveals.length) setTimeout(() => this.showReveal(), 150);
    };
  }

  // ---------------------------------------------------------------- menu

  showMenu(onNew: () => void) {
    const s = this.s;
    const placed = s.creatures.filter((c) => c.tile !== null).length;
    this.openSheet(
      'menu',
      `<h2>${islandName(s.seed)}</h2>
      <p class="sub">Seed ${s.seed} · ${plural(s.creatures.length, 'creature')} (${placed} placed) · ${plural(Object.keys(s.bestiary).length, 'species')} · ${plural(s.splices, 'splice')}</p>
      <p class="sub">Menagerie prototype: offline time counts in full, so close it and come back later.</p>
      <div class="btn-row"><button id="newIsland" class="ghost">New island</button><button id="closeMenu" class="big">Back</button></div>`,
      () => {
        $('closeMenu').onclick = () => this.closeSheet();
        $('newIsland').onclick = () => {
          const b = $('newIsland');
          if (b.dataset.sure) {
            this.closeSheet();
            onNew();
          } else {
            b.dataset.sure = '1';
            b.textContent = 'Sure? Tap again';
          }
        };
      },
    );
  }
}
