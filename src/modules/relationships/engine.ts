import { COMPARE_OPS, compare, validateComparison } from '../../engine/core-rules';
import { registerCondition, registerEffect, registerModule } from '../../engine/registry';
import type { ValidateContext } from '../../engine/registry';
import type { GameState } from '../../engine/types';

// A hidden value per character. Start value: "relationship": <n> on the character (default 0).

export type RelationshipsState = Record<string, number>;

export function relationships(state: GameState): RelationshipsState {
  return ((state.modules.relationships ??= {}) as RelationshipsState);
}

function checkCharacter(id: unknown, path: string, ctx: ValidateContext) {
  if (typeof id !== 'string') return ctx.err(path, 'must be a character id (text)');
  const chars = ctx.story.characters;
  if (typeof chars !== 'object' || chars === null || !(id in chars))
    ctx.err(path, `character "${id}" is not in "characters"`);
}

registerModule('relationships', {
  init(story) {
    const state: RelationshipsState = {};
    for (const [id, c] of Object.entries(story.characters)) state[id] = typeof c.relationship === 'number' ? c.relationship : 0;
    return state;
  },
  validateStory(ctx) {
    const chars = ctx.story.characters;
    if (typeof chars !== 'object' || chars === null) return;
    for (const [id, c] of Object.entries(chars as Record<string, Record<string, unknown>>))
      if (c && c.relationship !== undefined && typeof c.relationship !== 'number')
        ctx.err(`characters.${id}.relationship`, 'must be a number');
  },
});

registerEffect('relationships', {
  module: 'relationships',
  validate(value, path, ctx) {
    if (typeof value !== 'object' || value === null || Array.isArray(value))
      return ctx.err(path, 'must be an object like { "nora": 1, "sam": -1 }');
    for (const [id, n] of Object.entries(value)) {
      checkCharacter(id, `${path}.${id}`, ctx);
      if (typeof n !== 'number') ctx.err(`${path}.${id}`, 'must be a number (added to the relationship)');
    }
  },
  apply(value, state) {
    const rel = relationships(state);
    for (const [id, n] of Object.entries(value as Record<string, number>)) rel[id] = (rel[id] ?? 0) + n;
  },
});

registerCondition('relationship', {
  module: 'relationships',
  extraKeys: COMPARE_OPS,
  validate(c, p, ctx) {
    checkCharacter(c.relationship, `${p}.relationship`, ctx);
    validateComparison(c, p, ctx, '{ "relationship": "nora", ">=": 2 }');
  },
  check: (c, s) => compare(relationships(s)[c.relationship as string] ?? 0, c),
});
