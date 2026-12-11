import { PNG } from 'pngjs';
import type { PetPalette } from './types.js';

export const COLORED_ANCHOR_SATURATION_THRESHOLD = 0.18;
export const GRAY_MANNEQUIN_MAX_SATURATION = 0.08;
export const GRAY_MANNEQUIN_MIN_BRIGHTNESS = 0.42;
export const GRAY_MANNEQUIN_MAX_BRIGHTNESS = 0.92;
export const COLORED_SIBLING_MIN_SATURATION = 0.12;

export const MANNEQUIN_BRIGHT_NEUTRAL_LUM_THRESHOLD = 195;
export const MANNEQUIN_BRIGHT_NEUTRAL_SAT_THRESHOLD = 0.12;
export const MANNEQUIN_DARK_FUR_MIN_LUM = 45;
export const MANNEQUIN_DARK_FUR_MAX_LUM = 135;
export const MANNEQUIN_COLORED_SAT_THRESHOLD = 0.18;
export const MANNEQUIN_OUTLINE_LUM_THRESHOLD = 55;

export const MANNEQUIN_BRIGHT_NEUTRAL_RATIO_FAIL = 0.78;
export const MANNEQUIN_DARK_FUR_RATIO_FAIL = 0.08;
export const MANNEQUIN_COLORED_RATIO_FAIL = 0.06;

export const MANNEQUIN_MID_GRAY_MIN_LUM = 130;
export const MANNEQUIN_MID_GRAY_MAX_LUM = 220;
export const MANNEQUIN_MID_GRAY_MAX_SAT = 0.09;
export const MANNEQUIN_MID_GRAY_RATIO_FAIL = 0.72;
export const MANNEQUIN_MID_GRAY_DARK_FUR_MAX = 0.25;

export const CLIPPED_VERTICAL_EDGE_RATIO_FAIL = 0.34;
export const CLIPPED_VERTICAL_EDGE_MIN_RUN_PX = 32;

export const HALF_CYCLE_LUMINANCE_MAX_DELTA = 35;

export interface SpriteColorMetrics {
  meanSaturation: number;
  meanBrightness: number;
  opaquePixelCount: number;
  /** Percentage [0..1] of non-outline opaque pixels that are bright neutral white/light-gray (lum > 195 && sat < 0.12) */
  brightNeutralRatio: number;
  /** Percentage [0..1] of non-outline opaque pixels that are flat medium-gray mannequin tone (130 <= lum <= 220 && sat < 0.09) */
  flatGrayMannequinRatio?: number;
  /** Percentage [0..1] of non-outline opaque pixels with dark fur luminance (45 <= lum <= 135) */
  darkFurRatio: number;
  /** Percentage [0..1] of non-outline opaque pixels with saturated color (sat > 0.18) */
  coloredRatio: number;
  /** Mean perceived luminance [0..255] over non-outline body pixels */
  meanLuminance: number;
  /** Mean perceived luminance [0..255] over central torso region (20%-80% X, 20%-75% Y of opaque bbox) */
  torsoMeanLuminance: number;
}

export interface SpriteCellColorMetric extends SpriteColorMetrics {
  name: string;
}

export interface GrayMannequinDetectionResult {
  anchorIsColored: boolean;
  suspectPoses: string[];
  coloredSiblingCount: number;
}

export interface UnrecoloredMannequinSheetResult {
  expectedDarkOrColored: boolean;
  failedRecolor: boolean;
  sheetAverageFailed: boolean;
  suspectPoses: string[];
  idle1PassedMannequinCheck: boolean;
  validAnchorPoseName: string | null;
  sheetMeanTorsoLuminance: number;
  torsoLuminanceByPose: Record<string, number>;
}

export interface HalfCycleLuminanceComparisonResult {
  brightnessMismatch: boolean;
  delta: number;
  referenceLuminance: number;
  sheetLuminance: number;
}

export interface SpriteCanvasLike {
  width: number;
  height: number;
  data: Uint8Array | Uint8ClampedArray | Buffer;
}

const DARK_OR_COLORED_COAT_RE =
  /(pret[oa]|negr[oa]|frajola|tuxedo|bicolor|tricolor|malhad[oa]|rajad[oa]|tigrad[oa]|tabby|calico|c[áa]lico|escaminha|tortie|marrom|castanh[oa]|chocolat|caramel|laranja|ruiv[oa]|dourad[oa]|amarel[oa]|siam[eê]s|cinza[\s-]?escuro|chumbo|grafite|creme|bege|canela|vermelh[oa]|azul|verde|black|dark|charcoal|brown|orange|ginger|golden|spotted|striped|brindle|cream|fawn|tan|red|blue|green|seal\s*point)/i;

const SOLID_PURE_WHITE_RE =
  /(100%\s*branc[oa]|todo\s+branc[oa]|toda\s+branc[oa]|totalmente\s+branc[oa]|inteir[oa]\s+branc[oa]|branc[oa]\s+liso|branc[oa]\s+puro|solid\s+white|all[\s-]?white|pure\s+white|completely\s+white|entirely\s+white)/i;

const EXPECTED_GRAY_COAT_RE =
  /\b(cinza|cinzent[oa]|prata|pratead[oa]|chumbo|grafite|azul[\s-]?russo|russian\s*blue|british\s*shorthair|gray|grey|silver|ash|slate)\b/i;

/**
 * Returns true if the customer's pet is genuinely expected to have a gray/silver coat
 * (so we never falsely flag a real gray cat as an unpainted medium-gray mannequin).
 */
export function isExpectedGrayCoat(params: {
  palette?: Partial<PetPalette>;
  dominantColors?: string[];
  characterSheet?: string;
  description?: string;
  visualTraits?: string[];
}): boolean {
  const combinedText = [
    params.characterSheet || '',
    params.description || '',
    ...(Array.isArray(params.visualTraits) ? params.visualTraits : []),
  ]
    .join(' ')
    .trim();

  if (combinedText && EXPECTED_GRAY_COAT_RE.test(combinedText)) {
    return true;
  }

  const coatHexes: string[] = [];
  if (params.palette?.primary) coatHexes.push(params.palette.primary);
  if (Array.isArray(params.dominantColors) && params.dominantColors[0]) {
    coatHexes.push(params.dominantColors[0]);
  }
  for (const hex of coatHexes) {
    const rgb = parseHexToRgb(hex);
    if (!rgb) continue;
    const lum = rgbLuminance255(rgb[0], rgb[1], rgb[2]);
    const sat = rgbSaturation01(rgb[0], rgb[1], rgb[2]);
    if (lum >= 110 && lum <= 205 && sat < 0.12) {
      return true;
    }
  }
  return false;
}

function parseHexToRgb(hex: string): [number, number, number] | null {
  if (typeof hex !== 'string') return null;
  const cleaned = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) return null;
  return [
    parseInt(cleaned.slice(0, 2), 16),
    parseInt(cleaned.slice(2, 4), 16),
    parseInt(cleaned.slice(4, 6), 16),
  ];
}

function rgbLuminance255(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function rgbSaturation01(r: number, g: number, b: number): number {
  const rf = r / 255;
  const gf = g / 255;
  const bf = b / 255;
  const cMax = Math.max(rf, gf, bf);
  const cMin = Math.min(rf, gf, bf);
  return cMax > 0 ? (cMax - cMin) / cMax : 0;
}

/**
 * Determines from the customer's REAL multimodal analysis / palette / coat description
 * (NEVER from the generated idle1 sprite!) whether the customer's pet is expected to have
 * dark, tuxedo/bicolor, tabby, or colored fur (i.e. NOT a 100% solid pure-white pet).
 */
export function isExpectedDarkOrColoredPet(params: {
  palette?: Partial<PetPalette>;
  dominantColors?: string[];
  characterSheet?: string;
  description?: string;
  visualTraits?: string[];
  photoMeanLuminance?: number;
}): boolean {
  const combinedText = [
    params.characterSheet || '',
    params.description || '',
    ...(Array.isArray(params.visualTraits) ? params.visualTraits : []),
  ]
    .join(' ')
    .trim();

  // Check real dominant / palette coat hexes (ignore eye/accessory-only if coat hexes are explicitly white)
  const coatHexes: string[] = [];
  if (Array.isArray(params.dominantColors)) {
    coatHexes.push(...params.dominantColors);
  }
  if (params.palette?.primary) coatHexes.push(params.palette.primary);
  if (params.palette?.secondary) coatHexes.push(params.palette.secondary);

  let parsedHexCount = 0;
  let hasDarkOrColoredHex = false;
  for (const hex of coatHexes) {
    const rgb = parseHexToRgb(hex);
    if (!rgb) continue;
    parsedHexCount++;
    const lum = rgbLuminance255(rgb[0], rgb[1], rgb[2]);
    const sat = rgbSaturation01(rgb[0], rgb[1], rgb[2]);
    // Dark coat (black, charcoal, tuxedo, dark gray, dark brown) OR clearly colored coat (orange, ginger, beige, cream, tan, etc.)
    if (lum < 165 || (sat > 0.16 && lum < 238)) {
      hasDarkOrColoredHex = true;
      break;
    }
  }

  if (hasDarkOrColoredHex) {
    return true;
  }

  if (combinedText && DARK_OR_COLORED_COAT_RE.test(combinedText)) {
    return true;
  }

  if (typeof params.photoMeanLuminance === 'number' && Number.isFinite(params.photoMeanLuminance)) {
    if (params.photoMeanLuminance < 165) {
      return true;
    }
  }

  if (combinedText && SOLID_PURE_WHITE_RE.test(combinedText)) {
    return false;
  }

  // If we parsed coat hexes and ALL of them are bright neutral white/near-white (e.g. #ffffff / #f3f4f6)
  // and no dark/colored coat keywords appeared, treat as genuinely white pet
  if (parsedHexCount > 0) {
    return false;
  }

  // Default conservative: expect real fur recoloring unless explicitly pure white
  return true;
}

/**
 * Measures HSV saturation, HSV brightness, perceived luminance (full & central torso),
 * and the exact anti-mannequin pixel ratios over opaque pixels of a cropped PNG/RGBA sprite.
 * Excludes 1px dark outlines (pitch-black lum < 45 OR border pixels touching transparency with lum <= 55)
 * while preserving interior dark/black fur (45 <= lum <= 135) so black & tuxedo pets are measured accurately.
 */
export function measureRgbaSpriteColorMetrics(sprite: SpriteCanvasLike): SpriteColorMetrics {
  const { width, height, data } = sprite;
  const totalPixels = width * height;

  let minX = width;
  let maxX = -1;
  let minY = height;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[((y * width + x) << 2) + 3] >= 128) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY || totalPixels <= 0) {
    return {
      meanSaturation: 0,
      meanBrightness: 0,
      opaquePixelCount: 0,
      brightNeutralRatio: 0,
      darkFurRatio: 0,
      coloredRatio: 0,
      meanLuminance: 0,
      torsoMeanLuminance: 0,
    };
  }

  const bboxW = Math.max(1, maxX - minX + 1);
  const bboxH = Math.max(1, maxY - minY + 1);
  const torsoMinX = minX + Math.floor(bboxW * 0.2);
  const torsoMaxX = minX + Math.ceil(bboxW * 0.8);
  const torsoMinY = minY + Math.floor(bboxH * 0.2);
  const torsoMaxY = minY + Math.ceil(bboxH * 0.75);

  let bodyCount = 0;
  let bodySatSum = 0;
  let bodyValSum = 0;
  let bodyLumSum = 0;

  let mannequinDenomCount = 0;
  let brightNeutralCount = 0;
  let flatGrayMannequinCount = 0;
  let darkFurCount = 0;
  let coloredCount = 0;

  let torsoCount = 0;
  let torsoLumSum = 0;
  let torsoAllOpaqueCount = 0;
  let torsoAllOpaqueLumSum = 0;

  let allOpaqueCount = 0;
  let allSatSum = 0;
  let allValSum = 0;
  let allLumSum = 0;

  const isBorderOpaquePixel = (x: number, y: number): boolean => {
    if (x === 0 || y === 0 || x === width - 1 || y === height - 1) return true;
    const up = data[(((y - 1) * width + x) << 2) + 3];
    const down = data[(((y + 1) * width + x) << 2) + 3];
    const left = data[((y * width + (x - 1)) << 2) + 3];
    const right = data[((y * width + (x + 1)) << 2) + 3];
    return up < 128 || down < 128 || left < 128 || right < 128;
  };

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const idx = (y * width + x) << 2;
      const a = data[idx + 3];
      if (a < 128) continue;

      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const rf = r / 255;
      const gf = g / 255;
      const bf = b / 255;
      const cMax = Math.max(rf, gf, bf);
      const cMin = Math.min(rf, gf, bf);
      const sat = cMax > 0 ? (cMax - cMin) / cMax : 0;
      const lum = rgbLuminance255(r, g, b);

      allOpaqueCount++;
      allSatSum += sat;
      allValSum += cMax;
      allLumSum += lum;

      const inTorso = x >= torsoMinX && x <= torsoMaxX && y >= torsoMinY && y <= torsoMaxY;
      if (inTorso) {
        torsoAllOpaqueCount++;
        torsoAllOpaqueLumSum += lum;
      }

      // Exclude dark 1px pixel-art outlines from body-coat averages
      const is1pxDarkOutline =
        lum < MANNEQUIN_DARK_FUR_MIN_LUM ||
        (lum <= MANNEQUIN_OUTLINE_LUM_THRESHOLD && isBorderOpaquePixel(x, y));

      if (!is1pxDarkOutline) {
        mannequinDenomCount++;
        if (
          lum > MANNEQUIN_BRIGHT_NEUTRAL_LUM_THRESHOLD &&
          sat < MANNEQUIN_BRIGHT_NEUTRAL_SAT_THRESHOLD
        ) {
          brightNeutralCount++;
        }
        if (
          lum >= MANNEQUIN_MID_GRAY_MIN_LUM &&
          lum <= MANNEQUIN_MID_GRAY_MAX_LUM &&
          sat < MANNEQUIN_MID_GRAY_MAX_SAT
        ) {
          flatGrayMannequinCount++;
        }
        if (lum >= MANNEQUIN_DARK_FUR_MIN_LUM && lum <= MANNEQUIN_DARK_FUR_MAX_LUM) {
          darkFurCount++;
        }
        if (sat > MANNEQUIN_COLORED_SAT_THRESHOLD) {
          coloredCount++;
        }
        if (inTorso) {
          torsoCount++;
          torsoLumSum += lum;
        }
      }

      if (cMax >= 0.18) {
        bodyCount++;
        bodySatSum += sat;
        bodyValSum += cMax;
        bodyLumSum += lum;
      }
    }
  }

  if (allOpaqueCount === 0) {
    return {
      meanSaturation: 0,
      meanBrightness: 0,
      opaquePixelCount: 0,
      brightNeutralRatio: 0,
      flatGrayMannequinRatio: 0,
      darkFurRatio: 0,
      coloredRatio: 0,
      meanLuminance: 0,
      torsoMeanLuminance: 0,
    };
  }

  const useBody = bodyCount >= Math.max(16, Math.floor(allOpaqueCount * 0.25));
  const satCount = useBody ? bodyCount : allOpaqueCount;
  const satSum = useBody ? bodySatSum : allSatSum;
  const valSum = useBody ? bodyValSum : allValSum;
  const lumSum = useBody ? bodyLumSum : allLumSum;

  // If almost all opaque pixels were pitch-black (lum < 45), the sprite is dark black fur, NOT a white mannequin!
  const hasEnoughNonOutlinePixels =
    mannequinDenomCount >= Math.max(12, Math.floor(allOpaqueCount * 0.15));
  const brightNeutralRatio = hasEnoughNonOutlinePixels
    ? Number((brightNeutralCount / mannequinDenomCount).toFixed(4))
    : 0;
  const flatGrayMannequinRatio = hasEnoughNonOutlinePixels
    ? Number((flatGrayMannequinCount / mannequinDenomCount).toFixed(4))
    : 0;
  const darkFurRatio = hasEnoughNonOutlinePixels
    ? Number((darkFurCount / mannequinDenomCount).toFixed(4))
    : 1;
  const coloredRatio = hasEnoughNonOutlinePixels
    ? Number((coloredCount / mannequinDenomCount).toFixed(4))
    : 0;

  const meanLuminance = Number((lumSum / satCount).toFixed(2));
  const torsoMeanLuminance =
    torsoCount >= 8
      ? Number((torsoLumSum / torsoCount).toFixed(2))
      : torsoAllOpaqueCount > 0
        ? Number((torsoAllOpaqueLumSum / torsoAllOpaqueCount).toFixed(2))
        : meanLuminance;

  return {
    meanSaturation: Number((satSum / satCount).toFixed(4)),
    meanBrightness: Number((valSum / satCount).toFixed(4)),
    opaquePixelCount: allOpaqueCount,
    brightNeutralRatio,
    flatGrayMannequinRatio,
    darkFurRatio,
    coloredRatio,
    meanLuminance,
    torsoMeanLuminance,
  };
}

export function measurePngBufferColorMetrics(pngBuffer: Buffer): SpriteColorMetrics | null {
  try {
    const png = PNG.sync.read(pngBuffer);
    return measureRgbaSpriteColorMetrics({
      width: png.width,
      height: png.height,
      data: png.data,
    });
  } catch {
    return null;
  }
}

export function measurePngDataUrlColorMetrics(dataUrl: string): SpriteColorMetrics | null {
  if (typeof dataUrl !== 'string') return null;
  const match = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl.trim());
  if (!match) return null;
  try {
    return measurePngBufferColorMetrics(Buffer.from(match[1], 'base64'));
  } catch {
    return null;
  }
}

/**
 * Real-palette anti-mannequin check (works for black, tuxedo/frajola, tabby, bicolor, AND colored pets):
 * Accepts a cropped PNG Buffer, PNG dataUrl, RGBA SpriteCanvasLike, or precomputed SpriteColorMetrics.
 * Returns true if the customer's pet is expected to be dark or colored (NOT 100% pure white) AND
 * the sprite remained unpainted white/light-gray mannequin:
 *   brightNeutralRatio > 0.78 && darkFurRatio < 0.08 && coloredRatio < 0.06
 */
export function isUnrecoloredMannequin(
  spriteCanvas: Buffer | string | SpriteCanvasLike | SpriteColorMetrics | null | undefined,
  expectedDarkOrColored: boolean,
  expectedGrayCoat = false
): boolean {
  if (!expectedDarkOrColored || !spriteCanvas) {
    return false;
  }

  let metrics: SpriteColorMetrics | null = null;
  if (Buffer.isBuffer(spriteCanvas)) {
    metrics = measurePngBufferColorMetrics(spriteCanvas);
  } else if (typeof spriteCanvas === 'string') {
    metrics = measurePngDataUrlColorMetrics(spriteCanvas);
  } else if (
    typeof spriteCanvas === 'object' &&
    'data' in spriteCanvas &&
    'width' in spriteCanvas &&
    'height' in spriteCanvas
  ) {
    metrics = measureRgbaSpriteColorMetrics(spriteCanvas);
  } else if (typeof spriteCanvas === 'object' && 'brightNeutralRatio' in spriteCanvas) {
    metrics = spriteCanvas;
  }

  if (!metrics || metrics.opaquePixelCount < 16) {
    return false;
  }

  const isWhiteMannequin =
    metrics.brightNeutralRatio > MANNEQUIN_BRIGHT_NEUTRAL_RATIO_FAIL &&
    metrics.darkFurRatio < MANNEQUIN_DARK_FUR_RATIO_FAIL &&
    metrics.coloredRatio < MANNEQUIN_COLORED_RATIO_FAIL;

  const flatGrayRatio = metrics.flatGrayMannequinRatio ?? 0;
  const isMidGrayMannequin =
    !expectedGrayCoat &&
    flatGrayRatio > MANNEQUIN_MID_GRAY_RATIO_FAIL &&
    metrics.darkFurRatio < MANNEQUIN_MID_GRAY_DARK_FUR_MAX &&
    metrics.coloredRatio < MANNEQUIN_COLORED_RATIO_FAIL;

  return isWhiteMannequin || isMidGrayMannequin;
}

/**
 * Evaluates a cropped template sheet against the real customer palette/description.
 * Checks EVERY individual cell AND (for base_core_a) the sheet-wide average so an entire
 * unpainted sheet (white OR medium-gray mannequin) is always caught and never propagated.
 */
export function detectUnrecoloredMannequinSheet(params: {
  expectedDarkOrColored: boolean;
  expectedGrayCoat?: boolean;
  sheet: string;
  cells: SpriteCellColorMetric[];
}): UnrecoloredMannequinSheetResult {
  const { expectedDarkOrColored, expectedGrayCoat = false, sheet, cells } = params;
  const torsoLuminanceByPose: Record<string, number> = {};
  let torsoLumSum = 0;
  let torsoLumCount = 0;

  for (const cell of cells) {
    if (cell.opaquePixelCount >= 16) {
      torsoLuminanceByPose[cell.name] = cell.torsoMeanLuminance;
      torsoLumSum += cell.torsoMeanLuminance;
      torsoLumCount++;
    }
  }
  const sheetMeanTorsoLuminance =
    torsoLumCount > 0 ? Number((torsoLumSum / torsoLumCount).toFixed(2)) : 0;

  if (!expectedDarkOrColored || !Array.isArray(cells) || cells.length === 0) {
    const firstValid = cells.find((c) => c.name === 'idle1')?.name || cells[0]?.name || null;
    return {
      expectedDarkOrColored,
      failedRecolor: false,
      sheetAverageFailed: false,
      suspectPoses: [],
      idle1PassedMannequinCheck: true,
      validAnchorPoseName: firstValid,
      sheetMeanTorsoLuminance,
      torsoLuminanceByPose,
    };
  }

  const suspectPoses: string[] = [];
  const passingPoses: string[] = [];

  let sumBright = 0;
  let sumDark = 0;
  let sumColored = 0;
  let validCellCount = 0;

  for (const cell of cells) {
    if (cell.opaquePixelCount < 16) continue;
    validCellCount++;
    sumBright += cell.brightNeutralRatio;
    sumDark += cell.darkFurRatio;
    sumColored += cell.coloredRatio;

    if (isUnrecoloredMannequin(cell, true, expectedGrayCoat)) {
      suspectPoses.push(cell.name);
    } else {
      passingPoses.push(cell.name);
    }
  }

  const sheetAverageFailed =
    sheet === 'base_core_a' &&
    validCellCount > 0 &&
    sumBright / validCellCount > MANNEQUIN_BRIGHT_NEUTRAL_RATIO_FAIL &&
    sumDark / validCellCount < MANNEQUIN_DARK_FUR_RATIO_FAIL &&
    sumColored / validCellCount < MANNEQUIN_COLORED_RATIO_FAIL;

  if (sheetAverageFailed && suspectPoses.length === 0) {
    for (const cell of cells) {
      suspectPoses.push(cell.name);
    }
  }

  const idleCell = cells.find((c) => c.name === 'idle1');
  const idle1PassedMannequinCheck = idleCell
    ? !isUnrecoloredMannequin(idleCell, true, expectedGrayCoat) && !sheetAverageFailed
    : passingPoses.length > 0 && !sheetAverageFailed;

  const validAnchorPoseName = sheetAverageFailed
    ? null
    : passingPoses.includes('idle1')
      ? 'idle1'
      : passingPoses[0] || null;

  return {
    expectedDarkOrColored,
    failedRecolor: suspectPoses.length > 0 || sheetAverageFailed,
    sheetAverageFailed,
    suspectPoses,
    idle1PassedMannequinCheck,
    validAnchorPoseName,
    sheetMeanTorsoLuminance,
    torsoLuminanceByPose,
  };
}

/**
 * Compares the mean torso brightness [0..255] of a second-half locomotion sheet
 * (`base_walk_b` / `base_run_b`) against `walk1` / `run1` from the first half.
 * If the average brightness deviation exceeds 35 points, flags a mismatch for 1 auto-retry.
 */
export function compareHalfCycleLuminance(params: {
  referenceTorsoLuminance?: number;
  cells: SpriteCellColorMetric[];
  maxDelta?: number;
}): HalfCycleLuminanceComparisonResult {
  const maxDelta = typeof params.maxDelta === 'number' ? params.maxDelta : HALF_CYCLE_LUMINANCE_MAX_DELTA;
  const refLum =
    typeof params.referenceTorsoLuminance === 'number' && Number.isFinite(params.referenceTorsoLuminance)
      ? params.referenceTorsoLuminance
      : null;

  const validCells = (params.cells || []).filter((c) => c.opaquePixelCount >= 16);
  if (refLum === null || validCells.length === 0) {
    return {
      brightnessMismatch: false,
      delta: 0,
      referenceLuminance: refLum ?? 0,
      sheetLuminance: 0,
    };
  }

  const avgLum =
    validCells.reduce((acc, c) => acc + c.torsoMeanLuminance, 0) / validCells.length;
  const roundedAvg = Number(avgLum.toFixed(2));
  const delta = Number(Math.abs(roundedAvg - refLum).toFixed(2));

  return {
    brightnessMismatch: delta > maxDelta,
    delta,
    referenceLuminance: Number(refLum.toFixed(2)),
    sheetLuminance: roundedAvg,
  };
}

export function isGrayMannequinCell(cell: SpriteColorMetrics): boolean {
  if (cell.opaquePixelCount < 16) return false;
  return (
    cell.meanSaturation < GRAY_MANNEQUIN_MAX_SATURATION &&
    cell.meanBrightness >= GRAY_MANNEQUIN_MIN_BRIGHTNESS &&
    cell.meanBrightness <= GRAY_MANNEQUIN_MAX_BRIGHTNESS
  );
}

/**
 * Legacy sibling-saturation anti-mannequin guard (kept as complementary check for vibrant colored pets):
 * - Activates when anchor meanSaturation > 0.18.
 * - Flags any cropped cell with very low saturation (< 0.08) AND light-gray mannequin brightness
 *   WHILE other cells in the same sheet are colored.
 */
export function detectGrayMannequinCells(params: {
  anchorSaturation?: number;
  cells: SpriteCellColorMetric[];
}): GrayMannequinDetectionResult {
  const anchorSat = typeof params.anchorSaturation === 'number' ? params.anchorSaturation : 0;
  const anchorIsColored = anchorSat > COLORED_ANCHOR_SATURATION_THRESHOLD;

  if (!anchorIsColored || !Array.isArray(params.cells) || params.cells.length < 2) {
    return {
      anchorIsColored,
      suspectPoses: [],
      coloredSiblingCount: 0,
    };
  }

  const suspectCells: SpriteCellColorMetric[] = [];
  const coloredSiblings: SpriteCellColorMetric[] = [];

  for (const cell of params.cells) {
    if (isGrayMannequinCell(cell)) {
      suspectCells.push(cell);
    } else if (cell.opaquePixelCount >= 16 && cell.meanSaturation >= COLORED_SIBLING_MIN_SATURATION) {
      coloredSiblings.push(cell);
    }
  }

  // Trigger only when at least one cell stayed light-gray mannequin WHILE sibling cells in the same sheet are colored
  if (suspectCells.length === 0 || coloredSiblings.length === 0) {
    return {
      anchorIsColored,
      suspectPoses: [],
      coloredSiblingCount: coloredSiblings.length,
    };
  }

  return {
    anchorIsColored,
    suspectPoses: suspectCells.map((c) => c.name),
    coloredSiblingCount: coloredSiblings.length,
  };
}

export const WALK_RUN_CLONE_SIMILARITY_THRESHOLD = 0.93;

interface NormalizedAlphaMask {
  width: number;
  height: number;
  centerX: number;
  bottomY: number;
  opaqueOffsets: Set<number>;
}

function decodePngDataUrlToBuffer(dataUrl: string): Buffer | null {
  if (typeof dataUrl !== 'string') return null;
  const match = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl.trim());
  if (!match) return null;
  try {
    return Buffer.from(match[1], 'base64');
  } catch {
    return null;
  }
}

function extractNormalizedAlphaMask(pngBuffer: Buffer): NormalizedAlphaMask | null {
  try {
    const png = PNG.sync.read(pngBuffer);
    const { width, height, data } = png;
    let minX = width;
    let maxX = -1;
    let minY = height;
    let maxY = -1;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (data[((y * width + x) << 2) + 3] >= 128) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (maxX < minX || maxY < minY) {
      return null;
    }

    const centerX = Math.round((minX + maxX) / 2);
    const bottomY = maxY;
    const opaqueOffsets = new Set<number>();
    // Pack normalized (dx, dy) into a single integer key with generous offset
    const STRIDE = 4096;
    const HALF = 2048;

    for (let y = minY; y <= maxY; y++) {
      const dy = y - bottomY + HALF;
      for (let x = minX; x <= maxX; x++) {
        if (data[((y * width + x) << 2) + 3] >= 128) {
          const dx = x - centerX + HALF;
          opaqueOffsets.add(dy * STRIDE + dx);
        }
      }
    }

    return { width, height, centerX, bottomY, opaqueOffsets };
  } catch {
    return null;
  }
}

/**
 * Computes silhouette similarity (IoU = 1 - XOR/Union) between two cropped PNG sprites
 * after normalizing both alpha masks by their horizontal center and bottom base.
 */
export function computeNormalizedAlphaMaskIoU(
  pngBufferA: Buffer,
  pngBufferB: Buffer
): number | null {
  const maskA = extractNormalizedAlphaMask(pngBufferA);
  const maskB = extractNormalizedAlphaMask(pngBufferB);
  if (!maskA || !maskB || maskA.opaqueOffsets.size === 0 || maskB.opaqueOffsets.size === 0) {
    return null;
  }

  let intersection = 0;
  const smaller =
    maskA.opaqueOffsets.size <= maskB.opaqueOffsets.size
      ? maskA.opaqueOffsets
      : maskB.opaqueOffsets;
  const larger =
    smaller === maskA.opaqueOffsets ? maskB.opaqueOffsets : maskA.opaqueOffsets;

  for (const key of smaller) {
    if (larger.has(key)) {
      intersection++;
    }
  }

  const union = maskA.opaqueOffsets.size + maskB.opaqueOffsets.size - intersection;
  if (union <= 0) return 0;
  return Number((intersection / union).toFixed(4));
}

export interface WalkRunCloneDetectionResult {
  isCloned: boolean;
  checkedPoses: string[];
  minPairSimilarity: number;
  avgSimilarity: number;
}

/**
 * Post-crop anti-clone silhouette validator for walk/run sheets:
 * Compares the normalized center/base alpha-mask IoU of the first 3 frames
 * (e.g. walk1, walk2, walk3). If all 3 frames have pairwise similarity > 0.93,
 * flags the sheet as stiff/cloned so the orchestrator can trigger max 1 auto-retry.
 */
export function detectClonedWalkRunFrames(
  sprites: Array<{ name: string; dataUrl: string }>,
  threshold = WALK_RUN_CLONE_SIMILARITY_THRESHOLD
): WalkRunCloneDetectionResult {
  const empty: WalkRunCloneDetectionResult = {
    isCloned: false,
    checkedPoses: [],
    minPairSimilarity: 0,
    avgSimilarity: 0,
  };
  if (!Array.isArray(sprites) || sprites.length < 3) {
    return empty;
  }

  const byName = new Map(sprites.map((s) => [s.name.toLowerCase(), s]));
  const preferredTriples = [
    ['walk1', 'walk2', 'walk3'],
    ['walk5', 'walk6', 'walk7'],
    ['run1', 'run2', 'run3'],
    ['run5', 'run6', 'run7'],
  ];

  let chosen: Array<{ name: string; dataUrl: string }> | null = null;
  for (const triple of preferredTriples) {
    const found = triple
      .map((name) => byName.get(name))
      .filter((item): item is { name: string; dataUrl: string } => Boolean(item));
    if (found.length === 3) {
      chosen = found;
      break;
    }
  }

  if (!chosen) {
    chosen = sprites.slice(0, 3);
  }

  const bufs = chosen.map((s) => decodePngDataUrlToBuffer(s.dataUrl));
  if (bufs.some((b) => !b)) {
    return empty;
  }

  const sim12 = computeNormalizedAlphaMaskIoU(bufs[0]!, bufs[1]!);
  const sim23 = computeNormalizedAlphaMaskIoU(bufs[1]!, bufs[2]!);
  const sim13 = computeNormalizedAlphaMaskIoU(bufs[0]!, bufs[2]!);
  if (sim12 === null || sim23 === null || sim13 === null) {
    return empty;
  }

  const minPairSimilarity = Number(Math.min(sim12, sim23, sim13).toFixed(4));
  const avgSimilarity = Number(((sim12 + sim23 + sim13) / 3).toFixed(4));
  const isCloned = sim12 > threshold && sim23 > threshold && sim13 > threshold;

  return {
    isCloned,
    checkedPoses: chosen.map((s) => s.name),
    minPairSimilarity,
    avgSimilarity,
  };
}

export interface ClippedSpriteDetectionResult {
  hasClippedFrames: boolean;
  clippedPoses: string[];
  maxEdgeRatio: number;
}

/**
 * Detects sprites that were sliced in half by a sheet/grid seam:
 * checks whether the leftmost (`minX`) or rightmost (`maxX`) column of the opaque
 * bounding box contains an unnatural straight vertical wall of contiguous opaque pixels
 * (>= 34% of bbox height and >= 32px tall). Normal curved cat/dog silhouettes stay <= 29%.
 */
export function detectClippedSpriteFrames(
  sprites: Array<{ name: string; dataUrl: string }>,
  edgeRatioThreshold = CLIPPED_VERTICAL_EDGE_RATIO_FAIL,
  minRunPx = CLIPPED_VERTICAL_EDGE_MIN_RUN_PX
): ClippedSpriteDetectionResult {
  const clippedPoses: string[] = [];
  let maxEdgeRatio = 0;

  if (!Array.isArray(sprites) || sprites.length === 0) {
    return { hasClippedFrames: false, clippedPoses: [], maxEdgeRatio: 0 };
  }

  for (const sprite of sprites) {
    const buf = decodePngDataUrlToBuffer(sprite.dataUrl);
    if (!buf) continue;
    let png: PNG;
    try {
      png = PNG.sync.read(buf);
    } catch {
      continue;
    }

    const { width, height, data } = png;
    let minX = width;
    let maxX = -1;
    let minY = height;
    let maxY = -1;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (data[((y * width + x) << 2) + 3] > 40) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (maxX < minX || maxY < minY) continue;
    const bboxH = maxY - minY + 1;
    if (bboxH < 48) continue;

    const maxVerticalRun = (col: number): number => {
      let best = 0;
      let cur = 0;
      for (let y = minY; y <= maxY; y++) {
        if (data[((y * width + col) << 2) + 3] > 40) {
          cur++;
          if (cur > best) best = cur;
        } else {
          cur = 0;
        }
      }
      return best;
    };

    const leftRun = maxVerticalRun(minX);
    const rightRun = maxVerticalRun(maxX);
    const bestRun = Math.max(leftRun, rightRun);
    const ratio = Number((bestRun / bboxH).toFixed(4));
    if (ratio > maxEdgeRatio) {
      maxEdgeRatio = ratio;
    }
    if (bestRun >= minRunPx && ratio >= edgeRatioThreshold) {
      clippedPoses.push(sprite.name);
    }
  }

  return {
    hasClippedFrames: clippedPoses.length > 0,
    clippedPoses,
    maxEdgeRatio,
  };
}
