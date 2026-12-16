import { applyEffects, checkCondition, resolveNext } from './conditions';
import { getModuleRule } from './registry';
import type { Choice, GameState, Line, Scene, Story } from './types';

/** Plain-JSON copy of the runner state, for saving. */
export interface Snapshot {
  sceneId: string;
  stats: Record<string, number>;
  flags: string[];
  modules: Record<string, unknown>;
}

/** Plays a story: tracks the current scene, line and state. Knows nothing about the screen. */
export class StoryRunner {
  state!: GameState;
  sceneId!: string;
  lineIndex = 0;
  private visibleLines: Line[] = [];

  constructor(readonly story: Story) {
    this.restart();
  }

  restart(): void {
    this.state = {
      stats: { ...(this.story.state?.stats ?? {}) },
      flags: new Set(this.story.state?.flags ?? []),
      modules: {},
    };
    this.initModules();
    this.enter(this.story.start);
  }

  snapshot(): Snapshot {
    return {
      sceneId: this.sceneId,
      stats: { ...this.state.stats },
      flags: [...this.state.flags],
      modules: structuredClone(this.state.modules),
    };
  }

  /** Restores a snapshot at the start of its scene. Throws if the scene no longer exists. */
  restore(snap: Snapshot): void {
    if (!this.story.scenes[snap.sceneId]) throw new Error(`Saved scene "${snap.sceneId}" no longer exists.`);
    const stats = { ...(this.story.state?.stats ?? {}) };
    for (const [k, v] of Object.entries(snap.stats ?? {})) if (k in stats && typeof v === 'number') stats[k] = v;
    this.state = {
      stats,
      flags: new Set((snap.flags ?? []).filter((f) => typeof f === 'string')),
      modules: structuredClone(snap.modules ?? {}),
    };
    this.initModules(); // fills in state for modules the save doesn't have yet
    this.enter(snap.sceneId);
  }

  /** Jumps to a scene directly (used by modules: onTimeout, onWin, onLose). */
  jump(sceneId: string): void {
    this.enter(sceneId);
  }

  private initModules(): void {
    for (const name of this.story.modules ?? []) {
      const init = getModuleRule(name)?.init;
      if (init && !(name in this.state.modules)) this.state.modules[name] = init(this.story);
    }
  }

  get scene(): Scene {
    return this.story.scenes[this.sceneId];
  }

  /** The scene's lines whose "requires" held when the scene started. */
  get lines(): Line[] {
    return this.visibleLines;
  }

  get currentLine(): Line | undefined {
    return this.lines[this.lineIndex];
  }

  /** True once all lines of the scene have been shown. */
  get linesDone(): boolean {
    return this.lineIndex >= this.lines.length - 1;
  }

  advanceLine(): void {
    if (!this.linesDone) this.lineIndex++;
  }

  visibleChoices(): Choice[] {
    return (this.scene.choices ?? []).filter((c) => !c.requires || checkCondition(c.requires, this.state));
  }

  choose(choice: Choice): void {
    applyEffects(choice.effects, this.state);
    this.goTo(resolveNext(choice.next, this.state), `a choice in scene "${this.sceneId}"`);
  }

  /** For scenes without choices that continue via their own "next". */
  continue(): void {
    if (this.scene.next === undefined) throw new Error(`Scene "${this.sceneId}" has no choices, no next and no ending.`);
    this.goTo(resolveNext(this.scene.next, this.state), `scene "${this.sceneId}"`);
  }

  private goTo(target: string | null, from: string): void {
    if (target === null) throw new Error(`No "next" branch matched for ${from}. Add a branch without "if" as fallback.`);
    this.enter(target);
  }

  private enter(id: string): void {
    if (!this.story.scenes[id]) throw new Error(`Scene "${id}" does not exist.`);
    this.sceneId = id;
    this.lineIndex = 0;
    this.visibleLines = (this.scene.lines ?? []).filter((l) => !l.requires || checkCondition(l.requires, this.state));
  }
}
