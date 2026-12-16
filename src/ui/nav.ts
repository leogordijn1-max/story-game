import type { Story } from '../engine/types';
import type { SaveData } from '../save/saves';

export interface Screen {
  el: HTMLElement;
  destroy?(): void;
}

/** Navigation between screens; implemented by App. */
export interface Nav {
  menu(): void;
  library(): void;
  settings(): void;
  play(story: Story, save: SaveData | null): void;
  error(error: unknown): void;
}
