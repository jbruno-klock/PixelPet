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
  grayMannequinPoses?: string[];
  clonedLocomotionDetected?: boolean;
  locomotionSimilarity?: number;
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
export const PIPELINE_AUTO_RETRY_MAX = 2;
export const PIPELINE_AUTO_RETRY_DELAY_MS = 2000;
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
          resolve({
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
          resolve({
            base64: cleanBase64,
            mimeType: safeMime,
            dataUrl: originalDataUrl,
            width: target.width,
            height: target.height,
          });
          return;
        }
        resolve({
          base64: match[1],
          mimeType: 'image/jpeg',
          dataUrl: jpegDataUrl,
          width: target.width,
          height: target.height,
        });
      } catch {
        resolve({
          base64: cleanBase64,
          mimeType: safeMime,
          dataUrl: originalDataUrl,
          width: 0,
          height: 0,
        });
      }
    };
    img.onerror = () => {
      resolve({
        base64: cleanBase64,
        mimeType: safeMime,
        dataUrl: originalDataUrl,
        width: 0,
        height: 0,
      });
    };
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
          resolve({ mimeType: safeMime, base64: cleanBase64 });
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, target.width, target.height);
        ctx.drawImage(img, 0, 0, target.width, target.height);

        const clampedQuality = Math.min(0.95, Math.max(0.5, quality));
        const jpegDataUrl = canvas.toDataURL('image/jpeg', clampedQuality);
        const match = /^data:image\/jpeg;base64,(.+)$/.exec(jpegDataUrl);
        if (!match || !match[1]) {
          resolve({ mimeType: safeMime, base64: cleanBase64 });
          return;
        }
        resolve({
          mimeType: 'image/jpeg',
          base64: match[1],
        });
      } catch {
        resolve({ mimeType: safeMime, base64: cleanBase64 });
      }
    };
    img.onerror = () => {
      resolve({ mimeType: safeMime, base64: cleanBase64 });
    };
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
  return status === 503 || status === 504;
}

export interface FetchPipelineStepOptions {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
  fallbackError: string;
  maxAutoRetries?: number;
  retryDelayMs?: number;
  onRetry?: (retryAttempt: number, statusCode: number) => void;
  fetchFn?: typeof fetch;
  sleepFn?: (ms: number) => Promise<void>;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Executes a single pipeline HTTP step and automatically performs up to 2 extra retries
 * (2-second interval by default) when the server responds with HTTP 503 or HTTP 504,
 * preserving all earlier completed steps/sheets in memory without restarting the pipeline.
 */
export async function fetchPipelineJsonWithAutoRetry<T>(
  options: FetchPipelineStepOptions
): Promise<T> {
  const fetchImpl = options.fetchFn ?? fetch;
  const sleepImpl = options.sleepFn ?? defaultSleep;
  const maxAutoRetries = Math.max(0, options.maxAutoRetries ?? PIPELINE_AUTO_RETRY_MAX);
  const retryDelayMs = Math.max(0, options.retryDelayMs ?? PIPELINE_AUTO_RETRY_DELAY_MS);
  const serializedBody = JSON.stringify(options.body);

  for (let attempt = 0; attempt <= maxAutoRetries; attempt++) {
    const response = await fetchImpl(options.url, {
      method: 'POST',
      headers: options.headers,
      body: serializedBody,
    });

    if (isRetryableSheetStatus(response.status) && attempt < maxAutoRetries) {
      options.onRetry?.(attempt + 1, response.status);
      if (retryDelayMs > 0) {
        await sleepImpl(retryDelayMs);
      }
      continue;
    }

    return parseApiJsonResponse<T>(response, options.fallbackError);
  }

  throw new Error(options.fallbackError);
}
