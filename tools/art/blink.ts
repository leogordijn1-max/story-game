// Blinks: closing the eyes of one image without touching anything else.
// Each eye gets its own tight mask (lid, eye and lashes; not the brow or the nose). After drawing, only that masked area
// goes back onto the source, so every pixel outside it stays the source. A check then says whether the eyes are really
// shut; if the model keeps failing, `squashBlink` closes them without AI: the eye squeezed into a thin lash line.

import sharp from 'sharp';
import type { Face } from './images';

/**
 * One eye, in pixels of the full image: its box, the row above which nothing may change (the brow), and per column
 * (left to right) how high the eye itself reaches above the box: the lash tips at the outer corner rise above the rest.
 */
export interface Eye { left: number; right: number; top: number; bottom: number; clipTop: number; colTop?: number[] }

interface Pixels { data: Buffer; w: number; h: number }

async function pixels(png: Buffer): Promise<Pixels> {
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
}

const luma = (r: number, g: number, b: number) => 0.3 * r + 0.59 * g + 0.11 * b;
const chroma = (r: number, g: number, b: number) => Math.max(r, g, b) - Math.min(r, g, b);
/** Light, warm skin (the face rule of faceRegion, at full size). */
const isSkin = (r: number, g: number, b: number) => luma(r, g, b) > 150 && r >= g && g >= b && chroma(r, g, b) >= 8 && chroma(r, g, b) < 110;
const INK = 100;

/**
 * Finds both eyes near the eye line of `face` (face.json of the base). An eye grows from its iris (coloured pixels that
 * are not skin; else its ink) through connected non-skin pixels, inside a window around it, so a brow separated by skin
 * stays out. Hair is solid black or solid pale grey (a square of 11 px fits in it); lashes, pupils and eye whites are
 * smaller, so they never count as hair.
 */
export async function findEyes(flatPng: Buffer, face: Face): Promise<Eye[]> {
  if (face.eyeY === undefined || face.faceH === undefined) return [];
  const { data, w, h } = await pixels(flatPng);
  const eyeX = face.eyeX ?? face.cx, eyeRx = face.eyeRx ?? face.rx * 0.7, faceH = face.faceH;
  const x0 = Math.max(0, Math.round(eyeX - eyeRx * 1.35)), x1 = Math.min(w - 1, Math.round(eyeX + eyeRx * 1.35));
  const at = (x: number, y: number) => { const k = (y * w + x) * 3; return [data[k], data[k + 1], data[k + 2]] as const; };
  const nonSkin = (x: number, y: number) => !isSkin(...at(x, y));
  // Hair: a morphological opening of the dark pixels (erode, then grow back).
  const hy0 = Math.max(0, Math.round(face.eyeY - faceH * 0.4)), hy1 = Math.min(h - 1, Math.round(face.eyeY + faceH * 0.3));
  const R = 5;
  // Black hair and white or silver hair: dark, or light and colourless (eye whites are too small to fill the square).
  const dark = (x: number, y: number) => { const c = at(x, y); const l = luma(...c); return l < 80 || (l > 185 && chroma(...c) < 30); };
  const core = new Uint8Array(w * h);
  for (let y = hy0 + R; y <= hy1 - R; y++)
    for (let x = Math.max(R, x0 - 24); x <= Math.min(w - 1 - R, x1 + 24); x++) {
      let all = true;
      for (let dy = -R; dy <= R && all; dy++) for (let dx = -R; dx <= R && all; dx++) if (!dark(x + dx, y + dy)) all = false;
      if (all) core[y * w + x] = 1;
    }
  const hairPx = new Uint8Array(w * h);
  const G = R;
  for (let y = hy0; y <= hy1; y++)
    for (let x = Math.max(0, x0 - 24); x <= Math.min(w - 1, x1 + 24); x++) {
      if (!core[y * w + x]) continue;
      for (let dy = -G; dy <= G; dy++) for (let dx = -G; dx <= G; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < w && ny < h) hairPx[ny * w + nx] = 1;
      }
    }
  const isHair = (x: number, y: number) => hairPx[y * w + x] === 1;
  const eyes: Eye[] = [];
  const band0 = Math.round(face.eyeY - faceH * 0.14), band1 = Math.min(h - 1, Math.round(face.eyeY + faceH * 0.12));
  for (const [sx0, sx1] of [[x0, Math.round(eyeX)], [Math.round(eyeX) + 1, x1]]) {
    // Seeds: the iris (coloured, not skin, not hair); else the ink.
    let seeds: number[] = [];
    let fromIris = true;
    for (let y = band0; y <= band1; y++)
      for (let x = sx0; x <= sx1; x++) {
        if (isHair(x, y)) continue;
        const [r, g, b] = at(x, y);
        if (!isSkin(r, g, b) && chroma(r, g, b) > 45 && luma(r, g, b) < 215) seeds.push(y * w + x);
      }
    if (seeds.length < 15) {
      fromIris = false;
      seeds = [];
      for (let y = band0; y <= band1; y++) for (let x = sx0; x <= sx1; x++) if (!isHair(x, y) && luma(...at(x, y)) < INK) seeds.push(y * w + x);
      if (seeds.length < 10) continue;
    }
    const ix = seeds.reduce((s, k) => s + (k % w), 0) / seeds.length, iy = seeds.reduce((s, k) => s + Math.floor(k / w), 0) / seeds.length;
    const wx0 = Math.max(sx0, Math.round(ix - eyeRx * 0.75)), wx1 = Math.min(sx1, Math.round(ix + eyeRx * 0.75));
    const wy0 = Math.max(0, Math.round(iy - faceH * 0.16)), wy1 = Math.min(h - 1, Math.round(iy + faceH * 0.16));
    const seen = new Uint8Array(w * h);
    const stack = seeds.filter((k) => { const x = k % w, y = Math.floor(k / w); return x >= wx0 && x <= wx1 && y >= wy0 && y <= wy1; });
    for (const k of stack) seen[k] = 1;
    let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
    const irisSeeds = seeds.length;
    while (stack.length) {
      const k = stack.pop()!;
      const x = k % w, y = (k - x) / w;
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < wx0 || nx > wx1 || ny < wy0 || ny > wy1 || isHair(nx, ny)) continue;
          const n = ny * w + nx;
          if (!seen[n] && nonSkin(nx, ny)) { seen[n] = 1; stack.push(n); }
        }
    }
    if (!(right > left && bottom > top)) continue;
    // Never further than an anime eye reaches around its iris (the largest blob of iris colour): that keeps a touching brow,
    // a strand of hair or a tear out of the box.
    // The iris is a solid patch: a coloured pixel counts only with at least 3 of its 8 neighbours coloured too.
    // The thin coloured edge of a brow or a strand of hair (one pixel along a dark line) does not.
    const solid = (k: number) => {
      const x = k % w, y = (k - x) / w;
      let n = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          if ((!dx && !dy) || x + dx < 0 || y + dy < 0 || x + dx >= w || y + dy >= h) continue;
          const c = at(x + dx, y + dy);
          if (!isSkin(...c) && chroma(...c) > 45 && luma(...c) < 215 && luma(...c) >= INK * 0.6) n++;
        }
      return n >= 3;
    };
    const iris = fromIris && irisSeeds ? largestBlob(seeds.filter(solid), w) : undefined;
    if (iris) {
      const iw = iris.right - iris.left + 1, ih = iris.bottom - iris.top + 1, icx = (iris.left + iris.right) / 2;
      left = Math.max(left, Math.round(icx - iw * 1.6)); right = Math.min(right, Math.round(icx + iw * 1.6));
      top = Math.max(top, Math.round(iris.top - ih * 0.7)); bottom = Math.min(bottom, Math.round(iris.bottom + ih * 0.3));
      // From the iris up, the eye ends at the top of the upper lash line: per column over the iris, the first dark line
      // above it. A crease or a brow is a second line further up, so it stays out even when it touches the lashes.
      let lashTop = Infinity;
      for (let x = iris.left; x <= iris.right; x++) {
        let y = iris.top;
        while (y > iris.top - ih * 0.6 && luma(...at(x, y)) >= INK) y--;
        if (luma(...at(x, y)) >= INK) continue;
        // A lash line is at most about a third of the iris thick; a longer dark run is lash and brow grown together.
        const lashBottom = y, maxRun = Math.max(6, ih * 0.35);
        while (y > 0 && lashBottom - y < maxRun && luma(...at(x, y - 1)) < INK) y--;
        lashTop = Math.min(lashTop, y);
      }
      if (Number.isFinite(lashTop)) top = Math.max(top, lashTop - 2);
    }
    left = Math.max(0, left - 2); right = Math.min(w - 1, right + 2); top = Math.max(0, top - 1); bottom = Math.min(h - 1, bottom + 2);
    // Hair strands beside the eye: columns with no skin just above and just below the eye. Trim them off the sides.
    const hairCol = (x: number) => !isSkin(...at(x, Math.max(0, top - 3))) && !isSkin(...at(x, Math.min(h - 1, bottom + 3)));
    while (right > left && hairCol(right)) right--;
    while (left < right && hairCol(left)) left++;
    // The brow: the first non-skin row above the eye (over its columns) after at least one clear row of skin.
    const core = bottom - top + 1;
    let clipTop = Math.max(0, top - Math.round(core * 0.4));
    let clear = 0;
    for (let y = top - 1; y >= Math.max(0, top - core); y--) {
      let c = 0;
      for (let x = left; x <= right; x++) if (!isHair(x, y) && nonSkin(x, y)) c++;
      if (c === 0) clear++;
      else if (clear >= 1) { clipTop = Math.max(clipTop, Math.round((y + top) / 2)); break; }
    }
    // The lash tips: per column, the eye's own dark pixels (connected to it) straight above the box, a little way up.
    const wing = Math.max(4, Math.round(core * 0.3));
    const colTop: number[] = [];
    for (let x = left; x <= right; x++) {
      let y = top;
      while (y - 1 > clipTop && top - (y - 1) <= wing && seen[(y - 1) * w + x] && luma(...at(x, y - 1)) < INK) y--;
      colTop.push(y);
    }
    eyes.push({ left, right, top, bottom, clipTop: Math.min(clipTop, top - 1, ...colTop.map((y) => y - 1)), colTop });
  }
  return eyes;
}

/** The bounding box of the largest group among some pixels (indexes y * w + x); pixels up to 4 apart join (a pupil splits an iris). */
function largestBlob(cells: number[], w: number): { left: number; right: number; top: number; bottom: number } | undefined {
  const set = new Set(cells), seen = new Set<number>();
  let best: { n: number; left: number; right: number; top: number; bottom: number } | undefined;
  for (const start of cells) {
    if (seen.has(start)) continue;
    const stack = [start];
    seen.add(start);
    let n = 0, left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
    while (stack.length) {
      const k = stack.pop()!;
      const x = k % w, y = (k - x) / w;
      n++; left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
      for (let dy = -4; dy <= 4; dy++)
        for (let dx = -4; dx <= 4; dx++) {
          const m = (y + dy) * w + x + dx;
          if (set.has(m) && !seen.has(m)) { seen.add(m); stack.push(m); }
        }
    }
    if (!best || n > best.n) best = { n, left, right, top, bottom };
  }
  return best;
}

/**
 * The mask of the eyes: white over each eye's box (a rounded rectangle, so the lash tips in the corners are in),
 * fading out around it, and nothing above the eye's clip row (the brow). Raw greyscale PNG.
 * `paste`: the tight mask for putting the drawn eyes back (the box plus 2 px, a 4 px soft edge), so brows, creases and
 * skin around the eyes stay the source. Without it: the wider mask the model draws in, so it sees where the eye ends.
 */
export async function eyeMask(width: number, height: number, eyes: Eye[], paste = false): Promise<Buffer> {
  const m = Buffer.alloc(width * height);
  for (const e of eyes) {
    const cx = (e.left + e.right) / 2, cy = (e.top + e.bottom) / 2;
    const pad = paste ? 2 : Math.max(3, (e.bottom - e.top) * 0.18);
    const rx = (e.right - e.left) / 2 + pad, ry = (e.bottom - e.top) / 2 + pad;
    const fadePx = paste ? 4 : Math.min(rx, ry) * 0.3; // the soft edge outside the eye, in pixels
    const fade = fadePx / Math.min(rx, ry);
    for (let y = Math.max(0, Math.floor(cy - ry * (1 + fade))); y <= Math.min(height - 1, cy + ry * (1 + fade)); y++) {
      for (let x = Math.max(0, Math.floor(cx - rx * (1 + fade))); x <= Math.min(width - 1, cx + rx * (1 + fade)); x++) {
        const d = Math.pow(Math.pow(Math.abs(x - cx) / rx, 4) + Math.pow(Math.abs(y - cy) / ry, 4), 0.25);
        let v = d <= 1 ? 1 : Math.max(0, 1 - (d - 1) / fade);
        // Above the box, the lash tips of this column (and a pad around them), with a soft edge above.
        const ct = e.colTop?.[Math.min(e.right, Math.max(e.left, x)) - e.left];
        if (ct !== undefined && ct < e.top && x >= e.left - pad && x <= e.right + pad && y < e.top) {
          const above = ct - pad - y; // > 0 above the tips
          v = Math.max(v, above <= 0 ? 1 : Math.max(0, 1 - above / fadePx));
        }
        if (y < e.clipTop) v = 0;
        else if (y < e.clipTop + 2) v *= (y - e.clipTop + 1) / 3;
        const k = y * width + x;
        m[k] = Math.max(m[k], Math.round(v * 255));
      }
    }
  }
  return sharp(m, { raw: { width, height, channels: 1 } }).png().toBuffer();
}

/**
 * The tight mask for pasting drawn eyes back (eyeMask with `paste`), without the columns of hair just beside an eye
 * (no skin above and below it there): hair stays the source, so no smudge appears in a strand next to the eye.
 */
export async function pasteMask(flatPng: Buffer, eyes: Eye[]): Promise<Buffer> {
  const p = await pixels(flatPng);
  const m = await sharp(await eyeMask(p.w, p.h, eyes, true)).extractChannel(0).raw().toBuffer();
  for (const e of eyes) {
    const clampY = (y: number) => Math.max(0, Math.min(p.h - 1, y));
    for (let x = Math.max(0, e.left - 8); x <= Math.min(p.w - 1, e.right + 8); x++) {
      if (x >= e.left && x <= e.right) continue;
      if (isSkin(...px(p, x, clampY(e.top - 3))) || isSkin(...px(p, x, clampY(e.bottom + 3)))) continue;
      for (let y = Math.max(0, e.top - 10); y <= Math.min(p.h - 1, e.bottom + 10); y++) m[y * p.w + x] = 0;
    }
  }
  return sharp(m, { raw: { width: p.w, height: p.h, channels: 1 } }).png().toBuffer();
}

/** What the check found, per eye and in all. */
export interface BlinkCheck { ok: boolean; reasons: string[] }

/** The upper lash line of an eye in an image: its ink colour and its thickness (median of the top ink run per column). */
function lashLine(p: Pixels, e: Eye): { color: [number, number, number]; thickness: number; columns: number } {
  const runs: number[] = [];
  let r = 0, g = 0, b = 0, n = 0;
  for (let x = e.left; x <= e.right; x++) {
    let y = e.top;
    while (y <= e.bottom && luma(...px(p, x, y)) >= INK) y++;
    if (y > e.bottom) continue;
    let len = 0;
    while (y <= e.bottom && luma(...px(p, x, y)) < INK) {
      const c = px(p, x, y);
      r += c[0]; g += c[1]; b += c[2]; n++; len++; y++;
    }
    runs.push(len);
  }
  runs.sort((a, c) => a - c);
  return { color: n ? [r / n, g / n, b / n] : [0, 0, 0], thickness: runs.length ? runs[runs.length >> 1] : 0, columns: runs.length };
}

/** The median skin colour just around an eye's box. */
function skinAround(p: Pixels, e: Eye): [number, number, number] {
  const ring: [number, number, number][] = [];
  for (let y = e.top - 4; y <= e.bottom + 6; y++)
    for (let x = e.left - 6; x <= e.right + 6; x++) {
      if (y < 0 || x < 0 || y >= p.h || x >= p.w || (y >= e.top && y <= e.bottom && x >= e.left && x <= e.right)) continue;
      const c = px(p, x, y);
      if (isSkin(...c)) ring.push(c);
    }
  const med = (i: number) => { const v = ring.map((c) => c[i]).sort((a, b) => a - b); return v.length ? v[v.length >> 1] : 240; };
  return [med(0), med(1), med(2)];
}

/** How far a colour is from the line between two colours (a blend of skin and ink lies on it). */
function distToSegment(c: readonly number[], a: readonly number[], b: readonly number[]): number {
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const len = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2 || 1;
  const t = Math.max(0, Math.min(1, (ab[0] * ac[0] + ab[1] * ac[1] + ab[2] * ac[2]) / len));
  return Math.hypot(ac[0] - ab[0] * t, ac[1] - ab[1] * t, ac[2] - ab[2] * t);
}

function px(p: Pixels, x: number, y: number): [number, number, number] {
  const k = (y * p.w + x) * 3;
  return [p.data[k], p.data[k + 1], p.data[k + 2]];
}

/**
 * Iris colour in an eye's box: what an open eye shows and a shut one does not. (Eye whites are left out: white hair and
 * tears look the same.)
 */
function irisPixels(p: Pixels, e: Eye): number {
  let n = 0;
  for (let y = e.top; y <= e.bottom; y++)
    for (let x = e.left; x <= e.right; x++) {
      const [r, g, b] = px(p, x, y);
      if (!isSkin(r, g, b) && chroma(r, g, b) > 45 && luma(r, g, b) < 200 && luma(r, g, b) >= INK * 0.6) n++;
    }
  return n;
}

/**
 * Checks a blink against its source. Outside the mask nothing may differ. Inside, each eye must be shut: almost no
 * eye white or iris left, one ink line across most of the eye (no second, ghost line), as thick and in the same colour
 * as the source's upper lash line.
 */
export async function checkBlink(sourcePng: Buffer, blinkPng: Buffer, maskPng: Buffer, eyes: Eye[]): Promise<BlinkCheck> {
  const src = await pixels(sourcePng), out = await pixels(blinkPng);
  const m = await sharp(maskPng).resize(src.w, src.h).greyscale().extractChannel(0).raw().toBuffer();
  const reasons: string[] = [];
  let changed = 0;
  for (let k = 0; k < m.length; k++)
    if (m[k] === 0 && (src.data[k * 3] !== out.data[k * 3] || src.data[k * 3 + 1] !== out.data[k * 3 + 1] || src.data[k * 3 + 2] !== out.data[k * 3 + 2])) changed++;
  if (changed) reasons.push(`${changed} pixels outside the eye mask changed`);
  // Skin in the mask stays skin, in its own colour: no eye shadow, no new shapes (an ear, a strand of hair).
  let skinPx = 0, lost = 0, diff = 0;
  for (let k = 0; k < m.length; k++) {
    if (!m[k]) continue;
    const s = [src.data[k * 3], src.data[k * 3 + 1], src.data[k * 3 + 2]] as const;
    if (!isSkin(...s)) continue;
    const o = [out.data[k * 3], out.data[k * 3 + 1], out.data[k * 3 + 2]] as const;
    skinPx++;
    if (!isSkin(...o)) { if (luma(...o) >= INK) lost++; continue; } // a dark lash line may cross former skin
    diff += Math.abs(s[0] - o[0]) + Math.abs(s[1] - o[1]) + Math.abs(s[2] - o[2]);
  }
  if (skinPx && lost > skinPx * 0.06) reasons.push(`skin around the eyes became something else (${Math.round((lost / skinPx) * 100)}%)`);
  // Above the eyes (in the mask, over an eye's columns) the lines stay: a brow or a lid crease must not fade away.
  // (Beside an eye its lash tips may go: a shut eye has none.)
  const inBox = (k: number) => {
    const x = k % src.w, y = (k - x) / src.w;
    return !eyes.some((e) => x >= e.left - 4 && x <= e.right + 4 && y < (e.colTop?.[Math.min(e.right, Math.max(e.left, x)) - e.left] ?? e.top) - 3);
  };
  let lines = 0, faded = 0;
  for (let k = 0; k < m.length; k++) {
    if (m[k] < 128 || inBox(k)) continue;
    const ls = luma(src.data[k * 3], src.data[k * 3 + 1], src.data[k * 3 + 2]);
    if (ls >= INK) continue;
    lines++;
    if (luma(out.data[k * 3], out.data[k * 3 + 1], out.data[k * 3 + 2]) > ls + 80) faded++;
  }
  if (lines > 20 && faded > lines * 0.25) reasons.push(`lines around the eyes faded (${faded} of ${lines} dark pixels: a brow or crease)`);
  if (skinPx && diff / skinPx > 40) reasons.push(`skin colour around the eyes changed (average ${Math.round(diff / skinPx)})`);
  if (!eyes.length) reasons.push('no eyes found');
  eyes.forEach((e, i) => {
    const name = i === 0 ? 'left eye' : 'right eye';
    const before = irisPixels(src, e), after = irisPixels(out, e);
    if (after > Math.max(30, before * 0.15)) reasons.push(`${name} still open (${after} iris pixels, source ${before})`);
    const a = lashLine(src, e), b = lashLine(out, e);
    const width = e.right - e.left + 1;
    if (b.columns < width * 0.45) reasons.push(`${name}: no lash line across the eye (${b.columns} of ${width} columns)`);
    else {
      if (a.thickness && (b.thickness > Math.max(a.thickness * 2, a.thickness + 4) || b.thickness < a.thickness * 0.3))
        reasons.push(`${name}: lash line ${b.thickness}px thick, source ${a.thickness}px`);
      const dist = Math.hypot(a.color[0] - b.color[0], a.color[1] - b.color[1], a.color[2] - b.color[2]);
      if (dist > 35) reasons.push(`${name}: lash line colour differs from the source (distance ${Math.round(dist)})`);
    }
    // Only skin, the lash ink, or the soft edge between them: no eye shadow, no red or purple, no new shapes.
    const skin = skinAround(src, e), ink = a.columns ? a.color : [30, 25, 30];
    let foreign = 0, all = 0;
    for (let y = e.top; y <= e.bottom; y++)
      for (let x = e.left; x <= e.right; x++) {
        const c = px(out, x, y);
        all++;
        if (distToSegment(c, skin, ink) > 40) foreign++;
      }
    if (all && foreign > all * 0.06) reasons.push(`${name}: colours that are neither skin nor lash (${Math.round((foreign / all) * 100)}%: eye shadow, blush or a new shape)`);
    // Blots: a dark run much taller than the source's lash line is a smudge, not a shut lid.
    let blots = 0;
    for (let x = e.left; x <= e.right; x++) {
      let run = 0, longest = 0;
      for (let y = e.top; y <= e.bottom; y++) { run = luma(...px(out, x, y)) < INK ? run + 1 : 0; longest = Math.max(longest, run); }
      if (longest > Math.max(a.thickness * 1.8, a.thickness + 5)) blots++;
    }
    if (blots > 2) reasons.push(`${name}: a dark blot (${blots} columns)`);
    // Ghost lines: columns with more than two separate dark lines in the eye's box.
    let ghost = 0, cols = 0;
    for (let x = e.left; x <= e.right; x++) {
      let runs = 0, inRun = false;
      for (let y = e.top; y <= e.bottom; y++) {
        const dark = luma(...px(out, x, y)) < 150;
        if (dark && !inRun) runs++;
        inRun = dark;
      }
      if (runs) cols++;
      if (runs > 2) ghost++;
    }
    if (cols && ghost > cols * 0.25) reasons.push(`${name}: extra lines (${ghost} of ${cols} columns)`);
  });
  return { ok: reasons.length === 0, reasons };
}

/**
 * Shut eyes without AI. Each eye's box (one pixel wider, lash tips included) is filled with skin that flows in smoothly
 * from the skin around it (the shading and blush continue), and a closed lid is drawn over it: the eye's own lash ink,
 * squeezed into a thin line a little below the middle, curved like a shut anime eye, thinner at the corners.
 * Columns of hair beside the eye are left alone. Returns the whole image (flat, no alpha).
 */
export async function squashBlink(flatPng: Buffer, eyes: Eye[]): Promise<Buffer> {
  const p = await pixels(flatPng);
  const out = Buffer.from(p.data);
  for (const e of eyes) {
    const bw = e.right - e.left + 1, bh = e.bottom - e.top + 1;
    const skin = skinAround(p, e);
    const lash = lashLine(p, e);
    const ink = lash.columns ? lash.color : [40, 30, 35];
    const thick = Math.max(2, Math.min(bh * 0.2, (lash.thickness || 3) * 0.9));
    const clampY = (y: number) => Math.max(0, Math.min(p.h - 1, y));
    const hairCol = (x: number) => !isSkin(...px(p, x, clampY(e.top - 3))) && !isSkin(...px(p, x, clampY(e.bottom + 3)));
    // The area to fill: the box and one pixel around it, from each column's own top (its lash tips).
    const x0 = Math.max(0, e.left - 1), x1 = Math.min(p.w - 1, e.right + 1), y0 = Math.max(0, Math.min(e.top, ...(e.colTop ?? [e.top])) - 1), y1 = Math.min(p.h - 1, e.bottom + 1);
    const W = x1 - x0 + 1, H = y1 - y0 + 1;
    const inside = new Uint8Array(W * H);
    for (let x = x0; x <= x1; x++) {
      if (hairCol(x)) continue;
      const ct = (e.colTop?.[Math.min(e.right, Math.max(e.left, x)) - e.left] ?? e.top) - 1;
      for (let y = Math.max(y0, ct); y <= y1; y++) inside[(y - y0) * W + (x - x0)] = 1;
    }
    // Fill by diffusion: every inside pixel becomes the average of its four neighbours, many times over.
    const val = new Float32Array(W * H * 3);
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const i = (y - y0) * W + (x - x0);
        const c = inside[i] ? skin : px(p, x, y);
        val.set(c, i * 3);
      }
    // Only skin flows in: a neighbour outside the area counts when it is skin near the face's own colour (hair, a brow,
    // a tear or the white of an eye corner beside the box do not).
    const isFaceSkin = (c: [number, number, number]) => isSkin(...c) && Math.hypot(c[0] - skin[0], c[1] - skin[1], c[2] - skin[2]) < 40;
    const usable = new Uint8Array(W * H);
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const i = (y - y0) * W + (x - x0);
        usable[i] = inside[i] || isFaceSkin(px(p, x, y)) ? 1 : 0;
      }
    const ok = (x: number, y: number) =>
      x >= 0 && y >= 0 && x < p.w && y < p.h && (x < x0 || x > x1 || y < y0 || y > y1 ? isFaceSkin(px(p, x, y)) : usable[(y - y0) * W + (x - x0)] === 1);
    const at = (x: number, y: number, ch: number) =>
      x < x0 || x > x1 || y < y0 || y > y1 ? p.data[(y * p.w + x) * 3 + ch] : val[((y - y0) * W + (x - x0)) * 3 + ch];
    for (let it = 0; it < 400; it++)
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const i = (y - y0) * W + (x - x0);
          if (!inside[i]) continue;
          const nb = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]].filter(([nx, ny]) => ok(nx, ny));
          if (!nb.length) continue;
          for (let ch = 0; ch < 3; ch++) val[i * 3 + ch] = nb.reduce((sum, [nx, ny]) => sum + at(nx, ny, ch), 0) / nb.length;
        }
    // Ink weight per column: how much lash (dark, not coloured, not white) the open eye has there.
    const weight = (c: [number, number, number]) => {
      const l = luma(...c);
      if (isSkin(...c) || (chroma(...c) > 45 && l > INK) || l > 200) return 0;
      return Math.max(0, Math.min(1, (luma(...skin) - l) / Math.max(1, luma(...skin) - luma(ink[0], ink[1], ink[2]))));
    };
    const lineY = e.top + bh * 0.58; // a shut lid sits a little below the middle of an open anime eye
    for (let x = x0; x <= x1; x++) {
      let w = 0;
      if (x >= e.left && x <= e.right && !hairCol(x)) for (let y = e.top; y <= e.bottom; y++) w = Math.max(w, weight(px(p, x, y)));
      const u = Math.max(-1, Math.min(1, (x - (e.left + e.right) / 2) / (bw / 2))); // -1 … 1 across the eye
      const cy = lineY + bh * 0.1 * (1 - u * u); // curved downwards in the middle
      const half = (thick / 2) * (0.55 + 0.45 * (1 - u * u)); // thinner at the corners
      for (let y = y0; y <= y1; y++) {
        const i = (y - y0) * W + (x - x0);
        if (!inside[i]) continue;
        const k = (y * p.w + x) * 3;
        const a = w * Math.max(0, Math.min(1, half + 0.5 - Math.abs(y - cy)));
        for (let ch = 0; ch < 3; ch++) out[k + ch] = Math.round(val[i * 3 + ch] * (1 - a) + ink[ch] * a);
      }
    }
  }
  return sharp(out, { raw: { width: p.w, height: p.h, channels: 3 } }).png().toBuffer();
}
