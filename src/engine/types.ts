// The story blueprint format (see ROADMAP.md, "Blauwdruk-formaat voor verhalen").
// The engine knows this format only; it never knows any specific story.

/**
 * A condition object with one main key, e.g. { "flag": "x" }, { "stat": "courage", ">=": 2 },
 * { "all": [...] }. Keys are defined in the registry (core-rules.ts and modules), so the type is open.
 */
export type Condition = Record<string, unknown>;

/**
 * Effects of a choice: a number on a declared stat adds to it; other keys ("setFlags", "clearFlags",
 * and module keys) are defined in the registry.
 */
export type Effects = Record<string, unknown>;

export interface NextBranch {
  if?: Condition;
  go: string;
}

/** A fixed scene id, or a list of branches (first match wins; a branch without "if" always matches). */
export type Next = string | NextBranch[];

export interface Line {
  /** Omit or use "narrator" for narration; any other speaker must be in "characters". */
  speaker?: string;
  text: string;
  mood?: string;
  /** Where the speaker stands; if omitted the UI picks a free spot. */
  position?: Position;
  /** The line is skipped unless this holds (checked when the scene starts). */
  requires?: Condition;
  /** A small reaction of the speaker: a jump or a shake. */
  react?: Reaction;
  /** Characters who walk off stage after this line. */
  leave?: string[];
}

export type Reaction = 'jump' | 'shake';
export const REACTIONS: readonly Reaction[] = ['jump', 'shake'];

/** Visual effects drawn in code over the background. */
export type Fx = 'rain' | 'fog' | 'light' | 'dust' | 'lightning';
export const FX: readonly Fx[] = ['rain', 'fog', 'light', 'dust', 'lightning'];

export type Position = 'left' | 'center' | 'right';
export const POSITIONS: readonly Position[] = ['left', 'center', 'right'];

export interface Choice {
  text: string;
  next: Next;
  effects?: Effects;
  requires?: Condition;
}

export interface Ending {
  id: string;
  title: string;
  tone?: string;
}

export interface Scene {
  type?: string;
  background?: string;
  /** Effects over the background; they stay until the background changes or "fx" is set again ([] clears). */
  fx?: Fx[];
  music?: string;
  lines?: Line[];
  choices?: Choice[];
  next?: Next;
  ending?: Ending;
  // Used by later modules (timer, minigames); accepted but not used yet.
  seconds?: number;
  onTimeout?: string;
  onWin?: string;
  onLose?: string;
}

export const ROLES = ['main', 'side'] as const;
export type Role = (typeof ROLES)[number];
/** Shape language: round (friendly, soft), square (solid, stubborn), triangle (sharp, dangerous, energetic). */
export const SHAPES = ['round', 'square', 'triangle'] as const;
export type Shape = (typeof SHAPES)[number];
/** Art style presets (their prompt text lives in tools/art/styles.json); a story picks one with "artStyle". */
export const ART_STYLES = ['vn-clean', 'cinematic', 'dark'] as const;
export type ArtStyle = (typeof ART_STYLES)[number];
export const DEFAULT_ART_STYLE: ArtStyle = 'vn-clean';
/** The youngest age at which a character may be drawn attractive or sexy (see CLAUDE.md "Character design"). */
export const ADULT_AGE = 18;

export interface Character {
  name: string;
  /** Art folder in art/characters/ (default: the character id). */
  art?: string;
  color?: string;
  voice?: string;
  // Design block (ROADMAP "Personage-ontwerp"): not used by the engine, it drives the image prompts.
  role?: Role;
  /** The feeling in one sentence. */
  vibe?: string;
  /** Something players admire: nerve, calm, humour, a talent. */
  admirable?: string;
  /** Age in years. Required for main characters; under 18 a character is never drawn attractive or sexy. */
  age?: number;
  /** Age and build. */
  who?: string;
  /** A recognisable hairstyle with its own detail (a streak, a clip, an undercut). */
  hair?: string;
  /** The one exaggerated proportion (very tall and thin, broad and heavy, a huge coat, …). */
  proportion?: string;
  shape?: { form: Shape; where: string };
  /** 3–4 specific pieces, each with its state (worn, too big, new, mended). */
  clothing?: string[];
  signature?: string;
  /** One thing that does not fit the rest (a tough jacket with a childish pin). */
  contradiction?: string;
  /** Colours in words (for the prompt), optionally with hex codes. */
  palette?: { main: string; accent: string; hex?: string[] };
  /** Body language of the base pose. */
  posture?: string;
  /** How far emotions go for this character ("happy" is a crooked half-smile, …). */
  expression_range?: string;
  /** What the art must not show for this character (goes into the negative prompt), e.g. "keys on the belt". */
  avoid?: string[];
  /** Per mood: body language first, then the face. "neutral" is the base image. */
  expressions?: Record<string, string>;
  [extra: string]: unknown;
}

export interface StoryState {
  stats: Record<string, number>;
  flags: string[];
}

export interface Story {
  id: string;
  title: string;
  genres?: string[];
  estimatedMinutes?: number;
  modules?: string[];
  /** Art style preset for generated art (default "vn-clean"); see tools/art/styles.json. */
  artStyle?: ArtStyle;
  state?: Partial<StoryState>;
  characters: Record<string, Character>;
  start: string;
  scenes: Record<string, Scene>;
  /** Story-level fields that belong to modules, e.g. "items" (inventory). */
  [moduleField: string]: unknown;
}

/** Runtime state while playing. */
export interface GameState {
  stats: Record<string, number>;
  flags: Set<string>;
  /** Free space for module state (items, relationships, ...), keyed by module name. */
  modules: Record<string, unknown>;
}
