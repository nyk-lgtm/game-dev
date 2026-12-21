import { loadSettings, saveSettings, soundOn } from '../shared/settings';
import { Bank } from './audio-bank';
import { ClassicComposer } from './audio-classic';
import { CUES, REVEAL, type Cue, type CueArgs, type CueName } from './audio-cues';
import { Composer } from './audio-music';
import { buildRack, classic, playCall, playCue, playNotes, startAir, type Played, type Rack } from './audio-synth';
import { callOf, motifOf, type Mood } from './audio-voice';
import type { Genome, Rarity } from './core/types';

/** sounds at once: background ones give way first */
const CAP = 14;
const SOFT_CAP = 8;
/** how long the music is written ahead, in seconds */
const AHEAD = 1.6;
/** music notes later than this are dropped rather than bunched up */
const LATE = 0.3;
/** a resume that takes longer than this was refused */
const RESUME_MS = 700;

/** when a newcomer speaks after its sting; a mythic waits for its second burst */
export const HELLO: Record<Rarity, number> = { common: 0.36, uncommon: 0.36, rare: 0.42, epic: 0.62, mythic: 1.5 };

interface Heard extends Played {
  prio: number;
}

export class Sound {
  ctx: AudioContext | null = null;
  rack: Rack | null = null;
  on = soundOn();
  /** sounds asked for so far; tells a button's own sound from the plain tap */
  asked = 0;
  /** what is ringing now */
  live: Heard[] = [];
  private lastAt = new Map<string, number>();
  private askedResume = -1e9;
  private bank = new Bank();
  private music: { composer: Composer | ClassicComposer; t0: number } | null = null;
  private off = 0;
  private idleAt = 10;
  private lastIdle = -1;

  /** wakes audio on the first real gesture, sleeps with the page, and gives silent buttons a tap */
  attach() {
    // a touch's pointerdown doesn't count as a gesture in chrome, its pointerup does
    for (const ev of ['pointerup', 'click', 'keydown']) addEventListener(ev, () => this.unlock(), { capture: true });
    let before = 0;
    addEventListener('click', () => (before = this.asked), { capture: true });
    addEventListener('click', (e) => {
      if (this.asked === before && (e.target as HTMLElement | null)?.closest?.('button, a')) this.cue('tap');
    });
    document.addEventListener('visibilitychange', () => this.sync());
    addEventListener('pagehide', () => this.sleep());
    addEventListener('pageshow', () => this.sync());
    setInterval(() => this.compose(), 400);
  }

  /** creates or wakes the context; only call from a gesture */
  unlock() {
    if (!this.on) return;
    if (!this.ctx) {
      const W = window as unknown as { webkitAudioContext?: typeof AudioContext };
      const Ctor = window.AudioContext ?? W.webkitAudioContext;
      if (!Ctor) return;
      try {
        this.ctx = new Ctor({ latencyHint: 'interactive' });
        // the first tap shouldn't stutter, so the reverb and the wind are made a little after it
        this.rack = { ...buildRack(this.ctx, (f) => setTimeout(f, 450)), bank: this.bank };
      } catch {
        this.ctx = this.rack = null;
        this.on = false;
        return;
      }
    }
    this.wake();
  }

  private wake() {
    clearTimeout(this.off);
    if (!this.ctx || !this.rack || this.ctx.state === 'closed') return;
    this.fade(1);
    if (this.ctx.state !== 'running') {
      this.askedResume = performance.now();
      void this.ctx.resume().catch(() => {});
    }
    const rack = this.rack;
    // the music waits for its instruments; if they can't be had, the old synth band plays
    void this.bank.load(this.ctx).then((ok) => this.music ?? this.begin(rack, ok));
  }

  private begin(rack: Rack, ok: boolean) {
    const now = rack.c.currentTime;
    const t0 = now + 0.4;
    for (const b of [rack.bed, rack.bedWet]) {
      b.gain.setValueAtTime(0, now);
      b.gain.setTargetAtTime(1, t0, 2.5);
    }
    startAir(ok ? rack : classic(rack), now + 0.1);
    const seed = (Math.random() * 2 ** 32) >>> 0;
    this.music = { composer: ok ? new Composer(seed) : new ClassicComposer(seed), t0 };
  }

  private sleep() {
    if (this.ctx?.state === 'running') void this.ctx.suspend().catch(() => {});
  }

  /** matches the page's visibility and the hub's sound setting, which another tab may have changed */
  private sync() {
    this.on = soundOn();
    if (document.hidden || !this.on) this.sleep();
    else if (this.ctx) this.wake();
  }

  private fade(v: number) {
    const m = this.rack?.master.gain;
    if (!m || !this.ctx) return;
    m.cancelScheduledValues(this.ctx.currentTime);
    m.setTargetAtTime(v, this.ctx.currentTime, 0.015);
  }

  /** turns sound on or off for every game on the hub, at once */
  setOn(on: boolean) {
    saveSettings({ ...loadSettings(), sound: on });
    this.on = on;
    if (on) return this.unlock();
    this.fade(0);
    clearTimeout(this.off);
    this.off = window.setTimeout(() => this.sleep(), 90);
  }

  /** the context can take sounds: running, or just asked to run */
  get ready(): boolean {
    return !!this.rack && this.on && !document.hidden && (this.ctx!.state === 'running' || performance.now() - this.askedResume < RESUME_MS);
  }

  private admit(key: string, every: number, prio: number): boolean {
    this.asked++;
    if (!this.ready) return false;
    const now = performance.now();
    if (now - (this.lastAt.get(key) ?? -1e9) < every) return false;
    const t = this.ctx!.currentTime;
    this.live = this.live.filter((h) => h.end > t);
    if (this.live.length >= (prio === 0 ? SOFT_CAP : CAP)) {
      const i = this.live.reduce((best, h, j) => (h.prio < (this.live[best]?.prio ?? 9) ? j : best), 0);
      if (prio === 0 || this.live[i].prio > prio) return false;
      this.live.splice(i, 1)[0].stop();
    }
    this.lastAt.set(key, now);
    return true;
  }

  /** plays a game sound; delay in seconds; returns whether it plays */
  cue(name: CueName, a: CueArgs & { delay?: number } = {}): boolean {
    const c: Cue = CUES[name];
    if (!this.admit(name, c.every, c.prio)) return false;
    const t = this.ctx!.currentTime + 0.01 + (a.delay ?? 0);
    this.live.push({ ...playCue(this.rack!, name, t, { k: this.asked, ...a }), prio: c.prio });
    if (c.prio) this.idleAt = Math.max(this.idleAt, t + 5);
    if (c.duck) this.duck(t, c.duck);
    return true;
  }

  /** a creature's own voice */
  call(g: Genome, mood: Mood, o: { delay?: number; pan?: number } = {}): boolean {
    const idle = mood === 'idle';
    if (!this.admit(`call-${mood}`, 70, idle ? 0 : 1)) return false;
    const t = this.ctx!.currentTime;
    // the others stay quiet for a while after one has spoken
    this.idleAt = Math.max(this.idleAt, t + 9);
    this.live.push({ ...playCall(this.rack!, callOf(g, mood), t + 0.01 + (o.delay ?? 0), { pan: o.pan, gain: idle ? 0.3 : 1, far: idle ? 0.6 : 0 }), prio: idle ? 0 : 1 });
    return true;
  }

  /** the reveal's sting, then the newcomer's first words */
  reveal(g: Genome, r: Rarity): boolean {
    const played = this.cue(REVEAL[r]);
    this.call(g, 'hatch', { delay: HELLO[r] });
    return played;
  }

  /** now and then one of the island's creatures says something; call often while nothing else is going on */
  idle(list: { id: number; genome: Genome; pan: number }[]) {
    if (!this.ready || !this.music) return;
    this.music.composer.motifs = list.slice(0, 12).map((c) => motifOf(c.genome));
    const t = this.ctx!.currentTime;
    if (t < this.idleAt || !list.length) return;
    const others = list.length > 1 ? list.filter((c) => c.id !== this.lastIdle) : list;
    const c = others[Math.floor(Math.random() * others.length)];
    this.lastIdle = c.id;
    this.idleAt = t + 16 + Math.random() * 26;
    this.call(c.genome, 'idle', { pan: c.pan });
  }

  private duck(t: number, secs: number) {
    for (const { gain } of [this.rack!.bed, this.rack!.bedWet]) {
      gain.cancelScheduledValues(t);
      gain.setTargetAtTime(0.35, t, 0.09);
      gain.setTargetAtTime(1, t + secs, 0.9);
    }
  }

  private compose() {
    const m = this.music;
    if (!m || !this.on || !this.rack || this.ctx!.state !== 'running') return;
    const desk = { ...(m.composer instanceof ClassicComposer ? classic(this.rack) : this.rack), dry: this.rack.bed, wet: this.rack.bedWet };
    const now = this.ctx!.currentTime;
    for (const n of m.composer.take(now - m.t0 + AHEAD)) if (m.t0 + n.at > now - LATE) playNotes(desk, [{ ...n, at: 0 }], Math.max(now, m.t0 + n.at));
  }
}
