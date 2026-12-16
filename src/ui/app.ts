import type { Story } from '../engine/types';
import type { SaveData } from '../save/saves';
import { button, el, fadeMs, wait } from './dom';
import { renderError } from './error';
import { createLibrary } from './library';
import { createMenu } from './menu';
import type { Nav, Screen } from './nav';
import { createPlayer } from './player/player';
import { createSettings } from './settings-screen';

/** Shows one screen at a time, with a fade between screens. */
export class App implements Nav {
  private current: Screen | null = null;
  private queue = Promise.resolve();

  constructor(private root: HTMLElement) {}

  menu = () => this.show(() => createMenu(this));
  library = () => this.show(() => createLibrary(this));
  settings = () => this.show(() => createSettings(this));
  play = (story: Story, save: SaveData | null) => this.show(() => createPlayer(this, story, save));
  error = (e: unknown) => this.show(() => this.errorScreen(e));

  private show(make: () => Screen): void {
    this.queue = this.queue.then(async () => {
      const old = this.current;
      if (old) {
        old.el.classList.add('screen-hidden');
        await wait(fadeMs());
        old.destroy?.();
        old.el.remove();
      }
      let next: Screen;
      try {
        next = make();
      } catch (e) {
        next = this.errorScreen(e);
      }
      next.el.classList.add('screen', 'screen-hidden');
      this.root.append(next.el);
      void next.el.offsetWidth; // start the fade-in from opacity 0
      next.el.classList.remove('screen-hidden');
      this.current = next;
    });
  }

  private errorScreen(e: unknown): Screen {
    const page = el('div', 'page error-page');
    renderError(page, e);
    page.append(button('Main menu', () => this.menu()));
    return { el: page };
  }
}
