import type { Element, Trait } from '../core/types';

// flat layered shapes only: gradient ids in inline svg break when the first copy sits in a hidden element
const LINE = 'stroke-linejoin="round" stroke-linecap="round"';

const petals = (fill: string, stroke: string, hi: string) =>
  [0, 72, 144, 216, 288]
    .map(
      (a) =>
        `<g transform="rotate(${a} 12 12)"><ellipse cx="12" cy="6.4" rx="3.7" ry="4.5" fill="${fill}" stroke="${stroke}" stroke-width="1.1"/><ellipse cx="12" cy="5.3" rx="1.3" ry="1.9" fill="${hi}"/></g>`,
    )
    .join('');

const STAR = 'M12 2.8l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.6 6.6 19.5l1.1-6.1-4.5-4.2 6.1-.8z';
const HEART = 'M12 20s-7.6-4.6-7.6-10.3A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.6 2.5C19.6 15.4 12 20 12 20z';
const EGG = 'M12 2.6c4.2 0 7.4 6.6 7.4 11.1a7.4 7.4 0 0 1-14.8 0C4.6 9.2 7.8 2.6 12 2.6z';

const PATHS = {
  bloom: `${petals('#ff8db2', '#c2456f', '#ffd0df')}<circle cx="12" cy="12" r="3.7" fill="#ffd257" stroke="#c98a1c" stroke-width="1.1"/><circle cx="11" cy="10.9" r="1.2" fill="#fff6cc"/>`,
  essence: `<path d="M12 2.4 19.2 9.6 12 21.6 4.8 9.6z" fill="#5fd8ff" stroke="#1d78ad" stroke-width="1.2" ${LINE}/><path d="M12 2.4 9 9.6l3 12z" fill="#c4f4ff"/><path d="M12 2.4 15 9.6l-3 12z" fill="#38b6e8"/><path d="M4.8 9.6h14.4" stroke="#1d78ad" stroke-width="1"/><path d="M8.4 6.6l1.4-1.5" stroke="#fff" stroke-width="1.4" stroke-linecap="round"/>`,
  egg: `<path d="${EGG}" fill="#fff1dc" stroke="#c9875a" stroke-width="1.2"/><path d="M5.4 12.8l2.6-1.8 2.6 1.8 2.6-1.8 2.6 1.8 2.6-1.8" fill="none" stroke="#ff8f6b" stroke-width="1.8" ${LINE}/><ellipse cx="9" cy="7.4" rx="1.3" ry="2.1" fill="#fff" transform="rotate(22 9 7.4)"/>`,
  splice: `<g fill="none" stroke-linecap="round"><path d="M8 4.6h8M8.8 12h6.4M8 19.4h8" stroke="#e9dcff" stroke-width="1.7"/><path d="M7 3c0 5 10 4.6 10 9s-10 4-10 9" stroke="#5b43b8" stroke-width="4.4"/><path d="M17 3c0 5-10 4.6-10 9s10 4 10 9" stroke="#5b43b8" stroke-width="4.4"/><path d="M7 3c0 5 10 4.6 10 9s-10 4-10 9" stroke="#ff8db2" stroke-width="2.4"/><path d="M17 3c0 5-10 4.6-10 9s10 4 10 9" stroke="#7fd0ff" stroke-width="2.4"/></g>`,
  book: `<path d="M12 6.2C9.5 4.4 6 4 3 4.8v13.6c3-.8 6.5-.4 9 1.4z" fill="#c4b3ff" stroke="#5b43b8" stroke-width="1.2" ${LINE}/><path d="M12 6.2c2.5-1.8 6-2.2 9-1.4v13.6c-3-.8-6.5-.4-9 1.4z" fill="#9580f5" stroke="#5b43b8" stroke-width="1.2" ${LINE}/><path d="M5.6 8.6c1.8-.3 3.4 0 4.4.6M5.6 11.6c1.8-.3 3.4 0 4.4.6M5.6 14.6c1.8-.3 3.4 0 4.4.6" stroke="#fff" stroke-opacity=".75" stroke-width="1.1" stroke-linecap="round"/><path d="M15.6 4.7v6.2l1.6-1.3 1.6 1.3V4.3" fill="#ffcf4d" stroke="#b5831b" stroke-width="1" ${LINE}/>`,
  map: `<path d="M3 6.5l5.5-2 7 2 5.5-2v13l-5.5 2-7-2-5.5 2z" fill="#a6eec0" stroke="#2f8a5b" stroke-width="1.2" ${LINE}/><path d="M8.5 4.5v13M15.5 6.5v13" stroke="#2f8a5b" stroke-width="1" opacity=".5"/><path d="M5.6 15.4c2-3.6 4.6-.8 6.6-3.6" fill="none" stroke="#ff6f7d" stroke-width="1.7" stroke-dasharray="1.6 1.7" stroke-linecap="round"/><path d="M16.6 6.8a2.7 2.7 0 0 1 2.7 2.7c0 2.1-2.7 4.6-2.7 4.6s-2.7-2.5-2.7-4.6a2.7 2.7 0 0 1 2.7-2.7z" fill="#ff6f7d" stroke="#b83347" stroke-width="1.1"/><circle cx="16.6" cy="9.5" r="1" fill="#fff"/>`,
  nest: `<ellipse cx="12" cy="9.2" rx="3.7" ry="4.7" fill="#fff1dc" stroke="#c9875a" stroke-width="1.1"/><ellipse cx="10.7" cy="7.4" rx=".9" ry="1.4" fill="#fff" transform="rotate(20 10.7 7.4)"/><path d="M2.8 12.4h18.4c0 4.3-4.1 7.6-9.2 7.6s-9.2-3.3-9.2-7.6z" fill="#c98b52" stroke="#7a4a23" stroke-width="1.2" ${LINE}/><path d="M4.6 14.6c3.2 1 11.6 1 14.8 0M6.6 17.4c2.6.8 8.2.8 10.8 0" stroke="#efbd84" stroke-width="1.1" fill="none" stroke-linecap="round"/>`,
  star: `<path d="${STAR}" fill="#ffd257" stroke="#b97d12" stroke-width="1.2" ${LINE}/><path d="M9.4 9.7l1.5-.2" stroke="#fff6cc" stroke-width="1.5" stroke-linecap="round"/>`,
  starEmpty: `<path d="${STAR}" fill="rgba(255,255,255,.1)" stroke="rgba(255,255,255,.35)" stroke-width="1.2" ${LINE}/>`,
  heart: `<path d="${HEART}" fill="#ff7a93" stroke="#b8334f" stroke-width="1.2" ${LINE}/><ellipse cx="8.3" cy="9.7" rx="1.3" ry="1.9" fill="#ffd0da" transform="rotate(-32 8.3 9.7)"/>`,
  heartEmpty: `<path d="${HEART}" fill="rgba(255,255,255,.08)" stroke="rgba(255,255,255,.35)" stroke-width="1.3" ${LINE}/>`,
  close: `<path d="M6.5 6.5l11 11M17.5 6.5l-11 11" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>`,
  menu: `<path d="M5 7h14M5 12h14M5 17h14" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>`,
  lock: `<path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" fill="none" stroke="#cfc6ee" stroke-width="2"/><rect x="5.5" y="10" width="13" height="10" rx="2.6" fill="#ffcf4d" stroke="#a9761a" stroke-width="1.2"/><circle cx="12" cy="14.4" r="1.5" fill="#a9761a"/><path d="M12 15v2" stroke="#a9761a" stroke-width="1.4" stroke-linecap="round"/>`,
  clock: `<circle cx="12" cy="12" r="8.6" fill="#c4b3ff" stroke="#5b43b8" stroke-width="1.3"/><circle cx="12" cy="12" r="6.6" fill="#f3eeff"/><path d="M12 7.6V12l3 2" stroke="#5b43b8" stroke-width="1.8" fill="none" ${LINE}/>`,
  moon: `<path d="M15.5 3.6a8.6 8.6 0 1 0 4.9 13.3A7 7 0 0 1 15.5 3.6z" fill="#ffe08a" stroke="#c48d1e" stroke-width="1.2" ${LINE}/><circle cx="9.4" cy="12.6" r="1.3" fill="#f2c45a"/><circle cx="12" cy="17" r=".9" fill="#f2c45a"/><path d="M19 4.2l.5 1.2 1.2.5-1.2.5-.5 1.2-.5-1.2-1.2-.5 1.2-.5z" fill="#fff"/>`,
  check: `<path d="M5.5 12.5l4.2 4.2 8.8-9.4" fill="none" stroke="currentColor" stroke-width="2.8" ${LINE}/>`,
  sparkle: `<path d="M12 2.5c.7 4.8 2.2 6.6 7 7.4-4.8.8-6.3 2.6-7 7.6-.7-5-2.2-6.8-7-7.6 4.8-.8 6.3-2.6 7-7.4z" fill="#ffe7a3" stroke="#c99a2a" stroke-width="1" ${LINE}/><path d="M19 15.5c.3 1.8.9 2.4 2.6 2.7-1.7.3-2.3.9-2.6 2.8-.3-1.9-.9-2.5-2.6-2.8 1.7-.3 2.3-.9 2.6-2.7z" fill="#fff"/>`,
  house: `<path d="M4 11.2 12 4.4l8 6.8" fill="none" stroke="currentColor" stroke-width="2.2" ${LINE}/><path d="M6.5 10v9h11v-9" fill="none" stroke="currentColor" stroke-width="2.2" ${LINE}/><path d="M10.3 19v-4.4h3.4V19" fill="none" stroke="currentColor" stroke-width="2" ${LINE}/>`,
  paw: `<ellipse cx="12" cy="15.6" rx="4.6" ry="3.9" fill="#ffb38a" stroke="#a6532d" stroke-width="1.1"/><ellipse cx="6" cy="10.6" rx="1.9" ry="2.4" fill="#ffb38a" stroke="#a6532d" stroke-width="1.1"/><ellipse cx="9.6" cy="6.6" rx="1.9" ry="2.5" fill="#ffb38a" stroke="#a6532d" stroke-width="1.1"/><ellipse cx="14.4" cy="6.6" rx="1.9" ry="2.5" fill="#ffb38a" stroke="#a6532d" stroke-width="1.1"/><ellipse cx="18" cy="10.6" rx="1.9" ry="2.4" fill="#ffb38a" stroke="#a6532d" stroke-width="1.1"/>`,
  vial: `<path d="M9 3h6M10 3v11.5a2 2 0 0 0 4 0V3" fill="#eae3ff" stroke="#5b43b8" stroke-width="1.3" ${LINE}/><path d="M10 10h4v4.5a2 2 0 0 1-4 0z" fill="#c785ff"/><circle cx="12" cy="12.3" r=".8" fill="#fff"/><path d="M7 19.5c1.5 1 8.5 1 10 0" stroke="#5b43b8" stroke-width="1.2" fill="none" stroke-linecap="round" opacity=".4"/>`,
  plus: `<path d="M12 5.5v13M5.5 12h13" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>`,
  arrow: `<path d="M9 5.5 15.5 12 9 18.5" fill="none" stroke="currentColor" stroke-width="2.6" ${LINE}/>`,
  meadow: `<path d="M12 3.4 20 8v8l-8 4.6L4 16V8z" fill="#bfe38d" stroke="#5c8d34" stroke-width="1.2" ${LINE}/><path d="M8.4 13.4c0-2 .8-3.2 2-3.8M12 14c0-2.4 1-3.8 2.4-4.4M15.6 13.4c-.2-1.4.4-2.6 1.4-3" stroke="#3f7a2a" stroke-width="1.3" fill="none" stroke-linecap="round"/>`,
  // gene traits
  gatherer: `${petals('#ff8db2', '#c2456f', '#ffd0df')}<circle cx="12" cy="12" r="3.7" fill="#ffd257" stroke="#c98a1c" stroke-width="1.1"/>`,
  nester: `<path d="${EGG}" fill="#fff1dc" stroke="#c9875a" stroke-width="1.3"/><path d="M5.4 12.8l2.6-1.8 2.6 1.8 2.6-1.8 2.6 1.8 2.6-1.8" fill="none" stroke="#ffa15a" stroke-width="1.9" ${LINE}/>`,
  tender: `<path d="${HEART}" fill="#ff7a93" stroke="#b8334f" stroke-width="1.3" ${LINE}/><ellipse cx="8.3" cy="9.7" rx="1.3" ry="1.9" fill="#ffd0da" transform="rotate(-32 8.3 9.7)"/>`,
  strong: `<rect x="2.6" y="8" width="3.6" height="8" rx="1.4" fill="#ffb15e" stroke="#9a4f14" stroke-width="1.2"/><rect x="17.8" y="8" width="3.6" height="8" rx="1.4" fill="#ffb15e" stroke="#9a4f14" stroke-width="1.2"/><rect x="5.6" y="6" width="3" height="12" rx="1.2" fill="#ff8d3c" stroke="#9a4f14" stroke-width="1.2"/><rect x="15.4" y="6" width="3" height="12" rx="1.2" fill="#ff8d3c" stroke="#9a4f14" stroke-width="1.2"/><rect x="8.6" y="10.8" width="6.8" height="2.4" fill="#e9dcff" stroke="#9a4f14" stroke-width="1"/>`,
  swift: `<path d="M3.5 16.5c6-.4 10.6-4.6 12.6-11.4 1.6 3.6 1.3 6.6-.4 9 2.2-.3 3.9-1.2 5.3-2.8-.8 4.8-5 8.2-10.2 8.2-3 0-5.4-1.1-7.3-3z" fill="#7fd6ff" stroke="#1f78a6" stroke-width="1.2" ${LINE}/><path d="M7 17c3.6-1 6.6-3.8 8.2-7.6" stroke="#e6f8ff" stroke-width="1.3" fill="none" stroke-linecap="round"/>`,
  hardy: `<path d="M12 2.8 19.4 5.6v5.6c0 4.8-3.2 8.4-7.4 10-4.2-1.6-7.4-5.2-7.4-10V5.6z" fill="#a9b6ff" stroke="#3b4aa8" stroke-width="1.2" ${LINE}/><path d="M12 5v14.4c-3-1.4-5.2-4.2-5.2-8V7.1z" fill="#d6ddff"/>`,
  keen: `<path d="M2.5 12c2.6-4.4 6-6.6 9.5-6.6s6.9 2.2 9.5 6.6c-2.6 4.4-6 6.6-9.5 6.6S5.1 16.4 2.5 12z" fill="#f4ffe0" stroke="#4d7d1c" stroke-width="1.2" ${LINE}/><circle cx="12" cy="12" r="4" fill="#9ee35a" stroke="#4d7d1c" stroke-width="1.1"/><circle cx="12" cy="12" r="1.8" fill="#24360f"/><circle cx="13.3" cy="10.7" r=".9" fill="#fff"/>`,
  // elements
  tide: `<path d="M12 2.8c3.4 4.6 6.4 8.2 6.4 11.6a6.4 6.4 0 0 1-12.8 0c0-3.4 3-7 6.4-11.6z" fill="#46c9e3" stroke="#14708f" stroke-width="1.2" ${LINE}/><path d="M7.6 14.6c1.4 1 2.8 1 4.2 0s2.8-1 4.4 0" stroke="#d4f7ff" stroke-width="1.5" fill="none" stroke-linecap="round"/><ellipse cx="9.8" cy="10" rx="1" ry="1.7" fill="#d4f7ff" transform="rotate(25 9.8 10)"/>`,
  ember: `<path d="M12 2.6c.6 3.4 4.4 5.4 5.6 9 1.4 4.4-1.4 9.2-5.6 9.2s-7.2-4-5.6-8.6c.6-1.8 1.6-2.6 2.2-3.8.6 1.6 1 2.4 2 2.8-.6-3.2.2-6.2 1.4-8.6z" fill="#ff7a3c" stroke="#a8341b" stroke-width="1.2" ${LINE}/><path d="M12 12.4c1.4 1.8 3 3 2.6 5.2-.3 1.6-1.4 2.4-2.6 2.4s-2.4-1-2.6-2.4c-.2-1.8 1.4-3.2 2.6-5.2z" fill="#ffd36b"/>`,
  moss: `<path d="M5 19c-1-7 3.4-13.6 14.6-14.6C20 15.4 13.6 20.4 5 19z" fill="#7fd65f" stroke="#2f7a36" stroke-width="1.2" ${LINE}/><path d="M5 19C8.4 14 11.6 10.8 16 8" stroke="#2f7a36" stroke-width="1.3" fill="none" stroke-linecap="round"/><path d="M8.4 9.4c1-1.6 2.6-2.8 4.6-3.4" stroke="#d8ffbc" stroke-width="1.4" fill="none" stroke-linecap="round"/>`,
  frost: `<g stroke="#5f9bd0" stroke-width="3.6" stroke-linecap="round"><path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9"/></g><g stroke="#eafaff" stroke-width="1.8" stroke-linecap="round" fill="none"><path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9.6 4.6 12 6.6l2.4-2M9.6 19.4 12 17.4l2.4 2"/></g>`,
  spark: `<path d="M13.6 2.6 5.4 13.4h5.8l-1.4 8 8.6-11.2h-6z" fill="#ffd84a" stroke="#8a52ff" stroke-width="1.3" ${LINE}/><path d="M12.6 5.4 9 10.4" stroke="#fff8c9" stroke-width="1.4" stroke-linecap="round"/>`,
  play: `<path d="M2.2 9.4h4.6M1.4 12.8h5M2.4 16.2h4" stroke="#fff3e6" stroke-width="1.9" ${LINE}/><circle cx="14.2" cy="12.8" r="6.6" fill="#ff9e7a" stroke="#a6432d" stroke-width="1.3"/><ellipse cx="12.4" cy="10.2" rx="2.3" ry="1.4" fill="#ffd9c6" transform="rotate(-25 12.4 10.2)"/><circle cx="14.2" cy="12.6" r="1.6" fill="#fff"/><circle cx="17.6" cy="12.6" r="1.6" fill="#fff"/><circle cx="14.8" cy="12.7" r=".8" fill="#2a1c46"/><circle cx="18.2" cy="12.7" r=".8" fill="#2a1c46"/><path d="M20.6 2.4l.7 1.6 1.6.7-1.6.7-.7 1.6-.7-1.6-1.6-.7 1.6-.7z" fill="#ffd257" stroke="#b97d12" stroke-width=".7" ${LINE}/>`,
};

export type IconName = keyof typeof PATHS;

/** inline svg markup for an icon; size in css px, or 1em when omitted */
export function icon(name: IconName | Trait | Element, size?: number, cls = ''): string {
  const s = size ? ` width="${size}" height="${size}"` : '';
  return `<svg class="i i-${name}${cls ? ` ${cls}` : ''}" viewBox="0 0 24 24"${s} aria-hidden="true">${PATHS[name as IconName]}</svg>`;
}

/** star row: n gold of max */
export function starRow(n: number, max: number, size = 14): string {
  return `<span class="stars">${Array.from({ length: max }, (_, i) => icon(i < n ? 'star' : 'starEmpty', size)).join('')}</span>`;
}

export const TRAIT_COLOR: Record<Trait, string> = {
  gatherer: '#ff8db2',
  nester: '#ffc07a',
  tender: '#ff7a93',
  strong: '#ff9a4d',
  swift: '#6fd3ff',
  hardy: '#9fb0ff',
  keen: '#a8e860',
};
