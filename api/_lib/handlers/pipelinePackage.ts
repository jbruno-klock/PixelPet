import JSZip from 'jszip';
import { PNG } from 'pngjs';
import {
  BASE_35_SPRITES,
  PERSONALITY_EXTRA_SPRITES,
  buildPetSpriteFrame,
  buildToySpriteFrame,
  type PixelSpriteFrame,
  type SpritePoseName,
  type ToySpriteName,
} from '../pixelRenderer.js';
import { createTrayIconFromPngBuffer } from '../spriteProcessor.js';
import {
  buildLaunchersAndReadme,
  buildPetRuntimeConfig,
  buildPetSlug,
  buildPythonSpriteCleanerScript,
  buildWindowsEnginePs1,
  encodeUtf8BomCrlf,
} from '../windowsEngine.js';
import {
  DEFAULT_PALETTES,
  HEX_COLOR_RE,
  SECONDARY_DUO_PALETTE,
  parseRequestBody,
  resolveBackendOrderPetsForDuo,
  sanitizePalette,
} from '../defaults.js';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  assertOrderAuthorizedForPipeline,
  markOrderStatusReady,
} from '../orderGuard.js';
import { downloadOrderSpritesForZip } from '../pwaData.js';
import type {
  ApiRequest,
  ApiResponse,
  BackendOrderInput,
  GeneratedSpriteAsset,
} from '../types.js';

function hexToRgba(hex: string): [number, number, number, number] {
  const clean = HEX_COLOR_RE.test(hex) ? hex.slice(1) : '1E1B18';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return [r, g, b, 255];
}

function renderFrameToPngBuffer(frame: PixelSpriteFrame, scale = 4): Buffer {
  const width = frame.gridWidth * scale;
  const height = frame.gridHeight * scale;
  const png = new PNG({ width, height });

  // Explicitly zero all RGBA channels (0,0,0,0) for anti-halo dark wallpaper transparency
  png.data.fill(0);

  for (const px of frame.pixels) {
    const [r, g, b, a] = hexToRgba(px.color);
    for (let dy = 0; dy < scale; dy++) {
      for (let dx = 0; dx < scale; dx++) {
        const outX = px.x * scale + dx;
        const outY = px.y * scale + dy;
        if (outX >= 0 && outX < width && outY >= 0 && outY < height) {
          const idx = (width * outY + outX) << 2;
          png.data[idx] = r;
          png.data[idx + 1] = g;
          png.data[idx + 2] = b;
          png.data[idx + 3] = a;
        }
      }
    }
  }

  return PNG.sync.write(png);
}

function renderTrayIconBuffer(frame: PixelSpriteFrame): Buffer {
  const png = new PNG({ width: 64, height: 64 });
  png.data.fill(0);
  const scale = 2;
  const offsetY = 12;
  for (const px of frame.pixels) {
    const [r, g, b, a] = hexToRgba(px.color);
    for (let dy = 0; dy < scale; dy++) {
      for (let dx = 0; dx < scale; dx++) {
        const outX = px.x * scale + dx;
        const outY = px.y * scale + dy + offsetY;
        if (outX >= 0 && outX < 64 && outY >= 0 && outY < 64) {
          const idx = (64 * outY + outX) << 2;
          png.data[idx] = r;
          png.data[idx + 1] = g;
          png.data[idx + 2] = b;
          png.data[idx + 3] = a;
        }
      }
    }
  }
  return PNG.sync.write(png);
}

function decodeSpriteDataUrl(dataUrl: string): Buffer | null {
  if (typeof dataUrl !== 'string') return null;
  const match = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl.trim());
  if (!match) return null;
  try {
    return Buffer.from(match[1], 'base64');
  } catch {
    return null;
  }
}

function writeHdSpritesToFolder(
  folder: JSZip | null,
  sprites: GeneratedSpriteAsset[]
): Map<string, Buffer> {
  const written = new Map<string, Buffer>();
  if (!folder) return written;

  for (const sprite of sprites) {
    const safePose = (sprite.name || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
    if (!safePose) continue;
    const buf = decodeSpriteDataUrl(sprite.dataUrl);
    if (!buf || buf.length < 32) continue;
    folder.file(`${safePose}.png`, buf);
    written.set(safePose, buf);
  }

  return written;
}

export async function buildOrderZipBuffer(rawOrder: BackendOrderInput): Promise<Buffer> {
  const resolvedPets = resolveBackendOrderPetsForDuo(rawOrder.packageType, rawOrder.pets);
  const order: BackendOrderInput = {
    ...rawOrder,
    pets: resolvedPets,
  };
  const zip = new JSZip();
  const pet1 = order.pets[0];
  const palette1 = sanitizePalette(
    order.palette,
    DEFAULT_PALETTES[pet1.animalType] || DEFAULT_PALETTES.gato
  );

  const pet1Folder = zip.folder('sprites/pet1');
  const hdPet1Sprites = Array.isArray(order.generatedSprites?.pet1)
    ? order.generatedSprites.pet1
    : [];

  if (hdPet1Sprites.length > 0) {
    const written1 = writeHdSpritesToFolder(pet1Folder, hdPet1Sprites);
    const iconSource =
      written1.get('happy1') || written1.get('idle1') || written1.values().next().value;
    if (iconSource) {
      zip.file('icon.png', createTrayIconFromPngBuffer(iconSource));
    } else {
      const fallbackIcon = buildPetSpriteFrame(
        pet1.animalType,
        palette1,
        'happy1',
        pet1.accessories || []
      );
      zip.file('icon.png', renderTrayIconBuffer(fallbackIcon));
    }
  } else {
    const poses1 = new Set<SpritePoseName>([
      ...BASE_35_SPRITES,
      ...(PERSONALITY_EXTRA_SPRITES[pet1.personality] || []),
    ]);
    for (const pose of poses1) {
      const frame = buildPetSpriteFrame(pet1.animalType, palette1, pose, pet1.accessories || []);
      pet1Folder?.file(`${pose}.png`, renderFrameToPngBuffer(frame, 4));
    }
    const customActions1 = order.pets[0]?.customActions ?? order.customActions ?? [];
    for (let i = 0; i < customActions1.length && i < 3; i++) {
      const cid = customActions1[i].id || `custom${i + 1}`;
      const f1 = buildPetSpriteFrame(pet1.animalType, palette1, 'happy1', pet1.accessories || []);
      const f2 = buildPetSpriteFrame(pet1.animalType, palette1, 'happy2', pet1.accessories || []);
      pet1Folder?.file(`${cid}_1.png`, renderFrameToPngBuffer(f1, 4));
      pet1Folder?.file(`${cid}_2.png`, renderFrameToPngBuffer(f2, 4));
    }
    const iconFrame = buildPetSpriteFrame(
      pet1.animalType,
      palette1,
      'happy1',
      pet1.accessories || []
    );
    zip.file('icon.png', renderTrayIconBuffer(iconFrame));
  }

  // Secondary pet if duo
  if (order.packageType === 'duo' && order.pets[1]) {
    const pet2 = order.pets[1];
    const pet2Folder = zip.folder('sprites/pet2');
    const hdPet2Sprites = Array.isArray(order.generatedSprites?.pet2)
      ? order.generatedSprites.pet2
      : [];

    if (hdPet2Sprites.length > 0) {
      writeHdSpritesToFolder(pet2Folder, hdPet2Sprites);
    } else {
      const palette2 = sanitizePalette(
        order.secondaryPalette,
        DEFAULT_PALETTES[pet2.animalType] || SECONDARY_DUO_PALETTE
      );
      const poses2 = new Set<SpritePoseName>([
        ...BASE_35_SPRITES,
        ...(PERSONALITY_EXTRA_SPRITES[pet2.personality] || []),
      ]);
      for (const pose of poses2) {
        const frame = buildPetSpriteFrame(
          pet2.animalType,
          palette2,
          pose,
          pet2.accessories || []
        );
        pet2Folder?.file(`${pose}.png`, renderFrameToPngBuffer(frame, 4));
      }
      const customActions2 = order.pets[1]?.customActions ?? order.secondaryCustomActions ?? [];
      for (let i = 0; i < customActions2.length && i < 3; i++) {
        const cid = customActions2[i].id || `custom${i + 1}`;
        const f1 = buildPetSpriteFrame(pet2.animalType, palette2, 'happy1', pet2.accessories || []);
        const f2 = buildPetSpriteFrame(pet2.animalType, palette2, 'happy2', pet2.accessories || []);
        pet2Folder?.file(`${cid}_1.png`, renderFrameToPngBuffer(f1, 4));
        pet2Folder?.file(`${cid}_2.png`, renderFrameToPngBuffer(f2, 4));
      }
    }

    // Exclusive Duo extras (e.g. sprites/extras/tumble1.png..tumble4.png) — NEVER packaged for single-pet orders
    const hdExtraSprites = Array.isArray(order.generatedSprites?.extras)
      ? order.generatedSprites.extras
      : [];
    if (hdExtraSprites.length > 0) {
      const extrasFolder = zip.folder('sprites/extras');
      writeHdSpritesToFolder(extrasFolder, hdExtraSprites);
    }
  }

  // Toys sprites
  const toysFolder = zip.folder('sprites/toys');
  const toySprites: ToySpriteName[] = [
    'ball1',
    'ball2',
    'ball3',
    'ball4',
    'mouse1',
    'mouse2',
    'butterfly1',
    'butterfly2',
  ];
  for (const toySprite of toySprites) {
    toysFolder?.file(
      `${toySprite}.png`,
      renderFrameToPngBuffer(buildToySpriteFrame(toySprite), 4)
    );
  }

  // Parameterized Windows config + Native C# 5.0 Engine (UTF-8 BOM + CRLF) + Launchers + Docs
  const runtimeConfig = buildPetRuntimeConfig(order);
  zip.file('pet-config.json', JSON.stringify(runtimeConfig, null, 2));
  zip.file('PixelPetEngine.ps1', encodeUtf8BomCrlf(buildWindowsEnginePs1(order)));

  const { openBat, silentVbs, diagnosticoBat, readme } = buildLaunchersAndReadme(order);
  zip.file('Abrir-Pet.bat', Buffer.from(openBat, 'utf8'));
  zip.file('iniciar-silencioso.vbs', Buffer.from(silentVbs, 'utf8'));
  zip.file('diagnostico.bat', Buffer.from(diagnosticoBat, 'utf8'));
  zip.file('LEIA-ME.txt', encodeUtf8BomCrlf(readme));
  zip.file('worker/process_sprites.py', buildPythonSpriteCleanerScript());
  if (order.characterSheet) {
    zip.file('character-sheet.txt', encodeUtf8BomCrlf(order.characterSheet));
  }

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

export async function hydrateOrderSpritesFromStorageIfNeeded(
  order: BackendOrderInput,
  orderId: string | undefined,
  deps: { supabaseClient?: SupabaseClient } = {}
): Promise<{
  order: BackendOrderInput;
  spriteSource: 'hd-client' | 'hd-storage' | 'procedural-fallback';
}> {
  const isDuo = order.packageType === 'duo' && Boolean(order.pets[1]);
  const clientPet1 = Array.isArray(order.generatedSprites?.pet1) ? order.generatedSprites.pet1 : [];
  const clientPet2 = Array.isArray(order.generatedSprites?.pet2) ? order.generatedSprites.pet2 : [];
  const clientExtras = Array.isArray(order.generatedSprites?.extras)
    ? order.generatedSprites.extras
    : [];

  const needsPet1 = clientPet1.length === 0;
  const needsPet2 = isDuo && clientPet2.length === 0;
  const needsExtras = isDuo && clientExtras.length === 0;

  if (!needsPet1 && !needsPet2 && !needsExtras) {
    return { order, spriteSource: 'hd-client' };
  }

  if (!orderId) {
    return {
      order,
      spriteSource: clientPet1.length > 0 ? 'hd-client' : 'procedural-fallback',
    };
  }

  const stored = await downloadOrderSpritesForZip(orderId, isDuo, deps);
  const mergedPet1 = clientPet1.length > 0 ? clientPet1 : stored.pet1;
  const mergedPet2 = clientPet2.length > 0 ? clientPet2 : stored.pet2;
  const mergedExtras = clientExtras.length > 0 ? clientExtras : stored.extras;

  const hydratedFromStorage =
    (needsPet1 && stored.pet1.length > 0) ||
    (needsPet2 && stored.pet2.length > 0) ||
    (needsExtras && stored.extras.length > 0);

  if (!hydratedFromStorage) {
    return {
      order,
      spriteSource: mergedPet1.length > 0 ? 'hd-client' : 'procedural-fallback',
    };
  }

  const nextPets = order.pets.map((pet, idx) => {
    if (idx === 0) {
      return {
        ...pet,
        speciesProfile: pet.speciesProfile ?? stored.meta?.speciesProfile1,
        customActions:
          pet.customActions && pet.customActions.length > 0
            ? pet.customActions
            : stored.meta?.customActions1,
      };
    }
    if (idx === 1) {
      return {
        ...pet,
        speciesProfile: pet.speciesProfile ?? stored.meta?.speciesProfile2,
        customActions:
          pet.customActions && pet.customActions.length > 0
            ? pet.customActions
            : stored.meta?.customActions2,
      };
    }
    return pet;
  });

  return {
    order: {
      ...order,
      pets: nextPets,
      speciesProfile: order.speciesProfile ?? stored.meta?.speciesProfile1,
      secondarySpeciesProfile: order.secondarySpeciesProfile ?? stored.meta?.speciesProfile2,
      customActions:
        order.customActions && order.customActions.length > 0
          ? order.customActions
          : stored.meta?.customActions1,
      secondaryCustomActions:
        order.secondaryCustomActions && order.secondaryCustomActions.length > 0
          ? order.secondaryCustomActions
          : stored.meta?.customActions2,
      generatedSprites: {
        pet1: mergedPet1,
        ...(mergedPet2.length > 0 ? { pet2: mergedPet2 } : {}),
        ...(mergedExtras.length > 0 ? { extras: mergedExtras } : {}),
      },
    },
    spriteSource: 'hd-storage',
  };
}

export default async function pipelinePackageHandler(req: ApiRequest, res: ApiResponse) {
  if (req.method === 'OPTIONS') {
    res.status(204);
    res.end?.();
    return;
  }

  if (req.method !== 'POST') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.status(405).json({ error: 'Método não permitido. Use POST.' });
    return;
  }

  try {
    const parsedBody = parseRequestBody(req.body);
    const { orderId, accessToken, order } = parsedBody as {
      orderId?: string;
      accessToken?: string;
      order?: BackendOrderInput;
    };
    if (!order || !Array.isArray(order.pets) || order.pets.length === 0) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.status(400).json({ error: 'Pedido inválido para empacotamento.' });
      return;
    }

    const effectiveOrderId =
      typeof orderId === 'string' && orderId.trim().length > 0 ? orderId.trim() : order.id;

    // HARD PAYMENT GUARD: Must authorize before building & returning the Windows ZIP package
    const auth = await assertOrderAuthorizedForPipeline(req, effectiveOrderId, accessToken, {
      isNewRun: false,
    });
    if (!auth.authorized) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.status(auth.statusCode).json({
        error: auth.error || 'Acesso não autorizado para empacotar este pedido.',
      });
      return;
    }

    const normalizedPets = resolveBackendOrderPetsForDuo(order.packageType, order.pets);
    const authoritativeAddons =
      !auth.isAdmin && auth.order
        ? Array.isArray(auth.order.selected_addons) && auth.order.selected_addons.length > 0
          ? auth.order.selected_addons
          : ['ball']
        : order.selected_addons ?? order.selectedAddons ?? order.toys ?? ['ball'];
    const authoritativeAccessory =
      !auth.isAdmin && auth.order && typeof auth.order.selected_accessory === 'string'
        ? auth.order.selected_accessory
        : order.selected_accessory ?? order.selectedAccessory;
    const normalizedOrder: BackendOrderInput = {
      ...order,
      pets: normalizedPets,
      toys: authoritativeAddons,
      selectedAddons: authoritativeAddons,
      selected_addons: authoritativeAddons,
      ...(authoritativeAccessory
        ? {
            selectedAccessory: authoritativeAccessory,
            selected_accessory: authoritativeAccessory,
          }
        : {}),
    };

    const targetStorageOrderId = auth.order?.id || effectiveOrderId;
    const { order: hydratedOrder, spriteSource } = await hydrateOrderSpritesFromStorageIfNeeded(
      normalizedOrder,
      targetStorageOrderId
    );

    const zipBuffer = await buildOrderZipBuffer(hydratedOrder);
    if (auth.order?.id) {
      await markOrderStatusReady(auth.order.id);
    }

    const pet1 = hydratedOrder.pets[0];
    const rawSlugSource =
      hydratedOrder.packageType === 'duo' && hydratedOrder.pets[1]?.name
        ? `${pet1.name || 'PixelPet'} & ${hydratedOrder.pets[1].name}`
        : pet1.name || 'PixelPet';
    const safeName = buildPetSlug(rawSlugSource, 36);
    const safeOrder = (hydratedOrder.orderNumber || 'ORDER')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 24);

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('X-PixelPet-Sprite-Source', spriteSource);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="PixelPet-${safeName}-${safeOrder}.zip"`
    );
    res.status(200).send(zipBuffer);
  } catch (error) {
    console.error('Package ZIP error:', error);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.status(500).json({ error: 'Erro ao empacotar o arquivo ZIP do Desktop Pet.' });
  }
}
