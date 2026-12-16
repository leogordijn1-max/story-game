import { el } from '../dom';

export interface Speaker {
  name: string;
  color?: string;
}

/** The text box with typewriter effect. A speaker of null means narration (no name, italic). */
export class TextBox {
  readonly el = el('div', 'textbox');
  private nameEl = el('div', 'tb-name');
  private textEl = el('p', 'tb-text');
  private shown = el('span');
  private rest = el('span', 'tb-rest');
  private hint = el('div', 'tb-hint', '▾');
  private frame = 0;
  private full = '';
  private onDone?: () => void;
  typing = false;

  constructor() {
    this.textEl.append(this.shown, this.rest);
    this.hint.setAttribute('aria-hidden', 'true');
    this.el.append(this.nameEl, this.textEl, this.hint);
    this.hideHint();
  }

  show(speaker: Speaker | null, text: string, charsPerSecond: number, onDone: () => void): void {
    this.stop();
    this.nameEl.textContent = speaker?.name ?? '';
    this.nameEl.style.color = speaker?.color ?? '';
    this.nameEl.hidden = !speaker?.name;
    this.textEl.classList.toggle('narration', !speaker);
    this.hideHint();
    this.full = text;
    this.onDone = onDone;

    if (!Number.isFinite(charsPerSecond)) return this.finish();
    this.typing = true;
    // The untyped rest stays in place (invisible), so words don't jump to the next line while typing.
    this.render(0);
    const start = performance.now();
    const tick = (now: number) => {
      const n = Math.floor(((now - start) / 1000) * charsPerSecond);
      if (n >= this.full.length) return this.finish();
      this.render(n);
      this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
  }

  /** Completes the current line at once. */
  finish(): void {
    cancelAnimationFrame(this.frame);
    this.typing = false;
    this.render(this.full.length);
    const done = this.onDone;
    this.onDone = undefined;
    done?.();
  }

  stop(): void {
    cancelAnimationFrame(this.frame);
    this.typing = false;
    this.onDone = undefined;
  }

  showHint(): void {
    this.hint.hidden = false;
  }

  hideHint(): void {
    this.hint.hidden = true;
  }

  private render(n: number): void {
    this.shown.textContent = this.full.slice(0, n);
    this.rest.textContent = this.full.slice(n);
  }
}
