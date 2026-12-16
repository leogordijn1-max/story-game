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

## Commands

- `npm run dev` – local dev server
- `npm run build` – type-check and build to `dist/`
- `npm run preview` – serve the built version

## Deploy

Every push to `main` builds and deploys to GitHub Pages via `.github/workflows/deploy.yml`. `vite.config.ts` uses `base: './'` so the build works under any repo path.
