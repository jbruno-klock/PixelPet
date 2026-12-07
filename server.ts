import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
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
} from './src/lib/pixelRenderer';
import {
  buildLaunchersAndReadme,
  buildPetRuntimeConfig,
  buildPythonSpriteCleanerScript,
  buildWindowsEnginePs1,
} from './src/lib/windowsEngine';
import { DEFAULT_PALETTES, SECONDARY_DUO_PALETTE } from './src/lib/defaults';
import type { AnimalTypeId, Order, PetPalette } from './src/types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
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

function sanitizePalette(candidate: Partial<PetPalette> | undefined, fallback: PetPalette): PetPalette {
  const validPatterns = new Set(['solid', 'tabby', 'spotted', 'tuxedo', 'calico']);
  return {
    primary: candidate?.primary && HEX_COLOR_RE.test(candidate.primary) ? candidate.primary : fallback.primary,
    secondary: candidate?.secondary && HEX_COLOR_RE.test(candidate.secondary) ? candidate.secondary : fallback.secondary,
    accent: candidate?.accent && HEX_COLOR_RE.test(candidate.accent) ? candidate.accent : fallback.accent,
    belly: candidate?.belly && HEX_COLOR_RE.test(candidate.belly) ? candidate.belly : fallback.belly,
    outline: candidate?.outline && HEX_COLOR_RE.test(candidate.outline) ? candidate.outline : fallback.outline,
    eyes: candidate?.eyes && HEX_COLOR_RE.test(candidate.eyes) ? candidate.eyes : fallback.eyes,
    nose: candidate?.nose && HEX_COLOR_RE.test(candidate.nose) ? candidate.nose : fallback.nose,
    collar: candidate?.collar && HEX_COLOR_RE.test(candidate.collar) ? candidate.collar : fallback.collar,
    pattern:
      candidate?.pattern && validPatterns.has(candidate.pattern)
        ? (candidate.pattern as PetPalette['pattern'])
        : fallback.pattern,
  };
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '16mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'pixelpet-studio' });
  });

  // Multimodal Gemini photo analysis -> Character Sheet + Exact Pixel Art Palette
  app.post('/api/pipeline/analyze', async (req, res) => {
    try {
      const { pets, packageType, photos } = req.body as {
        packageType?: 'individual' | 'duo';
        pets?: Array<{
          name: string;
          animalType: AnimalTypeId;
          customAnimalLabel?: string;
          accessories?: string[];
          personality?: string;
          customDescription?: string;
        }>;
        photos?: Array<{ mimeType: string; base64: string }>;
      };

      if (!Array.isArray(pets) || pets.length === 0 || pets.length > 2) {
        res.status(400).json({ error: 'Informe entre 1 e 2 pets válidos para análise.' });
        return;
      }

      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error:
            'Chave GEMINI_API_KEY não configurada no servidor. Verifique Settings > Secrets para ativar a análise multimodal.',
        });
        return;
      }

      const safeParts: Array<
        { inlineData: { mimeType: string; data: string } } | { text: string }
      > = [];

      if (Array.isArray(photos)) {
        for (const photo of photos.slice(0, 6)) {
          if (
            photo &&
            typeof photo.mimeType === 'string' &&
            ALLOWED_IMAGE_MIMES.has(photo.mimeType) &&
            typeof photo.base64 === 'string' &&
            photo.base64.length > 32 &&
            photo.base64.length < 6_000_000
          ) {
            safeParts.push({
              inlineData: {
                mimeType: photo.mimeType,
                data: photo.base64,
              },
            });
          }
        }
      }

      const petSummary = pets
        .map(
          (p, idx) =>
            `Pet ${idx + 1}: Nome="${String(p.name || 'Pet').slice(0, 60)}", Espécie="${
              p.customAnimalLabel || p.animalType
            }", Personalidade="${p.personality || 'carinhoso'}", Acessórios="${(p.accessories || []).join(
              ', '
            )}", Descrição="${String(p.customDescription || '').slice(0, 400)}"`
        )
        .join('\n');

      safeParts.push({
        text: `Você é um diretor de arte especializado em Pixel Art 16-bit/32-bit para Desktop Pets de Windows.
Analise cuidadosamente as fotos enviadas (se houver) e as informações abaixo para gerar um Character Sheet técnico em português do Brasil e paletas hexadecimais fiéis ao animal real.
Pacote: ${packageType === 'duo' ? 'Dupla (2 pets)' : 'Individual (1 pet)'}.
${petSummary}

Retorne estritamente JSON no schema especificado, com cores hexadecimais reais (#RRGGBB) compatíveis com contorno escuro (#1E1B18 ou semelhante) e fundo transparente.`,
      });

      const paletteSchema = {
        type: Type.OBJECT,
        properties: {
          primary: { type: Type.STRING, description: 'Cor principal da pelagem em #RRGGBB' },
          secondary: { type: Type.STRING, description: 'Cor de manchas/listras/sombras em #RRGGBB' },
          accent: { type: Type.STRING, description: 'Cor de destaque interno das orelhas/detalhes em #RRGGBB' },
          belly: { type: Type.STRING, description: 'Cor da barriga/focinho/patinhas em #RRGGBB' },
          outline: { type: Type.STRING, description: 'Contorno pixel art escuro em #RRGGBB' },
          eyes: { type: Type.STRING, description: 'Cor dos olhos em #RRGGBB' },
          nose: { type: Type.STRING, description: 'Cor do focinho/bico em #RRGGBB' },
          collar: { type: Type.STRING, description: 'Cor da coleira ou acessório em #RRGGBB' },
          pattern: {
            type: Type.STRING,
            description: 'Padrão da pelagem: solid, tabby, spotted, tuxedo ou calico',
          },
        },
        required: ['primary', 'secondary', 'accent', 'belly', 'outline', 'eyes', 'nose', 'collar', 'pattern'],
      };

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: { parts: safeParts },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              characterSheet: {
                type: Type.STRING,
                description:
                  'Especificação visual completa em português descrevendo pelagem, cores, manchas, orelhas, olhos, acessórios e diretrizes de animação (3 a 5 frases).',
              },
              palette: paletteSchema,
              secondaryPalette: paletteSchema,
            },
            required: ['characterSheet', 'palette'],
          },
        },
      });

      const rawText = (response.text || '{}').trim();
      const parsed = JSON.parse(rawText) as {
        characterSheet?: string;
        palette?: Partial<PetPalette>;
        secondaryPalette?: Partial<PetPalette>;
      };

      const fallback1 = DEFAULT_PALETTES[pets[0].animalType] || DEFAULT_PALETTES.gato;
      const fallback2 =
        pets[1] ? DEFAULT_PALETTES[pets[1].animalType] || SECONDARY_DUO_PALETTE : SECONDARY_DUO_PALETTE;

      res.json({
        characterSheet:
          typeof parsed.characterSheet === 'string' && parsed.characterSheet.trim().length > 0
            ? parsed.characterSheet.trim().slice(0, 3500)
            : `Folha de personagem Pixel Art 16-bit gerada para ${pets[0].name} com contorno escuro limpo para fundos escuros e 35 animações base alinhadas pela base.`,
        palette: sanitizePalette(parsed.palette, fallback1),
        secondaryPalette:
          packageType === 'duo'
            ? sanitizePalette(parsed.secondaryPalette, fallback2)
            : undefined,
      });
    } catch (error) {
      console.error('Gemini pipeline analyze error:', error);
      res.status(502).json({
        error:
          error instanceof Error
            ? `Falha na análise multimodal da IA: ${error.message}`
            : 'Falha inesperada na análise multimodal da IA.',
      });
    }
  });

  // Real ZIP Package Generator (sprites PNG RGBA + icon.png + pet-config.json + Windows C#/.NET engine + Python worker)
  app.post('/api/pipeline/package', async (req, res) => {
    try {
      const { order } = req.body as { order?: Order };
      if (!order || !Array.isArray(order.pets) || order.pets.length === 0) {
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
      const iconFrame = buildPetSpriteFrame(pet1.animalType, palette1, 'happy1', pet1.accessories || []);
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
          const frame = buildPetSpriteFrame(pet2.animalType, palette2, pose, pet2.accessories || []);
          pet2Folder?.file(`${pose}.png`, renderFrameToPngBuffer(frame, 4));
        }
      }

      // Toys sprites
      const toysFolder = zip.folder('sprites/toys');
      const toySprites: ToySpriteName[] = [
        'ball1', 'ball2', 'ball3', 'ball4',
        'mouse1', 'mouse2',
        'butterfly1', 'butterfly2',
      ];
      for (const toySprite of toySprites) {
        toysFolder?.file(`${toySprite}.png`, renderFrameToPngBuffer(buildToySpriteFrame(toySprite), 4));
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
      const safeName = (pet1.name || 'PixelPet').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'PixelPet';
      const safeOrder = (order.orderNumber || 'ORDER').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24);

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="PixelPet-${safeName}-${safeOrder}.zip"`);
      res.send(zipBuffer);
    } catch (error) {
      console.error('Package ZIP error:', error);
      res.status(500).json({ error: 'Erro ao empacotar o arquivo ZIP do Desktop Pet.' });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`PixelPet Studio server running on http://0.0.0.0:${port}`);
  });
}

createApp();
