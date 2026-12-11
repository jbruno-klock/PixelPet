import { parseApiJsonResponse } from './httpResponse';
import type {
  CustomActionDef,
  GeneratedSpriteAsset,
  PetPalette,
  RawSpriteSheetPreview,
  SpeciesProfile,
  SpritePipelineMetrics,
  SpriteSheetKind,
} from '../types';

export interface CompressedAnchorImage {
  base64: string;
  mimeType: string;
  dataUrl: string;
  width: number;
  height: number;
}

export interface GeneratedRawSheetAsset {
  sheet: SpriteSheetKind;
  model?: string;
  expectedCount?: number;
  rawSheetBase64: string;
  rawSheetMimeType: string;
}

export interface SheetColorStats {
  meanR: number;
  meanG: number;
  meanB: number;
  stdR: number;
  stdG: number;
  stdB: number;
  sampleCount: number;
}

export interface CroppedSheetApiResponse {
  sheet: SpriteSheetKind;
  expectedCount?: number;
  rawSheetDataUrl?: string;
  sprites?: GeneratedSpriteAsset[];
  metrics?: SpritePipelineMetrics;
  colorStats?: SheetColorStats;
  neutralAnchorBase64?: string;
  neutralAnchorMimeType?: string;
  neutralAnchorWidth?: number;
  neutralAnchorHeight?: number;
  anchorSaturation?: number;
  expectedDarkOrColored?: boolean;
  mannequinRecolorFailed?: boolean;
  sheetAverageFailed?: boolean;
  idle1PassedMannequinCheck?: boolean;
  validAnchorPoseName?: string | null;
  sheetMeanTorsoLuminance?: number;
  torsoLuminanceByPose?: Record<string, number>;
  grayMannequinPoses?: string[];
  halfCycleBrightnessMismatch?: boolean;
  halfCycleLuminanceDelta?: number;
  clonedLocomotionDetected?: boolean;
  locomotionSimilarity?: number;
  clippedPoses?: string[];
  pwaToken?: string | null;
  error?: string;
}

export interface AnalyzePipelineCache {
  characterSheet: string;
  secondaryCharacterSheet?: string;
  palette1: PetPalette;
  palette2: PetPalette;
  secondaryPalette?: PetPalette;
  visualTraits1: string[];
  customActions1: CustomActionDef[];
  visualTraits2: string[];
  customActions2: CustomActionDef[];
  speciesProfile1?: SpeciesProfile;
  speciesProfile2?: SpeciesProfile;
}

export interface PipelinePhotoInput {
  mimeType: string;
  base64: string;
}

export const ANCHOR_MAX_WIDTH = 768;
export const ANCHOR_JPEG_QUALITY = 0.82;
export const ANALYSIS_PHOTO_MAX_DIMENSION = 768;
export const ANALYSIS_PHOTO_JPEG_QUALITY = 0.8;
export const PIPELINE_FETCH_TIMEOUT_MS = 68_000;
export const PIPELINE_AUTO_RETRY_MAX = 3;
export const PIPELINE_RETRY_DELAYS_MS: readonly number[] = [3000, 6000, 10000];
export const PIPELINE_AUTO_RETRY_DELAY_MS = 3000;
export const IMAGE_DECODE_TIMEOUT_MS = 8000;
export const NEUTRAL_ANCHOR_HEX = '#E6E6E6';

export interface PetPipelineSheetCache {
  rawSheets: Partial<Record<SpriteSheetKind, GeneratedRawSheetAsset>>;
  compressedPreviewAnchor?: CompressedAnchorImage;
  compressedAnchor?: CompressedAnchorImage;
  primaryColorStats?: SheetColorStats;
  anchorSaturation?: number;
  croppedSprites: Partial<Record<SpriteSheetKind, GeneratedSpriteAsset[]>>;
  rawPreviews: Partial<Record<SpriteSheetKind, RawSpriteSheetPreview>>;
  primaryMetrics?: SpritePipelineMetrics;
}

export interface PipelineOrderCheckpoint {
  analysis?: AnalyzePipelineCache;
  pet1: PetPipelineSheetCache;
  pet2: PetPipelineSheetCache;
  extras?: GeneratedSpriteAsset[];
}

export function createEmptyOrderCheckpoint(): PipelineOrderCheckpoint {
  return {
    pet1: { rawSheets: {}, croppedSprites: {}, rawPreviews: {} },
    pet2: { rawSheets: {}, croppedSprites: {}, rawPreviews: {} },
    extras: [],
  };
}

/**
 * Computes aspect-ratio-preserving dimensions constrained so width <= maxDimension
 * (and longest edge <= maxDimension). Never upscales images already within the limit.
 */
export function computeConstrainedDimensions(
  width: number,
  height: number,
  maxDimension = ANCHOR_MAX_WIDTH
): { width: number; height: number } {
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));
  const limit = Math.max(64, Math.round(maxDimension));
  const longest = Math.max(safeW, safeH);
  if (longest <= limit) {
    return { width: safeW, height: safeH };
  }
  const scale = limit / longest;
  return {
    width: Math.max(1, Math.round(safeW * scale)),
    height: Math.max(1, Math.round(safeH * scale)),
  };
}

/**
 * Compresses a reference/anchor PNG/WebP/JPEG copy (such as the approved idle1 preview or Sheet 1)
 * in the browser using HTML5 Canvas to <= 768px width in JPEG quality 0.82 before sending to Gemini.
 * Keeps the original lossless PNG untouched in state for the final connected-components crop step.
 */
export async function compressAnchorSheetToJpeg(
  rawBase64: string,
  rawMimeType = 'image/png',
  maxDimension = ANCHOR_MAX_WIDTH,
  quality = ANCHOR_JPEG_QUALITY
): Promise<CompressedAnchorImage> {
  const cleanBase64 = rawBase64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '').trim();
  const safeMime = rawMimeType || 'image/png';
  const originalDataUrl = `data:${safeMime};base64,${cleanBase64}`;

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return {
      base64: cleanBase64,
      mimeType: safeMime,
      dataUrl: originalDataUrl,
      width: 0,
      height: 0,
    };
  }

  return new Promise<CompressedAnchorImage>((resolve) => {
    let settled = false;
    const finish = (value: CompressedAnchorImage) => {
      if (settled) return;
      settled = true;
      clearTimeout(guardTimer);
      resolve(value);
    };
    const fallbackValue: CompressedAnchorImage = {
      base64: cleanBase64,
      mimeType: safeMime,
      dataUrl: originalDataUrl,
      width: 0,
      height: 0,
    };
    const guardTimer = setTimeout(() => finish(fallbackValue), IMAGE_DECODE_TIMEOUT_MS);

    const img = new Image();
    img.onload = () => {
      try {
        const target = computeConstrainedDimensions(
          img.naturalWidth || img.width,
          img.naturalHeight || img.height,
          maxDimension
        );
        const canvas = document.createElement('canvas');
        canvas.width = target.width;
        canvas.height = target.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish({
            base64: cleanBase64,
            mimeType: safeMime,
            dataUrl: originalDataUrl,
            width: target.width,
            height: target.height,
          });
          return;
        }
        // Composite onto neutral light-gray (#E6E6E6) so reference anchors never leak chroma spill into Gemini
        ctx.fillStyle = NEUTRAL_ANCHOR_HEX;
        ctx.fillRect(0, 0, target.width, target.height);
        ctx.drawImage(img, 0, 0, target.width, target.height);

        // If the source image still contains a #00FF00 green or #FF00FF magenta chroma background, replace with solid #E6E6E6
        try {
          const imgData = ctx.getImageData(0, 0, target.width, target.height);
          const pixels = imgData.data;
          for (let i = 0; i < pixels.length; i += 4) {
            const r = pixels[i];
            const g = pixels[i + 1];
            const b = pixels[i + 2];
            const maxRB = r > b ? r : b;
            const isGreenChroma = g >= 145 && g - maxRB >= 52;
            const isMagentaChroma = r > 130 && b > 130 && r - g > 45 && b - g > 45;
            if (isGreenChroma || isMagentaChroma) {
              pixels[i] = 230;
              pixels[i + 1] = 230;
              pixels[i + 2] = 230;
              pixels[i + 3] = 255;
            }
          }
          ctx.putImageData(imgData, 0, 0);
        } catch {
          // Ignore canvas readback restriction if any
        }

        const clampedQuality = Math.min(0.95, Math.max(0.5, quality));
        const jpegDataUrl = canvas.toDataURL('image/jpeg', clampedQuality);
        const match = /^data:image\/jpeg;base64,(.+)$/.exec(jpegDataUrl);
        if (!match) {
          finish({
            base64: cleanBase64,
            mimeType: safeMime,
            dataUrl: originalDataUrl,
            width: target.width,
            height: target.height,
          });
          return;
        }
        finish({
          base64: match[1],
          mimeType: 'image/jpeg',
          dataUrl: jpegDataUrl,
          width: target.width,
          height: target.height,
        });
      } catch {
        finish(fallbackValue);
      }
    };
    img.onerror = () => finish(fallbackValue);
    img.onabort = () => finish(fallbackValue);
    img.src = originalDataUrl;
  });
}

/**
 * Resizes a customer pet photo in the browser via HTML5 Canvas to at most 768px
 * on its longest edge and converts it to JPEG quality 0.80 before multimodal analysis
 * (preventing oversized base64 payloads and HTTP 503 timeouts, especially in Duo orders).
 * Preserves all natural photo colors (does NOT strip green backgrounds like grass).
 */
export async function compressPhotoForAnalysisToJpeg(
  photo: PipelinePhotoInput,
  maxDimension = ANALYSIS_PHOTO_MAX_DIMENSION,
  quality = ANALYSIS_PHOTO_JPEG_QUALITY
): Promise<PipelinePhotoInput> {
  const cleanBase64 = String(photo?.base64 || '')
    .replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '')
    .trim();
  const safeMime = photo?.mimeType || 'image/jpeg';
  if (!cleanBase64) {
    return { mimeType: safeMime, base64: '' };
  }
  const originalDataUrl = `data:${safeMime};base64,${cleanBase64}`;

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return {
      mimeType: safeMime,
      base64: cleanBase64,
    };
  }

  return new Promise<PipelinePhotoInput>((resolve) => {
    let settled = false;
    const fallbackValue: PipelinePhotoInput = { mimeType: safeMime, base64: cleanBase64 };
    const finish = (value: PipelinePhotoInput) => {
      if (settled) return;
      settled = true;
      clearTimeout(guardTimer);
      resolve(value);
    };
    const guardTimer = setTimeout(() => finish(fallbackValue), IMAGE_DECODE_TIMEOUT_MS);

    const img = new Image();
    img.onload = () => {
      try {
        const target = computeConstrainedDimensions(
          img.naturalWidth || img.width,
          img.naturalHeight || img.height,
          maxDimension
        );
        const canvas = document.createElement('canvas');
        canvas.width = target.width;
        canvas.height = target.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish(fallbackValue);
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, target.width, target.height);
        ctx.drawImage(img, 0, 0, target.width, target.height);

        const clampedQuality = Math.min(0.95, Math.max(0.5, quality));
        const jpegDataUrl = canvas.toDataURL('image/jpeg', clampedQuality);
        const match = /^data:image\/jpeg;base64,(.+)$/.exec(jpegDataUrl);
        if (!match || !match[1]) {
          finish(fallbackValue);
          return;
        }
        finish({
          mimeType: 'image/jpeg',
          base64: match[1],
        });
      } catch {
        finish(fallbackValue);
      }
    };
    img.onerror = () => finish(fallbackValue);
    img.onabort = () => finish(fallbackValue);
    img.src = originalDataUrl;
  });
}

export async function compressPhotosForAnalysis(
  photos: PipelinePhotoInput[],
  maxDimension = ANALYSIS_PHOTO_MAX_DIMENSION,
  quality = ANALYSIS_PHOTO_JPEG_QUALITY
): Promise<PipelinePhotoInput[]> {
  if (!Array.isArray(photos) || photos.length === 0) return [];
  return Promise.all(
    photos.map((photo) => compressPhotoForAnalysisToJpeg(photo, maxDimension, quality))
  );
}

/**
 * Splits a combined duo pet name like "Ab & Bc", "Ab + Bc", "Ab e Bc", or "Ab / Bc"
 * into two clean individual names [pet1Name, pet2Name].
 */
export function splitDuoCombinedName(rawName: string): [string, string] | null {
  const cleaned = String(rawName || '').trim();
  if (!cleaned) return null;
  const separators = [/\s*&\s*/, /\s*\+\s*/, /\s*\/\s*/, /\s+e\s+/i, /\s*,\s*/];
  for (const sep of separators) {
    const parts = cleaned
      .split(sep)
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
    if (parts.length >= 2) {
      return [parts[0].slice(0, 60), parts.slice(1).join(' ').slice(0, 60)];
    }
  }
  return null;
}

/**
 * Ensures Pacote Dupla orders ALWAYS have 2 cleanly separated pet profiles (Pet 1 & Pet 2),
 * splitting combined names like "Ab & Bc" when only 1 pet entry was supplied while preserving
 * explicit individual Pet 1 & Pet 2 fields untouched.
 */
export function resolveOrderPetsForPipeline<
  T extends {
    name: string;
    photoCount?: number;
  },
>(packageType: 'individual' | 'duo', pets: T[]): T[] {
  if (!Array.isArray(pets) || pets.length === 0) return [];
  if (packageType !== 'duo') {
    return [{ ...pets[0], name: (pets[0].name || 'PixelPet').trim() || 'PixelPet' }];
  }

  const first = pets[0];
  const second = pets[1];
  const firstName = (first?.name || '').trim();
  const secondName = (second?.name || '').trim();

  if (second && secondName) {
    // If Pet 1 accidentally kept a combined "Ab & Bc" label that ends with secondName, strip the duplicate suffix
    const splitFirst = splitDuoCombinedName(firstName);
    const normalizedFirstName =
      splitFirst && splitFirst[1].toLowerCase() === secondName.toLowerCase()
        ? splitFirst[0]
        : firstName || 'Pet 1';
    return [
      { ...first, name: normalizedFirstName },
      { ...second, name: secondName },
    ];
  }

  const split = splitDuoCombinedName(firstName);
  const resolvedPet1Name = split ? split[0] : firstName || 'Pet 1';
  const resolvedPet2Name = split ? split[1] : `${resolvedPet1Name} 2`;
  const totalPhotos = Math.max(0, Number(first?.photoCount || 0));
  const halfPhotos = totalPhotos >= 2 ? Math.ceil(totalPhotos / 2) : totalPhotos;

  const pet1Resolved: T = {
    ...first,
    name: resolvedPet1Name,
    ...(typeof first.photoCount === 'number' ? { photoCount: halfPhotos } : {}),
  };
  const pet2Resolved: T = second
    ? {
        ...second,
        name: resolvedPet2Name,
      }
    : {
        ...first,
        name: resolvedPet2Name,
        ...(typeof first.photoCount === 'number'
          ? { photoCount: Math.max(1, totalPhotos - halfPhotos) }
          : {}),
      };

  return [pet1Resolved, pet2Resolved];
}

/**
 * Splits compressed order photos cleanly between Pet 1 and Pet 2 for separate sequential
 * sprite generation so Pet 2 uses its own reference photos rather than Pet 1's photo.
 */
export function splitPhotosForDuoPets(
  photos: PipelinePhotoInput[],
  pet1PhotoCount?: number,
  pet2PhotoCount?: number,
  isDuo = false
): { pet1Photos: PipelinePhotoInput[]; pet2Photos: PipelinePhotoInput[] } {
  if (!Array.isArray(photos) || photos.length === 0) {
    return { pet1Photos: [], pet2Photos: [] };
  }
  if (!isDuo) {
    return { pet1Photos: photos, pet2Photos: [] };
  }
  if (photos.length === 1) {
    return { pet1Photos: photos, pet2Photos: photos };
  }

  const c1 =
    typeof pet1PhotoCount === 'number' && pet1PhotoCount > 0 ? Math.floor(pet1PhotoCount) : 0;
  const c2 =
    typeof pet2PhotoCount === 'number' && pet2PhotoCount > 0 ? Math.floor(pet2PhotoCount) : 0;

  if (c1 > 0 && c1 < photos.length) {
    const pet1Photos = photos.slice(0, c1);
    const rest = photos.slice(c1, c2 > 0 ? c1 + c2 : undefined);
    return {
      pet1Photos,
      pet2Photos: rest.length > 0 ? rest : photos.slice(c1),
    };
  }

  const splitIdx = Math.ceil(photos.length / 2);
  const pet1Photos = photos.slice(0, splitIdx);
  const pet2Photos = photos.slice(splitIdx);
  return {
    pet1Photos: pet1Photos.length > 0 ? pet1Photos : photos,
    pet2Photos: pet2Photos.length > 0 ? pet2Photos : photos,
  };
}

export function isRetryableSheetStatus(status: number): boolean {
  return status === 503 || status === 504 || status === 429;
}

export interface FetchPipelineStepOptions {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
  fallbackError: string;
  stageLabel?: string;
  timeoutMs?: number;
  maxAutoRetries?: number;
  retryDelayMs?: number;
  retryDelaysMs?: readonly number[];
  onRetry?: (
    retryAttempt: number,
    statusCode: number,
    delayMs: number,
    maxRetries: number
  ) => void;
  fetchFn?: typeof fetch;
  sleepFn?: (ms: number) => Promise<void>;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function resolveRetryDelayMs(
  retryIndexZeroBased: number,
  options: FetchPipelineStepOptions
): number {
  if (Array.isArray(options.retryDelaysMs) && options.retryDelaysMs.length > 0) {
    const idx = Math.min(retryIndexZeroBased, options.retryDelaysMs.length - 1);
    return Math.max(0, options.retryDelaysMs[idx]);
  }
  if (typeof options.retryDelayMs === 'number') {
    return Math.max(0, options.retryDelayMs);
  }
  const idx = Math.min(retryIndexZeroBased, PIPELINE_RETRY_DELAYS_MS.length - 1);
  return PIPELINE_RETRY_DELAYS_MS[idx];
}

function isAbortOrNetworkError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = String((err as { name?: unknown }).name || '');
  const message = String((err as { message?: unknown }).message || '');
  return (
    name === 'AbortError' ||
    name === 'TimeoutError' ||
    name === 'TypeError' ||
    /aborted|timeout|network|failed to fetch|load failed/i.test(message)
  );
}

/**
 * Executes a single pipeline HTTP step with:
 * - Real AbortController timeout (default 68,000ms) so the browser never hangs forever.
 * - Up to 3 controlled front-end retries with progressive backoff (3s, 6s, 10s) on
 *   transient HTTP 503, 504, 429, or network/timeout failures.
 * - Preserves all earlier completed steps/sheets in memory without restarting the pipeline.
 */
export async function fetchPipelineJsonWithAutoRetry<T>(
  options: FetchPipelineStepOptions
): Promise<T> {
  const fetchImpl = options.fetchFn ?? fetch;
  const sleepImpl = options.sleepFn ?? defaultSleep;
  const maxAutoRetries = Math.max(0, options.maxAutoRetries ?? PIPELINE_AUTO_RETRY_MAX);
  const timeoutMs = Math.max(50, Math.floor(options.timeoutMs ?? PIPELINE_FETCH_TIMEOUT_MS));
  const serializedBody = JSON.stringify(options.body);
  const stagePrefix = options.stageLabel ? `[${options.stageLabel}] ` : '';

  for (let attempt = 0; attempt <= maxAutoRetries; attempt++) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let didTimeout = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    try {
      const fetchPromise = fetchImpl(options.url, {
        method: 'POST',
        headers: options.headers,
        body: serializedBody,
        ...(controller ? { signal: controller.signal } : {}),
      });
      // Prevent orphaned AbortError unhandledRejection if timeoutPromise wins Promise.race first
      fetchPromise.catch(() => {});

      const timeoutPromise = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          didTimeout = true;
          controller?.abort();
          const sec = Math.round(timeoutMs / 1000);
          const timeoutErr = new Error(
            `${stagePrefix}Tempo limite excedido (${sec}s / HTTP 504). ${options.fallbackError}`
          );
          timeoutErr.name = 'AbortError';
          reject(timeoutErr);
        }, timeoutMs);
      });

      const response = await Promise.race([fetchPromise, timeoutPromise]);

      if (isRetryableSheetStatus(response.status) && attempt < maxAutoRetries) {
        const delayMs = resolveRetryDelayMs(attempt, options);
        options.onRetry?.(attempt + 1, response.status, delayMs, maxAutoRetries);
        if (delayMs > 0) {
          await sleepImpl(delayMs);
        }
        continue;
      }

      return await parseApiJsonResponse<T>(response, options.fallbackError);
    } catch (err) {
      const isTimeoutOrNet = didTimeout || isAbortOrNetworkError(err);
      if (isTimeoutOrNet && attempt < maxAutoRetries) {
        const delayMs = resolveRetryDelayMs(attempt, options);
        // Use 504 on timeout and 0 on generic network drop so UI formats a clear message
        const retryStatus = didTimeout ? 504 : 0;
        options.onRetry?.(attempt + 1, retryStatus, delayMs, maxAutoRetries);
        if (delayMs > 0) {
          await sleepImpl(delayMs);
        }
        continue;
      }

      if (didTimeout) {
        const sec = Math.round(timeoutMs / 1000);
        throw new Error(
          `${stagePrefix}Tempo limite excedido após ${sec}s (HTTP 504). ${options.fallbackError}`
        );
      }

      if (err instanceof Error) {
        if (stagePrefix && !err.message.includes(options.stageLabel || '')) {
          throw new Error(`${stagePrefix}${err.message}`);
        }
        throw err;
      }

      throw new Error(`${stagePrefix}${options.fallbackError}`);
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  }

  throw new Error(`${stagePrefix}${options.fallbackError}`);
}

export interface SafeAnchorCandidate {
  base64: string;
  mimeType: string;
  poseLabel: string;
}

/**
 * Selects a SAFE clean anchor sprite from a cropped sheet — NEVER returning an unpainted
 * mannequin idle1. Uses the server's real-palette `validAnchorPoseName` check so only a
 * verified painted pose can be propagated as IMAGE 3.
 */
export function selectSafeAnchorFromCroppedSheet(params: {
  sprites: GeneratedSpriteAsset[];
  validAnchorPoseName?: string | null;
  mannequinRecolorFailed?: boolean;
  sheetAverageFailed?: boolean;
}): SafeAnchorCandidate | null {
  if (!Array.isArray(params.sprites) || params.sprites.length === 0) {
    return null;
  }
  if (params.sheetAverageFailed) {
    return null;
  }
  // If validAnchorPoseName is explicitly null, ZERO cells passed the real-palette check -> never propagate!
  if (params.validAnchorPoseName === null) {
    return null;
  }
  const targetSprite =
    typeof params.validAnchorPoseName === 'string' && params.validAnchorPoseName.trim()
      ? params.sprites.find((s) => s.name === params.validAnchorPoseName)
      : params.mannequinRecolorFailed
        ? undefined
        : params.sprites.find((s) => s.name === 'idle1') || params.sprites[0];

  if (!targetSprite?.dataUrl) {
    return null;
  }
  const cleanBase64 = targetSprite.dataUrl
    .replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '')
    .trim();
  if (!cleanBase64) return null;

  return {
    base64: cleanBase64,
    mimeType: 'image/png',
    poseLabel: targetSprite.name,
  };
}

/**
 * If base_core_a fails to yield a clean painted anchor even after retries, promotes
 * `base_tap` or `base_core_b` to run NEXT in the remaining queue so we acquire a clean
 * painted anchor sprite before locomotion sheets run.
 */
export function prioritizeNextCleanAnchorSheet<T extends { spec: { sheetKey: string } }>(
  queue: T[],
  nextIndex: number
): T[] {
  if (nextIndex >= queue.length - 1) return queue;
  const remaining = queue.slice(nextIndex);
  const preferredIdx = remaining.findIndex((item) => item.spec.sheetKey === 'base_tap');
  const fallbackIdx =
    preferredIdx >= 0
      ? preferredIdx
      : remaining.findIndex((item) => item.spec.sheetKey === 'base_core_b');
  if (fallbackIdx <= 0) {
    return queue;
  }
  const reorderedRemaining = [
    remaining[fallbackIdx],
    ...remaining.slice(0, fallbackIdx),
    ...remaining.slice(fallbackIdx + 1),
  ];
  return [...queue.slice(0, nextIndex), ...reorderedRemaining];
}

/**
 * Resolves IMAGE 3 anchor + reference torso luminance for a template sheet:
 * - `base_walk_b` chains directly from `walk1` of `base_walk_a` (with walk1 torso luminance)
 * - `base_run_a` prefers `walk1` (already 90° side-profile!) over front-facing `idle1`
 * - `base_run_b` chains directly from `run1` of `base_run_a` (with run1 torso luminance), falling back to `walk1`
 * - All other sheets (after sheet 0) use the verified safe `cleanAnchor` (never an unpainted idle1!)
 */
export function resolveTemplateSheetAnchorForChaining(params: {
  sheetKey: string;
  isFirstTemplateSheet: boolean;
  cleanAnchor?: SafeAnchorCandidate | null;
  walk1Anchor?: SafeAnchorCandidate | null;
  walk1TorsoLuminance?: number;
  run1Anchor?: SafeAnchorCandidate | null;
  run1TorsoLuminance?: number;
}): {
  anchorBase64?: string;
  anchorMimeType?: string;
  anchorPoseLabel?: string;
  referenceTorsoLuminance?: number;
} {
  if (params.isFirstTemplateSheet) {
    return {};
  }
  if ((params.sheetKey === 'base_walk_b' || params.sheetKey === 'base_run_a') && params.walk1Anchor?.base64) {
    return {
      anchorBase64: params.walk1Anchor.base64,
      anchorMimeType: params.walk1Anchor.mimeType,
      anchorPoseLabel: 'walk1',
      referenceTorsoLuminance: params.walk1TorsoLuminance,
    };
  }
  if (params.sheetKey === 'base_run_b' && params.run1Anchor?.base64) {
    return {
      anchorBase64: params.run1Anchor.base64,
      anchorMimeType: params.run1Anchor.mimeType,
      anchorPoseLabel: 'run1',
      referenceTorsoLuminance: params.run1TorsoLuminance,
    };
  }
  if (params.sheetKey === 'base_run_b' && params.walk1Anchor?.base64) {
    return {
      anchorBase64: params.walk1Anchor.base64,
      anchorMimeType: params.walk1Anchor.mimeType,
      anchorPoseLabel: 'walk1',
      referenceTorsoLuminance: params.walk1TorsoLuminance,
    };
  }
  if (params.cleanAnchor?.base64) {
    return {
      anchorBase64: params.cleanAnchor.base64,
      anchorMimeType: params.cleanAnchor.mimeType,
      anchorPoseLabel: params.cleanAnchor.poseLabel,
      ...(params.sheetKey === 'base_walk_b' && typeof params.walk1TorsoLuminance === 'number'
        ? { referenceTorsoLuminance: params.walk1TorsoLuminance }
        : {}),
      ...(params.sheetKey === 'base_run_b' && typeof params.run1TorsoLuminance === 'number'
        ? { referenceTorsoLuminance: params.run1TorsoLuminance }
        : {}),
    };
  }
  return {
    ...(params.sheetKey === 'base_walk_b' && typeof params.walk1TorsoLuminance === 'number'
      ? { referenceTorsoLuminance: params.walk1TorsoLuminance }
      : {}),
    ...(params.sheetKey === 'base_run_b' && typeof params.run1TorsoLuminance === 'number'
      ? { referenceTorsoLuminance: params.run1TorsoLuminance }
      : {}),
  };
}

/**
 * Translates raw pipeline / Gemini / HTTP errors into a calm, friendly Portuguese message
 * suitable for both desktop and mobile customers (never exposing raw JSON, HTTP codes, or model names).
 */
export function formatFriendlyPipelineError(rawError?: string | null): string {
  const text = String(rawError || '').trim();
  if (!text) {
    return 'Ocorreu uma instabilidade temporária ao gerar seu pet. Clique em "Tentar novamente" para continuar de onde parou, sem perder o progresso.';
  }

  const lower = text.toLowerCase();

  if (
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('spending cap') ||
    lower.includes('rate-limited') ||
    lower.includes('rate limit') ||
    lower.includes('sobrecarga') ||
    lower.includes('503') ||
    lower.includes('504') ||
    lower.includes('overloaded') ||
    lower.includes('quota')
  ) {
    return 'Nossa fábrica de sprites está com alta demanda neste momento. Aguarde alguns instantes e clique em "Tentar novamente". As etapas já concluídas continuam salvas.';
  }

  if (
    lower.includes('timeout') ||
    lower.includes('tempo limite') ||
    lower.includes('demorou') ||
    lower.includes('aborterror') ||
    lower.includes('aborted')
  ) {
    return 'Esta etapa demorou um pouco mais que o normal para responder. Clique em "Tentar novamente" para retomar de onde parou.';
  }

  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('err_network') ||
    lower.includes('offline') ||
    lower.includes('conexão')
  ) {
    return 'A conexão oscilou durante a produção. Confira sua internet e clique em "Tentar novamente" para continuar de onde parou.';
  }

  if (
    lower.includes('pagamento') ||
    lower.includes('não aprovado') ||
    lower.includes('pendente')
  ) {
    return 'Ainda estamos aguardando a confirmação do pagamento para liberar a produção do seu pet.';
  }

  // Never leak raw JSON payloads, HTTP codes, stack traces, or internal model identifiers
  if (
    /\{\s*"error"|\bhttp\s*\d{3}\b|gemini-|base_[a-z_]+|status["']?\s*:|stack/i.test(text)
  ) {
    return 'Ocorreu uma instabilidade temporária na fábrica de sprites. Clique em "Tentar novamente" para continuar de onde parou, sem perder as etapas já concluídas.';
  }

  return text;
}


