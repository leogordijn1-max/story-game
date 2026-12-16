import type { Position } from '../../engine/types';
import { el } from '../dom';

interface OnStage {
  el: HTMLElement;
  slot: Position;
  mood: string;
  moodEl: HTMLElement;
}

const AUTO_ORDER: Position[] = ['left', 'right', 'center'];
const DEFAULT_COLOR = '#9aa0a6';

/**
 * The layered picture: background, characters, effects (see ROADMAP.md, "Lagen").
 * Everything here is a placeholder until phase 4 swaps in drawn art.
 */
export class Stage {
  readonly el = el('div', 'stage');
  private bgLayer = el('div', 'layer layer-bg');
  private charLayer = el('div', 'layer layer-chars');
  /** Empty for now; rain, fog and light arrive in phase 4. */
  readonly fxLayer = el('div', 'layer layer-fx');
  private chars = new Map<string, OnStage>();
  private bgName: string | undefined | null = null;

  constructor() {
    this.el.append(this.bgLayer, this.charLayer, this.fxLayer);
  }

  setBackground(name: string | undefined): void {
    if (name === this.bgName) return;
    this.bgName = name;
    const bg = el('div', 'bg bg-entering');
    bg.style.background = name ? placeholderGradient(name) : 'radial-gradient(ellipse at 50% 40%, #16161c, #050507 75%)';
    if (name) bg.append(el('span', 'bg-label', name));
    this.bgLayer.append(bg);
    void bg.offsetWidth;
    bg.classList.remove('bg-entering');
    // Remove older backgrounds once the new one has faded in.
    setTimeout(() => {
      while (this.bgLayer.firstChild && this.bgLayer.firstChild !== bg) this.bgLayer.firstChild.remove();
    }, 1000);
  }

  clearCharacters(): void {
    this.charLayer.replaceChildren();
    this.chars.clear();
    this.setSpeaking(null);
  }

  /** Brings a character on stage (if not there yet), moves them if a position is given, and sets their mood. */
  showCharacter(id: string, name: string, color: string | undefined, mood?: string, position?: Position): void {
    let c = this.chars.get(id);
    if (!c) {
      const node = el('div', 'char char-entering');
      node.style.setProperty('--c', color ?? DEFAULT_COLOR);
      const label = el('div', 'char-label');
      const moodEl = el('span', 'char-mood');
      label.append(el('span', 'char-name', name), moodEl);
      node.append(el('div', 'silhouette'), label);
      c = { el: node, slot: position ?? this.freeSlot(), mood: 'neutral', moodEl };
      this.chars.set(id, c);
      this.charLayer.append(node);
      node.dataset.slot = c.slot;
      void node.offsetWidth;
      node.classList.remove('char-entering');
    } else if (position && position !== c.slot) {
      c.slot = position;
      c.el.dataset.slot = position;
    }
    if (mood) c.mood = mood;
    c.moodEl.textContent = c.mood;
  }

  /** Highlights the speaker; null (narration) dims nobody in particular. */
  setSpeaking(id: string | null): void {
    for (const [key, c] of this.chars) c.el.classList.toggle('speaking', key === id);
    this.charLayer.classList.toggle('has-speaker', id !== null && this.chars.has(id));
  }

  private freeSlot(): Position {
    const used = new Set([...this.chars.values()].map((c) => c.slot));
    return AUTO_ORDER.find((s) => !used.has(s)) ?? 'center';
  }
}

/** A calm gradient whose hue comes from the background's name, so each place looks different. */
function placeholderGradient(name: string): string {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) | 0;
  const hue = Math.abs(h) % 360;
  return `radial-gradient(ellipse at 50% 30%, hsl(${hue} 30% 22%), hsl(${(hue + 35) % 360} 28% 9%) 70%, #050507)`;
}
