import { loadStory } from '../engine/load';
import { lastSave } from '../save/saves';
import { button, el } from './dom';
import type { Nav, Screen } from './nav';

export function createMenu(nav: Nav): Screen {
  const root = el('div', 'menu');
  const save = lastSave();

  const cont = button('Continue', async () => {
    if (!save) return;
    try {
      nav.play(await loadStory(save.storyId), save);
    } catch (e) {
      nav.error(e);
    }
  }, 'menu-item');
  cont.disabled = !save;

  const items = el('nav', 'menu-items');
  items.append(cont, button('Stories', nav.library, 'menu-item'), button('Settings', nav.settings, 'menu-item'));
  root.append(el('h1', 'menu-title', 'Story Game'), items);
  return { el: root };
}
