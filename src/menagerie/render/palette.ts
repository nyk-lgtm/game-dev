import type { Element, Genome, Rarity } from '../core/types';

export interface ElementColor {
  main: string;
  light: string;
  dark: string;
  /** rgb triple for building glows with any alpha */
  glow: [number, number, number];
  /** a second glow colour (spark is yellow and violet) */
  glow2: [number, number, number];
  label: string;
}

export const ELEMENT_COLORS: Record<Element, ElementColor> = {
  tide: { main: '#3cc8dc', light: '#b8f6ff', dark: '#1b6f9c', glow: [90, 220, 255], glow2: [60, 150, 255], label: 'Tide' },
  ember: { main: '#ff7a3c', light: '#ffd38c', dark: '#b33a20', glow: [255, 130, 60], glow2: [255, 70, 50], label: 'Ember' },
  moss: { main: '#68cc52', light: '#d6ff9c', dark: '#2f7a36', glow: [150, 240, 100], glow2: [90, 210, 140], label: 'Moss' },
  frost: { main: '#bfefff', light: '#ffffff', dark: '#6aa6d6', glow: [200, 245, 255], glow2: [150, 200, 255], label: 'Frost' },
  spark: { main: '#ffd84a', light: '#fff6b8', dark: '#8a52ff', glow: [255, 225, 90], glow2: [185, 120, 255], label: 'Spark' },
};

export interface RarityStyle {
  label: string;
  color: string;
  /** a darker shade for badge text on the colour or borders */
  dark: string;
}

export const RARITY_STYLE: Record<Rarity, RarityStyle> = {
  common: { label: 'Common', color: '#b9c4cc', dark: '#56636d' },
  uncommon: { label: 'Uncommon', color: '#74d98e', dark: '#24703c' },
  rare: { label: 'Rare', color: '#62b6ff', dark: '#1d5a99' },
  epic: { label: 'Epic', color: '#c785ff', dark: '#6a2ba8' },
  mythic: { label: 'Mythic', color: '#ffc94a', dark: '#9a6410' },
};

export const rgba = (c: [number, number, number], a: number): string => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

export const hsl = (h: number, s: number, l: number, a = 1): string =>
  a >= 1
    ? `hsl(${((h % 360) + 360) % 360},${Math.max(0, Math.min(100, s))}%,${Math.max(0, Math.min(100, l))}%)`
    : `hsla(${((h % 360) + 360) % 360},${Math.max(0, Math.min(100, s))}%,${Math.max(0, Math.min(100, l))}%,${a})`;

/** move hue h toward target along the short arc by at most deg */
export function toward(h: number, target: number, deg: number): number {
  let d = (((target - h) % 360) + 540) % 360 - 180;
  if (Math.abs(d) > deg) d = Math.sign(d) * deg;
  return h + d;
}

/** a hue's base saturation/lightness, curated so no hue goes muddy or neon */
function curve(h: number): { s: number; l: number } {
  h = ((h % 360) + 360) % 360;
  // yellows read light at any L, so keep them saturated; blues/violets read dark, so lift them
  if (h >= 38 && h < 75) return { s: 78, l: 62 };
  if (h >= 75 && h < 150) return { s: 52, l: 60 };
  if (h >= 150 && h < 200) return { s: 52, l: 60 };
  if (h >= 200 && h < 290) return { s: 62, l: 70 };
  if (h >= 290 && h < 335) return { s: 55, l: 70 };
  return { s: 72, l: 68 };
}

/** three tones (highlight, base, shadow) with painterly hue shifts: warm lights, cool shadows */
export type Tones = [string, string, string];

export function tones(h: number, ds = 0, dl = 0, a = 1): Tones {
  const c = curve(h);
  const s = c.s + ds;
  const l = c.l + dl;
  const hh = ((h % 360) + 360) % 360;
  // yellow-greens go olive when darkened, so their shadows turn warmer and stay lighter
  const olive = hh >= 40 && hh < 110;
  return [
    hsl(toward(h, 55, 14), s - 6, l + 15, a),
    hsl(h, s, l, a),
    olive ? hsl(toward(h, 20, 26), s + 4, l - 11, a) : hsl(toward(h, 255, 22), s + 6, l - 17, a),
  ];
}

export interface Pal {
  h: number;
  h2: number;
  main: Tones;
  far: Tones;
  acc: Tones;
  accFar: Tones;
  belly: Tones;
  elem: Tones;
  jelly: Tones;
  leaf: Tones;
  rim: string;
  line: string;
  lineSoft: string;
  eye: string;
  iris: Tones;
  cheek: string;
  white: Tones;
  dark: Tones;
  el: ElementColor;
}

const ELEMENT_HUE: Record<Element, number> = { tide: 192, ember: 18, moss: 110, frost: 196, spark: 48 };

export function creaturePalette(g: Genome): Pal {
  const h = g.parts.hue;
  const h2 = g.parts.hue2;
  const el = ELEMENT_COLORS[g.element];
  const eh = ELEMENT_HUE[g.element];
  const frost = g.element === 'frost';
  return {
    h,
    h2,
    main: tones(h),
    far: tones(toward(h, 255, 10), 0, -8),
    acc: tones(h2, 6, -4),
    accFar: tones(toward(h2, 255, 10), 4, -10),
    belly: [hsl(toward(h, 50, 30), 60, 96), hsl(toward(h, 45, 25), 55, 88), hsl(toward(h, 30, 20), 40, 76)],
    elem: frost ? [hsl(190, 100, 98), hsl(195, 85, 86), hsl(205, 60, 66)] : tones(eh, 18, 4),
    jelly: tones(h, 8, 10, 0.8),
    leaf: tones(toward(118, h2, 28), 4, -4),
    rim: rgba([(el.glow[0] + 255 * 1.5) / 2.5, (el.glow[1] + 255 * 1.5) / 2.5, (el.glow[2] + 255 * 1.5) / 2.5], 0.7),
    line: hsl(toward(h, 255, 40), 42, 19),
    lineSoft: hsl(toward(h, 255, 40), 40, 22, 0.45),
    eye: hsl(toward(h, 255, 60), 45, 13),
    iris: g.element === 'spark' ? tones(275, 20, -8) : frost ? tones(205, 20, -6) : tones(eh, 10, -10),
    cheek: 'hsla(350,95%,70%,0.5)',
    white: ['#ffffff', '#fbfbff', '#d8dcf0'],
    dark: [hsl(h, 30, 30), hsl(toward(h, 255, 40), 35, 18), hsl(toward(h, 255, 40), 40, 10)],
    el,
  };
}

export const ELEMENT_HUES = ELEMENT_HUE;
