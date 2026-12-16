import { listStoryIds, loadStory } from './engine/load';
import { showError } from './ui/error';
import { startPlayer } from './ui/player';

async function main(root: HTMLElement): Promise<void> {
  try {
    const ids = listStoryIds();
    const requested = new URLSearchParams(location.search).get('story');
    const id = requested ?? ids[0];
    if (!id) throw new Error('No stories found in the stories folder.');
    const story = await loadStory(id);
    document.title = `${story.title} – Story Game`;
    startPlayer(root, story);
  } catch (e) {
    showError(root, e);
  }
}

const root = document.querySelector<HTMLElement>('#app');
if (root) void main(root);
