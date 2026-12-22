import '@fontsource/fredoka/latin-500.css';
import '@fontsource/fredoka/latin-600.css';
import '@fontsource/nunito/latin-500.css';
import '@fontsource/nunito/latin-700.css';
import { dailySeed, enterDaily, leaveDaily, prettyDay, recordDaily, todayKey, wantsDaily } from '../../shared/daily';
import { installErrorOverlay } from '../../shared/debug';
import { randomSeed } from '../../shared/rng';
import { reducedFx } from '../../shared/settings';
import { makeStore } from '../../shared/storage';
import { Sound } from '../audio';
import type { Genome } from '../core';
import { speciesName } from '../core/names';
import { portrait } from '../three/creature';
import { floatText, haptic, pulse } from '../ui/fx';
import { HZ, MOVERS, ROUND, canLaunch, dailyTeam, fuseNeed, fuseReady, launch, move, movesOf, newRound, starter, starterTeam, step, tapsOf, type Ev, type Mover, type Round } from './core';
import { MOVE_INFO, RESULT_KEY, STARS, TICKET_KEY, starsFor, type Result, type Ticket } from './link';
import { createView, type Aim } from './view';

installErrorOverlay();

const $ = (id: string) => document.getElementById(id)!;
const store = makeStore('menagerie.');
const dailyStore = makeStore('menagerie.shove.');
const sfx = new Sound();
sfx.attach();
const canvas = $('board') as HTMLCanvasElement;
const view = createView(canvas);

const ICONS: Record<Mover, string> = {
  hopper: 'M4 17c2-9 7-12 9-12s5 3 7 12M9 20h8',
  glider: 'M3 9c5-3 8 0 9 5 1-5 4-8 9-5-3 1-5 4-9 10C8 13 6 10 3 9z',
  burrower: 'M3 12h5m8 0h5M8 12c0 6 8 6 8 0M12 9V3m-3 3 3-3 3 3',
  stalker: 'M4 12h11m-4-5 5 5-5 5M19 5v14',
  crawler: 'M13 12a1.5 1.5 0 1 1-1.5-1.5A3.5 3.5 0 1 1 8 14a5.5 5.5 0 1 1 5.5 3.5',
  swimmer: 'M3 9c3-3 6 3 9 0s6-3 9 0M3 15c3-3 6 3 9 0s6-3 9 0',
  bloomer: 'M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM12 3v4m0 10v4M3 12h4m10 0h4M6 6l2.5 2.5m7 7L18 18M6 18l2.5-2.5m7-7L18 6',
  drifter: 'M12 21V10m-4 4 4-4 4 4M6 6c3-3 9-3 12 0',
};
const MOVES = Object.fromEntries(MOVERS.map((m) => [m, { ...MOVE_INFO[m], icon: ICONS[m] }])) as Record<Mover, { name: string; does: string; icon: string }>;

const q = new URLSearchParams(location.search);
type Mode = { k: 'ticket'; t: Ticket } | { k: 'daily'; day: string } | { k: 'practice' };
function modeNow(): Mode {
  if (wantsDaily()) return { k: 'daily', day: todayKey() };
  const t = store.load<Ticket | null>(TICKET_KEY, null);
  return t && Array.isArray(t.genomes) && t.genomes.length && !q.get('seed') ? { k: 'ticket', t } : { k: 'practice' };
}
let mode: Mode = modeNow();
const nameSeed = mode.k === 'ticket' && typeof mode.t.names === 'number' ? mode.t.names : 77;

/** css px of pull for a full launch */
const PULL = 120;
/** real seconds the world stays slow while you aim */
const SLOW_FOR = 1.8;

let s: Round;
let aim: Aim | null = null;
let grab: { id: number; x: number; y: number; at: number } | null = null;
let pick: Mover = store.load<Mover>('shovePick', 'hopper');
let freeze = 0;
let debt = 0;
let last = 0;
let shownLives = -1;
/** moves tapped at least once, so each new one gets its own line until it has been tried */
const tried = new Set<Mover>(store.load<Mover[]>('shoveTried', []));

function begin(seed = randomSeed()) {
  if (mode.k === 'ticket') s = newRound(mode.t.seed, mode.t.genomes);
  else if (mode.k === 'daily') {
    const ds = dailySeed('menagerie-shove', mode.day);
    s = newRound(ds, dailyTeam(ds));
  } else s = newRound(seed, starterTeam(pick));
  view.start(s);
  aim = grab = null;
  freeze = debt = 0;
  shownLives = s.you.lives;
  $('end').classList.add('hidden');
  $('hud').classList.remove('hidden');
  drawMoves();
  drawHearts();
  coach();
}

const chip = (m: Mover) => `<svg viewBox="0 0 24 24"><path d="${MOVES[m].icon}"/></svg><b>${MOVES[m].name}</b>`;

function drawMoves() {
  const ms = tapsOf(s.you.genome);
  // an epic one's second go at a move shows as a small ×2 chip, not a whole new chip
  const one = movesOf(s.you.genome).length;
  $('moves').innerHTML = ms.slice(0, one).map((m, i) => `<span class="mv" data-i="${i}">${chip(m)}${ms.length > one ? '<em>×2</em>' : ''}</span>`).join('');
}

/** the team waiting their turn, in place of hearts: the one playing is ringed, the fallen are faded */
function drawHearts() {
  const lost = s.team.length - s.you.lives;
  $('hearts').innerHTML = s.team
    .map((g, i) => `<i class="${i < lost ? 'out' : i === s.member ? 'on' : ''}"><img src="${portrait(i === s.member ? s.you.genome : g, 64)}" alt=""></i>`)
    .join('');
}

/** the ghost thumb, then one line about the tap, each only until it has been done */
function coach() {
  const el = $('coach');
  const ms = movesOf(s.you.genome);
  const k = ms.findIndex((m) => !tried.has(m));
  const say = !s.started
    ? 'Pull back and let go'
    : k < 0 || s.you.mode !== 'walk'
      ? ''
      : k === 0
        ? `Tap while moving: ${MOVES[ms[0]].does.toLowerCase()}`
        : `Tap twice: ${MOVES[ms[k]].name.toLowerCase()} comes after ${MOVES[ms[0]].name.toLowerCase()}`;
  el.textContent = say;
  el.classList.toggle('hidden', !say);
  $('thumb').classList.toggle('hidden', s.started || !!grab);
  const p = view.screen(s.you.x, 0, s.you.z);
  $('thumb').style.transform = `translate(${p.x}px, ${p.y}px)`;
}

function onEvent(e: Ev) {
  view.on(s, e);
  const g = s.you.genome;
  const at = (x: number, z: number) => view.screen(x, 0.6, z);
  if (e.k === 'launch') {
    sfx.cue('fling');
    sfx.call(g, 'lift');
    haptic(10);
  } else if (e.k === 'hit') {
    sfx.cue('bonk', { n: (e.f - 2) / 9 });
    if (e.f > 4) {
      freeze = Math.max(freeze, 0.045);
      view.shake(Math.min(0.16, e.f * 0.012));
      haptic(18);
    }
    // only a real knock gets a yelp, or a crowded raft never shuts up
    const b = e.f > 4 && s.foes.find((x) => x.id === e.id);
    if (b) sfx.call(b.genome, 'tap');
  } else if (e.k === 'hurt') {
    sfx.cue('placeBad');
    sfx.call(g, 'tap');
    view.shake(0.14);
    haptic(35);
  } else if (e.k === 'out') {
    sfx.cue('ringout', { n: Math.min(5, e.combo) });
    if (e.brute) sfx.cue('milestone', { delay: 0.45 });
    const p = at(e.x * 0.86, e.z * 0.9);
    floatText(p.x, p.y, e.combo > 1 ? `+${e.pts}  ×${e.combo}` : `+${e.pts}`, e.brute ? '#ffd257' : e.combo > 2 ? '#7ef0c8' : '#fff', Math.min(34, 20 + e.combo * 2));
    pulse($('score'), 1.18);
    haptic(e.brute ? [30, 40, 50] : 22);
    if (e.brute) {
      freeze = 0.12;
      view.shake(0.3);
    }
  } else if (e.k === 'ready') {
    sfx.cue('boon');
    flash('Fuse ready: dash into a glowing one');
  } else if (e.k === 'fuse') {
    freeze = 0.28;
    view.shake(0.25);
    sfx.cue('fuse');
    sfx.call(g, 'hatch', { delay: 0.45 });
    haptic([15, 30, 60]);
    const ms = movesOf(g);
    flash(ms.length > 1 ? `Fused! ${ms.map((m) => MOVES[m].name).join(' + ')}: tap twice` : 'Fused!');
    drawMoves();
    drawHearts();
  } else if (e.k === 'slam') sfx.cue('slam');
  else if (e.k === 'bloom') sfx.cue('bloomLand');
  else if (e.k === 'boing') {
    sfx.cue('bonk', { n: e.mine ? 0.1 : 0.5 });
    haptic(12);
  } else if (e.k === 'bounce') {
    sfx.cue('bonk', { n: 0.3 });
    view.shake(0.06);
  } else if (e.k === 'move') {
    sfx.cue(e.m === 'drifter' ? 'inhale' : e.m === 'crawler' ? 'charge' : 'pick');
    if (!tried.has(e.m)) {
      tried.add(e.m);
      store.save('shoveTried', [...tried]);
    }
  } else if (e.k === 'warn') sfx.cue('wobble');
  else if (e.k === 'crumble') {
    sfx.cue('crack');
    view.shake(0.08);
  } else if (e.k === 'spawn' && e.brute) {
    flash('A big one!');
    sfx.cue('setOff');
  } else if (e.k === 'fell') {
    sfx.cue(e.saved ? 'boon' : 'setback');
    sfx.call(g, 'lift');
    haptic([40, 40, 40]);
    if (e.saved) flash('Hardy! It climbs back');
  } else if (e.k === 'back' && e.next) {
    sfx.cue('welcome');
    flash(`${speciesName(nameSeed, s.you.genome).word} drops in: ${movesOf(s.you.genome).map((m) => MOVES[m].name).join(' + ')}`);
    drawMoves();
    drawHearts();
  } else if (e.k === 'over') setTimeout(finish, e.won ? 500 : 900, e.won);
}

let flashT = 0;
function flash(text: string) {
  const el = $('flash');
  el.textContent = text;
  el.classList.remove('hidden');
  el.style.animation = 'none';
  void el.offsetWidth;
  el.style.animation = '';
  clearTimeout(flashT);
  flashT = window.setTimeout(() => el.classList.add('hidden'), 1900);
}

function finish(won: boolean) {
  sfx.cue(won ? 'finish' : 'limp');
  const stars = starsFor(s.score);
  let best = store.load('shoveBest', 0);
  let note = '';
  if (mode.k === 'daily') {
    const r = recordDaily(dailyStore, s.score, `${s.score}`, mode.day);
    note = r.improved ? `Today's best` : `Today's best ${r.best.score}`;
  } else {
    if (s.score > best) store.save('shoveBest', s.score);
    note = s.score > best ? 'New best' : `Best ${best}`;
    best = Math.max(best, s.score);
  }
  if (mode.k === 'ticket') {
    const res: Result = { n: mode.t.n, score: s.score, stars, outs: s.outs, fusions: s.fusions, bestCombo: s.bestCombo, fused: s.fused, met: [...s.met] };
    store.save(RESULT_KEY, res);
    store.save(TICKET_KEY, null);
  }
  const g: Genome = s.fused ?? s.you.genome;
  const nm = speciesName(nameSeed, g);
  const pays =
    mode.k === 'ticket'
      ? `<p class="pays">${
          stars || s.fused
            ? `${[stars ? `${stars} ${stars === 1 ? 'egg' : 'eggs'}` : '', s.fused ? 'the fused one, as an egg' : ''].filter(Boolean).join(' + ')}: waiting at home`
            : `No eggs this time: ${STARS[0]} points earns one`
        }</p>`
      : mode.k === 'daily'
        ? `<p class="pays">${prettyDay(mode.day)}: one team for everyone, all day</p>`
        : '';
  const picker =
    mode.k === 'practice'
      ? `<div class="who">${MOVERS.map((m) => `<button data-m="${m}" class="${m === pick ? 'sel' : ''}"><img src="${portrait(starter(m), 72)}" alt=""><b>${MOVES[m].name}</b></button>`).join('')}</div><p id="does">${MOVES[pick].does}</p>`
      : '';
  $('hud').classList.add('hidden');
  $('end').innerHTML = `<div class="card">
    <h1>${won ? 'Time!' : 'Splash!'}</h1>
    <div class="stars" aria-label="${stars} of 3 stars">${[0, 1, 2].map((i) => `<i class="${i < stars ? 'on' : ''}" style="--d:${0.25 + i * 0.22}s"></i>`).join('')}</div>
    <div class="pts"><b>${s.score}</b><span>${note}</span></div>
    ${s.fused ? `<div class="me"><img src="${portrait(g, 120)}" alt=""><div><b>${nm.word}</b><span>${movesOf(g).map((m) => MOVES[m].name).join(' + ')}</span></div></div>` : ''}
    <div class="facts"><span><b>${s.outs}</b>shoved off</span><span><b>×${s.bestCombo}</b>best combo</span><span><b>${s.fusions}</b>${s.fusions === 1 ? 'fusion' : 'fusions'}</span></div>
    ${pays}${picker}
    ${mode.k === 'ticket' ? '<button id="home" class="big">Home</button>' : `<button id="again" class="big">Again</button><button id="home" class="ghost">Home</button>`}
  </div>`;
  $('end').classList.remove('hidden');
  if (stars) [0, 1, 2].slice(0, stars).forEach((i) => sfx.cue('star', { delay: 0.3 + i * 0.22 }));
  document.querySelectorAll<HTMLElement>('#end [data-m]').forEach((el) => {
    el.onclick = () => {
      pick = el.dataset.m as Mover;
      store.save('shovePick', pick);
      document.querySelectorAll('#end [data-m]').forEach((x) => x.classList.toggle('sel', x === el));
      $('does').textContent = MOVES[pick].does;
      sfx.cue('select');
    };
  });
  const again = document.getElementById('again');
  if (again) again.onclick = () => begin();
  $('home').onclick = () => {
    sfx.cue('home');
    if (mode.k === 'daily') leaveDaily();
    location.assign('./');
  };
}

// ---------------------------------------------------------------- touch

canvas.addEventListener('pointerdown', (e) => {
  if (s.over || grab) return;
  grab = { id: e.pointerId, x: e.clientX, y: e.clientY, at: performance.now() };
  try {
    canvas.setPointerCapture(e.pointerId);
  } catch {
    // a synthetic pointer can't be captured
  }
});
canvas.addEventListener('pointermove', (e) => {
  if (!grab || e.pointerId !== grab.id) return;
  const dx = grab.x - e.clientX, dy = grab.y - e.clientY;
  const d = Math.hypot(dx, dy);
  // pulled back to almost nothing cancels
  aim = d < 14 ? null : { angle: view.dir(dx, dy), power: Math.min(1, 0.2 + (0.8 * (d - 14)) / (PULL - 14)) };
});
canvas.addEventListener('pointerup', (e) => {
  if (!grab || e.pointerId !== grab.id) return;
  const quick = performance.now() - grab.at < 260;
  if (aim) launch(s, aim.angle, aim.power);
  else if (quick && s.started) move(s);
  aim = grab = null;
});
canvas.addEventListener('pointercancel', () => (aim = grab = null));

// ---------------------------------------------------------------- loop

function frame(ms: number) {
  requestAnimationFrame(frame);
  const t = ms / 1000;
  const dt = Math.min(0.05, t - last);
  last = t;
  if (document.hidden) return;
  if (freeze > 0 && !reducedFx()) freeze -= dt;
  else {
    const held = aim && grab ? (performance.now() - grab.at) / 1000 : 0;
    const pace = !aim ? 1 : held < SLOW_FOR ? 0.16 : Math.min(0.7, 0.16 + (held - SLOW_FOR) * 0.6);
    debt += dt * pace;
    while (debt >= 1 / HZ) {
      debt -= 1 / HZ;
      step(s);
    }
  }
  for (const e of s.ev.splice(0)) onEvent(e);
  view.render(s, canLaunch(s) ? aim : null, t, dt);
  hud();
}

function hud() {
  $('score').textContent = String(s.score);
  const left = Math.max(0, ROUND - s.t);
  $('clock').textContent = String(Math.ceil(left));
  $('clock').classList.toggle('low', left < 10);
  if (shownLives !== s.you.lives) {
    shownLives = s.you.lives;
    drawHearts();
    pulse($('hearts'), 1.2);
  }
  const full = fuseReady(s);
  $('fuse').classList.toggle('full', full);
  $('fuse').style.setProperty('--f', String(s.meter / fuseNeed(s)));
  $('fuseTxt').textContent = full ? 'Fuse!' : `Fuse ${s.meter}/${fuseNeed(s)}`;
  document.querySelectorAll<HTMLElement>('#moves .mv').forEach((el) => el.classList.toggle('used', Number(el.dataset.i) < s.you.used));
  coach();
}

addEventListener('resize', () => view.resize());
view.resize();
if (mode.k === 'daily') enterDaily();
begin(q.get('seed') ? Number(q.get('seed')) >>> 0 : undefined);
requestAnimationFrame((t) => {
  last = t / 1000;
  frame(t);
});
(window as unknown as { __shove: unknown }).__shove = { get s() { return s; }, view, launch: (a: number, p: number) => launch(s, a, p), move: () => move(s), sfx };
