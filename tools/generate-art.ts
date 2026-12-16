// Generates a story's art with the local ComfyUI, from stories/<id>/assets.json and the style in CLAUDE.md.
//
//   npm run art -- <story> [--only <name>] [--turbo] [--force] [--method face|img2img|seed]
//   npm run art -- <story> --face-check <character>        (shows where the tool thinks the face is)
//   npm run art -- <story> --review <item> ok|rejected "<note>"
//   npm run art -- <story> --retry <item> "<reason>"       (new seed; max attempts from config)
//   npm run art -- <story> --pick <item> <attempt>
//   npm run art -- <story> --recut [<character>]           (cut out again from the saved attempts; no ComfyUI needed)
//   npm run art -- <story> --draft [<count>] [--only <name>] (quick turbo concepts with random seeds, kept apart)
//   npm run art -- <story> --use-seed <name> <seed>        (use a seed from the drafts for the final image)
//
// Items are "<character>/<mood>", "<character>/blink" (neutral), "<character>/<mood>_blink" or "<background name>".

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Comfy, UserError, loadConfig } from './art/comfy';
import type { ComfyConfig, Method } from './art/comfy';
import { applyMask, compositeFace, contactSheet, contentBox, ellipseMask, eyeBand, faceRegion, finishBackground, finishCharacter } from './art/images';
import type { Box, Face } from './art/images';
import sharp from 'sharp';
import { loadReport, saveReport } from './art/report';
import type { Attempt, Report } from './art/report';
import { SAVE_IMAGE, SAVE_MASK, buildWorkflow } from './art/workflows';
import { characterPrompt, checkDesign } from './art/prompt';
import type { Design } from './art/prompt';

/** In assets.json a character only has its seed and blink setting; the design (and so the prompt) lives in story.json. */
interface CharacterAssets {
  seed?: number;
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
  'both eyes closed in the middle of a blink: the eyelids are fully shut and drawn as two calm curved lines, with no pupils or eye whites showing';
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

function readStyle(): { style: string; negative: string } {
  const md = readFileSync('CLAUDE.md', 'utf8');
  const block = /<!-- art-style:start -->([\s\S]*?)<!-- art-style:end -->/.exec(md)?.[1];
  if (!block) throw new UserError('No art style block found in CLAUDE.md (between <!-- art-style:start --> and <!-- art-style:end -->).');
  const field = (name: string) => new RegExp(`^${name}:\\s*(.+)$`, 'mi').exec(block)?.[1].trim() ?? '';
  return { style: field('Style'), negative: field('Negative') };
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
  const storyCharacters = (existsSync(storyPath) ? JSON.parse(readFileSync(storyPath, 'utf8')).characters : undefined) ?? {};
  for (const id of Object.keys(assets.characters ?? {})) designs[id] = checkDesign(id, storyCharacters[id]);

  // --show-prompt prints what would be sent, without ComfyUI.
  const showPrompt = option('show-prompt')?.[0];
  if (showPrompt) {
    const [id, mood = BASE] = showPrompt.split('/');
    if (!designs[id]) throw new UserError(`No character "${id}" in assets.json.`);
    const closes = blinkOf(mood);
    if (!closes && mood !== BASE && !designs[id].expressions?.[mood]) throw new UserError(`"${id}" has no expression "${mood}" in story.json.`);
    console.log(characterPrompt(designs[id], faceText(id, mood), readStyle().style, assets.accent, mood === BASE));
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

  const style = readStyle();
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

  const draft = argv.indexOf('--draft');
  if (draft >= 0) {
    const n = Number(argv[draft + 1]);
    return doDraft(ctx, Number.isInteger(n) && n > 0 ? n : config.draftCount);
  }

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
  style: { style: string; negative: string };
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
  await generate(ctx, item, n);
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
async function generate(ctx: Ctx, item: string, n: number): Promise<void> {
  const start = Date.now();
  const { config, assets, style } = ctx;
  const accent = assets.accent ? ` The only strong accent color in the image is ${assets.accent}.` : '';
  const offset = (n - 1) * 7919; // a different seed per attempt, still reproducible
  const work = join(workDir(ctx.storyId), ...item.split('/'));
  const file = `${work}-a${n}`;
  let attempt: Attempt;

  if (item.includes('/')) {
    const [id, mood] = item.split('/');
    const c = assets.characters![id];
    const closes = blinkOf(mood); // the mood this blink closes the eyes of
    const positive = characterPrompt(designs[id], faceText(id, mood), style.style, assets.accent, mood === BASE);
    const isBase = mood === BASE;
    // Blinks always redraw only the eyes of their own expression; expressions use the chosen method.
    const method = isBase ? 'text' : closes ? 'eyes' : ctx.method;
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
        // Redraw only a soft oval around the face (or a band over the eyes); everything else stays the source, pixel for pixel.
        const source = sourceImages(src);
        const { width, height } = await sharp(source.cut).metadata();
        const ellipse = readEllipse(ctx.storyId, id);
        const mask = await ellipseMask(width!, height!, method === 'eyes' ? eyeBand(ellipse) : ellipse);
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
    const negative = closes ? `${style.negative}, ${OPEN_EYES_NEGATIVE}` : style.negative;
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
    const positive = `${style.style}${accent} ${b.prompt} A wide establishing shot of the empty place, with no people in it.`;
    const seed = b.seed! + offset;
    process.stdout.write(`  ${item} (attempt ${n}${ctx.turbo ? ', turbo' : ''}, seed ${seed}) … `);
    const out = await ctx.comfy.run(buildWorkflow(config, { kind: 'background', positive, negative: style.negative, seed, turbo: ctx.turbo }), [SAVE_IMAGE]);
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
 * Finds the face in a base image, saves it as face.json (what the face method and the blinks use)
 * and draws the face oval and the eye band over the base, to check before the expressions are made.
 */
async function writeFaceCheck(dir: string, cutFile: string): Promise<[string, string]> {
  const cut = readFileSync(cutFile);
  const { width, height } = await sharp(cut).metadata();
  const face = await faceRegion(cut);
  write(join(dir, 'face.json'), JSON.stringify(face));
  const raw = readFileSync(cutFile.replace(/\.cut\.png$/, '.raw.png'));
  const out = join(dir, 'face-check.png');
  const eyesOut = join(dir, 'eye-check.png');
  await sharp(raw).composite([{ input: await ellipseMask(width!, height!, face), blend: 'screen' }]).toFile(out);
  await sharp(raw).composite([{ input: await ellipseMask(width!, height!, eyeBand(face)), blend: 'screen' }]).toFile(eyesOut);
  return [out, eyesOut];
}

/** Crops a character cut-out with the base's crop (so all images line up), and puts it in the game. */
async function finishItem(ctx: RecutCtx, item: string, file: string, cut: Buffer, inGame = true): Promise<void> {
  const box = JSON.parse(readFileSync(join(workDir(ctx.storyId), item.split('/')[0], 'crop.json'), 'utf8')) as Box;
  const final = await finishCharacter(cut, box, ctx.config.character.height);
  write(`${file}.final.webp`, final);
  if (inGame) write(targetPath(ctx.storyId, item, ctx.assets), final);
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
        if (a.method !== 'face' && a.method !== 'eyes') {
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
      ? characterPrompt(designs[name], faceText(name, BASE), style.style, assets.accent, true)
      : `${style.style}${accent} ${assets.backgrounds![name].prompt} A wide establishing shot of the empty place, with no people in it.`;
    const dir = join(workDir(ctx.storyId), 'drafts', name);
    const images: { seed: number; image: Buffer }[] = [];
    for (let i = 0; i < count; i++) {
      const seed = randomSeed();
      const start = Date.now();
      process.stdout.write(`  draft ${name} ${i + 1}/${count} (turbo, seed ${seed}) … `);
      const job = { kind: c ? ('character' as const) : ('background' as const), positive, negative: style.negative, seed, turbo: true, removeBackground: false };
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
