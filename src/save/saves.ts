import type { Snapshot } from '../engine/runner';
import { readJson, remove, writeJson } from './storage';

/** Bump when the save shape changes; add a migration in readSave for older versions. */
export const SAVE_VERSION = 1;

export interface SaveData extends Snapshot {
  version: number;
  storyId: string;
  /** The background on screen (it carries over between scenes). */
  background?: string;
  /** The effects on screen (they carry over with the background). */
  fx?: string[];
  savedAt: number;
}

const saveKey = (storyId: string) => `storygame.save.${storyId}`;
const LAST_KEY = 'storygame.lastStory';

export function readSave(storyId: string): SaveData | null {
  const data = readJson(saveKey(storyId));
  if (!isSave(data) || data.storyId !== storyId) return null;
  if (data.version !== SAVE_VERSION) return null; // future: migrate older versions here
  return data;
}

export function writeSave(save: Omit<SaveData, 'version' | 'savedAt'>): void {
  writeJson(saveKey(save.storyId), { ...save, version: SAVE_VERSION, savedAt: Date.now() });
  writeJson(LAST_KEY, save.storyId);
}

export function clearSave(storyId: string): void {
  remove(saveKey(storyId));
}

/** The story with the most recent save, if that save still exists. */
export function lastSave(): SaveData | null {
  const id = readJson(LAST_KEY);
  return typeof id === 'string' ? readSave(id) : null;
}

function isSave(d: unknown): d is SaveData {
  if (typeof d !== 'object' || d === null) return false;
  const s = d as Record<string, unknown>;
  return (
    typeof s.version === 'number' &&
    typeof s.storyId === 'string' &&
    typeof s.sceneId === 'string' &&
    typeof s.stats === 'object' && s.stats !== null &&
    Array.isArray(s.flags) &&
    typeof s.modules === 'object' && s.modules !== null
  );
}
