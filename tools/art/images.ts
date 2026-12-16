// Image processing with sharp: cut out characters with their mask, crop consistently, scale to fixed sizes.

import sharp from 'sharp';

export interface Box { left: number; top: number; width: number; height: number }

/** Combines a generated image with its foreground mask into a transparent PNG (same size). */
export async function applyMask(image: Buffer, mask: Buffer): Promise<Buffer> {
  const { data: rgb, info } = await sharp(image).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const alpha = await sharp(mask).resize(info.width, info.height).greyscale().extractChannel(0).raw().toBuffer();
  const rgba = Buffer.alloc(info.width * info.height * 4);
  for (let i = 0, j = 0, k = 0; k < alpha.length; i += 3, j += 4, k++) {
    rgba[j] = rgb[i];
    rgba[j + 1] = rgb[i + 1];
    rgba[j + 2] = rgb[i + 2];
    rgba[j + 3] = alpha[k];
  }
  return sharp(rgba, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
}

/** The box around everything that is not (almost) transparent, with a small margin. */
export async function contentBox(png: Buffer, threshold = 24, margin = 0.03): Promise<Box> {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let minX = info.width, minY = info.height, maxX = -1, maxY = -1;
  for (let y = 0; y < info.height; y++)
    for (let x = 0; x < info.width; x++)
      if (data[(y * info.width + x) * info.channels + 3] > threshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
  if (maxX < 0) return { left: 0, top: 0, width: info.width, height: info.height };
  const m = Math.round(Math.max(info.width, info.height) * margin);
  const left = Math.max(0, minX - m), top = Math.max(0, minY - m);
  // Keep the bottom tight so the character stands on the bottom edge.
  return { left, top, width: Math.min(info.width, maxX + m + 1) - left, height: maxY + 1 - top };
}

/** Crops a transparent character image to a box and scales it to a fixed height (webp with alpha). */
export async function finishCharacter(png: Buffer, box: Box, height: number): Promise<Buffer> {
  return sharp(png).extract(box).resize({ height, fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).webp({ quality: 90, alphaQuality: 95 }).toBuffer();
}

/** Scales a background to cover the target size (webp). */
export async function finishBackground(png: Buffer, width: number, height: number): Promise<Buffer> {
  return sharp(png).resize(width, height, { fit: 'cover', position: 'attention' }).webp({ quality: 86 }).toBuffer();
}

/** A side-by-side contact sheet on a checkerboard-free gray, for reviewing several images at once. */
export async function contactSheet(images: Buffer[], height = 700): Promise<Buffer> {
  const scaled = await Promise.all(images.map((b) => sharp(b).resize({ height }).png().toBuffer({ resolveWithObject: true })));
  const width = scaled.reduce((s, x) => s + x.info.width + 20, 20);
  return sharp({ create: { width, height: height + 40, channels: 4, background: { r: 90, g: 90, b: 96, alpha: 1 } } })
    .composite(scaled.reduce<{ input: Buffer; left: number; top: number }[]>((acc, x, i) => {
      const left = acc.length ? acc[i - 1].left + scaled[i - 1].info.width + 20 : 20;
      acc.push({ input: x.data, left, top: 20 });
      return acc;
    }, []))
    .png()
    .toBuffer();
}

export interface Ellipse { cx: number; cy: number; rx: number; ry: number }

/**
 * Estimates where the face is in a cut-out character (from its alpha): the head is the part above the
 * narrowest row (the neck) in the top half; the face is the lower part of the head, below the hairline.
 */
export async function faceRegion(cutPng: Buffer): Promise<Ellipse> {
  const { data, info } = await sharp(cutPng).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const rows: { y: number; left: number; right: number }[] = [];
  for (let y = 0; y < info.height; y++) {
    let left = -1, right = -1;
    for (let x = 0; x < info.width; x++)
      if (data[(y * info.width + x) * info.channels + 3] > 128) {
        if (left < 0) left = x;
        right = x;
      }
    if (left >= 0) rows.push({ y, left, right });
  }
  if (!rows.length) throw new Error('The cut-out image is empty.');
  const top = rows[0].y;
  const height = rows[rows.length - 1].y - top;
  // The neck: the narrowest row between 8% and 40% of the figure's height.
  const band = rows.filter((r) => r.y > top + height * 0.08 && r.y < top + height * 0.4);
  const neck = band.reduce((a, b) => (b.right - b.left < a.right - a.left ? b : a), band[0]);
  // Head width: the median width of the rows in the lower half of the head (ignores loose strands and buns).
  const head = rows.filter((r) => r.y > top + (neck.y - top) * 0.45 && r.y < neck.y);
  const widths = head.map((r) => r.right - r.left).sort((a, b) => a - b);
  const centers = head.map((r) => (r.left + r.right) / 2).sort((a, b) => a - b);
  const w = widths[Math.floor(widths.length / 2)];
  const cx = centers[Math.floor(centers.length / 2)];
  const headTop = top + (neck.y - top) * 0.2; // skip a bun or hair on top
  // The narrowest row is usually the jaw (loose hair widens the neck), so the oval reaches down to it to include the mouth.
  const cy = headTop + (neck.y - headTop) * 0.645; // top stays below the hairline, so the hair is not redrawn
  return { cx, cy, rx: w * 0.42, ry: (neck.y - headTop) * 0.455 };
}

/** A narrow band over the eyes inside the face oval: for the blink, so nose and mouth stay exactly the base. */
export const eyeBand = (face: Ellipse): Ellipse => ({ cx: face.cx, cy: face.cy - face.ry * 0.12, rx: face.rx * 0.95, ry: face.ry * 0.19 });

/** A soft white ellipse on black, as a PNG of the given size (an inpaint mask). */
export async function ellipseMask(width: number, height: number, e: Ellipse, feather = 0.18): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <defs><radialGradient id="g"><stop offset="${(1 - feather).toFixed(2)}" stop-color="#fff"/><stop offset="1" stop-color="#000"/></radialGradient></defs>
    <rect width="100%" height="100%" fill="#000"/><ellipse cx="${e.cx}" cy="${e.cy}" rx="${e.rx}" ry="${e.ry}" fill="url(#g)"/></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

/** Puts `top` over `base` only where the mask is white (soft edges), and gives it the alpha of `baseCut`. */
export async function compositeFace(baseRaw: Buffer, top: Buffer, mask: Buffer, baseCut: Buffer): Promise<Buffer> {
  const { data: b, info } = await sharp(baseRaw).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const t = await sharp(top).resize(info.width, info.height).removeAlpha().raw().toBuffer();
  const m = await sharp(mask).resize(info.width, info.height).greyscale().extractChannel(0).raw().toBuffer();
  const a = await sharp(baseCut).resize(info.width, info.height).ensureAlpha().extractChannel(3).raw().toBuffer();
  const out = Buffer.alloc(info.width * info.height * 4);
  for (let k = 0; k < m.length; k++) {
    const f = m[k] / 255;
    for (let c = 0; c < 3; c++) out[k * 4 + c] = Math.round(b[k * 3 + c] * (1 - f) + t[k * 3 + c] * f);
    out[k * 4 + 3] = a[k];
  }
  return sharp(out, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
}
