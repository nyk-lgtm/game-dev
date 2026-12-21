import type { Bank, Take } from './audio-bank';
import { CLASSIC } from './audio-classic';
import { CUES, type CueArgs, type CueName, type Inst, type Note } from './audio-cues';
import { playTake, speak } from './audio-sampler';
import type { Call, Syllable } from './audio-voice';
import type { Element } from './core/types';

const mtof = (m: number) => 440 * 2 ** ((m - 69) / 12);

/** the shared bus: sounds go to dry and wet, music to its own fader */
export interface Desk {
  c: BaseAudioContext;
  dry: AudioNode;
  wet: AudioNode;
  noise: AudioBuffer;
  /** recordings; without them everything is drawn */
  bank?: Bank;
}

export interface Rack extends Desk {
  /** the final fader (mute) */
  master: GainNode;
  /** music and ambience, dry and into the reverb; both duck under big moments */
  bed: GainNode;
  bedWet: GainNode;
}

const AIR = { wind: 0.02, sea: 0.03 };
const SEA = 0.1;

/** a soft knee that never passes 0.96, whatever is stacked under it */
function kneeCurve(): Float32Array<ArrayBuffer> {
  const n = 2049;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    const a = Math.abs(x);
    out[i] = Math.sign(x) * (a < 0.6 ? a : 0.6 + 0.36 * Math.tanh((a - 0.6) / 0.36));
  }
  return out;
}

/** builds the mixer: buses, reverb and limiter into the context's output; `later` may put off the slow parts */
export function buildRack(c: BaseAudioContext, later: (f: () => void) => void = (f) => f()): Rack {
  const g = (v: number) => {
    const n = c.createGain();
    n.gain.value = v;
    return n;
  };
  const noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
  const nd = noise.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

  // phone speakers waste power below this and hiss above it
  const low = c.createBiquadFilter();
  low.type = 'highpass';
  low.frequency.value = 120;
  const high = c.createBiquadFilter();
  high.type = 'highshelf';
  high.frequency.value = 5500;
  high.gain.value = -5;
  const comp = c.createDynamicsCompressor();
  comp.threshold.value = -8;
  comp.knee.value = 4;
  comp.ratio.value = 12;
  comp.attack.value = 0.003;
  comp.release.value = 0.18;
  const knee = c.createWaveShaper();
  knee.curve = kneeCurve();
  const master = g(1);
  // the compressor adds make-up gain of its own; this takes it back so a lone sound passes untouched
  const trim = g(0.6);
  const input = g(1);
  input.connect(low).connect(high).connect(comp).connect(trim).connect(knee).connect(master).connect(c.destination);

  const verb = c.createConvolver();
  later(() => {
    const len = Math.floor(c.sampleRate * 1.4);
    const ir = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const k = 1 - i / len;
        // the tail darkens as it fades, like open air rather than a tiled room
        lp += (Math.random() * 2 - 1 - lp) * (0.15 + 0.6 * k);
        d[i] = lp * k * k * Math.sqrt(k);
      }
    }
    verb.buffer = ir;
  });
  const wet = g(0.3);
  wet.connect(verb).connect(input);
  const dry = g(1);
  dry.connect(input);
  const bed = g(1);
  bed.connect(input);
  const bedWet = g(1);
  bedWet.connect(wet);
  return { c, dry, wet, noise, master, bed, bedWet };
}

function env(p: AudioParam, t: number, peak: number, attack: number, hold: number, release: number): number {
  p.setValueAtTime(0, t);
  p.linearRampToValueAtTime(peak, t + attack);
  if (hold > 0) p.setValueAtTime(peak, t + attack + hold);
  p.exponentialRampToValueAtTime(0.0001, t + attack + hold + release);
  return t + attack + hold + release + 0.02;
}

/** a sound being built: everything it starts ends by itself, and `end` is when the last part stops */
export class Part {
  end = 0;
  last: AudioScheduledSourceNode | null = null;
  constructor(
    readonly desk: Desk,
    readonly out: AudioNode,
  ) {}
  gain(v: number, to: AudioNode = this.out): GainNode {
    const g = this.desk.c.createGain();
    g.gain.value = v;
    g.connect(to);
    return g;
  }
  filter(type: BiquadFilterType, f: number, q: number, to: AudioNode): BiquadFilterNode {
    const b = this.desk.c.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    b.connect(to);
    return b;
  }
  track(s: AudioScheduledSourceNode, end: number) {
    if (end > this.end) {
      this.end = end;
      this.last = s;
    }
  }
  osc(type: OscillatorType, f: number, t: number, end: number, to: AudioNode, detune = 0): OscillatorNode {
    const o = this.desk.c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    o.detune.value = detune;
    o.connect(to);
    o.start(t);
    o.stop(end);
    this.track(o, end);
    return o;
  }
  hiss(t: number, end: number, to: AudioNode): AudioBufferSourceNode {
    const s = this.desk.c.createBufferSource();
    s.buffer = this.desk.noise;
    s.loop = true;
    s.connect(to);
    s.start(t, Math.random() * 1.5);
    s.stop(end);
    this.track(s, end);
    return s;
  }
  /** a gain that swings around 1 by depth at rate hz */
  wobble(rate: number, depth: number, t: number, end: number, param: AudioParam, type: OscillatorType = 'sine') {
    const c = this.desk.c;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.value = rate;
    const g = c.createGain();
    g.gain.value = depth;
    o.connect(g).connect(param);
    o.start(t);
    o.stop(end);
  }
}

/** plays one note of a cue or of the music */
function playNote(p: Part, x: Note, t0: number, dry: AudioNode, wet: AudioNode): void {
  const c = p.desk.c;
  const t = t0 + x.at;
  const f = mtof(x.n);
  const f1 = x.to === undefined ? f : mtof(x.to);
  const g = c.createGain();
  g.gain.value = 0;
  let tail: AudioNode = g;
  if (x.pan && typeof c.createStereoPanner === 'function') {
    const pan = c.createStereoPanner();
    pan.pan.value = x.pan;
    g.connect(pan);
    tail = pan;
  }
  tail.connect(dry);
  const send = c.createGain();
  send.gain.value = x.wet ?? 0.7;
  tail.connect(send).connect(wet);
  const partial = (k: number, v: number, d: number, type: OscillatorType = 'sine') => {
    const pg = c.createGain();
    pg.connect(g);
    p.osc(type, f * k, t, env(pg.gain, t, v, 0.002, 0, d), pg);
  };
  if (p.desk.bank?.has(x.i)) return playTake(p, p.desk.bank, x, t, g);
  switch (x.i) {
    case 'mallet': {
      const end = env(g.gain, t, x.v * 0.3, 0.002, 0, x.d + 0.06);
      p.osc('sine', f, t, end, g);
      partial(4, 0.35, 0.05);
      partial(2, 0.18, x.d * 0.6);
      break;
    }
    case 'kalimba': {
      const end = env(g.gain, t, x.v * 0.24, 0.003, 0, x.d + 0.08);
      p.osc('triangle', f, t, end, g);
      partial(3, 0.2, x.d * 0.4);
      partial(6.2, 0.12, 0.035);
      break;
    }
    case 'bell': {
      const end = env(g.gain, t, x.v * 0.2, 0.002, 0, x.d);
      p.osc('sine', f, t, end, g);
      partial(2, 0.3, x.d * 0.6);
      partial(f < 1500 ? 4.2 : 3, 0.16, 0.12);
      break;
    }
    case 'glass': {
      const end = env(g.gain, t, x.v * 0.13, 0.025, x.d * 0.15, x.d * 0.85);
      p.osc('sine', f, t, end, g, -5);
      p.osc('sine', f, t, end, g, 6);
      partial(2, 0.15, x.d * 0.7);
      break;
    }
    case 'pluck': {
      const end = env(g.gain, t, x.v * 0.2, 0.003, 0, x.d);
      const lp = p.filter('lowpass', 1, 1.2, g);
      lp.frequency.setValueAtTime(Math.min(5200, f * 6), t);
      lp.frequency.exponentialRampToValueAtTime(f * 1.3, t + x.d * 0.7);
      p.osc('sawtooth', f, t, end, lp);
      p.osc('triangle', f, t, end, lp, 5);
      break;
    }
    case 'horn': {
      const end = env(g.gain, t, x.v * 0.13, 0.03, x.d * 0.45, x.d * 0.55);
      const lp = p.filter('lowpass', 1, 0.8, g);
      lp.frequency.setValueAtTime(f * 1.4, t);
      lp.frequency.linearRampToValueAtTime(Math.min(3600, f * 4.5), t + 0.07);
      lp.frequency.exponentialRampToValueAtTime(f * 1.8, t + x.d);
      p.osc('sawtooth', f, t, end, lp, -6);
      p.osc('sawtooth', f, t, end, lp, 6);
      break;
    }
    case 'choir': {
      const end = env(g.gain, t, x.v * 0.2, Math.min(0.12, x.d * 0.3), x.d * 0.3, x.d * 0.6);
      // two formants of an open "ah"
      const a = p.filter('bandpass', 800, 3, g);
      const b = p.filter('bandpass', 1250, 4, g);
      for (const cents of [-9, 8]) {
        const o = p.osc('sawtooth', f, t, end, a, cents);
        o.connect(b);
        p.wobble(5.1, 7, t, end, o.detune);
      }
      p.osc('sine', f, t, end, p.gain(0.35, g));
      break;
    }
    case 'pad': {
      const end = env(g.gain, t, x.v * 0.1, x.d * 0.3, x.d * 0.28, x.d * 0.42);
      const lp = p.filter('lowpass', Math.min(1900, f * 3), 0.4, g);
      p.osc('sawtooth', f, t, end, p.gain(0.35, lp), -7);
      p.osc('triangle', f, t, end, lp, 7);
      break;
    }
    case 'flute': {
      const end = env(g.gain, t, x.v * 0.2, 0.035, x.d * 0.5, x.d * 0.5 + 0.06);
      const o = p.osc('sine', f * 0.985, t, end, g);
      o.frequency.linearRampToValueAtTime(f, t + 0.04);
      if (x.to !== undefined) {
        o.frequency.setValueAtTime(f, t + x.d * 0.35);
        o.frequency.exponentialRampToValueAtTime(f1, t + x.d * 0.8);
      }
      p.wobble(5, f * 0.004, t + 0.1, end, o.frequency);
      const h = p.osc('triangle', f, t, end, p.gain(0.28, g));
      if (x.to !== undefined) {
        h.frequency.setValueAtTime(f, t + x.d * 0.35);
        h.frequency.exponentialRampToValueAtTime(f1, t + x.d * 0.8);
      }
      const breath = c.createGain();
      breath.connect(g);
      p.hiss(t, env(breath.gain, t, 0.3, 0.012, 0, 0.09), p.filter('bandpass', Math.min(4000, f * 2), 2, breath));
      break;
    }
    case 'pop': {
      const end = env(g.gain, t, x.v * 0.3, 0.004, x.d * 0.3, x.d);
      const o = p.osc('sine', f, t, end, g);
      o.frequency.exponentialRampToValueAtTime(f1, t + x.d);
      break;
    }
    case 'thump': {
      const end = env(g.gain, t, x.v * 0.42, 0.003, 0, x.d + 0.05);
      const o = p.osc('triangle', f * 1.7, t, end, g);
      o.frequency.exponentialRampToValueAtTime(Math.max(130, f * 0.6), t + x.d * 0.6);
      const k = c.createGain();
      k.connect(g);
      p.hiss(t, env(k.gain, t, 0.5, 0.001, 0, 0.035), p.filter('lowpass', 1400, 0.5, k));
      break;
    }
    case 'rise': {
      // grows until it is cut, so what follows lands harder
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(x.v * 0.16, t + x.d * 0.95);
      g.gain.linearRampToValueAtTime(0.0001, t + x.d + 0.04);
      const end = t + x.d + 0.06;
      const lp = p.filter('lowpass', 500, 2, g);
      lp.frequency.setValueAtTime(400, t);
      lp.frequency.exponentialRampToValueAtTime(3200, t + x.d);
      for (const cents of [-8, 8]) p.osc('sawtooth', f, t, end, lp, cents).frequency.exponentialRampToValueAtTime(f1, t + x.d);
      p.wobble(11, x.v * 0.05, t, end, g.gain);
      break;
    }
    case 'air': {
      const end = env(g.gain, t, x.v * 0.34, x.d * 0.45, 0, x.d * 0.55);
      const bp = p.filter('bandpass', f, 1.6, g);
      bp.frequency.setValueAtTime(f, t);
      bp.frequency.exponentialRampToValueAtTime(f1, t + x.d);
      p.hiss(t, end, bp);
      break;
    }
    case 'shell': {
      const end = env(g.gain, t, x.v * 0.75, 0.001, 0, x.d);
      p.hiss(t, end, p.filter('bandpass', Math.min(3600, f), 3.5, g));
      break;
    }
    case 'dust': {
      const end = env(g.gain, t, x.v * 0.5, x.d * 0.25, x.d * 0.2, x.d * 0.55);
      const bp = p.filter('bandpass', f, 0.9, g);
      bp.frequency.setValueAtTime(f, t);
      bp.frequency.exponentialRampToValueAtTime(f1, t + x.d);
      p.hiss(t, end, bp);
      break;
    }
  }
}

/** glides an oscillator through a syllable's pitch points */
function glide(o: OscillatorNode, s: Syllable, t: number, k = 1): void {
  s.n.forEach((n, i) => {
    const at = t + (s.d * i) / Math.max(1, s.n.length - 1);
    if (i === 0) o.frequency.setValueAtTime(mtof(n) * k, t);
    else o.frequency.exponentialRampToValueAtTime(mtof(n) * k, at);
  });
}

/** one syllable in a family's own way of making sound */
function say(p: Part, s: Syllable, t0: number, out: AudioNode, cents: number): void {
  const c = p.desk.c;
  const t = t0 + s.at;
  const f = mtof(s.n[0]);
  const d = s.d;
  const g = c.createGain();
  g.gain.value = 0;
  g.connect(out);
  switch (s.fam) {
    case 'crawler': {
      // a dry chitter: a reedy pulse chopped into clicks
      const end = env(g.gain, t, s.v * 0.34, 0.006, d * 0.6, d * 0.4);
      const chop = p.gain(0.5, g);
      p.wobble(34, 0.5, t, end, chop.gain);
      const bp = p.filter('bandpass', f * 2, 2.2, chop);
      p.osc('square', f, t, end, bp, cents);
      const o = p.osc('square', f * 1.5, t, end, p.gain(0.4, bp), cents);
      o.frequency.linearRampToValueAtTime(f * 1.56, t + d);
      break;
    }
    case 'hopper': {
      // a springy boing: jumps up fast, then the pitch bounces as it settles
      const end = env(g.gain, t, s.v * 0.3, 0.004, d * 0.25, d * 0.9);
      for (const [type, v] of [['triangle', 1], ['sine', 0.5]] as const) {
        const o = p.osc(type, f, t, end, p.gain(v, g), cents);
        o.frequency.setValueAtTime(f * 0.5, t);
        o.frequency.exponentialRampToValueAtTime(f * 1.5, t + d * 0.42);
        o.frequency.exponentialRampToValueAtTime(f * (s.n.length > 1 ? mtof(s.n[1]) / f : 1), t + d);
        p.wobble(26, f * 0.07, t + d * 0.4, end, o.frequency);
      }
      break;
    }
    case 'glider': {
      // a clear whistle with breath in it
      const end = env(g.gain, t, s.v * 0.2, 0.045, d * 0.55, d * 0.45);
      const o = p.osc('sine', f, t, end, g, cents);
      glide(o, s, t);
      p.wobble(7, f * 0.012, t + d * 0.35, end, o.frequency);
      const bp = p.filter('bandpass', f, 5, p.gain(0.7, g));
      p.hiss(t, end, bp);
      break;
    }
    case 'swimmer': {
      // bubbles: each one closes upward, with a wet formant
      const end = env(g.gain, t, s.v * 0.36, 0.005, d * 0.45, d * 0.5);
      const o = p.osc('sine', f, t, end, g, cents);
      o.frequency.setValueAtTime(f * 0.62, t);
      o.frequency.exponentialRampToValueAtTime(f * 0.8, t + d * 0.4);
      o.frequency.exponentialRampToValueAtTime(f * 1.9, t + d);
      const h = p.osc('sine', f * 1.24, t, end, p.gain(0.2, g), cents);
      h.frequency.exponentialRampToValueAtTime(f * 3.6, t + d);
      break;
    }
    case 'burrower': {
      // a round, nosy grumble with a purr in it
      const end = env(g.gain, t, s.v * 0.62, 0.02, d * 0.5, d * 0.5);
      const purr = p.gain(0.72, g);
      p.wobble(23, 0.28, t, end, purr.gain);
      const a = p.filter('bandpass', 430, 2.4, purr);
      const b = p.filter('bandpass', 1050, 4, p.gain(0.55, purr));
      const o = p.osc('sawtooth', f, t, end, a, cents);
      o.connect(b);
      if (s.n.length > 1) glide(o, s, t);
      else {
        o.frequency.setValueAtTime(f * 1.1, t);
        o.frequency.exponentialRampToValueAtTime(f * 0.92, t + d);
      }
      break;
    }
    case 'stalker': {
      // a mew: the mouth opens and closes over a sliding note
      const end = env(g.gain, t, s.v * 0.4, 0.035, d * 0.5, d * 0.5);
      const a = p.filter('bandpass', 500, 4, g);
      const b = p.filter('bandpass', 1500, 5, p.gain(0.75, g));
      a.frequency.setValueAtTime(380, t);
      a.frequency.linearRampToValueAtTime(950, t + d * 0.45);
      a.frequency.linearRampToValueAtTime(420, t + d * 1.05);
      b.frequency.setValueAtTime(2300, t);
      b.frequency.linearRampToValueAtTime(1500, t + d * 0.45);
      b.frequency.linearRampToValueAtTime(900, t + d * 1.05);
      const o = p.osc('sawtooth', f, t, end, a, cents);
      o.connect(b);
      glide(o, s, t);
      const h = p.osc('triangle', f, t, end, p.gain(0.25, g), cents);
      glide(h, s, t);
      p.wobble(8, f * 0.012, t + d * 0.4, end, o.frequency);
      break;
    }
    case 'bloomer': {
      // a small choir of petals: a fifth-ish pair struck softly, then sung
      const end = env(g.gain, t, s.v * 0.24, 0.014, d * 0.35, d * 1.1);
      const o = p.osc('triangle', f, t, end, g, cents);
      if (s.n.length > 1) glide(o, s, t);
      const o2 = p.osc('sine', f * 2, t, end, p.gain(0.45, g), cents + 4);
      if (s.n.length > 1) glide(o2, s, t, 2);
      const k = c.createGain();
      k.connect(g);
      p.osc('sine', f * 3, t, env(k.gain, t, 0.55, 0.002, 0, 0.07), k, cents);
      break;
    }
    case 'drifter': {
      // a far-off glass voice, two notes beating against each other
      const end = env(g.gain, t, s.v * 0.24, d * 0.32, d * 0.25, d * 0.65);
      for (const [k, v, dt] of [[1, 0.55, -14], [1, 0.55, 14], [2, 0.16, 0], [0.5, 0.35, 0]] as const) {
        const o = p.osc('sine', f * k, t, end, p.gain(v, g), cents + dt);
        if (s.n.length > 1) glide(o, s, t, k);
        else {
          o.frequency.setValueAtTime(f * k * 0.94, t);
          o.frequency.exponentialRampToValueAtTime(f * k, t + d * 0.45);
        }
        p.wobble(5.5, f * k * 0.02, t, end, o.frequency);
      }
      break;
    }
  }
}

let driveCurve: Float32Array<ArrayBuffer> | null = null;
function drive(): Float32Array<ArrayBuffer> {
  if (!driveCurve) {
    driveCurve = new Float32Array(513);
    for (let i = 0; i < 513; i++) driveCurve[i] = Math.tanh((i / 256 - 1) * 4) * 0.36;
  }
  return driveCurve;
}

/** the element's colour: a filter chain the whole call runs through, plus small touches of its own */
function tint(p: Part, el: Element, call: Call, t: number, out: AudioNode): AudioNode {
  const c = p.desk.c;
  const end = t + call.len + 0.4;
  switch (el) {
    case 'tide': {
      // a swaying delay bends the pitch, as if heard through water
      const sway = c.createDelay(0.05);
      sway.delayTime.value = 0.006;
      sway.connect(out);
      p.wobble(7, 0.0011, t, end, sway.delayTime);
      const lp = p.filter('lowpass', 1500, 5, sway);
      p.wobble(8, 750, t, end, lp.frequency);
      return lp;
    }
    case 'ember': {
      // warm grit and a few crackles
      const sh = c.createWaveShaper();
      sh.curve = drive();
      sh.connect(p.filter('lowpass', 3400, 0.7, out));
      for (let i = 0; i < 4; i++) {
        const k = p.gain(0);
        const at = t + call.len * (0.08 + i * 0.27);
        p.hiss(at, env(k.gain, at, 0.16, 0.001, 0, 0.018), p.filter('bandpass', 1900 + i * 420, 3, k));
      }
      return sh;
    }
    case 'moss': {
      // muffled, with a woody knock at each word
      const lp = p.filter('lowpass', 1100, 0.6, p.gain(1.25, out));
      for (const s of call.syl) {
        const k = p.gain(0);
        const f = mtof(s.n[0]);
        const o = p.osc('sine', f * 1.5, t + s.at, env(k.gain, t + s.at, 0.2, 0.002, 0, 0.07), k);
        o.frequency.exponentialRampToValueAtTime(f, t + s.at + 0.02);
        const tick = p.gain(0);
        p.osc('sine', Math.min(2600, f * 4), t + s.at, env(tick.gain, t + s.at, 0.09, 0.001, 0, 0.03), tick);
      }
      return lp;
    }
    case 'frost': {
      // thinned out, with an icy ring an octave or two up
      for (const s of call.syl) {
        const k = p.gain(0);
        const f = mtof(s.n[0]);
        const up = f < 330 ? 8 : f < 900 ? 4 : 2;
        p.osc('sine', f * up, t + s.at, env(k.gain, t + s.at, 0.07, 0.002, 0, 0.3), k);
        p.osc('sine', f * up, t + s.at, t + s.at + 0.3, k, 18);
      }
      const hp = p.filter('highpass', 420, 0.6, out);
      const sh = p.filter('highshelf', 2200, 0.7, hp);
      sh.gain.value = 7;
      return sh;
    }
    case 'spark': {
      // a quick electric flutter, with a zap at each word
      const am = p.gain(0.68, out);
      p.wobble(47, 0.32, t, end, am.gain, 'triangle');
      for (const s of call.syl) {
        const k = p.gain(0);
        const o = p.osc('square', 900, t + s.at, env(k.gain, t + s.at, 0.05, 0.001, 0, 0.035), p.filter('lowpass', 4200, 0.5, k));
        o.frequency.exponentialRampToValueAtTime(3400, t + s.at + 0.03);
      }
      return am;
    }
  }
}

export interface Played {
  /** when its last part stops, on the context clock */
  end: number;
  /** cuts it short without a click */
  stop: () => void;
}

/** a gain into the dry bus and one into the reverb, let go once the part has rung out */
function group(desk: Desk, gain: number, pan: number, send: number): { p: Part; out: GainNode; wet: GainNode; done: () => Played } {
  const c = desk.c;
  const out = c.createGain();
  out.gain.value = gain;
  let tail: AudioNode = out;
  if (pan && typeof c.createStereoPanner === 'function') {
    const sp = c.createStereoPanner();
    sp.pan.value = Math.max(-0.7, Math.min(0.7, pan));
    out.connect(sp);
    tail = sp;
  }
  tail.connect(desk.dry);
  const wet = c.createGain();
  wet.gain.value = gain;
  wet.connect(desk.wet);
  if (send > 0) {
    const s = c.createGain();
    s.gain.value = send;
    out.connect(s).connect(desk.wet);
  }
  const p = new Part(desk, out);
  const free = () => {
    tail.disconnect();
    out.disconnect();
    wet.disconnect();
  };
  return {
    p,
    out,
    wet,
    done: () => {
      if (p.last) p.last.onended = free;
      return {
        end: p.end,
        stop: () => {
          for (const g of [out, wet]) g.gain.setTargetAtTime(0, c.currentTime, 0.015);
          setTimeout(free, 120);
        },
      };
    },
  };
}

/** schedules a list of notes at time t */
export function playNotes(desk: Desk, notes: Note[], t: number, gain = 1): Played {
  const g = group(desk, gain, 0, 0);
  for (const n of notes) playNote(g.p, n, t, g.out, g.wet);
  return g.done();
}

/** the same desk with only the synth on it */
export const classic = <D extends Desk>(d: D): D => ({ ...d, bank: undefined });

/** schedules a cue at time t; the first score stands in until the recordings are here */
export function playCue(desk: Desk, name: CueName, t: number, a: CueArgs = {}): Played {
  const notes = CUES[name].notes(a);
  if (desk.bank?.covers(notes)) return playNotes(desk, notes, t, CUES[name].gain);
  return playNotes(classic(desk), CLASSIC[name].notes(a), t, CLASSIC[name].gain);
}

/** the recorded cousins of the synth voices a rare creature's sparkle is written for */
const COUSIN: Partial<Record<Inst, Inst>> = { glass: 'vibes', bell: 'glock', choir: 'strings' };

/** schedules a creature's call at time t; far adds distance, 0..1 */
export function playCall(desk: Desk, call: Call, t: number, o: { gain?: number; pan?: number; far?: number } = {}): Played {
  const bank = desk.bank?.has(call.syl[0].fam) ? desk.bank : undefined;
  const gain = o.gain ?? 1;
  const g = group(desk, bank ? 1 : call.gain * gain, o.pan ?? 0, 0.35 + (o.far ?? 0));
  if (bank) speak(g.p, bank, call, t, g.out, gain);
  else {
    const into = tint(g.p, call.element, call, t, g.out);
    for (const y of call.syl) say(g.p, y, t, into, call.detune);
  }
  // the sparkle keeps one level, however much a family's voice is trimmed
  const extra = (bank ? 0.42 : 0.75) * gain;
  for (const n of call.extra) {
    const i = COUSIN[n.i] ?? n.i;
    playNote(g.p, { ...n, i: bank?.has(i) ? i : n.i, v: (n.v * extra) / g.out.gain.value }, t, g.out, g.wet);
  }
  return g.done();
}

/** a seamless loop of noise through a slowly sweeping band; baked once because live filters cost a phone far more */
function airLoop(c: BaseAudioContext, secs: number, f: number, sweep: number, damp: number, low: boolean): AudioBuffer {
  const rate = 8000;
  const n = secs * rate;
  const seam = rate;
  const buf = c.createBuffer(1, n, rate);
  const out = buf.getChannelData(0);
  let lo = 0;
  let band = 0;
  let k = 0;
  for (let i = -seam; i < n; i++) {
    const turn = (2 * Math.PI * i) / n;
    if (i % 32 === 0) k = 2 * Math.sin((Math.PI * (f + sweep * (0.7 * Math.sin(turn * 2) + 0.3 * Math.sin(turn * 5 + 1)))) / rate);
    lo += k * band;
    band += k * (Math.random() * 2 - 1 - lo - damp * band);
    const x = low ? lo : band;
    // the lead-in fades over the loop's end, so the join can't be heard
    if (i < 0) out[n + i] = x * Math.sqrt(1 + i / seam);
    else if (i < n - seam) out[i] = x;
    else out[i] += x * Math.sqrt((n - i) / seam);
  }
  return buf;
}

/** the sea, or wind and sea drawn from noise when there is no recording; swelling at rates that never line up */
export function startAir(r: Rack, t: number): void {
  const c = r.c;
  const loop = (buf: AudioBuffer, level: number, pan: number, swells: [hz: number, depth: number][], rate = 1, part?: Take) => {
    const s = c.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    s.playbackRate.value = rate;
    if (part) {
      s.loopStart = part.at + part.loop!;
      s.loopEnd = part.at + part.secs;
    }
    const g = c.createGain();
    g.gain.value = level;
    for (const [hz, depth] of swells) {
      const o = c.createOscillator();
      o.frequency.value = hz;
      const k = c.createGain();
      k.gain.value = depth * level;
      o.connect(k).connect(g.gain);
      o.start(t);
    }
    s.connect(g);
    if (typeof c.createStereoPanner === 'function') {
      const p = c.createStereoPanner();
      p.pan.value = pan;
      g.connect(p).connect(r.bed);
    } else g.connect(r.bed);
    s.start(t, s.loopStart);
  };
  if (r.bank?.has('sea')) {
    // the same water twice, slower on one side, so the two never line up
    const k = r.bank.pick('sea', 62);
    loop(k.buf, SEA * k.gain, 0.4, [[0.103, 0.45], [0.067, 0.3]], 1, k);
    loop(k.buf, SEA * k.gain * 0.8, -0.5, [[0.081, 0.45], [0.047, 0.3]], 0.83, k);
    return;
  }
  loop(airLoop(c, 19, 600, 260, 0.9, false), AIR.wind, -0.45, [[0.043, 0.45], [0.071, 0.35]]);
  loop(airLoop(c, 13, 480, 200, 1.3, true), AIR.sea, 0.35, [[0.103, 0.5], [0.067, 0.35]]);
}
