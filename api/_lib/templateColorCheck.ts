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
