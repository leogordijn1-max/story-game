import { StoryRunner } from '../../engine/runner';
import type { Choice, Ending, Fx, Story } from '../../engine/types';
import { FX } from '../../engine/types';
import { NARRATOR } from '../../engine/validate';
import { clearSave, writeSave } from '../../save/saves';
import type { SaveData } from '../../save/saves';
import { CHARS_PER_SECOND, getSettings } from '../../save/settings';
import { button, el, fadeMs, wait } from '../dom';
import { renderError } from '../error';
import type { Nav, Screen } from '../nav';
import { storyArtIndex } from '../art/art-index';
import { DevPanel } from './devpanel';
import { pluginsFor } from './plugins';
import type { HudWidget, PlayerContext } from './plugins';
import { Stage } from './stage';
import { TextBox } from './textbox';

/**
 * line:    a line is typing or waiting for a click
 * next:    last line shown; a click continues via scene.next
 * choices: choices are on screen
 * ending:  ending panel is on screen
 * module:  a module's scene type is in charge (e.g. a minigame)
 * busy:    a scene transition is running
 */
type Phase = 'line' | 'next' | 'choices' | 'ending' | 'module' | 'busy';

export function createPlayer(nav: Nav, story: Story, save: SaveData | null): Screen {
  const runner = new StoryRunner(story);
  const root = el('div', 'player');
  const stage = new Stage(storyArtIndex(story.id));
  const textbox = new TextBox();
  const choices = el('div', 'choices');
  const ui = el('div', 'layer layer-ui');
  const fade = el('div', 'fade on');
  const dev = import.meta.env.DEV ? new DevPanel() : null;

  const menuButton = button('Menu', () => nav.menu(), 'menu-button');
  const hud = el('div', 'hud');
  ui.append(textbox.el, choices, menuButton, hud);
  if (dev) ui.append(dev.el);
  root.append(stage.el, ui, fade);

  let phase: Phase = 'busy';
  let background = save?.background;
  let fx: Fx[] = (save?.fx ?? []).filter((f): f is Fx => FX.includes(f as Fx));
  /** Characters who leave once the current line is done. */
  let pendingLeave: string[] = [];
  let ending: HTMLElement | null = null;
  /** Cleanup of the module that handles the current scene, if any. */
  let sceneCleanup: (() => void) | void = undefined;

  // ---- modules ----

  const plugins = pluginsFor(story);
  const ctx: PlayerContext = {
    runner,
    story,
    ui,
    fx: stage.fxLayer,
    choicesEl: choices,
    settings: getSettings,
    showChoices: () => {
      const list = runner.visibleChoices();
      if (list.length) showChoices(list);
      return list.length;
    },
    go: (sceneId) => void go(() => runner.jump(sceneId)),
  };
  const widgets: HudWidget[] = [];
  for (const p of plugins) {
    const w = p.hud?.(ctx);
    if (w) {
      widgets.push(w);
      hud.append(w.el);
    }
  }
  const sceneHandler = (type: string | undefined) => {
    for (const p of plugins) if (type && p.sceneTypes?.[type]) return p.sceneTypes[type];
    return undefined;
  };

  // ---- scene flow ----

  function enterScene(): void {
    const scene = runner.scene;
    const previous = background;
    if (scene.background) background = scene.background;
    // Effects belong to a place: they stay with the background unless the scene sets them.
    if (scene.fx) fx = [...scene.fx];
    else if (background !== previous) fx = [];
    stage.setBackground(background);
    stage.setFx(fx);
    stage.clearCharacters();
    pendingLeave = [];
    choices.replaceChildren();
    ending?.remove();
    ending = null;
    textbox.el.hidden = runner.lines.length === 0;
    for (const w of widgets) w.update(runner.state);

    if (scene.ending) clearSave(story.id);
    else writeSave({ ...runner.snapshot(), storyId: story.id, background, fx });

    if (runner.lines.length) showLine();
    else afterLines();
  }

  function applyLeave(): void {
    if (pendingLeave.length) stage.leave(pendingLeave);
    pendingLeave = [];
  }

  function showLine(): void {
    applyLeave();
    const line = runner.currentLine!;
    const id = line.speaker && line.speaker !== NARRATOR && story.characters[line.speaker] ? line.speaker : null;
    const character = id ? story.characters[id] : null;
    if (id && character)
      stage.showCharacter(
        { id, name: character.name, color: character.color, folder: character.art ?? id },
        line.mood,
        line.position,
        line.react,
      );
    pendingLeave = line.leave ?? [];
    stage.setSpeaking(id);
    phase = 'line';
    updateDev();
    const speaker = character ? { name: character.name, color: character.color } : null;
    textbox.show(speaker, line.text, CHARS_PER_SECOND[getSettings().textSpeed], () => {
      if (runner.linesDone) safe(afterLines);
      else textbox.showHint();
    });
  }

  function afterLines(): void {
    applyLeave();
    const scene = runner.scene;
    updateDev();
    if (scene.ending) return showEnding(scene.ending);
    const handler = sceneHandler(scene.type);
    if (scene.type && !handler) throw new Error(`Scene "${runner.sceneId}": no module handles type "${scene.type}".`);
    if (handler) {
      phase = 'module';
      textbox.hideHint();
      sceneCleanup = handler.afterLines(ctx);
      return;
    }
    const list = runner.visibleChoices();
    if (list.length) return showChoices(list);
    if (scene.next === undefined)
      throw new Error(`Scene "${runner.sceneId}": every choice is hidden by "requires", so the player is stuck.`);
    if (!runner.lines.length) {
      phase = 'next'; // a scene without lines continues straight away
      return void setTimeout(() => void go(() => runner.continue()));
    }
    phase = 'next';
    textbox.showHint();
  }

  function advance(): void {
    if (phase === 'line') {
      if (textbox.typing) textbox.finish();
      else if (!runner.linesDone) {
        runner.advanceLine();
        showLine();
      }
    } else if (phase === 'next') {
      void go(() => runner.continue());
    }
  }

  /** Fade to black, change scene, fade back in. */
  async function go(action: () => void): Promise<void> {
    if (phase === 'busy') return;
    phase = 'busy';
    textbox.stop();
    runCleanup();
    fade.classList.add('on');
    await wait(fadeMs());
    if (!safe(() => {
      action();
      enterScene();
    })) return;
    fade.classList.remove('on');
  }

  // ---- choices and ending ----

  function showChoices(list: Choice[]): void {
    phase = 'choices';
    textbox.hideHint();
    choices.replaceChildren(
      ...list.map((choice, i) => {
        const b = button('', () => {
          if (phase !== 'choices') return;
          void go(() => runner.choose(choice));
        }, 'choice');
        b.append(el('span', 'choice-num', String(i + 1)), choice.text);
        b.style.animationDelay = `${i * 140}ms`;
        return b;
      }),
    );
  }

  function showEnding(end: Ending): void {
    phase = 'ending';
    textbox.hideHint();
    ending = el('div', 'ending');
    const card = el('div', 'ending-card');
    const actions = el('div', 'ending-actions');
    actions.append(
      button('Play again', () =>
        void go(() => {
          runner.restart();
          background = undefined;
          fx = [];
        }),
      ),
      button('Main menu', () => nav.menu(), 'btn btn-quiet'),
    );
    card.append(el('p', 'ending-kicker', 'Ending'), el('h2', 'ending-title', end.title));
    if (end.tone) card.append(el('p', 'ending-tone', end.tone));
    card.append(actions);
    ending.append(card);
    ui.append(ending);
  }

  // ---- errors, input, dev ----

  /** Runs fn; on error shows the error inside the player instead of a blank screen. */
  function safe(fn: () => void): boolean {
    try {
      fn();
      return true;
    } catch (e) {
      phase = 'busy';
      textbox.stop();
      runCleanup();
      const panel = el('div', 'page error-page player-error');
      renderError(panel, e);
      panel.append(button('Main menu', () => nav.menu()));
      root.replaceChildren(panel);
      return false;
    }
  }

  function runCleanup(): void {
    const fn = sceneCleanup;
    sceneCleanup = undefined;
    fn?.();
  }

  function updateDev(): void {
    dev?.update(runner, background, plugins);
  }

  const onClick = (e: MouseEvent) => {
    if ((e.target as Element).closest('button, details, a, input')) return;
    safe(advance);
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.code === 'Space' || e.code === 'Enter') {
      if ((e.target as Element).closest?.('button, summary, input')) return; // they handle their own keys
      e.preventDefault();
      safe(advance);
    } else if (phase === 'choices' && /^[1-9]$/.test(e.key)) {
      choices.querySelectorAll('button')[Number(e.key) - 1]?.click();
    } else if (e.key === 'Escape') {
      nav.menu();
    }
  };

  root.addEventListener('click', onClick);
  document.addEventListener('keydown', onKey);

  // ---- start ----

  if (save) {
    try {
      runner.restore(save);
    } catch (e) {
      console.warn('Save could not be restored; starting over.', e);
      clearSave(story.id);
      background = undefined;
      fx = [];
      runner.restart();
    }
  }
  if (safe(enterScene)) {
    requestAnimationFrame(() => fade.classList.remove('on'));
  }

  return {
    el: root,
    destroy() {
      textbox.stop();
      runCleanup();
      for (const w of widgets) w.destroy?.();
      stage.destroy();
      document.removeEventListener('keydown', onKey);
    },
  };
}
