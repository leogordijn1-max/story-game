import { button, el } from '../../../ui/dom';
import { registerMinigameUI } from '../ui';

// Watch the pads light up in order, then repeat the order. "length" (default 4).

registerMinigameUI('sequence', (host) => {
  const length = (host.scene.length as number | undefined) ?? 4;
  const order = Array.from({ length }, () => Math.floor(Math.random() * 4));

  const pads = [0, 1, 2, 3].map((i) => {
    const b = button('', () => tap(i), `pad pad-seq pad-seq-${i}`);
    b.append(el('span', 'pad-key', String(i + 1)));
    b.setAttribute('aria-label', `Pad ${i + 1}`);
    b.disabled = true;
    return b;
  });
  const grid = el('div', 'pads pads-4');
  grid.append(...pads);
  const dots = el('div', 'mg-dots');
  const dotEls = order.map(() => dots.appendChild(el('span', 'mg-dot')));
  host.area.append(grid, dots);

  let pos = 0;
  let accepting = false;
  let over = false;
  const timers: number[] = [];
  const later = (ms: number, fn: () => void) => timers.push(window.setTimeout(fn, ms));

  const flash = (i: number, ms: number) => {
    pads[i].classList.add('lit');
    later(ms, () => pads[i].classList.remove('lit'));
  };

  // Play the order: 550 ms on, 250 ms off.
  host.status('Watch…');
  order.forEach((i, n) => later(700 + n * 800, () => flash(i, 550)));
  later(700 + length * 800, () => {
    accepting = true;
    pads.forEach((p) => (p.disabled = false));
    host.status('Your turn');
  });

  function tap(i: number) {
    if (!accepting || over) return;
    flash(i, 220);
    if (i !== order[pos]) {
      over = true;
      pads[i].classList.add('wrong');
      return host.finish(false);
    }
    dotEls[pos].classList.add('done');
    pos++;
    if (pos >= length) {
      over = true;
      host.finish(true);
    }
  }

  const onKey = (e: KeyboardEvent) => {
    if (/^[1-4]$/.test(e.key) && !e.repeat) tap(Number(e.key) - 1);
  };
  document.addEventListener('keydown', onKey);

  return () => {
    over = true;
    timers.forEach(clearTimeout);
    document.removeEventListener('keydown', onKey);
  };
});
