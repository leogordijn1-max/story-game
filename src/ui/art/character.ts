import type { Position, Reaction } from '../../engine/types';
import { el } from '../dom';
import type { ArtIndex } from './art-index';

const CROSSFADE_MS = 320;
/** Idle tempo ranges in seconds; every character picks its own value, so two characters never move in sync. Strength lives in styles.css. */
const BREATH_SECONDS = [4, 5];
const SWAY_SECONDS = [7, 10];
const NOD_MS = 520;
const between = ([lo, hi]: number[]) => lo + Math.random() * (hi - lo);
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
 * One character on stage: a drawn image per mood (crossfade on change), blinking, breathing, swaying and a nod per line,
 * or a silhouette placeholder when there is no art. Layers:
 *   .char (position, light/dark, enter/leave) > .char-react (jump/shake) > .char-talk (nod) > .char-idle (sway)
 *   > .char-bob (up and down with the breath) > .char-body > two .char-faces parts: lower (still) and upper (breathes).
 * Both parts hold the same images; masks in styles.css show the legs from the lower part and the upper body from the upper part.
 */
export class CharacterSprite {
  readonly el = el('div', 'char char-entering');
  slot: Position;
  mood = 'neutral';
  private body = el('div', 'char-body');
  private react = el('div', 'char-react');
  private talk = el('div', 'char-talk');
  private parts = [el('div', 'char-faces char-lower'), el('div', 'char-faces char-upper')];
  private blinkImgs = this.parts.map(() => el('img', 'char-blink'));
  private label = el('div', 'char-label');
  private moodEl = el('span', 'char-mood');
  /** The face image in use, one per part. */
  private current: HTMLImageElement[] | null = null;
  private currentUrl: string | undefined;
  private blinkTimer = 0;
  private drawn: boolean | null = null;
  private lastReact = 0;

  constructor(
    readonly info: CharacterInfo,
    private art: () => ArtIndex,
    slot: Position,
  ) {
    this.slot = slot;
    this.el.dataset.slot = slot;
    this.el.style.setProperty('--c', info.color ?? '#9aa0a6');
    // Each character gets its own rhythm and starting point.
    const breath = between(BREATH_SECONDS);
    const sway = between(SWAY_SECONDS);
    this.el.style.setProperty('--breath', `${breath.toFixed(2)}s`);
    this.el.style.setProperty('--sway', `${sway.toFixed(2)}s`);
    this.el.style.setProperty('--breath-phase', `${(-Math.random() * breath).toFixed(2)}s`);
    this.el.style.setProperty('--sway-phase', `${(-Math.random() * sway).toFixed(2)}s`);
    const idle = el('div', 'char-idle');
    const bob = el('div', 'char-bob');
    this.parts.forEach((part, i) => {
      this.blinkImgs[i].alt = '';
      part.append(this.blinkImgs[i]);
    });
    this.body.append(...this.parts);
    bob.append(this.body);
    idle.append(bob);
    this.talk.append(idle);
    this.react.append(this.talk);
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
    const blink = art.character(this.info.folder, `${mood}_blink`) ?? (url === art.character(this.info.folder, 'neutral') ? art.character(this.info.folder, 'blink') : undefined);
    for (const b of this.blinkImgs) {
      b.removeAttribute('src');
      if (blink) b.src = blink;
    }
    this.showFace(url);
    if (startled) this.reactWith('jump');
  }

  reactWith(reaction: Reaction): void {
    this.lastReact = performance.now();
    this.react.classList.remove('react-jump', 'react-shake');
    void this.react.offsetWidth;
    this.react.classList.add(`react-${reaction}`);
  }

  /** A small nod at the start of a spoken line (skipped right after a jump or shake, or while walking on). */
  nod(): void {
    if (performance.now() - this.lastReact < 600 || this.el.classList.contains('char-entering')) return;
    this.talk.classList.remove('nod');
    void this.talk.offsetWidth;
    this.talk.classList.add('nod');
    setTimeout(() => this.talk.classList.remove('nod'), NOD_MS);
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
    if (this.current && this.currentUrl === url) return;
    const imgs = this.parts.map((part, i) => {
      const img = el('img', 'char-face');
      img.alt = i === 0 ? this.info.name : '';
      img.decoding = 'async';
      part.insertBefore(img, this.blinkImgs[i]);
      return img;
    });
    const old = this.current;
    this.current = imgs;
    this.currentUrl = url;
    const [main] = imgs;
    main.addEventListener('error', () => {
      if (this.current === imgs) this.useSilhouette();
    });
    main.addEventListener('load', () => {
      if (this.current !== imgs) return;
      this.setDrawn(true);
      for (const img of imgs) img.classList.add('shown');
      if (old) setTimeout(() => old.forEach((o) => o.remove()), CROSSFADE_MS + 50);
    });
    for (const img of imgs) img.src = url;
  }

  private useSilhouette(): void {
    this.current = null;
    this.currentUrl = undefined;
    this.body.querySelectorAll('.char-face').forEach((n) => n.remove());
    for (const b of this.blinkImgs) b.removeAttribute('src');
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
      if (this.blinkImgs[0].getAttribute('src') && this.current && !this.el.closest('.idle-off')) {
        this.el.classList.add('blinking');
        setTimeout(() => this.el.classList.remove('blinking'), 130);
      }
      this.scheduleBlink();
    }, 2000 + Math.random() * 4000);
  }
}
