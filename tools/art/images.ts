// Image processing with sharp: cut out characters with their mask, crop consistently, scale to fixed sizes.

import sharp from 'sharp';

export interface Box { left: number; top: number; width: number; height: number }

/** How the cut-out edge is cleaned up (tools/comfy/config.json "cutout"). */
export interface CutoutOptions {
  /** Pixels the mask shrinks, so the outermost (most mixed) edge pixels fall away. */
  shrink: number;
  /** Blur of the edge in pixels (soft instead of jagged or dotted). */
  feather: number;
}

/** Shrinks a mask: every pixel becomes the minimum of its neighbourhood (a square of radius r). */
function erode(a: Uint8Array, w: number, h: number, r: number): Uint8Array {
  if (r <= 0) return a;
  const tmp = new Uint8Array(a.length);
  const out = new Uint8Array(a.length);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let m = 255;
      for (let d = -r; d <= r; d++) m = Math.min(m, a[y * w + Math.min(w - 1, Math.max(0, x + d))]);
      tmp[y * w + x] = m;
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let m = 255;
      for (let d = -r; d <= r; d++) m = Math.min(m, tmp[Math.min(h - 1, Math.max(0, y + d)) * w + x]);
      out[y * w + x] = m;
    }
  return out;
}

/** The colour of the generated background: the median of the pixels the mask calls background. */
function backgroundColor(rgb: Buffer, alpha: Uint8Array): [number, number, number] {
  const ch: number[][] = [[], [], []];
  for (let k = 0; k < alpha.length; k += 7)
    if (alpha[k] === 0) for (let c = 0; c < 3; c++) ch[c].push(rgb[k * 3 + c]);
  if (!ch[0].length) return [200, 200, 200];
  return ch.map((v) => v.sort((x, y) => x - y)[v.length >> 1]) as [number, number, number];
}

/**
 * Removes the background colour from the half-transparent edge pixels (edge = a·character + (1−a)·background),
 * so no light seam shows on dark backgrounds while the ink outline keeps its own dark colour.
 * Pixels with too little character in them get the colour of their solid neighbours instead.
 */
function decontaminate(rgb: Buffer, coverage: Uint8Array, w: number, h: number, passes: number): Buffer {
  const out = Buffer.from(rgb);
  const bg = backgroundColor(rgb, coverage);
  let known = new Uint8Array(coverage.length);
  for (let k = 0; k < coverage.length; k++) {
    const a = coverage[k] / 255;
    if (a < 0.15) continue;
    known[k] = 1;
    if (a >= 0.98) continue;
    for (let c = 0; c < 3; c++) out[k * 3 + c] = Math.max(0, Math.min(255, Math.round((rgb[k * 3 + c] - (1 - a) * bg[c]) / a)));
  }
  for (let p = 0; p < passes; p++) {
    const next = Uint8Array.from(known);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const k = y * w + x;
        if (known[k]) continue;
        let r = 0, g = 0, b = 0, n = 0;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx, yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
            const q = yy * w + xx;
            if (!known[q]) continue;
            r += out[q * 3]; g += out[q * 3 + 1]; b += out[q * 3 + 2]; n++;
          }
        if (!n) continue;
        out[k * 3] = r / n; out[k * 3 + 1] = g / n; out[k * 3 + 2] = b / n;
        next[k] = 1;
      }
    known = next;
  }
  return out;
}

/** Combines a generated image with its foreground mask into a transparent PNG (same size), with a clean edge. */
export async function applyMask(image: Buffer, mask: Buffer, opts: CutoutOptions = { shrink: 0, feather: 0 }): Promise<Buffer> {
  const { data: rgb, info } = await sharp(image).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const coverage: Uint8Array = await sharp(mask).resize(w, h).greyscale().extractChannel(0).raw().toBuffer();
  const clean = decontaminate(rgb, coverage, w, h, Math.ceil(opts.feather * 2) + 3);
  let alpha = erode(coverage, w, h, Math.round(opts.shrink));
  if (opts.feather > 0) alpha = await sharp(Buffer.from(alpha), { raw: { width: w, height: h, channels: 1 } }).blur(Math.max(0.3, opts.feather)).extractChannel(0).raw().toBuffer();
  const rgba = Buffer.alloc(w * h * 4);
  for (let k = 0; k < alpha.length; k++) {
    rgba[k * 4] = clean[k * 3];
    rgba[k * 4 + 1] = clean[k * 3 + 1];
    rgba[k * 4 + 2] = clean[k * 3 + 2];
    rgba[k * 4 + 3] = alpha[k];
  }
  return sharp(rgba, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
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
  return sharp(png).extract(box).resize({ height, fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).webp({ quality: 90, alphaQuality: 100, smartSubsample: true }).toBuffer();
}

/** Scales a background to cover the target size (webp). */
export async function finishBackground(png: Buffer, width: number, height: number): Promise<Buffer> {
  return sharp(png).resize(width, height, { fit: 'cover', position: 'attention' }).webp({ quality: 86 }).toBuffer();
}

/** A side-by-side contact sheet on a flat colour (gray by default, black to spot light edges), for reviewing several images at once. */
export async function contactSheet(images: Buffer[], height = 700, background = { r: 90, g: 90, b: 96 }): Promise<Buffer> {
  const scaled = await Promise.all(images.map((b) => sharp(b).resize({ height }).png().toBuffer({ resolveWithObject: true })));
  const width = scaled.reduce((s, x) => s + x.info.width + 20, 20);
  return sharp({ create: { width, height: height + 40, channels: 4, background: { ...background, alpha: 1 } } })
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

/**
 * Puts `top` over a source image only where the mask is white (soft edges).
 * `cut` keeps the source cut-out's clean colours and transparency outside the mask;
 * `flat` is the same without transparency (the input for a blink drawn from this image).
 */
export async function compositeFace(sourceFlat: Buffer, sourceCut: Buffer, top: Buffer, mask: Buffer): Promise<{ cut: Buffer; flat: Buffer }> {
  const { data: f, info } = await sharp(sourceFlat).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const c = await sharp(sourceCut).resize(w, h).ensureAlpha().raw().toBuffer();
  const t = await sharp(top).resize(w, h).removeAlpha().raw().toBuffer();
  const m = await sharp(mask).resize(w, h).greyscale().extractChannel(0).raw().toBuffer();
  const cut = Buffer.alloc(w * h * 4);
  const flat = Buffer.alloc(w * h * 3);
  for (let k = 0; k < m.length; k++) {
    const v = m[k] / 255;
    for (let ch = 0; ch < 3; ch++) {
      cut[k * 4 + ch] = Math.round(c[k * 4 + ch] * (1 - v) + t[k * 3 + ch] * v);
      flat[k * 3 + ch] = Math.round(f[k * 3 + ch] * (1 - v) + t[k * 3 + ch] * v);
    }
    cut[k * 4 + 3] = c[k * 4 + 3];
  }
  return {
    cut: await sharp(cut, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer(),
    flat: await sharp(flat, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer(),
  };
}
