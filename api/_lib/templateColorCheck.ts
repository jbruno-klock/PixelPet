import { PNG } from 'pngjs';

export const COLORED_ANCHOR_SATURATION_THRESHOLD = 0.18;
export const GRAY_MANNEQUIN_MAX_SATURATION = 0.08;
export const GRAY_MANNEQUIN_MIN_BRIGHTNESS = 0.42;
export const GRAY_MANNEQUIN_MAX_BRIGHTNESS = 0.92;
export const COLORED_SIBLING_MIN_SATURATION = 0.12;

export interface SpriteColorMetrics {
  meanSaturation: number;
  meanBrightness: number;
  opaquePixelCount: number;
}

export interface SpriteCellColorMetric extends SpriteColorMetrics {
  name: string;
}

export interface GrayMannequinDetectionResult {
  anchorIsColored: boolean;
  suspectPoses: string[];
  coloredSiblingCount: number;
}

/**
 * Measures mean HSV saturation [0..1] and mean HSV value/brightness [0..1]
 * over opaque body pixels of a cropped PNG sprite.
 * Skips dark 1px pixel-art outlines (V < 0.18) when enough non-outline body pixels exist
 * so outlines never distort fur saturation or mannequin brightness.
 */
export function measurePngBufferColorMetrics(pngBuffer: Buffer): SpriteColorMetrics | null {
  try {
    const png = PNG.sync.read(pngBuffer);
    const data = png.data;
    const totalPixels = png.width * png.height;

    let bodyCount = 0;
    let bodySatSum = 0;
    let bodyValSum = 0;

    let allOpaqueCount = 0;
    let allSatSum = 0;
    let allValSum = 0;

    for (let i = 0; i < totalPixels; i++) {
      const idx = i << 2;
      const a = data[idx + 3];
      if (a < 128) continue;

      const r = data[idx] / 255;
      const g = data[idx + 1] / 255;
      const b = data[idx + 2] / 255;
      const cMax = Math.max(r, g, b);
      const cMin = Math.min(r, g, b);
      const delta = cMax - cMin;
      const sat = cMax > 0 ? delta / cMax : 0;

      allOpaqueCount++;
      allSatSum += sat;
      allValSum += cMax;

      // Exclude dark 1px outline pixels from body-coat averages
      if (cMax >= 0.18) {
        bodyCount++;
        bodySatSum += sat;
        bodyValSum += cMax;
      }
    }

    if (allOpaqueCount === 0) {
      return { meanSaturation: 0, meanBrightness: 0, opaquePixelCount: 0 };
    }

    // Use non-outline body pixels unless the pet itself is predominantly pitch-black
    const useBody = bodyCount >= Math.max(16, Math.floor(allOpaqueCount * 0.25));
    const count = useBody ? bodyCount : allOpaqueCount;
    const satSum = useBody ? bodySatSum : allSatSum;
    const valSum = useBody ? bodyValSum : allValSum;

    return {
      meanSaturation: Number((satSum / count).toFixed(4)),
      meanBrightness: Number((valSum / count).toFixed(4)),
      opaquePixelCount: allOpaqueCount,
    };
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

export function isGrayMannequinCell(cell: SpriteColorMetrics): boolean {
  if (cell.opaquePixelCount < 16) return false;
  return (
    cell.meanSaturation < GRAY_MANNEQUIN_MAX_SATURATION &&
    cell.meanBrightness >= GRAY_MANNEQUIN_MIN_BRIGHTNESS &&
    cell.meanBrightness <= GRAY_MANNEQUIN_MAX_BRIGHTNESS
  );
}

/**
 * Post-crop anti-mannequin guard:
 * - Only activates when the customer's pet is colored (idle1 anchor meanSaturation > 0.18).
 * - Flags any cropped cell with very low saturation (< 0.08) AND light-gray mannequin brightness
 *   WHILE other cells in the same sheet are colored.
 * - Naturally white, black, or gray pets (anchor saturation <= 0.18) never trigger false retries.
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
