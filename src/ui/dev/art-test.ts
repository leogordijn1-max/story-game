import { loadStory } from '../../engine/load';
import type { Fx, Line } from '../../engine/types';
import { FX, REACTIONS } from '../../engine/types';
import { buildIndex, emptyIndex } from '../art/art-index';
import type { ArtIndex } from '../art/art-index';
import { button, el } from '../dom';
import { renderError } from '../error';
import { Stage } from '../player/stage';
import { TextBox } from '../player/textbox';

// Dev-only art test page (?dev=art): one scene from test-story with the art in public/test/packs/ (key 1)
// or public/test/ai/ (key 2), or a style preset of the style test (public/test/styles/<preset>/). Key 3 turns idle motion off and on, key 4 puts the characters on black (to spot light edges). Click or space for the next line.

const SCENE = 's007';
const SETS = ['packs', 'ai', 'styles/vn-clean', 'styles/cinematic', 'styles/dark'] as const;
const MOODS = ['neutral', 'happy', 'sad', 'scared', 'angry'];

async function loadSet(set: string): Promise<{ index: ArtIndex; count: number }> {
  try {
    const files = (await (await fetch(`/__art-list?dir=test/${set}`)).json()) as string[];
    return { index: buildIndex(files.map((f) => [f, `/test/${set}/${f}`])), count: files.length };
  } catch {
    return { index: emptyIndex, count: 0 };
  }
}

export async function startArtTest(root: HTMLElement): Promise<void> {
  root.replaceChildren();
  const page = el('div', 'player art-test');
  root.append(page);
  try {
    const story = await loadStory('test-story');
    const scene = story.scenes[SCENE];
    const lines: Line[] = (scene.lines ?? []).filter((l) => !l.text.startsWith('[TEST]'));
    const sets = await Promise.all(SETS.map(loadSet));

    // ?set=styles/A opens a set directly (the style test page links here).
    let setIndex = Math.max(0, SETS.indexOf(new URLSearchParams(location.search).get('set') as (typeof SETS)[number]));
    let idle = true;
    let lineIndex = 0;
    let speaker: string | null = null;
    const fx = new Set<Fx>();
    let dark = false;

    const stage = new Stage(sets[setIndex].index);
    const textbox = new TextBox();
    const ui = el('div', 'layer layer-ui');
    const bar = el('div', 'art-test-bar');
    ui.append(textbox.el, bar);
    page.append(stage.el, ui);
    stage.setBackground(scene.background ?? 'bg_basement_stairs');

    const showLine = () => {
      const line = lines[lineIndex];
      const id = line.speaker && story.characters[line.speaker] ? line.speaker : null;
      if (id) {
        const c = story.characters[id];
        stage.showCharacter({ id, name: c.name, color: c.color, folder: c.art ?? id }, line.mood, line.position, line.react);
      }
      speaker = id;
      stage.setSpeaking(id);
      textbox.show(id ? { name: story.characters[id].name, color: story.characters[id].color } : null, line.text, Infinity, () => {});
      renderBar();
    };

    const setMood = (mood: string) => {
      if (!speaker) return;
      const c = story.characters[speaker];
      stage.showCharacter({ id: speaker, name: c.name, color: c.color, folder: c.art ?? speaker }, mood);
    };

    const renderBar = () => {
      const row = (label: string, ...items: HTMLElement[]) => {
        const r = el('div', 'art-test-row');
        r.append(el('span', 'art-test-label', label), ...items);
        return r;
      };
      const toggle = (text: string, on: boolean, fn: () => void) => {
        const b = button(text, fn, 'seg-btn');
        b.setAttribute('aria-pressed', String(on));
        return b;
      };
      const set = sets[setIndex];
      bar.replaceChildren(
        row('Art', ...SETS.map((s, i) => toggle(i < 2 ? `${i + 1} ${s}` : s, i === setIndex, () => switchSet(i))),
          toggle(`3 idle ${idle ? 'on' : 'off'}`, idle, toggleIdle),
          toggle('4 on black', dark, toggleDark)),
        row('Mood', ...MOODS.map((m) => toggle(m, false, () => setMood(m)))),
        row('React', ...REACTIONS.map((r) => toggle(r, false, () => speaker && stageReact(r)))),
        row('Fx', ...FX.map((f) => toggle(f, fx.has(f), () => toggleFx(f)))),
        el('p', 'art-test-note', `public/test/${SETS[setIndex]}/ · ${set.count} files${set.count ? '' : ' (empty: placeholders)'} · speaker: ${speaker ?? 'narrator'} · click or space: next line`),
      );
    };

    const stageReact = (r: (typeof REACTIONS)[number]) => {
      const c = story.characters[speaker!];
      stage.showCharacter({ id: speaker!, name: c.name, color: c.color, folder: c.art ?? speaker! }, undefined, undefined, r);
    };
    const switchSet = (i: number) => {
      setIndex = i;
      stage.setArt(sets[i].index);
      renderBar();
    };
    const toggleDark = () => {
      dark = !dark;
      page.classList.toggle('art-test-dark', dark);
      renderBar();
    };
    const toggleIdle = () => {
      idle = !idle;
      stage.setIdle(idle);
      renderBar();
    };
    const toggleFx = (f: Fx) => {
      if (fx.has(f)) fx.delete(f);
      else fx.add(f);
      stage.setFx([...fx]);
      renderBar();
    };
    const next = () => {
      lineIndex = (lineIndex + 1) % lines.length;
      showLine();
    };

    page.addEventListener('click', (e) => {
      if (!(e.target as Element).closest('button, .art-test-bar')) next();
    });
    document.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      if (e.key === '1' || e.key === '2') switchSet(Number(e.key) - 1);
      else if (e.key === '3') toggleIdle();
      else if (e.key === '4') toggleDark();
      else if (e.code === 'Space') {
        e.preventDefault();
        next();
      }
    });
    showLine();
  } catch (e) {
    page.className = 'page error-page';
    renderError(page, e);
  }
}
