import { StoryError } from '../engine/validate';
import { el } from './dom';

/** Fills a container with a readable error instead of a blank page. */
export function renderError(container: HTMLElement, error: unknown): void {
  console.error(error);
  const title = error instanceof Error ? error.message : String(error);
  const details = error instanceof StoryError ? error.details : [];
  container.append(el('h2', 'error-title', 'Something went wrong'), el('p', 'error-message', title));
  if (details.length) container.append(el('pre', 'error-details', details.map((d) => `• ${d}`).join('\n')));
}
