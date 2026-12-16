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
