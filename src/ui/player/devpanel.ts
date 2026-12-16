import type { StoryRunner } from '../../engine/runner';
import { el } from '../dom';
import type { PlayerPlugin } from './plugins';

/** Dev-only panel with scene, line, stats, flags and module state. */
export class DevPanel {
  readonly el = el('details', 'devpanel');
  private pre = el('pre');

  constructor() {
    this.el.append(el('summary', undefined, 'dev'), this.pre);
  }

  update(runner: StoryRunner, background: string | undefined, plugins: PlayerPlugin[]): void {
    const s = runner.state;
    const type = runner.scene.type ? `  [type: ${runner.scene.type}]` : '';
    const lines = [
      `scene:   ${runner.sceneId}  (line ${Math.min(runner.lineIndex + 1, runner.lines.length)}/${runner.lines.length})${type}`,
      `bg:      ${background ?? '-'}`,
      `stats:   ${JSON.stringify(s.stats)}`,
      `flags:   ${JSON.stringify([...s.flags])}`,
      `modules: ${(runner.story.modules ?? []).join(', ') || 'none'}`,
    ];
    for (const [name, value] of Object.entries(s.modules)) lines.push(`  ${name}: ${JSON.stringify(value)}`);
    for (const p of plugins) {
      const extra = p.debug?.(s);
      if (extra) lines.push(`  ${p.module}: ${extra}`);
    }
    this.pre.textContent = lines.join('\n');
  }
}
