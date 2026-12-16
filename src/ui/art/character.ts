import type { Position, Reaction } from '../../engine/types';
import { el } from '../dom';
import type { ArtIndex } from './art-index';

const CROSSFADE_MS = 320;
/** Moods that make a character jump a little when they switch to it. */
const STARTLE_MOODS = new Set(['scared', 'shocked', 'startled', 'surprised', 'afraid']);

export interface CharacterInfo {
  id: string;
  name: string;
  color?: string;
  /** Art folder (character.art or the id). */
  folder: string;
}

/**
 * One character on stage: a drawn image per mood (crossfade on change), blinking, breathing and swaying,
 * or a silhouette placeholder when there is no art. Layers:
 *   .char (position, light/dark, enter/leave) > .char-react (jump/shake) > .char-idle (sway) > .char-body (breathe)
 */
export class CharacterSprite {
  readonly el = el('div', 'char char-entering');
  slot: Position;
  mood = 'neutral';
  private body = el('div', 'char-body');
  private react = el('div', 'char-react');
  private faces = el('div', 'char-faces');
  private blinkImg = el('img', 'char-blink');
  private label = el('div', 'char-label');
  private moodEl = el('span', 'char-mood');
  private current: HTMLImageElement | null = null;
  private blinkTimer = 0;
  private drawn: boolean | null = null;

  constructor(
    readonly info: CharacterInfo,
    private art: () => ArtIndex,
    slot: Position,
  ) {
    this.slot = slot;
    this.el.dataset.slot = slot;
    this.el.style.setProperty('--c', info.color ?? '#9aa0a6');
    // Each character gets its own rhythm, so two characters never breathe in sync.
    this.el.style.setProperty('--breath', `${(3 + Math.random()).toFixed(2)}s`);
    this.el.style.setProperty('--sway', `${(6.5 + Math.random() * 3).toFixed(2)}s`);
    this.el.style.setProperty('--phase', `${(-Math.random() * 8).toFixed(2)}s`);
    const idle = el('div', 'char-idle');
    this.blinkImg.alt = '';
    this.faces.append(this.blinkImg);
    this.body.append(this.faces);
    idle.append(this.body);
    this.react.append(idle);
    this.label.append(el('span', 'char-name', info.name), this.moodEl);
    this.el.append(this.react, this.label);
    this.setMood('neutral', true);
  }

  /** Call once the element is in the DOM: slides in from its side. */
  enter(): void {
    void this.el.offsetWidth;
    this.el.classList.remove('char-entering');
    this.scheduleBlink();
  }

  leave(): void {
    clearTimeout(this.blinkTimer);
    this.el.classList.add('char-leaving');
    setTimeout(() => this.el.remove(), 700);
  }

  moveTo(slot: Position): void {
    this.slot = slot;
    this.el.dataset.slot = slot;
  }

  setMood(mood: string, force = false): void {
    if (mood === this.mood && !force) return;
    const startled = !force && STARTLE_MOODS.has(mood) && !STARTLE_MOODS.has(this.mood);
    this.mood = mood;
    this.moodEl.textContent = mood;
    const art = this.art();
    const url = art.character(this.info.folder, mood) ?? art.character(this.info.folder, 'neutral');
    this.blinkImg.removeAttribute('src');
    const blink = art.character(this.info.folder, `${mood}_blink`) ?? (url === art.character(this.info.folder, 'neutral') ? art.character(this.info.folder, 'blink') : undefined);
    if (blink) this.blinkImg.src = blink;
    this.showFace(url);
    if (startled) this.reactWith('jump');
  }

  reactWith(reaction: Reaction): void {
    this.react.classList.remove('react-jump', 'react-shake');
    void this.react.offsetWidth;
    this.react.classList.add(`react-${reaction}`);
  }

  /** Re-reads the art (e.g. when the test page switches sets). */
  reload(): void {
    this.setMood(this.mood, true);
  }

  destroy(): void {
    clearTimeout(this.blinkTimer);
  }

  private showFace(url: string | undefined): void {
    if (!url) return this.useSilhouette();
    if (this.current?.dataset.url === url) return;
    const img = el('img', 'char-face');
    img.alt = this.info.name;
    img.dataset.url = url;
    img.decoding = 'async';
    const old = this.current;
    this.current = img;
    img.addEventListener('error', () => {
      if (this.current === img) this.useSilhouette();
    });
    img.addEventListener('load', () => {
      if (this.current !== img) return;
      this.setDrawn(true);
      img.classList.add('shown');
      if (old) setTimeout(() => old.remove(), CROSSFADE_MS + 50);
    });
    this.faces.insertBefore(img, this.blinkImg);
    img.src = url;
  }

  private useSilhouette(): void {
    this.current = null;
    this.faces.querySelectorAll('.char-face').forEach((n) => n.remove());
    this.blinkImg.removeAttribute('src');
    this.setDrawn(false);
  }

  private setDrawn(drawn: boolean): void {
    if (drawn === this.drawn) return;
    this.drawn = drawn;
    this.el.classList.toggle('char-drawn', drawn);
    this.el.classList.toggle('char-placeholder', !drawn);
    if (!drawn && !this.body.querySelector('.silhouette')) this.body.prepend(el('div', 'silhouette'));
    if (drawn) this.body.querySelector('.silhouette')?.remove();
  }

  /** Blinks at a random moment every 2–6 seconds (only when there is a blink image for this mood). */
  private scheduleBlink(): void {
    clearTimeout(this.blinkTimer);
    this.blinkTimer = window.setTimeout(() => {
      if (this.blinkImg.getAttribute('src') && this.current && !this.el.closest('.idle-off')) {
        this.el.classList.add('blinking');
        setTimeout(() => this.el.classList.remove('blinking'), 130);
      }
      this.scheduleBlink();
    }, 2000 + Math.random() * 4000);
  }
}
