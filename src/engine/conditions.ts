import './core-rules';
import { getConditionRule, getEffectRule, mainConditionKeys } from './registry';
import type { Condition, Effects, GameState, Next } from './types';

// Runtime evaluation. Stories are validated at load time, so shapes are trusted here.

export function checkCondition(cond: Condition, state: GameState): boolean {
  const [key] = mainConditionKeys(cond);
  const rule = key ? getConditionRule(key) : undefined;
  if (!rule) throw new Error(`Unknown condition: ${JSON.stringify(cond)}`);
  return rule.check(cond, state, (sub) => checkCondition(sub as Condition, state));
}

export function applyEffects(effects: Effects | undefined, state: GameState): void {
  if (!effects) return;
  for (const [key, value] of Object.entries(effects)) {
    const rule = getEffectRule(key);
    if (rule) rule.apply(value, state);
    else if (typeof value === 'number') state.stats[key] = (state.stats[key] ?? 0) + value;
    else throw new Error(`Unknown effect "${key}"`);
  }
}

/** Returns the scene id to go to, or null if no branch matches. */
export function resolveNext(next: Next, state: GameState): string | null {
  if (typeof next === 'string') return next;
  for (const branch of next) {
    if (!branch.if || checkCondition(branch.if, state)) return branch.go;
  }
  return null;
}
