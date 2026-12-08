import { GoogleGenAI } from '@google/genai';
import {
  DEFAULT_PALETTES,
  parseRequestBody,
  sanitizePalette,
} from '../_lib/defaults.js';
import {
  callGeminiWithRetryAndFallback,
  formatPipelineErrorResponse,
} from '../_lib/geminiRetry.js';
import {
  TARGET_BOTTOM_Y,
  TARGET_FRAME_HEIGHT,
  TARGET_FRAME_WIDTH,
  createCompactAnchorJpeg,
  sliceAndProcessSpriteSheet,
} from '../_lib/spriteProcessor.js';
import {
  PRIMARY_SHEET_GRID,
  buildPrimarySheetPrompt,
  buildSecondarySheetPrompt,
  getSecondarySheetGrid,
} from '../_lib/spritePrompts.js';
import type {
  ApiRequest,
  ApiResponse,
  BackendPetInput,
  PetPalette,
  SpriteSheetKind,
} from '../_lib/types.js';

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const DEFAULT_IMAGE_MODEL_CHAIN = [
  'gemini-2.5-flash-image',
  'gemini-2.5-flash-image-preview',
  'gemini-3-pro-image-preview',
] as const;

export function getImageModelFallbackChain(): string[] {
  const custom = (process.env.GEMINI_IMAGE_MODEL || '').trim();
  const ordered = custom
    ? [custom, ...DEFAULT_IMAGE_MODEL_CHAIN]
    : [...DEFAULT_IMAGE_MODEL_CHAIN];
  return Array.from(new Set(ordered));
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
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

export default async function handler(req: ApiRequest, res: ApiResponse) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method === 'OPTIONS') {
    res.status(204);
    res.end?.();
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Método não permitido. Use POST.' });
    return;
  }

  let stageLabel = 'Fábrica de Sprites — Geração da folha em Pixel Art';
  const modelChain = getImageModelFallbackChain();

  try {
    const parsedBody = parseRequestBody(req.body);
    const {
      sheet,
      pet,
      characterSheet,
      palette,
      photos,
      anchorSheetBase64,
      anchorSheetMimeType,
      referenceScale,
    } = parsedBody as {
      sheet?: SpriteSheetKind;
      pet?: BackendPetInput;
      characterSheet?: string;
      palette?: Partial<PetPalette>;
      photos?: Array<{ mimeType: string; base64: string }>;
      anchorSheetBase64?: string;
      anchorSheetMimeType?: string;
      referenceScale?: number;
    };

    if (sheet !== 'primary' && sheet !== 'secondary') {
      res.status(400).json({ error: 'Informe sheet="primary" ou sheet="secondary".' });
      return;
    }

    stageLabel =
      sheet === 'primary'
        ? 'Fábrica de Sprites — Folha Principal (âncora visual)'
        : 'Fábrica de Sprites — Folha Extra (poses dinâmicas)';

    if (!pet || typeof pet.name !== 'string' || !pet.animalType) {
      res.status(400).json({ error: 'Dados do pet inválidos para geração da folha de sprites.' });
      return;
    }

    if (sheet === 'secondary' && (!anchorSheetBase64 || typeof anchorSheetBase64 !== 'string')) {
      res.status(400).json({
        error:
          'A folha principal (anchorSheetBase64) é obrigatória como âncora visual para gerar a segunda folha.',
      });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(500).json({
        error:
          'Chave GEMINI_API_KEY não configurada no servidor. Configure GEMINI_API_KEY nas variáveis de ambiente da Vercel.',
        code: 'MISSING_GEMINI_API_KEY',
        stage: stageLabel,
        model: modelChain[0],
        httpStatus: 500,
        retryable: false,
      });
      return;
    }

    const fallbackPalette = DEFAULT_PALETTES[pet.animalType] || DEFAULT_PALETTES.gato;
    const safePalette = sanitizePalette(palette, fallbackPalette);
    const safeCharacterSheet =
      typeof characterSheet === 'string' && characterSheet.trim().length > 0
        ? characterSheet.trim().slice(0, 3500)
        : `Pet ${pet.name} (${pet.animalType}) com pelagem fiel às fotos enviadas e personalidade ${pet.personality}.`;

    const grid =
      sheet === 'primary'
        ? PRIMARY_SHEET_GRID
        : getSecondarySheetGrid(pet.personality || 'carinhoso');

    const promptText =
      sheet === 'primary'
        ? buildPrimarySheetPrompt({
            pet,
            characterSheet: safeCharacterSheet,
            palette: safePalette,
          })
        : buildSecondarySheetPrompt({
            pet,
            characterSheet: safeCharacterSheet,
            palette: safePalette,
            grid,
          });

    const parts: Array<
      { inlineData: { mimeType: string; data: string } } | { text: string }
    > = [];

    // Sheet 2 uses Sheet 1 as its visual anchor reference image
    if (sheet === 'secondary' && anchorSheetBase64) {
      const safeAnchorMime =
        typeof anchorSheetMimeType === 'string' && ALLOWED_IMAGE_MIMES.has(anchorSheetMimeType)
          ? anchorSheetMimeType
          : 'image/jpeg';
      parts.push({
        inlineData: {
          mimeType: safeAnchorMime,
          data: anchorSheetBase64,
        },
      });
    }

    // Attach client pet reference photos (up to 3 for Sheet 1, 1 supplementary for Sheet 2)
    if (Array.isArray(photos)) {
      const limit = sheet === 'primary' ? 3 : 1;
      for (const photo of photos.slice(0, limit)) {
        if (
          photo &&
          typeof photo.mimeType === 'string' &&
          ALLOWED_IMAGE_MIMES.has(photo.mimeType) &&
          typeof photo.base64 === 'string' &&
          photo.base64.length > 32 &&
          photo.base64.length < 5_000_000
        ) {
          parts.push({
            inlineData: {
              mimeType: photo.mimeType,
              data: photo.base64,
            },
          });
        }
      }
    }

    parts.push({ text: promptText });

    const candidates = modelChain.map((modelName) => ({
      model: modelName,
      execute: (model: string) =>
        ai.models.generateContent({
          model,
          contents: { parts },
          config: {
            responseModalities: ['TEXT', 'IMAGE'],
            imageConfig: {
              aspectRatio: grid.aspectRatio,
            },
          },
        }),
    }));

    const { result: response, modelUsed, usedFallback } =
      await callGeminiWithRetryAndFallback(candidates, {
        stage: stageLabel,
        maxAttemptsPerModel: 3,
        backoffMs: [2000, 4000],
      });

    let generatedImageBase64: string | null = null;
    for (const part of response.candidates?.[0]?.content?.parts ?? []) {
      if (part.inlineData?.data) {
        generatedImageBase64 = part.inlineData.data;
        break;
      }
    }

    if (!generatedImageBase64) {
      res.status(500).json({
        error: `Erro na etapa "${stageLabel}" (modelo: ${modelUsed}): o modelo não retornou nenhuma parte inlineData de imagem na resposta.`,
        code: 'PIPELINE_EMPTY_IMAGE',
        stage: stageLabel,
        model: modelUsed,
        httpStatus: 500,
        retryable: true,
      });
      return;
    }

    const rawSheetBuffer = Buffer.from(generatedImageBase64, 'base64');
    const processed = sliceAndProcessSpriteSheet({
      imageBuffer: rawSheetBuffer,
      poseNames: grid.poses.map((p) => p.name),
      cols: grid.cols,
      rows: grid.rows,
      sheet,
      referenceScale: sheet === 'secondary' ? referenceScale : undefined,
      targetWidth: TARGET_FRAME_WIDTH,
      targetHeight: TARGET_FRAME_HEIGHT,
      bottomY: TARGET_BOTTOM_Y,
    });

    // Only return compact anchor JPEG for Sheet 1 so Sheet 2 can lock onto the exact visual design
    const anchor = sheet === 'primary' ? createCompactAnchorJpeg(rawSheetBuffer, 1024) : null;

    res.status(200).json({
      sheet,
      model: modelUsed,
      usedFallback,
      anchorSheetBase64: anchor?.base64,
      anchorSheetMimeType: anchor?.mimeType,
      sprites: processed.sprites,
      metrics: processed.metrics,
    });
  } catch (error) {
    console.error('Sprite sheet generation error:', error);
    const formatted = formatPipelineErrorResponse(error, stageLabel, modelChain[0]);
    res.status(formatted.statusCode).json(formatted.payload);
  }
}
