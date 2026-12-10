import { buildDefaultSpeciesProfile, sanitizeVisualTraits } from './defaults.js';
import { isPetNaturallyGreen, sliceAndProcessSpriteSheet } from './spriteProcessor.js';
import {
  CHROMA_BG_HEX,
  isWingedSpecies,
  WINGED_SPECIES_MANDATORY_RULE,
} from './spritePrompts.js';
import { buildStrictAccessoryPromptDirective } from './storeCatalog.js';
import type {
  AnimalTypeId,
  LocomotionType,
  PersonalityId,
  SpeciesProfile,
} from './types.js';

export const PREVIEW_ALLOWED_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
export const PREVIEW_MAX_PHOTOS = 3;
export const PREVIEW_MAX_IMAGE_BYTES = 2_500_000;
export const PREVIEW_MAX_TOTAL_BYTES = 4_500_000;
export const PREVIEW_MAX_URL_FETCH_MS = 5_000;

const VALID_ANIMAL_TYPES = new Set<AnimalTypeId>([
  'cachorro',
  'gato',
  'passaro',
  'peixe',
  'reptil',
  'coelho',
  'hamster',
  'outro',
]);

const VALID_PERSONALITIES = new Set<PersonalityId>([
  'carinhoso',
  'brabo',
  'eletrico',
  'dorminhoco',
  'personalizado',
]);

export interface PreviewPhotoInput {
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  base64: string;
  byteLength: number;
}

export interface NormalizedPreviewRequest {
  sessionId: string;
  petName: string;
  animalType: AnimalTypeId;
  customAnimalLabel: string;
  speciesDescription: string;
  personality: PersonalityId;
  accessories: string[];
  visualDetails: string;
  visualTraits: string[];
  speciesProfile: SpeciesProfile;
  photos: PreviewPhotoInput[];
  photoUrls: string[];
}

export interface PreviewValidationSuccess {
  ok: true;
  data: NormalizedPreviewRequest;
}

export interface PreviewValidationFailure {
  ok: false;
  statusCode: 400 | 413;
  error: string;
  code: string;
}

export type PreviewValidationResult = PreviewValidationSuccess | PreviewValidationFailure;

export interface RateLimitConfig {
  ipWindowMs?: number;
  maxPerIp?: number;
  sessionWindowMs?: number;
  maxPerSession?: number;
  now?: () => number;
}

export interface RateLimitDecision {
  allowed: boolean;
  retryAfterSec: number;
  remainingIp: number;
  remainingSession: number;
  reason?: 'ip' | 'session';
}

export class PreviewRateLimiter {
  private readonly ipWindowMs: number;
  private readonly maxPerIp: number;
  private readonly sessionWindowMs: number;
  private readonly maxPerSession: number;
  private readonly nowFn: () => number;

  private readonly ipHits = new Map<string, number[]>();
  private readonly sessionHits = new Map<string, number[]>();

  constructor(config: RateLimitConfig = {}) {
    this.ipWindowMs = config.ipWindowMs ?? 15 * 60 * 1000; // 15 min
    this.maxPerIp = config.maxPerIp ?? 10;
    this.sessionWindowMs = config.sessionWindowMs ?? 24 * 60 * 60 * 1000; // 24h
    this.maxPerSession = config.maxPerSession ?? 4;
    this.nowFn = config.now ?? (() => Date.now());
  }

  private prune(bucket: Map<string, number[]>, key: string, windowMs: number, now: number): number[] {
    const existing = bucket.get(key) ?? [];
    const cutoff = now - windowMs;
    const active = existing.filter((ts) => ts > cutoff);
    if (active.length === 0) {
      bucket.delete(key);
    } else {
      bucket.set(key, active);
    }
    return active;
  }

  private sweepIfLarge(now: number): void {
    if (this.ipHits.size > 500) {
      for (const key of this.ipHits.keys()) {
        this.prune(this.ipHits, key, this.ipWindowMs, now);
      }
    }
    if (this.sessionHits.size > 1000) {
      for (const key of this.sessionHits.keys()) {
        this.prune(this.sessionHits, key, this.sessionWindowMs, now);
      }
    }
  }

  checkAndConsume(ipKey: string, sessionKey?: string): RateLimitDecision {
    const now = this.nowFn();
    this.sweepIfLarge(now);

    const safeIp = (ipKey || 'unknown').trim().slice(0, 128) || 'unknown';
    const safeSession = (sessionKey || '').trim().slice(0, 128);

    const ipList = this.prune(this.ipHits, safeIp, this.ipWindowMs, now);
    const sessionList = safeSession
      ? this.prune(this.sessionHits, safeSession, this.sessionWindowMs, now)
      : [];

    if (ipList.length >= this.maxPerIp) {
      const oldest = ipList[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + this.ipWindowMs - now) / 1000));
      return {
        allowed: false,
        retryAfterSec,
        remainingIp: 0,
        remainingSession: safeSession ? Math.max(0, this.maxPerSession - sessionList.length) : this.maxPerSession,
        reason: 'ip',
      };
    }

    if (safeSession && sessionList.length >= this.maxPerSession) {
      const oldest = sessionList[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + this.sessionWindowMs - now) / 1000));
      return {
        allowed: false,
        retryAfterSec,
        remainingIp: Math.max(0, this.maxPerIp - ipList.length),
        remainingSession: 0,
        reason: 'session',
      };
    }

    ipList.push(now);
    this.ipHits.set(safeIp, ipList);

    if (safeSession) {
      sessionList.push(now);
      this.sessionHits.set(safeSession, sessionList);
    }

    return {
      allowed: true,
      retryAfterSec: 0,
      remainingIp: Math.max(0, this.maxPerIp - ipList.length),
      remainingSession: safeSession
        ? Math.max(0, this.maxPerSession - sessionList.length)
        : this.maxPerSession,
    };
  }
}

export function extractClientIp(headers: Record<string, string | string[] | undefined>, fallbackIp?: string): string {
  const fwd = headers['x-forwarded-for'] ?? headers['X-Forwarded-For'];
  if (typeof fwd === 'string' && fwd.trim()) {
    const first = fwd.split(',')[0]?.trim();
    if (first) return first.slice(0, 128);
  } else if (Array.isArray(fwd) && fwd[0]) {
    const first = fwd[0].split(',')[0]?.trim();
    if (first) return first.slice(0, 128);
  }
  const realIp = headers['x-real-ip'] ?? headers['X-Real-Ip'];
  if (typeof realIp === 'string' && realIp.trim()) {
    return realIp.trim().slice(0, 128);
  }
  return (fallbackIp || 'unknown').trim().slice(0, 128) || 'unknown';
}

export function detectImageMagicMime(buffer: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (!buffer || buffer.length < 12) return null;
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }
  // WebP: "RIFF" .... "WEBP"
  if (
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

function isBlockedIpv4(host: string): boolean {
  const parts = host.split('.');
  if (parts.length !== 4) return false;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b] = nums;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // multicast / reserved
  return true; // Reject ALL bare IPv4 literals for extra safety
}

export function isSafePublicHttpsUrl(rawUrl: string): boolean {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 1024) return false;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;
  if (parsed.port && parsed.port !== '443') return false;

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname || hostname.includes('..')) return false;
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.home.arpa') ||
    hostname === 'metadata.google.internal'
  ) {
    return false;
  }

  // Block IPv6 literals ([::1], [fe80::1], etc.) and bare IPv4 literals
  if (hostname.startsWith('[') || hostname.includes(':')) return false;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(hostname) && isBlockedIpv4(hostname)) return false;
  if (!hostname.includes('.')) return false;

  return true;
}

function parseBase64PhotoCandidate(raw: unknown): {
  ok: true;
  photo: PreviewPhotoInput;
} | {
  ok: false;
  statusCode: 400 | 413;
  error: string;
  code: string;
} {
  let rawBase64 = '';
  let declaredMime = '';

  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    const match = trimmed.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
    if (match) {
      declaredMime = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
      rawBase64 = match[2].replace(/\s+/g, '');
    } else {
      rawBase64 = trimmed.replace(/\s+/g, '');
    }
  } else if (raw && typeof raw === 'object') {
    const obj = raw as { base64?: unknown; dataUrl?: unknown; mimeType?: unknown };
    if (typeof obj.dataUrl === 'string' && obj.dataUrl.trim().startsWith('data:')) {
      return parseBase64PhotoCandidate(obj.dataUrl);
    }
    if (typeof obj.mimeType === 'string') {
      const m = obj.mimeType.trim().toLowerCase();
      declaredMime = m === 'image/jpg' ? 'image/jpeg' : m;
    }
    if (typeof obj.base64 === 'string') {
      rawBase64 = obj.base64.replace(/\s+/g, '');
    }
  }

  if (!rawBase64 || rawBase64.length < 32) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Imagem inválida ou vazia. Envie uma foto JPG, PNG ou WEBP.',
      code: 'PREVIEW_INVALID_IMAGE',
    };
  }

  // Fast base64 length pre-check before allocating buffer
  const maxBase64Chars = Math.ceil((PREVIEW_MAX_IMAGE_BYTES * 4) / 3) + 16;
  if (rawBase64.length > maxBase64Chars) {
    return {
      ok: false,
      statusCode: 413,
      error: 'A foto enviada é muito grande (máximo 2,5 MB por imagem).',
      code: 'PREVIEW_IMAGE_TOO_LARGE',
    };
  }

  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(rawBase64)) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Formato base64 inválido para a foto do pet.',
      code: 'PREVIEW_INVALID_BASE64',
    };
  }

  const buffer = Buffer.from(rawBase64, 'base64');
  if (buffer.length === 0 || buffer.length > PREVIEW_MAX_IMAGE_BYTES) {
    return {
      ok: false,
      statusCode: 413,
      error: 'A foto enviada ultrapassa o limite de 2,5 MB.',
      code: 'PREVIEW_IMAGE_TOO_LARGE',
    };
  }

  const detectedMime = detectImageMagicMime(buffer);
  if (!detectedMime || !PREVIEW_ALLOWED_MIMES.has(detectedMime)) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Formato de imagem não suportado. Envie apenas fotos reais em JPG, PNG ou WEBP.',
      code: 'PREVIEW_UNSUPPORTED_MIME',
    };
  }

  if (declaredMime && !PREVIEW_ALLOWED_MIMES.has(declaredMime)) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Tipo MIME não permitido. Use JPG, PNG ou WEBP.',
      code: 'PREVIEW_UNSUPPORTED_MIME',
    };
  }

  return {
    ok: true,
    photo: {
      mimeType: detectedMime,
      base64: rawBase64,
      byteLength: buffer.length,
    },
  };
}

function clampString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLen);
}

export function validateAndNormalizePreviewPayload(rawBody: unknown): PreviewValidationResult {
  if (!rawBody || typeof rawBody !== 'object') {
    return {
      ok: false,
      statusCode: 400,
      error: 'Corpo da requisição inválido.',
      code: 'PREVIEW_INVALID_BODY',
    };
  }

  const body = rawBody as Record<string, unknown>;
  const sessionId = clampString(body.sessionId, 80).replace(/[^a-zA-Z0-9_-]/g, '');
  const petName = clampString(body.petName ?? body.name, 40) || 'Seu Pet';

  const rawAnimal = clampString(body.animalType, 32).toLowerCase() as AnimalTypeId;
  const animalType: AnimalTypeId = VALID_ANIMAL_TYPES.has(rawAnimal) ? rawAnimal : 'gato';
  const customAnimalLabel = clampString(body.customAnimalLabel ?? body.species, 60);
  const speciesDescription = clampString(body.speciesDescription ?? body.description, 240);

  const rawPersonality = clampString(body.personality, 32).toLowerCase() as PersonalityId;
  const personality: PersonalityId = VALID_PERSONALITIES.has(rawPersonality)
    ? rawPersonality
    : 'carinhoso';

  const accessories = Array.isArray(body.accessories)
    ? body.accessories
        .filter((a): a is string => typeof a === 'string')
        .map((a) => clampString(a, 48))
        .filter((a) => a.length > 0 && a.toLowerCase() !== 'nenhum')
        .slice(0, 6)
    : [];

  const visualDetails = clampString(body.visualDetails ?? body.customDescription, 320);
  const rawVisualTraits = Array.isArray(body.visualTraits)
    ? body.visualTraits.filter((t): t is string => typeof t === 'string')
    : [];
  const visualTraits = sanitizeVisualTraits(rawVisualTraits, accessories);
  const speciesProfile = buildDefaultSpeciesProfile(animalType, customAnimalLabel || undefined);

  const photos: PreviewPhotoInput[] = [];
  const photoUrls: string[] = [];
  let totalBytes = 0;

  const rawPhotosList: unknown[] = [];
  if (Array.isArray(body.photos)) {
    rawPhotosList.push(...body.photos);
  }
  if (body.photo && rawPhotosList.length === 0) {
    rawPhotosList.push(body.photo);
  }
  if (typeof body.photoUrl === 'string' && body.photoUrl.trim()) {
    photoUrls.push(body.photoUrl.trim());
  }
  if (Array.isArray(body.photoUrls)) {
    for (const u of body.photoUrls) {
      if (typeof u === 'string' && u.trim()) {
        photoUrls.push(u.trim());
      }
    }
  }

  for (const item of rawPhotosList.slice(0, PREVIEW_MAX_PHOTOS)) {
    if (typeof item === 'string' && /^https?:\/\//i.test(item.trim())) {
      photoUrls.push(item.trim());
      continue;
    }
    if (item && typeof item === 'object' && typeof (item as { url?: unknown }).url === 'string') {
      const candidateUrl = ((item as { url: string }).url).trim();
      if (/^https?:\/\//i.test(candidateUrl)) {
        photoUrls.push(candidateUrl);
        continue;
      }
    }
    const parsed = parseBase64PhotoCandidate(item);
    if (!parsed.ok) {
      return parsed;
    }
    totalBytes += parsed.photo.byteLength;
    if (totalBytes > PREVIEW_MAX_TOTAL_BYTES) {
      return {
        ok: false,
        statusCode: 413,
        error: 'O tamanho total das fotos ultrapassa o limite de 4,5 MB.',
        code: 'PREVIEW_PAYLOAD_TOO_LARGE',
      };
    }
    photos.push(parsed.photo);
  }

  // Validate any URL entries strictly against SSRF
  const safeUrls: string[] = [];
  for (const rawUrl of photoUrls.slice(0, Math.max(0, PREVIEW_MAX_PHOTOS - photos.length))) {
    if (!isSafePublicHttpsUrl(rawUrl)) {
      return {
        ok: false,
        statusCode: 400,
        error: 'URL de imagem inválida ou não permitida. Use apenas HTTPS público ou envie a foto diretamente.',
        code: 'PREVIEW_INVALID_PHOTO_URL',
      };
    }
    safeUrls.push(rawUrl);
  }

  if (photos.length === 0 && safeUrls.length === 0) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Envie pelo menos 1 foto válida do pet (JPG, PNG ou WEBP) para gerar a prévia.',
      code: 'PREVIEW_MISSING_PHOTO',
    };
  }

  return {
    ok: true,
    data: {
      sessionId,
      petName,
      animalType,
      customAnimalLabel,
      speciesDescription,
      personality,
      accessories,
      visualDetails,
      visualTraits,
      speciesProfile,
      photos,
      photoUrls: safeUrls,
    },
  };
}

export async function fetchSafePreviewPhotoFromUrl(url: string): Promise<PreviewPhotoInput> {
  if (!isSafePublicHttpsUrl(url)) {
    throw new Error('URL de imagem bloqueada por segurança.');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PREVIEW_MAX_URL_FETCH_MS);

  try {
    const response = await fetch(url, {
      method: 'GET',
      redirect: 'error',
      signal: controller.signal,
      headers: {
        Accept: 'image/jpeg,image/png,image/webp',
      },
    });

    if (!response.ok) {
      throw new Error(`Não foi possível baixar a imagem (HTTP ${response.status}).`);
    }

    const contentLengthHeader = response.headers.get('content-length');
    if (contentLengthHeader) {
      const expectedLen = Number(contentLengthHeader);
      if (Number.isFinite(expectedLen) && expectedLen > PREVIEW_MAX_IMAGE_BYTES) {
        throw new Error('A imagem na URL ultrapassa o limite máximo de 2,5 MB.');
      }
    }

    const arrayBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    if (buffer.length === 0 || buffer.length > PREVIEW_MAX_IMAGE_BYTES) {
      throw new Error('A imagem baixada está vazia ou ultrapassa 2,5 MB.');
    }

    const detectedMime = detectImageMagicMime(buffer);
    if (!detectedMime) {
      throw new Error('A URL informada não aponta para uma imagem JPG, PNG ou WEBP válida.');
    }

    return {
      mimeType: detectedMime,
      base64: buffer.toString('base64'),
      byteLength: buffer.length,
    };
  } finally {
    clearTimeout(timer);
  }
}

export function buildSinglePetPreviewPrompt(input: NormalizedPreviewRequest): string {
  const { speciesProfile, petName, personality, accessories, visualDetails, speciesDescription } = input;
  const loco = speciesProfile.locomotionType;

  let poseDirective =
    'sitting or resting calmly facing forward (slight adorable 3/4 front view looking directly at the viewer), bright alert eyes open with crisp white specular highlights, tail/ears/coat silhouette 100% faithful to the photo';
  if (loco === 'flyer') {
    poseDirective =
      'perched calmly facing forward (slight adorable 3/4 front view looking at the viewer) with wings neatly folded, real bird/insect feet/anatomy, bright alert eyes open';
  } else if (loco === 'aquatic') {
    poseDirective =
      'floating gracefully facing slightly toward the viewer (adorable 3/4 front-side aquatic view showing full fins, tail, and colors), bright expressive eyes, NO water bowl or aquarium glass';
  } else if (loco === 'crawler') {
    poseDirective =
      'resting low and cozy facing forward (slight adorable 3/4 front view looking at the viewer) with authentic reptile/shell/crawler anatomy and bright friendly eyes';
  } else if (loco === 'hopper') {
    poseDirective =
      'sitting upright and cozy facing forward (slight adorable 3/4 front view looking at the viewer) with authentic ears, paws, and plush silhouette';
  }

  const accessoriesText = accessories.length > 0 ? accessories.join(', ') : 'Nenhum';
  const accessoryDirective = buildStrictAccessoryPromptDirective(accessories);
  const detailsBlock = [speciesDescription, visualDetails].filter(Boolean).join(' | ');
  const winged = isWingedSpecies({
    animalType: input.animalType,
    customAnimalLabel: input.customAnimalLabel,
    speciesProfile,
    description: detailsBlock,
  });
  const wingedRuleLine = winged
    ? `\n- WINGED SPECIES RULE (MANDATORY): ${WINGED_SPECIES_MANDATORY_RULE}`
    : '';

  return `Create ONE SINGLE centered high-definition 16-bit pixel art sprite ("idle1") of this exact real pet based faithfully on the attached reference photo(s).

MANDATORY ART DIRECTION:
- High-detail 16-bit / 32-bit modern pixel art sprite sheet (SNES/GBA anime-cute style), crisp 1px dark closed outline around the entire silhouette, rich 3-to-4 tone cel shading, expressive eyes with white specular highlights, faithful breed proportions, ears, tail, and coat markings from the reference photo.
- Strictly FORBIDDEN: NOT chunky 8-bit Atari blocks, NO blurry anti-aliasing, NO semi-transparent feathers/wings, NO drop shadows, NO ground lines, NO glass frames/rectangles around poses, NO checkerboard background, NO text or labels, NO multiple poses, NO sprite grid.${wingedRuleLine}
- BACKGROUND: 100% flat solid pure magenta (${CHROMA_BG_HEX}) background from edge to edge with generous empty pure ${CHROMA_BG_HEX} margin around the single centered character.
- COMPOSITION: Draw ONLY ONE SINGLE sprite centered in the square canvas, occupying roughly 60% to 72% of the image height so nothing is ever clipped at the edges.

ACCESSORY LOCK RULE (MANDATORY):
- ${accessoryDirective}

PET DETAILS:
- Name: ${petName}
- Species: ${speciesProfile.speciesLabel} (locomotion: ${loco})
- Real anatomy (MANDATORY): ${speciesProfile.anatomySummary}
- Pose ("idle1"): ${poseDirective}
- Personality vibe: ${personality}
- Chosen Accessory: ${accessoriesText}
${detailsBlock ? `- Special markings / visual notes: ${detailsBlock}` : ''}

Output ONLY this single clean centered 16-bit HD pixel art sprite on pure flat solid magenta (${CHROMA_BG_HEX}) background. ${accessoryDirective}`;
}

export interface ProcessedPreviewSpriteResult {
  spriteDataUrl: string;
  anchorBase64: string;
  anchorMimeType: 'image/png';
  width: number;
  height: number;
  metrics: Awaited<ReturnType<typeof sliceAndProcessSpriteSheet>>['metrics'];
}

export async function processSinglePreviewSprite(
  imageBuffer: Buffer,
  locomotionType: LocomotionType,
  speciesContext?: {
    speciesLabel?: string;
    speciesDescription?: string;
    visualDetails?: string;
  }
): Promise<ProcessedPreviewSpriteResult> {
  const alignmentMode = locomotionType === 'aquatic' ? 'center_base' : 'bottom';
  const naturallyGreen = isPetNaturallyGreen({
    speciesLabel: speciesContext?.speciesLabel,
    description: [speciesContext?.speciesDescription, speciesContext?.visualDetails]
      .filter(Boolean)
      .join(' '),
  });
  const result = await sliceAndProcessSpriteSheet({
    imageBuffer,
    poseNames: ['idle1'],
    cols: 1,
    rows: 1,
    sheet: 'primary',
    alignmentMode,
    isNaturallyGreen: naturallyGreen,
  });

  const sprite = result.sprites[0];
  if (!sprite || !sprite.dataUrl) {
    throw new Error('Não foi possível recortar a prévia do pet. Tente enviar uma foto mais nítida.');
  }

  const anchorBase64 = sprite.dataUrl.replace(/^data:image\/png;base64,/, '');

  return {
    spriteDataUrl: sprite.dataUrl,
    anchorBase64,
    anchorMimeType: 'image/png',
    width: sprite.width,
    height: sprite.height,
    metrics: result.metrics,
  };
}
