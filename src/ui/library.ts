import { listStoryIds, loadStory } from '../engine/load';
import type { Story } from '../engine/types';
import { clearSave, readSave } from '../save/saves';
import { button, el } from './dom';
import { renderError } from './error';
import type { Nav, Screen } from './nav';

type Entry = { id: string; story: Story } | { id: string; error: unknown };

export function createLibrary(nav: Nav): Screen {
  const root = el('div', 'page library');
  const header = el('header', 'page-header');
  header.append(button('Back', nav.menu, 'btn btn-quiet'), el('h2', 'page-title', 'Stories'));
  const list = el('div', 'library-list');
  list.append(el('p', 'muted', 'Loading…'));
  root.append(header, list);

  void Promise.all(
    listStoryIds().map((id): Promise<Entry> =>
      loadStory(id).then((story) => ({ id, story }), (error: unknown) => ({ id, error })),
    ),
  ).then((entries) => {
    list.replaceChildren();
    if (!entries.length) list.append(el('p', 'muted', 'No stories yet.'));
    for (const entry of entries) list.append('story' in entry ? storyCard(nav, entry.story) : brokenCard(entry.id, entry.error));
  });

  return { el: root };
}

function storyCard(nav: Nav, story: Story): HTMLElement {
  const card = el('article', 'story-card');
  card.append(el('h3', 'story-title', story.title));

  const meta = el('div', 'story-meta');
  for (const g of story.genres ?? []) meta.append(el('span', 'chip', g));
  if (story.estimatedMinutes) meta.append(el('span', 'story-time', `~${story.estimatedMinutes} min`));
  card.append(meta);

  const save = readSave(story.id);
  const actions = el('div', 'story-actions');
  if (save) {
    card.append(el('p', 'story-progress', 'In progress'));
    actions.append(
      button('Continue', () => nav.play(story, save)),
      button('Start over', () => {
        clearSave(story.id);
        nav.play(story, null);
      }, 'btn btn-quiet'),
    );
  } else {
    actions.append(button('Play', () => nav.play(story, null)));
  }
  card.append(actions);
  return card;
}

function brokenCard(id: string, error: unknown): HTMLElement {
  const card = el('article', 'story-card story-card-broken');
  card.append(el('h3', 'story-title', id));
  renderError(card, error);
  return card;
}
