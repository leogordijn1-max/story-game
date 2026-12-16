// Builds character prompts from the design block in story.json, always in the same 7 parts
// (ROADMAP "Prompt-opbouw voor personages"): style, who, shape language, clothing, colour, posture and expression, frame.
// Plain English sentences: the Anima model prefers sentences over tags.

import type { Character } from '../../src/engine/types';
import { ADULT_AGE } from '../../src/engine/types';
import { UserError } from './comfy';

export type Design = Character;

/** Appeal words that mean "drawn attractive or sexy": only for adults. */
const ADULT_APPEAL = /\b(sexy|flirty|flirtatious|seductive|alluring|sensual|hot|attractive|glamorous|sultry|charming)\b/i;

/** Sent with every image of an adult character, so nobody who is drawn attractive looks like a child. */
export const ADULT_NEGATIVE = 'child, childlike face, childlike body, underage';

const SHAPE_WORDS = {
  round: 'Round, soft shape language: gentle curves and full, rounded forms',
  square: 'Square, solid shape language: blocky, sturdy forms and straight lines',
  triangle: 'Sharp, angular triangular shape language: pointed forms and strong diagonals',
} as const;

/** The frame (part 7). Light gray instead of white: in this style skin is drawn white, and white on white cuts out badly. */
export const CHARACTER_FRAME =
  'A three-quarter shot from the knees up: the picture is cropped just below the knees, so the feet are not in the picture. ' +
  'Standing and facing the viewer, centered in the frame, ' +
  'on a plain flat light gray background with nothing else in the image.';

/** What a main character must have before the art tool draws it; returns the missing parts in plain words. */
export function missingDesign(d: Design): string[] {
  const missing: string[] = [];
  const need = (ok: unknown, what: string) => {
    if (!ok) missing.push(what);
  };
  need(typeof d.age === 'number', '"age" (in years)');
  need(d.who, '"who" (age and build)');
  need(d.hair, '"hair" (a recognisable hairstyle with its own detail)');
  need(d.proportion, '"proportion" (the exaggerated proportion)');
  need(d.shape?.form && d.shape.where, '"shape" (form + where it shows)');
  need(d.clothing && d.clothing.length >= 3 && d.clothing.length <= 4, '"clothing" (3–4 pieces, each with its state)');
  need(d.signature, '"signature" (the signature detail)');
  need(d.contradiction, '"contradiction" (one thing that does not fit)');
  need(d.palette?.main && d.palette.accent, '"palette" (main and accent colour)');
  need(d.posture, '"posture" (body language)');
  need(d.admirable, '"admirable" (something players admire)');
  need(d.expressions?.neutral, '"expressions.neutral" (the base expression)');
  return missing;
}

/**
 * Checks a character's design: main characters need every part (and an "appeal" in assets.json), others at least
 * who they are and what they wear. Anyone with an attractive or sexy appeal must be an adult, with the age written down.
 */
export function checkDesign(id: string, d: Design | undefined, appeal?: string): Design {
  if (!d) throw new UserError(`"${id}" is in assets.json but not in story.json "characters".`);
  const missing = d.role === 'main' ? missingDesign(d) : [!d.who && '"who"', !d.clothing?.length && '"clothing"'].filter((x): x is string => !!x);
  if (d.role === 'main' && !appeal) missing.push('"appeal" in assets.json (cute, cool, elegant, flirty, mysterious, …)');
  if (missing.length)
    throw new UserError(
      `The design of "${id}" is not complete. Missing:\n  - ${missing.join('\n  - ')}\n` +
        '  See ROADMAP.md "Prompt-opbouw voor personages" and CLAUDE.md "Character design".',
    );
  if (appeal && typeof d.age !== 'number')
    throw new UserError(`"${id}" has an appeal ("${appeal}") but no "age" in story.json. Write the age down first.`);
  if (appeal && ADULT_APPEAL.test(appeal) && d.age! < ADULT_AGE)
    throw new UserError(`"${id}" is ${d.age}: a character under ${ADULT_AGE} is never drawn attractive or sexy. Change the appeal ("${appeal}").`);
  return d;
}

/** Whether a character counts as an adult for the prompt (age written down and 18 or older). */
export const isAdult = (d: Design) => typeof d.age === 'number' && d.age >= ADULT_AGE;

const sentence = (s: string) => {
  const t = s.trim();
  return t ? t[0].toUpperCase() + t.slice(1) + (/[.!?]$/.test(t) ? '' : '.') : '';
};

function list(items: string[]): string {
  return items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}

/**
 * The prompt for an expression drawn with the face method: only the oval around the face is redrawn, so a prompt about
 * the outfit, pose and props only drowns the one sentence that matters. Style, who (and that they are an adult), hair,
 * the face, and how far expressions go in this style.
 */
export function expressionFacePrompt(d: Design, face: string, style: string, expressionStyle?: string, closedEyes = false): string {
  // A blink: every other sentence about eyes would keep them open, so only the closed eyes remain.
  const noEyes = (p: string) => (closedEyes ? p.split(/(?<=[.!?])\s+/).filter((s) => !/\beyes?\b/i.test(s)).join(' ') : p);
  return [
    noEyes(style),
    [
      d.who && sentence(`A close-up of the face of ${d.who.replace(/^an? /i, 'a ')}`),
      isAdult(d) && sentence(`Clearly an adult of ${d.age}, with a grown-up face`),
      d.hair && sentence(`Hair: ${d.hair}`),
    ]
      .filter(Boolean)
      .map((p) => noEyes(p as string))
      .filter(Boolean)
      .join(' '),
    [sentence(`The face shows ${face}`), !closedEyes && expressionStyle && sentence(expressionStyle)].filter(Boolean).join(' '),
  ].join('\n');
}

/**
 * The full prompt for one image of a character.
 * `face` is the expression of this image (a mood description, or closed eyes for a blink); `isBase` for the neutral base image.
 */
export function characterPrompt(d: Design, face: string, style: string, storyAccent?: string, isBase = false, appeal?: string, closedEyes = false, expressionStyle?: string): string {
  const parts: string[] = [];
  // 1. Style (fixed per story). The character's own accent wins over the story accent.
  const accent = d.palette?.accent ?? storyAccent;
  parts.push(style + (accent && !d.palette ? ` The only strong accent color in the image is ${accent}.` : ''));
  // 2. Who: age, build, hair, appeal and the exaggerated proportion. Adults are said to be adults, so they look it.
  const adult = isAdult(d);
  parts.push(
    [
      d.who && sentence(d.who),
      adult && sentence(`Clearly an adult of ${d.age}, with a grown-up face and body`),
      d.hair && sentence(`Hair: ${d.hair}`),
      appeal && sentence(adult ? `An appealing, eye-catching character. Appeal: ${appeal}` : `Appeal: ${appeal}`),
      d.proportion && sentence(`The most striking thing about the figure: ${d.proportion}`),
    ]
      .filter(Boolean)
      .join(' '),
  );
  // 3. Shape language.
  if (d.shape) parts.push(sentence(`${SHAPE_WORDS[d.shape.form]}, seen in ${d.shape.where}`));
  // 4. Clothing with its state, the signature detail and the contradiction.
  const wear: string[] = [];
  if (d.clothing?.length) wear.push(sentence(`The character wears ${list(d.clothing)}`));
  if (d.signature) wear.push(sentence(`Signature detail: ${d.signature}`));
  if (d.contradiction) wear.push(sentence(`The one thing that does not fit: ${d.contradiction}`));
  parts.push(wear.join(' '));
  // 5. Colour.
  if (d.palette) parts.push(`${sentence(`Colors: mostly ${d.palette.main}`)} ${sentence(`The only strong accent color is ${d.palette.accent}`)}`);
  // 6. Posture and expression: body language first, then the face.
  const body: string[] = [];
  if (d.posture) body.push(sentence(d.posture));
  if (d.admirable) body.push(sentence(`The whole bearing shows ${d.admirable}`));
  // The range describes how emotions show; on the calm base image it would leak in (a smile on a neutral face).
  if (d.expression_range && !isBase) body.push(sentence(`Emotions stay ${d.expression_range}`));
  body.push(sentence(`The face shows ${face}`));
  // How far expressions go in this art style (vn-clean: clear and a little exaggerated, as in anime).
  if (expressionStyle && !isBase && !closedEyes) body.push(sentence(expressionStyle));
  parts.push(body.join(' '));
  // 7. Frame.
  parts.push(CHARACTER_FRAME);
  // A blink: every other sentence about eyes ("bright, expressive eyes") would keep them open, so only the closed eyes remain.
  if (closedEyes) {
    const noEyes = (p: string) => p.split(/(?<=[.!?])\s+/).filter((s) => !/\beyes?\b/i.test(s)).join(' ');
    return [...parts.slice(0, -2).map(noEyes), sentence(`The face shows ${face}`), parts[parts.length - 1]].filter(Boolean).join('\n');
  }
  return parts.filter(Boolean).join('\n');
}
