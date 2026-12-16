import { reducedMotion } from '../dom';

// One shared pointer / tilt reading, smoothed, in the range -1..1 on both axes.

type Listener = (x: number, y: number) => void;

const listeners = new Set<Listener>();
let target = { x: 0, y: 0 };
let current = { x: 0, y: 0 };
let frame = 0;
let started = false;

function loop() {
  current = { x: current.x + (target.x - current.x) * 0.06, y: current.y + (target.y - current.y) * 0.06 };
  listeners.forEach((l) => l(current.x, current.y));
  frame = listeners.size ? requestAnimationFrame(loop) : 0;
}

function start() {
  if (started) return;
  started = true;
  const clamp = (v: number) => Math.max(-1, Math.min(1, v));
  window.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    target = { x: clamp((e.clientX / innerWidth) * 2 - 1), y: clamp((e.clientY / innerHeight) * 2 - 1) };
  });
  window.addEventListener('deviceorientation', (e) => {
    if (e.gamma === null || e.beta === null) return;
    target = { x: clamp(e.gamma / 25), y: clamp((e.beta - 45) / 25) };
  });
  // iOS asks permission for tilt; it can only be requested from a tap.
  const D = window.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> } | undefined;
  if (D?.requestPermission) {
    window.addEventListener('pointerdown', () => void D.requestPermission!().catch(() => {}), { once: true });
  }
}

export function onParallax(listener: Listener): () => void {
  if (reducedMotion()) return () => {};
  start();
  listeners.add(listener);
  if (!frame) frame = requestAnimationFrame(loop);
  return () => listeners.delete(listener);
}
