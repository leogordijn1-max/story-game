import { loadStory } from './engine/load';
import { readSave } from './save/saves';
import { applySettings } from './save/settings';
import './modules/ui';
import { App } from './ui/app';
import './ui/styles.css';

applySettings();

const root = document.querySelector<HTMLElement>('#app');
if (root) {
  const app = new App(root);
  // ?story=<id> jumps straight into a story (handy for testing).
  const requested = new URLSearchParams(location.search).get('story');
  if (requested) {
    loadStory(requested).then((story) => app.play(story, readSave(story.id)), app.error);
  } else {
    app.menu();
  }
}
