import './core-rules';
import {
  conditionKeys,
  effectKeys,
  getConditionRule,
  getEffectRule,
  getModuleRule,
  getSceneTypeRule,
  mainConditionKeys,
  moduleNames,
  sceneTypeNames,
} from './registry';
import type { ValidateContext } from './registry';
import type { Story } from './types';
import { ART_STYLES, FX, POSITIONS, REACTIONS, ROLES, SHAPES } from './types';

/** Speaker id that never needs an entry in "characters". */
export const NARRATOR = 'narrator';

/**
 * Checks that parsed JSON matches the Story type and that all references point somewhere.
 * Returns a list of readable errors; an empty list means the story is valid.
 */
export function validateStory(data: unknown): string[] {
  const errors: string[] = [];
  const err = (path: string, msg: string) => errors.push(`${path}: ${msg}`);

  if (!isObject(data)) return ['story: must be a JSON object'];

  requireString(data, 'id', 'story', err);
  requireString(data, 'title', 'story', err);
  requireString(data, 'start', 'story', err);
  optionalStringArray(data, 'genres', 'story', err);
  optionalStringArray(data, 'modules', 'story', err);
  if (data.artStyle !== undefined && !(ART_STYLES as readonly unknown[]).includes(data.artStyle))
    err('story.artStyle', `must be one of: ${ART_STYLES.join(', ')} (leave it out for vn-clean)`);
  if (data.estimatedMinutes !== undefined && typeof data.estimatedMinutes !== 'number')
    err('story.estimatedMinutes', 'must be a number');

  const stats = new Set<string>();
  if (data.state !== undefined) {
    if (!isObject(data.state)) err('story.state', 'must be an object');
    else {
      if (data.state.stats !== undefined) {
        if (!isObject(data.state.stats)) err('story.state.stats', 'must be an object');
        else for (const [k, v] of Object.entries(data.state.stats))
          if (typeof v !== 'number') err(`story.state.stats.${k}`, 'must be a number');
          else if (getEffectRule(k)) err(`story.state.stats.${k}`, `"${k}" is a reserved effect name`);
          else stats.add(k);
      }
      optionalStringArray(data.state, 'flags', 'story.state', err);
    }
  }

  const modules = new Set(Array.isArray(data.modules) ? (data.modules as unknown[]).filter((m) => typeof m === 'string') : []);
  for (const m of modules)
    if (!getModuleRule(m)) err('story.modules', `unknown module "${m}". Known: ${moduleNames().join(', ')}`);

  const scenes = isObject(data.scenes) ? data.scenes : null;
  const sceneExists = (id: string) => !!scenes && Object.prototype.hasOwnProperty.call(scenes, id);
  const checkTarget = (path: string, id: unknown) => {
    if (typeof id !== 'string') err(path, 'must be a scene id (text)');
    else if (!sceneExists(id)) err(path, `scene "${id}" does not exist`);
  };

  const ctx: ValidateContext = {
    err,
    stats,
    story: data,
    modules,
    checkTarget,
    checkCondition: (path, cond) => checkCondition(path, cond, ctx, modules),
  };

  const characters = isObject(data.characters) ? data.characters : null;
  if (!characters) err('story.characters', 'must be an object');
  else for (const [id, c] of Object.entries(characters)) {
    if (!isObject(c)) err(`characters.${id}`, 'must be an object');
    else {
      requireString(c, 'name', `characters.${id}`, err);
      if (c.art !== undefined && typeof c.art !== 'string') err(`characters.${id}.art`, 'must be a folder name (text)');
      checkDesign(c, `characters.${id}`, err);
    }
  }

  for (const m of modules) getModuleRule(m)?.validateStory?.(ctx);

  if (!scenes) {
    err('story.scenes', 'must be an object');
    return errors;
  }

  if (typeof data.start === 'string' && !sceneExists(data.start))
    err('story.start', `scene "${data.start}" does not exist`);

  const checkNext = (path: string, next: unknown) => {
    if (typeof next === 'string') return checkTarget(path, next);
    if (!Array.isArray(next) || next.length === 0)
      return err(path, 'must be a scene id or a non-empty list of { "if": ..., "go": ... }');
    next.forEach((b, i) => {
      const p = `${path}[${i}]`;
      if (!isObject(b)) return err(p, 'must be an object with "go"');
      checkTarget(`${p}.go`, b.go);
      if (b.if !== undefined) ctx.checkCondition(`${p}.if`, b.if);
    });
    const last = next[next.length - 1];
    if (isObject(last) && last.if !== undefined)
      err(path, 'the last branch should have no "if" (it is the fallback)');
  };

  for (const [id, scene] of Object.entries(scenes)) {
    const sp = `scenes.${id}`;
    if (!isObject(scene)) {
      err(sp, 'must be an object');
      continue;
    }
    for (const key of ['type', 'background', 'music'] as const)
      if (scene[key] !== undefined && typeof scene[key] !== 'string') err(`${sp}.${key}`, 'must be text');
    if (scene.fx !== undefined) {
      if (!Array.isArray(scene.fx)) err(`${sp}.fx`, `must be a list, e.g. ["rain", "fog"]`);
      else scene.fx.forEach((f, j) => {
        if (!FX.includes(f as never)) err(`${sp}.fx[${j}]`, `unknown effect "${String(f)}". Known: ${FX.join(', ')}`);
      });
    }

    if (scene.ending !== undefined) {
      if (!isObject(scene.ending)) err(`${sp}.ending`, 'must be an object');
      else {
        requireString(scene.ending, 'id', `${sp}.ending`, err);
        requireString(scene.ending, 'title', `${sp}.ending`, err);
      }
    }

    if (scene.lines !== undefined) {
      if (!Array.isArray(scene.lines)) err(`${sp}.lines`, 'must be a list');
      else scene.lines.forEach((line, i) => {
        const lp = `${sp}.lines[${i}]`;
        if (!isObject(line)) return err(lp, 'must be an object');
        requireString(line, 'text', lp, err);
        if (line.speaker !== undefined && typeof line.speaker !== 'string') err(`${lp}.speaker`, 'must be text');
        if (line.mood !== undefined && typeof line.mood !== 'string') err(`${lp}.mood`, 'must be text');
        if (line.position !== undefined && !POSITIONS.includes(line.position as never))
          err(`${lp}.position`, `must be one of: ${POSITIONS.join(', ')}`);
        if (characters && typeof line.speaker === 'string' && line.speaker !== NARRATOR && !(line.speaker in characters))
          err(`${lp}.speaker`, `character "${line.speaker}" is not in "characters"`);
        if (line.requires !== undefined) ctx.checkCondition(`${lp}.requires`, line.requires);
        if (line.react !== undefined && !REACTIONS.includes(line.react as never))
          err(`${lp}.react`, `must be one of: ${REACTIONS.join(', ')}`);
        if (line.leave !== undefined) {
          if (!Array.isArray(line.leave)) err(`${lp}.leave`, 'must be a list of character ids');
          else line.leave.forEach((who, j) => {
            if (typeof who !== 'string' || !characters || !(who in characters))
              err(`${lp}.leave[${j}]`, `character "${String(who)}" is not in "characters"`);
          });
        }
      });
    }

    if (scene.choices !== undefined) {
      if (!Array.isArray(scene.choices)) err(`${sp}.choices`, 'must be a list');
      else scene.choices.forEach((choice, i) => {
        const cp = `${sp}.choices[${i}]`;
        if (!isObject(choice)) return err(cp, 'must be an object');
        requireString(choice, 'text', cp, err);
        checkNext(`${cp}.next`, choice.next);
        if (choice.requires !== undefined) ctx.checkCondition(`${cp}.requires`, choice.requires);
        if (choice.effects !== undefined) checkEffects(`${cp}.effects`, choice.effects, ctx, modules);
      });
    }

    if (scene.next !== undefined) checkNext(`${sp}.next`, scene.next);

    let selfRouting = false;
    if (typeof scene.type === 'string') {
      const rule = getSceneTypeRule(scene.type);
      if (!rule) err(`${sp}.type`, `unknown scene type "${scene.type}". Known: ${sceneTypeNames().join(', ') || 'none'}`);
      else {
        needsModule(rule.module, `type "${scene.type}"`, `${sp}.type`, ctx, modules);
        rule.validate(scene, sp, ctx);
        selfRouting = !!rule.selfRouting;
      }
    }

    const hasChoices = Array.isArray(scene.choices) && scene.choices.length > 0;
    if (!selfRouting && !scene.ending && !hasChoices && scene.next === undefined)
      err(sp, 'needs "choices", "next" or "ending" (otherwise the player gets stuck)');
  }

  return errors;
}

type Err = (path: string, msg: string) => void;

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function requireString(obj: Record<string, unknown>, key: string, path: string, err: Err) {
  if (typeof obj[key] !== 'string') err(`${path}.${key}`, obj[key] === undefined ? 'is missing' : 'must be text');
}

function optionalStringArray(obj: Record<string, unknown>, key: string, path: string, err: Err) {
  const v = obj[key];
  if (v !== undefined && (!Array.isArray(v) || v.some((x) => typeof x !== 'string')))
    err(`${path}.${key}`, 'must be a list of text');
}

function needsModule(module: string | undefined, key: string, path: string, ctx: ValidateContext, modules: Set<string>) {
  if (module && !modules.has(module)) ctx.err(path, `${key.startsWith('type') ? key : `"${key}"`} needs the module "${module}" in "modules"`);
}

function checkCondition(path: string, cond: unknown, ctx: ValidateContext, modules: Set<string>): void {
  if (!isObject(cond)) return ctx.err(path, 'must be an object');
  const keys = mainConditionKeys(cond);
  if (keys.length === 0)
    return ctx.err(path, `unknown condition ${JSON.stringify(cond)}. Known: ${conditionKeys().join(', ')}`);
  if (keys.length > 1)
    return ctx.err(path, `one condition per object (found ${keys.join(', ')}); combine them with "all" or "any"`);
  const key = keys[0];
  const rule = getConditionRule(key)!;
  needsModule(rule.module, key, path, ctx, modules);
  for (const k of Object.keys(cond))
    if (k !== key && !rule.extraKeys?.includes(k)) ctx.err(`${path}.${k}`, `unknown key next to "${key}"`);
  rule.validate(cond, path, ctx);
}

function checkEffects(path: string, effects: unknown, ctx: ValidateContext, modules: Set<string>): void {
  if (!isObject(effects)) return ctx.err(path, 'must be an object');
  for (const [key, value] of Object.entries(effects)) {
    const p = `${path}.${key}`;
    const rule = getEffectRule(key);
    if (rule) {
      needsModule(rule.module, key, p, ctx, modules);
      rule.validate(value, p, ctx);
    } else if (ctx.stats.has(key)) {
      if (typeof value !== 'number') ctx.err(p, `must be a number (added to the stat "${key}")`);
    } else {
      const statList = [...ctx.stats].join(', ') || 'none declared';
      ctx.err(p, `unknown effect. Known: ${effectKeys().join(', ')}, or a stat from state.stats (${statList})`);
    }
  }
}

export function assertStory(data: unknown): asserts data is Story {
  const errors = validateStory(data);
  if (errors.length) throw new StoryError('The story file has errors', errors);
}

export class StoryError extends Error {
  constructor(message: string, readonly details: string[] = []) {
    super(message);
  }
}

/** The optional design block of a character: only types are checked here (the art tool checks completeness). */
function checkDesign(c: Record<string, unknown>, path: string, err: (path: string, msg: string) => void): void {
  const text = (key: string) => {
    if (c[key] !== undefined && typeof c[key] !== 'string') err(`${path}.${key}`, 'must be text');
  };
  if (c.age !== undefined && (typeof c.age !== 'number' || !Number.isInteger(c.age) || c.age < 0))
    err(`${path}.age`, 'must be an age in whole years');
  ['vibe', 'admirable', 'who', 'hair', 'proportion', 'signature', 'contradiction', 'posture', 'expression_range'].forEach(text);
  if (c.role !== undefined && !(ROLES as readonly unknown[]).includes(c.role)) err(`${path}.role`, `must be one of: ${ROLES.join(', ')}`);
  if (c.shape !== undefined) {
    const sh = c.shape;
    if (!isObject(sh)) err(`${path}.shape`, 'must be { "form": "round" | "square" | "triangle", "where": "…" }');
    else {
      if (!(SHAPES as readonly unknown[]).includes(sh.form)) err(`${path}.shape.form`, `must be one of: ${SHAPES.join(', ')}`);
      if (typeof sh.where !== 'string') err(`${path}.shape.where`, 'must be text: where the shape shows (hair, shoulders, face, …)');
    }
  }
  if (c.avoid !== undefined && (!Array.isArray(c.avoid) || c.avoid.some((x) => typeof x !== 'string')))
    err(`${path}.avoid`, 'must be a list of texts (what the art must not show)');
  if (c.clothing !== undefined && (!Array.isArray(c.clothing) || c.clothing.some((x) => typeof x !== 'string')))
    err(`${path}.clothing`, 'must be a list of texts (3–4 pieces, each with its state)');
  if (c.palette !== undefined) {
    const pa = c.palette;
    if (!isObject(pa) || typeof pa.main !== 'string' || typeof pa.accent !== 'string') err(`${path}.palette`, 'must be { "main": "…", "accent": "…" } (colours in words)');
    else if (pa.hex !== undefined && (!Array.isArray(pa.hex) || pa.hex.some((h) => typeof h !== 'string' || !/^#[0-9a-f]{3,8}$/i.test(h))))
      err(`${path}.palette.hex`, 'must be a list of hex colours like "#2f4a5a"');
  }
  if (c.expressions !== undefined && (!isObject(c.expressions) || Object.values(c.expressions).some((x) => typeof x !== 'string')))
    err(`${path}.expressions`, 'must be an object: mood → description (body language first, then the face)');
}
