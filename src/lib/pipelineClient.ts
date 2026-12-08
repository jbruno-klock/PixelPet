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

export interface CroppedSheetApiResponse {
  sheet: SpriteSheetKind;
  expectedCount?: number;
  rawSheetDataUrl?: string;
  sprites?: GeneratedSpriteAsset[];
  metrics?: SpritePipelineMetrics;
  error?: string;
}

export interface AnalyzePipelineCache {
  characterSheet: string;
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

export interface PetPipelineSheetCache {
  rawSheets: Partial<Record<SpriteSheetKind, GeneratedRawSheetAsset>>;
  compressedAnchor?: CompressedAnchorImage;
  croppedSprites: Partial<Record<SpriteSheetKind, GeneratedSpriteAsset[]>>;
  rawPreviews: Partial<Record<SpriteSheetKind, RawSpriteSheetPreview>>;
  primaryMetrics?: SpritePipelineMetrics;
}

export interface PipelineOrderCheckpoint {
  analysis?: AnalyzePipelineCache;
  pet1: PetPipelineSheetCache;
  pet2: PetPipelineSheetCache;
}

export function createEmptyOrderCheckpoint(): PipelineOrderCheckpoint {
  return {
    pet1: { rawSheets: {}, croppedSprites: {}, rawPreviews: {} },
    pet2: { rawSheets: {}, croppedSprites: {}, rawPreviews: {} },
  };
}

/**
 * Computes aspect-ratio-preserving dimensions constrained so max(width, height) <= maxDimension.
 * Never upscales images that are already within the target limit.
 */
export function computeConstrainedDimensions(
  width: number,
  height: number,
  maxDimension = 1024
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
 * Compresses a Sheet 1 PNG/WebP/JPEG copy in the browser using HTML5 Canvas to <= 1024px JPEG (quality 0.85)
 * before sending it back to /api/pipeline/generate-sheet as the visual anchor for Sheet 2 & Sheet 3.
 * Keeps the original lossless PNG untouched for the final connected-components crop step.
 */
export async function compressAnchorSheetToJpeg(
  rawBase64: string,
  rawMimeType = 'image/png',
  maxDimension = 1024,
  quality = 0.85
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
        ctx.fillStyle = '#00FF00';
        ctx.fillRect(0, 0, target.width, target.height);
        ctx.drawImage(img, 0, 0, target.width, target.height);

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
 * Executes a single pipeline HTTP step and automatically performs 1 extra retry
 * ONLY when the server responds with HTTP 503 or HTTP 504, preserving all earlier
 * completed sheets in memory without restarting the pipeline.
 */
export async function fetchPipelineJsonWithAutoRetry<T>(
  options: FetchPipelineStepOptions
): Promise<T> {
  const fetchImpl = options.fetchFn ?? fetch;
  const sleepImpl = options.sleepFn ?? defaultSleep;
  const maxAutoRetries = Math.max(0, options.maxAutoRetries ?? 1);
  const retryDelayMs = Math.max(0, options.retryDelayMs ?? 1500);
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
