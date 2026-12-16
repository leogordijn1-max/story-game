import { StoryError } from '../engine/validate';

/** Shows a readable error screen instead of a blank page. */
export function showError(root: HTMLElement, error: unknown): void {
  console.error(error);
  const title = error instanceof Error ? error.message : String(error);
  const details = error instanceof StoryError ? error.details : [];
  root.replaceChildren();

  const h = document.createElement('h2');
  h.textContent = 'Something went wrong';
  const p = document.createElement('p');
  p.textContent = title;
  root.append(h, p);

  if (details.length) {
    const pre = document.createElement('pre');
    pre.textContent = details.map((d) => `• ${d}`).join('\n');
    root.append(pre);
  }
}
