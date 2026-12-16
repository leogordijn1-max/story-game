import type { StoryRunner } from '../../engine/runner';
import type { GameState, Story } from '../../engine/types';
import type { Settings } from '../../save/settings';

// How modules hook into the player without player.ts knowing about them.

export interface PlayerContext {
  readonly runner: StoryRunner;
  readonly story: Story;
  /** The UI layer (above the picture); add overlays here and remove them in cleanup. */
  readonly ui: HTMLElement;
  /** The effects layer (above characters, below the UI). */
  readonly fx: HTMLElement;
  /** The container the standard choices are drawn in. */
  readonly choicesEl: HTMLElement;
  settings(): Settings;
  /** Shows the scene's visible choices as usual. Returns how many were shown. */
  showChoices(): number;
  /** Fades to another scene (e.g. onTimeout / onWin). Ignored while a transition runs. */
  go(sceneId: string): void;
}

export interface SceneTypeHandler {
  /**
   * Called when the scene's lines are done, instead of the standard choices / next.
   * Return a cleanup function; it runs when the scene is left (or the player closes).
   */
  afterLines(ctx: PlayerContext): (() => void) | void;
}

export interface HudWidget {
  el: HTMLElement;
  /** Called after every state change (scene entered). */
  update(state: GameState): void;
  destroy?(): void;
}

export interface PlayerPlugin {
  module: string;
  sceneTypes?: Record<string, SceneTypeHandler>;
  /** A small widget in the HUD (top right), only when the story turns the module on. */
  hud?(ctx: PlayerContext): HudWidget;
  /** Extra lines for the dev panel. */
  debug?(state: GameState): string | undefined;
}

const plugins = new Map<string, PlayerPlugin>();

export function registerPlayerPlugin(plugin: PlayerPlugin): void {
  plugins.set(plugin.module, plugin);
}

/** Plugins of the modules this story turns on. */
export function pluginsFor(story: Story): PlayerPlugin[] {
  return (story.modules ?? []).map((m) => plugins.get(m)).filter((p): p is PlayerPlugin => !!p);
}
