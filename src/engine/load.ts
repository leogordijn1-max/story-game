import type { Story } from './types';
import { StoryError, assertStory } from './validate';

// Every stories/<id>/story.json, as raw text, so a typo gives a readable error instead of a broken build.
const storyFiles = import.meta.glob('/stories/*/story.json', { query: '?raw', import: 'default' }) as Record<
  string,
  () => Promise<string>
>;

/** Story ids found in the stories folder. */
export function listStoryIds(): string[] {
  return Object.keys(storyFiles)
    .map((path) => path.split('/')[2])
    .sort();
}

export async function loadStory(id: string): Promise<Story> {
  const path = `/stories/${id}/story.json`;
  const loader = storyFiles[path];
  if (!loader) throw new StoryError(`Story "${id}" not found`, [`No file at stories/${id}/story.json`]);

  const text = await loader();
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new StoryError(`stories/${id}/story.json is not valid JSON`, [describeJsonError(text, e)]);
  }
  try {
    assertStory(data);
  } catch (e) {
    if (e instanceof StoryError) throw new StoryError(`stories/${id}/story.json has errors`, e.details);
    throw e;
  }
  return data;
}

/** Turns a JSON.parse error into "line X, column Y" plus the offending line. */
function describeJsonError(text: string, e: unknown): string {
  const message = e instanceof Error ? e.message : String(e);
  const lineCol = /line (\d+) column (\d+)/i.exec(message);
  const pos = /position (\d+)/i.exec(message);
  let line: number | undefined;
  let col: number | undefined;
  if (lineCol) {
    line = Number(lineCol[1]);
    col = Number(lineCol[2]);
  } else if (pos) {
    const before = text.slice(0, Number(pos[1])).split('\n');
    line = before.length;
    col = before[before.length - 1].length + 1;
  }
  if (line === undefined) return message;
  const source = text.split('\n')[line - 1]?.trimEnd() ?? '';
  return `${message}\n  at line ${line}, column ${col}:\n  ${source}`;
}
