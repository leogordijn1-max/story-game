import { CHARS_PER_SECOND, FONT_SIZES, TEXT_SPEEDS, getSettings, updateSettings } from '../save/settings';
import type { Settings } from '../save/settings';
import { button, el } from './dom';
import type { Nav, Screen } from './nav';
import { TextBox } from './player/textbox';

const PREVIEW = "The light hasn't turned for three nights. Someone has to go up there.";

export function createSettings(nav: Nav): Screen {
  const root = el('div', 'page settings');
  const header = el('header', 'page-header');
  header.append(button('Back', nav.menu, 'btn btn-quiet'), el('h2', 'page-title', 'Settings'));

  const preview = new TextBox();
  preview.el.classList.add('textbox-preview');
  const replay = () => preview.show(null, PREVIEW, CHARS_PER_SECOND[getSettings().textSpeed], () => {});

  const form = el('div', 'settings-list');
  form.append(
    segmented('Text speed', TEXT_SPEEDS, 'textSpeed', replay),
    segmented('Text size', FONT_SIZES, 'fontSize', replay),
    toggleRow('Relaxed timers', 'relaxedTimers', 'Doubles the time for timed choices and minigames.'),
    volumeRow(),
  );
  root.append(header, form, preview.el);
  replay();
  return { el: root, destroy: () => preview.stop() };
}

function segmented<K extends 'textSpeed' | 'fontSize'>(
  label: string,
  options: readonly Settings[K][],
  key: K,
  onChange: () => void,
): HTMLElement {
  const row = el('div', 'setting');
  const group = el('div', 'seg');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', label);
  const buttons = options.map((value) => {
    const b = button(value, () => {
      updateSettings({ [key]: value } as Partial<Settings>);
      buttons.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      onChange();
    }, 'seg-btn');
    b.setAttribute('aria-pressed', String(getSettings()[key] === value));
    return b;
  });
  group.append(...buttons);
  row.append(el('span', 'setting-label', label), group);
  return row;
}

function toggleRow(label: string, key: 'relaxedTimers', note: string): HTMLElement {
  const row = el('div', 'setting');
  const group = el('div', 'seg');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', label);
  const buttons = (['Off', 'On'] as const).map((text) => {
    const value = text === 'On';
    const b = button(text, () => {
      updateSettings({ [key]: value });
      buttons.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    }, 'seg-btn');
    b.setAttribute('aria-pressed', String(getSettings()[key] === value));
    return b;
  });
  group.append(...buttons);
  row.append(el('span', 'setting-label', label), group, el('span', 'setting-note', note));
  return row;
}

function volumeRow(): HTMLElement {
  const row = el('div', 'setting');
  const input = el('input', 'range');
  input.type = 'range';
  input.min = '0';
  input.max = '100';
  input.value = String(getSettings().volume);
  input.setAttribute('aria-label', 'Volume');
  const value = el('span', 'setting-value', `${input.value}%`);
  input.addEventListener('input', () => {
    updateSettings({ volume: Number(input.value) });
    value.textContent = `${input.value}%`;
  });
  const control = el('div', 'range-wrap');
  control.append(input, value);
  row.append(el('span', 'setting-label', 'Volume'), control, el('span', 'setting-note', 'Audio arrives in a later update.'));
  return row;
}
