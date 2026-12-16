import { button, el } from '../../../ui/dom';
import { registerMinigameUI } from '../ui';

// Tap the pad that lights up before the time runs out. "rounds" (default 3), "window" seconds (default 1.5).

registerMinigameUI('quicktime', (host) => {
  const rounds = (host.scene.rounds as number | undefined) ?? 3;
  const windowMs = ((host.scene.window as number | undefined) ?? 1.5) * 1000 * host.timeScale;

  const pads = [0, 1, 2].map((i) => {
    const b = button('', () => tap(i), 'pad pad-qt');
    b.append(el('span', 'pad-key', String(i + 1)));
    b.setAttribute('aria-label', `Pad ${i + 1}`);
    return b;
  });
  const row = el('div', 'pads pads-3');
  row.append(...pads);
  const bar = el('div', 'mg-bar');
  const fill = el('div', 'mg-fill');
  bar.append(fill);
  host.area.append(row, bar);

  let round = 0;
  let lit = -1;
  let over = false;
  let timer = 0;

  const next = () => {
    lit = -1;
    pads.forEach((p) => p.classList.remove('lit'));
    fill.style.transition = 'none';
    fill.style.transform = 'scaleX(1)';
    host.status(`Round ${round + 1}/${rounds} · get ready`);
    timer = window.setTimeout(light, 600 + Math.random() * 900);
  };

  const light = () => {
    lit = Math.floor(Math.random() * 3);
    pads[lit].classList.add('lit');
    host.status(`Round ${round + 1}/${rounds} · tap!`);
    void fill.offsetWidth;
    fill.style.transition = `transform ${windowMs}ms linear`;
    fill.style.transform = 'scaleX(0)';
    timer = window.setTimeout(() => end(false), windowMs);
  };

  const end = (win: boolean) => {
    over = true;
    clearTimeout(timer);
    fill.style.transition = 'none';
    host.finish(win);
  };

  function tap(i: number) {
    if (over || lit < 0) return; // taps before a pad lights are ignored
    clearTimeout(timer);
    if (i !== lit) {
      pads[i].classList.add('wrong');
      return end(false);
    }
    pads[i].classList.add('hit');
    setTimeout(() => pads[i].classList.remove('hit'), 300);
    round++;
    if (round >= rounds) end(true);
    else next();
  }

  const onKey = (e: KeyboardEvent) => {
    if (/^[1-3]$/.test(e.key) && !e.repeat) tap(Number(e.key) - 1);
  };
  document.addEventListener('keydown', onKey);
  next();

  return () => {
    over = true;
    clearTimeout(timer);
    document.removeEventListener('keydown', onKey);
  };
});
