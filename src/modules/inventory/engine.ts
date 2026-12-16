import { registerCondition, registerEffect, registerModule } from '../../engine/registry';
import type { ValidateContext } from '../../engine/registry';
import type { GameState, Story } from '../../engine/types';

// Items are declared in story.json: "items": { "key": { "name": "Brass key", "description": "..." } }.

export interface ItemInfo {
  name: string;
  description?: string;
}

export interface InventoryState {
  items: string[];
}

export const itemsOf = (story: Story) => (story.items ?? {}) as Record<string, ItemInfo>;

export function inventory(state: GameState): InventoryState {
  return ((state.modules.inventory ??= { items: [] }) as InventoryState);
}

const declared = (ctx: ValidateContext) => {
  const items = ctx.story.items;
  return typeof items === 'object' && items !== null ? Object.keys(items) : [];
};

function checkItemList(value: unknown, path: string, ctx: ValidateContext) {
  if (!Array.isArray(value) || value.length === 0) return ctx.err(path, 'must be a non-empty list of item ids');
  value.forEach((id, i) => checkItem(id, `${path}[${i}]`, ctx));
}

function checkItem(id: unknown, path: string, ctx: ValidateContext) {
  if (typeof id !== 'string') return ctx.err(path, 'must be an item id (text)');
  const known = declared(ctx);
  if (!known.includes(id)) ctx.err(path, `item "${id}" is not in "items" (${known.join(', ') || 'none declared'})`);
}

registerModule('inventory', {
  init: () => ({ items: [] }) satisfies InventoryState,
  validateStory(ctx) {
    const items = ctx.story.items;
    if (items === undefined) return;
    if (typeof items !== 'object' || items === null || Array.isArray(items)) return ctx.err('story.items', 'must be an object');
    for (const [id, info] of Object.entries(items)) {
      const p = `items.${id}`;
      if (typeof info !== 'object' || info === null) ctx.err(p, 'must be an object with "name"');
      else {
        if (typeof (info as ItemInfo).name !== 'string') ctx.err(`${p}.name`, 'is missing');
        const d = (info as ItemInfo).description;
        if (d !== undefined && typeof d !== 'string') ctx.err(`${p}.description`, 'must be text');
      }
    }
  },
});

registerEffect('addItems', {
  module: 'inventory',
  validate: checkItemList,
  apply(value, state) {
    const inv = inventory(state);
    for (const id of value as string[]) if (!inv.items.includes(id)) inv.items.push(id);
  },
});

registerEffect('removeItems', {
  module: 'inventory',
  validate: checkItemList,
  apply(value, state) {
    const inv = inventory(state);
    inv.items = inv.items.filter((id) => !(value as string[]).includes(id));
  },
});

registerCondition('item', {
  module: 'inventory',
  validate: (c, p, ctx) => checkItem(c.item, `${p}.item`, ctx),
  check: (c, s) => inventory(s).items.includes(c.item as string),
});

registerCondition('notItem', {
  module: 'inventory',
  validate: (c, p, ctx) => checkItem(c.notItem, `${p}.notItem`, ctx),
  check: (c, s) => !inventory(s).items.includes(c.notItem as string),
});
