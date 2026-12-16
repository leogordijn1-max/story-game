// Generates a story's art with the local ComfyUI, from stories/<id>/assets.json and the story's art style preset.
//
//   npm run art -- <story> [--only <name>] [--turbo] [--force] [--method face|img2img|seed]
//   npm run art -- <story> --face-check <character>        (shows where the tool thinks the face is)
//   npm run art -- <story> --review <item> ok|rejected "<note>"
//   npm run art -- <story> --retry <item> "<reason>"       (new seed; max attempts from config)
//   npm run art -- <story> --pick <item> <attempt>
//   npm run art -- <story> --recut [<character>]           (cut out again from the saved attempts; no ComfyUI needed)
//   npm run art -- <story> --touch-up <character> <cx>,<cy>,<rx>,<ry> "<reason>" [--focus "<what it must show>"] [--denoise 0.7] [--base-only]
//                                                           (redraw one oval of the base, keep the rest)
//   npm run art -- <story> --emotion-check <character>     (shuffled, unlabelled faces to name blind; key in a separate file)
//   npm run art -- <story> --draft [<count>] [--only <name>] [--full] [--seeds a,b] (concepts, kept apart; turbo unless --full)
//   npm run art -- <story> --use-seed <name> <seed>        (use a seed from the drafts for the final image)
//   npm run art -- <story> --style-test [--only <character>] (a character in every style of tools/art/styles.json,
//                                                           neutral + happy, turbo, into public/test/styles/; see /?dev=styles)
//   npm run art -- <story> --show-prompt <character>[/<mood>] (print the prompt, no ComfyUI)
//
// The story's style is "artStyle" in story.json (default vn-clean); the presets are in tools/art/styles.json.
//
// Items are "<character>/<mood>", "<character>/blink" (neutral), "<character>/<mood>_blink" or "<background name>".

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Comfy, UserError, loadConfig } from './art/comfy';
import type { ComfyConfig, Method } from './art/comfy';
import { applyMask, compositeFace, contactSheet, contentBox, ellipseMask, expressionOval, faceRegion, finishBackground, finishCharacter } from './art/images';
import { checkBlink, eyeMask, findEyes, pasteMask, squashBlink } from './art/blink';
import type { Box, Face } from './art/images';
import sharp from 'sharp';
import { loadReport, saveReport } from './art/report';
import type { Attempt, Report } from './art/report';
import { SAVE_IMAGE, SAVE_MASK, buildWorkflow } from './art/workflows';
import { ADULT_NEGATIVE, characterPrompt, checkDesign, expressionFacePrompt, isAdult } from './art/prompt';
import type { Design } from './art/prompt';
import { ART_STYLES, DEFAULT_ART_STYLE } from '../src/engine/types';
import type { ArtStyle } from '../src/engine/types';

/** In assets.json a character has its seed, blink setting and appeal; the design (and so the prompt) lives in story.json. */
interface CharacterAssets {
  seed?: number;
  /** A short appeal: cute, cool, elegant, flirty, mysterious, … (varied per story). */
  appeal?: string;
  /** true: a blink version of neutral and of every expression; or a list of moods ("neutral", "happy", …). */
  blink?: boolean | string[];
}

interface Assets {
  accent?: string;
  characters?: Record<string, CharacterAssets>;
  backgrounds?: Record<string, { seed?: number; prompt: string }>;
  [other: string]: unknown;
}

const BASE = 'neutral';
const CLOSED_EYES =
  'both eyes closed in the middle of a blink: the eyelids are fully shut and each is drawn as one calm curved lash line, dark and as thick as the upper lashes, with no pupils or eye whites showing';
const OPEN_EYES_NEGATIVE = 'open eyes, pupils, irises, half-closed eyes';
const IMAGE_EXT = /\.(png|webp|jpe?g|svg|avif)$/i;

// ---------- arguments ----------

const argv = process.argv.slice(2);
const storyId = argv.find((a) => !a.startsWith('--'));
const flag = (name: string) => argv.includes(`--${name}`);
const option = (name: string, count = 1): string[] | undefined => {
  const i = argv.indexOf(`--${name}`);
  return i < 0 ? undefined : argv.slice(i + 1, i + 1 + count);
};

// ---------- paths and style ----------

const storyDir = (id: string) => join('stories', id);
const artDir = (id: string) => join(storyDir(id), 'art');
const workDir = (id: string) => join(storyDir(id), '.art-work');

interface StylePreset {
  name: string;
  fits: string;
  style: string;
  /** Style of background prompts (no eyes or figures in it). */
  background: string;
  /** How expressions are drawn in this style (added to every expression, not to the base or blinks). */
  expressions?: string;
  negative: string;
}

/** The art style presets of tools/art/styles.json; their names must match ART_STYLES (what story.json may use). */
function readPresets(): Record<ArtStyle, StylePreset> {
  const file = join('tools', 'art', 'styles.json');
  const { styles } = JSON.parse(readFileSync(file, 'utf8')) as { styles: Record<string, StylePreset> };
  const names = Object.keys(styles);
  const off = [...ART_STYLES.filter((s) => !names.includes(s)), ...names.filter((n) => !(ART_STYLES as readonly string[]).includes(n))];
  if (off.length) throw new UserError(`${file} and ART_STYLES in src/engine/types.ts do not list the same styles (${off.join(', ')}).`);
  return styles as Record<ArtStyle, StylePreset>;
}

/** The style of a story: its "artStyle" in story.json, or the default. */
function readStyle(artStyle: ArtStyle = DEFAULT_ART_STYLE): Style {
  const preset = readPresets()[artStyle];
  if (!preset) throw new UserError(`Unknown artStyle "${artStyle}". Known: ${ART_STYLES.join(', ')}.`);
  return { style: preset.style, background: preset.background ?? preset.style, expressions: preset.expressions, negative: preset.negative };
}

interface Style {
  style: string;
  background: string;
  expressions?: string;
  negative: string;
}

/** Backgrounds are empty places. */
const BACKGROUND_NEGATIVE = 'people, person, human figure, character';

/** The appeal of a character (assets.json). */
let appealOf: (id: string) => string | undefined = () => undefined;

/**
 * The negative prompt for one character image: adults never look like children, and a face that should not smile
 * does not (anime models smile by default). `face` is the face text of the image.
 */
function negativeFor(id: string, base: string, face = ''): string {
  const extra: string[] = [];
  if (isAdult(designs[id])) extra.push(ADULT_NEGATIVE);
  if (designs[id].avoid?.length) extra.push(designs[id].avoid!.join(', '));
  if (face && !/smil|grin|laugh/i.test(face)) extra.push('smile, smiling, grin');
  // Fear drawn with lowered, pulled-together brows and a red face reads as anger: fear raises the brows.
  if (/afraid|scared|fright|terrif|\bfear/i.test(face)) extra.push('angry, furious, frown, furrowed brows, eyebrows pulled down, glaring, glowing eyes, red face');
  if (/lips (stay |are |kept )?closed|closed lips|lips pressed|mouth (stays )?closed/i.test(face)) extra.push('teeth, open mouth, wide grin');
  return [base, ...extra].join(', ');
}

function existingImage(dir: string, base: string): string | undefined {
  if (!existsSync(dir)) return undefined;
  return readdirSync(dir).find((f) => IMAGE_EXT.test(f) && f.replace(IMAGE_EXT, '').toLowerCase() === base.toLowerCase());
}

function write(path: string, data: Buffer | string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
}

const seconds = (start: number) => `${((Date.now() - start) / 1000).toFixed(0)}s`;

// ---------- main ----------

async function main(): Promise<void> {
  if (!storyId) throw new UserError('Usage: npm run art -- <story-id> [--only <name>] [--turbo] [--force] [--method face|img2img|seed]');
  const assetsPath = join(storyDir(storyId), 'assets.json');
  if (!existsSync(assetsPath)) throw new UserError(`No ${assetsPath}.`);
  const assets = JSON.parse(readFileSync(assetsPath, 'utf8')) as Assets;
  const storyPath = join(storyDir(storyId), 'story.json');
  const story = existsSync(storyPath) ? JSON.parse(readFileSync(storyPath, 'utf8')) : {};
  const storyCharacters = story.characters ?? {};
  const artStyle: ArtStyle = story.artStyle ?? DEFAULT_ART_STYLE;
  appealOf = (id) => assets.characters?.[id]?.appeal;
  for (const id of Object.keys(assets.characters ?? {})) designs[id] = checkDesign(id, storyCharacters[id], appealOf(id));

  // --show-prompt prints what would be sent, without ComfyUI.
  const showPrompt = option('show-prompt')?.[0];
  if (showPrompt) {
    const [id, mood = BASE] = showPrompt.split('/');
    if (!designs[id]) throw new UserError(`No character "${id}" in assets.json.`);
    const closes = blinkOf(mood);
    if (!closes && mood !== BASE && !designs[id].expressions?.[mood]) throw new UserError(`"${id}" has no expression "${mood}" in story.json.`);
    const st = readStyle(artStyle);
    const faceMethod = !closes && mood !== BASE && ((option('method')?.[0] as Method) ?? loadConfig().expressions.method) === 'face';
    console.log(
      closes
        ? expressionFacePrompt(designs[id], CLOSED_EYES, st.style, undefined, true)
        : faceMethod
        ? expressionFacePrompt(designs[id], faceText(id, mood), st.style, st.expressions)
        : characterPrompt(designs[id], faceText(id, mood), st.style, assets.accent, mood === BASE, appealOf(id), !!closes, st.expressions),
    );
    console.log(`\nNegative: ${(closes ? negativeFor(id, `${readStyle(artStyle).negative}, ${OPEN_EYES_NEGATIVE}`) : negativeFor(id, readStyle(artStyle).negative, faceText(id, mood)))}`);
    return;
  }
  const config = loadConfig();
  const reportJson = join(storyDir(storyId), 'art-report.json');
  const reportMd = join(storyDir(storyId), 'art-report.md');
  const report = loadReport(reportJson);
  const save = () => saveReport(reportJson, reportMd, storyId, report);

  // --review / --pick only touch the report.
  const review = option('review', 3);
  if (review) {
    const [item, verdict, note] = review;
    const it = report.items[item];
    const a = it?.attempts.find((x) => x.n === it.chosen);
    if (!a) throw new UserError(`No generated image "${item}" in the report.`);
    if (verdict !== 'ok' && verdict !== 'rejected') throw new UserError('Verdict must be "ok" or "rejected".');
    a.verdict = verdict;
    a.note = note ?? a.note;
    save();
    console.log(`${item}: attempt ${a.n} marked ${verdict}.`);
    return;
  }
  const pick = option('pick', 2);
  if (pick) {
    const [item, nStr] = pick;
    const it = report.items[item];
    const a = it?.attempts.find((x) => x.n === Number(nStr));
    if (!a) throw new UserError(`No attempt ${nStr} for "${item}".`);
    it.chosen = a.n;
    a.verdict ??= 'ok';
    write(targetPath(storyId, item, assets), readFileSync(a.file.replace(/\.cut\.png$|\.png$/, '.final.webp')));
    save();
    console.log(`${item}: now using attempt ${a.n}.`);
    return;
  }

  const emotionCheck = option('emotion-check')?.[0];
  if (emotionCheck) return doEmotionCheck(storyId, assets, emotionCheck);

  const faceCheck = option('face-check')?.[0];
  if (faceCheck) {
    const dir = join(workDir(storyId), faceCheck);
    const item = report.items[`${faceCheck}/${BASE}`];
    const a = item?.attempts.find((x) => x.n === item.chosen);
    if (!a) throw new UserError(`No base image for "${faceCheck}" yet.`);
    const [out, eyesOut] = await writeFaceCheck(dir, a.file);
    console.log(`Areas drawn in white over the base: ${out} (expressions), ${eyesOut} (blink)`);
    return;
  }

  // --use-seed only changes assets.json.
  const useSeed = option('use-seed', 2);
  if (useSeed) {
    const [name, seedStr] = useSeed;
    const seed = Number(seedStr);
    if (!Number.isInteger(seed) || seed < 0) throw new UserError(`"${seedStr}" is not a seed (a whole number).`);
    const target = assets.characters?.[name] ?? assets.backgrounds?.[name];
    if (!target) throw new UserError(`Nothing called "${name}" in assets.json.`);
    target.seed = seed;
    writeFileSync(assetsPath, JSON.stringify(assets, null, 2) + '\n');
    const has = assets.characters?.[name] ? existingImage(join(artDir(storyId), 'characters', name), BASE) : existingImage(join(artDir(storyId), 'backgrounds'), name);
    console.log(`${name} now uses seed ${seed}. Make the final image: npm run art -- ${storyId} --only ${name}${has ? ' --force' : ''}`);
    return;
  }

  // --recut works on the saved attempts only.
  if (flag('recut')) {
    const who = option('recut')?.[0];
    await doRecut({ storyId, assets, config, report, save }, who && !who.startsWith('--') ? who : undefined);
    save();
    return;
  }

  const comfy = new Comfy(config);
  await comfy.ensureRunning();

  // Fixed seeds per character and background, written back so every image can be made again.
  let seedsAdded = false;
  for (const c of Object.values(assets.characters ?? {})) if (c.seed === undefined) ((c.seed = randomSeed()), (seedsAdded = true));
  for (const b of Object.values(assets.backgrounds ?? {})) if (b.seed === undefined) ((b.seed = randomSeed()), (seedsAdded = true));
  if (seedsAdded) writeFileSync(assetsPath, JSON.stringify(assets, null, 2) + '\n');

  const style = readStyle(artStyle);
  console.log(`Art style: ${artStyle}`);
  const ctx: Ctx = {
    storyId,
    assets,
    config,
    comfy,
    report,
    save,
    style,
    turbo: flag('turbo'),
    force: flag('force'),
    method: (option('method')?.[0] as Method) ?? config.expressions.method,
    done: new Set(),
  };

  if (flag('style-test')) return doStyleTest(ctx);

  const draft = argv.indexOf('--draft');
  if (draft >= 0) {
    const n = Number(argv[draft + 1]);
    return doDraft(ctx, Number.isInteger(n) && n > 0 ? n : config.draftCount);
  }

  const touchUp = option('touch-up', 3);
  if (touchUp) return doTouchUp(ctx, touchUp[0], touchUp[1] ?? '', touchUp[2] ?? '');

  const retry = option('retry', 2);
  if (retry) return doRetry(ctx, retry[0], retry[1] ?? '');

  const only = option('only')?.[0];
  const chars = Object.entries(assets.characters ?? {}).filter(([id]) => !only || only === id || only.startsWith(`${id}/`));
  const bgs = Object.entries(assets.backgrounds ?? {}).filter(([name]) => !only || only === name);
  if (chars.length) await comfy.ensureBackgroundRemoval();
  if (!chars.length && !bgs.length) throw new UserError(only ? `Nothing called "${only}" in assets.json.` : 'assets.json lists no characters or backgrounds.');

  for (const [id, c] of chars) {
    const items = characterItems(id, c).filter((item) => !only || only === id || only === item);
    for (const item of items) await generateIfMissing(ctx, item);
    await writeSheet(ctx, id);
  }
  for (const [name] of bgs) await generateIfMissing(ctx, name);
  save();
  console.log(`\nDone. Review every image, then: npm run art -- ${storyId} --review <item> ok "<note>"  (or --retry <item> "<reason>").`);
  console.log(`Report: ${reportMd}`);
}

interface Ctx {
  storyId: string;
  assets: Assets;
  config: ComfyConfig;
  comfy: Comfy;
  report: Report;
  save: () => void;
  style: Style;
  turbo: boolean;
  force: boolean;
  method: Method;
  /** Items made during this run (so dependants made along the way are not made twice). */
  done: Set<string>;
}

type RecutCtx = Pick<Ctx, 'storyId' | 'assets' | 'config' | 'report' | 'save'>;

function randomSeed(): number {
  return Math.floor(Math.random() * 2 ** 31);
}

// ---------- items ----------

/** Design blocks from story.json, per character in assets.json (loaded once in main). */
const designs: Record<string, Design> = {};

/** The expressions of a character besides neutral, from its design. */
const moodsOf = (id: string) => Object.keys(designs[id]?.expressions ?? {}).filter((m) => m !== BASE);

/** The face of one image: the mood's description, or closed eyes for a blink. */
function faceText(id: string, mood: string): string {
  return blinkOf(mood) ? CLOSED_EYES : designs[id].expressions?.[mood] ?? '';
}

/** The moods that get a blink version. */
function blinkMoods(id: string, c: CharacterAssets): string[] {
  const all = [BASE, ...moodsOf(id)];
  if (c.blink === true) return all;
  if (Array.isArray(c.blink)) return c.blink.filter((m) => all.includes(m));
  return [];
}

const blinkName = (mood: string) => (mood === BASE ? 'blink' : `${mood}_blink`);

/** For a blink item name ("blink", "happy_blink"): the mood it closes the eyes of. */
function blinkOf(name: string): string | undefined {
  if (name === 'blink') return BASE;
  return name.endsWith('_blink') ? name.slice(0, -'_blink'.length) : undefined;
}

function characterItems(id: string, c: CharacterAssets): string[] {
  return [`${id}/${BASE}`, ...moodsOf(id).map((m) => `${id}/${m}`), ...blinkMoods(id, c).map((m) => `${id}/${blinkName(m)}`)];
}

/** The items that are drawn from this one and must follow it when it changes. */
function dependants(ctx: RecutCtx, item: string): string[] {
  if (!item.includes('/')) return [];
  const [id, mood] = item.split('/');
  const all = characterItems(id, ctx.assets.characters![id]);
  if (mood === BASE) return all.slice(1);
  return blinkOf(mood) ? [] : all.filter((i) => i === `${id}/${mood}_blink`);
}

/** Where an item goes in the game's art folder. */
function targetPath(storyId: string, item: string, assets: Assets): string {
  if (item.includes('/')) {
    const [id, name] = item.split('/');
    return join(artDir(storyId), 'characters', id, `${name}.webp`);
  }
  if (!assets.backgrounds?.[item]) throw new UserError(`Unknown item "${item}".`);
  return join(artDir(storyId), 'backgrounds', `${item}.webp`);
}

const chosenAttempt = (report: Report, item: string): Attempt | undefined => {
  const it = report.items[item];
  return it?.attempts.find((a) => a.n === it.chosen);
};

// ---------- generate, retry ----------

async function generateIfMissing(ctx: Ctx, item: string): Promise<void> {
  if (ctx.done.has(item)) return;
  const target = targetPath(ctx.storyId, item, ctx.assets);
  const dir = dirname(target);
  const base = item.split('/').pop()!;
  const existing = existingImage(dir, base);
  if (existing && !ctx.force) {
    console.log(`  skip ${item} (${join(dir, existing)} exists; --force to replace)`);
    return;
  }
  if (existing && !existing.endsWith('.webp')) rmSync(join(dir, existing)); // --force: the generated image replaces it
  await generate(ctx, item, (ctx.report.items[item]?.attempts.length ?? 0) + 1);
  await remakeDependants(ctx, item);
}

/** Images drawn from `item` were made from its old version: start them over from the new one. */
async function remakeDependants(ctx: Ctx, item: string): Promise<void> {
  for (const d of dependants(ctx, item)) {
    if (ctx.done.has(d)) continue;
    delete ctx.report.items[d];
    await generate(ctx, d, 1);
  }
}

async function doRetry(ctx: Ctx, item: string, reason: string): Promise<void> {
  const it = ctx.report.items[item];
  if (!it) throw new UserError(`No generated image "${item}" yet.`);
  const current = it.attempts.find((a) => a.n === it.chosen);
  if (current) {
    current.verdict = 'rejected';
    current.note = reason;
  }
  const n = it.attempts.length + 1;
  if (n > ctx.config.maxAttempts) {
    ctx.save();
    throw new UserError(`${item} already has ${it.attempts.length} attempts (max ${ctx.config.maxAttempts}). Pick the best: --pick ${item} <n>.`);
  }
  if (item.includes('/')) await ctx.comfy.ensureBackgroundRemoval();
  await generate(ctx, item, n, true);
  await remakeDependants(ctx, item);
  if (item.includes('/')) await writeSheet(ctx, item.split('/')[0]);
  ctx.save();
}

/** What a face or blink attempt is drawn from: the flat image (no transparency) and the clean cut-out. */
function sourceImages(attempt: Attempt): { flat: Buffer; cut: Buffer } {
  const flatFile = attempt.file.replace(/\.cut\.png$/, '.flat.png');
  const rawFile = attempt.file.replace(/\.cut\.png$/, '.raw.png');
  return { flat: readFileSync(existsSync(flatFile) ? flatFile : rawFile), cut: readFileSync(attempt.file) };
}

const readEllipse = (storyId: string, id: string) => JSON.parse(readFileSync(join(workDir(storyId), id, 'face.json'), 'utf8')) as Face;

/** Makes one attempt of one item, puts it in the game and logs it. */
async function generate(ctx: Ctx, item: string, n: number, retry = false): Promise<void> {
  const start = Date.now();
  const { config, assets, style } = ctx;
  const accent = assets.accent ? ` The only strong accent color in the image is ${assets.accent}.` : '';
  const offset = retry ? (n - 1) * 7919 : 0; // a retry gets a different seed, still reproducible; otherwise the seed in assets.json
  const work = join(workDir(ctx.storyId), ...item.split('/'));
  const file = `${work}-a${n}`;
  let attempt: Attempt;

  const blinkOfItem = item.includes('/') ? blinkOf(item.split('/')[1]) : undefined;
  if (blinkOfItem) {
    attempt = await makeBlink(ctx, item, blinkOfItem, n, file, offset);
  } else if (item.includes('/')) {
    const [id, mood] = item.split('/');
    const c = assets.characters![id];
    const closes = blinkOf(mood); // the mood this blink closes the eyes of (blinks are made by makeBlink)
    const isBase = mood === BASE;
    // Blinks always redraw only the eyes of their own expression; expressions use the chosen method.
    const method = isBase ? 'text' : closes ? 'eyes' : ctx.method;
    // The face method redraws only the face, so it gets a short face prompt: in the full prompt the expression drowns.
    const positive =
      method === 'face'
        ? expressionFacePrompt(designs[id], faceText(id, mood), style.style, style.expressions)
        : characterPrompt(designs[id], faceText(id, mood), style.style, assets.accent, isBase, appealOf(id), !!closes, style.expressions);
    let init: { image: string; denoise: number; mask?: string } | undefined;
    let seed = c.seed! + offset;
    let inpaint: { flat: Buffer; cut: Buffer; mask: Buffer } | undefined;
    let from: Attempt['from'];
    if (!isBase) {
      const fromItem = `${id}/${closes ?? BASE}`;
      const src = chosenAttempt(ctx.report, fromItem);
      if (!src) throw new UserError(`Make ${fromItem} first: npm run art -- ${ctx.storyId} --only ${fromItem}`);
      from = { item: fromItem, n: src.n };
      seed = src.seed + 1 + offset;
      if (method === 'face' || method === 'eyes') {
        // Redraw only a soft oval around the face; everything else stays the source, pixel for pixel.
        const source = sourceImages(src);
        const { width, height } = await sharp(source.cut).metadata();
        const ellipse = readEllipse(ctx.storyId, id);
        const mask = await ellipseMask(width!, height!, expressionOval(ellipse));
        inpaint = { ...source, mask };
        const image = await ctx.comfy.upload(source.flat, `story-game-${ctx.storyId}-${id}-${closes ?? BASE}-source.png`);
        const maskName = await ctx.comfy.upload(mask, `story-game-${ctx.storyId}-${id}-${method}-mask.png`);
        init = { image, mask: maskName, denoise: method === 'eyes' ? config.expressions.faceBlinkDenoise : config.expressions.faceDenoise };
      } else if (method === 'img2img') {
        const name = await ctx.comfy.upload(sourceImages(src).flat, `story-game-${ctx.storyId}-${id}-base.png`);
        init = { image: name, denoise: config.expressions.denoise };
      } else {
        seed = src.seed + offset; // same seed as the base, only the prompt differs
      }
    }
    process.stdout.write(`  ${item} (attempt ${n}, ${method}${ctx.turbo ? ', turbo' : ''}, seed ${seed}) … `);
    // A blink only redraws the eyes, so only the eye rules apply there.
    const negative = closes ? negativeFor(id, `${style.negative}, ${OPEN_EYES_NEGATIVE}`) : negativeFor(id, style.negative, faceText(id, mood));
    const out = await ctx.comfy.run(
      buildWorkflow(config, { kind: 'character', positive, negative, seed, turbo: ctx.turbo, init, removeBackground: !inpaint }),
      inpaint ? [SAVE_IMAGE] : [SAVE_IMAGE, SAVE_MASK],
    );
    write(`${file}.raw.png`, out[SAVE_IMAGE]);
    let cut: Buffer;
    if (inpaint) {
      write(`${file}.inpaint.png`, inpaint.mask);
      const result = await compositeFace(inpaint.flat, inpaint.cut, out[SAVE_IMAGE], inpaint.mask);
      cut = result.cut;
      write(`${file}.flat.png`, result.flat);
    } else {
      write(`${file}.mask.png`, out[SAVE_MASK]);
      cut = await applyMask(out[SAVE_IMAGE], out[SAVE_MASK], config.cutout);
    }
    write(`${file}.cut.png`, cut);
    if (isBase) {
      const [check] = await writeFaceCheck(join(workDir(ctx.storyId), id), `${file}.cut.png`);
      process.stdout.write(`(face check: ${check}) `);
      write(join(workDir(ctx.storyId), id, 'crop.json'), JSON.stringify(await contentBox(cut)));
    }
    await finishItem(ctx, item, file, cut);
    attempt = { n, seed, method, turbo: ctx.turbo, file: `${file}.cut.png`, at: new Date().toISOString(), ...(from ? { from } : {}) };
  } else {
    const b = assets.backgrounds![item];
    const positive = `${style.background}${accent} ${b.prompt} A wide establishing shot of the empty place, with no people in it.`;
    const seed = b.seed! + offset;
    process.stdout.write(`  ${item} (attempt ${n}${ctx.turbo ? ', turbo' : ''}, seed ${seed}) … `);
    const out = await ctx.comfy.run(buildWorkflow(config, { kind: 'background', positive, negative: `${style.negative}, ${BACKGROUND_NEGATIVE}`, seed, turbo: ctx.turbo }), [SAVE_IMAGE]);
    write(`${file}.png`, out[SAVE_IMAGE]);
    const final = await finishBackground(out[SAVE_IMAGE], config.background.width, config.background.height);
    write(`${file}.final.webp`, final);
    write(targetPath(ctx.storyId, item, assets), final);
    attempt = { n, seed, method: 'text', turbo: ctx.turbo, file: `${file}.png`, at: new Date().toISOString() };
  }

  const it = (ctx.report.items[item] ??= { attempts: [] });
  it.attempts.push(attempt);
  it.chosen = n;
  ctx.done.add(item);
  ctx.save();
  console.log(`done in ${seconds(start)}`);
}

/**
 * A blink: the eyes of its own expression closed, and nothing else. Each eye gets a tight mask (lid, eye, lashes; not the
 * brow or the nose); only that area goes back onto the source. A check then demands that nothing outside the mask changed
 * and that each eye is really shut (one lash line, in the colour and thickness of the source's). Up to 3 tries with new
 * seeds; if all fail, the eyes are closed without AI (squashBlink), which always works.
 */
async function makeBlink(ctx: Ctx, item: string, closes: string, n: number, file: string, offset: number): Promise<Attempt> {
  const [id] = item.split('/');
  const fromItem = `${id}/${closes}`;
  const src = chosenAttempt(ctx.report, fromItem);
  if (!src) throw new UserError(`Make ${fromItem} first: npm run art -- ${ctx.storyId} --only ${fromItem}`);
  const source = sourceImages(src);
  const { width, height } = await sharp(source.cut).metadata();
  const eyes = await findEyes(source.flat, readEllipse(ctx.storyId, id));
  if (!eyes.length) throw new UserError(`No eyes found in ${fromItem}; look at eye-check.png (--face-check ${id}).`);
  // The model draws in a wider mask (it needs to see where the eye ends); only the tight one goes back onto the source.
  const drawMask = await eyeMask(width!, height!, eyes);
  const mask = await pasteMask(source.flat, eyes);
  write(`${file}.inpaint.png`, mask);
  const image = await ctx.comfy.upload(source.flat, `story-game-${ctx.storyId}-${id}-${closes}-source.png`);
  const maskName = await ctx.comfy.upload(drawMask, `story-game-${ctx.storyId}-${id}-eyes-mask.png`);
  const positive = expressionFacePrompt(designs[id], CLOSED_EYES, ctx.style.style, undefined, true);
  const negative = negativeFor(id, `${ctx.style.negative}, ${OPEN_EYES_NEGATIVE}`);
  const from = { item: fromItem, n: src.n };
  const failures: string[] = [];
  let seed = src.seed + 1 + offset;
  process.stdout.write(`  ${item} (attempt ${n}, eyes${ctx.turbo ? ', turbo' : ''}${eyes.length < 2 ? ', only one eye found' : ''}) … `);
  for (let t = 1; t <= 3; t++) {
    seed = src.seed + 1 + offset + (t - 1) * 104729;
    const out = await ctx.comfy.run(
      buildWorkflow(ctx.config, {
        kind: 'character', positive, negative, seed, turbo: ctx.turbo,
        init: { image, mask: maskName, denoise: ctx.config.expressions.faceBlinkDenoise },
        removeBackground: false,
      }),
      [SAVE_IMAGE],
    );
    const result = await compositeFace(source.flat, source.cut, out[SAVE_IMAGE], mask);
    const check = await checkBlink(source.flat, result.flat, mask, eyes);
    write(`${file}-try${t}.flat.png`, result.flat);
    if (check.ok) {
      write(`${file}.raw.png`, out[SAVE_IMAGE]);
      write(`${file}.flat.png`, result.flat);
      write(`${file}.cut.png`, result.cut);
      await finishItem(ctx, item, file, result.cut);
      process.stdout.write(`(check passed on try ${t}) `);
      const note = `check passed on try ${t}${failures.length ? ` (${failures.join(' | ')})` : ''}`;
      return { n, seed, method: 'eyes', turbo: ctx.turbo, file: `${file}.cut.png`, at: new Date().toISOString(), from, note };
    }
    failures.push(`try ${t}: ${check.reasons.join('; ')}`);
    process.stdout.write(`(try ${t} failed: ${check.reasons.join('; ')}) `);
  }
  // Three failures: close the eyes without AI.
  const squashed = await squashBlink(source.flat, eyes);
  write(`${file}.raw.png`, squashed);
  const result = await compositeFace(source.flat, source.cut, squashed, mask);
  write(`${file}.flat.png`, result.flat);
  write(`${file}.cut.png`, result.cut);
  await finishItem(ctx, item, file, result.cut);
  const check = await checkBlink(source.flat, result.flat, mask, eyes);
  process.stdout.write(`(AI failed 3 times: eyes squeezed shut without AI${check.ok ? '' : `; check: ${check.reasons.join('; ')}`}) `);
  return {
    n, seed: src.seed, method: 'squash', turbo: ctx.turbo, file: `${file}.cut.png`, at: new Date().toISOString(), from,
    note: `AI blink failed 3 checks, squeezed shut without AI (${failures.join(' | ')})`,
  };
}

/**
 * Finds the face in a base image, saves it as face.json (what the face method and the blinks use)
 * and draws the face oval (expressions) and the eye masks (blinks) over the base, to check before they are made.
 */
async function writeFaceCheck(dir: string, cutFile: string): Promise<[string, string]> {
  const cut = readFileSync(cutFile);
  const { width, height } = await sharp(cut).metadata();
  const face = await faceRegion(cut);
  write(join(dir, 'face.json'), JSON.stringify(face));
  const raw = readFileSync(cutFile.replace(/\.cut\.png$/, '.raw.png'));
  const out = join(dir, 'face-check.png');
  const eyesOut = join(dir, 'eye-check.png');
  await sharp(raw).composite([{ input: await ellipseMask(width!, height!, expressionOval(face)), blend: 'screen' }]).toFile(out);
  // The blink's paste mask: each eye found in the flat image (raw for a base made before flat images existed).
  const flatFile = existsSync(cutFile.replace(/\.cut\.png$/, '.flat.png')) ? cutFile.replace(/\.cut\.png$/, '.flat.png') : cutFile.replace(/\.cut\.png$/, '.raw.png');
  const eyes = await findEyes(readFileSync(flatFile), face);
  await sharp(raw).composite([{ input: await sharp(await pasteMask(readFileSync(flatFile), eyes)).toColourspace('srgb').png().toBuffer(), blend: 'screen' }]).toFile(eyesOut);
  return [out, eyesOut];
}

/** Crops a character cut-out with the base's crop (so all images line up), and puts it in the game. */
async function finishItem(ctx: RecutCtx, item: string, file: string, cut: Buffer, inGame = true): Promise<void> {
  const box = JSON.parse(readFileSync(join(workDir(ctx.storyId), item.split('/')[0], 'crop.json'), 'utf8')) as Box;
  const final = await finishCharacter(cut, box, ctx.config.character.height);
  write(`${file}.final.webp`, final);
  if (inGame) write(targetPath(ctx.storyId, item, ctx.assets), final);
}

// ---------- emotion check ----------

/**
 * A blind check of the expressions: the faces of every mood (no blinks), shuffled and numbered, without names,
 * on a dark sheet. The key goes to a separate file: name every emotion from the sheet first, then compare. It also prints
 * the character's vibe and expression_range: each face must fit those too, not only be recognisable.
 */
async function doEmotionCheck(storyId: string, assets: Assets, id: string): Promise<void> {
  const c = assets.characters?.[id];
  if (!c) throw new UserError(`No character "${id}" in assets.json.`);
  const dir = join(artDir(storyId), 'characters', id);
  const moods = [BASE, ...moodsOf(id)].filter((m) => existsSync(join(dir, `${m}.webp`)));
  if (moods.length < 2) throw new UserError(`"${id}" needs at least two moods in ${dir}.`);
  const work = join(workDir(storyId), id);
  const face = readEllipse(storyId, id);
  const box = JSON.parse(readFileSync(join(work, 'crop.json'), 'utf8')) as Box;
  const order = moods.map((m) => ({ m, r: Math.random() })).sort((a, b) => a.r - b.r).map((x) => x.m);
  const tiles = await Promise.all(
    order.map(async (m, i) => {
      const img = readFileSync(join(dir, `${m}.webp`));
      const { width, height } = await sharp(img).metadata();
      const s = height! / box.height; // the final image is the crop box scaled to this height
      const fx = (face.cx - box.left) * s, fy = (face.cy - box.top) * s;
      const half = Math.round(Math.max(face.rx, face.ry) * 1.5 * s);
      const left = Math.max(0, Math.round(fx - half)), top = Math.max(0, Math.round(fy - half));
      const size = Math.min(half * 2, width! - left, height! - top);
      const crop = await sharp(img).extract({ left, top, width: size, height: size }).resize(360, 360).png().toBuffer();
      const label = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="360" height="40"><text x="180" y="30" font-family="sans-serif" font-size="26" fill="#eee" text-anchor="middle">${i + 1}</text></svg>`);
      return sharp({ create: { width: 360, height: 400, channels: 4, background: { r: 24, g: 24, b: 28, alpha: 1 } } })
        .composite([{ input: crop, left: 0, top: 0 }, { input: label, left: 0, top: 360 }])
        .png()
        .toBuffer();
    }),
  );
  const sheet = join(work, 'emotion-check.png');
  // A new key file per run (old ones removed), so whoever checks never sees the key of this round by accident.
  for (const f of readdirSync(work)) if (/^emotion-check-key.*\.json$/.test(f)) rmSync(join(work, f));
  const key = join(work, `emotion-check-key-${Date.now()}.json`);
  write(sheet, await contactSheet(tiles, 400, { r: 24, g: 24, b: 28 }));
  write(key, JSON.stringify(Object.fromEntries(order.map((m, i) => [i + 1, m])), null, 2) + '\n');
  const d = designs[id];
  console.log(`Sheet: ${sheet}\nName the emotion of every number first (without the mood names), then compare with: ${key}`);
  // Recognisable is not enough: every face must also be this character.
  console.log(`Then check every face against who she or he is; does each expression fit?\n  vibe: ${d?.vibe ?? '(none)'}\n  expression_range: ${d?.expression_range ?? '(none)'}`);
}

// ---------- touch-up ----------

/**
 * Redraws one area of a character's base (an oval, in pixels of the base image as face-check.png shows it) with the
 * current prompt, and keeps everything else pixel for pixel: to fix a prop or a piece of clothing without losing the face.
 * It becomes a new attempt of the base; the expressions and blinks are drawn again from it.
 */
async function doTouchUp(ctx: Ctx, id: string, area: string, reason: string): Promise<void> {
  const item = `${id}/${BASE}`;
  const c = ctx.assets.characters?.[id];
  if (!c || !designs[id]) throw new UserError(`No character "${id}" in assets.json.`);
  const [cx, cy, rx, ry] = area.split(',').map(Number);
  if (![cx, cy, rx, ry].every((v) => Number.isFinite(v) && v >= 0))
    throw new UserError('Usage: --touch-up <character> <cx>,<cy>,<rx>,<ry> "<reason>"  (an oval in pixels of the base image; see face-check.png)');
  const src = chosenAttempt(ctx.report, item);
  if (!src) throw new UserError(`Make ${item} first.`);
  await ctx.comfy.ensureBackgroundRemoval();
  const start = Date.now();
  const it = ctx.report.items[item];
  const n = it.attempts.length + 1;
  const source = sourceImages(src);
  const { width, height } = await sharp(source.cut).metadata();
  const mask = await ellipseMask(width!, height!, { cx, cy, rx, ry }, 0.25);
  const image = await ctx.comfy.upload(source.flat, `story-game-${ctx.storyId}-${id}-touch-source.png`);
  const maskName = await ctx.comfy.upload(mask, `story-game-${ctx.storyId}-${id}-touch-mask.png`);
  // --focus "<text>": a prompt for just this area (the style plus what the area must show). A small area follows a short,
  // local prompt much better than the whole character, whose other details (a pin, a prop) get crammed into the area.
  const focus = option('focus')?.[0];
  const positive = focus
    ? `${ctx.style.style}\n${isAdult(designs[id]) ? 'Clearly an adult. ' : ''}${focus.replace(/\.?$/, '.')}`
    : characterPrompt(designs[id], faceText(id, BASE), ctx.style.style, ctx.assets.accent, true, appealOf(id));
  const seed = src.seed + 101 * n; // a new seed for the redrawn area, still reproducible
  process.stdout.write(`  ${item} (attempt ${n}, touch-up of ${area}, seed ${seed}) … `);
  const out = await ctx.comfy.run(
    buildWorkflow(ctx.config, {
      kind: 'character',
      positive,
      negative: negativeFor(id, ctx.style.negative, faceText(id, BASE)),
      seed,
      turbo: ctx.turbo,
      init: { image, mask: maskName, denoise: Number(option('denoise')?.[0]) || (ctx.config.expressions.touchDenoise ?? 0.8) },
      removeBackground: false,
    }),
    [SAVE_IMAGE],
  );
  const file = `${join(workDir(ctx.storyId), id, BASE)}-a${n}`;
  write(`${file}.raw.png`, out[SAVE_IMAGE]);
  write(`${file}.inpaint.png`, mask);
  const result = await compositeFace(source.flat, source.cut, out[SAVE_IMAGE], mask);
  write(`${file}.flat.png`, result.flat);
  write(`${file}.cut.png`, result.cut);
  await finishItem(ctx, item, file, result.cut);
  it.attempts.push({ n, seed, method: 'touch', turbo: ctx.turbo, file: `${file}.cut.png`, at: new Date().toISOString(), from: { item, n: src.n }, note: reason });
  it.chosen = n;
  ctx.done.add(item);
  ctx.save();
  console.log(`done in ${seconds(start)}`);
  // --base-only: try the area first; the expressions and blinks still show the old base until they are made again.
  if (flag('base-only')) {
    console.log(`  Only the base changed. When it is right: npm run art -- ${ctx.storyId} --only ${item} --force is NOT needed; run --touch-up again without --base-only, or remake each mood with --only ${id}/<mood> --force.`);
    return;
  }
  await remakeDependants(ctx, item);
  await writeSheet(ctx, id);
  ctx.save();
}

// ---------- recut ----------

/**
 * Cuts every saved attempt out again with the current cut-out settings, without ComfyUI:
 * the base from its image and mask, expressions and blinks by putting their redrawn area over the new source again.
 */
async function doRecut(ctx: RecutCtx, only?: string): Promise<void> {
  const ids = Object.keys(ctx.assets.characters ?? {}).filter((id) => !only || id === only);
  if (!ids.length) throw new UserError(only ? `No character "${only}" in assets.json.` : 'assets.json lists no characters.');
  for (const id of ids) {
    for (const item of characterItems(id, ctx.assets.characters![id])) {
      const it = ctx.report.items[item];
      if (!it) continue;
      for (const a of it.attempts) {
        const file = a.file.replace(/\.cut\.png$/, '');
        const raw = `${file}.raw.png`;
        if (!existsSync(raw)) {
          console.log(`  ${item} attempt ${a.n}: no saved image, skipped`);
          continue;
        }
        let cut: Buffer;
        // Inpainted attempts (face, eyes) are put over their source again; the others have their own background mask.
        if (a.method !== 'face' && a.method !== 'eyes' && a.method !== 'touch' && a.method !== 'squash') {
          if (!existsSync(`${file}.mask.png`)) {
            console.log(`  ${item} attempt ${a.n}: no saved mask, skipped`);
            continue;
          }
          cut = await applyMask(readFileSync(raw), readFileSync(`${file}.mask.png`), ctx.config.cutout);
        } else {
          const fromItem = a.from?.item ?? `${id}/${BASE}`;
          const fromIt = ctx.report.items[fromItem];
          const src = fromIt?.attempts.find((x) => x.n === (a.from?.n ?? fromIt.chosen));
          const maskFile = `${file}.inpaint.png`;
          if (!src || !existsSync(maskFile)) {
            console.log(`  ${item} attempt ${a.n}: source or inpaint mask missing, skipped`);
            continue;
          }
          const source = sourceImages(src);
          const result = await compositeFace(source.flat, source.cut, readFileSync(raw), readFileSync(maskFile));
          cut = result.cut;
          write(`${file}.flat.png`, result.flat);
        }
        write(a.file, cut);
        await finishItem(ctx, item, file, cut, a.n === it.chosen);
        console.log(`  ${item} attempt ${a.n}: cut out again${a.n === it.chosen ? ' (in use)' : ''}`);
      }
    }
    await writeSheet(ctx, id);
  }
}

// ---------- drafts ----------

/** Quick turbo concepts with random seeds, kept apart from the game art and the report. */
async function doDraft(ctx: Ctx, count: number): Promise<void> {
  const only = option('only')?.[0];
  const names = [...Object.keys(ctx.assets.characters ?? {}), ...Object.keys(ctx.assets.backgrounds ?? {})].filter((n) => !only || n === only);
  if (!names.length) throw new UserError(only ? `Nothing called "${only}" in assets.json.` : 'assets.json lists no characters or backgrounds.');
  const { config, assets, style } = ctx;
  const accent = assets.accent ? ` The only strong accent color in the image is ${assets.accent}.` : '';
  for (const name of names) {
    const c = assets.characters?.[name];
    const positive = c
      ? characterPrompt(designs[name], faceText(name, BASE), style.style, assets.accent, true, appealOf(name))
      : `${style.background}${accent} ${assets.backgrounds![name].prompt} A wide establishing shot of the empty place, with no people in it.`;
    const dir = join(workDir(ctx.storyId), 'drafts', name);
    const images: { seed: number; image: Buffer }[] = [];
    // --seeds a,b,c: try these seeds first (for example the current one, to see what a prompt change does to it).
    const given = (option('seeds')?.[0] ?? '').split(',').map(Number).filter((x) => Number.isInteger(x) && x >= 0);
    for (let i = 0; i < Math.max(count, given.length); i++) {
      const seed = given[i] ?? randomSeed();
      const start = Date.now();
      process.stdout.write(`  draft ${name} ${i + 1}/${count} (${flag('full') ? 'full model' : 'turbo'}, seed ${seed}) … `);
      const job = { kind: c ? ('character' as const) : ('background' as const), positive, negative: c ? negativeFor(name, style.negative, faceText(name, BASE)) : `${style.negative}, ${BACKGROUND_NEGATIVE}`, seed, turbo: !flag('full'), removeBackground: false };
      const out = await ctx.comfy.run(buildWorkflow(config, job), [SAVE_IMAGE]);
      write(join(dir, `${seed}.png`), out[SAVE_IMAGE]);
      images.push({ seed, image: out[SAVE_IMAGE] });
      console.log(`done in ${seconds(start)}`);
    }
    const sheet = join(workDir(ctx.storyId), 'drafts', `${name}.png`);
    write(sheet, await labeledSheet(images, c ? 600 : 360));
    console.log(`  sheet: ${sheet}`);
  }
  console.log(`\nLike one? npm run art -- ${ctx.storyId} --use-seed <name> <seed>, then make the final image without turbo.`);
}

/** Contact sheet with the seed written under every image. */
async function labeledSheet(images: { seed: number; image: Buffer }[], height: number): Promise<Buffer> {
  const labeled = await Promise.all(
    images.map(async ({ seed, image }) => {
      const scaled = await sharp(image).resize({ height }).png().toBuffer({ resolveWithObject: true });
      const w = scaled.info.width;
      const label = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="36"><rect width="100%" height="100%" fill="#202024"/><text x="${w / 2}" y="25" font-family="sans-serif" font-size="20" fill="#eee" text-anchor="middle">seed ${seed}</text></svg>`);
      return sharp({ create: { width: w, height: height + 36, channels: 4, background: { r: 32, g: 32, b: 36, alpha: 1 } } })
        .composite([{ input: scaled.data, left: 0, top: 0 }, { input: label, left: 0, top: height }])
        .png()
        .toBuffer();
    }),
  );
  return contactSheet(labeled, height + 36);
}

// ---------- style test ----------

/**
 * One character in every style preset side by side (tools/art/styles.json): a base per style, then happy
 * with the face method. Always turbo and the character's own seed, so only the style differs.
 * Kept apart from the game art and the report: images go to public/test/styles/<preset>/, work files to .art-work/styles/.
 */
async function doStyleTest(ctx: Ctx): Promise<void> {
  const id = option('only')?.[0] ?? Object.keys(ctx.assets.characters ?? {})[0];
  const c = id ? ctx.assets.characters?.[id] : undefined;
  if (!c || !designs[id]) throw new UserError(id ? `No character "${id}" in assets.json.` : 'assets.json lists no characters.');
  const moods = designs[id].expressions?.happy ? ['happy'] : [];
  const test = { styles: readPresets() };
  // Earlier runs (other presets or characters) would mix in on the compare page.
  rmSync(join('public', 'test', 'styles'), { recursive: true, force: true });
  await ctx.comfy.ensureBackgroundRemoval();
  const { config, assets } = ctx;
  const seed = c.seed ?? randomSeed();
  const sheet: Buffer[] = [];
  const outRoot = join('public', 'test', 'styles');

  for (const [key, s] of Object.entries(test.styles)) {
    const work = join(workDir(ctx.storyId), 'styles', key, id);
    const out = join(outRoot, key, 'characters', id);
    // The base: text to image, background removed.
    let start = Date.now();
    process.stdout.write(`  ${key} ${s.name}: ${id}/${BASE} (turbo, seed ${seed}) … `);
    const positive = characterPrompt(designs[id], faceText(id, BASE), s.style, assets.accent, true, appealOf(id));
    const base = await ctx.comfy.run(
      buildWorkflow(config, { kind: 'character', positive, negative: negativeFor(id, s.negative, faceText(id, BASE)), seed, turbo: true, removeBackground: true }),
      [SAVE_IMAGE, SAVE_MASK],
    );
    const raw = base[SAVE_IMAGE];
    const cut = await applyMask(raw, base[SAVE_MASK], config.cutout);
    write(join(work, `${BASE}.raw.png`), raw);
    write(join(work, `${BASE}.cut.png`), cut);
    write(join(work, 'prompt.txt'), positive);
    const [faceCheck] = await writeFaceCheck(work, join(work, `${BASE}.cut.png`));
    const box = await contentBox(cut);
    const final = await finishCharacter(cut, box, config.character.height);
    write(join(out, `${BASE}.webp`), final);
    sheet.push(final);
    console.log(`done in ${seconds(start)} (face check: ${faceCheck})`);

    // The other moods: redraw only the face oval of the base.
    const face = readEllipse(ctx.storyId, join('styles', key, id));
    const { width, height } = await sharp(cut).metadata();
    const mask = await ellipseMask(width!, height!, expressionOval(face));
    const image = await ctx.comfy.upload(raw, `story-game-style-${key}-${id}-source.png`);
    const maskName = await ctx.comfy.upload(mask, `story-game-style-${key}-${id}-mask.png`);
    for (const mood of moods) {
      start = Date.now();
      process.stdout.write(`  ${key} ${s.name}: ${id}/${mood} (face, turbo) … `);
      const moodPrompt = characterPrompt(designs[id], faceText(id, mood), s.style, assets.accent, false, appealOf(id), false, s.expressions);
      const res = await ctx.comfy.run(
        buildWorkflow(config, {
          kind: 'character',
          positive: moodPrompt,
          negative: negativeFor(id, s.negative, faceText(id, mood)),
          seed: seed + 1,
          turbo: true,
          init: { image, mask: maskName, denoise: config.expressions.faceDenoise },
          removeBackground: false,
        }),
        [SAVE_IMAGE],
      );
      write(join(work, `${mood}.raw.png`), res[SAVE_IMAGE]);
      const moodCut = (await compositeFace(raw, cut, res[SAVE_IMAGE], mask)).cut;
      const moodFinal = await finishCharacter(moodCut, box, config.character.height);
      write(join(out, `${mood}.webp`), moodFinal);
      sheet.push(moodFinal);
      console.log(`done in ${seconds(start)}`);
    }
  }

  // What the compare page shows under each column.
  const info = Object.fromEntries(Object.entries(test.styles).map(([k, s]) => [k, { name: s.name, style: s.style }]));
  write(join(outRoot, 'styles.json'), JSON.stringify({ character: id, moods: [BASE, ...moods], styles: info }, null, 2) + '\n');
  const sheetFile = join(workDir(ctx.storyId), 'styles', 'sheet.png');
  write(sheetFile, await contactSheet(sheet, 600));
  console.log(`\nDone. Sheet: ${sheetFile}\nCompare in the browser: npm run dev, then /?dev=styles`);
}

// ---------- review sheets ----------

/** Contact sheets of a character's current images, on gray and on black (light edges show up there). */
async function writeSheet(ctx: RecutCtx, id: string): Promise<void> {
  const dir = join(artDir(ctx.storyId), 'characters', id);
  const items = characterItems(id, ctx.assets.characters![id]);
  const files = items.map((i) => join(dir, `${i.split('/')[1]}.webp`)).filter(existsSync);
  if (!files.length) return;
  const images = files.map((f) => readFileSync(f));
  const sheet = join(workDir(ctx.storyId), id, 'sheet.png');
  const dark = join(workDir(ctx.storyId), id, 'sheet-dark.png');
  write(sheet, await contactSheet(images));
  write(dark, await contactSheet(images, 700, { r: 0, g: 0, b: 0 }));
  console.log(`  review sheets: ${sheet}, ${dark}`);
}

main().catch((e) => {
  if (e instanceof UserError) {
    console.error(`\n${e.message}`);
    process.exit(1);
  }
  console.error('\n', e);
  process.exit(1);
});
