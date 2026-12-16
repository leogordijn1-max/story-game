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
/** The face oval, plus the line through the eyes and the face height (for the blink band). */
export interface Face extends Ellipse { eyeY?: number; faceH?: number; eyeX?: number; eyeRx?: number }

/**
 * Finds the face in a cut-out character. In this art style skin is drawn light and almost colourless,
 * so the face is the largest light, skin-coloured area in the top of the figure. A face is at most 1.45 times as tall as it is
 * wide, which cuts off a neck or collar of the same colour. The eyes are the darkest band (most ink) inside the face, below its top.
 */
export async function faceRegion(cutPng: Buffer): Promise<Face> {
  const full = await sharp(cutPng).metadata();
  const scale = 4; // work at a quarter of the size: plenty for finding a face, and fast
  const { data, info } = await sharp(cutPng).ensureAlpha().resize({ width: Math.round(full.width! / scale) }).raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h, channels: ch } = info;
  const px = (x: number, y: number) => (y * w + x) * ch;
  let top = -1, bottom = -1;
  for (let y = 0; y < h && top < 0; y++) for (let x = 0; x < w; x++) if (data[px(x, y) + 3] > 128) { top = y; break; }
  for (let y = h - 1; y >= 0 && bottom < 0; y--) for (let x = 0; x < w; x++) if (data[px(x, y) + 3] > 128) { bottom = y; break; }
  if (top < 0) throw new Error('The cut-out image is empty.');
  const limit = top + Math.round((bottom - top) * 0.42);
  const rgb = (x: number, y: number) => {
    const k = px(x, y);
    const r = data[k], g = data[k + 1], bl = data[k + 2];
    return { a: data[k + 3], r, g, bl, luma: 0.3 * r + 0.59 * g + 0.11 * bl, chroma: Math.max(r, g, bl) - Math.min(r, g, bl) };
  };
  // Light and warm: peach skin tones (anime). White or silver hair is colourless, so it does not count here.
  const isWarmSkin = (x: number, y: number) => {
    const { a, r, g, bl, luma, chroma } = rgb(x, y);
    return a >= 200 && luma > 140 && r >= g && g >= bl && chroma >= 12 && chroma < 110;
  };
  // Light and nearly colourless as well (pale, inked skin in a black-and-white style).
  const isPaleSkin = (x: number, y: number) => {
    const { a, r, g, bl, luma, chroma } = rgb(x, y);
    return a >= 200 && luma > 160 && (chroma < 50 || (r >= g && g >= bl && chroma < 110));
  };
  // Largest connected area above the limit.
  const largest = (isSkin: (x: number, y: number) => boolean) => {
    const label = new Int32Array(w * h).fill(-1);
    let best: { size: number; cells: number[] } = { size: 0, cells: [] };
    for (let y = top; y <= limit; y++)
      for (let x = 0; x < w; x++) {
        if (label[y * w + x] !== -1 || !isSkin(x, y)) continue;
        const cells: number[] = [];
        const stack = [y * w + x];
        label[y * w + x] = 1;
        while (stack.length) {
          const c = stack.pop()!;
          cells.push(c);
          const cx = c % w, cy = (c - cx) / w;
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = cx + dx, ny = cy + dy;
            if (nx < 0 || ny < top || nx >= w || ny > limit) continue;
            const n = ny * w + nx;
            if (label[n] === -1 && isSkin(nx, ny)) {
              label[n] = 1;
              stack.push(n);
            }
          }
        }
        if (cells.length > best.size) best = { size: cells.length, cells };
      }
    return best;
  };
  // A warm face when there is one (so light hair never joins it); otherwise the pale-skin rule of an inked style.
  const warm = largest(isWarmSkin);
  const best = warm.size >= 100 ? warm : largest(isPaleSkin);
  if (!best.size) throw new Error('No face found (no light skin area in the top of the figure).');
  // Row extents of the area, top to bottom.
  const rows = new Map<number, { l: number; r: number }>();
  for (const c of best.cells) {
    const x = c % w, y = (c - x) / w;
    const row = rows.get(y);
    if (!row) rows.set(y, { l: x, r: x });
    else { row.l = Math.min(row.l, x); row.r = Math.max(row.r, x); }
  }
  const ys = [...rows.keys()].sort((p, q) => p - q);
  const faceTop = ys[0];
  const widthOf = (y: number) => (rows.get(y) ? rows.get(y)!.r - rows.get(y)!.l + 1 : 0);
  // Cheek to cheek: the widest row in the upper part (before a collar or shoulders can widen it).
  const firstRows = ys.filter((y) => y - faceTop < (ys[ys.length - 1] - faceTop) * 0.6 + 1);
  const faceW = Math.max(...firstRows.map(widthOf));
  const chin = Math.min(ys[ys.length - 1], faceTop + Math.round(faceW * 1.45));
  const used = ys.filter((y) => y <= chin).map((y) => ({ y, ...rows.get(y)! }));
  const left = Math.min(...used.map((u) => u.l)), right = Math.max(...used.map((u) => u.r));
  const faceH = chin - faceTop;
  // Eye line: dark ink per row, inside each row's own face width (so hair beside the face does not count), in the upper face.
  // Only ink with skin above it in the same column counts: a fringe hangs over the face from above.
  // Brows and a fringe can be darker than the eyes, but the eyes are always the lowest dark group of rows there,
  // so the eye line is the middle of the lowest group of rows with at least half the most ink.
  const firstSkin = new Map<number, number>();
  for (const c of best.cells) {
    const x = c % w, y = (c - x) / w;
    if (!firstSkin.has(x) || y < firstSkin.get(x)!) firstSkin.set(x, y);
  }
  const from = Math.round(faceTop + faceH * 0.15), to = Math.round(faceTop + faceH * 0.7);
  const inkRows: { y: number; ink: number }[] = [];
  for (let y = from; y < to; y++) {
    let ink = 0;
    const row = rows.get(y);
    if (row) {
      const inset = Math.round((row.r - row.l) * 0.08);
      for (let x = row.l + inset; x <= row.r - inset; x++) {
        const k = px(x, y);
        if (y <= (firstSkin.get(x) ?? Infinity)) continue;
        if (data[k + 3] > 200 && 0.3 * data[k] + 0.59 * data[k + 1] + 0.11 * data[k + 2] < 90) ink++;
      }
    }
    inkRows.push({ y, ink });
  }
  const mostInk = Math.max(0, ...inkRows.map((r) => r.ink));
  let eyeY = faceTop + faceH * 0.4;
  // Left and right end of the eyes: the ink around the eye line (a face in three-quarter view is not centred on its eyes,
  // and a tilted head puts one eye higher than the other, so a band of rows is searched, not just the eye line).
  let eyeL = Infinity, eyeR = -Infinity;
  if (mostInk > 0) {
    const dark = inkRows.filter((r) => r.ink >= mostInk * 0.5).map((r) => r.y);
    let end = dark[dark.length - 1], start = end;
    while (dark.includes(start - 1)) start--;
    eyeY = (start + end) / 2;
    const reach = Math.round(faceH * 0.12);
    for (let y = Math.round(eyeY - reach); y <= eyeY + reach; y++) {
      const row = rows.get(y);
      if (!row) continue;
      for (let x = row.l; x <= row.r; x++) {
        const k = px(x, y);
        // (no skin-above rule here: hair hanging down beside an eye would hide that eye; hair beside the face is outside the row)
        if (data[k + 3] > 200 && 0.3 * data[k] + 0.59 * data[k + 1] + 0.11 * data[k + 2] < 140) { // thin lines blur to grey at this size
          eyeL = Math.min(eyeL, x);
          eyeR = Math.max(eyeR, x);
        }
      }
    }
  }
  const f = full.width! / w; // back to full size
  const cx = ((left + right) / 2) * f, cy = (faceTop + faceH * 0.55) * f;
  const eyes = eyeR > eyeL ? { eyeX: ((eyeL + eyeR) / 2) * f, eyeRx: ((eyeR - eyeL) / 2) * f } : {};
  return { cx, cy, rx: (right - left) * 0.55 * f, ry: faceH * 0.58 * f, eyeY: eyeY * f, faceH: faceH * f, ...eyes };
}

/**
 * The area an expression redraws: from above the eyebrows (the soft edge must still reach them, or every mood keeps the
 * base's brows) to just below the chin; the hair beside the face stays exactly the base. Faces found by the old method
 * (no eye line) use the whole face oval.
 */
export const expressionOval = (face: Face): Ellipse => {
  if (face.eyeY === undefined || face.faceH === undefined) return face;
  const top = face.eyeY - face.faceH * 0.42;
  const bottom = face.cy + face.ry * 0.95;
  return { cx: face.eyeX ?? face.cx, cy: (top + bottom) / 2, rx: Math.max(face.rx * 0.95, (face.eyeRx ?? 0) * 1.4), ry: (bottom - top) / 2 };
};

/** A narrow band over the eyes inside the face oval: for the blink, so brows, nose and mouth stay exactly the source. */
export const eyeBand = (face: Face): Ellipse =>
  face.eyeY !== undefined && face.faceH !== undefined
    ? face.eyeX !== undefined && face.eyeRx !== undefined
      ? // Centred on the eyes themselves, a bit wider than the outer corners; anime eyes are tall.
        { cx: face.eyeX, cy: face.eyeY, rx: Math.max(face.eyeRx * 1.35, face.rx * 0.8), ry: face.faceH * 0.18 }
      : { cx: face.cx, cy: face.eyeY, rx: face.rx * 1.2, ry: face.faceH * 0.15 }
    : { cx: face.cx, cy: face.cy - face.ry * 0.12, rx: face.rx * 0.95, ry: face.ry * 0.19 }; // faces found by the old method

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
