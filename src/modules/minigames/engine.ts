import { registerModule, registerSceneType } from '../../engine/registry';
import type { ValidateContext } from '../../engine/registry';

// A scene with "type": "minigame" and "game": "<name>" plays a minigame, then goes to onWin or onLose.

export interface MinigameRule {
  /** Validates the game's own options on the scene (e.g. "rounds"). */
  validate?(scene: Record<string, unknown>, path: string, ctx: ValidateContext): void;
}

const games = new Map<string, MinigameRule>();

export function registerMinigame(name: string, rule: MinigameRule = {}): void {
  games.set(name, rule);
}

function optionalNumber(scene: Record<string, unknown>, key: string, path: string, ctx: ValidateContext, min: number, max: number) {
  const v = scene[key];
  if (v !== undefined && (typeof v !== 'number' || v < min || v > max))
    ctx.err(`${path}.${key}`, `must be a number from ${min} to ${max}`);
}

registerMinigame('quicktime', {
  validate(scene, path, ctx) {
    optionalNumber(scene, 'rounds', path, ctx, 1, 10);
    optionalNumber(scene, 'window', path, ctx, 0.3, 10);
  },
});

registerMinigame('sequence', {
  validate: (scene, path, ctx) => optionalNumber(scene, 'length', path, ctx, 2, 10),
});

registerModule('minigames');

registerSceneType('minigame', {
  module: 'minigames',
  selfRouting: true,
  validate(scene, path, ctx) {
    const game = typeof scene.game === 'string' ? games.get(scene.game) : undefined;
    if (!game) ctx.err(`${path}.game`, `must be one of: ${[...games.keys()].join(', ')}`);
    else game.validate?.(scene, path, ctx);
    ctx.checkTarget(`${path}.onWin`, scene.onWin);
    ctx.checkTarget(`${path}.onLose`, scene.onLose);
  },
});
