import { registerCondition, registerEffect, registerModule } from './registry';
import type { ValidateContext } from './registry';

// Core effect and condition keys. Stat numbers in "effects" are handled by the engine itself
// (a key that matches a stat in story.state.stats), so they are not registered here.

const isStringList = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

function flagList(value: unknown, path: string, ctx: ValidateContext) {
  if (!isStringList(value)) ctx.err(path, 'must be a list of flag names');
}

registerEffect('setFlags', {
  validate: flagList,
  apply: (value, state) => (value as string[]).forEach((f) => state.flags.add(f)),
});

registerEffect('clearFlags', {
  validate: flagList,
  apply: (value, state) => (value as string[]).forEach((f) => state.flags.delete(f)),
});

registerCondition('flag', {
  validate: (c, p, ctx) => typeof c.flag !== 'string' && ctx.err(`${p}.flag`, 'must be text'),
  check: (c, s) => s.flags.has(c.flag as string),
});

registerCondition('notFlag', {
  validate: (c, p, ctx) => typeof c.notFlag !== 'string' && ctx.err(`${p}.notFlag`, 'must be text'),
  check: (c, s) => !s.flags.has(c.notFlag as string),
});

// Stats and flags are built into the engine; "stats" may still be listed in "modules".
registerModule('stats');

/** Comparison keys usable next to a numeric condition, e.g. { "stat": "courage", ">=": 2 }. */
export const COMPARE_OPS = ['>=', '>', '<', '<=', '==', '!='] as const;

/** Validates the comparison keys of a numeric condition. */
export function validateComparison(c: Record<string, unknown>, path: string, ctx: ValidateContext, example: string): void {
  const ops = COMPARE_OPS.filter((op) => op in c);
  if (ops.length === 0) ctx.err(path, `needs a comparison, e.g. ${example}`);
  for (const op of ops) if (typeof c[op] !== 'number') ctx.err(`${path}.${op}`, 'must be a number');
}

/** True if value passes every comparison in c. */
export function compare(value: number, c: Record<string, unknown>): boolean {
  return COMPARE_OPS.every((op) => {
    const t = c[op];
    if (typeof t !== 'number') return true;
    switch (op) {
      case '>=': return value >= t;
      case '>': return value > t;
      case '<': return value < t;
      case '<=': return value <= t;
      case '==': return value === t;
      case '!=': return value !== t;
    }
  });
}

registerCondition('stat', {
  extraKeys: COMPARE_OPS,
  validate(c, p, ctx) {
    if (typeof c.stat !== 'string') ctx.err(`${p}.stat`, 'must be text');
    else if (!ctx.stats.has(c.stat))
      ctx.err(`${p}.stat`, `stat "${c.stat}" is not declared in state.stats (${[...ctx.stats].join(', ') || 'none'})`);
    validateComparison(c, p, ctx, '{ "stat": "courage", ">=": 2 }');
  },
  check: (c, s) => compare(s.stats[c.stat as string] ?? 0, c),
});

for (const key of ['all', 'any'] as const) {
  registerCondition(key, {
    validate(c, p, ctx) {
      const list = c[key];
      if (!Array.isArray(list) || list.length === 0) return ctx.err(`${p}.${key}`, 'must be a non-empty list of conditions');
      list.forEach((sub, i) => ctx.checkCondition(`${p}.${key}[${i}]`, sub));
    },
    check: (c, _s, checkSub) => {
      const list = c[key] as unknown[];
      return key === 'all' ? list.every(checkSub) : list.some(checkSub);
    },
  });
}
