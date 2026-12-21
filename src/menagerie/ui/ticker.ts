import { pulse } from './fx';

/** a number that eases toward its target and bumps its pill on a big gain */
export class Ticker {
  shown = 0;
  target = 0;
  private raf = 0;
  private last = 0;
  private text = '';

  constructor(
    private el: HTMLElement,
    private format: (n: number) => string,
    private pill?: HTMLElement,
    /** share of the old value a gain must reach to bump the pill */
    private bumpShare = 0.06,
  ) {}

  /** move toward v; instant snaps without easing */
  set(v: number, instant = false): void {
    const gain = v - this.target;
    if (this.pill && this.text) {
      if (gain > 0 && gain >= Math.max(this.target * this.bumpShare, 5)) pulse(this.pill, 1.1);
      else if (gain < 0 && -gain >= Math.max(this.target * 0.02, 1)) pulse(this.pill, 0.93);
    }
    this.target = v;
    if (instant || !this.text) {
      this.shown = v;
      this.write();
      return;
    }
    if (!this.raf) {
      this.last = performance.now();
      this.raf = requestAnimationFrame((t) => this.step(t));
    }
  }

  private step(now: number): void {
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const d = this.target - this.shown;
    // falls (spending) settle faster than gains so costs read at once
    const k = 1 - Math.exp(-dt * (d < 0 ? 16 : 7));
    this.shown += d * k;
    if (Math.abs(this.target - this.shown) < Math.max(0.5, Math.abs(this.target) * 0.001)) this.shown = this.target;
    this.write();
    this.raf = this.shown === this.target ? 0 : requestAnimationFrame((t) => this.step(t));
  }

  private write(): void {
    const t = this.format(this.shown);
    if (t !== this.text) {
      this.text = t;
      this.el.textContent = t;
    }
  }
}
