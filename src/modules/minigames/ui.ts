import type { Scene } from '../../engine/types';
import { timeScale } from '../../save/settings';
import { el } from '../../ui/dom';
import { registerPlayerPlugin } from '../../ui/player/plugins';

// Runs the minigame named in scene.game in an overlay, then goes to onWin or onLose.

export interface MinigameHost {
  scene: Scene & Record<string, unknown>;
  /** The game's area inside the overlay. */
  area: HTMLElement;
  /** Short status text above the game ("Round 2/3", "Your turn"). */
  status(text: string): void;
  /** Multiplier for time limits (2 with "Relaxed timers"). */
  timeScale: number;
  finish(win: boolean): void;
}

/** Starts a game; returns a cleanup function. */
export type MinigameUI = (host: MinigameHost) => () => void;

const games = new Map<string, MinigameUI>();

export function registerMinigameUI(name: string, game: MinigameUI): void {
  games.set(name, game);
}

registerPlayerPlugin({
  module: 'minigames',
  sceneTypes: {
    minigame: {
      afterLines(ctx) {
        const scene = ctx.runner.scene as Scene & Record<string, unknown>;
        const game = games.get(scene.game as string);
        if (!game) throw new Error(`Minigame "${String(scene.game)}" has no UI.`);

        const overlay = el('div', 'minigame');
        const status = el('p', 'minigame-status');
        const area = el('div', 'minigame-area');
        overlay.append(status, area);
        ctx.ui.append(overlay);

        let done = false;
        let resultTimer = 0;
        const stop = game({
          scene,
          area,
          timeScale: timeScale(),
          status: (text) => (status.textContent = text),
          finish(win) {
            if (done) return;
            done = true;
            overlay.classList.add(win ? 'minigame-won' : 'minigame-lost');
            status.textContent = win ? 'Success' : 'Failed';
            resultTimer = window.setTimeout(() => ctx.go((win ? scene.onWin : scene.onLose)!), 1000);
          },
        });

        return () => {
          stop();
          clearTimeout(resultTimer);
          overlay.remove();
        };
      },
    },
  },
});
