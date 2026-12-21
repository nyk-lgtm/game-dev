import { icon, type IconName } from './icons';

export type Tone = 'plain' | 'gold' | 'mint' | 'rose' | 'violet';

let box: HTMLElement | null = null;

/** a styled toast under the HUD; at most three stack */
export function toast(msg: string, opts: { icon?: IconName; tone?: Tone; ms?: number } = {}): HTMLElement {
  if (!box || !box.isConnected) {
    box = document.createElement('div');
    box.id = 'toasts';
    (document.getElementById('app') ?? document.body).appendChild(box);
  }
  const el = document.createElement('div');
  el.className = `mtoast t-${opts.tone ?? 'plain'}`;
  el.innerHTML = `${opts.icon ? `<span class="mt-ico">${icon(opts.icon)}</span>` : ''}<span class="mt-text"></span>`;
  el.querySelector('.mt-text')!.textContent = msg;
  box.prepend(el);
  while (box.children.length > 3) box.lastElementChild!.remove();
  const out = () => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 260);
  };
  el.onclick = out;
  setTimeout(out, opts.ms ?? 2600);
  return el;
}
