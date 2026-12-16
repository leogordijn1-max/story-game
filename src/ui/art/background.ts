import { el } from '../dom';
import type { ArtIndex } from './art-index';
import { onParallax } from './parallax';

/** Max parallax shift in px of the front layer; layers further back move less. */
const SHIFT = 14;

/** The background: drawn layers with parallax, or a placeholder gradient. Crossfades on change. */
export class BackgroundView {
  readonly el = el('div', 'layer layer-bg');
  private name: string | undefined | null = null;
  private layers: { el: HTMLElement; depth: number }[] = [];
  private stopParallax = onParallax((x, y) => {
    for (const l of this.layers) l.el.style.transform = `translate3d(${-x * SHIFT * l.depth}px, ${-y * SHIFT * 0.5 * l.depth}px, 0) scale(1.05)`;
  });

  constructor(private art: () => ArtIndex) {}

  set(name: string | undefined): void {
    if (name === this.name) return;
    this.name = name;
    const view = el('div', 'bg bg-entering');
    const urls = name ? this.art().background(name) : undefined;
    this.layers = [];
    if (urls?.length) {
      urls.forEach((url, i) => {
        const layer = el('div', 'bg-layer');
        const img = el('img', 'bg-img');
        img.alt = '';
        img.decoding = 'async';
        img.src = url;
        // A broken layer just disappears; a broken bottom layer shows the placeholder underneath.
        img.addEventListener('error', () => layer.remove());
        layer.append(img);
        view.append(layer);
        this.layers.push({ el: layer, depth: urls.length === 1 ? 0.4 : (i + 1) / urls.length });
      });
      view.style.background = placeholderGradient(name!);
    } else {
      view.style.background = name ? placeholderGradient(name) : 'radial-gradient(ellipse at 50% 40%, #16161c, #050507 75%)';
      if (name) view.append(el('span', 'bg-label', name));
    }
    this.el.append(view);
    void view.offsetWidth;
    view.classList.remove('bg-entering');
    setTimeout(() => {
      while (this.el.firstChild && this.el.firstChild !== view) this.el.firstChild.remove();
    }, 1000);
  }

  /** Re-reads the art (e.g. when the test page switches sets). */
  reload(): void {
    const name = this.name;
    this.name = null;
    this.set(name ?? undefined);
  }

  destroy(): void {
    this.stopParallax();
  }
}

/** A calm gradient whose hue comes from the background's name, so each place looks different. */
export function placeholderGradient(name: string): string {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) | 0;
  const hue = Math.abs(h) % 360;
  return `radial-gradient(ellipse at 50% 30%, hsl(${hue} 30% 22%), hsl(${(hue + 35) % 360} 28% 9%) 70%, #050507)`;
}
