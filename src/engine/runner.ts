import { applyEffects, checkCondition, resolveNext } from './conditions';
import type { Choice, GameState, Line, Scene, Story } from './types';

/** Plays a story: tracks the current scene, line and state. Knows nothing about the screen. */
export class StoryRunner {
  state!: GameState;
  sceneId!: string;
  lineIndex = 0;

  constructor(readonly story: Story) {
    this.restart();
  }

  restart(): void {
    this.state = {
      stats: { ...(this.story.state?.stats ?? {}) },
      flags: new Set(this.story.state?.flags ?? []),
      modules: {},
    };
    this.enter(this.story.start);
  }

  get scene(): Scene {
    return this.story.scenes[this.sceneId];
  }

  get lines(): Line[] {
    return this.scene.lines ?? [];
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
  }
}
