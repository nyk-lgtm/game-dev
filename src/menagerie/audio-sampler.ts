import type { Bank, Take } from './audio-bank';
import type { Note } from './audio-cues';
import type { Part } from './audio-synth';
import type { Call, Syllable } from './audio-voice';
import type { Element, Family } from './core/types';

/** a note at v 1 against the banks' common loudness */
const LEVEL = 1.7;
const VOICE = 1.5;

/** starts a take at time t with its gain in place; `end` is when the caller stops needing it */
function start(p: Part, k: Take, t: number, end: number, to: AudioNode, skip = 0): AudioBufferSourceNode {
  const s = p.desk.c.createBufferSource();
  s.buffer = k.buf;
  if (k.loop !== undefined) {
    s.loop = true;
    s.loopStart = k.at + k.loop;
    s.loopEnd = k.at + k.secs;
  }
  s.connect(to);
  s.start(t, k.at + skip);
  s.stop(end);
  p.track(s, end);
  return s;
}

/** plays one recorded note into g */
export function playTake(p: Part, bank: Bank, x: Note, t: number, g: GainNode): void {
  const k = bank.pick(x.i, x.n);
  const rate = 2 ** ((x.n - k.root) / 12);
  const last = x.to === undefined ? rate : 2 ** ((x.to - k.root) / 12);
  const rise = x.rise ?? (k.loop === undefined ? 0 : 0.08);
  const v = x.v * LEVEL * k.gain;
  // struck things ring on a little after they are let go, longer notes for longer
  const tail = 0.05 + Math.min(0.35, x.d * 0.22);
  const left = k.loop === undefined ? (k.secs - (x.skip ?? 0)) / Math.min(rate, last) : 1e9;
  const end = t + Math.min(left, x.d + tail * 4);
  g.gain.setValueAtTime(rise || x.skip ? 0 : v, t);
  g.gain.linearRampToValueAtTime(v, t + (rise || (x.skip ? 0.02 : 0.001)));
  g.gain.setTargetAtTime(0, t + Math.max(rise, x.d), tail);
  const s = start(p, k, t, end, g, x.skip);
  s.playbackRate.setValueAtTime(rate, t);
  if (last !== rate) s.playbackRate.exponentialRampToValueAtTime(last, t + x.d);
}

/** evens out the families and the elements' colouring; set from measured renders */
const FAMILY_GAIN: Record<Family, number> = { crawler: 0.63, hopper: 0.55, glider: 0.47, swimmer: 0.58, burrower: 0.53, stalker: 0.57, bloomer: 0.44, drifter: 0.51 };
const TINT_GAIN: Record<Element, number> = { tide: 0.99, ember: 0.67, moss: 1.03, frost: 0.97, spark: 1.48 };

/** where a family's throat was recorded; calls are moved by whole octaves to stay near it */
const HOME: Record<Family, number> = { crawler: 78, hopper: 74, glider: 85, swimmer: 71, burrower: 57, stalker: 76, bloomer: 74, drifter: 76 };

function octaves(fam: Family, syl: Syllable[]): number {
  const mine = syl.filter((s) => s.fam === fam).flatMap((s) => s.n);
  const mean = mine.reduce((a, b) => a + b, 0) / mine.length;
  return -12 * Math.round((mean - HOME[fam]) / 12);
}

/** a small sound of the element at the head of a word */
function touch(p: Part, bank: Bank, el: Element, s: Syllable, i: number, t: number, out: AudioNode): void {
  const c = p.desk.c;
  const lift = s.n[0] + 12 * Math.round((86 - s.n[0]) / 12);
  const x: Note = {
    tide: { i: 'bubble' as const, at: 0, n: 74 + ((i * 5) % 7), v: 0.17, d: 0.1 },
    ember: { i: 'shell' as const, at: 0.02, n: 81 + i * 3, v: 0.09, d: 0.12 },
    moss: { i: 'wood' as const, at: 0, n: s.n[0] < 60 ? s.n[0] + 12 : s.n[0], v: 0.14, d: 0.16 },
    frost: { i: 'glock' as const, at: 0, n: lift, v: 0.12, d: 0.4 },
    spark: { i: 'shell' as const, at: 0, n: 98, v: 0.12, d: 0.05 },
  }[el];
  for (const at of el === 'spark' ? [0, 0.045, 0.075] : [0]) {
    const g = c.createGain();
    g.connect(out);
    playTake(p, bank, { ...x, v: x.v * (1 - at * 6) }, t + s.at + x.at + at, g);
  }
}

/** the element's colour for a recorded voice: one gentle filter, and a slow sway or flutter */
function tint(p: Part, el: Element, t: number, end: number, out: AudioNode): AudioNode {
  const c = p.desk.c;
  switch (el) {
    case 'tide': {
      const sway = c.createDelay(0.05);
      sway.delayTime.value = 0.006;
      sway.connect(out);
      p.wobble(5.5, 0.0009, t, end, sway.delayTime);
      const lp = p.filter('lowpass', 2100, 2, sway);
      p.wobble(5.5, 600, t, end, lp.frequency);
      return lp;
    }
    case 'ember': {
      const b = p.filter('peaking', 1150, 0.8, p.filter('lowpass', 3400, 0.6, out));
      b.gain.value = 6;
      return b;
    }
    case 'moss':
      return p.filter('lowpass', 1900, 0.6, out);
    case 'frost': {
      const s = p.filter('highshelf', 1900, 0.7, p.filter('highpass', 380, 0.6, out));
      s.gain.value = 3.5;
      return s;
    }
    case 'spark': {
      const am = p.gain(0.78, out);
      p.wobble(21, 0.22, t, end, am.gain, 'triangle');
      return am;
    }
  }
}

/** a creature's call in its recorded voice */
export function speak(p: Part, bank: Bank, call: Call, t: number, to: AudioNode, gain: number): void {
  const c = p.desk.c;
  const out = p.gain(gain * VOICE, to);
  const end = t + call.len + 0.8;
  const voice = tint(p, call.element, t, end, p.gain(TINT_GAIN[call.element], out));
  call.syl.forEach((s, i) => {
    const shift = octaves(s.fam, call.syl) + call.detune / 100;
    const k = bank.pick(s.fam, HOME[s.fam], call.word);
    const at = t + s.at;
    const rate = (n: number) => 2 ** ((n + shift - k.root) / 12);
    const g = c.createGain();
    g.connect(voice);
    const v = s.v * k.gain * FAMILY_GAIN[s.fam];
    g.gain.setValueAtTime(v, at);
    g.gain.setTargetAtTime(0, at + s.d * 1.15, Math.min(0.045, s.d * 0.2));
    const slow = Math.min(...s.n.map(rate));
    const src = start(p, k, at, at + Math.min(k.secs / slow, s.d * 1.15 + 0.3), g);
    s.n.forEach((n, j) => {
      if (j) src.playbackRate.exponentialRampToValueAtTime(rate(n), at + (s.d * j) / (s.n.length - 1));
      else src.playbackRate.setValueAtTime(rate(n), at);
    });
    if (i < 3) touch(p, bank, call.element, s, i, t, out);
  });
}
