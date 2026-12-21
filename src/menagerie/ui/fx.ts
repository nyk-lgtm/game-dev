import { loadSettings, reducedFx } from '../../shared/settings';

type Point = { x: number; y: number };

const MAX_PARTICLES = 40;
let live = 0;
let layer: HTMLElement | null = null;

function host(): HTMLElement {
  if (!layer || !layer.isConnected) {
    layer = document.createElement('div');
    layer.id = 'fx';
    document.body.appendChild(layer);
  }
  return layer;
}

/** centre of an element in viewport css px */
export function centerOf(el: Element): Point {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

function spawn(cls: string, html: string, x: number, y: number): HTMLElement {
  const el = document.createElement('div');
  el.className = cls;
  el.innerHTML = html;
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  host().appendChild(el);
  return el;
}

function run(el: HTMLElement, frames: Keyframe[], opts: KeyframeAnimationOptions, particle = true): Animation {
  if (particle) live++;
  const a = el.animate(frames, { fill: 'both', ...opts });
  a.onfinish = a.oncancel = () => {
    el.remove();
    if (particle) live--;
  };
  return a;
}

/** text that pops up at x,y (viewport css px) and fades; for Bloom popups and rewards */
export function floatText(x: number, y: number, text: string, color = '#ffd6e4', size = 18): void {
  const el = spawn('fx-float', '', x, y);
  el.textContent = text;
  el.style.color = color;
  el.style.fontSize = `${size}px`;
  const rise = reducedFx() ? 0 : -44;
  run(
    el,
    [
      { transform: 'translate(-50%, -50%) scale(0.4)', opacity: 0 },
      { transform: 'translate(-50%, -50%) scale(1.15)', opacity: 1, offset: 0.14 },
      { transform: `translate(-50%, calc(-50% + ${rise * 0.5}px)) scale(1)`, opacity: 1, offset: 0.6 },
      { transform: `translate(-50%, calc(-50% + ${rise}px)) scale(0.95)`, opacity: 0 },
    ],
    { duration: 1300, easing: 'cubic-bezier(.2,.7,.3,1)' },
    false,
  );
}

/** little icons arc from a point into a target (an element or a point); the target bumps as they land */
export function flyTo(fromX: number, fromY: number, target: Element | Point, icon: string, n = 6, onArrive?: () => void): void {
  const to = target instanceof Element ? centerOf(target) : target;
  const bump = () => target instanceof HTMLElement && pulse(target, 1.12);
  if (reducedFx()) {
    bump();
    onArrive?.();
    return;
  }
  const count = Math.max(1, Math.min(n, MAX_PARTICLES - live, 14));
  let landed = 0;
  for (let i = 0; i < count; i++) {
    const el = spawn('fx-fly', icon, 0, 0);
    // fan out first, then curve into the target
    const ang = (i / count) * Math.PI * 2 + Math.random() * 0.6;
    const spread = 22 + Math.random() * 26;
    const sx = fromX + Math.cos(ang) * spread;
    const sy = fromY + Math.sin(ang) * spread * 0.7;
    const cx = (sx + to.x) / 2 + (Math.random() - 0.5) * 120;
    const cy = Math.min(sy, to.y) - 60 - Math.random() * 60;
    const frames: Keyframe[] = [];
    const steps = 9;
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const x = (1 - t) * (1 - t) * sx + 2 * (1 - t) * t * cx + t * t * to.x;
      const y = (1 - t) * (1 - t) * sy + 2 * (1 - t) * t * cy + t * t * to.y;
      const s = t < 0.15 ? 0.6 + t * 4 : 1.2 - t * 0.55;
      frames.push({ transform: `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${s})`, opacity: t > 0.94 ? 0 : 1 });
    }
    frames.unshift({ transform: `translate(${fromX}px, ${fromY}px) translate(-50%, -50%) scale(0.3)`, opacity: 0 });
    frames.forEach((f, k) => (f.offset = k === 0 ? 0 : 0.12 + ((k - 1) / steps) * 0.88));
    const a = run(el, frames, { duration: 620 + Math.random() * 180, delay: i * 55, easing: 'cubic-bezier(.45,0,.75,1)' });
    a.addEventListener('finish', () => {
      bump();
      if (++landed === count) onArrive?.();
    });
  }
}

const CONFETTI = ['#ff8db2', '#ffd257', '#7ef0c8', '#7fd0ff', '#c785ff', '#fff4e0'];

/** a burst of confetti bits from x,y */
export function confetti(x: number, y: number, palette: string[] = CONFETTI, n = 26): void {
  if (reducedFx()) n = Math.min(n, 6);
  const count = Math.max(0, Math.min(n, MAX_PARTICLES - live));
  for (let i = 0; i < count; i++) {
    const el = spawn('fx-bit', '', x, y);
    const c = palette[i % palette.length];
    el.style.background = c;
    const shape = i % 3;
    if (shape === 1) el.style.borderRadius = '50%';
    if (shape === 2) el.style.width = '5px';
    const ang = Math.random() * Math.PI * 2;
    const v = 70 + Math.random() * 120;
    const dx = Math.cos(ang) * v;
    const dy = Math.sin(ang) * v * 0.8 - 70;
    const rot = (Math.random() - 0.5) * 900;
    run(
      el,
      [
        { transform: 'translate(-50%, -50%) rotate(0deg) scale(0.4)', opacity: 1 },
        { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) rotate(${rot * 0.5}deg) scale(1)`, opacity: 1, offset: 0.35, easing: 'cubic-bezier(.3,.6,.6,1)' },
        { transform: `translate(calc(-50% + ${dx * 1.25}px), calc(-50% + ${dy + 150}px)) rotate(${rot}deg) scale(0.8)`, opacity: 0 },
      ],
      { duration: 1100 + Math.random() * 500, easing: 'cubic-bezier(.4,0,.8,.6)' },
    );
  }
}

/** an expanding ring of light at x,y */
export function ring(x: number, y: number, color = '#fff', size = 160): void {
  if (reducedFx()) return;
  const el = spawn('fx-ring', '', x, y);
  el.style.borderColor = color;
  el.style.width = el.style.height = `${size}px`;
  run(
    el,
    [
      { transform: 'translate(-50%, -50%) scale(0.1)', opacity: 0.9 },
      { transform: 'translate(-50%, -50%) scale(1)', opacity: 0 },
    ],
    { duration: 650, easing: 'cubic-bezier(.2,.7,.3,1)' },
  );
}

/** a quick scale bump */
export function pulse(el: Element, k = 1.1): void {
  if (reducedFx()) k = 1 + (k - 1) * 0.4;
  el.animate([{ transform: 'scale(1)' }, { transform: `scale(${k})`, offset: 0.35 }, { transform: 'scale(1)' }], {
    duration: 340,
    easing: 'cubic-bezier(.3,1.6,.5,1)',
  });
}

/** a short horizontal shake; skipped with reduced effects */
export function shake(el: Element, px = 7): void {
  if (reducedFx()) return;
  el.animate(
    [0, -1, 0.8, -0.6, 0.4, -0.2, 0].map((k) => ({ transform: `translateX(${k * px}px)` })),
    { duration: 380, easing: 'ease-out' },
  );
}

/** vibrates when the hub's vibration setting allows it */
export function haptic(pattern: number | number[]): void {
  try {
    // chrome refuses (and logs) vibration before the first tap
    const active = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation?.hasBeenActive ?? true;
    if (active && loadSettings().vibrate && 'vibrate' in navigator) navigator.vibrate(pattern);
  } catch {
    // ignore
  }
}
