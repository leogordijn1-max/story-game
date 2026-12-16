import { timeScale } from '../../save/settings';
import { el } from '../../ui/dom';
import { registerPlayerPlugin } from '../../ui/player/plugins';

// Timed choices: a draining bar above the choices and a soft red pulse at the edges.

registerPlayerPlugin({
  module: 'timer',
  sceneTypes: {
    timed: {
      afterLines(ctx) {
        const scene = ctx.runner.scene;
        const onTimeout = scene.onTimeout!;
        if (ctx.showChoices() === 0) return ctx.go(onTimeout);

        const total = (scene.seconds ?? 8) * 1000 * timeScale();
        const bar = el('div', 'timer-bar');
        const fill = el('div', 'timer-fill');
        bar.append(fill);
        ctx.choicesEl.prepend(bar);
        ctx.fx.classList.add('timer-pulse');

        const start = performance.now();
        let frame = 0;
        const tick = (now: number) => {
          const left = Math.max(0, 1 - (now - start) / total);
          fill.style.transform = `scaleX(${left})`;
          ctx.fx.style.setProperty('--urgency', (1 - left).toFixed(3));
          ctx.fx.classList.toggle('timer-urgent', left < 0.35);
          if (left <= 0) return ctx.go(onTimeout);
          frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);

        return () => {
          cancelAnimationFrame(frame);
          bar.remove();
          ctx.fx.classList.remove('timer-pulse', 'timer-urgent');
          ctx.fx.style.removeProperty('--urgency');
        };
      },
    },
  },
});
