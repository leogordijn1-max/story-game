import { readJson, writeJson } from './storage';

export type TextSpeed = 'slow' | 'normal' | 'fast' | 'instant';
export type FontSize = 'small' | 'medium' | 'large';

export interface Settings {
  textSpeed: TextSpeed;
  fontSize: FontSize;
  /** 0–100. Used from phase 5 (audio). */
  volume: number;
  /** Doubles the time of timed choices and minigames. */
  relaxedTimers: boolean;
}

/** Characters per second for the typewriter. */
export const CHARS_PER_SECOND: Record<TextSpeed, number> = { slow: 22, normal: 40, fast: 85, instant: Infinity };
export const TEXT_SPEEDS = Object.keys(CHARS_PER_SECOND) as TextSpeed[];
export const FONT_SIZES: FontSize[] = ['small', 'medium', 'large'];

const KEY = 'storygame.settings';
const DEFAULTS: Settings = { textSpeed: 'normal', fontSize: 'medium', volume: 80, relaxedTimers: false };

let current = load();

function load(): Settings {
  const d = readJson(KEY) as Partial<Settings> | null;
  return {
    textSpeed: d && TEXT_SPEEDS.includes(d.textSpeed as TextSpeed) ? d.textSpeed! : DEFAULTS.textSpeed,
    fontSize: d && FONT_SIZES.includes(d.fontSize as FontSize) ? d.fontSize! : DEFAULTS.fontSize,
    volume: d && typeof d.volume === 'number' ? Math.min(100, Math.max(0, d.volume)) : DEFAULTS.volume,
    relaxedTimers: d && typeof d.relaxedTimers === 'boolean' ? d.relaxedTimers : DEFAULTS.relaxedTimers,
  };
}

export const getSettings = (): Settings => current;

/** Multiplier for anything timed: 2 with "Relaxed timers" on. */
export const timeScale = (): number => (current.relaxedTimers ? 2 : 1);

export function updateSettings(patch: Partial<Settings>): void {
  current = { ...current, ...patch };
  writeJson(KEY, current);
  applySettings();
}

/** Applies settings that live in CSS (font size). */
export function applySettings(): void {
  document.documentElement.dataset.fontSize = current.fontSize;
}
