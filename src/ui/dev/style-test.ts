import { button, el } from '../dom';

// Dev-only style comparison (?dev=styles): the images of `npm run art -- <story> --style-test`,
// one column per style, one row per mood, with the style text under each column.
// "Dark" puts them on black (light edges show up there); "In scene" opens the art test page with that style.

interface StylesInfo {
  character: string;
  moods: string[];
  styles: Record<string, { name: string; style: string }>;
}

export async function startStyleTest(root: HTMLElement): Promise<void> {
  root.replaceChildren();
  const page = el('div', 'style-test');
  root.append(page);

  let info: StylesInfo;
  try {
    info = (await (await fetch('/test/styles/styles.json')).json()) as StylesInfo;
  } catch {
    page.append(el('p', 'style-test-empty', 'No style test yet. Run: npm run art -- test-story --style-test'));
    return;
  }

  let dark = false;
  const head = el('div', 'style-test-head');
  const title = el('h1', '', `Style test: ${info.character}`);
  const darkBtn = button('Dark', () => {
    dark = !dark;
    page.classList.toggle('style-test-dark', dark);
    darkBtn.setAttribute('aria-pressed', String(dark));
  }, 'seg-btn');
  darkBtn.setAttribute('aria-pressed', 'false');
  head.append(title, darkBtn);

  const grid = el('div', 'style-test-grid');
  grid.style.setProperty('--cols', String(Object.keys(info.styles).length));
  for (const [key, s] of Object.entries(info.styles)) {
    const col = el('section', 'style-test-col');
    col.append(el('h2', '', `${key}. ${s.name}`));
    const row = el('div', 'style-test-images');
    for (const mood of info.moods) {
      const fig = el('figure');
      const img = el('img');
      img.src = `/test/styles/${key}/characters/${info.character}/${mood}.webp?t=${Date.now()}`;
      img.alt = `${s.name}, ${mood}`;
      img.addEventListener('error', () => fig.classList.add('missing'));
      fig.append(img, el('figcaption', '', mood));
      row.append(fig);
    }
    const open = el('a', 'seg-btn', 'In scene');
    open.href = `/?dev=art&set=styles/${key}`;
    col.append(row, el('p', 'style-test-text', s.style), open);
    grid.append(col);
  }
  page.append(head, grid);
}
