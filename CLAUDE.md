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
- `"artStyle"`: `vn-clean` (default), `cinematic` or `dark`; only the art tool uses it (see "Art style").

## Modules (turned on per story via `"modules"`)

- **timer**: scene `"type": "timed"`, `"seconds"`, `"onTimeout"`, plus `choices`. The clock starts when the choices appear; the "Relaxed timers" setting doubles it.
- **inventory**: declare items at the top of story.json: `"items": { "key": { "name": "...", "description": "..." } }`. Effects `addItems` / `removeItems` (lists); conditions `{ "item": "key" }`, `{ "notItem": "key" }`.
- **relationships**: a hidden value per character (start with `"relationship": n` on the character, default 0). Effect `"relationships": { "nora": 1 }`; condition `{ "relationship": "nora", ">=": 2 }`. Combine with line `requires` for relationship-dependent dialogue.
- **minigames**: scene `"type": "minigame"`, `"game": "quicktime" | "sequence"`, `"onWin"`, `"onLose"`. Options: quicktime `rounds` (3), `window` seconds (1.5); sequence `length` (4).
- **stats**: built into the engine; may be listed but changes nothing.

How a module is built: `src/modules/<name>/engine.ts` (no DOM; registers effects, conditions, scene types and initial state via `src/engine/registry.ts`) and `ui.ts` (a player plugin from `src/ui/player/plugins.ts`: scene-type handler, HUD widget). Register new files in `src/modules/engine.ts` / `ui.ts`. Never add module-specific code to `player.ts` or the engine core. Test scenes live in the test room (`m000`) of test-story; `stories/test-minimal` has no modules.

## Character design (ROADMAP "Personage-ontwerp")

- Every character in story.json can carry a design block (types in `src/engine/types.ts`; the engine ignores it, the art tool uses it): `role` (main/side), `vibe`, `admirable`, `age` (years), `who`, `hair`, `proportion`, `shape` (`{ "form": "round|square|triangle", "where": "…" }`), `clothing` (3–4 pieces with their state), `signature`, `contradiction`, `palette` (`{ "main", "accent", "hex" }`, colours in words), `posture`, `expression_range`, `expressions` (mood → body language, then face; `neutral` is the base), `avoid` (things the model keeps getting wrong, e.g. `"keys on the belt"`; they go into the negative).
- Main characters need all of it, plus an `"appeal"` in assets.json: one shape language, one exaggerated proportion (exaggerate the shape, not the drama), something to admire, a clothing story (state of each piece, a signature, one contradiction), their own silhouette and accent colour.
- Research references online per story (fashion, subcultures, professions, the genre, and popular visual novels in the same genre for inspiration) and note the choices; never copy an existing character.
- Prompts are built in 7 parts, always in this order (`tools/art/prompt.ts`): style, who + age + hair + appeal + proportion, shape language, clothing + signature + contradiction, colour, posture then expression, frame (knees up, plain light gray background, so the cut-out is clean).

### Appeal: attractive characters

- Characters may be attractive, and some may be a little sexy: attractive anime proportions, outfits that fit well and suit the character, confident poses. Always tasteful: no nudity, nothing explicit or pornographic. It is never required: if it does not fit a character (a grumpy janitor, a grieving father), don't.
- **Only adults are ever drawn attractive or sexy.** Anyone drawn that way is 18 or older and must look it; any adult age is fine. Write the `age` down: the art tool refuses an appeal without an age, refuses attractive/sexy appeal words under 18, says "clearly an adult" in the prompt and puts childlike looks in the negative for every adult.
- Attraction comes from the face (lively, expressive eyes), a recognisable hairstyle with its own detail (`hair`), a colour of their own, an outfit with character, and clear expressions.
- In assets.json every main character gets a short `"appeal"` (cute, cool, elegant, flirty, mysterious, warm, …). Vary it within a story and between stories.

## Art (stories/<id>/art/)

- Characters: `characters/<folder>/<mood>.png` (neutral, happy, sad, scared, angry, or any mood name), `<mood>_blink.png` per mood, `blink.png` for neutral. `<folder>` is the character id, or `"art"` on the character. Transparent background; the character stands at the bottom edge of the image. Formats: png, webp, jpg, svg, avif.
- Backgrounds: `backgrounds/<name>.png` (one image) or `backgrounds/<name>/sky.png, mid.png, front.png` (layers, back to front; they shift with the mouse or tilt).
- Missing art never breaks anything: an unknown mood shows neutral, no neutral shows a silhouette, no background shows a gradient. Art is found by file name; story.json needs no list.
- Lines: `"react": "jump" | "shake"`; switching to a mood like scared/shocked jumps by itself. `"leave": ["sam"]` walks characters off after the line.
- Scenes: `"fx": ["rain", "fog", "light", "dust", "lightning"]`; effects stay with the background until a new background or a new `fx` (`[]` clears).
- Idle motion is CSS in `src/ui/styles.css`, tuned in one block at the top of the character section (`--idle-strength` scales it all): the upper body breathes (the image is drawn twice, legs still, upper body scaled from the waist), the whole character bobs a few px with the breath, sways around the feet, and dips slightly at the start of each spoken line. Tempos are random per character (`src/ui/art/character.ts`). Blinking every 2–6 s. Keep it calm. Sources and licenses of all art go in `credits.md`.
- Art test page (dev only): `npm run dev`, open `/?dev=art`. It uses `public/test/packs/` (key 1) and `public/test/ai/` (key 2), same layout as above, and the style test sets (`public/test/styles/<preset>/`, `?set=styles/dark` opens one); key 3 toggles idle motion, key 4 shows the characters on black. `public/test/` is left out of the build.
- Style comparison page (dev only): `/?dev=styles` shows the images of `--style-test` side by side, one column per preset.

## Art style (presets in tools/art/styles.json)

- Anime. A story picks a preset with `"artStyle"` in story.json; without it, `vn-clean`:
  - `vn-clean` (default): modern visual novel. Thin, precise lines, cel shading with soft gradients, bright expressive eyes, warm light. Most stories: romance, slice of life, mystery, comedy, light drama.
  - `cinematic`: soft, painterly light, atmospheric colour, slightly more realistic proportions. Melancholic drama, quiet sci-fi, nostalgia.
  - `dark`: sharp lines, strong contrast, cool colours, clean (no rough hatching). Horror, thriller, crime, action, dark fantasy.
- Each preset has an `expressions` text, added to every expression (not the base or blinks). **In vn-clean, expressions may be clear and a little exaggerated, as in anime**: sad = tears, scared = wide eyes, a big laugh = mouth wide open. Write the moods in story.json that strongly; subtle faces get lost. cinematic stays natural, dark intense.
- **Clear, but in character.** Every expression must also fit the character's `vibe` and `expression_range`. A dry, mysterious character is pleased with a confident, crooked smile with her mouth closed; her big laugh is a separate mood (`laugh`). **Fear is not anger**: brows raised and drawn together (inner ends up, never frowning down), eyes wide with small pupils in their normal colour (no glow), mouth a little open, a little paler. A face text with afraid/scared/frightened/fear adds anger, frowning, lowered brows, glowing eyes and a red face to the negative.
- The style text is part 1 of every prompt and the negative goes with every image; edit them in `tools/art/styles.json` (plain English sentences: the Anima model prefers sentences over tags). The preset names must match `ART_STYLES` in `src/engine/types.ts` (the validator checks `artStyle`). The story's accent colour comes from `assets.json` (`"accent"`).
- Characters must stand out on dark scenes: light or bright pieces in the outfit, a clear accent colour, and the rim light of the style. Check `sheet-dark.png`.
- Each preset also has a `background` text (part 1 of background prompts: no eyes or figures, a bit softer than the characters so they stand out); backgrounds always get "people" in the negative. A background prompt in assets.json works best when it lists every object and says the image "fills the whole frame from edge to edge" (otherwise a white vignette can appear).
- Never name existing artists or studios in a style.

## Generating art (ComfyUI, local)

- ComfyUI settings (address, node ids, sizes, denoise) live in `tools/comfy/config.json`; the workflow is `tools/comfy/character.json` (API format).
- `npm run art -- <story> [--only <name>] [--turbo] [--force] [--method face|img2img|seed]` makes every missing image listed in `stories/<story>/assets.json` (characters there only have `seed`, `blink` and `appeal`; their prompt comes from the design block in story.json, in the story's `artStyle`). Final images without `--turbo`. `--show-prompt <char>[/<mood>]` prints the prompt and the negative without generating.
- Concepts: `--draft [n] [--seeds a,b]` (with `--only <name>` for one item) makes n versions with random seeds in `.art-work/drafts/` plus a sheet with the seeds; game art and report stay untouched. Turbo by default; `--full` uses the final model, which looks much closer to the final image (pick seeds from those). `--use-seed <name> <seed>` puts a seed in assets.json; the next `--force` uses exactly that seed (only `--retry` shifts it).
- Style test: `--style-test [--only <char>]` draws a character (neutral + happy, turbo, same seed) in every preset into `public/test/styles/<preset>/`; compare on `/?dev=styles`.
- Faces that should not smile get "smile, grin" in the negative (anime models smile by default), and "lips closed" adds "teeth, open mouth". A blink drops every other sentence about eyes from the prompt, so "expressive eyes" cannot keep them open.
- Characters: a base image (neutral) first, then the expressions from that base, then the blinks, all cut with the same crop so they line up. `"blink": true` in assets.json makes a blink for neutral and every expression (`blink`, `happy_blink`, …); a list (`["neutral", "happy"]`) picks moods. Leave out moods where a blink is not natural: eyes already shut or squeezed (a big laugh), or wide-open fear, where a shut eye reads as a happy curve. A mood without a blink image simply never blinks. Redoing an image redoes the images drawn from it.
- Cut-out: BiRefNet in ComfyUI removes the background; then the background colour is taken out of the edge pixels and the mask shrinks and softens a little (`cutout` in config.json). `--recut [<char>]` cuts all saved attempts out again with the current settings, without ComfyUI. Review sheets: `sheet.png` (gray) and `sheet-dark.png` (black, shows light edges).
- Expression methods: `face` (default) redraws only a soft oval around the face, so body, clothes and hair stay identical to the base; `img2img` redraws the whole image lightly; `seed` uses the base seed with a new prompt. The face method redraws an oval from above the brows to the chin (hair beside the face stays the base) with a short face prompt (style, who, age, hair, the mood, the preset's `expressions`): in the full outfit prompt the mood drowns and every face looks the same. `faceDenoise` 0.9; at 1 the model adds marks and fringes on the forehead. The face (the largest warm skin area in the top of the figure; pale colourless skin only when there is none, so white or silver hair never joins it) and the eye line are found automatically when a base is made; `face-check.png` shows the expression oval. `--face-check <char>` makes it again.
- **Blinks** (`tools/art/blink.ts`): only the eyes may change, nothing else (the nose highlight, a mole, the brows, lines beside an eye).
  - Each eye gets its own tight mask: lid, eye and lashes, not the brow or the nose. The eye grows from its iris (a solid patch of colour; the thin coloured edge of a brow does not count) through the connected non-skin around it, inside a window of about 2.5 iris widths; its top is the top of the upper lash line, so a crease or brow above stays out; solid black or pale hair beside it never counts. `eye-check.png` shows the masks: look at it first.
  - The model draws in a wider mask (it needs to see where the eye ends); afterwards only the tight eye area (the eye plus 2 px, a 4 px soft edge, never the hair beside it) is pasted onto the source, so every pixel outside it is the source.
  - An automatic check then demands: no pixel outside the mask changed; no iris colour left; one lash line across each eye, as thick and as dark as the source's upper lashes; no blot, no second (ghost) line, no eye shadow, blush or other colour that is neither skin nor lash; skin stays skin; lines above the eye (a brow, a crease) do not fade.
  - Up to 3 tries with new seeds. If all fail, the eyes are closed without AI: the eye area is filled with skin that flows in from the skin around it (shading and blush continue) and the eye's own lash ink is squeezed into a thin curved line. That always works, and is what Nora's blinks use: the model kept adding eye shadow, reddish lashes and fading brows.
- Fixing a prop or a detail on the base without losing the face: `--touch-up <char> <cx>,<cy>,<rx>,<ry> "<reason>" [--focus "<what this area must show>"] [--denoise x] [--base-only]` redraws one oval (pixels of the base, see `face-check.png`) of the chosen base as a new attempt, then remakes the expressions and blinks (not with `--base-only`). Keep ovals small and use `--focus` (a short local prompt); denoise 0.75–0.9 (default 0.8). Large ovals redraw the outfit wrongly. Something tiny the model refuses to draw (a pin) can be painted roughly on the source and blended with `--denoise 0.05`; at 0.3 or more the model paints it away.
- If `npm run art` hangs without any output (npm on Windows sometimes does), run the same command as `node node_modules/tsx/dist/cli.mjs tools/generate-art.ts <args>`.
- Self-check: after generating, look at every image (style, likeness to the base, hands, half faces, text). For expressions, run `--emotion-check <char>`: it makes `emotion-check.png` with the faces shuffled and numbered, without names; name each emotion from that sheet before opening the key (`emotion-check-key-*.json`). If a mood is not recognisable at a glance, make it stronger. It also prints the character's `vibe` and `expression_range`: check every face against those too (a sweet smile on a dry character, or fear that reads as anger, is wrong even when recognisable). Then `--review <item> ok "<note>"` or `--retry <item> "<reason>"` (new seed, max 3 attempts), and `--pick <item> <n>` to choose the best after 3. Everything is logged in `stories/<story>/art-report.md`; attempts are kept in `stories/<story>/.art-work/` (not in git).

## Code layout notes

- `src/engine/` knows the format and the rules, never the screen. `src/ui/` draws it (`ui/player/`: stage layers, text box, dev panel). `src/save/` wraps localStorage (it may fail; never crash on it).
- Saves (`src/save/saves.ts`) carry `version`. When the save shape changes, bump `SAVE_VERSION` and migrate old saves in `readSave`.
- Art code lives in `src/ui/art/` (finding files, background with parallax, character sprite, effects).
- The dev panel (top left in the player) only exists in `npm run dev`.

## Commands

- `npm run dev` – local dev server
- `npm run build` – type-check and build to `dist/`
- `npm run preview` – serve the built version

## Deploy

Every push to `main` builds and deploys to GitHub Pages via `.github/workflows/deploy.yml`. `vite.config.ts` uses `base: './'` so the build works under any repo path.
