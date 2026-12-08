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
} from '../../src/lib/pixelRenderer';
import {
  buildLaunchersAndReadme,
  buildPetRuntimeConfig,
  buildPythonSpriteCleanerScript,
  buildWindowsEnginePs1,
} from '../../src/lib/windowsEngine';
import { DEFAULT_PALETTES, SECONDARY_DUO_PALETTE } from '../../src/lib/defaults';
import type { Order, PetPalette } from '../../src/types';

export interface ApiRequest {
  method?: string;
  body?: unknown;
  headers?: Record<string, string | string[] | undefined>;
}

export interface ApiResponse {
  status: (code: number) => ApiResponse;
  setHeader: (name: string, value: string) => unknown;
  json: (body: unknown) => unknown;
  send: (body: unknown) => unknown;
  end?: () => unknown;
}

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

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

function sanitizePalette(
  candidate: Partial<PetPalette> | undefined,
  fallback: PetPalette
): PetPalette {
  const validPatterns = new Set(['solid', 'tabby', 'spotted', 'tuxedo', 'calico']);
  return {
    primary:
      candidate?.primary && HEX_COLOR_RE.test(candidate.primary)
        ? candidate.primary
        : fallback.primary,
    secondary:
      candidate?.secondary && HEX_COLOR_RE.test(candidate.secondary)
        ? candidate.secondary
        : fallback.secondary,
    accent:
      candidate?.accent && HEX_COLOR_RE.test(candidate.accent)
        ? candidate.accent
        : fallback.accent,
    belly:
      candidate?.belly && HEX_COLOR_RE.test(candidate.belly)
        ? candidate.belly
        : fallback.belly,
    outline:
      candidate?.outline && HEX_COLOR_RE.test(candidate.outline)
        ? candidate.outline
        : fallback.outline,
    eyes:
      candidate?.eyes && HEX_COLOR_RE.test(candidate.eyes) ? candidate.eyes : fallback.eyes,
    nose:
      candidate?.nose && HEX_COLOR_RE.test(candidate.nose) ? candidate.nose : fallback.nose,
    collar:
      candidate?.collar && HEX_COLOR_RE.test(candidate.collar)
        ? candidate.collar
        : fallback.collar,
    pattern:
      candidate?.pattern && validPatterns.has(candidate.pattern)
        ? (candidate.pattern as PetPalette['pattern'])
        : fallback.pattern,
  };
}

function parseRequestBody(body: unknown): Record<string, unknown> {
  if (!body) return {};
  if (typeof body === 'string') {
    try {
      return JSON.parse(body) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  if (Buffer.isBuffer(body)) {
    try {
      return JSON.parse(body.toString('utf8')) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  if (typeof body === 'object') {
    return body as Record<string, unknown>;
  }
  return {};
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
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
    const { order } = parsedBody as { order?: Order };
    if (!order || !Array.isArray(order.pets) || order.pets.length === 0) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.status(400).json({ error: 'Pedido inválido para empacotamento.' });
      return;
    }

    const zip = new JSZip();
    const pet1 = order.pets[0];
    const palette1 = sanitizePalette(
      order.palette,
      DEFAULT_PALETTES[pet1.animalType] || DEFAULT_PALETTES.gato
    );

    const poses1 = new Set<SpritePoseName>([
      ...BASE_35_SPRITES,
      ...(PERSONALITY_EXTRA_SPRITES[pet1.personality] || []),
    ]);

    const pet1Folder = zip.folder('sprites/pet1');
    for (const pose of poses1) {
      const frame = buildPetSpriteFrame(pet1.animalType, palette1, pose, pet1.accessories || []);
      pet1Folder?.file(`${pose}.png`, renderFrameToPngBuffer(frame, 4));
    }

    // Generate 64x64 tray icon
    const iconFrame = buildPetSpriteFrame(
      pet1.animalType,
      palette1,
      'happy1',
      pet1.accessories || []
    );
    zip.file('icon.png', renderTrayIconBuffer(iconFrame));

    // Secondary pet if duo
    if (order.packageType === 'duo' && order.pets[1]) {
      const pet2 = order.pets[1];
      const palette2 = sanitizePalette(
        order.secondaryPalette,
        DEFAULT_PALETTES[pet2.animalType] || SECONDARY_DUO_PALETTE
      );
      const poses2 = new Set<SpritePoseName>([
        ...BASE_35_SPRITES,
        ...(PERSONALITY_EXTRA_SPRITES[pet2.personality] || []),
      ]);
      const pet2Folder = zip.folder('sprites/pet2');
      for (const pose of poses2) {
        const frame = buildPetSpriteFrame(
          pet2.animalType,
          palette2,
          pose,
          pet2.accessories || []
        );
        pet2Folder?.file(`${pose}.png`, renderFrameToPngBuffer(frame, 4));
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

    // Parameterized Windows config + Native C#/.NET Engine + Launchers + Python Worker
    const runtimeConfig = buildPetRuntimeConfig(order);
    zip.file('pet-config.json', JSON.stringify(runtimeConfig, null, 2));
    zip.file('PixelPetEngine.ps1', buildWindowsEnginePs1());

    const { openBat, silentVbs, readme } = buildLaunchersAndReadme(order);
    zip.file('Abrir-Pet.bat', openBat);
    zip.file('iniciar-silencioso.vbs', silentVbs);
    zip.file('LEIA-ME.txt', readme);
    zip.file('worker/process_sprites.py', buildPythonSpriteCleanerScript());
    if (order.characterSheet) {
      zip.file('character-sheet.txt', order.characterSheet);
    }

    const zipBuffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    const safeName =
      (pet1.name || 'PixelPet').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'PixelPet';
    const safeOrder = (order.orderNumber || 'ORDER')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 24);

    res.setHeader('Content-Type', 'application/zip');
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
