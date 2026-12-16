// Generates a story's art with the local ComfyUI, from stories/<id>/assets.json and the style in CLAUDE.md.
//
//   npm run art -- <story> [--only <name>] [--turbo] [--force] [--method face|img2img|seed]
//   npm run art -- <story> --face-check <character>        (shows where the tool thinks the face is)
//   npm run art -- <story> --review <item> ok|rejected "<note>"
//   npm run art -- <story> --retry <item> "<reason>"       (new seed; max attempts from config)
//   npm run art -- <story> --pick <item> <attempt>
//
// Items are "<character>/<mood>", "<character>/blink" or "<background name>".

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Comfy, UserError, loadConfig } from './art/comfy';
import type { ComfyConfig, Method } from './art/comfy';
import { applyMask, compositeFace, contactSheet, contentBox, ellipseMask, eyeBand, faceRegion, finishBackground, finishCharacter } from './art/images';
import type { Box, Ellipse } from './art/images';
import sharp from 'sharp';
import { loadReport, saveReport } from './art/report';
import type { Attempt, Report } from './art/report';
import { SAVE_IMAGE, SAVE_MASK, buildWorkflow } from './art/workflows';

interface CharacterAssets {
  seed?: number;
  look: string;
  /** Expression of the base image (default: a calm, neutral expression). */
  base?: string;
  expressions?: Record<string, string>;
  blink?: boolean;
}

interface Assets {
  accent?: string;
  characters?: Record<string, CharacterAssets>;
  backgrounds?: Record<string, { seed?: number; prompt: string }>;
  [other: string]: unknown;
}

const BASE = 'neutral';
const NEUTRAL_EXPRESSION = 'a calm, neutral expression with a relaxed mouth';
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
    const cut = readFileSync(a.file);
    const { width, height } = await sharp(cut).metadata();
    const ellipse = await faceRegion(cut);
    write(join(dir, 'face.json'), JSON.stringify(ellipse)); // the oval the face method uses from now on
    const raw = readFileSync(a.file.replace(/\.cut\.png$/, '.raw.png'));
    const out = join(dir, 'face-check.png');
    const eyesOut = join(dir, 'eye-check.png');
    await sharp(raw).composite([{ input: await ellipseMask(width!, height!, ellipse), blend: 'screen' }]).toFile(out);
    await sharp(raw).composite([{ input: await ellipseMask(width!, height!, eyeBand(ellipse)), blend: 'screen' }]).toFile(eyesOut);
    console.log(`Areas drawn in white over the base: ${out} (expressions), ${eyesOut} (blink)`);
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
  };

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
}

function randomSeed(): number {
  return Math.floor(Math.random() * 2 ** 31);
}

function characterItems(id: string, c: CharacterAssets): string[] {
  return [`${id}/${BASE}`, ...Object.keys(c.expressions ?? {}).filter((m) => m !== BASE).map((m) => `${id}/${m}`), ...(c.blink ? [`${id}/blink`] : [])];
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

async function generateIfMissing(ctx: Ctx, item: string): Promise<void> {
  const target = targetPath(ctx.storyId, item, ctx.assets);
  const dir = dirname(target);
  const base = item.split('/').pop()!;
  const existing = existingImage(dir, base);
  if (existing && !ctx.force) {
    console.log(`  skip ${item} (${join(dir, existing)} exists; --force to replace)`);
    return;
  }
  if (existing && !existing.endsWith('.webp')) rmSync(join(dir, existing)); // --force: the generated image replaces it
  // A new base means the derived images must follow it.
  if (item.endsWith(`/${BASE}`)) invalidateDerived(ctx, item.split('/')[0]);
  await generate(ctx, item, (ctx.report.items[item]?.attempts.length ?? 0) + 1);
}

function invalidateDerived(ctx: Ctx, id: string): void {
  for (const key of Object.keys(ctx.report.items))
    if (key.startsWith(`${id}/`) && key !== `${id}/${BASE}`) delete ctx.report.items[key];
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
  if (item.endsWith(`/${BASE}`)) {
    // The derived images were made from the old base: make them again from the new one.
    const id = item.split('/')[0];
    invalidateDerived(ctx, id);
    for (const d of characterItems(id, ctx.assets.characters![id]).slice(1)) await generate(ctx, d, 1);
  }
  if (item.includes('/')) await writeSheet(ctx, item.split('/')[0]);
  ctx.save();
}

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
    const expression = mood === BASE ? (c.base ?? NEUTRAL_EXPRESSION) : mood === 'blink' ? `${c.base ?? NEUTRAL_EXPRESSION}, but with both eyes closed in the middle of a blink: the eyelids are fully shut and drawn as two calm curved lines, with no pupils or eye whites showing` : c.expressions![mood];
    const positive =
      `${style.style}${accent} ${c.look} The character has ${expression}. ` +
      'Shown from the knees up, standing upright and facing the viewer, centered in the frame, arms relaxed at the sides, ' +
      'on a plain flat light gray background with nothing else in the image.';
    const isBase = mood === BASE;
    const method = isBase ? 'text' : ctx.method;
    let init: { image: string; denoise: number; mask?: string } | undefined;
    let seed = c.seed! + offset;
    let face: { baseRaw: Buffer; baseCut: Buffer; mask: Buffer } | undefined;
    if (!isBase) {
      const baseItem = ctx.report.items[`${id}/${BASE}`];
      const baseAttempt = baseItem?.attempts.find((a) => a.n === baseItem.chosen);
      if (!baseAttempt) throw new UserError(`Make the base image first: npm run art -- ${ctx.storyId} --only ${id}`);
      const baseRaw = baseAttempt.file.replace(/\.cut\.png$/, '.raw.png');
      if (method === 'face') {
        // Redraw only a soft oval around the face (or the eyes); everything else stays the base, pixel for pixel.
        const baseCut = readFileSync(baseAttempt.file);
        const { width, height } = await sharp(baseCut).metadata();
        const ellipse = JSON.parse(readFileSync(join(workDir(ctx.storyId), id, 'face.json'), 'utf8')) as Ellipse;
        // The blink redraws only the eyes, so nose and mouth cannot flicker while blinking.
        const mask = await ellipseMask(width!, height!, mood === 'blink' ? eyeBand(ellipse) : ellipse);
        face = { baseRaw: readFileSync(baseRaw), baseCut, mask };
        const image = await ctx.comfy.upload(face.baseRaw, `story-game-${ctx.storyId}-${id}-base.png`);
        const maskName = await ctx.comfy.upload(mask, `story-game-${ctx.storyId}-${id}-${mood === 'blink' ? 'eyes' : 'face'}-mask.png`);
        init = { image, mask: maskName, denoise: mood === 'blink' ? config.expressions.faceBlinkDenoise : config.expressions.faceDenoise };
        seed = baseAttempt.seed + 1 + offset;
      } else if (method === 'img2img') {
        const name = await ctx.comfy.upload(readFileSync(baseRaw), `story-game-${ctx.storyId}-${id}-base.png`);
        init = { image: name, denoise: mood === 'blink' ? config.expressions.blinkDenoise : config.expressions.denoise };
        seed = baseAttempt.seed + 1 + offset;
      } else {
        seed = baseAttempt.seed + offset; // same seed as the base, only the prompt differs
      }
    }
    process.stdout.write(`  ${item} (attempt ${n}, ${method}${ctx.turbo ? ', turbo' : ''}, seed ${seed}) … `);
    const out = await ctx.comfy.run(
      buildWorkflow(config, { kind: 'character', positive, negative: mood === 'blink' ? `${style.negative}, open eyes, pupils, irises, half-closed eyes` : style.negative, seed, turbo: ctx.turbo, init, removeBackground: !face }),
      face ? [SAVE_IMAGE] : [SAVE_IMAGE, SAVE_MASK],
    );
    write(`${file}.raw.png`, out[SAVE_IMAGE]);
    let cut: Buffer;
    if (face) {
      cut = await compositeFace(face.baseRaw, out[SAVE_IMAGE], face.mask, face.baseCut);
    } else {
      cut = await applyMask(out[SAVE_IMAGE], out[SAVE_MASK]);
      write(`${file}.mask.png`, out[SAVE_MASK]);
    }
    write(`${file}.cut.png`, cut);
    if (isBase) write(join(workDir(ctx.storyId), id, 'face.json'), JSON.stringify(await faceRegion(cut)));
    // All images of a character use the crop of the base, so expressions and blink line up exactly.
    const cropFile = join(workDir(ctx.storyId), id, 'crop.json');
    if (isBase) write(cropFile, JSON.stringify(await contentBox(cut)));
    const box = JSON.parse(readFileSync(cropFile, 'utf8')) as Box;
    const final = await finishCharacter(cut, box, config.character.height);
    write(`${file}.final.webp`, final);
    write(targetPath(ctx.storyId, item, assets), final);
    attempt = { n, seed, method, turbo: ctx.turbo, file: `${file}.cut.png`, at: new Date().toISOString() };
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
  ctx.save();
  console.log(`done in ${seconds(start)}`);
}

/** A contact sheet of a character's current images, for reviewing them side by side. */
async function writeSheet(ctx: Ctx, id: string): Promise<void> {
  const dir = join(artDir(ctx.storyId), 'characters', id);
  const items = characterItems(id, ctx.assets.characters![id]);
  const files = items.map((i) => join(dir, `${i.split('/')[1]}.webp`)).filter(existsSync);
  if (!files.length) return;
  const sheet = join(workDir(ctx.storyId), id, 'sheet.png');
  write(sheet, await contactSheet(files.map((f) => readFileSync(f))));
  console.log(`  review sheet: ${sheet}`);
}

main().catch((e) => {
  if (e instanceof UserError) {
    console.error(`\n${e.message}`);
    process.exit(1);
  }
  console.error('\n', e);
  process.exit(1);
});
