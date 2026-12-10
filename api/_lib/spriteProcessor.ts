import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import type {
  GeneratedSpriteAsset,
  LocomotionType,
  SheetProcessingMetrics,
  SpriteSheetKind,
} from './types.js';

export const TARGET_FRAME_WIDTH = 268;
export const TARGET_FRAME_HEIGHT = 198;
export const TARGET_BOTTOM_Y = TARGET_FRAME_HEIGHT - 2; // 196px (bottom_y = canvasHeight - 2)
export const MIN_SPRITE_FILL_WIDTH = 192;
export const MAX_SPRITE_FILL_WIDTH = 228;
export const MAX_SPRITE_FILL_HEIGHT = 172;
export const DEFAULT_ISLAND_DILATION_PX = 5;
export const MAX_ISLAND_CELL_MULTIPLIER = 1.45;
export const MIN_VALID_SPRITE_PIXELS = 22;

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

export interface DetectedIsland extends BoundingBox {
  id: number;
  fgPixels: number;
  bboxArea: number;
  centerX: number;
  centerY: number;
  memberIds: number[];
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function rgbToHex(c: RgbColor): string {
  const toHex = (n: number) => clampByte(n).toString(16).padStart(2, '0').toUpperCase();
  return `#${toHex(c.r)}${toHex(c.g)}${toHex(c.b)}`;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  let sum = 0;
  for (const v of values) sum += v;
  return sum / values.length;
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
 * Samples the 4 outer border edges & corners of an image to identify the dominant chroma key background.
 */
export function detectCellBackground(img: RgbaImage): DetectedBackground {
  const { width, height, data } = img;
  const samples: RgbColor[] = [];

  const pushSample = (x: number, y: number) => {
    if (x < 0 || x >= width || y < 0 || y >= height) return;
    const idx = (y * width + x) << 2;
    if (data[idx + 3] < 30) return;
    samples.push({ r: data[idx], g: data[idx + 1], b: data[idx + 2] });
  };

  // Sample past any thin outer border frame (offset = 4px on sheets > 16px) so a dark outer line never hides #00FF00
  const inset = width > 16 && height > 16 ? OUTER_BORDER_CLEAR_PX : 0;

  // Corners weighted heavily
  for (let d = inset; d < inset + 6; d++) {
    pushSample(d, d);
    pushSample(width - 1 - d, d);
    pushSample(d, height - 1 - d);
    pushSample(width - 1 - d, height - 1 - d);
  }

  const stepX = Math.max(1, Math.floor(width / 48));
  const stepY = Math.max(1, Math.floor(height / 48));
  for (let x = inset; x < width - inset; x += stepX) {
    pushSample(x, inset);
    pushSample(x, inset + 1);
    pushSample(x, height - 1 - inset);
    pushSample(x, height - 2 - inset);
  }
  for (let y = inset; y < height - inset; y += stepY) {
    pushSample(inset, y);
    pushSample(inset + 1, y);
    pushSample(width - 1 - inset, y);
    pushSample(width - 2 - inset, y);
  }

  if (samples.length === 0) {
    return { color: { r: 0, g: 255, b: 0 }, mode: 'green', hex: '#00FF00' };
  }

  // Quantized histogram bucket finds dominant border color (immune to stray sprite edge touches)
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
  if (color.g >= 145 && color.g - Math.max(color.r, color.b) >= 42) {
    mode = 'green';
  } else if (color.r >= 145 && color.b >= 145 && Math.min(color.r, color.b) - color.g >= 42) {
    mode = 'magenta';
  }

  return { color, mode, hex: rgbToHex(color) };
}

/**
 * Wing & light-neutral protection guard (Rule 2):
 * Crisp white, light gray, dark neutral shading (spread < 45), and pale sky-blue/cyan wing pixels
 * (B > G and non-magenta R <= G + 15) must NEVER be classified as chroma background or erased as pockets.
 */
export function isProtectedWingPixel(r: number, g: number, b: number): boolean {
  const maxC = r > g ? (r > b ? r : b) : g > b ? g : b;
  const minC = r < g ? (r < b ? r : b) : g < b ? g : b;
  const spread = maxC - minC;
  if (spread < 45) return true;
  if (b > g && r <= g + 15) return true;
  return false;
}

/**
 * Strict vivid chroma green predicate (Rule 2):
 * Only bright, saturated chroma green passes (G > 115 && G - max(R, B) > 42, spread >= 45).
 * Dark/black/charcoal/brown fur and white/light-gray/sky-blue wings are NEVER classified as background.
 */
export function isChromaGreen(r: number, g: number, b: number): boolean {
  if (isProtectedWingPixel(r, g, b)) return false;
  return g > 115 && g - Math.max(r, b) > 42;
}

/**
 * Even stricter predicate for closed interior green pockets (e.g. gaps between crossed legs):
 * Verified against the pocket's median RGB so dark/gray/brown/cream body shading and white/sky-blue wings are NEVER punched out.
 */
export function isInteriorChromaGreenPocket(medR: number, medG: number, medB: number): boolean {
  if (isProtectedWingPixel(medR, medG, medB)) return false;
  return medG > 125 && medG - Math.max(medR, medB) > 45;
}

/**
 * Strict vivid chroma magenta (#FF00FF) predicate (Rule 2):
 * Only bright, saturated pure magenta passes (R > 120 && B > 120 && min(R, B) - G > 45).
 * Dark/black/brown fur, pastel pink noses/ears/tongues, and crisp white or pale sky-blue wings are NEVER classified as background.
 */
export function isChromaMagenta(r: number, g: number, b: number): boolean {
  if (isProtectedWingPixel(r, g, b)) return false;
  return r > 120 && b > 120 && Math.min(r, b) - g > 45;
}

/**
 * Even stricter predicate for closed interior magenta pockets (e.g. gaps between crossed legs or wings):
 * Verified against the pocket's median RGB so pastel pink/purple accents, white/sky-blue wings, or dark fur are NEVER punched out.
 */
export function isInteriorChromaMagentaPocket(medR: number, medG: number, medB: number): boolean {
  if (isProtectedWingPixel(medR, medG, medB)) return false;
  return medR > 125 && medB > 125 && Math.min(medR, medB) - medG > 48;
}

function isBackgroundMatch(
  r: number,
  g: number,
  b: number,
  a: number,
  bg: DetectedBackground,
  strict: boolean,
  isNaturallyGreen = false
): boolean {
  if (a < 24) return true;

  const dr = Math.abs(r - bg.color.r);
  const dg = Math.abs(g - bg.color.g);
  const db = Math.abs(b - bg.color.b);
  const maxDiff = Math.max(dr, dg, db);
  const euclidSq = dr * dr + dg * dg + db * db;

  if (bg.mode === 'green') {
    if (strict) {
      if (isNaturallyGreen) {
        if (isProtectedWingPixel(r, g, b)) return false;
        return g >= 180 && g - Math.max(r, b) >= 85;
      }
      return isInteriorChromaGreenPocket(r, g, b);
    }
    return isChromaGreen(r, g, b);
  }

  if (bg.mode === 'magenta') {
    if (strict) {
      return isInteriorChromaMagentaPocket(r, g, b);
    }
    return isChromaMagenta(r, g, b);
  }

  if (strict) {
    return maxDiff <= 28 && euclidSq <= 1600;
  }
  return maxDiff <= 42 || euclidSq <= 3200;
}

export const OUTER_BORDER_CLEAR_PX = 4;
export const MEGA_ISLAND_MAX_RATIO = 0.45;

/**
 * Clears an outer border margin (default 4px) around the entire sheet (alpha = 0, fgMask = 0)
 * before island BFS so thin frame/border lines can never bridge all 12 sprites into one mega-island.
 */
export function clearOuterBorderMargin(
  rgba: Uint8Array | null,
  fgMask: Uint8Array | null,
  width: number,
  height: number,
  margin = OUTER_BORDER_CLEAR_PX
): void {
  const m = Math.max(0, Math.floor(margin));
  if (m === 0 || width <= m * 3 || height <= m * 3) return;

  for (let y = 0; y < height; y++) {
    const isBorderY = y < m || y >= height - m;
    const rowOff = y * width;
    if (isBorderY) {
      for (let x = 0; x < width; x++) {
        const p = rowOff + x;
        if (fgMask) fgMask[p] = 0;
        if (rgba) {
          const idx = p << 2;
          rgba[idx] = 0;
          rgba[idx + 1] = 0;
          rgba[idx + 2] = 0;
          rgba[idx + 3] = 0;
        }
      }
    } else {
      for (let x = 0; x < m; x++) {
        const pL = rowOff + x;
        const pR = rowOff + (width - 1 - x);
        if (fgMask) {
          fgMask[pL] = 0;
          fgMask[pR] = 0;
        }
        if (rgba) {
          const iL = pL << 2;
          rgba[iL] = 0;
          rgba[iL + 1] = 0;
          rgba[iL + 2] = 0;
          rgba[iL + 3] = 0;
          const iR = pR << 2;
          rgba[iR] = 0;
          rgba[iR + 1] = 0;
          rgba[iR + 2] = 0;
          rgba[iR + 3] = 0;
        }
      }
    }
  }
}

/**
 * Global exterior flood-fill on the ENTIRE sprite sheet starting from all 4 borders
 * (plus the inner 4px border perimeter after clearing outer frame artifacts).
 * Produces the cleaned RGBA array and a binary foreground mask (1 = pet pixel, 0 = background).
 */
export function removeGlobalSheetChroma(
  img: RgbaImage,
  bg: DetectedBackground,
  isNaturallyGreen = false
): { rgba: Uint8Array; fgMask: Uint8Array } {
  const { width, height, data } = img;
  const total = width * height;
  const rgba = new Uint8Array(data);
  const removed = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  // Clear outer 4px margin first so dark outer frame borders never trap exterior chroma or fuse sprites
  clearOuterBorderMargin(rgba, null, width, height, OUTER_BORDER_CLEAR_PX);

  const trySeed = (x: number, y: number) => {
    if (x < 0 || x >= width || y < 0 || y >= height) return;
    const p = y * width + x;
    if (removed[p]) return;
    const idx = p << 2;
    if (
      isBackgroundMatch(
        rgba[idx],
        rgba[idx + 1],
        rgba[idx + 2],
        rgba[idx + 3],
        bg,
        false,
        isNaturallyGreen
      )
    ) {
      removed[p] = 1;
      queue[tail++] = p;
    }
  };

  for (let x = 0; x < width; x++) {
    trySeed(x, 0);
    trySeed(x, height - 1);
    if (height > OUTER_BORDER_CLEAR_PX * 3) {
      trySeed(x, OUTER_BORDER_CLEAR_PX);
      trySeed(x, height - 1 - OUTER_BORDER_CLEAR_PX);
    }
  }
  for (let y = 0; y < height; y++) {
    trySeed(0, y);
    trySeed(width - 1, y);
    if (width > OUTER_BORDER_CLEAR_PX * 3) {
      trySeed(OUTER_BORDER_CLEAR_PX, y);
      trySeed(width - 1 - OUTER_BORDER_CLEAR_PX, y);
    }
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

  const fgMask = new Uint8Array(total);
  for (let p = 0; p < total; p++) {
    const idx = p << 2;
    if (removed[p] || rgba[idx + 3] < 24) {
      rgba[idx] = 0;
      rgba[idx + 1] = 0;
      rgba[idx + 2] = 0;
      rgba[idx + 3] = 0;
      fgMask[p] = 0;
    } else {
      // Also exclude strict interior chroma pixels from fgMask so they don't bias island area or valley density
      if (
        isBackgroundMatch(
          rgba[idx],
          rgba[idx + 1],
          rgba[idx + 2],
          rgba[idx + 3],
          bg,
          true,
          isNaturallyGreen
        )
      ) {
        fgMask[p] = 0;
      } else {
        fgMask[p] = 1;
      }
    }
  }

  return { rgba, fgMask };
}

/**
 * Separable O(W*H) morphological dilation on a binary mask with given pixel radius (~4-6px).
 * Used ONLY for island grouping — never alters final sprite pixels or inflates final bounding boxes.
 */
export function dilateBinaryMask(
  mask: Uint8Array,
  width: number,
  height: number,
  radius: number
): Uint8Array {
  const r = Math.max(0, Math.floor(radius));
  if (r === 0) return new Uint8Array(mask);

  const total = width * height;
  const horiz = new Uint8Array(total);
  const out = new Uint8Array(total);

  // Horizontal sliding window
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    let count = 0;
    const initEnd = Math.min(width - 1, r);
    for (let x = 0; x <= initEnd; x++) {
      count += mask[rowOff + x];
    }
    for (let x = 0; x < width; x++) {
      if (count > 0) horiz[rowOff + x] = 1;
      const removeX = x - r;
      if (removeX >= 0) count -= mask[rowOff + removeX];
      const addX = x + r + 1;
      if (addX < width) count += mask[rowOff + addX];
    }
  }

  // Vertical sliding window
  for (let x = 0; x < width; x++) {
    let count = 0;
    const initEnd = Math.min(height - 1, r);
    for (let y = 0; y <= initEnd; y++) {
      count += horiz[y * width + x];
    }
    for (let y = 0; y < height; y++) {
      if (count > 0) out[y * width + x] = 1;
      const removeY = y - r;
      if (removeY >= 0) count -= horiz[removeY * width + x];
      const addY = y + r + 1;
      if (addY < height) count += horiz[addY * width + x];
    }
  }

  return out;
}

function bboxEdgeDistance(a: BoundingBox, b: BoundingBox): number {
  const dx = Math.max(0, a.minX - b.maxX, b.minX - a.maxX);
  const dy = Math.max(0, a.minY - b.maxY, b.minY - a.maxY);
  return Math.hypot(dx, dy);
}

function createIslandFromBounds(
  id: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  fgPixels: number,
  memberIds: number[]
): DetectedIsland {
  const width = maxX - minX + 1;
  const height = maxY - minY + 1;
  return {
    id,
    minX,
    minY,
    maxX,
    maxY,
    width,
    height,
    fgPixels,
    bboxArea: width * height,
    centerX: (minX + maxX) / 2,
    centerY: (minY + maxY) / 2,
    memberIds,
  };
}

/**
 * Splits a merged double/multi-sprite island along its minimum-density valley (vertical or horizontal projection).
 * Never slices through a solid body core; finds the exact lowest pixel density seam inside the middle band.
 */
function splitOversizedIslandByValley(
  island: DetectedIsland,
  axis: 'vertical' | 'horizontal',
  fgMask: Uint8Array,
  compMap: Int32Array,
  sheetWidth: number,
  nextIdRef: { current: number }
): [DetectedIsland, DetectedIsland] | null {
  const memberSet = new Set(island.memberIds);

  if (axis === 'vertical') {
    const span = island.width;
    if (span < 20) return null;
    const colCounts = new Int32Array(span);
    for (let y = island.minY; y <= island.maxY; y++) {
      const rowOff = y * sheetWidth;
      for (let x = island.minX; x <= island.maxX; x++) {
        const p = rowOff + x;
        if (fgMask[p] && memberSet.has(compMap[p])) {
          colCounts[x - island.minX]++;
        }
      }
    }

    // Search the central 25%..75% band for the deepest minimum density valley
    const searchStart = Math.max(4, Math.floor(span * 0.25));
    const searchEnd = Math.min(span - 5, Math.ceil(span * 0.75));
    const center = span / 2;
    let bestOffset = Math.floor(center);
    let bestScore = Number.POSITIVE_INFINITY;

    for (let i = searchStart; i <= searchEnd; i++) {
      // Smooth over 3 columns so a 1px pinhole doesn't beat a true neck/gap valley
      const density =
        (colCounts[i - 1] ?? colCounts[i]) + colCounts[i] * 2 + (colCounts[i + 1] ?? colCounts[i]);
      const centerBias = (Math.abs(i - center) / span) * 1.5;
      const score = density + centerBias;
      if (score < bestScore) {
        bestScore = score;
        bestOffset = i;
      }
    }

    const splitX = island.minX + bestOffset;
    const leftId = nextIdRef.current++;
    const rightId = nextIdRef.current++;

    let lMinX = sheetWidth,
      lMinY = island.maxY + 1,
      lMaxX = -1,
      lMaxY = -1,
      lPx = 0;
    let rMinX = sheetWidth,
      rMinY = island.maxY + 1,
      rMaxX = -1,
      rMaxY = -1,
      rPx = 0;

    for (let y = island.minY; y <= island.maxY; y++) {
      const rowOff = y * sheetWidth;
      for (let x = island.minX; x <= island.maxX; x++) {
        const p = rowOff + x;
        if (!fgMask[p] || !memberSet.has(compMap[p])) continue;
        if (x < splitX) {
          compMap[p] = leftId;
          lPx++;
          if (x < lMinX) lMinX = x;
          if (y < lMinY) lMinY = y;
          if (x > lMaxX) lMaxX = x;
          if (y > lMaxY) lMaxY = y;
        } else {
          compMap[p] = rightId;
          rPx++;
          if (x < rMinX) rMinX = x;
          if (y < rMinY) rMinY = y;
          if (x > rMaxX) rMaxX = x;
          if (y > rMaxY) rMaxY = y;
        }
      }
    }

    if (lPx < 16 || rPx < 16 || lMaxX < lMinX || rMaxX < rMinX) return null;
    return [
      createIslandFromBounds(leftId, lMinX, lMinY, lMaxX, lMaxY, lPx, [leftId]),
      createIslandFromBounds(rightId, rMinX, rMinY, rMaxX, rMaxY, rPx, [rightId]),
    ];
  } else {
    const span = island.height;
    if (span < 20) return null;
    const rowCounts = new Int32Array(span);
    for (let y = island.minY; y <= island.maxY; y++) {
      const rowOff = y * sheetWidth;
      let count = 0;
      for (let x = island.minX; x <= island.maxX; x++) {
        const p = rowOff + x;
        if (fgMask[p] && memberSet.has(compMap[p])) count++;
      }
      rowCounts[y - island.minY] = count;
    }

    const searchStart = Math.max(4, Math.floor(span * 0.25));
    const searchEnd = Math.min(span - 5, Math.ceil(span * 0.75));
    const center = span / 2;
    let bestOffset = Math.floor(center);
    let bestScore = Number.POSITIVE_INFINITY;

    for (let i = searchStart; i <= searchEnd; i++) {
      const density =
        (rowCounts[i - 1] ?? rowCounts[i]) + rowCounts[i] * 2 + (rowCounts[i + 1] ?? rowCounts[i]);
      const centerBias = (Math.abs(i - center) / span) * 1.5;
      const score = density + centerBias;
      if (score < bestScore) {
        bestScore = score;
        bestOffset = i;
      }
    }

    const splitY = island.minY + bestOffset;
    const topId = nextIdRef.current++;
    const botId = nextIdRef.current++;

    let tMinX = sheetWidth,
      tMinY = island.maxY + 1,
      tMaxX = -1,
      tMaxY = -1,
      tPx = 0;
    let bMinX = sheetWidth,
      bMinY = island.maxY + 1,
      bMaxX = -1,
      bMaxY = -1,
      bPx = 0;

    for (let y = island.minY; y <= island.maxY; y++) {
      const rowOff = y * sheetWidth;
      for (let x = island.minX; x <= island.maxX; x++) {
        const p = rowOff + x;
        if (!fgMask[p] || !memberSet.has(compMap[p])) continue;
        if (y < splitY) {
          compMap[p] = topId;
          tPx++;
          if (x < tMinX) tMinX = x;
          if (y < tMinY) tMinY = y;
          if (x > tMaxX) tMaxX = x;
          if (y > tMaxY) tMaxY = y;
        } else {
          compMap[p] = botId;
          bPx++;
          if (x < bMinX) bMinX = x;
          if (y < bMinY) bMinY = y;
          if (x > bMaxX) bMaxX = x;
          if (y > bMaxY) bMaxY = y;
        }
      }
    }

    if (tPx < 16 || bPx < 16 || tMaxX < tMinX || bMaxX < bMinX) return null;
    return [
      createIslandFromBounds(topId, tMinX, tMinY, tMaxX, tMaxY, tPx, [topId]),
      createIslandFromBounds(botId, bMinX, bMinY, bMaxX, bMaxY, bPx, [botId]),
    ];
  }
}

export interface ValleyGridSeams {
  xSeams: number[];
  ySeams: number[];
}

/**
 * Rule 1 — Valley projection seam finder:
 * Computes horizontal & vertical foreground density profiles across the full sheet and locates the
 * deepest empty background valleys between columns and rows (searching ±28% around each expected
 * boundary, with smooth fallback to the nominal grid seam if a valley is tight).
 */
export function findValleyGridSeams(
  fgMask: Uint8Array,
  width: number,
  height: number,
  cols: number,
  rows: number
): ValleyGridSeams {
  const safeCols = Math.max(1, cols);
  const safeRows = Math.max(1, rows);
  const cellW = width / safeCols;
  const cellH = height / safeRows;

  const colCounts = new Int32Array(width);
  const rowCounts = new Int32Array(height);
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    let rSum = 0;
    for (let x = 0; x < width; x++) {
      if (fgMask[rowOff + x]) {
        colCounts[x]++;
        rSum++;
      }
    }
    rowCounts[y] = rSum;
  }

  const xSeams: number[] = [0];
  if (safeCols > 1) {
    const bandX = Math.max(6, Math.floor(cellW * 0.28));
    for (let c = 1; c < safeCols; c++) {
      const nomX = Math.round(c * cellW);
      const startX = Math.max(xSeams[xSeams.length - 1] + 12, nomX - bandX);
      const endX = Math.min(width - 12, nomX + bandX);
      let bestX = nomX;
      let bestScore = Number.POSITIVE_INFINITY;
      for (let x = startX; x <= endX; x++) {
        const density =
          (colCounts[x - 1] ?? colCounts[x]) + colCounts[x] * 2 + (colCounts[x + 1] ?? colCounts[x]);
        const bias = (Math.abs(x - nomX) / Math.max(1, bandX)) * 0.6;
        if (density + bias < bestScore) {
          bestScore = density + bias;
          bestX = x;
        }
      }
      xSeams.push(bestX);
    }
  }
  xSeams.push(width);

  const ySeams: number[] = [0];
  if (safeRows > 1) {
    const bandY = Math.max(6, Math.floor(cellH * 0.28));
    for (let r = 1; r < safeRows; r++) {
      const nomY = Math.round(r * cellH);
      const startY = Math.max(ySeams[ySeams.length - 1] + 12, nomY - bandY);
      const endY = Math.min(height - 12, nomY + bandY);
      let bestY = nomY;
      let bestScore = Number.POSITIVE_INFINITY;
      for (let y = startY; y <= endY; y++) {
        const density =
          (rowCounts[y - 1] ?? rowCounts[y]) + rowCounts[y] * 2 + (rowCounts[y + 1] ?? rowCounts[y]);
        const bias = (Math.abs(y - nomY) / Math.max(1, bandY)) * 0.6;
        if (density + bias < bestScore) {
          bestScore = density + bias;
          bestY = y;
        }
      }
      ySeams.push(bestY);
    }
  }
  ySeams.push(height);

  return { xSeams, ySeams };
}

/**
 * Hard anti-mega-island fallback: splits an oversized island (e.g., whole sheet fused together)
 * along lowest-density projection seams near the expected cols x rows cell boundaries.
 */
function splitMegaIslandByGridCells(
  island: DetectedIsland,
  cols: number,
  rows: number,
  fgMask: Uint8Array,
  compMap: Int32Array,
  sheetWidth: number,
  sheetHeight: number,
  nextIdRef: { current: number }
): DetectedIsland[] {
  const memberSet = new Set(island.memberIds);
  const cellW = sheetWidth / Math.max(1, cols);
  const cellH = sheetHeight / Math.max(1, rows);

  // Find lowest-density vertical seams near each nominal column boundary inside the island
  const xSeamList: number[] = [island.minX];
  if (cols > 1) {
    const colCounts = new Int32Array(sheetWidth);
    for (let y = island.minY; y <= island.maxY; y++) {
      const rowOff = y * sheetWidth;
      for (let x = island.minX; x <= island.maxX; x++) {
        const p = rowOff + x;
        if (fgMask[p] && memberSet.has(compMap[p])) colCounts[x]++;
      }
    }
    const bandX = Math.max(4, Math.floor(cellW * 0.14));
    for (let c = 1; c < cols; c++) {
      const nominalX = Math.round(c * cellW);
      if (nominalX <= island.minX + 8 || nominalX >= island.maxX - 8) continue;
      const startX = Math.max(island.minX + 6, nominalX - bandX);
      const endX = Math.min(island.maxX - 6, nominalX + bandX);
      let bestX = nominalX;
      let bestScore = Number.POSITIVE_INFINITY;
      for (let x = startX; x <= endX; x++) {
        const density = (colCounts[x - 1] ?? colCounts[x]) + colCounts[x] * 2 + (colCounts[x + 1] ?? colCounts[x]);
        const bias = (Math.abs(x - nominalX) / Math.max(1, bandX)) * 0.5;
        if (density + bias < bestScore) {
          bestScore = density + bias;
          bestX = x;
        }
      }
      if (bestX > xSeamList[xSeamList.length - 1] + 8) {
        xSeamList.push(bestX);
      }
    }
  }
  xSeamList.push(island.maxX + 1);

  // Find lowest-density horizontal seams near each nominal row boundary inside the island
  const ySeamList: number[] = [island.minY];
  if (rows > 1) {
    const rowCounts = new Int32Array(sheetHeight);
    for (let y = island.minY; y <= island.maxY; y++) {
      const rowOff = y * sheetWidth;
      let count = 0;
      for (let x = island.minX; x <= island.maxX; x++) {
        const p = rowOff + x;
        if (fgMask[p] && memberSet.has(compMap[p])) count++;
      }
      rowCounts[y] = count;
    }
    const bandY = Math.max(4, Math.floor(cellH * 0.14));
    for (let r = 1; r < rows; r++) {
      const nominalY = Math.round(r * cellH);
      if (nominalY <= island.minY + 8 || nominalY >= island.maxY - 8) continue;
      const startY = Math.max(island.minY + 6, nominalY - bandY);
      const endY = Math.min(island.maxY - 6, nominalY + bandY);
      let bestY = nominalY;
      let bestScore = Number.POSITIVE_INFINITY;
      for (let y = startY; y <= endY; y++) {
        const density = (rowCounts[y - 1] ?? rowCounts[y]) + rowCounts[y] * 2 + (rowCounts[y + 1] ?? rowCounts[y]);
        const bias = (Math.abs(y - nominalY) / Math.max(1, bandY)) * 0.5;
        if (density + bias < bestScore) {
          bestScore = density + bias;
          bestY = y;
        }
      }
      if (bestY > ySeamList[ySeamList.length - 1] + 8) {
        ySeamList.push(bestY);
      }
    }
  }
  ySeamList.push(island.maxY + 1);

  const subIslands: DetectedIsland[] = [];
  for (let ry = 0; ry < ySeamList.length - 1; ry++) {
    const y0 = ySeamList[ry];
    const y1 = ySeamList[ry + 1] - 1;
    for (let rx = 0; rx < xSeamList.length - 1; rx++) {
      const x0 = xSeamList[rx];
      const x1 = xSeamList[rx + 1] - 1;
      const subId = nextIdRef.current++;
      let minX = sheetWidth;
      let minY = sheetHeight;
      let maxX = -1;
      let maxY = -1;
      let pxCount = 0;

      for (let y = y0; y <= y1; y++) {
        const rowOff = y * sheetWidth;
        for (let x = x0; x <= x1; x++) {
          const p = rowOff + x;
          if (!fgMask[p] || !memberSet.has(compMap[p])) continue;
          compMap[p] = subId;
          pxCount++;
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }

      if (pxCount >= 16 && maxX >= minX && maxY >= minY) {
        subIslands.push(createIslandFromBounds(subId, minX, minY, maxX, maxY, pxCount, [subId]));
      }
    }
  }

  return subIslands.length > 0 ? subIslands : [island];
}

/**
 * Assigns each detected whole island to its nearest (row, col) grid slot using exact
 * minimum-cost bipartite matching (Hungarian / Kuhn-Munkres) on normalized squared distance.
 * Preserves the full bounding box of every island (never cropping to rigid cell lines) and
 * prevents 1 missing pose from shifting all subsequent pose names.
 */
export function assignIslandsToGridSlots(params: {
  islands: DetectedIsland[];
  poseNames: string[];
  cols: number;
  rows: number;
  sheetWidth: number;
  sheetHeight: number;
}): Array<{ slotIndex: number; poseName: string; island: DetectedIsland }> {
  const { poseNames, sheetWidth, sheetHeight } = params;
  const N = poseNames.length;
  if (N === 0 || params.islands.length === 0) return [];

  const safeCols = Math.max(1, params.cols);
  const safeRows = Math.max(1, params.rows);

  // If more islands than slots somehow remain, keep the N largest foreground islands
  const candidateIslands =
    params.islands.length > N
      ? [...params.islands].sort((a, b) => b.fgPixels - a.fgPixels).slice(0, N)
      : [...params.islands];

  const M = candidateIslands.length;
  if (N === 1 && M === 1) {
    return [{ slotIndex: 0, poseName: poseNames[0], island: candidateIslands[0] }];
  }

  const cellW = Math.max(1, sheetWidth / safeCols);
  const cellH = Math.max(1, sheetHeight / safeRows);

  // Precompute normalized squared distance cost[islandIdx][slotIdx]
  const cost: number[][] = [];
  for (let i = 0; i < M; i++) {
    const isl = candidateIslands[i];
    const rowCosts = new Array<number>(N);
    for (let s = 0; s < N; s++) {
      const r = Math.floor(s / safeCols);
      const c = s % safeCols;
      const slotCx = (c + 0.5) * cellW;
      const slotCy = (r + 0.5) * cellH;
      const dx = (isl.centerX - slotCx) / cellW;
      const dy = (isl.centerY - slotCy) / cellH;
      rowCosts[s] = dx * dx + dy * dy;
    }
    cost.push(rowCosts);
  }

  // Exact 1-indexed Kuhn-Munkres (Hungarian) algorithm for M <= N
  const u = new Float64Array(M + 1);
  const v = new Float64Array(N + 1);
  const p = new Int32Array(N + 1);
  const way = new Int32Array(N + 1);

  for (let i = 1; i <= M; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Float64Array(N + 1);
    minv.fill(Number.POSITIVE_INFINITY);
    const used = new Uint8Array(N + 1);
    do {
      used[j0] = 1;
      const i0 = p[j0];
      let delta = Number.POSITIVE_INFINITY;
      let j1 = 0;
      for (let j = 1; j <= N; j++) {
        if (!used[j]) {
          const cur = cost[i0 - 1][j - 1] - u[i0] - v[j];
          if (cur < minv[j]) {
            minv[j] = cur;
            way[j] = j0;
          }
          if (minv[j] < delta) {
            delta = minv[j];
            j1 = j;
          }
        }
      }
      for (let j = 0; j <= N; j++) {
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else {
          minv[j] -= delta;
        }
      }
      j0 = j1;
    } while (p[j0] !== 0);

    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0 !== 0);
  }

  const matched: Array<{ slotIndex: number; poseName: string; island: DetectedIsland }> = [];
  for (let j = 1; j <= N; j++) {
    if (p[j] > 0) {
      const slotIndex = j - 1;
      const island = candidateIslands[p[j] - 1];
      matched.push({ slotIndex, poseName: poseNames[slotIndex], island });
    }
  }

  matched.sort((a, b) => a.slotIndex - b.slotIndex);
  return matched;
}

/**
 * Connected-components island detector on the full foreground mask:
 * 0. Clears 4px outer border margin on the mask before BFS so outer frame lines never fuse sprites.
 * 1. Applies small morphological dilation (~4-6px) ONLY on the detection mask to bridge tiny pixel gaps.
 * 2. Extracts exact undilated foreground bounding boxes & per-pixel component labels.
 * 3. Merges nearby detached fragments (e.g. a paw or ear a few px away) into the nearest sprite.
 * 4. Discards tiny noise specks (< 2% of average sprite area).
 * 5. Anti-mega-island lock: splits any island with width > sheetW * 0.45 (when cols > 1) or
 *    height > sheetH * 0.45 (when rows > 1) via projection valleys / grid cells, plus touching double-islands.
 * 6. Groups islands into rows (centerY tolerance = 0.5 * avgHeight) and sorts left-to-right (centerX).
 */
export function detectSpriteIslands(params: {
  fgMask: Uint8Array;
  width: number;
  height: number;
  expectedCount: number;
  cols?: number;
  rows?: number;
  dilationRadius?: number;
}): {
  islands: DetectedIsland[];
  compMap: Int32Array;
  splitCount: number;
} {
  const { width, height, expectedCount } = params;
  const total = width * height;
  const dilationRadius = params.dilationRadius ?? DEFAULT_ISLAND_DILATION_PX;

  const safeCols =
    params.cols ?? (expectedCount > 1 ? Math.min(4, Math.max(2, expectedCount)) : 1);
  const safeRows =
    params.rows ?? (expectedCount > 1 ? Math.max(1, Math.ceil(expectedCount / safeCols)) : 1);

  // Copy fgMask and enforce 4px outer margin cleanup before island BFS
  const fgMask = new Uint8Array(params.fgMask);
  clearOuterBorderMargin(null, fgMask, width, height, OUTER_BORDER_CLEAR_PX);

  const dilated = dilateBinaryMask(fgMask, width, height, dilationRadius);
  const visited = new Uint8Array(total);
  const compMap = new Int32Array(total); // 0 = background, >0 = island id
  const queue = new Int32Array(total);

  const nextIdRef = { current: 1 };
  const rawIslands: DetectedIsland[] = [];

  for (let p = 0; p < total; p++) {
    if (!dilated[p] || visited[p]) continue;

    const id = nextIdRef.current++;
    let head = 0;
    let tail = 0;
    visited[p] = 1;
    queue[tail++] = p;

    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    let fgPixels = 0;

    while (head < tail) {
      const cur = queue[head++];
      const cx = cur % width;
      const cy = (cur - cx) / width;

      if (fgMask[cur]) {
        compMap[cur] = id;
        fgPixels++;
        if (cx < minX) minX = cx;
        if (cy < minY) minY = cy;
        if (cx > maxX) maxX = cx;
        if (cy > maxY) maxY = cy;
      }

      for (let dy = -1; dy <= 1; dy++) {
        const ny = cy + dy;
        if (ny < 0 || ny >= height) continue;
        const nRow = ny * width;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = cx + dx;
          if (nx < 0 || nx >= width) continue;
          const n = nRow + nx;
          if (dilated[n] && !visited[n]) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
      }
    }

    if (fgPixels > 0 && maxX >= minX && maxY >= minY) {
      rawIslands.push(createIslandFromBounds(id, minX, minY, maxX, maxY, fgPixels, [id]));
    }
  }

  if (rawIslands.length === 0) {
    return { islands: [], compMap, splitCount: 0 };
  }

  // Estimate typical sprite area using top-N largest islands so stray noise specks don't skew averages
  const sortedByArea = [...rawIslands].sort((a, b) => b.fgPixels - a.fgPixels);
  const sampleCount = Math.min(sortedByArea.length, Math.max(1, expectedCount));
  const topSample = sortedByArea.slice(0, sampleCount);
  const avgFgArea = mean(topSample.map((i) => i.fgPixels));
  const avgBboxArea = mean(topSample.map((i) => i.bboxArea));
  const avgDim = mean(topSample.map((i) => Math.max(i.width, i.height)));

  // Step A: Discard ultra-tiny 1-7px dust specks and stray bottom-right corner watermarks before fragment merging
  const isCornerWatermark = (isl: DetectedIsland): boolean =>
    isl.minX >= width * 0.86 &&
    isl.minY >= height * 0.86 &&
    isl.fgPixels < avgFgArea * 0.35 &&
    isl.width < avgDim * 0.65 &&
    isl.height < avgDim * 0.65;

  const nonDust = rawIslands.filter((isl) => isl.fgPixels >= 8 && !isCornerWatermark(isl));

  // Step B: Merge small detached fragments (e.g. a floating ear tip, whisker, antenna, or paw) into nearest main sprite
  const mainThreshold = Math.max(24, avgFgArea * 0.22);
  const mainIslands = nonDust.filter((isl) => isl.fgPixels >= mainThreshold);
  const fragments = nonDust.filter((isl) => isl.fgPixels < mainThreshold);

  const mergeMaxDist = Math.max(18, Math.min(54, Math.round(avgDim * 0.28)));
  const leftoverFragments: DetectedIsland[] = [];

  for (const frag of fragments) {
    let bestTarget: DetectedIsland | null = null;
    let bestDist = Number.POSITIVE_INFINITY;

    for (const target of mainIslands) {
      const dist = bboxEdgeDistance(frag, target);
      if (dist < bestDist) {
        bestDist = dist;
        bestTarget = target;
      }
    }

    if (bestTarget && bestDist <= mergeMaxDist) {
      bestTarget.minX = Math.min(bestTarget.minX, frag.minX);
      bestTarget.minY = Math.min(bestTarget.minY, frag.minY);
      bestTarget.maxX = Math.max(bestTarget.maxX, frag.maxX);
      bestTarget.maxY = Math.max(bestTarget.maxY, frag.maxY);
      bestTarget.width = bestTarget.maxX - bestTarget.minX + 1;
      bestTarget.height = bestTarget.maxY - bestTarget.minY + 1;
      bestTarget.fgPixels += frag.fgPixels;
      bestTarget.bboxArea = bestTarget.width * bestTarget.height;
      bestTarget.centerX = (bestTarget.minX + bestTarget.maxX) / 2;
      bestTarget.centerY = (bestTarget.minY + bestTarget.maxY) / 2;
      bestTarget.memberIds.push(...frag.memberIds);
    } else {
      leftoverFragments.push(frag);
    }
  }

  // Step C: Discard tiny noise islands smaller than 2% of average sprite area (or < 22px)
  const minFgArea = Math.max(MIN_VALID_SPRITE_PIXELS, avgFgArea * 0.02);
  const minBboxArea = Math.max(25, avgBboxArea * 0.02);
  let islands = [...mainIslands, ...leftoverFragments].filter(
    (isl) => isl.fgPixels >= minFgArea && isl.bboxArea >= minBboxArea
  );

  if (islands.length === 0) {
    islands = [sortedByArea[0]];
  }

  // Step D0 (Rule 1): Strict anti-mega-island + 1.45x cell cap lock
  // NEVER allow any single island to exceed 1.45x expected cell W/H or 45% of sheet W/H!
  let splitCount = 0;
  const nominalCellW = safeCols > 1 ? width / safeCols : Number.POSITIVE_INFINITY;
  const nominalCellH = safeRows > 1 ? height / safeRows : Number.POSITIVE_INFINITY;
  const maxAllowedW =
    safeCols > 1
      ? Math.min(width * MEGA_ISLAND_MAX_RATIO, nominalCellW * MAX_ISLAND_CELL_MULTIPLIER)
      : Number.POSITIVE_INFINITY;
  const maxAllowedH =
    safeRows > 1
      ? Math.min(height * MEGA_ISLAND_MAX_RATIO, nominalCellH * MAX_ISLAND_CELL_MULTIPLIER)
      : Number.POSITIVE_INFINITY;
  const isMegaIsland = (isl: DetectedIsland): boolean =>
    isl.width > maxAllowedW || isl.height > maxAllowedH;

  if (safeCols > 1 || safeRows > 1) {
    const maxMegaIters = Math.max(12, safeCols * safeRows * 2);
    for (let iter = 0; iter < maxMegaIters; iter++) {
      const megaIdx = islands.findIndex(isMegaIsland);
      if (megaIdx < 0) break;

      const mega = islands[megaIdx];
      const cellW = width / safeCols;
      const cellH = height / safeRows;
      const overX = safeCols > 1 && mega.width > maxAllowedW ? mega.width / cellW : 0;
      const overY = safeRows > 1 && mega.height > maxAllowedH ? mega.height / cellH : 0;
      const axis: 'vertical' | 'horizontal' = overX >= overY ? 'vertical' : 'horizontal';

      const valleySplit = splitOversizedIslandByValley(
        mega,
        axis,
        fgMask,
        compMap,
        width,
        nextIdRef
      );
      if (valleySplit) {
        islands.splice(megaIdx, 1, valleySplit[0], valleySplit[1]);
        splitCount++;
      } else {
        const gridSubs = splitMegaIslandByGridCells(
          mega,
          safeCols,
          safeRows,
          fgMask,
          compMap,
          width,
          height,
          nextIdRef
        );
        if (gridSubs.length > 1) {
          islands.splice(megaIdx, 1, ...gridSubs);
          splitCount += gridSubs.length - 1;
        } else {
          break;
        }
      }
    }

    // Final guarantee: if any oversized island still survived valley splitting, subdivide strictly by grid cells
    for (let i = islands.length - 1; i >= 0; i--) {
      if (isMegaIsland(islands[i])) {
        const gridSubs = splitMegaIslandByGridCells(
          islands[i],
          safeCols,
          safeRows,
          fgMask,
          compMap,
          width,
          height,
          nextIdRef
        );
        if (gridSubs.length > 1) {
          islands.splice(i, 1, ...gridSubs);
          splitCount += gridSubs.length - 1;
        }
      }
    }
  }

  // Step D: Fallback valley-split for touching/merged double-islands (width > 1.7x or height > 1.7x reference)
  const maxSplitIterations = Math.max(8, expectedCount * 2);

  for (let iter = 0; iter < maxSplitIterations; iter++) {
    if (islands.length === 0) break;

    // Use median (and cap against nominal grid cell size when fewer than expectedCount islands exist,
    // so if ALL remaining islands are double-wide pairs, the inflated median still triggers splitting)
    const widths = islands.map((i) => i.width).sort((a, b) => a - b);
    const heights = islands.map((i) => i.height).sort((a, b) => a - b);
    const refIdx = Math.floor((widths.length - 1) * 0.5);
    let refW = Math.min(widths[refIdx], mean(widths));
    let refH = Math.min(heights[refIdx], mean(heights));
    if (expectedCount > 1 && islands.length < expectedCount) {
      if (safeCols > 1) refW = Math.min(refW, nominalCellW * 0.85);
      if (safeRows > 1) refH = Math.min(refH, nominalCellH * 0.85);
    }

    let splitIdx = -1;
    let splitAxis: 'vertical' | 'horizontal' = 'vertical';
    let worstRatio = 1.7;

    for (let i = 0; i < islands.length; i++) {
      const wRatio = refW > 0 ? islands[i].width / refW : 1;
      const hRatio = refH > 0 ? islands[i].height / refH : 1;
      if (wRatio > worstRatio && wRatio >= hRatio) {
        worstRatio = wRatio;
        splitIdx = i;
        splitAxis = 'vertical';
      } else if (hRatio > worstRatio && hRatio > wRatio) {
        worstRatio = hRatio;
        splitIdx = i;
        splitAxis = 'horizontal';
      }
    }

    if (splitIdx < 0) break;

    const splitResult = splitOversizedIslandByValley(
      islands[splitIdx],
      splitAxis,
      fgMask,
      compMap,
      width,
      nextIdRef
    );
    if (!splitResult) break;

    islands.splice(splitIdx, 1, splitResult[0], splitResult[1]);
    splitCount++;
  }

  // If stray extra islands still exceed expectedCount, keep the expectedCount largest sprites before ordering
  if (expectedCount > 0 && islands.length > expectedCount) {
    islands = [...islands]
      .sort((a, b) => b.fgPixels - a.fgPixels)
      .slice(0, expectedCount);
  }

  // Step E: Cluster islands into rows by centerY (tolerance = half of average height), then sort left-to-right by centerX
  const avgHeight = mean(islands.map((i) => i.height));
  const rowTolerance = Math.max(8, avgHeight * 0.5);

  const byY = [...islands].sort((a, b) => a.centerY - b.centerY);
  const rows: Array<{ meanY: number; items: DetectedIsland[] }> = [];

  for (const isl of byY) {
    let matchedRow: { meanY: number; items: DetectedIsland[] } | null = null;
    for (const row of rows) {
      if (Math.abs(isl.centerY - row.meanY) <= rowTolerance) {
        matchedRow = row;
        break;
      }
    }
    if (matchedRow) {
      matchedRow.items.push(isl);
      matchedRow.meanY = mean(matchedRow.items.map((x) => x.centerY));
    } else {
      rows.push({ meanY: isl.centerY, items: [isl] });
    }
  }

  rows.sort((a, b) => a.meanY - b.meanY);
  const ordered: DetectedIsland[] = [];
  for (const row of rows) {
    row.items.sort((a, b) => a.centerX - b.centerX);
    ordered.push(...row.items);
  }

  return { islands: ordered, compMap, splitCount };
}

/**
 * 1. Flood-fill from all 4 borders of the cell/island crop to remove exterior background.
 * 2. Connected-component scan to remove isolated interior background pockets
 *    (such as triangles between crossed legs during walk/run animations).
 */
export function removeChromaBackgroundAndPockets(
  img: RgbaImage,
  bg: DetectedBackground,
  isNaturallyGreen = false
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
    if (
      isBackgroundMatch(
        out[idx],
        out[idx + 1],
        out[idx + 2],
        out[idx + 3],
        bg,
        false,
        isNaturallyGreen
      )
    ) {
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

  // Interior isolated background pockets (e.g., between crossed legs or curled tail):
  // Compute median (medR, medG, medB) of each closed pocket and ONLY make it transparent
  // if the median color itself is vivid chroma green (or matches non-green bg strictly).
  const pocketVisited = new Uint8Array(total);
  const pocketQueue = new Int32Array(total);
  const componentPixels = new Int32Array(total);

  for (let p = 0; p < total; p++) {
    if (removed[p] || pocketVisited[p]) continue;
    const idx = p << 2;
    if (out[idx + 3] < 24) continue;
    if (
      !isBackgroundMatch(
        out[idx],
        out[idx + 1],
        out[idx + 2],
        out[idx + 3],
        bg,
        true,
        isNaturallyGreen
      )
    ) {
      continue;
    }

    let pHead = 0;
    let pTail = 0;
    let compLen = 0;
    pocketVisited[p] = 1;
    pocketQueue[pTail++] = p;

    const rVals: number[] = [];
    const gVals: number[] = [];
    const bVals: number[] = [];

    while (pHead < pTail) {
      const cur = pocketQueue[pHead++];
      componentPixels[compLen++] = cur;
      const cIdx = cur << 2;
      rVals.push(out[cIdx]);
      gVals.push(out[cIdx + 1]);
      bVals.push(out[cIdx + 2]);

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
        if (out[nIdx + 3] < 24) continue;
        if (
          isBackgroundMatch(
            out[nIdx],
            out[nIdx + 1],
            out[nIdx + 2],
            out[nIdx + 3],
            bg,
            true,
            isNaturallyGreen
          )
        ) {
          pocketVisited[n] = 1;
          pocketQueue[pTail++] = n;
        }
      }
    }

    const minPocket = bg.mode === 'generic' ? 8 : 2;
    if (compLen >= minPocket) {
      let pocketConfirmed = true;
      if (bg.mode === 'green') {
        const medR = median(rVals);
        const medG = median(gVals);
        const medB = median(bVals);
        pocketConfirmed = isNaturallyGreen
          ? medG >= 180 && medG - medR >= 85 && medG - medB >= 85
          : isInteriorChromaGreenPocket(medR, medG, medB);
      } else if (bg.mode === 'magenta') {
        const medR = median(rVals);
        const medG = median(gVals);
        const medB = median(bVals);
        pocketConfirmed = isInteriorChromaMagentaPocket(medR, medG, medB);
      }
      if (pocketConfirmed) {
        for (let i = 0; i < compLen; i++) {
          removed[componentPixels[i]] = 1;
        }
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

      // NEVER erase dark outlines or dark shaded fur on the pet silhouette
      if (r < 85 && g < 85 && b < 85) {
        continue;
      }

      const lum = 0.299 * r + 0.587 * g + 0.114 * b;

      // Rule 5: Erase ONLY 1px border pixels showing actual chroma contamination (green or magenta fringe)
      // NEVER bite crisp 1px dark outlines or pure white / pale sky-blue wings!
      if (bg.mode === 'green') {
        if (g > 95 && g - Math.max(r, b) > 18) {
          toErase[p] = 1;
          continue;
        }
        // Light greenish JPEG halo adjacent to transparency (strictly requires G > max(R, B) + 2; preserves pure white & sky-blue wings!)
        if (lum > 180 && g > Math.max(r, b) + 2 && b <= g) {
          toErase[p] = 1;
          continue;
        }
      } else if (bg.mode === 'magenta') {
        if (r > 110 && b > 110 && Math.min(r, b) - g > 24) {
          toErase[p] = 1;
          continue;
        }
        // Pale magenta-tinted JPEG halo adjacent to transparency (strictly requires BOTH R & B > G + 8; preserves pure white & sky-blue wings!)
        if (lum > 180 && Math.min(r, b) > g + 8) {
          toErase[p] = 1;
          continue;
        }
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

  // Pass 3: Targeted chroma despill on the newly exposed 1px outer outline (preserving white/blue wings & dark outlines)
  // and strict RGBA(0,0,0,0) zeroing on every transparent pixel (premultiplied clean alpha)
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
        if (bg.mode === 'green' && g > r + 10 && g > b + 10) {
          out[idx + 1] = Math.max(r, b);
        } else if (bg.mode === 'magenta' && Math.min(r, b) > g + 12) {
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
 * Rule 4 — Wing & detail-preserving noise cleanup:
 * Discards ONLY tiny disconnected dust specks (< 22px by default) OR foreign neighbor-sprite
 * intrusions touching the outer cell border far from the main silhouette.
 * NEVER applies blind keep_largest_only, so detached bee/insect/bird wings (>= 22px), antennae,
 * and happy1 sparkles near the main body are 100% preserved!
 */
export function removeStraySpeckles(
  rgba: Uint8Array,
  width: number,
  height: number,
  minComponentPixels = MIN_VALID_SPRITE_PIXELS
): Uint8Array {
  const out = new Uint8Array(rgba);
  const total = width * height;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  const compPixels = new Int32Array(total);

  interface ComponentInfo {
    pixels: Int32Array;
    size: number;
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    touchesOuterEdge: boolean;
  }

  let mainComp: ComponentInfo | null = null;
  const components: ComponentInfo[] = [];

  for (let p = 0; p < total; p++) {
    if (visited[p] || out[(p << 2) + 3] === 0) continue;

    let head = 0;
    let tail = 0;
    let len = 0;
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    let touchesOuterEdge = false;

    visited[p] = 1;
    queue[tail++] = p;

    while (head < tail) {
      const cur = queue[head++];
      compPixels[len++] = cur;
      const cx = cur % width;
      const cy = (cur - cx) / width;

      if (cx < minX) minX = cx;
      if (cy < minY) minY = cy;
      if (cx > maxX) maxX = cx;
      if (cy > maxY) maxY = cy;
      if (cx === 0 || cx === width - 1 || cy === 0 || cy === height - 1) {
        touchesOuterEdge = true;
      }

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

    const comp: ComponentInfo = {
      pixels: compPixels.slice(0, len),
      size: len,
      minX,
      minY,
      maxX,
      maxY,
      touchesOuterEdge,
    };
    if (!mainComp || comp.size > mainComp.size) {
      mainComp = comp;
    }
    components.push(comp);
  }

  if (!mainComp) return out;
  const mainBox: BoundingBox = {
    minX: mainComp.minX,
    minY: mainComp.minY,
    maxX: mainComp.maxX,
    maxY: mainComp.maxY,
    width: mainComp.maxX - mainComp.minX + 1,
    height: mainComp.maxY - mainComp.minY + 1,
  };

  for (const comp of components) {
    if (comp === mainComp) continue;
    const isTinyDust = comp.size < minComponentPixels;
    const distToMain = bboxEdgeDistance(
      {
        minX: comp.minX,
        minY: comp.minY,
        maxX: comp.maxX,
        maxY: comp.maxY,
        width: comp.maxX - comp.minX + 1,
        height: comp.maxY - comp.minY + 1,
      },
      mainBox
    );
    const isNeighborEdgeIntrusion =
      comp.touchesOuterEdge && distToMain > 6 && comp.size < mainComp.size * 0.35;

    if (isTinyDust || isNeighborEdgeIntrusion) {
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

/**
 * Restores isolated transparent micro-holes (<= maxHolePixels, default 12px) that are
 * completely surrounded by opaque fur/body pixels (never touching the outer background border)
 * back to their original opaque pixel color so crouched/shaded silhouettes stay 100% solid.
 */
export function fillAccidentalMicroHoles(
  cleanedRgba: Uint8Array,
  originalRgba: Uint8Array,
  width: number,
  height: number,
  maxHolePixels = 12
): Uint8Array {
  const out = new Uint8Array(cleanedRgba);
  const total = width * height;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  const holePixels = new Int32Array(total);

  for (let p = 0; p < total; p++) {
    if (visited[p] || out[(p << 2) + 3] > 0) continue;

    let head = 0;
    let tail = 0;
    let len = 0;
    let touchesOuterBorder = false;
    visited[p] = 1;
    queue[tail++] = p;

    while (head < tail) {
      const cur = queue[head++];
      holePixels[len++] = cur;
      const cx = cur % width;
      const cy = (cur - cx) / width;

      if (cx === 0 || cx === width - 1 || cy === 0 || cy === height - 1) {
        touchesOuterBorder = true;
      }

      if (cx > 0) {
        const n = cur - 1;
        if (!visited[n] && out[(n << 2) + 3] === 0) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
      if (cx + 1 < width) {
        const n = cur + 1;
        if (!visited[n] && out[(n << 2) + 3] === 0) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
      if (cy > 0) {
        const n = cur - width;
        if (!visited[n] && out[(n << 2) + 3] === 0) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
      if (cy + 1 < height) {
        const n = cur + width;
        if (!visited[n] && out[(n << 2) + 3] === 0) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
    }

    if (!touchesOuterBorder && len > 0 && len <= maxHolePixels) {
      // Compute fallback average of surrounding opaque pixels in case originalRgba had alpha === 0
      let borderR = 0;
      let borderG = 0;
      let borderB = 0;
      let borderCount = 0;
      for (let i = 0; i < len; i++) {
        const cur = holePixels[i];
        const cx = cur % width;
        const cy = (cur - cx) / width;
        const dirs = [
          cx > 0 ? cur - 1 : -1,
          cx + 1 < width ? cur + 1 : -1,
          cy > 0 ? cur - width : -1,
          cy + 1 < height ? cur + width : -1,
        ];
        for (const n of dirs) {
          if (n < 0) continue;
          const nIdx = n << 2;
          if (out[nIdx + 3] > 0) {
            borderR += out[nIdx];
            borderG += out[nIdx + 1];
            borderB += out[nIdx + 2];
            borderCount++;
          }
        }
      }

      const fallbackR = borderCount > 0 ? Math.round(borderR / borderCount) : 40;
      const fallbackG = borderCount > 0 ? Math.round(borderG / borderCount) : 40;
      const fallbackB = borderCount > 0 ? Math.round(borderB / borderCount) : 40;

      for (let i = 0; i < len; i++) {
        const idx = holePixels[i] << 2;
        if (originalRgba[idx + 3] > 0) {
          out[idx] = originalRgba[idx];
          out[idx + 1] = originalRgba[idx + 1];
          out[idx + 2] = originalRgba[idx + 2];
          out[idx + 3] = 255;
        } else {
          out[idx] = fallbackR;
          out[idx + 1] = fallbackG;
          out[idx + 2] = fallbackB;
          out[idx + 3] = 255;
        }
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

export function isAerialPoseName(poseName: string): boolean {
  const normalized = poseName.trim().toLowerCase();
  return (
    /^(run|fly)[1-4]$/.test(normalized) ||
    /^fall[1-2]$/.test(normalized) ||
    normalized === 'grab'
  );
}

/**
 * Rule 6 — Anti-corruption same-family fallback resolver:
 * - Missing/corrupted walk1..walk4 -> falls back ONLY to another valid walk1..walk4 (NEVER idle1/sit)
 * - Missing/corrupted run1..run4   -> falls back ONLY to another valid run1..run4 or walk1..walk4 (NEVER idle/sit)
 * - Missing/corrupted sleep2       -> falls back ONLY to sleep1 (NEVER idle/sit)
 * - Other unrelated poses          -> returns null (never silently swaps wrong poses)
 */
export function resolveSafePoseFallback(
  missingPoseName: string,
  validPoseNames: Iterable<string>
): string | null {
  const validSet = new Set(Array.from(validPoseNames));
  const norm = missingPoseName.trim().toLowerCase();

  const pickNearest = (prefix: 'walk' | 'run', targetIdx: number): string | null => {
    let bestName: string | null = null;
    let bestDist = Number.POSITIVE_INFINITY;
    for (let i = 1; i <= 4; i++) {
      const candidate = `${prefix}${i}`;
      if (!validSet.has(candidate)) continue;
      const dist = Math.abs(i - targetIdx);
      if (dist < bestDist) {
        bestDist = dist;
        bestName = candidate;
      }
    }
    return bestName;
  };

  const walkMatch = /^walk([1-4])$/.exec(norm);
  if (walkMatch) {
    return pickNearest('walk', Number(walkMatch[1]));
  }

  const runMatch = /^run([1-4])$/.exec(norm);
  if (runMatch) {
    const idx = Number(runMatch[1]);
    return pickNearest('run', idx) ?? pickNearest('walk', idx);
  }

  if (norm === 'sleep2') {
    return validSet.has('sleep1') ? 'sleep1' : null;
  }

  return null;
}

function countOpaquePixels(rgba: Uint8Array, width: number, height: number): number {
  let count = 0;
  const total = width * height;
  for (let p = 0; p < total; p++) {
    if (rgba[(p << 2) + 3] > 0) count++;
  }
  return count;
}

/**
 * Resizes the tight opaque sprite with crisp nearest-neighbor pixel preservation (preserving aspect ratio!)
 * and anchors it horizontally centered at the exact same floor baseline (bottomY) or vertically centered for aerial poses
 * inside a 220x180 transparent canvas. Guarantees RGBA(0,0,0,0) on every transparent pixel.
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
  alignmentMode?: 'bottom' | 'center_base' | 'center';
}): RgbaImage {
  const targetWidth = params.targetWidth ?? TARGET_FRAME_WIDTH;
  const targetHeight = params.targetHeight ?? TARGET_FRAME_HEIGHT;
  const bottomY = params.bottomY ?? TARGET_BOTTOM_Y;
  const alignmentMode = params.alignmentMode ?? 'bottom';

  const canvas = new Uint8Array(targetWidth * targetHeight * 4);
  const { bbox } = params;
  if (!bbox) {
    return { width: targetWidth, height: targetHeight, data: canvas };
  }

  // Clamp scale ONLY if an unusually tall/wide pose would clip outside the target frame
  const maxSafeScale = Math.min((targetWidth - 12) / bbox.width, (bottomY - 6) / bbox.height);
  const finalScale = Math.min(params.scale, maxSafeScale);

  const dstW = Math.max(1, Math.round(bbox.width * finalScale));
  const dstH = Math.max(1, Math.round(bbox.height * finalScale));

  const offsetX = Math.round((targetWidth - dstW) / 2);
  let offsetY = Math.max(2, bottomY - dstH);
  if (alignmentMode === 'center') {
    // True vertical centering for aerial poses (run1..4, fall1..2, grab) so wings/tail rotate symmetrically
    offsetY = Math.max(4, Math.min(targetHeight - dstH - 4, Math.round((targetHeight - dstH) / 2)));
  } else if (alignmentMode === 'center_base') {
    // Center-base anchor for aquatic sheets so idle, swim, and custom tricks float cleanly with balanced vertical margins
    const anchorCenterY = Math.round(targetHeight * 0.52);
    const centeredY = Math.round(anchorCenterY - dstH / 2);
    offsetY = Math.max(6, Math.min(bottomY - dstH, centeredY));
  }

  for (let dy = 0; dy < dstH; dy++) {
    const outY = offsetY + dy;
    if (outY < 0 || outY >= targetHeight) continue;
    const srcY = Math.min(bbox.maxY, bbox.minY + Math.floor((dy / dstH) * bbox.height));

    for (let dx = 0; dx < dstW; dx++) {
      const outX = offsetX + dx;
      if (outX < 0 || outX >= targetWidth) continue;
      const srcX = Math.min(bbox.maxX, bbox.minX + Math.floor((dx / dstW) * bbox.width));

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

/**
 * Extracts a single detected island into a padded RGBA crop, masking out pixels belonging
 * to any OTHER island so adjacent tails/ears never bleed into this sprite's frame.
 */
function extractIsolatedIslandCrop(
  sheetRgba: Uint8Array,
  sheetWidth: number,
  sheetHeight: number,
  compMap: Int32Array,
  island: DetectedIsland,
  pad = 2
): RgbaImage {
  const memberSet = new Set(island.memberIds);
  const cropW = island.width + pad * 2;
  const cropH = island.height + pad * 2;
  const data = new Uint8Array(cropW * cropH * 4);

  for (let sy = island.minY; sy <= island.maxY; sy++) {
    if (sy < 0 || sy >= sheetHeight) continue;
    const dy = sy - island.minY + pad;
    const srcRow = sy * sheetWidth;
    const dstRow = dy * cropW;
    for (let sx = island.minX; sx <= island.maxX; sx++) {
      if (sx < 0 || sx >= sheetWidth) continue;
      const p = srcRow + sx;
      const label = compMap[p];
      // Copy pixels belonging to this island OR unlabelled interior pixels (chroma pockets inside the sprite body)
      if (label !== 0 && !memberSet.has(label)) continue;
      const sIdx = p << 2;
      if (sheetRgba[sIdx + 3] === 0) continue;
      const dIdx = (dstRow + (sx - island.minX + pad)) << 2;
      data[dIdx] = sheetRgba[sIdx];
      data[dIdx + 1] = sheetRgba[sIdx + 1];
      data[dIdx + 2] = sheetRgba[sIdx + 2];
      data[dIdx + 3] = sheetRgba[sIdx + 3];
    }
  }

  return { width: cropW, height: cropH, data };
}

/**
 * Computes a consistent per-sheet scale factor based on the MEDIAN width and height of the sheet's islands,
 * so crouched/sleeping poses stay naturally proportional and never blow up into giant frames.
 */
export function computeMedianSheetScale(
  boxes: Array<BoundingBox | null>,
  targetWidth: number,
  bottomY: number
): number {
  const valid = boxes.filter((b): b is BoundingBox => b !== null && b.width > 8 && b.height > 8);
  if (valid.length === 0) return 1;

  const medH = median(valid.map((b) => b.height));
  const medW = median(valid.map((b) => b.width));
  if (medH <= 0 || medW <= 0) return 1;

  const desiredH = Math.min(MAX_SPRITE_FILL_HEIGHT, bottomY - 24);
  const desiredW = Math.min(MAX_SPRITE_FILL_WIDTH, targetWidth - 32);
  return Math.min(desiredW / medW, desiredH / medH);
}

export const NEUTRAL_ANCHOR_BG: RgbColor = { r: 230, g: 230, b: 230 }; // #E6E6E6

export interface SheetColorStats {
  meanR: number;
  meanG: number;
  meanB: number;
  stdR: number;
  stdG: number;
  stdB: number;
  sampleCount: number;
}

const GREEN_SPECIES_KEYWORDS = [
  'sapo',
  'perereca',
  'iguana',
  'camaleao',
  'papagaio',
  'periquito',
  'louro',
  'lagarto',
  'jacare',
  'crocodilo',
  'tartaruga',
  'cagado',
  'frog',
  'toad',
  'parrot',
  'parakeet',
  'budgie',
  'chameleon',
  'lizard',
  'gecko',
  'turtle',
  'tortoise',
  'crocodile',
  'alligator',
  'dinossauro',
  'dino',
  'verde',
  'green',
];

function stripAccentsLower(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function parseHexColor(hex?: string): RgbColor | null {
  if (typeof hex !== 'string') return null;
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return null;
  const num = parseInt(match[1], 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

/**
 * Determines whether the pet is genuinely green (e.g. frog, parrot, iguana, green budgie, turtle)
 * so the green-despill filter preserves intentional green coloration instead of muting it.
 */
export function isPetNaturallyGreen(params: {
  palettePrimaryHex?: string;
  speciesLabel?: string;
  customAnimalLabel?: string;
  description?: string;
}): boolean {
  const primaryRgb = parseHexColor(params.palettePrimaryHex);
  if (primaryRgb) {
    const maxRB = Math.max(primaryRgb.r, primaryRgb.b);
    if (primaryRgb.g > maxRB + 18 && primaryRgb.g >= 65) {
      return true;
    }
  }

  const combinedText = [
    params.speciesLabel || '',
    params.customAnimalLabel || '',
    params.description || '',
  ]
    .join(' ')
    .trim();

  if (!combinedText) return false;
  const normalized = stripAccentsLower(combinedText);
  if (/\bra\b/.test(normalized)) return true;

  for (const kw of GREEN_SPECIES_KEYWORDS) {
    const pattern = new RegExp(`\\b${kw}\\b`, 'i');
    if (pattern.test(normalized)) {
      return true;
    }
  }
  return false;
}

/**
 * Removes subtle green spill / bounce reflection caused by #00FF00 chroma backgrounds
 * on gray, white, brown, cream, or dark fur by clamping G <= Math.max(R, B) + 2 on opaque pixels.
 * RGB-only: NEVER zeroes or alters the alpha channel.
 */
export function applyGreenDespill(
  rgba: Uint8Array,
  width: number,
  height: number
): Uint8Array {
  const out = new Uint8Array(rgba);
  const total = width * height;
  for (let p = 0; p < total; p++) {
    const idx = p << 2;
    if (out[idx + 3] === 0) continue;
    const r = out[idx];
    const g = out[idx + 1];
    const b = out[idx + 2];
    const maxRB = r > b ? r : b;
    if (g > maxRB) {
      out[idx + 1] = Math.min(g, maxRB + 2);
    }
  }
  return out;
}

/**
 * Computes mean and standard deviation of R, G, and B channels across opaque non-outline pixels
 * of a sheet's cleaned sprites so Sheet 2 and Sheet 3 can be equalized to Sheet 1.
 */
export function computeSheetColorStats(
  islands: Array<{ rgba: Uint8Array; width: number; height: number }>
): SheetColorStats {
  const collectStats = (minMaxChannel: number): SheetColorStats => {
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let count = 0;

    for (const item of islands) {
      const total = item.width * item.height;
      for (let p = 0; p < total; p++) {
        const idx = p << 2;
        if (item.rgba[idx + 3] === 0) continue;
        const r = item.rgba[idx];
        const g = item.rgba[idx + 1];
        const b = item.rgba[idx + 2];
        const maxC = r > g ? (r > b ? r : b) : g > b ? g : b;
        if (maxC < minMaxChannel) continue;
        sumR += r;
        sumG += g;
        sumB += b;
        count++;
      }
    }

    if (count === 0) {
      return { meanR: 0, meanG: 0, meanB: 0, stdR: 0, stdG: 0, stdB: 0, sampleCount: 0 };
    }

    const meanR = sumR / count;
    const meanG = sumG / count;
    const meanB = sumB / count;

    let varR = 0;
    let varG = 0;
    let varB = 0;

    for (const item of islands) {
      const total = item.width * item.height;
      for (let p = 0; p < total; p++) {
        const idx = p << 2;
        if (item.rgba[idx + 3] === 0) continue;
        const r = item.rgba[idx];
        const g = item.rgba[idx + 1];
        const b = item.rgba[idx + 2];
        const maxC = r > g ? (r > b ? r : b) : g > b ? g : b;
        if (maxC < minMaxChannel) continue;
        const dr = r - meanR;
        const dg = g - meanG;
        const db = b - meanB;
        varR += dr * dr;
        varG += dg * dg;
        varB += db * db;
      }
    }

    return {
      meanR: Number(meanR.toFixed(3)),
      meanG: Number(meanG.toFixed(3)),
      meanB: Number(meanB.toFixed(3)),
      stdR: Number(Math.sqrt(varR / count).toFixed(3)),
      stdG: Number(Math.sqrt(varG / count).toFixed(3)),
      stdB: Number(Math.sqrt(varB / count).toFixed(3)),
      sampleCount: count,
    };
  };

  // Exclude near-black 1px outlines so coat/fur statistics drive the color equalization
  const interior = collectStats(38);
  if (interior.sampleCount >= 64) {
    return interior;
  }
  return collectStats(0);
}

export function isValidSheetColorStats(stats: unknown): stats is SheetColorStats {
  if (!stats || typeof stats !== 'object') return false;
  const s = stats as Partial<SheetColorStats>;
  return (
    typeof s.meanR === 'number' &&
    Number.isFinite(s.meanR) &&
    typeof s.meanG === 'number' &&
    Number.isFinite(s.meanG) &&
    typeof s.meanB === 'number' &&
    Number.isFinite(s.meanB) &&
    typeof s.stdR === 'number' &&
    Number.isFinite(s.stdR) &&
    typeof s.stdG === 'number' &&
    Number.isFinite(s.stdG) &&
    typeof s.stdB === 'number' &&
    Number.isFinite(s.stdB) &&
    typeof s.sampleCount === 'number' &&
    Number.isFinite(s.sampleCount) &&
    s.sampleCount >= 32
  );
}

/**
 * Smoothly adjusts R, G, and B channel gain and offset of a sprite so Sheet 2 and Sheet 3
 * match Sheet 1's color temperature, brightness, and saturation without altering crisp dark 1px outlines.
 */
export function equalizeRgbaToReferenceStats(
  rgba: Uint8Array,
  width: number,
  height: number,
  srcStats: SheetColorStats,
  refStats: SheetColorStats,
  applyDespillAfter = true
): Uint8Array {
  if (srcStats.sampleCount < 32 || refStats.sampleCount < 32) {
    return new Uint8Array(rgba);
  }

  const clampRange = (v: number, lo: number, hi: number) =>
    v < lo ? lo : v > hi ? hi : v;

  const computeChannelTransform = (
    srcMean: number,
    srcStd: number,
    refMean: number,
    refStd: number
  ) => {
    const safeRefStd = Math.max(10, refStd);
    const safeSrcStd = Math.max(10, srcStd);
    const rawGain = safeRefStd / safeSrcStd;
    const clampedGain = clampRange(rawGain, 0.84, 1.18);
    const gain = 1 + (clampedGain - 1) * 0.72;
    const meanDelta = clampRange(refMean - srcMean, -36, 36) * 0.9;
    const targetMean = srcMean + meanDelta;
    return { srcMean, gain, targetMean };
  };

  const tR = computeChannelTransform(srcStats.meanR, srcStats.stdR, refStats.meanR, refStats.stdR);
  const tG = computeChannelTransform(srcStats.meanG, srcStats.stdG, refStats.meanG, refStats.stdG);
  const tB = computeChannelTransform(srcStats.meanB, srcStats.stdB, refStats.meanB, refStats.stdB);

  const out = new Uint8Array(rgba);
  const total = width * height;

  for (let p = 0; p < total; p++) {
    const idx = p << 2;
    if (out[idx + 3] === 0) continue;

    const r = out[idx];
    const g = out[idx + 1];
    const b = out[idx + 2];
    const maxC = r > g ? (r > b ? r : b) : g > b ? g : b;

    // Keep dark 1px outlines untouched; smoothly ramp full transfer between luminance 34..58
    if (maxC <= 34) continue;
    const weight = maxC >= 58 ? 1 : (maxC - 34) / 24;

    const targetR = (r - tR.srcMean) * tR.gain + tR.targetMean;
    const targetG = (g - tG.srcMean) * tG.gain + tG.targetMean;
    const targetB = (b - tB.srcMean) * tB.gain + tB.targetMean;

    const adjR = clampByte(r + (targetR - r) * weight);
    let adjG = clampByte(g + (targetG - g) * weight);
    const adjB = clampByte(b + (targetB - b) * weight);

    if (applyDespillAfter) {
      const maxRB = adjR > adjB ? adjR : adjB;
      if (adjG > maxRB) {
        adjG = Math.min(adjG, maxRB + 2);
      }
    }

    out[idx] = adjR;
    out[idx + 1] = adjG;
    out[idx + 2] = adjB;
  }

  return out;
}

/**
 * Composites cleaned transparent sprites onto a solid neutral light-gray (#EFEFEF) canvas
 * and JPEG-encodes at <= maxWidth (default 768px) so Sheet 2 and Sheet 3 receive a zero-green
 * visual reference anchor that prevents chroma green spill across sheets.
 */
export function createNeutralAnchorJpegFromFrames(
  frames: RgbaImage[],
  cols: number,
  rows: number,
  maxWidth = 768,
  quality = 82
): {
  base64: string;
  mimeType: 'image/jpeg';
  width: number;
  height: number;
} {
  const safeCols = Math.max(1, cols);
  const safeRows = Math.max(1, rows);
  const cellW = frames[0]?.width || TARGET_FRAME_WIDTH;
  const cellH = frames[0]?.height || TARGET_FRAME_HEIGHT;
  const pad = 16;

  const fullW = safeCols * cellW + (safeCols + 1) * pad;
  const fullH = safeRows * cellH + (safeRows + 1) * pad;
  const fullRgba = new Uint8Array(fullW * fullH * 4);

  // Fill entire anchor canvas with solid neutral light-gray (#EFEFEF)
  for (let i = 0; i < fullW * fullH; i++) {
    const idx = i << 2;
    fullRgba[idx] = NEUTRAL_ANCHOR_BG.r;
    fullRgba[idx + 1] = NEUTRAL_ANCHOR_BG.g;
    fullRgba[idx + 2] = NEUTRAL_ANCHOR_BG.b;
    fullRgba[idx + 3] = 255;
  }

  for (let i = 0; i < frames.length && i < safeCols * safeRows; i++) {
    const frame = frames[i];
    const col = i % safeCols;
    const row = Math.floor(i / safeCols);
    const dstOriginX = pad + col * (cellW + pad);
    const dstOriginY = pad + row * (cellH + pad);

    for (let y = 0; y < frame.height; y++) {
      const outY = dstOriginY + y;
      if (outY < 0 || outY >= fullH) continue;
      for (let x = 0; x < frame.width; x++) {
        const outX = dstOriginX + x;
        if (outX < 0 || outX >= fullW) continue;
        const si = (y * frame.width + x) << 2;
        const a = frame.data[si + 3];
        if (a === 0) continue;
        const di = (outY * fullW + outX) << 2;
        if (a >= 250) {
          fullRgba[di] = frame.data[si];
          fullRgba[di + 1] = frame.data[si + 1];
          fullRgba[di + 2] = frame.data[si + 2];
          fullRgba[di + 3] = 255;
        } else {
          const alpha = a / 255;
          const inv = 1 - alpha;
          fullRgba[di] = clampByte(frame.data[si] * alpha + NEUTRAL_ANCHOR_BG.r * inv);
          fullRgba[di + 1] = clampByte(frame.data[si + 1] * alpha + NEUTRAL_ANCHOR_BG.g * inv);
          fullRgba[di + 2] = clampByte(frame.data[si + 2] * alpha + NEUTRAL_ANCHOR_BG.b * inv);
          fullRgba[di + 3] = 255;
        }
      }
    }
  }

  const scale = fullW > maxWidth ? maxWidth / fullW : 1;
  const dstW = Math.max(1, Math.round(fullW * scale));
  const dstH = Math.max(1, Math.round(fullH * scale));
  const dst = new Uint8Array(dstW * dstH * 4);

  for (let y = 0; y < dstH; y++) {
    const sy = Math.min(fullH - 1, Math.floor((y / dstH) * fullH));
    for (let x = 0; x < dstW; x++) {
      const sx = Math.min(fullW - 1, Math.floor((x / dstW) * fullW));
      const si = (sy * fullW + sx) << 2;
      const di = (y * dstW + x) << 2;
      dst[di] = fullRgba[si];
      dst[di + 1] = fullRgba[si + 1];
      dst[di + 2] = fullRgba[si + 2];
      dst[di + 3] = 255;
    }
  }

  const encoded = jpeg.encode({ data: Buffer.from(dst), width: dstW, height: dstH }, quality);
  return {
    base64: Buffer.from(encoded.data).toString('base64'),
    mimeType: 'image/jpeg',
    width: dstW,
    height: dstH,
  };
}

/**
 * Slices a generated sprite sheet into individual high-definition 220x180px transparent PNGs
 * using full-sheet chroma-key removal + connected-components island detection (NOT rigid grid division):
 * 1. Global chroma-key detection + exterior flood-fill across the ENTIRE sheet.
 * 2. Connected components with ~5px morphological dilation on detection mask -> exact bounding boxes.
 * 3. Nearby fragment merging + <2% noise removal + valley-projection split for touching double-islands.
 * 4. Row clustering (centerY tolerance = 0.5 * avgHeight) + left-to-right ordering -> poseNames mapping.
 * 5. Per-island interior pocket removal + 1px anti-halo cleanup + green despill + optional RGB equalization + consistent median-based scaling to 220x180px.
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
  dilationRadius?: number;
  alignmentMode?: 'bottom' | 'center_base';
  locomotionType?: LocomotionType;
  isNaturallyGreen?: boolean;
  referenceColorStats?: SheetColorStats;
  generateNeutralAnchor?: boolean;
  neutralAnchorMaxWidth?: number;
}): {
  sprites: GeneratedSpriteAsset[];
  metrics: SheetProcessingMetrics;
  colorStats: SheetColorStats;
  neutralAnchor?: {
    base64: string;
    mimeType: 'image/jpeg';
    width: number;
    height: number;
  };
} {
  const targetWidth = params.targetWidth ?? TARGET_FRAME_WIDTH;
  const targetHeight = params.targetHeight ?? TARGET_FRAME_HEIGHT;
  const bottomY = params.bottomY ?? Math.max(8, targetHeight - 2);
  const alignmentMode = params.alignmentMode ?? 'bottom';
  const isNaturallyGreen = Boolean(params.isNaturallyGreen);

  const fullSheet = decodeImageRgba(params.imageBuffer);
  const sheetBg = detectCellBackground(fullSheet);
  const shouldDespill = !isNaturallyGreen && sheetBg.mode === 'green';

  // 1. Remove exterior chroma background across the ENTIRE sheet (with 4px outer border cleanup)
  const { rgba: sheetRgba, fgMask } = removeGlobalSheetChroma(fullSheet, sheetBg, isNaturallyGreen);

  // 1b. Rule 1 — Locate horizontal & vertical empty background valleys between rows & columns
  const safeCols = Math.max(1, params.cols);
  const safeRows = Math.max(1, params.rows);
  const valleySeams = findValleyGridSeams(
    fgMask,
    fullSheet.width,
    fullSheet.height,
    safeCols,
    safeRows
  );
  const maxCellBoundW =
    safeCols > 1 ? (fullSheet.width / safeCols) * MAX_ISLAND_CELL_MULTIPLIER : Number.POSITIVE_INFINITY;
  const maxCellBoundH =
    safeRows > 1 ? (fullSheet.height / safeRows) * MAX_ISLAND_CELL_MULTIPLIER : Number.POSITIVE_INFINITY;

  // 2. Detect whole sprite islands via connected components (+ 1.45x cell cap & valley split)
  const { islands, compMap, splitCount } = detectSpriteIslands({
    fgMask,
    width: fullSheet.width,
    height: fullSheet.height,
    expectedCount: params.poseNames.length,
    cols: safeCols,
    rows: safeRows,
    dilationRadius: params.dilationRadius,
  });

  // 2b. Anchor each whole island to its nearest (row, col) grid slot without cropping heads/paws
  //     and without shifting subsequent pose indices if one slot is absent
  const slotAssignments = assignIslandsToGridSlots({
    islands,
    poseNames: params.poseNames,
    cols: safeCols,
    rows: safeRows,
    sheetWidth: fullSheet.width,
    sheetHeight: fullSheet.height,
  });

  // 3. Extract each isolated island (clamping to valley cell window if oversized), remove interior chroma pockets,
  //    apply clean 1px anti-halo, wing-preserving speckle cleanup, micro-hole restoration & optional green despill
  const cleanedIslands: Array<{
    name: string;
    rgba: Uint8Array;
    width: number;
    height: number;
    bbox: BoundingBox | null;
    opaquePixels: number;
  }> = [];

  for (const assigned of slotAssignments) {
    let island = assigned.island;
    const slotRow = Math.floor(assigned.slotIndex / safeCols);
    const slotCol = assigned.slotIndex % safeCols;

    // Double anti-mega-island lock (Rule 1): if an island STILL exceeds 1.45x expected cell W/H,
    // force-crop to the adaptive valley cell rectangle and clean the cell border edges.
    const forcedCellCrop = island.width > maxCellBoundW || island.height > maxCellBoundH;
    if (forcedCellCrop) {
      const cellMinX = valleySeams.xSeams[Math.min(slotCol, valleySeams.xSeams.length - 2)] ?? 0;
      const cellMaxX =
        (valleySeams.xSeams[Math.min(slotCol + 1, valleySeams.xSeams.length - 1)] ?? fullSheet.width) - 1;
      const cellMinY = valleySeams.ySeams[Math.min(slotRow, valleySeams.ySeams.length - 2)] ?? 0;
      const cellMaxY =
        (valleySeams.ySeams[Math.min(slotRow + 1, valleySeams.ySeams.length - 1)] ?? fullSheet.height) - 1;
      island = createIslandFromBounds(
        island.id,
        Math.max(island.minX, cellMinX),
        Math.max(island.minY, cellMinY),
        Math.min(island.maxX, cellMaxX),
        Math.min(island.maxY, cellMaxY),
        island.fgPixels,
        island.memberIds
      );
    }

    const rawCrop = extractIsolatedIslandCrop(
      sheetRgba,
      fullSheet.width,
      fullSheet.height,
      compMap,
      island,
      2
    );
    if (forcedCellCrop) {
      clearOuterBorderMargin(rawCrop.data, null, rawCrop.width, rawCrop.height, 2);
    }

    const noPockets = removeChromaBackgroundAndPockets(rawCrop, sheetBg, isNaturallyGreen);
    const antiHalo = applyAntiHaloAndCleanAlpha(noPockets, rawCrop.width, rawCrop.height, sheetBg);
    const unspeckled = removeStraySpeckles(antiHalo, rawCrop.width, rawCrop.height);
    const solidified = fillAccidentalMicroHoles(
      unspeckled,
      rawCrop.data,
      rawCrop.width,
      rawCrop.height,
      12
    );
    const clean = shouldDespill
      ? applyGreenDespill(solidified, rawCrop.width, rawCrop.height)
      : solidified;
    const bbox = extractOpaqueBoundingBox(clean, rawCrop.width, rawCrop.height);
    const opaquePixels = countOpaquePixels(clean, rawCrop.width, rawCrop.height);

    // Rule 6: Discard empty/corrupted frames (< 22 opaque pixels) so valid same-family fallbacks can take over
    if (!bbox || opaquePixels < MIN_VALID_SPRITE_PIXELS) {
      continue;
    }

    cleanedIslands.push({
      name: assigned.poseName,
      rgba: clean,
      width: rawCrop.width,
      height: rawCrop.height,
      bbox,
      opaquePixels,
    });
  }

  // 3b. Compute per-sheet opaque RGB statistics and equalize Sheet 2 / Sheet 3 toward Sheet 1 when provided
  let colorStats = computeSheetColorStats(cleanedIslands);
  if (isValidSheetColorStats(params.referenceColorStats) && colorStats.sampleCount >= 32) {
    for (let i = 0; i < cleanedIslands.length; i++) {
      cleanedIslands[i].rgba = equalizeRgbaToReferenceStats(
        cleanedIslands[i].rgba,
        cleanedIslands[i].width,
        cleanedIslands[i].height,
        colorStats,
        params.referenceColorStats,
        shouldDespill
      );
    }
    colorStats = computeSheetColorStats(cleanedIslands);
  }

  // 4. Consistent per-sheet scale factor based on median island width/height
  const appliedScale = computeMedianSheetScale(
    cleanedIslands.map((c) => c.bbox),
    targetWidth,
    bottomY
  );

  // 5. Rule 6 — Frame every valid sprite in 268x198px (preserving exact aspect ratio):
  //    - Ground poses (idle, walk, terrestrial run, stretch, sleep, crouch, stalk, happy) align to bottom_y = canvasHeight - 2
  //    - Aerial/suspended poses (grab, fall1, fall2, and flyer run1..4 / fly1..4) center geometrically so wings never clip at the top
  //    - Aquatic sheets keep center_base alignment for swimming/idle and center for grab/fall
  const alignedFrames: RgbaImage[] = [];
  const validSpriteMap = new Map<string, GeneratedSpriteAsset>();

  for (const item of cleanedIslands) {
    const isTerrestrialGroundedRun =
      (params.locomotionType === 'quadruped' || params.locomotionType === 'crawler') &&
      /^run[1-4]$/i.test(item.name);
    const isFlyerAerial = params.locomotionType === 'flyer' && isAerialPoseName(item.name);
    const isAlwaysCentered = /^(grab|fall[1-2])$/i.test(item.name);

    let poseAlignment: 'bottom' | 'center_base' | 'center';
    if (isFlyerAerial || isAlwaysCentered) {
      poseAlignment = 'center';
    } else if (alignmentMode === 'center_base') {
      poseAlignment = 'center_base';
    } else if (isAerialPoseName(item.name) && !isTerrestrialGroundedRun) {
      poseAlignment = 'center';
    } else {
      poseAlignment = 'bottom';
    }

    const aligned = alignAndScaleFrame({
      rgba: item.rgba,
      srcWidth: item.width,
      srcHeight: item.height,
      bbox: item.bbox,
      scale: appliedScale,
      targetWidth,
      targetHeight,
      bottomY,
      alignmentMode: poseAlignment,
    });
    alignedFrames.push(aligned);
    const pngBuffer = encodeRgbaToPngBuffer(aligned);
    validSpriteMap.set(item.name, {
      name: item.name,
      width: targetWidth,
      height: targetHeight,
      bottomY,
      sheet: params.sheet,
      dataUrl: `data:image/png;base64,${pngBuffer.toString('base64')}`,
    });
  }

  // 5b. Rule 6 — Anti-corruption same-family fallback for missing/invalid walk1..4, run1..4, and sleep2
  //     (NEVER falls back to idle1 or sit_front!)
  const sprites: GeneratedSpriteAsset[] = [];
  for (const poseName of params.poseNames) {
    const existing = validSpriteMap.get(poseName);
    if (existing) {
      sprites.push(existing);
      continue;
    }
    const fallbackSourceName = resolveSafePoseFallback(poseName, validSpriteMap.keys());
    if (fallbackSourceName) {
      const sourceSprite = validSpriteMap.get(fallbackSourceName);
      if (sourceSprite) {
        sprites.push({
          ...sourceSprite,
          name: poseName,
        });
      }
    }
  }

  const neutralAnchor =
    params.generateNeutralAnchor && alignedFrames.length > 0
      ? createNeutralAnchorJpegFromFrames(
          alignedFrames,
          safeCols,
          safeRows,
          params.neutralAnchorMaxWidth ?? 768,
          82
        )
      : undefined;

  return {
    sprites,
    metrics: {
      frameWidth: targetWidth,
      frameHeight: targetHeight,
      bottomY,
      appliedScale: Number(appliedScale.toFixed(4)),
      spriteCount: sprites.length,
      detectedBgHex: sheetBg.hex,
      detectedIslands: islands.length,
      splitCount,
    },
    colorStats,
    neutralAnchor,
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
 * Downscales & JPEG-encodes a generated sheet into a compact preview/visual anchor
 * (~150-350 KB) so Sheet 2/3 requests and debug inspection stay well below Vercel payload limits.
 */
export function createCompactAnchorJpeg(
  imageBuffer: Buffer,
  maxDimension = 1024,
  quality = 86
): {
  base64: string;
  mimeType: 'image/jpeg';
} {
  const src = decodeImageRgba(imageBuffer);
  const longest = Math.max(src.width, src.height);
  const scale = longest > maxDimension ? maxDimension / longest : 1;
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

  const safeQuality = Math.min(95, Math.max(50, Math.round(quality)));
  const encoded = jpeg.encode({ data: Buffer.from(dst), width: dstW, height: dstH }, safeQuality);
  return {
    base64: Buffer.from(encoded.data).toString('base64'),
    mimeType: 'image/jpeg',
  };
}

/**
 * Server-side safety net for Sheet 2/3 (and preview) visual anchors:
 * Inspects an incoming base64 reference image; if its border still has a vivid chroma green (#00FF00)
 * or chroma magenta (#FF00FF) background, strips the exterior chroma and composites the clean sprites
 * onto solid neutral light-gray (#E6E6E6) JPEG so Gemini never absorbs chroma color spill across sheets.
 * If the anchor is already neutral (e.g. pre-composited on #E6E6E6), returns it untouched with minimal cost.
 */
export function ensureNeutralAnchorJpeg(
  base64: string,
  mimeType: string,
  maxWidth = 768,
  quality = 82
): {
  base64: string;
  mimeType: string;
  sanitized: boolean;
  detectedMode?: ChromaMode;
} {
  const cleanBase64 = String(base64 || '')
    .replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '')
    .trim();
  if (!cleanBase64 || cleanBase64.length < 32) {
    return { base64: cleanBase64, mimeType, sanitized: false };
  }

  let decoded: RgbaImage;
  try {
    decoded = decodeImageRgba(Buffer.from(cleanBase64, 'base64'));
  } catch {
    return { base64: cleanBase64, mimeType, sanitized: false };
  }

  const bg = detectCellBackground(decoded);
  if (bg.mode !== 'green' && bg.mode !== 'magenta') {
    return { base64: cleanBase64, mimeType, sanitized: false, detectedMode: bg.mode };
  }

  const { rgba } = removeGlobalSheetChroma(decoded, bg, false);
  const total = decoded.width * decoded.height;
  const composited = new Uint8Array(total * 4);

  for (let p = 0; p < total; p++) {
    const idx = p << 2;
    const a = rgba[idx + 3];
    if (a < 24) {
      composited[idx] = NEUTRAL_ANCHOR_BG.r;
      composited[idx + 1] = NEUTRAL_ANCHOR_BG.g;
      composited[idx + 2] = NEUTRAL_ANCHOR_BG.b;
      composited[idx + 3] = 255;
    } else if (a >= 250) {
      composited[idx] = rgba[idx];
      composited[idx + 1] = rgba[idx + 1];
      composited[idx + 2] = rgba[idx + 2];
      composited[idx + 3] = 255;
    } else {
      const alpha = a / 255;
      const inv = 1 - alpha;
      composited[idx] = clampByte(rgba[idx] * alpha + NEUTRAL_ANCHOR_BG.r * inv);
      composited[idx + 1] = clampByte(rgba[idx + 1] * alpha + NEUTRAL_ANCHOR_BG.g * inv);
      composited[idx + 2] = clampByte(rgba[idx + 2] * alpha + NEUTRAL_ANCHOR_BG.b * inv);
      composited[idx + 3] = 255;
    }
  }

  const longest = Math.max(decoded.width, decoded.height);
  const scale = longest > maxWidth ? maxWidth / longest : 1;
  const dstW = Math.max(1, Math.round(decoded.width * scale));
  const dstH = Math.max(1, Math.round(decoded.height * scale));
  const dst = new Uint8Array(dstW * dstH * 4);

  for (let y = 0; y < dstH; y++) {
    const sy = Math.min(decoded.height - 1, Math.floor((y / dstH) * decoded.height));
    for (let x = 0; x < dstW; x++) {
      const sx = Math.min(decoded.width - 1, Math.floor((x / dstW) * decoded.width));
      const si = (sy * decoded.width + sx) << 2;
      const di = (y * dstW + x) << 2;
      dst[di] = composited[si];
      dst[di + 1] = composited[si + 1];
      dst[di + 2] = composited[si + 2];
      dst[di + 3] = 255;
    }
  }

  const safeQuality = Math.min(95, Math.max(50, Math.round(quality)));
  const encoded = jpeg.encode({ data: Buffer.from(dst), width: dstW, height: dstH }, safeQuality);
  return {
    base64: Buffer.from(encoded.data).toString('base64'),
    mimeType: 'image/jpeg',
    sanitized: true,
    detectedMode: bg.mode,
  };
}
