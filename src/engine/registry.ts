import type { GameState } from './types';

// Effects and conditions are looked up here by key. The engine core registers its own keys
// (core-rules.ts); modules (src/modules/, phase 3) register theirs, without changing the core.

export interface ValidateContext {
  /** Report a validation error at a path. */
  err(path: string, msg: string): void;
  /** Validate a nested condition (for keys like "all" / "any"). */
  checkCondition(path: string, cond: unknown): void;
  /** Stat names declared in story.state.stats. */
  stats: Set<string>;
}

export interface EffectRule {
  /** Module that must be listed in story.modules to use this key; omit for core keys. */
  module?: string;
  validate(value: unknown, path: string, ctx: ValidateContext): void;
  apply(value: unknown, state: GameState): void;
}

export interface ConditionRule {
  module?: string;
  /** Other keys allowed next to the main key, e.g. ">=" next to "stat". */
  extraKeys?: readonly string[];
  validate(cond: Record<string, unknown>, path: string, ctx: ValidateContext): void;
  check(cond: Record<string, unknown>, state: GameState, checkCondition: (c: unknown) => boolean): boolean;
}

const effects = new Map<string, EffectRule>();
const conditions = new Map<string, ConditionRule>();

export function registerEffect(key: string, rule: EffectRule): void {
  if (effects.has(key)) throw new Error(`Effect "${key}" is registered twice.`);
  effects.set(key, rule);
}

export function registerCondition(key: string, rule: ConditionRule): void {
  if (conditions.has(key)) throw new Error(`Condition "${key}" is registered twice.`);
  conditions.set(key, rule);
}

export const getEffectRule = (key: string) => effects.get(key);
export const getConditionRule = (key: string) => conditions.get(key);
export const effectKeys = () => [...effects.keys()];
export const conditionKeys = () => [...conditions.keys()];

/** The registered condition keys present in a condition object (valid conditions have exactly one). */
export function mainConditionKeys(cond: Record<string, unknown>): string[] {
  return Object.keys(cond).filter((k) => conditions.has(k));
}
