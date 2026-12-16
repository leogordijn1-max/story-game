import { registerModule, registerSceneType } from '../../engine/registry';

// A scene with "type": "timed": choices under time pressure; at 0 the story goes to "onTimeout".

registerModule('timer');

registerSceneType('timed', {
  module: 'timer',
  validate(scene, path, ctx) {
    if (typeof scene.seconds !== 'number' || scene.seconds <= 0) ctx.err(`${path}.seconds`, 'must be a number above 0');
    ctx.checkTarget(`${path}.onTimeout`, scene.onTimeout);
    if (!Array.isArray(scene.choices) || scene.choices.length === 0) ctx.err(`${path}.choices`, 'a timed scene needs choices');
  },
});
