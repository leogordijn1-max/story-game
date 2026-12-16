import { el } from '../../ui/dom';
import { registerPlayerPlugin } from '../../ui/player/plugins';
import { inventory, itemsOf } from './engine';

// A bag icon with the item count in the HUD; tap it for the list. New items show a short notice.

const BAG_ICON = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8h12l-1 12H7L6 8z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>`;

registerPlayerPlugin({
  module: 'inventory',
  hud(ctx) {
    const items = itemsOf(ctx.story);
    const root = el('div', 'hud-inventory');
    const toggle = el('button', 'hud-button');
    toggle.type = 'button';
    toggle.setAttribute('aria-label', 'Inventory');
    toggle.innerHTML = BAG_ICON;
    const count = el('span', 'hud-count');
    toggle.append(count);
    const panel = el('div', 'inventory-panel');
    panel.hidden = true;
    const toast = el('div', 'hud-toast');
    toast.hidden = true;
    root.append(toggle, panel, toast);

    let known: string[] | null = null; // null until the first update, so a loaded save shows no notices
    let toastTimer = 0;

    toggle.addEventListener('click', () => {
      panel.hidden = !panel.hidden;
    });

    return {
      el: root,
      update(state) {
        const now = inventory(state).items;
        count.textContent = String(now.length);
        count.hidden = now.length === 0;

        panel.replaceChildren(el('h3', 'inventory-title', 'Inventory'));
        if (!now.length) panel.append(el('p', 'inventory-empty', 'Nothing yet.'));
        for (const id of now) {
          const row = el('div', 'inventory-item');
          row.append(el('span', 'inventory-name', items[id]?.name ?? id));
          if (items[id]?.description) row.append(el('span', 'inventory-desc', items[id].description!));
          panel.append(row);
        }

        const gained = known ? now.filter((id) => !known!.includes(id)) : [];
        const lost = known ? known.filter((id) => !now.includes(id)) : [];
        known = [...now];
        const notes = [...gained.map((id) => `+ ${items[id]?.name ?? id}`), ...lost.map((id) => `− ${items[id]?.name ?? id}`)];
        if (notes.length) {
          toast.textContent = notes.join('   ');
          toast.hidden = false;
          toast.classList.remove('hud-toast-show');
          void toast.offsetWidth;
          toast.classList.add('hud-toast-show');
          clearTimeout(toastTimer);
          toastTimer = window.setTimeout(() => (toast.hidden = true), 3200);
        }
      },
      destroy: () => clearTimeout(toastTimer),
    };
  },
});
