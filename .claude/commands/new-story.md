<!-- Placeholder. The real /new-story command is written in phase 6 (see ROADMAP.md). -->
The /new-story command is not built yet. Tell the user it arrives in phase 6 of ROADMAP.md, and do nothing else.

<!--
Fixed steps for phase 6, when this command is built (see ROADMAP.md "Personage-ontwerp",
"Wat personages aantrekkelijk maakt" and "Prompt-opbouw voor personages"):

## Art style (choose before designing characters)

0. Pick the story's "artStyle" from the presets in tools/art/styles.json, by the tone of the story:
   - vn-clean (default): modern visual novel; most stories (romance, slice of life, mystery, comedy, light drama).
   - cinematic: soft, painterly light and atmosphere; melancholic drama, quiet sci-fi, nostalgia, bittersweet.
   - dark: sharp lines, strong contrast, cool colours; horror, thriller, crime, action, dark fantasy.
   Put it in story.json ("artStyle"; leave it out for vn-clean) and tell the user in one or two sentences
   which style you chose and why it fits the tone.

## Character design (do this before writing any character)

1. Research first, per story: search online for references that fit the story and its genre:
   fashion, subcultures, eras, professions, popular characters in the same genre, and popular visual novels
   in the same genre (how they make characters appealing: faces, hair, outfits, colour, expressions).
   Write down in a short "Design notes" list which choices you make because of what you found.
   Use them as inspiration only: never copy an existing character (name, look or signature),
   and never name existing artists or studios in a prompt.
1b. Appeal (CLAUDE.md "Appeal: attractive characters"):
   - Characters may be attractive, and some a little sexy: attractive anime proportions, outfits that fit well
     and suit the character, confident poses. Always tasteful: no nudity, nothing explicit or pornographic.
     Not required: if it does not fit the character, don't.
   - Only adults are ever drawn attractive or sexy: 18 or older, and looking it (any adult age is fine).
     Write "age" in every main character's design block.
   - Attraction comes from the face (lively, expressive eyes), a recognisable hairstyle with its own detail ("hair"),
     a colour of their own, an outfit with character and clear expressions.
   - Give every main character a short "appeal" in assets.json (cute, cool, elegant, flirty, mysterious, warm, …),
     varied within the story and different from the last stories.
   - Make sure each character stands out on dark scenes: something light or bright in the outfit, a clear accent colour.
2. For every main character, choose and write into its design block in story.json:
   - shape: one main shape language, round (friendly, soft), square (solid, stubborn) or triangle
     (sharp, dangerous, energetic), and where it shows (body, hair, clothing, face).
   - proportion: one exaggerated proportion (very tall and thin, broad and heavy, a huge coat,
     a striking haircut). Exaggerate the shape, not the drama: faces stay real and restrained.
   - admirable: something players admire and would like to have themselves (nerve, calm, humour, a talent),
     visible in the design and the posture.
   - a clothing story: 3–4 specific pieces, each with its state (worn, too big, new, mended),
     a signature detail that returns in the story, and one contradiction that does not fit the rest.
   Also: role, vibe, age, who (age, build), hair, palette (main and accent colour, different from the other main characters),
   posture (body language), expression_range, and expressions per mood (body language first, then the face).
3. Side characters are simpler: role "side", who, clothing, and one striking detail.
4. Check: you could recognise every main character by silhouette alone, the main characters differ in shape and colour,
   and nobody feels like a caricature.
5. Check every prompt with `npm run art -- <story> --show-prompt <character>` (it follows the 7 parts),
   try concepts with `--draft --full`, pick a seed with `--use-seed`, then make the final images.
   Check face-check.png and eye-check.png, then sheet.png and sheet-dark.png (visible on dark?).
-->
