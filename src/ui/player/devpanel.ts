import type { StoryRunner } from '../../engine/runner';
import { el } from '../dom';

/** Dev-only panel with scene, line, stats, flags and module state. */
export class DevPanel {
  readonly el = el('details', 'devpanel');
  private pre = el('pre');

  constructor() {
    this.el.append(el('summary', undefined, 'dev'), this.pre);
  }

  update(runner: StoryRunner, background?: string): void {
    const s = runner.state;
    this.pre.textContent = [
      `scene:   ${runner.sceneId}  (line ${Math.min(runner.lineIndex + 1, runner.lines.length)}/${runner.lines.length})`,
      `bg:      ${background ?? '-'}`,
      `stats:   ${JSON.stringify(s.stats)}`,
      `flags:   ${JSON.stringify([...s.flags])}`,
      `modules: ${JSON.stringify(s.modules)}`,
    ].join('\n');
  }
}
