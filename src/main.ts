import { loadStory } from './engine/load';
import { readSave } from './save/saves';
import { applySettings } from './save/settings';
import './modules/ui';
import { App } from './ui/app';
import './ui/styles.css';

applySettings();

const root = document.querySelector<HTMLElement>('#app');
if (root) {
  const params = new URLSearchParams(location.search);
  // ?story=<id> jumps straight into a story (handy for testing).
  const requested = params.get('story');
  if (import.meta.env.DEV && params.get('dev') === 'art') {
    // Dev-only art test page; not part of the production build.
    void import('./ui/dev/art-test').then((m) => m.startArtTest(root));
  } else if (import.meta.env.DEV && params.get('dev') === 'styles') {
    // Dev-only style comparison (npm run art -- <story> --style-test).
    void import('./ui/dev/style-test').then((m) => m.startStyleTest(root));
  } else if (requested) {
    const app = new App(root);
    loadStory(requested).then((story) => app.play(story, readSave(story.id)), app.error);
  } else {
    new App(root).menu();
  }
}
