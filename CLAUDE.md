# Story Game – rules for Claude Code

An English-language interactive story game for the browser (Vite + TypeScript). The app is the engine; stories are separate files. See ROADMAP.md for the full plan, the folder structure and the story blueprint format.

## Fixed rules

- The engine (`src/`) never contains story-specific code. Everything about a story lives in `stories/<id>/`.
- Stories follow the blueprint format in ROADMAP.md (section "Blauwdruk-formaat voor verhalen").
- Every new feature gets a scene in `stories/test-story` to test it.
- Missing art or audio must never crash the game: show a clean placeholder or stay silent instead.
- Everything the player sees is in English.
- Work according to ROADMAP.md, one phase at a time. Make a plan first and wait for the user's approval before building.
- Afterwards, briefly explain what was built and how the user can test it (the user communicates in Dutch).

## Story format details (on top of ROADMAP.md)

Types live in `src/engine/types.ts`; `src/engine/validate.ts` checks every story at load time.

- Lines without `speaker`, or with `"speaker": "narrator"`, are narration and need no entry in `characters`.
- `effects`: a number adds to a stat (`"courage": 1`, `"trust": -1`); the stat must be declared in `state.stats`, so typos are caught. `"setFlags": [...]` / `"clearFlags": [...]` change flags.
- Effect and condition keys live in a registry (`src/engine/registry.ts`; core keys in `core-rules.ts`). Modules add their own keys with `registerEffect` / `registerCondition` and a `module` name; a story must list that module in `modules` to use them. Unknown keys are validation errors. Module state goes in `GameState.modules[<module>]`.
- Conditions (`requires`, `if`): `{ "flag": "x" }`, `{ "notFlag": "x" }`, `{ "stat": "courage", ">=": 2 }` (also `>`, `<`, `<=`, `==`, `!=`), `{ "all": [...] }`, `{ "any": [...] }`.
- `next`: a scene id, or `[{ "if": <condition>, "go": "s050" }, { "go": "s051" }]` (first match wins; the last branch has no `if`).
- `position` on a line (`left` | `center` | `right`) places the speaker; otherwise the UI picks left, then right, then center. Characters leave the stage when the scene changes.
- `background` carries over until a scene names another one.
- A scene needs `choices`, `next` or `ending`. A scene without choices continues via its own `next`.
- Stories are found automatically in `stories/*/story.json`; `?story=<id>` in the URL picks one.
- Lines can have `requires` too: a line whose condition fails is skipped (checked when the scene starts).

## Modules (turned on per story via `"modules"`)

- **timer**: scene `"type": "timed"`, `"seconds"`, `"onTimeout"`, plus `choices`. The clock starts when the choices appear; the "Relaxed timers" setting doubles it.
- **inventory**: declare items at the top of story.json: `"items": { "key": { "name": "...", "description": "..." } }`. Effects `addItems` / `removeItems` (lists); conditions `{ "item": "key" }`, `{ "notItem": "key" }`.
- **relationships**: a hidden value per character (start with `"relationship": n` on the character, default 0). Effect `"relationships": { "nora": 1 }`; condition `{ "relationship": "nora", ">=": 2 }`. Combine with line `requires` for relationship-dependent dialogue.
- **minigames**: scene `"type": "minigame"`, `"game": "quicktime" | "sequence"`, `"onWin"`, `"onLose"`. Options: quicktime `rounds` (3), `window` seconds (1.5); sequence `length` (4).
- **stats**: built into the engine; may be listed but changes nothing.

How a module is built: `src/modules/<name>/engine.ts` (no DOM; registers effects, conditions, scene types and initial state via `src/engine/registry.ts`) and `ui.ts` (a player plugin from `src/ui/player/plugins.ts`: scene-type handler, HUD widget). Register new files in `src/modules/engine.ts` / `ui.ts`. Never add module-specific code to `player.ts` or the engine core. Test scenes live in the test room (`m000`) of test-story; `stories/test-minimal` has no modules.

## Code layout notes

- `src/engine/` knows the format and the rules, never the screen. `src/ui/` draws it (`ui/player/`: stage layers, text box, dev panel). `src/save/` wraps localStorage (it may fail; never crash on it).
- Saves (`src/save/saves.ts`) carry `version`. When the save shape changes, bump `SAVE_VERSION` and migrate old saves in `readSave`.
- Placeholders stand in for art until phase 4: a gradient per background name, a silhouette per character in its color.
- The dev panel (top left in the player) only exists in `npm run dev`.

## Commands

- `npm run dev` – local dev server
- `npm run build` – type-check and build to `dist/`
- `npm run preview` – serve the built version

## Deploy

Every push to `main` builds and deploys to GitHub Pages via `.github/workflows/deploy.yml`. `vite.config.ts` uses `base: './'` so the build works under any repo path.
