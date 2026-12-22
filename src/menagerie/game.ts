import { makeStore } from '../shared/storage';
import * as C from './core';
import type { Creature, Element, Family, GameEvent, Genome, Rarity, State } from './core';
import { creatureLore, islandName, regionName, rootMeanings, speciesLore, speciesName } from './core/names';
import * as X from './core/expedition';
import { ELEMENT_COLORS, RARITY_STYLE, drawHatchBurst } from './render';
import type { GlowKind, WorldView } from './three/api';
import { createShowcase, eggPortrait, portrait as portrait3d } from './three/creature';
import { createWorld } from './three/world';
import { drawName, nameScriptWidth } from './render/script';
import { reducedFx } from '../shared/settings';
import { Sound } from './audio';
import type { Mood } from './audio-voice';
import { centerOf, confetti, floatText, flyTo, haptic, pulse, ring, shake } from './ui/fx';
import { icon, starRow, TRAIT_COLOR, type IconName } from './ui/icons';
import { Ticker } from './ui/ticker';
import { toast } from './ui/toast';
import { EPIC_INFO, GENE_INFO, MOVE_INFO, RESULT_KEY, STARS, TEAM, TICKET_KEY, type Result } from './shove/link';
import { loadDaily } from '../shared/daily';

export const store = makeStore('menagerie.');

interface Extras {
  exp: number;
  tiers: Partial<Record<Element, number>>;
  auto: { at: number; region: Element; loot: X.Loot }[];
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
    url = egg ? eggPortrait(g, px * dpr) : portrait3d(g, px * dpr);
    portraits.set(key, url);
  }
  return url;
}

function rarityBadge(r: Rarity): string {
  return `<span class="badge r-${r}">${RARITY_STYLE[r]?.label ?? r}</span>`;
}

/** one gene chip; mini drops the name for tight cards */
function geneChip(trait: C.Trait, tier: number, mini = false, i = 0): string {
  return `<span class="gene" style="--gc:${TRAIT_COLOR[trait]};--i:${i}" title="${cap(trait)} ${ROMAN[tier]}">${icon(trait)}${mini ? '' : cap(trait)}<i>${ROMAN[tier]}</i></span>`;
}

function genesHtml(g: Genome, mini = false): string {
  if (!g.genes.length) return `<div class="genes${mini ? ' mini' : ''}"><span class="gene plain">no genes</span></div>`;
  return `<div class="genes${mini ? ' mini' : ''}">${g.genes.map((x, i) => geneChip(x.trait, x.tier, mini, i)).join('')}</div>`;
}

const stars = (n: number) => (n ? starRow(n, C.MAX_STARS, 13) : '');

const head = (ico: IconName | Element, tone: string, title: string, sub = '') =>
  `<header class="sh-head"><span class="sh-ico ${tone}">${icon(ico)}</span><div><h2>${title}</h2>${sub ? `<p class="sub">${sub}</p>` : ''}</div></header>`;

const pt = (src: string, egg = false) => `<div class="pt"><img src="${src}" alt=""${egg ? ' class="egg"' : ''}></div>`;

/** a stage for a creature: the 3d turntable draws on the canvas when wired, else the portrait shows */
const showcaseSlot = (src: string) => `<div class="showcase-slot"><canvas class="showcase hidden"></canvas><img class="portrait" src="${src}" alt=""></div>`;

const elementChip = (e: Element) => `<span class="chip">${icon(e)}${ELEMENT_COLORS[e].label}</span>`;

function oddsRing(p: number, i = 0): string {
  const oc = p >= 65 ? '#7ef0c8' : p >= 40 ? '#ffd257' : '#ff8f9f';
  return `<span class="oring" style="--p:${p};--oc:${oc};--i:${i}"><svg viewBox="0 0 54 54"><circle class="bg" cx="27" cy="27" r="22"/><circle class="fg" cx="27" cy="27" r="22"/></svg><b>${p}<small>%</small></b></span>`;
}

const setText = (el: HTMLElement, t: string) => el.textContent !== t && (el.textContent = t);

const PAL_GOLD = ['#ffd257', '#fff3c4', '#ffb38a', '#ff8db2'];
const PAL_SPLICE = ['#c785ff', '#f1dcff', '#ff8db2', '#7fd0ff', '#ffd257'];
const PAL_MINT = ['#7ef0c8', '#eafff6', '#ffd257', '#7fd0ff'];

export class Game {
  s!: State;
  x: Extras = { exp: 0, tiers: {}, auto: [] };
  canvas = $<HTMLCanvasElement>('board');
  world: WorldView = createWorld(this.canvas);
  w = 0;
  h = 0;
  dpr = 1;
  last = performance.now();
  clock = 0;
  pokes = new Map<number, number>();
  drag: Drag | null = null;
  /** event time of the last tap on the island or the pen */
  tappedAt = -1e9;
  selected: number | null = null;
  reveals: { id: number; genome: Genome; newSpecies: boolean; spliced: boolean; fused?: boolean }[] = [];
  spliced = new Set<number>();
  /** eggs from a round that wait on the reward card before warming on the shore */
  held = new Set<number>();
  /** eggs of creatures fused in a round, revealed whatever their rarity */
  fused = new Set<number>();
  /** what a banked round announces once its card is put away */
  roundEvents: GameEvent[] = [];
  /** the next round's team, in drop-in order */
  roundTeam: number[] = store.load<number[]>('roundTeam', []);
  splA: number | null = null;
  splB: number | null = null;
  run: X.Expedition | null = null;
  team: number[] = [];
  region: Element = 'moss';
  lastOutcome: X.StopLog | null = null;
  sheetKind = '';
  hudAt = 0;
  popAt = new Map<number, number>();
  saveAt = 0;
  /** a pen creature being dragged, drawn as a dom ghost since it isn't in the scene */
  ghost: HTMLImageElement | null = null;
  // ui state
  bloomTick = new Ticker($('bloom'), fmt, $('bloomPill'));
  essenceTick = new Ticker($('essence'), fmt, $('essencePill'));
  /** shown in the hud instead of the real Bloom until the away card's petals land */
  bloomHold: number | null = null;
  pipsShown = -1;
  sheetTimer = 0;
  heartsBefore = -1;
  /** set by the 3d layer: runs a turntable of g on the canvas and returns a stop function */
  showcase: ((cv: HTMLCanvasElement, g: Genome, opts: { rarity: Rarity; hatch: boolean }) => () => void) | null = runShowcase;
  stopShowcase: (() => void) | null = null;
  sfx = new Sound();
  /** how far each incubating egg's cracking has been heard */
  eggHeard = new Map<number, number>();

  constructor() {
    addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => document.hidden && this.save());
    addEventListener('pagehide', () => this.save());
    this.canvas.addEventListener('pointerdown', (e) => this.down(e));
    addEventListener('pointermove', (e) => this.move(e));
    addEventListener('pointerup', (e) => this.up(e));
    addEventListener('pointercancel', () => (this.drag = null));
    // a touch's click comes after its pointerup, so it would land on the sheet the tap just opened and close it;
    // event times, because opening the sheet can outlast any delay measured here
    addEventListener('pointerdown', () => (this.tappedAt = -1e9), true);
    addEventListener('click', (e) => e.timeStamp - this.tappedAt < 400 && e.target !== this.canvas && e.stopPropagation(), true);
    $('scrim').onclick = () => this.dismiss();
    $('sheetX').onclick = () => this.dismiss();
    $('eggsBtn').onclick = () => this.openEggs();
    $('spliceBtn').onclick = () => this.openSplicer();
    $('bookBtn').onclick = () => this.openBook();
    $('expBtn').onclick = () => this.openExpedition();
    $('playBtn').onclick = () => this.openPlay();
    // back from the round page out of the back-forward cache: start() doesn't run again
    addEventListener('pageshow', (e) => e.persisted && this.s && this.backFromRound());
    $('nestPill').onclick = () => {
      if (C.nestEggs(this.s).length) this.collectNest($('nestPill'));
      else toast('Nesters lay eggs here while they sit on a tile', { icon: 'nest' });
    };
    document.querySelectorAll<HTMLElement>('[data-icon]').forEach((el) => (el.innerHTML = icon(el.dataset.icon as IconName)));
  }

  // ---------------------------------------------------------------- lifecycle

  start(s: State, x?: Extras, awaySecs = 0) {
    this.s = s;
    if (x) this.x = x;
    $('islandName').textContent = islandName(s.seed);
    this.resize();
    const result = store.load<Result | null>(RESULT_KEY, null);
    if (result) {
      // the round's card says what happened, so the time spent playing passes quietly
      this.handle(C.advance(s, awaySecs), true);
      this.deliverAuto();
      this.bankResult(result);
    } else if (awaySecs > 0) this.catchUp(awaySecs);
    this.save();
    requestAnimationFrame((t) => this.frame(t));
  }

  backFromRound() {
    const result = store.load<Result | null>(RESULT_KEY, null);
    if (this.sheetKind === 'play') this.closeSheet();
    $('playBtn').classList.remove('going');
    if (!result) return;
    const now = performance.now();
    this.handle(C.advance(this.s, Math.max(0, (now - this.last) / 1000)), true);
    this.last = now;
    this.bankResult(result);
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
    this.showAway(secs, before.bloom, hatched, names, nest);
  }

  resize() {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    const r = this.canvas.getBoundingClientRect();
    this.w = r.width;
    this.h = r.height;
    this.world.resize(r.width, r.height, this.dpr);
  }

  frame(now: number) {
    const dt = Math.max(0, (now - this.last) / 1000);
    this.last = now;
    this.clock += Math.min(dt, 0.1);
    for (const e of this.s.eggs) if (this.held.has(e.id)) e.hatchAt = this.s.t + dt + C.TUNE.eggHatch;
    if (dt > 60) this.catchUp(dt);
    else {
      this.handle(C.advance(this.s, dt));
      this.deliverAuto();
    }
    this.sync(Math.min(dt, 0.1));
    if (now - this.hudAt > 200) {
      this.hud();
      this.murmur();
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
        const fused = this.fused.delete(c.id);
        if (!quiet) this.world.burst(spliced || fused ? 'splice' : 'hatch', { id: c.id }, c.genome.element);
        if (!quiet && (e.newSpecies || spliced || fused || C.rarityRank(C.rarityOf(c.genome)) >= 2))
          this.reveals.push({ id: c.id, genome: c.genome, newSpecies: e.newSpecies, spliced, fused });
        else if (!quiet) {
          this.float(c, 'hatched!', '#ffe9c9');
          this.sfx.call(c.genome, 'hatch', { delay: 0.18, pan: this.panOf(c.id) });
        }
        // the first splice hatches on the spot, inside the burst
        if (!quiet && !(spliced && this.s.splices === 1)) this.sfx.cue('hatch');
        this.pokes.set(c.id, this.clock);
      } else if (e.k === 'star' && !quiet) {
        const entry = this.s.bestiary[e.key];
        if (entry) {
          for (const c of this.s.creatures) if (c.tile !== null && C.speciesKey(c.genome) === e.key) this.world.burst('star', { id: c.id });
          toast(`${speciesName(this.s.seed, entry.genome).word} earns a ${'★'.repeat(e.stars)} star: +${e.stars * 10}% Bloom`, { icon: 'star', tone: 'gold', ms: 3200 });
          pulse($('bookBtn'), 1.15);
          this.sfx.cue('star', { n: e.stars });
          haptic([15, 40, 15]);
        }
      } else if (e.k === 'milestone' && !quiet) {
        toast(`${e.count} ${cap(e.family)}s on the island: their Bloom ×2!`, { icon: 'sparkle', tone: 'violet', ms: 3400 });
        const p = centerOf($('bloomPill'));
        confetti(p.x, p.y + 20, PAL_SPLICE, 18);
        this.sfx.cue('milestone');
        haptic([20, 50, 20]);
      } else if (e.k === 'family' && !quiet) {
        this.sfx.cue('newFamily', { delay: 0.6 });
        toast(`New family: ${cap(e.family)}s! Their eggs are in the shop now`, { icon: 'sparkle', tone: 'gold', ms: 3600 });
      } else if (e.k === 'nest') {
        $('eggsBtn').querySelector('.dot')!.classList.remove('hidden');
        if (!quiet) this.sfx.cue('layNest');
        if (!quiet && !$('nestPill').classList.contains('hidden')) pulse($('nestPill'), 1.15);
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
      toast(`The team is back from ${regionName(this.s.seed, a.region)}: +${a.loot.essence + this.geneEssence(a.loot)} Essence${a.loot.eggs.length ? ', an egg' : ''}`, { icon: 'map', tone: 'mint', ms: 3400 });
      flyTo(innerWidth / 2, innerHeight * 0.45, $('essencePill'), icon('essence'), 8);
      this.sfx.cue('home');
      this.landing('essenceLand', 8);
    }
  }

  float(c: Creature, text: string, color: string) {
    const p = this.screen({ id: c.id });
    if (p) floatText(p.x, p.y, text, color);
  }

  /** where a creature stands from left to right, for the stereo field */
  panOf(id: number): number {
    const p = this.screen({ id });
    return p ? (p.x / innerWidth - 0.5) * 1.1 : 0;
  }

  /** ticks as icons sent by flyTo reach the hud */
  landing(name: 'bloomLand' | 'essenceLand', n: number) {
    this.sfx.cue(name, { n, delay: reducedFx() ? 0 : 0.68 });
  }

  /** eggs knock and crack as they near hatching, and creatures chirp now and then */
  murmur() {
    if (this.sheetKind || this.drag || !$('reveal').classList.contains('hidden')) return;
    const live = new Set<number>();
    for (const e of this.s.eggs) {
      if (C.inNest(e) || this.held.has(e.id)) continue;
      live.add(e.id);
      const total = e.from === 'splice' ? C.TUNE.spliceHatch : C.TUNE.eggHatch;
      const crack = 1 - (e.hatchAt - this.s.t) / total;
      const step = [0.4, 0.6, 0.78, 0.92].filter((x) => crack >= x).length;
      if (step > (this.eggHeard.get(e.id) ?? 0)) this.sfx.cue(step > 2 ? 'crack' : 'wobble');
      this.eggHeard.set(e.id, step);
    }
    for (const id of this.eggHeard.keys()) if (!live.has(id)) this.eggHeard.delete(id);
    this.sfx.idle(this.s.creatures.filter((c) => c.tile !== null).map((c) => ({ id: c.id, genome: c.genome, pan: this.panOf(c.id) })));
  }

  /** viewport point over a creature or tile, null when it isn't in the scene */
  screen(at: { tile?: number; id?: number }): { x: number; y: number } | null {
    const p = this.world.screenOf(at);
    if (!p) return null;
    const r = this.canvas.getBoundingClientRect();
    return { x: r.left + p.x, y: r.top + p.y };
  }

  // ---------------------------------------------------------------- hud

  hud() {
    const s = this.s;
    this.bloomTick.set(this.bloomHold ?? s.bloom);
    this.essenceTick.set(s.essence);
    setText($('rate'), `+${fmt(C.bloomRate(s))}/s`);
    $('essencePill').classList.toggle('hidden', s.essence <= 0 && this.x.exp === 0);
    if (s.charge !== this.pipsShown) {
      const pips = $('chargePips');
      pips.innerHTML = Array.from({ length: C.CHARGE_MAX }, (_, i) => `<b class="${i < s.charge ? 'on' : ''}"></b>`).join('');
      pips.classList.toggle('full', s.charge >= C.CHARGE_MAX);
      this.pipsShown = s.charge;
    }
    setText($('bookCount'), String(Object.keys(s.bestiary).length || ''));
    const nest = C.nestEggs(s).length;
    setText($('nest'), `${nest}/${C.nestCap(s)}`);
    const fill = String(nest / C.nestCap(s));
    if ($('nestPill').style.getPropertyValue('--p') !== fill) $('nestPill').style.setProperty('--p', fill);
    $('nestPill').classList.toggle('full', nest >= C.nestCap(s));
    $('nestPill').classList.toggle('hidden', !s.creatures.some((c) => C.layEvery(c.genome) > 0) && !nest);
    $('eggsBtn').querySelector('.dot')!.classList.toggle('hidden', !(nest > 0 || s.bloom >= C.eggCost(s)));
    $('spliceBtn').classList.toggle('locked', s.creatures.length < 2);
    $('expBtn').classList.toggle('locked', s.creatures.length < 3);
    $('playBtn').classList.toggle('locked', !s.creatures.length);
    $('playBtn').classList.toggle('nudge', s.rounds === 0 && s.creatures.length > 0 && !this.sheetKind);
    this.hint();
    if (this.sheetKind === 'eggs') this.refreshCosts();
  }

  hint() {
    const s = this.s;
    let text = '';
    const hatching = s.eggs.some((e) => !C.inNest(e));
    if (!s.creatures.length && hatching) text = 'Your first egg is hatching…';
    else if (C.penned(s).length && C.freeTiles(s).length && s.splices === 0) text = 'Drag a creature from the pen onto a tile';
    else if (s.rounds === 0 && s.creatures.length) text = 'Tap Play: fling your creatures and win eggs';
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
    const key = pen.map((c) => `${c.id}:${C.encodeGenome(c.genome)}`).join(',');
    // the same pen only toggles the selection, so cards don't replay their pop-in
    if (list.dataset.key !== key) {
      const old = new Set((list.dataset.ids ?? '').split(','));
      list.dataset.key = key;
      list.dataset.ids = pen.map((c) => c.id).join(',');
      list.innerHTML = pen
        .map((c) => `<div class="pen-card rf-${C.rarityOf(c.genome)}${old.has(String(c.id)) ? ' seen' : ''}" data-id="${c.id}"><img src="${portrait(c.genome, 60)}" alt=""></div>`)
        .join('');
      list.querySelectorAll<HTMLElement>('.pen-card').forEach((el) => {
        el.onpointerdown = (e) => {
          const id = Number(el.dataset.id);
          this.drag = { id, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: false, from: 'pen' };
        };
      });
    }
    list.querySelectorAll<HTMLElement>('.pen-card').forEach((el) => el.classList.toggle('sel', Number(el.dataset.id) === this.selected));
  }

  // ---------------------------------------------------------------- input

  local(e: PointerEvent) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  down(e: PointerEvent) {
    if (this.sheetKind) return;
    const p = this.local(e);
    const id = this.world.pickCreature(p.x, p.y);
    this.drag = { id: id ?? -1, x: p.x, y: p.y, sx: p.x, sy: p.y, moved: false, from: 'island' };
  }

  move(e: PointerEvent) {
    const d = this.drag;
    if (!d) return;
    d.x = e.clientX;
    d.y = e.clientY;
    if (d.from === 'island') {
      const p = this.local(e);
      d.x = p.x;
      d.y = p.y;
    }
    if (!d.moved && Math.hypot(d.x - d.sx, d.y - d.sy) > 9 && d.id >= 0) {
      d.moved = true;
      if (d.from === 'pen') this.liftGhost(d.id);
      this.voice(d.id, 'lift');
      this.sfx.cue('lift');
    }
    if (!d.moved) return;
    if (d.from === 'island') this.world.hold(d.id, d.x, d.y);
    else if (this.ghost) this.ghost.style.transform = `translate(${d.x - 36}px, ${d.y - 60}px) scale(1.15)`;
  }

  liftGhost(id: number) {
    const c = C.creatureById(this.s, id);
    if (!c) return;
    const img = document.createElement('img');
    img.className = 'drag-ghost';
    img.src = portrait(c.genome, 72);
    document.body.append(img);
    this.ghost = img;
  }

  /** canvas-local point of a viewport point */
  toLocal(x: number, y: number) {
    const r = this.canvas.getBoundingClientRect();
    return { x: x - r.left, y: y - r.top };
  }

  up(e: PointerEvent) {
    const d = this.drag;
    this.drag = null;
    this.ghost?.remove();
    this.ghost = null;
    if (!d) return;
    const p = d.from === 'pen' ? this.toLocal(e.clientX, e.clientY) : this.local(e);
    if (d.moved) {
      const tile = this.world.pickTile(p.x, p.y);
      const penTop = $('pen').getBoundingClientRect().top - 10;
      if (tile !== null && this.s.tiles[tile].owned) this.placeOn(d.id, tile);
      else if (e.clientY > penTop && d.from === 'island') this.act(C.place(this.s, d.id, null), () => this.penned(d.id));
      else this.voice(d.id, 'put');
      if (d.from === 'island') this.world.hold(null, 0, 0);
      this.renderPen();
      if (this.reveals.length) this.showReveal();
      return;
    }
    this.tappedAt = e.timeStamp;
    if (d.from === 'pen') {
      if (this.selected === d.id) this.openDetail(d.id);
      else this.selected = d.id;
      this.voice(d.id, 'tap');
      this.renderPen();
      return;
    }
    if (d.id >= 0) {
      this.pokes.set(d.id, this.clock);
      this.world.poke(d.id);
      this.voice(d.id, 'tap');
      haptic(8);
      this.openDetail(d.id);
      return;
    }
    const tile = this.world.pickTile(p.x, p.y);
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
      this.placeOn(id, tile);
      this.renderPen();
    }
  }

  placeOn(id: number, tile: number) {
    const c = C.creatureById(this.s, id);
    this.act(C.place(this.s, id, tile), () => {
      this.pokes.set(id, this.clock);
      this.world.burst('place', { tile }, c?.genome.element);
      const f = c ? C.biomeFactor(c.genome.element, this.s.tiles[tile].biome) : 1;
      this.sfx.cue(f > 1 ? 'placeGood' : f < 1 ? 'placeBad' : 'placePlain');
      this.voice(id, 'put', 0.12);
      haptic(12);
    });
  }

  /** a creature speaks from where it stands */
  voice(id: number, mood: Mood, delay = 0) {
    const c = C.creatureById(this.s, id);
    if (c) this.sfx.call(c.genome, mood, { delay, pan: this.panOf(id) });
  }

  penned(id: number) {
    this.sfx.cue('toPen');
    this.voice(id, 'put', 0.1);
  }

  act(r: C.ActionResult, ok?: () => void): boolean {
    if (!r.ok) {
      toast(r.error, { tone: 'rose' });
      this.sfx.cue('error');
      haptic(30);
      return false;
    }
    this.handle(r.events);
    ok?.();
    this.save();
    return true;
  }

  // ---------------------------------------------------------------- scene

  /** hands the island's state to the 3d world and draws a frame */
  sync(dt: number) {
    const { s, world } = this;
    const shown = [...s.tiles.keys()].filter((i) => s.tiles[i].owned).concat(C.buyable(s));
    world.setTiles(s.tiles, shown, 110, C.penned(s).length ? 294 : 214);
    world.setCreatures(s.creatures.filter((c) => c.tile !== null).map((c) => ({ id: c.id, genome: c.genome, tile: c.tile! })));
    world.setEggs(
      s.eggs
        .filter((e) => !C.inNest(e) && !this.held.has(e.id))
        .map((e) => {
          const total = e.from === 'splice' ? C.TUNE.spliceHatch : C.TUNE.eggHatch;
          return { id: e.id, genome: e.genome, crack: Math.min(1, Math.max(0, 1 - (e.hatchAt - s.t) / total)) };
        }),
    );
    const held = this.drag?.moved ? C.creatureById(s, this.drag.id) : null;
    const showFor = held ?? (this.selected !== null ? C.creatureById(s, this.selected) : null);
    const glows: { tile: number; kind: GlowKind }[] = [];
    if (showFor) {
      s.tiles.forEach((tile, i) => {
        if (!tile.owned) return;
        const f = C.biomeFactor(showFor.genome.element, tile.biome);
        glows.push({ tile: i, kind: f > 1 ? 'good' : f < 1 ? 'bad' : 'plain' });
      });
    } else if (s.bloom >= C.tileCost(s)) for (const i of C.buyable(s)) glows.push({ tile: i, kind: 'buy' });
    world.setGlows(glows);
    world.render(this.clock, dt);
    if (!this.sheetKind && $('reveal').classList.contains('hidden')) for (const c of s.creatures) if (c.tile !== null) this.bloomPop(c);
  }

  bloomPop(c: Creature) {
    const t = this.clock;
    const out = C.outputOf(this.s, c);
    if (out <= 0) return;
    const at = this.popAt.get(c.id) ?? t + (c.id % 7) * 0.4;
    if (t < at) {
      this.popAt.set(c.id, at);
      return;
    }
    this.popAt.set(c.id, t + 3);
    const p = this.screen({ id: c.id });
    if (p && !reducedFx()) floatText(p.x, p.y, `+${fmt(out * 3)}`, '#ffd6e4', 15);
  }

  // ---------------------------------------------------------------- sheets

  /** shows a sheet; reopening the same kind keeps its scroll and skips the entrance */
  openSheet(kind: string, html: string, mount?: () => void) {
    const sheet = $('sheet');
    const body = $('sheetBody');
    const open = !sheet.classList.contains('hidden') && !sheet.classList.contains('out');
    const same = open && kind === this.sheetKind;
    // a creature's page opens with its voice, the away card with its own chime
    if (!open && kind !== 'detail' && kind !== 'away') this.sfx.cue('sheetOpen');
    const top = same ? body.scrollTop : 0;
    clearTimeout(this.sheetTimer);
    this.unmountShowcase();
    if (this.sheetKind === 'away' && kind !== 'away') this.bloomHold = null;
    if (this.sheetKind === 'round' && kind !== 'round') this.releaseRound();
    this.sheetKind = kind;
    body.innerHTML = html;
    body.classList.toggle('same', same);
    body.scrollTop = top;
    sheet.classList.remove('hidden', 'out');
    $('scrim').classList.remove('hidden', 'out');
    document.querySelectorAll('.dock-btn').forEach((b) => b.classList.remove('on'));
    mount?.();
    $('hint').classList.add('hidden');
  }

  /** the player puts a sheet away */
  dismiss() {
    if (this.sheetKind !== 'away') this.sfx.cue('sheetClose');
    this.closeSheet();
  }

  closeSheet() {
    if (this.run && this.run.phase !== 'done' && this.sheetKind === 'exp') {
      toast('The expedition waits for you', { icon: 'map' });
    }
    if (this.sheetKind === 'away') this.landAway();
    if (this.sheetKind === 'round') this.releaseRound();
    this.sheetKind = '';
    this.unmountShowcase();
    const sheet = $('sheet');
    const scrim = $('scrim');
    if (!sheet.classList.contains('hidden')) {
      sheet.classList.add('out');
      scrim.classList.add('out');
      clearTimeout(this.sheetTimer);
      this.sheetTimer = window.setTimeout(() => {
        sheet.classList.add('hidden');
        scrim.classList.add('hidden');
        sheet.classList.remove('out');
        scrim.classList.remove('out');
      }, 220);
    }
    this.renderPen();
    if (this.reveals.length) this.showReveal();
  }

  /** runs the 3d turntable in a showcase slot when one is wired */
  mountShowcase(root: ParentNode, g: Genome, rarity: Rarity, hatch: boolean) {
    const slot = root.querySelector<HTMLElement>('.showcase-slot');
    const cv = slot?.querySelector<HTMLCanvasElement>('canvas.showcase');
    if (!this.showcase || !slot || !cv) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(slot.clientWidth * dpr);
    cv.height = Math.round(slot.clientHeight * dpr);
    cv.classList.remove('hidden');
    slot.querySelector('img.portrait')?.classList.add('hidden');
    this.unmountShowcase();
    this.stopShowcase = this.showcase(cv, g, { rarity, hatch });
  }

  unmountShowcase() {
    this.stopShowcase?.();
    this.stopShowcase = null;
  }

  /** viewport point of a tile's centre */
  tileScreen(tile: number): { x: number; y: number } {
    return this.screen({ tile }) ?? { x: innerWidth / 2, y: innerHeight / 2 };
  }

  /** viewport point of the nursery where incubating eggs sit */
  eggSpot(): { x: number; y: number } {
    const egg = this.s.eggs.find((e) => !C.inNest(e) && !this.held.has(e.id));
    return (egg && this.screen({ id: egg.id })) ?? { x: innerWidth / 2, y: innerHeight * 0.62 };
  }

  collectNest(from: HTMLElement) {
    const n = C.nestEggs(this.s).length;
    const p = centerOf(from);
    if (!this.act(C.collectNest(this.s))) return;
    this.sfx.cue('collectNest', { n });
    flyTo(p.x, p.y, this.eggSpot(), icon('egg'), n, () => this.sfx.cue('eggLand'));
    toast(`${plural(n, 'nest egg')} warming on the shore`, { icon: 'nest', tone: 'gold' });
    haptic(15);
  }

  showAway(secs: number, bloomBefore: number, hatched: number, names: string[], nest: number) {
    const gained = this.s.bloom - bloomBefore;
    this.bloomHold = bloomBefore;
    const stat = (ico: IconName, n: number, label: string, i: number) => `<div style="--i:${i}">${icon(ico)}<b>${n}</b>${label}</div>`;
    const stats = [
      hatched ? stat('egg', hatched, hatched === 1 ? 'egg hatched' : 'eggs hatched', 0) : '',
      names.length ? stat('sparkle', names.length, names.length === 1 ? 'new species' : 'new species', 1) : '',
      nest ? stat('nest', nest, nest === 1 ? 'egg in the nest' : 'eggs in the nest', 2) : '',
    ].join('');
    this.openSheet(
      'away',
      `${head('moon', 'night', 'While you were away', `${away(secs)} on ${islandName(this.s.seed)}`)}
      <div class="away-hero"><span class="big-ico">${icon('bloom')}</span><b id="awayBloom">0</b><span>Bloom gathered</span></div>
      ${stats ? `<div class="stats">${stats}${names.length ? `<div class="names">${names.join(' · ')}</div>` : ''}</div>` : ''}
      <div class="foot"><button id="awayOk" class="big">Lovely</button></div>`,
      () => {
        const t = new Ticker($('awayBloom'), fmt);
        t.set(0, true);
        setTimeout(() => t.set(gained), 350);
        this.sfx.cue('welcome');
        $('awayOk').onclick = () => this.closeSheet();
      },
    );
  }

  /** the away card's Bloom flies into the hud, which only then counts up */
  landAway() {
    const ico = document.querySelector('#sheetBody .away-hero .big-ico');
    const p = ico ? centerOf(ico) : { x: innerWidth / 2, y: innerHeight * 0.6 };
    flyTo(p.x, p.y, $('bloomPill'), icon('bloom'), 12, () => (this.bloomHold = null));
    this.landing('bloomLand', 12);
    haptic(20);
  }

  // eggs + nest
  openEggs() {
    const s = this.s;
    const nest = C.nestEggs(s);
    const nc = C.nestCap(s);
    this.openSheet(
      'eggs',
      `${head('egg', '', 'Eggs', `Wild eggs of the families you have met. Each hatches in ${C.TUNE.eggHatch} seconds.`)}
      <div class="grid eggs">${s.known
        .map((f) => {
          const g = C.wildGenome(C.rngFor(s.seed, 0x707276, C.FAMILIES.indexOf(f)), f);
          return `<button class="card" data-f="${f}">${pt(portrait(g, 76, true))}<div class="nm">${cap(f)}</div><div class="price" data-cost></div></button>`;
        })
        .join('')}</div>
      <div class="odds-line">${C.RARITIES.map((r) => `<span style="--rc:${RARITY_STYLE[r].color}"><b>${C.TUNE.wildOdds[r]}%</b>${RARITY_STYLE[r].label}</span>`).join('')}</div>
      <div class="pity">${icon('sparkle')}<span>${C.eggsToRare(s) === 1 ? 'Your next egg is <b>rare or better</b>' : `Rare or better within <b>${C.eggsToRare(s)} eggs</b>, guaranteed`}</span></div>
      <div class="sec">Nest</div>
      <div class="nest-box"><span class="big-ico">${icon('nest')}</span><div class="txt"><b>${nest.length} of ${nc} waiting</b><br>Creatures with the Nester gene lay eggs here, even while you are away.
        <div class="nest-slots">${Array.from({ length: nc }, (_, i) => `<b>${i < nest.length ? icon('egg') : ''}</b>`).join('')}</div></div></div>
      <div class="btn-row"><button id="nestUp" class="ghost">Bigger nest <span class="cost" id="nestCost"></span></button><button id="collect" class="big" ${nest.length ? '' : 'disabled'}>${nest.length ? `Hatch ${plural(nest.length, 'egg')}` : 'Nest is empty'}</button></div>
      <div class="tip">${icon('sparkle')}<span>Tap a glowing gold tile at the island's edge to grow the island.</span></div>`,
      () => {
        document.querySelectorAll<HTMLElement>('#sheetBody .card[data-f]').forEach((el) => {
          el.onclick = () => {
            const from = centerOf(el);
            const r = C.buyEgg(this.s, el.dataset.f as Family);
            if (!this.act(r)) return shake(el);
            haptic(15);
            this.sfx.cue('buyEgg');
            this.closeSheet();
            const to = this.eggSpot();
            flyTo(from.x, from.y, to, icon('egg'), 1, () => {
              confetti(to.x, to.y, PAL_GOLD, 14);
              ring(to.x, to.y, '#ffe9c9', 120);
              this.sfx.cue('eggLand');
            });
            toast('An egg is warming on the shore', { icon: 'egg', tone: 'gold' });
          };
        });
        $('collect').onclick = () => {
          this.collectNest($('collect'));
          this.closeSheet();
        };
        $('nestUp').onclick = () =>
          this.act(C.buyNest(this.s), () => {
            this.sfx.cue('nestUp');
            this.openEggs();
            const slots = document.querySelector('#sheetBody .nest-slots');
            if (slots) pulse(slots, 1.15);
            toast('A roomier nest', { icon: 'nest', tone: 'gold' });
          });
        this.refreshCosts();
      },
    );
  }

  refreshCosts() {
    const cost = C.eggCost(this.s);
    const short = this.s.bloom < cost;
    const key = `${fmt(cost)}${short}`;
    document.querySelectorAll<HTMLElement>('#sheetBody [data-cost]').forEach((el) => {
      if (el.dataset.k === key) return;
      el.dataset.k = key;
      el.innerHTML = `${icon('bloom')}${fmt(cost)}`;
      el.classList.toggle('short', short);
    });
    const n = document.getElementById('nestCost');
    if (n) {
      const nk = fmt(C.nestCost(this.s));
      if (n.dataset.k !== nk) {
        n.dataset.k = nk;
        n.innerHTML = `${icon('bloom')}${nk}`;
      }
      n.classList.toggle('short', this.s.bloom < C.nestCost(this.s));
    }
  }

  openBuyTile(tile: number) {
    const t = this.s.tiles[tile];
    const cost = C.tileCost(this.s);
    const plain = t.biome === 'plain';
    const ico: IconName | Element = plain ? 'meadow' : (t.biome as Element);
    const col = plain ? ['#d6f0a8', '#6fa844'] : [ELEMENT_COLORS[t.biome as Element].light, ELEMENT_COLORS[t.biome as Element].main];
    this.openSheet(
      'tile',
      `${head(ico, 'green', 'Grow the island', plain ? 'A plain meadow tile' : `A ${t.biome} tile`)}
      <div class="tile-show"><div class="hex" style="--hc:${col[0]};--hd:${col[1]}">${icon(ico)}</div>
        <div class="perks"><div class="perk">${icon('paw')}<span>Room for one more creature</span></div>${
          plain ? `<div class="perk">${icon('meadow')}<span>Any creature is happy here</span></div>` : `<div class="perk">${icon(ico)}<span>${cap(t.biome)} creatures gather twice as fast here</span></div>`
        }</div></div>
      <div class="foot"><button id="buyTile" class="big mint" ${this.s.bloom < cost ? 'disabled' : ''}>Buy for <span class="cost">${icon('bloom')}${fmt(cost)}</span></button></div>`,
      () =>
        ($('buyTile').onclick = () => {
          const at = this.tileScreen(tile);
          this.act(C.buyTile(this.s, tile), () => {
            this.closeSheet();
            this.world.burst('buy', { tile });
            this.sfx.cue('buyLand');
            const p = centerOf($('bloomPill'));
            flyTo(p.x, p.y + 12, at, icon('bloom'), 8, () => {
              confetti(at.x, at.y, PAL_MINT, 22);
              ring(at.x, at.y, '#d6ffb0', 170);
              this.sfx.cue('landGrown');
              haptic([10, 30, 25]);
            });
            toast('New land! The island grows', { icon: ico, tone: 'mint' });
          });
        }),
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
      if (o.F > 1) why.push('<span>own biome ×2</span>');
      if (o.F < 1) why.push('<span class="bad">wrong biome ×½</span>');
      if (o.T) why.push(`<span>tender neighbours +${o.T * 25}%</span>`);
      if (o.stars) why.push(`<span>${o.stars}★ +${o.stars * 10}%</span>`);
      if (o.U > 1) why.push(`<span>family ×${o.U}</span>`);
    }
    const entry = this.s.bestiary[C.speciesKey(g)];
    const output =
      c.tile === null
        ? `<div class="output idle"><span class="big-ico">${icon('paw')}</span><span>Resting in the pen: place it on a tile to gather Bloom</span></div>`
        : `<div class="output"><span class="big-ico">${icon('bloom')}</span><div><div class="v">${fmt(o.total)}<small>Bloom / s</small></div>${why.length ? `<div class="why">${why.join('')}</div>` : ''}</div></div>`;
    this.openSheet(
      'detail',
      `<div class="detail">
        <div class="stage" style="--rc:${RARITY_STYLE[o.rarity].color}">${showcaseSlot(portrait(g, 160))}</div>
        <canvas id="nameScript" class="script" height="28"></canvas>
        <h2>${nm.word}</h2>
        <div class="gloss">${nm.gloss}</div>
        <div class="tags">${rarityBadge(o.rarity)}${elementChip(g.element)}${starRow(entry?.stars ?? 0, C.MAX_STARS, 15)}</div>
        ${genesHtml(g)}
        ${output}
        <p class="lore">${creatureLore(this.s.seed, g)}</p>
        <div class="btn-row">
          <button id="dSplice" class="ghost">${icon('splice')}Splice</button>
          <button id="dMove" class="ghost">${c.tile === null ? `${icon('meadow')}Place` : `${icon('paw')}To pen`}</button>
          <button id="dRelease" class="ghost danger">Release <span class="cost">${icon('bloom')}${fmt(C.releaseRefund(this.s))}</span></button>
        </div>
      </div>`,
      () => {
        this.paintScript($<HTMLCanvasElement>('nameScript'), g, 28);
        this.mountShowcase($('sheetBody'), g, o.rarity, false);
        $('dSplice').onclick = () => {
          this.splA = id;
          this.splB = null;
          this.openSplicer();
        };
        $('dMove').onclick = () => {
          if (c.tile === null) {
            const free = C.freeTiles(this.s);
            if (!free.length) {
              this.sfx.cue('error');
              return toast('No free tile: grow the island or move someone to the pen', { tone: 'rose' });
            }
            this.selected = id;
            this.closeSheet();
            toast('Tap a tile, or drag it from the pen', { icon: 'paw' });
          } else {
            this.act(C.place(this.s, id, null), () => {
              this.penned(id);
              this.closeSheet();
            });
          }
        };
        $('dRelease').onclick = () => {
          const b = $('dRelease');
          if (b.dataset.sure) {
            const p = centerOf(b);
            this.act(C.release(this.s, id), () => {
              this.sfx.cue('release');
              this.landing('bloomLand', 5);
              this.closeSheet();
              flyTo(p.x, p.y, $('bloomPill'), icon('bloom'), 5);
            });
          } else {
            b.dataset.sure = '1';
            b.classList.add('sure');
            b.textContent = 'Sure? Tap again';
            this.sfx.cue('sure');
            haptic(20);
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
    if (s.creatures.length < 2) {
      this.sfx.cue('error');
      return toast('You need two creatures to splice', { icon: 'splice' });
    }
    for (const k of ['splA', 'splB'] as const) if (this[k] !== null && !C.creatureById(s, this[k]!)) this[k] = null;
    const a = this.splA !== null ? C.creatureById(s, this.splA) : undefined;
    const b = this.splB !== null ? C.creatureById(s, this.splB) : undefined;
    const odds = a && b ? C.spliceOdds(s, a.id, b.id) : null;
    const pod = (c: Creature | undefined, k: string) =>
      c
        ? `<button class="pod ${k} full" data-slot="${k}"><span class="dome" style="--rc:${ELEMENT_COLORS[c.genome.element].main}"><img src="${portrait(c.genome, 96)}" alt=""></span><span>${speciesName(s.seed, c.genome).word}</span></button>`
        : `<button class="pod ${k} empty" data-slot="${k}"><span class="dome"><span class="plus">${icon('plus')}</span></span><span>pick a creature</span></button>`;
    const full = s.charge >= C.CHARGE_MAX;
    let oddsHtml = '';
    if (odds && a && b) {
      const famCol = ['#ffc6a3', '#a9dcff'];
      const famBar = odds.families
        .map((f, i) => `<span style="--c:${famCol[i]};flex:1">${cap(f)} ${odds.families.length > 1 ? '50%' : ''}</span>`)
        .join('');
      const els = a.genome.element === b.genome.element ? [a.genome.element] : [a.genome.element, b.genome.element];
      const elBar = els
        .map((e) => `<span style="--c:${ELEMENT_COLORS[e].main};flex:1">${icon(e)}${ELEMENT_COLORS[e].label}${els.length > 1 ? ' 50%' : ''}</span>`)
        .join('');
      const mut = Math.round(odds.mutation * 100);
      const chim = Math.round(odds.chimera * 100);
      oddsHtml = `<div class="odds">
        <div class="orow"><label>Body</label><div class="bar">${famBar}</div></div>
        ${chim > 0 ? `<div class="orow"><label>Chimera</label><div class="bar"><span style="--c:#ffb3d6;flex:0 0 ${Math.max(chim, 18)}%">${chim}%</span></div></div>` : ''}
        <div class="orow"><label>Element</label><div class="bar">${elBar}</div></div>
        <div class="orow"><label>Mutation</label><div class="bar"><span style="--c:${mut >= 100 ? '#ffd257' : '#c785ff'};flex:0 0 ${Math.max(mut, 18)}%">${icon('sparkle')}${mut >= 100 ? 'Certain' : `${mut}%`}</span></div></div>
        <div class="orow"><label>Rarity</label><div class="rar-path">${rarityBadge(odds.rarity)}${
          odds.rarityMutated !== odds.rarity ? `${icon('arrow')}${rarityBadge(odds.rarityMutated)}<small>if it mutates</small>` : ''
        }</div></div>
        <div class="orow"><label>Genes</label>${odds.genes.length ? `<div class="genes" style="justify-content:flex-start">${odds.genes.map((x) => geneChip(x.trait, x.tier)).join('')}</div>` : '<span class="gloss">none certain</span>'}</div>
      </div>`;
    }
    this.openSheet(
      'splice',
      `${head('splice', 'violet', 'Splicer', 'Two creatures go in, one hybrid egg comes out. Both parents are used up.')}
      <div class="machine">${pod(a, 'a')}<div class="link${odds ? ' live' : ''}"><span class="beam"></span><span class="core">${icon('splice')}</span></div>${pod(b, 'b')}</div>
      ${oddsHtml}
      <div class="charge-row">
        <div class="charge${full ? ' full' : ''}">${full ? 'Charged: mutation certain' : 'Mutation charge'}<div class="cells">${Array.from({ length: C.CHARGE_MAX }, (_, i) => `<b class="${i < s.charge ? 'on' : ''}"></b>`).join('')}</div></div>
        <button id="infuse" class="ghost" ${full || s.essence < INFUSE ? 'disabled' : ''}>+1 for <span class="cost">${icon('essence')}${INFUSE}</span></button>
      </div>
      <div class="sec">Your creatures <span class="n">${s.creatures.length}</span></div>
      <div class="grid">${s.creatures
        .map((c) => {
          const sel = c.id === this.splA || c.id === this.splB;
          return `<button class="card rf-${C.rarityOf(c.genome)}${sel ? ' sel' : ''}" data-id="${c.id}">${sel ? `<span class="tick">${icon('check')}</span>` : ''}${pt(portrait(c.genome, 76))}
            <div class="nm">${speciesName(s.seed, c.genome).word}</div>${genesHtml(c.genome, true)}</button>`;
        })
        .join('')}</div>
      <div class="foot"><button id="doSplice" class="big violet" ${odds ? '' : 'disabled'}><i class="fill"></i><span>${odds ? `${icon('splice')}Splice` : 'Pick two creatures'}</span></button></div>`,
      () => {
        document.querySelectorAll<HTMLElement>('#sheetBody .card[data-id]').forEach((el) => {
          el.onclick = () => {
            const id = Number(el.dataset.id);
            if (id === this.splA) this.splA = null;
            else if (id === this.splB) this.splB = null;
            else if (this.splA === null) this.splA = id;
            else this.splB = id;
            this.sfx.cue(id === this.splA || id === this.splB ? 'select' : 'deselect');
            haptic(8);
            this.openSplicer();
          };
        });
        document.querySelectorAll<HTMLElement>('#sheetBody .pod.full').forEach((el) => {
          el.onclick = () => {
            if (el.dataset.slot === 'a') this.splA = null;
            else this.splB = null;
            this.sfx.cue('deselect');
            this.openSplicer();
          };
        });
        $('infuse').onclick = () => {
          if (this.s.essence < INFUSE || this.s.charge >= C.CHARGE_MAX) return;
          const p = centerOf($('essencePill'));
          this.s.essence -= INFUSE;
          this.s.charge++;
          this.openSplicer();
          const cells = document.querySelector('#sheetBody .charge .cells');
          if (cells) flyTo(p.x, p.y, cells, icon('essence'), 4);
          this.sfx.cue('infuse');
          haptic(12);
        };
        const btn = $('doSplice');
        btn.onclick = () => {
          const ia = this.splA;
          const ib = this.splB;
          if (ia === null || ib === null || btn.classList.contains('charging')) return;
          btn.classList.add('charging');
          document.querySelector('#sheetBody .machine')?.classList.add('fuse');
          haptic([8, 80, 8, 80, 8, 80, 30]);
          if (!reducedFx()) this.sfx.cue('charge');
          const core = document.querySelector('#sheetBody .core');
          const at = core ? centerOf(core) : { x: innerWidth / 2, y: innerHeight / 2 };
          setTimeout(
            () => {
              if (this.sheetKind !== 'splice' || this.splA !== ia || this.splB !== ib) return;
              const r = C.splice(this.s, ia, ib);
              if (r.ok && r.id !== undefined) this.spliced.add(r.id);
              this.splA = this.splB = null;
              if (r.ok) {
                ring(at.x, at.y, '#f1dcff', 240);
                confetti(at.x, at.y, PAL_SPLICE, 32);
                this.sfx.cue('burst');
                haptic(45);
                this.closeSheet();
                if (r.id !== undefined && this.s.eggs.some((e) => e.id === r.id)) {
                  toast('The hybrid egg is warming on the shore', { icon: 'egg', tone: 'violet' });
                  flyTo(at.x, at.y, this.eggSpot(), icon('egg'), 1, () => this.sfx.cue('eggLand'));
                }
              }
              this.act(r);
            },
            reducedFx() ? 120 : 700,
          );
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
    const entryCard = (e: C.BestiaryEntry, gloss: boolean) => {
      const nm = speciesName(s.seed, e.genome);
      return `<button class="card rf-${e.best}" data-key="${e.key}">${pt(portrait(e.genome, 76))}<div class="nm">${nm.word}</div>${gloss ? `<div class="gl">${nm.gloss}</div>` : ''}${stars(e.stars)}</button>`;
    };
    const sections = C.FAMILIES.map((f) => {
      const list = byFam.get(f) ?? [];
      const met = s.known.includes(f);
      if (!list.length && !met) {
        return `<div class="sec">${cap(f)}s <span class="n">not met yet</span></div>
          <div class="grid"><div class="card silhouette">${pt(portrait(C.wildGenome(C.rngFor(s.seed, 0x736c68, C.FAMILIES.indexOf(f)), f), 76))}<span class="q">?</span><div class="gl">found on expeditions</div></div></div>`;
      }
      return `<div class="sec">${cap(f)}s <span class="n">${plural(list.length, 'species')}</span></div>
        <div class="grid">${list.map((e) => entryCard(e, true)).join('')}${list.length ? '' : `<div class="card silhouette"><div class="pt"></div><span class="q">?</span><div class="gl">splice one to fill this page</div></div>`}</div>`;
    });
    const chim = byFam.get('chimera' as Family);
    if (chim?.length) sections.push(`<div class="sec">Chimeras <span class="n">${plural(chim.length, 'species')}</span></div><div class="grid">${chim.map((e) => entryCard(e, false)).join('')}</div>`);
    const met = s.known.length;
    this.openSheet(
      'book',
      `${head('book', 'blue', 'Bestiary', `${plural(entries.length, 'species')} found on ${islandName(s.seed)}. Make a species again for a star: +10% Bloom for its kind.`)}
      <div class="progress"><div class="track"><span style="width:${(met / C.FAMILIES.length) * 100}%"></span></div><b>${met}/${C.FAMILIES.length}</b><span class="gloss">families</span></div>
      ${sections.join('')}`,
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
        <div class="stage" style="--rc:${RARITY_STYLE[e.best].color}">${showcaseSlot(portrait(g, 160))}</div>
        <canvas id="nameScript" class="script" height="28"></canvas>
        <h2>${nm.word}</h2>
        <div class="gloss">${nm.gloss}</div>
        <div class="tags">${rarityBadge(e.best)}${elementChip(g.element)}${starRow(e.stars, C.MAX_STARS, 15)}</div>
        <div class="roots">${roots.map((r) => `<span>${r.syl}<i>${r.en}</i></span>`).join('')}</div>
        ${speciesLore(this.s.seed, g, 3)
          .map((l) => `<p class="lore">${l}</p>`)
          .join('')}
        <div class="btn-row"><button id="back" class="ghost">${icon('book')}Back to the bestiary</button></div>
      </div>`,
      () => {
        this.paintScript($<HTMLCanvasElement>('nameScript'), g, 28);
        this.mountShowcase($('sheetBody'), g, e.best, false);
        this.sfx.call(g, 'tap', { delay: 0.05 });
        $('back').onclick = () => this.openBook();
      },
    );
  }

  // expeditions
  openExpedition() {
    if (this.s.creatures.length < 3 && !this.run) {
      this.sfx.cue('error');
      return toast('You need three creatures for a team', { icon: 'map' });
    }
    if (this.run) return this.renderRun();
    const s = this.s;
    this.team = this.team.filter((id) => C.creatureById(s, id));
    const tier = (e: Element) => this.x.tiers[e] ?? 1;
    const busy = this.x.auto.length > 0;
    const elc = ELEMENT_COLORS[this.region].main;
    const seats = Array.from({ length: 3 }, (_, i) => {
      const c = this.team[i] !== undefined ? C.creatureById(s, this.team[i]) : undefined;
      return c
        ? `<span class="seat${c.genome.element === this.region ? ' edge' : ''}" style="--el:${elc}"><img src="${portrait(c.genome, 66)}" alt=""></span>`
        : `<span class="seat empty">${icon('plus')}</span>`;
    }).join('');
    this.openSheet(
      'exp',
      `${head('map', 'green', 'Expedition', 'Pick a region and a team of three. Every stop shows the odds before you choose.')}
      <div class="regions">${ELEMENTS.map(
        (e) =>
          `<button class="region${this.region === e ? ' sel' : ''}" data-region="${e}" style="--el:${ELEMENT_COLORS[e].main}"><span class="medal">${icon(e)}</span><span class="rt"><b>${regionName(s.seed, e, tier(e))}</b><span class="tierpips">${Array.from(
            { length: 5 },
            (_, i) => `<b class="${i < tier(e) ? 'on' : ''}"></b>`,
          ).join('')}<span>Tier ${tier(e)}</span></span></span></button>`,
      ).join('')}</div>
      <div class="sec">Team <span class="n">${this.team.length}/3 · ${ELEMENT_COLORS[this.region].label} creatures get an edge</span></div>
      <div class="team">${seats}</div>
      <div class="grid" style="margin-top:12px">${s.creatures
        .map((c) => {
          const sel = this.team.includes(c.id);
          const edge = c.genome.element === this.region ? `<span class="edge" style="--el:${elc}">${icon(c.genome.element)}</span>` : '';
          return `<button class="card rf-${C.rarityOf(c.genome)}${sel ? ' sel' : ''}" data-id="${c.id}">${sel ? `<span class="tick">${icon('check')}</span>` : ''}${edge}${pt(portrait(c.genome, 76))}<div class="nm">${speciesName(s.seed, c.genome).word}</div>${genesHtml(c.genome, true)}</button>`;
        })
        .join('')}</div>
      <div class="foot btn-row">
        <button id="auto" class="ghost" ${this.team.length === 3 && !busy ? '' : 'disabled'}>${icon('clock')}${busy ? 'Team out' : 'Auto 30m'}</button>
        <button id="go" class="big mint" style="flex:1.5" ${this.team.length === 3 ? '' : 'disabled'}>${this.team.length === 3 ? 'Set off' : `Pick ${3 - this.team.length} more`}</button>
      </div>`,
      () => {
        // the strip is rebuilt on every tap, so bring the chosen region back into view
        const sel = document.querySelector<HTMLElement>('#sheetBody .region.sel');
        if (sel) sel.parentElement!.scrollLeft = Math.max(0, sel.offsetLeft - (sel.parentElement!.clientWidth - sel.offsetWidth) / 2);
        document.querySelectorAll<HTMLElement>('#sheetBody [data-region]').forEach((el) => {
          el.onclick = () => {
            this.region = el.dataset.region as Element;
            this.sfx.cue('select');
            haptic(8);
            this.openExpedition();
          };
        });
        document.querySelectorAll<HTMLElement>('#sheetBody .card[data-id]').forEach((el) => {
          el.onclick = () => {
            const id = Number(el.dataset.id);
            if (this.team.includes(id)) this.team = this.team.filter((x) => x !== id);
            else if (this.team.length < 3) this.team.push(id);
            else {
              this.sfx.cue('error');
              return shake(document.querySelector('#sheetBody .team') ?? el);
            }
            this.sfx.cue(this.team.includes(id) ? 'select' : 'deselect');
            haptic(8);
            this.openExpedition();
          };
        });
        $('go').onclick = () => {
          const team = this.team.map((id) => C.creatureById(s, id)!.genome);
          this.run = X.newExpedition(s.seed, this.x.exp++, team, this.region, tier(this.region), s.known);
          this.lastOutcome = null;
          this.heartsBefore = -1;
          haptic([10, 40, 10]);
          this.sfx.cue('setOff');
          this.renderRun();
        };
        $('auto').onclick = () => {
          const team = this.team.map((id) => C.creatureById(s, id)!.genome);
          const r = X.autoRun(s.seed, this.x.exp++, team, this.region, tier(this.region), s.known);
          this.x.auto.push({ at: s.t + AUTO_SECS, region: this.region, loot: r.loot });
          this.save();
          this.closeSheet();
          this.sfx.cue('setOff');
          toast(`The team set off for ${regionName(s.seed, this.region)}; back in 30 minutes`, { icon: 'clock', tone: 'mint' });
        };
      },
    );
  }

  /** draws the running expedition; fresh = an outcome just came in */
  renderRun(fresh = false) {
    const r = this.run!;
    const s = this.s;
    const elc = ELEMENT_COLORS[r.region].main;
    const nodes = Array.from({ length: X.STOPS }, (_, i) => {
      const special = X.BOON_STOPS.includes(i) ? 'sparkle' : i === X.NEST_STOP ? 'nest' : '';
      const cls = i < r.stop || r.phase === 'done' ? 'done' : i === r.stop ? 'now' : '';
      const inner = cls === 'done' ? icon('check') : special ? icon(special) : cls === 'now' ? icon('paw') : '';
      return `<span class="node ${cls}${special ? ' special' : ''}">${inner}</span>`;
    }).join('');
    const prog = Math.min(1, (r.phase === 'done' ? X.STOPS - 1 : r.stop) / (X.STOPS - 1));
    const before = this.heartsBefore;
    const hearts = Array.from({ length: X.STAMINA }, (_, i) =>
      i < r.stamina ? icon('heart') : `<span class="${fresh && i < before ? 'lost' : ''}">${icon('heartEmpty')}</span>`,
    ).join('');
    const lootChips = (l: X.Loot) =>
      [
        l.essence ? `<span class="chip gold">${icon('essence')}+${l.essence}</span>` : '',
        ...l.genes.map((g) => `<span class="chip gold">${icon('vial')}${cap(g.trait)} ${ROMAN[g.tier]}</span>`),
        ...l.eggs.map((g) => `<span class="chip gold">${icon('egg')}${cap(g.family)} egg</span>`),
      ].join('');
    const lo = this.lastOutcome;
    const out = lo
      ? `<div class="outcome ${lo.ok ? 'win' : 'lose'}${fresh ? ' fresh' : ''}"><span class="stamp">${icon(lo.ok ? 'check' : 'close')}</span><div><span class="h">${lo.ok ? 'Success!' : 'Setback'}<small>${lo.odds}% chance</small></span>${lo.text}${
          lo.got && (lo.got.essence || lo.got.genes.length || lo.got.eggs.length) ? `<div class="chips" style="display:flex;flex-wrap:wrap;gap:5px;margin-top:6px">${lootChips(lo.got)}</div>` : ''
        }</div></div>`
      : '';
    const rewardChip = (w: X.Reward) =>
      w.k === 'essence'
        ? `<span class="chip gold">${icon('essence')}${w.n} Essence</span>`
        : w.k === 'gene'
          ? `<span class="chip gold">${icon('vial')}${cap(w.gene.trait)} ${ROMAN[w.gene.tier]}</span>`
          : `<span class="chip gold">${icon('egg')}${cap(w.genome.family)} egg</span>`;
    let body = '';
    if (r.phase === 'cards') {
      body = `<div class="choices">${X.choices(r)
        .map((c, i) => {
          const trait = X.KIND_TRAIT[c.kind];
          return `<button class="choice" data-i="${i}" style="--kc:${TRAIT_COLOR[trait]};--i:${i}"><span class="ki">${icon(trait)}</span><span class="t">${c.title}</span><span class="d">${c.text}</span><span class="chips"><span class="chip">${icon(trait)}${cap(c.kind)} · ${cap(trait)}</span>${rewardChip(c.reward)}</span>${oddsRing(c.odds, i)}</button>`;
        })
        .join('')}</div>`;
    } else if (r.phase === 'boon') {
      body = `<div class="sec">Choose a boon for this run</div><div class="choices">${X.boons(r)
        .map((b, i) => `<button class="choice" data-i="${i}" style="--kc:#ffd257;--i:${i}"><span class="ki">${icon('sparkle')}</span><span class="t">${b.title}</span><span class="d">${b.text}</span></button>`)
        .join('')}</div>`;
    } else if (r.phase === 'nest') {
      body = `<div class="sec">A wild nest! Take one prize home</div><div class="choices">${X.nestPrizes(r)
        .map(
          (p, i) =>
            `<button class="choice" data-i="${i}" style="--kc:${p.k === 'egg' ? '#ffc07a' : p.k === 'essence' ? '#7fd0ff' : '#c785ff'};--i:${i}"><span class="ki">${
              p.k === 'egg' ? `<img src="${portrait(p.genome, 44, true)}" alt="">` : icon(p.k === 'essence' ? 'essence' : 'vial')
            }</span><span class="t">${p.title}</span><span class="d">${
              p.k === 'egg'
                ? `${cap(p.genome.family)} egg${s.known.includes(p.genome.family) ? '' : ' · a family you have not met!'}`
                : p.k === 'essence'
                  ? `${p.n} Essence`
                  : `${cap(p.gene.trait)} ${ROMAN[p.gene.tier]} sample`
            }</span></button>`,
        )
        .join('')}</div>`;
    } else {
      const l = X.finish(r).loot;
      const limped = r.stamina <= 0;
      const tiles = [
        `<div style="--i:0">${icon('essence')}<b>${l.essence}</b>Essence</div>`,
        l.genes.length ? `<div style="--i:1">${icon('vial')}<b>${l.genes.length}</b>${l.genes.length === 1 ? 'gene sample' : 'gene samples'} (+${this.geneEssence(l)} Essence)</div>` : '',
        l.eggs.length ? `<div style="--i:2"><img src="${portrait(l.eggs[0], 44, true)}" alt=""><b>${l.eggs.length}</b>${l.eggs.map((g) => cap(g.family)).join(', ')} ${l.eggs.length === 1 ? 'egg' : 'eggs'}</div>` : '',
      ].join('');
      body = `<div class="done-banner${limped ? ' limp' : ''}">${limped ? 'The team limped home' : 'Expedition complete!'}</div>
        <div class="loot">${tiles}</div>
        <div class="foot"><button id="home" class="big mint">${icon('house')}Bring it home</button></div>`;
    }
    this.openSheet(
      'exp',
      `<div class="run-head" style="--el:${elc}"><span class="medal">${icon(r.region)}</span><div class="tt"><h2>${regionName(s.seed, r.region, r.tier)}</h2><div class="stamina">${hearts}</div></div></div>
      <div class="trail"><span class="prog" style="width:calc(${prog * 100}% - ${prog * 20}px)"></span>${nodes}</div>${out}${body}
      ${r.phase !== 'done' ? `<button id="retreat" class="ghost">${icon('house')}Head home now</button>` : ''}`,
      () => {
        $('sheetBody').scrollTop = 0;
        document.querySelectorAll<HTMLElement>('#sheetBody .choice').forEach((el) => {
          el.onclick = () => {
            const i = Number(el.dataset.i);
            const at = centerOf(el);
            this.heartsBefore = r.stamina;
            this.sfx.cue('pick');
            const phase = r.phase;
            if (phase === 'cards') this.lastOutcome = X.pick(r, i);
            else {
              X.act(r, i);
              this.lastOutcome = null;
            }
            this.renderRun(true);
            const lo2 = this.lastOutcome as X.StopLog | null;
            this.sfx.cue(!lo2 ? 'boon' : lo2.ok ? 'success' : 'setback', { delay: 0.1 });
            if (r.phase === 'done') this.sfx.cue(r.stamina > 0 ? 'finish' : 'limp', { delay: 0.8 });
            const o = document.querySelector('#sheetBody .outcome .stamp');
            if (lo2 && o) {
              const p = centerOf(o);
              if (lo2.ok) {
                confetti(p.x, p.y, PAL_MINT, 16);
                haptic(20);
              } else {
                shake($('sheet'), 8);
                haptic([40, 40, 60]);
              }
            } else if (phase !== 'cards') {
              confetti(at.x, at.y, PAL_GOLD, 14);
              haptic(15);
            }
          };
        });
        document.getElementById('retreat')?.addEventListener('click', () => {
          X.retreat(r);
          this.lastOutcome = null;
          this.sfx.cue('finish');
          this.renderRun();
        });
        document.getElementById('home')?.addEventListener('click', () => {
          const from = centerOf($('home'));
          const rw = X.finish(r);
          this.bank(rw.loot);
          if (!rw.limped && r.stop >= X.NEST_STOP) this.x.tiers[r.region] = Math.min(5, (this.x.tiers[r.region] ?? 1) + 1);
          this.run = null;
          this.lastOutcome = null;
          this.save();
          this.closeSheet();
          const total = rw.loot.essence + this.geneEssence(rw.loot);
          this.sfx.cue('home');
          if (total) this.landing('essenceLand', 3 + Math.round(total / 8));
          if (total) flyTo(from.x, from.y, $('essencePill'), icon('essence'), Math.min(12, 3 + Math.round(total / 8)));
          if (rw.loot.eggs.length) flyTo(from.x, from.y, this.eggSpot(), icon('egg'), rw.loot.eggs.length, () => this.sfx.cue('eggLand'));
          toast(`+${total} Essence banked`, { icon: 'essence', tone: 'mint' });
          haptic([15, 40, 25]);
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
        this.sfx.cue('newFamily', { delay: 0.6 });
        toast(`New family: ${cap(g.family)}s! Their eggs are in the shop now`, { icon: 'sparkle', tone: 'gold', ms: 3600 });
      }
    }
  }

  // ---------------------------------------------------------------- rounds

  /** the next round's team: the last one picked, topped up with the rarest */
  pickedTeam(): number[] {
    const s = this.s;
    const need = Math.min(TEAM, s.creatures.length);
    const team = this.roundTeam.filter((id, i, a) => C.creatureById(s, id) && a.indexOf(id) === i).slice(0, need);
    for (const c of this.byRarity()) if (team.length < need && !team.includes(c.id)) team.push(c.id);
    return team;
  }

  byRarity(): Creature[] {
    return [...this.s.creatures].sort((a, b) => C.rarityRank(C.rarityOf(b.genome)) - C.rarityRank(C.rarityOf(a.genome)) || a.id - b.id);
  }

  /** the team picker: who drops in, in what order, and the move each brings */
  openPlay() {
    const s = this.s;
    if (!s.creatures.length) {
      this.sfx.cue('error');
      return toast('Wait for your first egg to hatch', { icon: 'egg' });
    }
    if (this.sheetKind !== 'play') this.roundTeam = this.pickedTeam();
    const team = this.roundTeam;
    const need = Math.min(TEAM, s.creatures.length);
    const movesOf = (g: Genome) => (g.chimera ? [g.family, g.chimera] : [g.family]).map((f) => MOVE_INFO[f]);
    const slots = Array.from({ length: need }, (_, i) => {
      const c = team[i] !== undefined ? C.creatureById(s, team[i]) : undefined;
      if (!c) return `<div class="slot empty"><span class="no">${i + 1}</span><span class="ph">${icon('plus')}</span><span class="mv"><small>Tap a creature below</small></span></div>`;
      const moves = movesOf(c.genome);
      const perks = [
        ...(C.rarityRank(C.rarityOf(c.genome)) >= C.rarityRank('epic') ? [`${cap(C.rarityOf(c.genome))}: ${EPIC_INFO}`] : []),
        ...c.genome.genes.flatMap((x) => (GENE_INFO[x.trait] ? [`${cap(x.trait)}: ${GENE_INFO[x.trait]}`] : [])),
      ];
      return `<button class="slot rf-${C.rarityOf(c.genome)}" data-id="${c.id}"><span class="no">${i + 1}</span><img src="${portrait(c.genome, 52)}" alt="">
        <span class="mv"><b>${moves.map((m) => m.name).join(' + ')}</b><small>${moves.map((m) => m.does).join('. ')}</small>${perks.length ? `<em>${perks.join(' · ')}</em>` : ''}</span><span class="x">${icon('close')}</span></button>`;
    }).join('');
    const cards = this.byRarity()
      .map((c) => {
        const at = team.indexOf(c.id);
        const r = C.rarityOf(c.genome);
        return `<button class="card pick rf-${r}${at >= 0 ? ' sel' : ''}" data-id="${c.id}">${at >= 0 ? `<span class="tick">${at + 1}</span>` : ''}${pt(portrait(c.genome, 76))}
          <div class="nm">${speciesName(s.seed, c.genome).word}</div>${rarityBadge(r)}<div class="moves">${movesOf(c.genome)
            .map((m) => `<span>${m.name}</span>`)
            .join('')}</div></button>`;
      })
      .join('');
    const ready = team.length === need;
    const best = store.load<number>('shoveBest', 0);
    const daily = loadDaily(makeStore('menagerie.shove.'));
    this.openSheet(
      'play',
      `${head('play', 'gold', 'Pick your team', 'Fling them in to shove the wild ones off the island.')}
      <div class="lineup">${slots}</div>
      <div class="tip">${icon('star')}<span>Stars at ${STARS.map((p) => p.toLocaleString('en-US')).join(', ')} points. Each star brings an egg home, and so does the creature you fuse.${best ? ` Best: <b>${best.toLocaleString('en-US')}</b>` : ''}</span></div>
      <a class="daily-row" href="./shove.html?daily">${icon('star')}<span><b>Today's round</b><small>One team for everyone, all day${daily ? ` · your best ${daily.score.toLocaleString('en-US')}` : ''}</small></span></a>
      <div class="sec">Your creatures <span class="n">${s.creatures.length}</span></div>
      <div class="grid">${cards}</div>
      <div class="foot"><button id="goRound" class="big gold" ${ready ? '' : 'disabled'}>${ready ? `${icon('play')}Go` : `Pick ${plural(need - team.length, 'more creature')}`}</button></div>`,
      () => {
        const pickOne = (id: number) => {
          const t = this.roundTeam;
          if (t.includes(id)) this.roundTeam = t.filter((x) => x !== id);
          else if (t.length < need) t.push(id);
          // a full team swaps out the last pick, so a change is one tap
          else t[need - 1] = id;
          store.save('roundTeam', this.roundTeam);
          this.sfx.cue(this.roundTeam.includes(id) ? 'select' : 'deselect');
          if (this.roundTeam.includes(id)) this.voice(id, 'tap', 0.05);
          haptic(8);
          this.openPlay();
        };
        document.querySelectorAll<HTMLElement>('#sheetBody .card[data-id], #sheetBody .slot[data-id]').forEach((el) => {
          el.onclick = () => pickOne(Number(el.dataset.id));
        });
        const go = $('goRound');
        go.onclick = () => {
          if (go.classList.contains('charging')) return;
          const t = C.bookRound(this.s, this.roundTeam);
          if ('error' in t) {
            this.sfx.cue('error');
            return toast(t.error, { tone: 'rose' });
          }
          go.classList.add('charging');
          $('playBtn').classList.add('going');
          store.save(TICKET_KEY, t);
          this.save();
          this.sfx.cue('setOff');
          haptic([10, 40, 10]);
          setTimeout(() => location.assign('./shove.html'), reducedFx() ? 0 : 320);
        };
      },
    );
  }

  /** banks a result the round page left; a stale one is just cleared */
  bankResult(res: Result) {
    const r = C.bankRound(this.s, res);
    store.save(RESULT_KEY, null);
    if (!r.ok) return;
    for (const id of r.eggs) this.held.add(id);
    if (r.fused !== null) this.fused.add(r.fused);
    this.roundEvents = r.events;
    this.save();
    this.showRoundReward(res, r);
  }

  showRoundReward(res: Result, r: Extract<C.BankResult, { ok: true }>) {
    const s = this.s;
    const eggs = r.eggs.flatMap((id) => s.eggs.filter((e) => e.id === id));
    const fused = eggs.find((e) => e.id === r.fused);
    const wild = eggs.filter((e) => e !== fused);
    const title = r.stars === STARS.length ? 'Perfect round!' : r.stars ? 'Round over' : 'So close';
    const starRowHtml = STARS.map((_, i) => `<span class="rs${i < r.stars ? ' on' : ''}" style="--i:${i}">${icon(i < r.stars ? 'star' : 'starEmpty')}</span>`).join('');
    const next = r.stars < STARS.length ? `${(STARS[r.stars] - res.score).toLocaleString('en-US')} more for the next star` : 'Every star!';
    const stat = (ico: IconName, n: number, label: string, i: number) => `<div style="--i:${i}">${icon(ico)}<b>${n}</b>${label}</div>`;
    const eggCards = [
      ...wild.map((e, i) => `<div class="rw-egg" style="--i:${i}">${pt(portrait(e.genome, 64, true), true)}<div class="nm">${cap(e.genome.family)}</div></div>`),
      ...(fused
        ? [`<div class="rw-egg fused" style="--i:${wild.length}">${pt(portrait(fused.genome, 64))}<div class="nm">${speciesName(s.seed, fused.genome).word}</div><span class="badge mut">fused</span></div>`]
        : []),
    ].join('');
    this.openSheet(
      'round',
      `<div class="rw">
        <div class="rw-title">${title}</div>
        <div class="rw-stars">${starRowHtml}</div>
        <div class="rw-score"><b>${Math.max(0, Math.floor(res.score)).toLocaleString('en-US')}</b><span>points · ${next}</span></div>
      </div>
      <div class="stats">${stat('paw', res.outs, 'shoved off', 0)}${stat('sparkle', res.bestCombo, 'best combo', 1)}${stat('splice', res.fusions, res.fusions === 1 ? 'fusion' : 'fusions', 2)}</div>
      <div class="sec">Coming home <span class="n">${plural(eggs.length, 'egg')}</span></div>
      ${eggs.length ? `<div class="rw-eggs">${eggCards}</div>` : `<div class="tip">${icon('egg')}<span>No eggs this time. ${STARS[0].toLocaleString('en-US')} points brings the first one.</span></div>`}
      ${fused ? `<div class="rw-call">${icon('sparkle')}<span>Your fused ${speciesName(s.seed, fused.genome).word} hatches on the island</span></div>` : ''}
      <div class="foot btn-row"><button id="rwAgain" class="ghost">${icon('play')}Again</button><button id="rwOk" class="big" style="flex:1.7">${eggs.length ? 'Collect' : 'Back to the island'}</button></div>`,
      () => {
        if (r.stars) this.sfx.cue('finish', { delay: 0.2 });
        document.querySelectorAll<HTMLElement>('#sheetBody .rs.on').forEach((el, i) => {
          setTimeout(() => {
            if (this.sheetKind !== 'round') return;
            const p = centerOf(el);
            this.sfx.cue('star', { n: i + 1 });
            confetti(p.x, p.y, PAL_GOLD, i === STARS.length - 1 ? 28 : 12);
            haptic(15);
          }, 450 + i * 380);
        });
        $('rwOk').onclick = () => this.collectRound(r);
        $('rwAgain').onclick = () => {
          this.collectRound(r);
          setTimeout(() => !this.sheetKind && this.openPlay(), reducedFx() ? 0 : 900);
        };
      },
    );
  }

  /** the reward card's eggs start warming on the shore, however the card was put away */
  releaseRound() {
    for (const e of this.s.eggs) if (this.held.delete(e.id)) e.hatchAt = this.s.t + C.TUNE.eggHatch;
    this.save();
    const ev = this.roundEvents;
    this.roundEvents = [];
    this.handle(ev);
  }

  /** the round's eggs fly from the card to the shore */
  collectRound(r: Extract<C.BankResult, { ok: true }>) {
    const from = [...document.querySelectorAll<HTMLElement>('#sheetBody .rw-egg')].map((el) => centerOf(el));
    this.closeSheet();
    if (!r.eggs.length) return;
    this.sync(0);
    const to = this.eggSpot();
    from.forEach((p, i) =>
      flyTo(p.x, p.y, to, icon('egg'), 1, () => {
        this.sfx.cue('eggLand');
        if (i === from.length - 1) {
          confetti(to.x, to.y, PAL_GOLD, 16);
          ring(to.x, to.y, '#ffe9c9', 130);
        }
      }),
    );
    this.sfx.cue('buyEgg');
    toast(`${plural(r.eggs.length, 'egg')} warming on the shore`, { icon: 'egg', tone: 'gold' });
    haptic([15, 40, 25]);
  }

  // ---------------------------------------------------------------- reveal

  showReveal() {
    const el = $('reveal');
    if (!el.classList.contains('hidden')) return;
    const next = this.reveals.shift();
    if (!next) return;
    const s = this.s;
    const c = C.creatureById(s, next.id);
    const g = next.genome;
    const nm = speciesName(s.seed, g);
    const r = C.rarityOf(g);
    const big = r === 'epic' || r === 'mythic';
    const entry = s.bestiary[C.speciesKey(g)];
    const tile = c?.tile !== null && c?.tile !== undefined ? s.tiles[c.tile] : null;
    const where = tile
      ? `${icon(tile.biome === 'plain' ? 'meadow' : (tile.biome as Element))}Settled on ${tile.biome === 'ember' ? 'an' : 'a'} ${tile.biome === 'plain' ? 'meadow' : tile.biome} tile`
      : `${icon('paw')}Resting in the pen: drag it onto a tile`;
    const kicker = next.fused
      ? `${icon('play')}Home from the round${next.newSpecies ? ' · new species' : ''}`
      : next.newSpecies
        ? `${icon('sparkle')}New species`
        : `${icon('star')}Another of its kind`;
    el.innerHTML = `<div class="rv rv-${r}">
      <div class="rv-dim"></div>
      <div class="rv-rays"></div>${big ? '<div class="rv-rays rv-rays2"></div>' : ''}
      <div class="rv-flash"></div>
      <canvas class="burst"></canvas>
      <div class="rv-inner">
        <div class="rv-kicker rv-in" style="--d:.15s">${kicker}</div>
        <div class="rv-stage"><div class="rv-halo"></div>${big ? `<div class="rv-orbit">${icon('sparkle')}${icon('sparkle')}${icon('sparkle')}${icon('sparkle')}</div>` : ''}<div class="rv-floor"></div>${showcaseSlot(portrait(g, 236))}</div>
        <canvas class="script rv-in rv-script"></canvas>
        <h1 class="rv-name">${[...nm.word].map((ch, i) => `<span class="ch" style="--i:${i}">${ch}</span>`).join('')}</h1>
        <div class="rv-gloss rv-in">${nm.gloss}</div>
        <div class="rv-banner">${RARITY_STYLE[r]?.label ?? r}${g.mutations && next.spliced ? '<span class="badge mut">mutated</span>' : ''}</div>
        ${!next.newSpecies && entry?.stars ? `<div class="rv-in" style="--d:1.15s;margin:-4px 0 8px">${starRow(entry.stars, C.MAX_STARS, 18)}</div>` : ''}
        ${genesHtml(g)}
        <p class="lore rv-in">${creatureLore(s.seed, g)}</p>
        <div class="rv-where rv-in">${where}</div>
        <div class="actions rv-in"><button id="revealOk" class="big">Wonderful</button></div>
      </div>
    </div>`;
    el.classList.remove('hidden', 'out');
    const rv = el.querySelector<HTMLElement>('.rv')!;
    const stage = el.querySelector<HTMLElement>('.rv-stage')!;
    const er = el.getBoundingClientRect();
    const sr = stage.getBoundingClientRect();
    const cx = sr.left - er.left + sr.width / 2;
    const cy = sr.top - er.top + sr.height / 2;
    rv.style.setProperty('--cy', `${cy}px`);
    this.paintScript(el.querySelector('canvas.script') as HTMLCanvasElement, g, 30);
    this.mountShowcase(stage, g, r, true);
    const burst = el.querySelector('canvas.burst') as HTMLCanvasElement;
    const bw = er.width;
    const bh = er.height;
    burst.width = bw * this.dpr;
    burst.height = bh * this.dpr;
    const bc = burst.getContext('2d')!;
    const t0 = performance.now() + 250;
    const anim = (now: number) => {
      if (el.classList.contains('hidden') || !burst.isConnected) return;
      const k = Math.min(1, Math.max(0, (now - t0) / 1100));
      bc.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      bc.clearRect(0, 0, bw, bh);
      if (now >= t0) drawHatchBurst(bc, cx, cy + sr.height * 0.12, sr.width * 0.75, k, g.element);
      if (k < 1) requestAnimationFrame(anim);
    };
    requestAnimationFrame(anim);
    const ox = er.left + cx;
    const oy = er.top + cy;
    const color = RARITY_STYLE[r]?.color ?? '#fff';
    let heard = false;
    this.sfx.cue('inhale');
    const fx = setTimeout(() => {
      heard = this.sfx.reveal(g, r);
      ring(ox, oy, color, big ? 320 : 220);
      confetti(ox, oy, big ? [color, '#fff', '#ff8db2', '#7fd0ff', '#ffd257'] : [color, '#fff', '#ffe9c9'], big ? 36 : 14);
      haptic(big ? [30, 60, 30, 60, 90] : 25);
    }, 330);
    const fx2 = r === 'mythic' ? setTimeout(() => confetti(ox, oy - 60, ['#ffd257', '#ff8db2', '#c785ff', '#7fd0ff', '#7ef0c8'], 30), 1150) : 0;
    // a tap during the entrance hurries it along
    rv.onclick = (e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      rv.classList.add('rv-skip');
    };
    const ok = $('revealOk');
    ok.onclick = () => {
      ok.removeAttribute('id');
      // the first egg hatches before any tap may start audio, so it says hello now
      if (!heard) this.sfx.call(g, 'hatch');
      clearTimeout(fx);
      clearTimeout(fx2);
      this.unmountShowcase();
      el.classList.add('out');
      setTimeout(() => {
        el.classList.add('hidden');
        el.classList.remove('out');
        el.innerHTML = '';
        this.renderPen();
        if (this.reveals.length && !this.sheetKind) this.showReveal();
      }, 200);
    };
  }

  // ---------------------------------------------------------------- menu

  showMenu(onNew: () => void) {
    const s = this.s;
    const placed = s.creatures.filter((c) => c.tile !== null).length;
    const stat = (ico: IconName, n: number, label: string, i: number) => `<div style="--i:${i}">${icon(ico)}<b>${n}</b>${label}</div>`;
    this.openSheet(
      'menu',
      `${head('meadow', 'green', islandName(s.seed), `Seed ${s.seed} · offline time counts in full, so close it and come back later.`)}
      <div class="stats">${stat('paw', s.creatures.length, `creatures, ${placed} placed`, 0)}${stat('book', Object.keys(s.bestiary).length, 'species', 1)}${stat('splice', s.splices, s.splices === 1 ? 'splice' : 'splices', 2)}</div>
      <button id="soundBtn" class="switch" role="switch" aria-checked="${this.sfx.on}"><span>Sound</span><i></i></button>
      <div class="btn-row"><button id="newIsland" class="ghost danger">New island</button><button id="closeMenu" class="big">Back</button></div>
      <a class="menu-link" href="../">${icon('house')}All games</a>
      <p class="credit">Sounds made from the Versilian Community Sample Library and VSCO 2 Community Edition by Versilian Studios (CC0).</p>`,
      () => {
        $('closeMenu').onclick = () => this.dismiss();
        $('soundBtn').onclick = () => {
          this.sfx.setOn(!this.sfx.on);
          $('soundBtn').setAttribute('aria-checked', String(this.sfx.on));
          this.sfx.cue('toggle');
        };
        $('newIsland').onclick = () => {
          const b = $('newIsland');
          if (b.dataset.sure) {
            this.closeSheet();
            onNew();
          } else {
            b.dataset.sure = '1';
            b.classList.add('sure');
            b.textContent = 'Sure? Tap again';
            this.sfx.cue('sure');
            haptic(20);
          }
        };
      },
    );
  }
}

/** a 3d turntable of g on cv until the returned stop is called */
function runShowcase(cv: HTMLCanvasElement, g: Genome, opts: { rarity: Rarity; hatch: boolean }): () => void {
  const sc = createShowcase(cv);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  sc.resize(cv.width / dpr, cv.height / dpr, dpr);
  sc.show(g, opts);
  let last = performance.now();
  let raf = 0;
  const t0 = last;
  const tick = (now: number) => {
    sc.render((now - t0) / 1000, Math.min(0.1, (now - last) / 1000));
    last = now;
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return () => {
    cancelAnimationFrame(raf);
    sc.dispose();
  };
}
