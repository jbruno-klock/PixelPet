import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  DEFAULT_PALETTES,
  SECONDARY_DUO_PALETTE,
  parseRequestBody,
  sanitizePalette,
} from '../_lib/defaults.js';
import {
  callGeminiWithRetryAndFallback,
  formatPipelineErrorResponse,
} from '../_lib/geminiRetry.js';
import type { AnimalTypeId, ApiRequest, ApiResponse, PetPalette } from '../_lib/types.js';

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ANALYZE_STAGE = 'Análise multimodal das fotos';
const ANALYZE_PRIMARY_MODEL = 'gemini-4-hydrogen';
const ANALYZE_FALLBACK_MODEL = 'gemini-3.1-flash-lite';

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

  try {
    const parsedBody = parseRequestBody(req.body);
    const { pets, packageType, photos } = parsedBody as {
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
          'Chave GEMINI_API_KEY não configurada no servidor. Configure GEMINI_API_KEY nas variáveis de ambiente da Vercel ou do servidor.',
        stage: ANALYZE_STAGE,
        model: ANALYZE_PRIMARY_MODEL,
        retryable: false,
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
          }", Personalidade="${p.personality || 'carinhoso'}", Acessórios="${(
            p.accessories || []
          ).join(', ')}", Descrição="${String(p.customDescription || '').slice(0, 400)}"`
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
        secondary: {
          type: Type.STRING,
          description: 'Cor de manchas/listras/sombras em #RRGGBB',
        },
        accent: {
          type: Type.STRING,
          description: 'Cor de destaque interno das orelhas/detalhes em #RRGGBB',
        },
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
      required: [
        'primary',
        'secondary',
        'accent',
        'belly',
        'outline',
        'eyes',
        'nose',
        'collar',
        'pattern',
      ],
    };

    const responseSchema = {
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
    };

    const { result: response, modelUsed, usedFallback } =
      await callGeminiWithRetryAndFallback(
        [
          {
            model: ANALYZE_PRIMARY_MODEL,
            execute: (model) =>
              ai.models.generateContent({
                model,
                contents: { parts: safeParts },
                config: {
                  thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                  responseMimeType: 'application/json',
                  responseSchema,
                },
              }),
          },
          {
            model: ANALYZE_FALLBACK_MODEL,
            execute: (model) =>
              ai.models.generateContent({
                model,
                contents: { parts: safeParts },
                config: {
                  thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
                  responseMimeType: 'application/json',
                  responseSchema,
                },
              }),
          },
        ],
        {
          stage: ANALYZE_STAGE,
          maxAttemptsPerModel: 3,
          backoffMs: [2000, 4000],
        }
      );

    const rawText = (response.text || '{}').trim();
    const parsed = JSON.parse(rawText) as {
      characterSheet?: string;
      palette?: Partial<PetPalette>;
      secondaryPalette?: Partial<PetPalette>;
    };

    const fallback1 = DEFAULT_PALETTES[pets[0].animalType] || DEFAULT_PALETTES.gato;
    const fallback2 = pets[1]
      ? DEFAULT_PALETTES[pets[1].animalType] || SECONDARY_DUO_PALETTE
      : SECONDARY_DUO_PALETTE;

    res.status(200).json({
      model: modelUsed,
      usedFallback,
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
    const formatted = formatPipelineErrorResponse(
      error,
      ANALYZE_STAGE,
      ANALYZE_PRIMARY_MODEL
    );
    res.status(formatted.statusCode).json(formatted.payload);
  }
}
