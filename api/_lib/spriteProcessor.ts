import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import type {
  GeneratedSpriteAsset,
  SheetProcessingMetrics,
  SpriteSheetKind,
} from './types.js';

export const TARGET_FRAME_WIDTH = 220;
export const TARGET_FRAME_HEIGHT = 180;
export const TARGET_BOTTOM_Y = 176;
export const MIN_SPRITE_FILL_WIDTH = 160;
export const MAX_SPRITE_FILL_WIDTH = 196;
export const MAX_SPRITE_FILL_HEIGHT = 158;

export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8Array;
}

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface BoundingBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

export type ChromaMode = 'green' | 'magenta' | 'generic';

export interface DetectedBackground {
  color: RgbColor;
  mode: ChromaMode;
  hex: string;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function rgbToHex(c: RgbColor): string {
  const toHex = (n: number) => clampByte(n).toString(16).padStart(2, '0').toUpperCase();
  return `#${toHex(c.r)}${toHex(c.g)}${toHex(c.b)}`;
}

/**
 * Decodes PNG or JPEG binary buffer into raw RGBA Uint8Array.
 * Pure JS (pngjs + jpeg-js), safe for Vercel Node.js ESM without native binaries.
 */
export function decodeImageRgba(buffer: Buffer): RgbaImage {
  if (buffer.length < 8) {
    throw new Error('Imagem inválida ou vazia para recorte de sprites.');
  }
  const isPng =
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  if (isPng) {
    const decoded = PNG.sync.read(buffer);
    return {
      width: decoded.width,
      height: decoded.height,
      data: new Uint8Array(decoded.data),
    };
  }
  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8;
  if (isJpeg) {
    const decoded = jpeg.decode(buffer, { useTArray: true, formatAsRGBA: true });
    return {
      width: decoded.width,
      height: decoded.height,
      data: new Uint8Array(decoded.data),
    };
  }
  throw new Error('Formato de imagem não suportado pelo recortador (esperado PNG ou JPEG).');
}

export function encodeRgbaToPngBuffer(img: RgbaImage): Buffer {
  const png = new PNG({ width: img.width, height: img.height });
  png.data = Buffer.from(img.data);
  return PNG.sync.write(png);
}

/**
 * Samples the 4 outer border edges of a cell to identify the exact solid chroma key background.
 */
export function detectCellBackground(img: RgbaImage): DetectedBackground {
  const { width, height, data } = img;
  const samples: RgbColor[] = [];

  const pushSample = (x: number, y: number) => {
    const idx = (y * width + x) << 2;
    if (data[idx + 3] < 30) return;
    samples.push({ r: data[idx], g: data[idx + 1], b: data[idx + 2] });
  };

  const stepX = Math.max(1, Math.floor(width / 24));
  const stepY = Math.max(1, Math.floor(height / 24));
  for (let x = 0; x < width; x += stepX) {
    pushSample(x, 0);
    pushSample(x, height - 1);
  }
  for (let y = 0; y < height; y += stepY) {
    pushSample(0, y);
    pushSample(width - 1, y);
  }

  if (samples.length === 0) {
    return { color: { r: 0, g: 255, b: 0 }, mode: 'green', hex: '#00FF00' };
  }

  // Use quantized histogram bucket to find the dominant border color (robust against stray edge touches)
  const buckets = new Map<string, { count: number; rSum: number; gSum: number; bSum: number }>();
  for (const s of samples) {
    const key = `${s.r >> 4},${s.g >> 4},${s.b >> 4}`;
    const entry = buckets.get(key) || { count: 0, rSum: 0, gSum: 0, bSum: 0 };
    entry.count++;
    entry.rSum += s.r;
    entry.gSum += s.g;
    entry.bSum += s.b;
    buckets.set(key, entry);
  }

  let best = { count: -1, rSum: 0, gSum: 255, bSum: 0 };
  for (const entry of buckets.values()) {
    if (entry.count > best.count) best = entry;
  }

  const color: RgbColor = {
    r: Math.round(best.rSum / Math.max(1, best.count)),
    g: Math.round(best.gSum / Math.max(1, best.count)),
    b: Math.round(best.bSum / Math.max(1, best.count)),
  };

  let mode: ChromaMode = 'generic';
  if (color.g >= 150 && color.g - Math.max(color.r, color.b) >= 45) {
    mode = 'green';
  } else if (color.r >= 150 && color.b >= 150 && Math.min(color.r, color.b) - color.g >= 45) {
    mode = 'magenta';
  }

  return { color, mode, hex: rgbToHex(color) };
}

function isBackgroundMatch(
  r: number,
  g: number,
  b: number,
  a: number,
  bg: DetectedBackground,
  strict: boolean
): boolean {
  if (a < 24) return true;

  const dr = Math.abs(r - bg.color.r);
  const dg = Math.abs(g - bg.color.g);
  const db = Math.abs(b - bg.color.b);
  const maxDiff = Math.max(dr, dg, db);
  const euclidSq = dr * dr + dg * dg + db * db;

  if (bg.mode === 'green') {
    const greenExcess = g - Math.max(r, b);
    if (strict) {
      return (g >= 145 && greenExcess >= 58) || (maxDiff <= 36 && greenExcess >= 35);
    }
    return (g >= 120 && greenExcess >= 38) || maxDiff <= 48 || euclidSq <= 4200;
  }

  if (bg.mode === 'magenta') {
    const magentaExcess = Math.min(r, b) - g;
    if (strict) {
      return (r >= 145 && b >= 145 && magentaExcess >= 58) || (maxDiff <= 36 && magentaExcess >= 35);
    }
    return (r >= 120 && b >= 120 && magentaExcess >= 38) || maxDiff <= 48 || euclidSq <= 4200;
  }

  if (strict) {
    return maxDiff <= 28 && euclidSq <= 1600;
  }
  return maxDiff <= 42 || euclidSq <= 3200;
}

/**
 * 1. Flood-fill from all 4 borders of the cell to remove exterior background.
 * 2. Connected-component scan to remove isolated interior background pockets
 *    (such as triangles between crossed legs during walk/run animations).
 */
export function removeChromaBackgroundAndPockets(
  img: RgbaImage,
  bg: DetectedBackground
): Uint8Array {
  const { width, height, data } = img;
  const total = width * height;
  const out = new Uint8Array(data);
  const removed = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const trySeed = (x: number, y: number) => {
    const p = y * width + x;
    if (removed[p]) return;
    const idx = p << 2;
    if (isBackgroundMatch(out[idx], out[idx + 1], out[idx + 2], out[idx + 3], bg, false)) {
      removed[p] = 1;
      queue[tail++] = p;
    }
  };

  for (let x = 0; x < width; x++) {
    trySeed(x, 0);
    trySeed(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    trySeed(0, y);
    trySeed(width - 1, y);
  }

  while (head < tail) {
    const p = queue[head++];
    const x = p % width;
    const y = (p - x) / width;

    if (x > 0) trySeed(x - 1, y);
    if (x + 1 < width) trySeed(x + 1, y);
    if (y > 0) trySeed(x, y - 1);
    if (y + 1 < height) trySeed(x, y + 1);
  }

  // Interior isolated background pockets (e.g., between crossed legs or curled tail)
  const pocketVisited = new Uint8Array(total);
  const pocketQueue = new Int32Array(total);
  const componentPixels = new Int32Array(total);

  for (let p = 0; p < total; p++) {
    if (removed[p] || pocketVisited[p]) continue;
    const idx = p << 2;
    if (!isBackgroundMatch(out[idx], out[idx + 1], out[idx + 2], out[idx + 3], bg, true)) {
      continue;
    }

    let pHead = 0;
    let pTail = 0;
    let compLen = 0;
    pocketVisited[p] = 1;
    pocketQueue[pTail++] = p;

    while (pHead < pTail) {
      const cur = pocketQueue[pHead++];
      componentPixels[compLen++] = cur;
      const cx = cur % width;
      const cy = (cur - cx) / width;

      const neighbors = [
        cx > 0 ? cur - 1 : -1,
        cx + 1 < width ? cur + 1 : -1,
        cy > 0 ? cur - width : -1,
        cy + 1 < height ? cur + width : -1,
      ];
      for (const n of neighbors) {
        if (n < 0 || removed[n] || pocketVisited[n]) continue;
        const nIdx = n << 2;
        if (isBackgroundMatch(out[nIdx], out[nIdx + 1], out[nIdx + 2], out[nIdx + 3], bg, true)) {
          pocketVisited[n] = 1;
          pocketQueue[pTail++] = n;
        }
      }
    }

    // Remove isolated chroma pockets (>= 4px, or any pure chroma pocket >= 2px for green/magenta)
    const minPocket = bg.mode === 'generic' ? 8 : 2;
    if (compLen >= minPocket) {
      for (let i = 0; i < compLen; i++) {
        removed[componentPixels[i]] = 1;
      }
    }
  }

  // Zero out removed pixels (premultiplied clean alpha)
  for (let p = 0; p < total; p++) {
    if (removed[p]) {
      const idx = p << 2;
      out[idx] = 0;
      out[idx + 1] = 0;
      out[idx + 2] = 0;
      out[idx + 3] = 0;
    }
  }

  return out;
}

/**
 * 1-pixel anti-halo cleanup around the exterior contour + chroma despill + strict RGBA(0,0,0,0) zeroing.
 * Eliminates white/gray/green compression fringes that show up as white dots on black Windows wallpapers.
 */
export function applyAntiHaloAndCleanAlpha(
  rgba: Uint8Array,
  width: number,
  height: number,
  bg: DetectedBackground
): Uint8Array {
  const out = new Uint8Array(rgba);
  const total = width * height;

  // Pass 1: Binarize weak semi-transparent pixels and zero RGB on alpha === 0
  for (let p = 0; p < total; p++) {
    const idx = p << 2;
    if (out[idx + 3] < 210) {
      out[idx] = 0;
      out[idx + 1] = 0;
      out[idx + 2] = 0;
      out[idx + 3] = 0;
    }
  }

  // Pass 2: Detect 1-pixel exterior contour ring (opaque pixels adjacent to transparent)
  const toErase = new Uint8Array(total);
  const isBorderRing = new Uint8Array(total);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const idx = p << 2;
      if (out[idx + 3] === 0) continue;

      let touchesTransparent = false;
      for (let dy = -1; dy <= 1 && !touchesTransparent; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) {
          touchesTransparent = true;
          break;
        }
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          if (nx < 0 || nx >= width || out[((ny * width + nx) << 2) + 3] === 0) {
            touchesTransparent = true;
            break;
          }
        }
      }

      if (!touchesTransparent) continue;
      isBorderRing[p] = 1;

      const r = out[idx];
      const g = out[idx + 1];
      const b = out[idx + 2];
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const sat = maxC - minC;
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;

      // Remove chroma-contaminated 1px fringe pixels
      if (bg.mode === 'green' && g - Math.max(r, b) >= 16) {
        toErase[p] = 1;
        continue;
      }
      if (bg.mode === 'magenta' && Math.min(r, b) - g >= 16) {
        toErase[p] = 1;
        continue;
      }

      // Remove bright/washed-out compression halo pixels on exterior rim (prevents white dots on black wallpaper)
      if (lum > 180 && sat < 36) {
        toErase[p] = 1;
      }
    }
  }

  for (let p = 0; p < total; p++) {
    if (toErase[p]) {
      const idx = p << 2;
      out[idx] = 0;
      out[idx + 1] = 0;
      out[idx + 2] = 0;
      out[idx + 3] = 0;
    }
  }

  // Pass 3: Chroma despill on the newly exposed 1px outer outline so dark outlines stay crisp & neutral
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const idx = p << 2;
      if (out[idx + 3] === 0) {
        out[idx] = 0;
        out[idx + 1] = 0;
        out[idx + 2] = 0;
        continue;
      }

      let nearTransparent = isBorderRing[p] === 1;
      if (!nearTransparent) {
        const up = y > 0 && out[(((y - 1) * width + x) << 2) + 3] === 0;
        const dn = y + 1 < height && out[(((y + 1) * width + x) << 2) + 3] === 0;
        const lt = x > 0 && out[((y * width + (x - 1)) << 2) + 3] === 0;
        const rt = x + 1 < width && out[((y * width + (x + 1)) << 2) + 3] === 0;
        nearTransparent = up || dn || lt || rt;
      }

      if (nearTransparent) {
        const r = out[idx];
        const g = out[idx + 1];
        const b = out[idx + 2];
        if (bg.mode === 'green' && g > Math.max(r, b)) {
          out[idx + 1] = Math.max(r, b);
        } else if (bg.mode === 'magenta' && Math.min(r, b) > g) {
          const cap = Math.round((Math.max(r, b) + g) / 2);
          out[idx] = Math.min(r, cap);
          out[idx + 2] = Math.min(b, cap);
        }
      }
      out[idx + 3] = 255;
    }
  }

  return out;
}

/**
 * Removes tiny disconnected noise speckles (stray compression dots or neighbor bleed) from a cell.
 */
export function removeStraySpeckles(
  rgba: Uint8Array,
  width: number,
  height: number,
  minComponentPixels = 16
): Uint8Array {
  const out = new Uint8Array(rgba);
  const total = width * height;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  const compPixels = new Int32Array(total);

  let largestSize = 0;
  const components: Array<{ pixels: Int32Array; size: number }> = [];

  for (let p = 0; p < total; p++) {
    if (visited[p] || out[(p << 2) + 3] === 0) continue;

    let head = 0;
    let tail = 0;
    let len = 0;
    visited[p] = 1;
    queue[tail++] = p;

    while (head < tail) {
      const cur = queue[head++];
      compPixels[len++] = cur;
      const cx = cur % width;
      const cy = (cur - cx) / width;

      for (let dy = -1; dy <= 1; dy++) {
        const ny = cy + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = cx + dx;
          if (nx < 0 || nx >= width) continue;
          const n = ny * width + nx;
          if (!visited[n] && out[(n << 2) + 3] > 0) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
      }
    }

    if (len > largestSize) largestSize = len;
    components.push({ pixels: compPixels.slice(0, len), size: len });
  }

  // Keep the main sprite body and meaningful nearby details; discard stray dust specks
  const threshold = Math.max(minComponentPixels, Math.floor(largestSize * 0.008));
  for (const comp of components) {
    if (comp.size < threshold && comp.size < largestSize) {
      for (let i = 0; i < comp.size; i++) {
        const idx = comp.pixels[i] << 2;
        out[idx] = 0;
        out[idx + 1] = 0;
        out[idx + 2] = 0;
        out[idx + 3] = 0;
      }
    }
  }

  return out;
}

export function extractOpaqueBoundingBox(
  rgba: Uint8Array,
  width: number,
  height: number
): BoundingBox | null {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (rgba[((y * width + x) << 2) + 3] > 0) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) return null;
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
  };
}

/**
 * Resizes the tight opaque sprite with crisp nearest-neighbor pixel preservation (preserving aspect ratio!)
 * and anchors it horizontally centered at the exact same floor baseline (bottomY) inside a 220x180 transparent canvas.
 * Guarantees RGBA(0,0,0,0) on every transparent pixel.
 */
export function alignAndScaleFrame(params: {
  rgba: Uint8Array;
  srcWidth: number;
  srcHeight: number;
  bbox: BoundingBox | null;
  scale: number;
  targetWidth?: number;
  targetHeight?: number;
  bottomY?: number;
}): RgbaImage {
  const targetWidth = params.targetWidth ?? TARGET_FRAME_WIDTH;
  const targetHeight = params.targetHeight ?? TARGET_FRAME_HEIGHT;
  const bottomY = params.bottomY ?? TARGET_BOTTOM_Y;

  const canvas = new Uint8Array(targetWidth * targetHeight * 4); // already all zeros RGBA(0,0,0,0)
  const { bbox } = params;
  if (!bbox) {
    return { width: targetWidth, height: targetHeight, data: canvas };
  }

  // Clamp scale ONLY if an unusually tall/wide pose would clip outside the target frame
  const maxSafeScale = Math.min(
    (targetWidth - 12) / bbox.width,
    (bottomY - 6) / bbox.height
  );
  const finalScale = Math.min(params.scale, maxSafeScale);

  const dstW = Math.max(1, Math.round(bbox.width * finalScale));
  const dstH = Math.max(1, Math.round(bbox.height * finalScale));

  const offsetX = Math.round((targetWidth - dstW) / 2);
  const offsetY = Math.max(2, bottomY - dstH);

  for (let dy = 0; dy < dstH; dy++) {
    const outY = offsetY + dy;
    if (outY < 0 || outY >= targetHeight) continue;
    const srcY = Math.min(
      bbox.maxY,
      bbox.minY + Math.floor((dy / dstH) * bbox.height)
    );

    for (let dx = 0; dx < dstW; dx++) {
      const outX = offsetX + dx;
      if (outX < 0 || outX >= targetWidth) continue;
      const srcX = Math.min(
        bbox.maxX,
        bbox.minX + Math.floor((dx / dstW) * bbox.width)
      );

      const srcIdx = (srcY * params.srcWidth + srcX) << 2;
      const a = params.rgba[srcIdx + 3];
      if (a > 0) {
        const dstIdx = (outY * targetWidth + outX) << 2;
        canvas[dstIdx] = params.rgba[srcIdx];
        canvas[dstIdx + 1] = params.rgba[srcIdx + 1];
        canvas[dstIdx + 2] = params.rgba[srcIdx + 2];
        canvas[dstIdx + 3] = 255;
      }
    }
  }

  return { width: targetWidth, height: targetHeight, data: canvas };
}

function cropCell(
  sheet: RgbaImage,
  x0: number,
  y0: number,
  w: number,
  h: number
): RgbaImage {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const sy = y0 + y;
    const srcRowStart = (sy * sheet.width + x0) << 2;
    const dstRowStart = (y * w) << 2;
    data.set(sheet.data.subarray(srcRowStart, srcRowStart + (w << 2)), dstRowStart);
  }
  return { width: w, height: h, data };
}

function computeUniformScale(
  boxes: Array<BoundingBox | null>,
  targetWidth: number,
  bottomY: number
): number {
  const valid = boxes.filter((b): b is BoundingBox => b !== null && b.width > 8 && b.height > 8);
  if (valid.length === 0) return 1;

  // Use the 75th-percentile bounding box so sleeping/crouching poses don't shrink or bloat standing poses
  const sortedHeights = valid.map((b) => b.height).sort((a, b) => a - b);
  const sortedWidths = valid.map((b) => b.width).sort((a, b) => a - b);
  const p75Idx = Math.min(valid.length - 1, Math.floor(valid.length * 0.75));
  const refH = sortedHeights[p75Idx];
  const refW = sortedWidths[p75Idx];

  const desiredH = Math.min(MAX_SPRITE_FILL_HEIGHT, bottomY - 18);
  const desiredW = Math.min(MAX_SPRITE_FILL_WIDTH, targetWidth - 24);
  return Math.min(desiredW / refW, desiredH / refH);
}

/**
 * Slices a generated sprite sheet into individual high-definition 220x180px transparent PNGs:
 * - Flood-fill exterior chroma removal + isolated interior pocket removal
 * - 1px exterior anti-halo cleanup & green/magenta despill
 * - Premultiplied clean alpha RGBA(0,0,0,0) on all transparent pixels
 * - Uniform scale & bottom-baseline alignment (bottom_y = 176) across all poses
 */
export function sliceAndProcessSpriteSheet(params: {
  imageBuffer: Buffer;
  poseNames: string[];
  cols: number;
  rows: number;
  sheet: SpriteSheetKind;
  referenceScale?: number;
  targetWidth?: number;
  targetHeight?: number;
  bottomY?: number;
}): {
  sprites: GeneratedSpriteAsset[];
  metrics: SheetProcessingMetrics;
} {
  const targetWidth = params.targetWidth ?? TARGET_FRAME_WIDTH;
  const targetHeight = params.targetHeight ?? TARGET_FRAME_HEIGHT;
  const bottomY = params.bottomY ?? TARGET_BOTTOM_Y;

  const fullSheet = decodeImageRgba(params.imageBuffer);
  const sheetBg = detectCellBackground(fullSheet);

  const cellW = Math.floor(fullSheet.width / params.cols);
  const cellH = Math.floor(fullSheet.height / params.rows);

  const cleanedCells: Array<{
    name: string;
    rgba: Uint8Array;
    width: number;
    height: number;
    bbox: BoundingBox | null;
  }> = [];

  for (let i = 0; i < params.poseNames.length; i++) {
    const col = i % params.cols;
    const row = Math.floor(i / params.cols);
    if (row >= params.rows) break;

    const x0 = col * cellW;
    const y0 = row * cellH;
    const rawCell = cropCell(fullSheet, x0, y0, cellW, cellH);
    const cellBg = sheetBg.mode !== 'generic' ? sheetBg : detectCellBackground(rawCell);

    const noBg = removeChromaBackgroundAndPockets(rawCell, cellBg);
    const antiHalo = applyAntiHaloAndCleanAlpha(noBg, cellW, cellH, cellBg);
    const clean = removeStraySpeckles(antiHalo, cellW, cellH);
    const bbox = extractOpaqueBoundingBox(clean, cellW, cellH);

    cleanedCells.push({
      name: params.poseNames[i],
      rgba: clean,
      width: cellW,
      height: cellH,
      bbox,
    });
  }

  const computedScale = computeUniformScale(
    cleanedCells.map((c) => c.bbox),
    targetWidth,
    bottomY
  );
  const appliedScale =
    typeof params.referenceScale === 'number' &&
    Number.isFinite(params.referenceScale) &&
    params.referenceScale > 0.05
      ? params.referenceScale
      : computedScale;

  const sprites: GeneratedSpriteAsset[] = cleanedCells.map((cell) => {
    const aligned = alignAndScaleFrame({
      rgba: cell.rgba,
      srcWidth: cell.width,
      srcHeight: cell.height,
      bbox: cell.bbox,
      scale: appliedScale,
      targetWidth,
      targetHeight,
      bottomY,
    });
    const pngBuffer = encodeRgbaToPngBuffer(aligned);
    return {
      name: cell.name,
      width: targetWidth,
      height: targetHeight,
      bottomY,
      sheet: params.sheet,
      dataUrl: `data:image/png;base64,${pngBuffer.toString('base64')}`,
    };
  });

  return {
    sprites,
    metrics: {
      frameWidth: targetWidth,
      frameHeight: targetHeight,
      bottomY,
      appliedScale: Number(appliedScale.toFixed(4)),
      spriteCount: sprites.length,
      detectedBgHex: sheetBg.hex,
    },
  };
}

/**
 * Generates a crisp 64x64 transparent PNG tray icon directly from a cleaned high-definition sprite PNG.
 */
export function createTrayIconFromPngBuffer(pngBuffer: Buffer): Buffer {
  const img = decodeImageRgba(pngBuffer);
  const bbox = extractOpaqueBoundingBox(img.data, img.width, img.height);
  const icon = alignAndScaleFrame({
    rgba: img.data,
    srcWidth: img.width,
    srcHeight: img.height,
    bbox,
    scale: bbox ? Math.min(56 / bbox.width, 56 / bbox.height) : 1,
    targetWidth: 64,
    targetHeight: 64,
    bottomY: 60,
  });
  return encodeRgbaToPngBuffer(icon);
}

/**
 * Downscales & JPEG-encodes the generated primary master sheet to a compact visual anchor
 * (~250-500 KB, max 1024px wide) so Sheet 2 requests stay safely below Vercel's payload limit
 * while preserving exact palette, markings, proportions, and art style.
 */
export function createCompactAnchorJpeg(imageBuffer: Buffer, maxWidth = 1024): {
  base64: string;
  mimeType: 'image/jpeg';
} {
  const src = decodeImageRgba(imageBuffer);
  const scale = src.width > maxWidth ? maxWidth / src.width : 1;
  const dstW = Math.max(1, Math.round(src.width * scale));
  const dstH = Math.max(1, Math.round(src.height * scale));
  const dst = new Uint8Array(dstW * dstH * 4);

  for (let y = 0; y < dstH; y++) {
    const sy = Math.min(src.height - 1, Math.floor((y / dstH) * src.height));
    for (let x = 0; x < dstW; x++) {
      const sx = Math.min(src.width - 1, Math.floor((x / dstW) * src.width));
      const si = (sy * src.width + sx) << 2;
      const di = (y * dstW + x) << 2;
      dst[di] = src.data[si];
      dst[di + 1] = src.data[si + 1];
      dst[di + 2] = src.data[si + 2];
      dst[di + 3] = 255;
    }
  }

  const encoded = jpeg.encode({ data: Buffer.from(dst), width: dstW, height: dstH }, 88);
  return {
    base64: Buffer.from(encoded.data).toString('base64'),
    mimeType: 'image/jpeg',
  };
}
