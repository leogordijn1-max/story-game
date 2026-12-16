import { StoryRunner } from '../engine/runner';
import type { Story } from '../engine/types';
import { showError } from './error';

/** Plain, unstyled story player: lines one by one, then choices or the ending. */
export function startPlayer(root: HTMLElement, story: Story): void {
  const runner = new StoryRunner(story);

  const safely = (fn: () => void) => {
    try {
      fn();
      render();
    } catch (e) {
      detach();
      showError(root, e);
    }
  };

  const advance = () => {
    if (!runner.linesDone) safely(() => runner.advanceLine());
  };

  const onClick = (e: MouseEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    advance();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.code !== 'Space' || e.repeat) return;
    if ((e.target as HTMLElement).closest('button')) return; // space on a focused button presses it
    e.preventDefault();
    advance();
  };
  const detach = () => {
    root.removeEventListener('click', onClick);
    document.removeEventListener('keydown', onKey);
  };
  root.addEventListener('click', onClick);
  document.addEventListener('keydown', onKey);

  function render(): void {
    root.replaceChildren();
    const scene = runner.scene;

    const title = document.createElement('h1');
    title.textContent = story.title;
    root.append(title);
    if (import.meta.env.DEV) root.append(debugInfo(runner));

    const line = runner.currentLine;
    if (line) {
      const p = document.createElement('p');
      const name = line.speaker ? story.characters[line.speaker]?.name : undefined;
      if (name) {
        const b = document.createElement('b');
        b.textContent = `${name}: `;
        p.append(b);
      }
      p.append(line.text);
      root.append(p);
    }

    if (!runner.linesDone) {
      root.append(small('(click or press space to continue)'));
      return;
    }

    if (scene.ending) {
      const h = document.createElement('h2');
      h.textContent = `Ending: ${scene.ending.title}`;
      root.append(h, button('Play again', () => safely(() => runner.restart())));
      return;
    }

    const choices = runner.visibleChoices();
    if (choices.length) {
      const list = document.createElement('div');
      choices.forEach((choice) => {
        list.append(button(choice.text, () => safely(() => runner.choose(choice))));
        list.append(document.createElement('br'));
      });
      root.append(list);
    } else if (scene.next !== undefined) {
      root.append(button('Continue', () => safely(() => runner.continue())));
    } else {
      throw new Error(`Scene "${runner.sceneId}": every choice is hidden by "requires", so the player is stuck.`);
    }
  }

  safely(() => {});
}

function button(text: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.textContent = text;
  b.addEventListener('click', onClick);
  return b;
}

function small(text: string): HTMLElement {
  const s = document.createElement('small');
  s.textContent = text;
  return s;
}

/** Dev-only: current scene, stats and flags, to check effects and conditions. */
function debugInfo(runner: StoryRunner): HTMLElement {
  const pre = document.createElement('pre');
  pre.textContent = `[dev] scene: ${runner.sceneId}  stats: ${JSON.stringify(runner.state.stats)}  flags: ${JSON.stringify([...runner.state.flags])}`;
  return pre;
}
