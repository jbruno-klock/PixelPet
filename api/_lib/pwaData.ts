import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  buildDefaultSpeciesProfile,
  sanitizeCustomActions,
  sanitizeSpeciesProfile,
} from './defaults.js';
import { normalizeAddonId } from './storeCatalog.js';
import { getSupabaseAdmin } from './supabaseAdmin.js';
import type {
  AnimalTypeId,
  CustomActionDef,
  GeneratedSpriteAsset,
  PersonalityId,
  SpeciesProfile,
} from './types.js';

export const PWA_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const PWA_SPRITES_BUCKET = 'pet-sprites';
export const PWA_FALLBACK_BUCKET = 'pet-photos';
export const PWA_SIGNED_URL_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

// Reserved deterministic demo UUIDs (nil namespace) for offline/preview QA without real orders
export const DEMO_PWA_FLYER_TOKEN = '00000000-0000-4000-8000-000000000001';
export const DEMO_PWA_DUO_TOKEN = '00000000-0000-4000-8000-000000000002';

const READY_OR_PAID_ORDER_STATUSES = new Set(['pago', 'gerando_sprites', 'pronto', 'enviado']);
const CANCELLED_ORDER_STATUSES = new Set(['cancelado', 'cancelled', 'rejected', 'refunded']);

export interface PwaPetItemPayload {
  id: 'pet1' | 'pet2';
  name: string;
  personality: PersonalityId;
  speciesProfile: SpeciesProfile;
  customActions: CustomActionDef[];
  sprites: Record<string, string>;
}

export interface PwaPetApiResponse {
  status: 'ready' | 'pending' | 'not_found';
  orderCode?: string;
  planType?: '1_pet' | '2_pets';
  selectedAddons?: string[];
  pets?: PwaPetItemPayload[];
  message?: string;
  error?: string;
}

export interface PwaManifestJson {
  id: string;
  name: string;
  short_name: string;
  description: string;
  start_url: string;
  scope: string;
  display: 'standalone';
  orientation: 'any';
  background_color: string;
  theme_color: string;
  icons: Array<{
    src: string;
    sizes: string;
    type: string;
    purpose: 'any' | 'maskable';
  }>;
}

interface PwaStoredMeta {
  speciesProfile1?: SpeciesProfile;
  speciesProfile2?: SpeciesProfile;
  customActions1?: CustomActionDef[];
  customActions2?: CustomActionDef[];
  updatedAt?: string;
}

export function isValidPwaToken(raw: unknown): raw is string {
  return typeof raw === 'string' && PWA_UUID_RE.test(raw.trim());
}

export function sanitizeOrderIdForStorage(orderId: string): string {
  return String(orderId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 80);
}

export function sanitizePoseFilename(poseName: string): string {
  return String(poseName || '')
    .trim()
    .replace(/\.png$/i, '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 40);
}

function mapSpeciesToAnimalType(rawSpecies?: string | null): AnimalTypeId {
  const s = String(rawSpecies || '').trim().toLowerCase();
  if (s === 'dog' || s.includes('cachorro') || s.includes('cão') || s.includes('cao')) {
    return 'cachorro';
  }
  if (s === 'cat' || s.includes('gato')) return 'gato';
  if (
    s === 'bird' ||
    s.includes('ave') ||
    s.includes('pássaro') ||
    s.includes('passaro') ||
    s.includes('calopsita') ||
    s.includes('joaninha') ||
    s.includes('abelha') ||
    s.includes('borboleta')
  ) {
    return 'passaro';
  }
  if (s === 'fish' || s.includes('peixe') || s.includes('aquát') || s.includes('aquat')) {
    return 'peixe';
  }
  if (
    s === 'reptile' ||
    s.includes('réptil') ||
    s.includes('reptil') ||
    s.includes('tartaruga') ||
    s.includes('cobra') ||
    s.includes('lagarto')
  ) {
    return 'reptil';
  }
  if (s === 'rabbit' || s.includes('coelho')) return 'coelho';
  if (s.includes('hamster') || s.includes('roedor')) return 'hamster';
  return 'outro';
}

function normalizePersonality(raw?: string | null): PersonalityId {
  const v = String(raw || '').trim().toLowerCase();
  if (v === 'brabo' || v === 'angry') return 'brabo';
  if (v === 'eletrico' || v === 'elétrico' || v === 'playful') return 'eletrico';
  if (v === 'dorminhoco' || v === 'lazy' || v === 'preguicoso') return 'dorminhoco';
  if (v === 'personalizado' || v === 'custom') return 'personalizado';
  return 'carinhoso';
}

function normalizeAddonsList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return ['ball'];
  const out = new Set<string>(['ball']);
  for (const item of raw) {
    const id = normalizeAddonId(item);
    if (id) out.add(id);
  }
  return Array.from(out);
}

export function buildManifestShortName(displayName: string): string {
  const clean = String(displayName || 'PixelPet')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return 'PixelPet';
  if (clean.length <= 12) return clean;
  const firstWord = clean.split(' ')[0] || clean;
  if (firstWord.length >= 3 && firstWord.length <= 12) {
    return firstWord;
  }
  return clean.slice(0, 12).trim();
}

export function buildDynamicPwaManifest(params: {
  token: string;
  petNames: string[];
}): PwaManifestJson {
  const cleanToken = params.token.trim();
  const safeNames = params.petNames
    .map((n) => String(n || '').replace(/[\r\n\t]+/g, ' ').trim())
    .filter(Boolean);
  const displayName =
    safeNames.length >= 2
      ? `${safeNames[0]} & ${safeNames[1]}`
      : safeNames[0] || 'Meu Pet';
  const startUrl = `/pwa/${encodeURIComponent(cleanToken)}`;

  return {
    id: startUrl,
    name: `PixelPet — ${displayName}`,
    short_name: buildManifestShortName(displayName),
    description: `Companheiro interativo em Pixel Art (${displayName}) pronto para jogar no celular e tablet.`,
    start_url: startUrl,
    scope: startUrl,
    display: 'standalone',
    orientation: 'any',
    background_color: '#FAF5EB',
    theme_color: '#E06D4D',
    icons: [
      {
        src: '/pwa-icon-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/pwa-icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/pwa-icon-maskable-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}

function buildDemoPwaPayload(token: string): PwaPetApiResponse | null {
  if (token === DEMO_PWA_FLYER_TOKEN) {
    const profile = buildDefaultSpeciesProfile('passaro', 'Calopsita');
    const customActions: CustomActionDef[] = [
      {
        id: 'custom1',
        label: 'Pirueta 360°',
        frame1Prompt: 'aerial loop takeoff',
        frame2Prompt: 'aerial loop spin',
        motionType: 'fly_loop',
        reactionText: '✨',
        triggerOnPet: false,
      },
      {
        id: 'custom2',
        label: 'Cantarolar',
        frame1Prompt: 'happy singing',
        frame2Prompt: 'musical wings',
        motionType: 'hop',
        reactionText: '♪',
        triggerOnPet: true,
      },
    ];
    return {
      status: 'ready',
      orderCode: 'PP-DEMO-FLY',
      planType: '1_pet',
      selectedAddons: ['ball', 'mouse', 'butterfly', 'bundle'],
      pets: [
        {
          id: 'pet1',
          name: 'Bento',
          personality: 'eletrico',
          speciesProfile: profile,
          customActions,
          sprites: {
            idle1: '/demo-pets/calopsita/idle1.png',
            walk1: '/demo-pets/calopsita/walk1.png',
            run1: '/demo-pets/calopsita/run1.png',
            happy1: '/demo-pets/calopsita/happy1.png',
            sleep1: '/demo-pets/calopsita/sleep1.png',
            jump: '/demo-pets/calopsita/jump.png',
          },
        },
      ],
    };
  }

  if (token === DEMO_PWA_DUO_TOKEN) {
    const catProfile = buildDefaultSpeciesProfile('gato', 'Gato Malhado');
    const catActions: CustomActionDef[] = [
      {
        id: 'custom1',
        label: 'Cambalhota',
        frame1Prompt: 'rolling playful cat',
        frame2Prompt: 'paws up happy cat',
        motionType: 'roll',
        reactionText: '★',
        triggerOnPet: false,
      },
    ];
    const dogProfile = buildDefaultSpeciesProfile('cachorro', 'Cachorro Caramelo');
    const dogActions: CustomActionDef[] = [
      {
        id: 'custom1',
        label: 'Arrancada Feliz',
        frame1Prompt: 'excited dash',
        frame2Prompt: 'happy bark jump',
        motionType: 'dart',
        reactionText: '♥',
        triggerOnPet: false,
      },
    ];
    return {
      status: 'ready',
      orderCode: 'PP-DEMO-DUO',
      planType: '2_pets',
      selectedAddons: ['ball', 'butterfly'],
      pets: [
        {
          id: 'pet1',
          name: 'Mostarda',
          personality: 'carinhoso',
          speciesProfile: catProfile,
          customActions: catActions,
          sprites: {
            idle1: '/demo-pets/gato/idle1.png',
            walk1: '/demo-pets/gato/walk1.png',
            run1: '/demo-pets/gato/run1.png',
            happy1: '/demo-pets/gato/happy1.png',
            sleep1: '/demo-pets/gato/sleep1.png',
            jump: '/demo-pets/gato/jump.png',
          },
        },
        {
          id: 'pet2',
          name: 'Pipoca',
          personality: 'eletrico',
          speciesProfile: dogProfile,
          customActions: dogActions,
          sprites: {
            idle1: '/demo-pets/cao/idle1.png',
            walk1: '/demo-pets/cao/walk1.png',
            run1: '/demo-pets/cao/run1.png',
            happy1: '/demo-pets/cao/happy1.png',
            sleep1: '/demo-pets/cao/sleep1.png',
            jump: '/demo-pets/cao/jump.png',
          },
        },
      ],
    };
  }

  return null;
}

function decodePngDataUrl(dataUrl: string): Buffer | null {
  if (typeof dataUrl !== 'string') return null;
  const match = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl.trim());
  if (!match) return null;
  try {
    return Buffer.from(match[1], 'base64');
  } catch {
    return null;
  }
}

async function resolveWritableSpritesBucket(
  supabase: SupabaseClient
): Promise<{ bucket: string; prefix: string }> {
  try {
    const { data: buckets } = await supabase.storage.listBuckets();
    const hasPrimary = Array.isArray(buckets) && buckets.some((b) => b.name === PWA_SPRITES_BUCKET);
    if (hasPrimary) {
      return { bucket: PWA_SPRITES_BUCKET, prefix: '' };
    }
    const { error: createErr } = await supabase.storage.createBucket(PWA_SPRITES_BUCKET, {
      public: false,
      fileSizeLimit: 2 * 1024 * 1024,
      allowedMimeTypes: ['image/png', 'application/json'],
    });
    if (!createErr) {
      return { bucket: PWA_SPRITES_BUCKET, prefix: '' };
    }
  } catch {
    // Fall back to existing private bucket under dedicated pwa-sprites prefix
  }
  return { bucket: PWA_FALLBACK_BUCKET, prefix: 'pwa-sprites/' };
}

export async function ensureOrderPwaToken(
  orderId: string,
  supabaseClient?: SupabaseClient
): Promise<string | null> {
  const cleanOrderId = String(orderId || '').trim();
  if (!cleanOrderId) return null;
  try {
    const supabase = supabaseClient || getSupabaseAdmin();
    const { data, error } = await supabase
      .from('orders')
      .select('id, pwa_token')
      .eq('id', cleanOrderId)
      .maybeSingle();

    if (error || !data) return null;
    const existing = (data as { pwa_token?: unknown }).pwa_token;
    if (isValidPwaToken(existing)) {
      return existing.trim();
    }

    const nextToken = crypto.randomUUID();
    const { error: updateErr } = await supabase
      .from('orders')
      .update({ pwa_token: nextToken })
      .eq('id', cleanOrderId)
      .is('pwa_token', null);

    if (!updateErr) {
      return nextToken;
    }
    // Re-read in case concurrent sheet set it first
    const { data: reread } = await supabase
      .from('orders')
      .select('pwa_token')
      .eq('id', cleanOrderId)
      .maybeSingle();
    const tokenAfter = (reread as { pwa_token?: unknown } | null)?.pwa_token;
    return isValidPwaToken(tokenAfter) ? tokenAfter.trim() : null;
  } catch {
    return null;
  }
}

/**
 * Best-effort persistence of cropped HD PNG sprites + speciesProfile metadata to Supabase Storage
 * so /pwa/:token works seamlessly across phones, tablets, and offline caches.
 * Never throws so the sprite pipeline is never disrupted.
 */
export async function persistOrderSpritesForPwa(params: {
  orderId: string;
  planType?: '1_pet' | '2_pets';
  petIndex?: 1 | 2;
  isExtras?: boolean;
  sprites: GeneratedSpriteAsset[];
  speciesProfile?: SpeciesProfile;
  customActions?: CustomActionDef[];
  supabaseClient?: SupabaseClient;
}): Promise<{ savedCount: number; pwaToken: string | null }> {
  const safeOrderId = sanitizeOrderIdForStorage(params.orderId);
  if (!safeOrderId || !Array.isArray(params.sprites) || params.sprites.length === 0) {
    return { savedCount: 0, pwaToken: null };
  }

  try {
    const supabase = params.supabaseClient || getSupabaseAdmin();
    const { bucket, prefix } = await resolveWritableSpritesBucket(supabase);
    const petIdx: 1 | 2 = params.petIndex === 2 ? 2 : 1;
    const isDuo = params.planType === '2_pets' || petIdx === 2;
    const folder = params.isExtras
      ? `${prefix}${safeOrderId}/sprites/extras`
      : isDuo
        ? `${prefix}${safeOrderId}/sprites/pet${petIdx}`
        : `${prefix}${safeOrderId}/sprites`;

    let savedCount = 0;
    const uploadTasks = params.sprites.map(async (sprite) => {
      const safePose = sanitizePoseFilename(sprite.name);
      if (!safePose) return;
      const buf = decodePngDataUrl(sprite.dataUrl);
      if (!buf || buf.length < 32) return;
      const objectPath = `${folder}/${safePose}.png`;
      const { error } = await supabase.storage.from(bucket).upload(objectPath, buf, {
        contentType: 'image/png',
        upsert: true,
      });
      if (!error) savedCount += 1;
    });

    await Promise.all(uploadTasks);

    // Merge and persist pwa-meta.json with exact speciesProfile & customActions
    const metaPath = `${prefix}${safeOrderId}/pwa-meta.json`;
    let existingMeta: PwaStoredMeta = {};
    try {
      const { data: metaBlob } = await supabase.storage.from(bucket).download(metaPath);
      if (metaBlob) {
        const text = await metaBlob.text();
        const parsed = JSON.parse(text);
        if (parsed && typeof parsed === 'object') {
          existingMeta = parsed as PwaStoredMeta;
        }
      }
    } catch {
      // No existing meta file yet
    }

    const nextMeta: PwaStoredMeta = {
      ...existingMeta,
      updatedAt: new Date().toISOString(),
    };
    if (params.speciesProfile) {
      if (petIdx === 2) nextMeta.speciesProfile2 = params.speciesProfile;
      else nextMeta.speciesProfile1 = params.speciesProfile;
    }
    if (Array.isArray(params.customActions) && params.customActions.length > 0) {
      if (petIdx === 2) nextMeta.customActions2 = params.customActions;
      else nextMeta.customActions1 = params.customActions;
    }

    await supabase.storage
      .from(bucket)
      .upload(metaPath, Buffer.from(JSON.stringify(nextMeta), 'utf8'), {
        contentType: 'application/json',
        upsert: true,
      });

    const pwaToken = await ensureOrderPwaToken(params.orderId, supabase);
    return { savedCount, pwaToken };
  } catch (err) {
    console.warn('persistOrderSpritesForPwa warning (non-fatal):', err);
    return { savedCount: 0, pwaToken: null };
  }
}

async function listAndSignSpriteFolder(
  supabase: SupabaseClient,
  bucket: string,
  folderPath: string
): Promise<Record<string, string>> {
  const cleanFolder = folderPath.replace(/^\/+|\/+$/g, '');
  const { data: entries, error } = await supabase.storage.from(bucket).list(cleanFolder, {
    limit: 120,
  });
  if (error || !Array.isArray(entries) || entries.length === 0) {
    return {};
  }

  const pngFiles = entries
    .map((e) => e.name)
    .filter((name): name is string => typeof name === 'string' && /\.png$/i.test(name));

  if (pngFiles.length === 0) return {};

  const fullPaths = pngFiles.map((name) => `${cleanFolder}/${name}`);
  const spritesMap: Record<string, string> = {};

  const { data: signedList, error: signErr } = await supabase.storage
    .from(bucket)
    .createSignedUrls(fullPaths, PWA_SIGNED_URL_TTL_SECONDS);

  if (!signErr && Array.isArray(signedList)) {
    for (let i = 0; i < signedList.length; i++) {
      const entry = signedList[i];
      const fileName = pngFiles[i];
      const poseKey = sanitizePoseFilename(fileName);
      if (poseKey && entry?.signedUrl) {
        spritesMap[poseKey] = entry.signedUrl;
      }
    }
  } else {
    // Fallback to individual signing if batch signing is unavailable in a custom/mock client
    for (let i = 0; i < fullPaths.length; i++) {
      const poseKey = sanitizePoseFilename(pngFiles[i]);
      if (!poseKey) continue;
      const { data: single } = await supabase.storage
        .from(bucket)
        .createSignedUrl(fullPaths[i], PWA_SIGNED_URL_TTL_SECONDS);
      if (single?.signedUrl) {
        spritesMap[poseKey] = single.signedUrl;
      }
    }
  }

  return spritesMap;
}

async function loadSpritesForOrderFromStorage(
  supabase: SupabaseClient,
  orderId: string,
  isDuo: boolean
): Promise<{
  pet1Sprites: Record<string, string>;
  pet2Sprites: Record<string, string>;
  meta: PwaStoredMeta | null;
}> {
  const safeOrderId = sanitizeOrderIdForStorage(orderId);
  const candidates: Array<{ bucket: string; prefix: string }> = [
    { bucket: PWA_SPRITES_BUCKET, prefix: `${safeOrderId}` },
    { bucket: PWA_FALLBACK_BUCKET, prefix: `pwa-sprites/${safeOrderId}` },
  ];

  for (const { bucket, prefix } of candidates) {
    let pet1Sprites: Record<string, string> = {};
    let pet2Sprites: Record<string, string> = {};

    if (isDuo) {
      const [p1, p2] = await Promise.all([
        listAndSignSpriteFolder(supabase, bucket, `${prefix}/sprites/pet1`),
        listAndSignSpriteFolder(supabase, bucket, `${prefix}/sprites/pet2`),
      ]);
      pet1Sprites = p1;
      pet2Sprites = p2;
      if (Object.keys(pet1Sprites).length === 0) {
        pet1Sprites = await listAndSignSpriteFolder(supabase, bucket, `${prefix}/sprites`);
      }
    } else {
      pet1Sprites = await listAndSignSpriteFolder(supabase, bucket, `${prefix}/sprites`);
      if (Object.keys(pet1Sprites).length === 0) {
        pet1Sprites = await listAndSignSpriteFolder(supabase, bucket, `${prefix}/sprites/pet1`);
      }
    }

    if (Object.keys(pet1Sprites).length > 0 || Object.keys(pet2Sprites).length > 0) {
      let meta: PwaStoredMeta | null = null;
      try {
        const { data: metaBlob } = await supabase.storage
          .from(bucket)
          .download(`${prefix}/pwa-meta.json`);
        if (metaBlob) {
          const parsed = JSON.parse(await metaBlob.text());
          if (parsed && typeof parsed === 'object') {
            meta = parsed as PwaStoredMeta;
          }
        }
      } catch {
        // Optional metadata file
      }
      return { pet1Sprites, pet2Sprites, meta };
    }
  }

  return { pet1Sprites: {}, pet2Sprites: {}, meta: null };
}

function inferSheetKindFromPoseName(poseName: string): GeneratedSpriteAsset['sheet'] {
  if (/^walk[1-4]$/i.test(poseName)) return 'base_walk_a';
  if (/^walk[5-8]$/i.test(poseName)) return 'base_walk_b';
  if (/^run[1-4]$/i.test(poseName)) return 'base_run_a';
  if (/^run[5-8]$/i.test(poseName) || poseName === 'sprint') return 'base_run_b';
  if (/^tumble/i.test(poseName)) return 'tumble';
  if (/^tap/i.test(poseName)) return 'base_tap';
  if (/^(custom|hiss|bite|scratch|flip|spin)/i.test(poseName)) return 'tertiary';
  if (/^(sleep|stretch|jump|fall|grab|crouch|stalk)/i.test(poseName)) return 'secondary';
  return 'primary';
}

async function blobToBuffer(raw: unknown): Promise<Buffer | null> {
  if (!raw) return null;
  if (Buffer.isBuffer(raw)) return raw;
  if (raw instanceof Uint8Array) return Buffer.from(raw);
  if (typeof (raw as { arrayBuffer?: () => Promise<ArrayBuffer> }).arrayBuffer === 'function') {
    const ab = await (raw as { arrayBuffer: () => Promise<ArrayBuffer> }).arrayBuffer();
    return Buffer.from(ab);
  }
  return null;
}

async function downloadSpriteFolderAsAssets(
  supabase: SupabaseClient,
  bucket: string,
  folderPath: string
): Promise<GeneratedSpriteAsset[]> {
  const cleanFolder = folderPath.replace(/^\/+|\/+$/g, '');
  const { data: entries, error } = await supabase.storage.from(bucket).list(cleanFolder, {
    limit: 120,
  });
  if (error || !Array.isArray(entries) || entries.length === 0) {
    return [];
  }

  const pngFiles = entries
    .map((e) => e.name)
    .filter((name): name is string => typeof name === 'string' && /\.png$/i.test(name))
    .sort((a, b) => a.localeCompare(b));

  if (pngFiles.length === 0) return [];

  const assets: GeneratedSpriteAsset[] = [];
  const BATCH_SIZE = 12;

  for (let i = 0; i < pngFiles.length; i += BATCH_SIZE) {
    const batch = pngFiles.slice(i, i + BATCH_SIZE);
    const downloaded = await Promise.all(
      batch.map(async (fileName) => {
        const poseKey = sanitizePoseFilename(fileName);
        if (!poseKey) return null;
        try {
          const { data: blob, error: dlErr } = await supabase.storage
            .from(bucket)
            .download(`${cleanFolder}/${fileName}`);
          if (dlErr || !blob) return null;
          const buf = await blobToBuffer(blob);
          if (!buf || buf.length < 32) return null;
          const asset: GeneratedSpriteAsset = {
            name: poseKey,
            width: 220,
            height: 180,
            bottomY: 168,
            dataUrl: `data:image/png;base64,${buf.toString('base64')}`,
            sheet: inferSheetKindFromPoseName(poseKey),
          };
          return asset;
        } catch {
          return null;
        }
      })
    );
    for (const item of downloaded) {
      if (item) assets.push(item);
    }
  }

  return assets;
}

export interface StoredOrderSpritesForZip {
  pet1: GeneratedSpriteAsset[];
  pet2: GeneratedSpriteAsset[];
  extras: GeneratedSpriteAsset[];
  meta: PwaStoredMeta | null;
}

/**
 * Downloads persisted HD PNG sprites from Supabase Storage so /api/pipeline/package
 * ALWAYS packs the real 16-bit sprites even after a page reload, tab close, or cross-device download.
 * Never throws: returns empty arrays on failure so caller can handle fallback cleanly.
 */
export async function downloadOrderSpritesForZip(
  orderId: string,
  isDuo: boolean,
  deps: { supabaseClient?: SupabaseClient } = {}
): Promise<StoredOrderSpritesForZip> {
  const safeOrderId = sanitizeOrderIdForStorage(orderId);
  if (!safeOrderId) {
    return { pet1: [], pet2: [], extras: [], meta: null };
  }

  try {
    const supabase = deps.supabaseClient || getSupabaseAdmin();
    const candidates: Array<{ bucket: string; prefix: string }> = [
      { bucket: PWA_SPRITES_BUCKET, prefix: `${safeOrderId}` },
      { bucket: PWA_FALLBACK_BUCKET, prefix: `pwa-sprites/${safeOrderId}` },
    ];

    for (const { bucket, prefix } of candidates) {
      let pet1: GeneratedSpriteAsset[] = [];
      let pet2: GeneratedSpriteAsset[] = [];
      let extras: GeneratedSpriteAsset[] = [];

      if (isDuo) {
        const [p1, p2, ex] = await Promise.all([
          downloadSpriteFolderAsAssets(supabase, bucket, `${prefix}/sprites/pet1`),
          downloadSpriteFolderAsAssets(supabase, bucket, `${prefix}/sprites/pet2`),
          downloadSpriteFolderAsAssets(supabase, bucket, `${prefix}/sprites/extras`),
        ]);
        pet1 = p1;
        pet2 = p2;
        extras = ex;
        if (pet1.length === 0) {
          pet1 = await downloadSpriteFolderAsAssets(supabase, bucket, `${prefix}/sprites`);
        }
      } else {
        pet1 = await downloadSpriteFolderAsAssets(supabase, bucket, `${prefix}/sprites`);
        if (pet1.length === 0) {
          pet1 = await downloadSpriteFolderAsAssets(supabase, bucket, `${prefix}/sprites/pet1`);
        }
      }

      if (pet1.length > 0 || pet2.length > 0) {
        let meta: PwaStoredMeta | null = null;
        try {
          const { data: metaBlob } = await supabase.storage
            .from(bucket)
            .download(`${prefix}/pwa-meta.json`);
          if (metaBlob) {
            const text =
              typeof (metaBlob as { text?: () => Promise<string> }).text === 'function'
                ? await (metaBlob as { text: () => Promise<string> }).text()
                : (await blobToBuffer(metaBlob))?.toString('utf8') || '';
            const parsed = JSON.parse(text);
            if (parsed && typeof parsed === 'object') {
              meta = parsed as PwaStoredMeta;
            }
          }
        } catch {
          // Optional metadata file
        }
        return { pet1, pet2, extras, meta };
      }
    }
  } catch (err) {
    console.warn('downloadOrderSpritesForZip warning (non-fatal):', err);
  }

  return { pet1: [], pet2: [], extras: [], meta: null };
}

export async function loadOrderPwaPayload(
  rawToken: unknown,
  deps: { supabaseClient?: SupabaseClient } = {}
): Promise<{ statusCode: number; body: PwaPetApiResponse }> {
  const token = typeof rawToken === 'string' ? rawToken.trim() : '';
  if (!isValidPwaToken(token)) {
    return {
      statusCode: 400,
      body: {
        status: 'not_found',
        error: 'Token inválido. Verifique o link do seu PixelPet.',
      },
    };
  }

  // Deterministic preview showcase tokens (zero PII, static pixel art sprites)
  const demoPayload = buildDemoPwaPayload(token);
  if (demoPayload) {
    return { statusCode: 200, body: demoPayload };
  }

  let supabase: SupabaseClient;
  try {
    supabase = deps.supabaseClient || getSupabaseAdmin();
  } catch (err) {
    return {
      statusCode: 503,
      body: {
        status: 'not_found',
        error:
          err instanceof Error ? err.message : 'Serviço indisponível no momento.',
      },
    };
  }

  // STRICT PRIVACY: select ONLY non-PII columns from orders (never customer_name/email/whatsapp/admin_notes/access_token)
  const { data: orderRow, error: queryError } = await supabase
    .from('orders')
    .select(
      'id, pwa_token, status, payment_status, plan_type, selected_addons, pet_name, pet_species, pet_size, pet_personality, pet_notes, second_pet_name, second_pet_species, second_pet_personality, second_pet_notes, created_at'
    )
    .eq('pwa_token', token)
    .maybeSingle();

  if (queryError) {
    console.error('api/pwa/pet DB error:', queryError);
    return {
      statusCode: 500,
      body: {
        status: 'not_found',
        error: 'Erro ao buscar os dados do seu PixelPet.',
      },
    };
  }

  if (!orderRow) {
    return {
      statusCode: 404,
      body: {
        status: 'not_found',
        error: 'PixelPet não encontrado para este link.',
      },
    };
  }

  const row = orderRow as Record<string, unknown>;
  const orderId = String(row.id || '').trim();
  const orderCode = `PP-${orderId.slice(-6).toUpperCase()}`;
  const orderStatus = String(row.status || '').trim().toLowerCase();
  const paymentStatus = String(row.payment_status || '').trim().toLowerCase();

  if (CANCELLED_ORDER_STATUSES.has(orderStatus) || CANCELLED_ORDER_STATUSES.has(paymentStatus)) {
    return {
      statusCode: 404,
      body: {
        status: 'not_found',
        error: 'Este pedido não está mais disponível.',
      },
    };
  }

  const isPaid = paymentStatus === 'approved' || READY_OR_PAID_ORDER_STATUSES.has(orderStatus);
  const rawPlan = String(row.plan_type || '').trim().toLowerCase();
  const isDuo = rawPlan === '2_pets' || rawPlan === 'duo' || Boolean(row.second_pet_name);
  const planType: '1_pet' | '2_pets' = isDuo ? '2_pets' : '1_pet';
  const selectedAddons = normalizeAddonsList(row.selected_addons);

  if (!isPaid) {
    return {
      statusCode: 200,
      body: {
        status: 'pending',
        orderCode,
        planType,
        selectedAddons,
        message: 'Aguardando confirmação do pagamento e geração dos sprites do seu PixelPet.',
      },
    };
  }

  const { pet1Sprites, pet2Sprites, meta } = await loadSpritesForOrderFromStorage(
    supabase,
    orderId,
    isDuo
  );

  if (Object.keys(pet1Sprites).length === 0) {
    return {
      statusCode: 200,
      body: {
        status: 'pending',
        orderCode,
        planType,
        selectedAddons,
        message: 'Os sprites HD do seu PixelPet ainda estão sendo preparados. Atualize em instantes!',
      },
    };
  }

  const pet1Name = String(row.pet_name || 'Meu Pet').trim() || 'Meu Pet';
  const pet1SpeciesStr = String(row.pet_species || 'gato').trim();
  const pet1AnimalType = mapSpeciesToAnimalType(pet1SpeciesStr);
  const pet1Profile = sanitizeSpeciesProfile(
    meta?.speciesProfile1,
    pet1AnimalType,
    pet1SpeciesStr
  );
  const pet1CustomActions = meta?.customActions1?.length
    ? sanitizeCustomActions(meta.customActions1)
    : [];

  const pets: PwaPetItemPayload[] = [
    {
      id: 'pet1',
      name: pet1Name,
      personality: normalizePersonality(String(row.pet_personality || '')),
      speciesProfile: pet1Profile,
      customActions: pet1CustomActions,
      sprites: pet1Sprites,
    },
  ];

  if (isDuo && (row.second_pet_name || Object.keys(pet2Sprites).length > 0)) {
    const pet2Name = String(row.second_pet_name || 'Pet 2').trim() || 'Pet 2';
    const pet2SpeciesStr = String(row.second_pet_species || 'gato').trim();
    const pet2AnimalType = mapSpeciesToAnimalType(pet2SpeciesStr);
    const pet2Profile = sanitizeSpeciesProfile(
      meta?.speciesProfile2,
      pet2AnimalType,
      pet2SpeciesStr
    );
    const pet2CustomActions = meta?.customActions2?.length
      ? sanitizeCustomActions(meta.customActions2)
      : [];

    pets.push({
      id: 'pet2',
      name: pet2Name,
      personality: normalizePersonality(String(row.second_pet_personality || '')),
      speciesProfile: pet2Profile,
      customActions: pet2CustomActions,
      sprites: Object.keys(pet2Sprites).length > 0 ? pet2Sprites : pet1Sprites,
    });
  }

  return {
    statusCode: 200,
    body: {
      status: 'ready',
      orderCode,
      planType,
      selectedAddons,
      pets,
    },
  };
}
