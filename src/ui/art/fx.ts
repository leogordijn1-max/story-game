import type { Fx } from '../../engine/types';
import { el, reducedMotion } from '../dom';

// Effects drawn in code: rain, dust and fog on a canvas; light and lightning in CSS.

interface Drop { x: number; y: number; len: number; speed: number; alpha: number }
interface Mote { x: number; y: number; r: number; vx: number; vy: number; phase: number }
interface Cloud { x: number; y: number; r: number; vx: number; alpha: number }

export class FxView {
  readonly el = el('div', 'fx');
  private canvas = el('canvas', 'fx-canvas');
  private ctx = this.canvas.getContext('2d');
  private light = el('div', 'fx-light');
  private flash = el('div', 'fx-flash');
  private active = new Set<Fx>();
  private drops: Drop[] = [];
  private motes: Mote[] = [];
  private clouds: Cloud[] = [];
  private frame = 0;
  private last = 0;
  private flashTimer = 0;
  private w = 0;
  private h = 0;
  private calm = reducedMotion();
  private resize = () => this.fit();

  constructor() {
    this.el.append(this.light, this.canvas, this.flash);
    window.addEventListener('resize', this.resize);
  }

  set(list: readonly Fx[]): void {
    const next = new Set(list);
    if (next.size === this.active.size && [...next].every((f) => this.active.has(f))) return;
    this.active = next;
    this.light.classList.toggle('on', next.has('light'));
    this.el.classList.toggle('fx-lightning', next.has('lightning'));
    clearTimeout(this.flashTimer);
    if (next.has('lightning')) this.scheduleFlash();
    this.fit();
    this.populate();
    const needsCanvas = next.has('rain') || next.has('dust') || next.has('fog');
    if (needsCanvas && !this.frame) {
      this.last = performance.now();
      this.frame = requestAnimationFrame(this.tick);
    }
    if (!needsCanvas) this.clear();
  }

  destroy(): void {
    cancelAnimationFrame(this.frame);
    clearTimeout(this.flashTimer);
    window.removeEventListener('resize', this.resize);
  }

  private fit(): void {
    const dpr = Math.min(devicePixelRatio || 1, 1.5); // keep phones fast
    this.w = this.el.clientWidth || innerWidth;
    this.h = this.el.clientHeight || innerHeight;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  private populate(): void {
    const { w, h } = this;
    const scale = this.calm ? 0.35 : 1;
    const rnd = (a: number, b: number) => a + Math.random() * (b - a);
    this.drops = this.active.has('rain')
      ? Array.from({ length: Math.round(((w * h) / 7000) * scale) }, () => ({
          x: rnd(-50, w), y: rnd(-h, h), len: rnd(10, 22), speed: rnd(650, 1000), alpha: rnd(0.12, 0.35),
        }))
      : [];
    this.motes = this.active.has('dust')
      ? Array.from({ length: Math.round(45 * scale) + 5 }, () => ({
          x: rnd(0, w), y: rnd(0, h), r: rnd(0.6, 2), vx: rnd(-6, 6), vy: rnd(-8, -2), phase: rnd(0, Math.PI * 2),
        }))
      : [];
    this.clouds = this.active.has('fog')
      ? Array.from({ length: 6 }, () => ({
          x: rnd(-0.2, 1.2) * w, y: rnd(0.45, 1) * h, r: rnd(0.25, 0.5) * Math.max(w, h), vx: rnd(6, 16) * (Math.random() < 0.5 ? -1 : 1), alpha: rnd(0.05, 0.11),
        }))
      : [];
  }

  private clear(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.ctx?.clearRect(0, 0, this.w, this.h);
  }

  private tick = (now: number) => {
    const ctx = this.ctx;
    if (!ctx) return;
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    const { w, h } = this;
    const speed = this.calm ? 0.4 : 1;
    ctx.clearRect(0, 0, w, h);

    for (const c of this.clouds) {
      c.x += c.vx * dt * speed;
      if (c.x - c.r > w) c.x = -c.r;
      if (c.x + c.r < 0) c.x = w + c.r;
      const g = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, c.r);
      g.addColorStop(0, `rgba(200, 205, 215, ${c.alpha})`);
      g.addColorStop(1, 'rgba(200, 205, 215, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(c.x - c.r, c.y - c.r, c.r * 2, c.r * 2);
    }

    if (this.drops.length) {
      ctx.strokeStyle = 'rgb(190, 205, 225)';
      ctx.lineWidth = 1;
      for (const d of this.drops) {
        d.y += d.speed * dt * speed;
        d.x += d.speed * 0.12 * dt * speed;
        if (d.y > h) {
          d.y = -d.len;
          d.x = Math.random() * (w + 50) - 50;
        }
        ctx.globalAlpha = d.alpha;
        ctx.beginPath();
        ctx.moveTo(d.x, d.y);
        ctx.lineTo(d.x + d.len * 0.12, d.y + d.len);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    for (const m of this.motes) {
      m.x += m.vx * dt * speed;
      m.y += m.vy * dt * speed;
      m.phase += dt;
      if (m.y < -5) m.y = h + 5;
      if (m.x < -5) m.x = w + 5;
      if (m.x > w + 5) m.x = -5;
      ctx.fillStyle = `rgba(255, 236, 200, ${0.25 + 0.25 * Math.sin(m.phase * 1.3)})`;
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
      ctx.fill();
    }

    this.frame = requestAnimationFrame(this.tick);
  };

  /** A lightning flash every 5–12 seconds. */
  private scheduleFlash(): void {
    this.flashTimer = window.setTimeout(() => {
      if (!document.hidden) {
        this.flash.classList.remove('flashing');
        void this.flash.offsetWidth;
        this.flash.classList.add('flashing');
      }
      this.scheduleFlash();
    }, 5000 + Math.random() * 7000);
  }
}
