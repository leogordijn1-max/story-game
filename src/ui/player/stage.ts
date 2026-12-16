import type { Fx, Position, Reaction } from '../../engine/types';
import type { ArtIndex } from '../art/art-index';
import { BackgroundView } from '../art/background';
import { CharacterSprite } from '../art/character';
import type { CharacterInfo } from '../art/character';
import { FxView } from '../art/fx';
import { el } from '../dom';

const AUTO_ORDER: Position[] = ['left', 'right', 'center'];

/**
 * The layered picture (see ROADMAP.md, "Lagen"): background (drawn layers with parallax),
 * characters (drawn or silhouettes), effects from code. Missing art always falls back to a placeholder.
 */
export class Stage {
  readonly el = el('div', 'stage');
  private background: BackgroundView;
  private charLayer = el('div', 'layer layer-chars');
  /** Effects layer; modules may add classes to it (e.g. the timer's pulse). */
  readonly fxLayer = el('div', 'layer layer-fx');
  private fx = new FxView();
  private chars = new Map<string, CharacterSprite>();

  constructor(private art: ArtIndex) {
    this.background = new BackgroundView(() => this.art);
    this.fxLayer.append(this.fx.el);
    this.el.append(this.background.el, this.charLayer, this.fxLayer);
  }

  /** Switches to another set of art and redraws what is on stage. */
  setArt(art: ArtIndex): void {
    this.art = art;
    this.background.reload();
    for (const c of this.chars.values()) c.reload();
  }

  setBackground(name: string | undefined): void {
    this.background.set(name);
  }

  setFx(list: readonly Fx[]): void {
    this.fx.set(list);
  }

  /** Idle motion (breathing, blinking, swaying) on or off. */
  setIdle(on: boolean): void {
    this.el.classList.toggle('idle-off', !on);
  }

  clearCharacters(): void {
    for (const c of this.chars.values()) c.destroy();
    this.charLayer.replaceChildren();
    this.chars.clear();
    this.setSpeaking(null);
  }

  /** Brings a character on stage (if not there yet), moves them if a position is given, sets mood and reaction. */
  showCharacter(info: CharacterInfo, mood?: string, position?: Position, react?: Reaction): void {
    let c = this.chars.get(info.id);
    if (!c) {
      c = new CharacterSprite(info, () => this.art, position ?? this.freeSlot());
      this.chars.set(info.id, c);
      this.charLayer.append(c.el);
      c.enter();
    } else if (position && position !== c.slot) {
      c.moveTo(position);
    }
    if (mood) c.setMood(mood);
    if (react) c.reactWith(react);
    else c.nod(); // every spoken line starts with a small nod (the sprite skips it after a jump or while walking on)
  }

  leave(ids: readonly string[]): void {
    for (const id of ids) {
      const c = this.chars.get(id);
      if (!c) continue;
      this.chars.delete(id);
      c.leave();
    }
  }

  /** Highlights the speaker; null (narration) dims nobody in particular. */
  setSpeaking(id: string | null): void {
    for (const [key, c] of this.chars) c.el.classList.toggle('speaking', key === id);
    this.charLayer.classList.toggle('has-speaker', id !== null && this.chars.has(id));
  }

  destroy(): void {
    this.clearCharacters();
    this.background.destroy();
    this.fx.destroy();
  }

  private freeSlot(): Position {
    const used = new Set([...this.chars.values()].map((c) => c.slot));
    return AUTO_ORDER.find((s) => !used.has(s)) ?? 'center';
  }
}
