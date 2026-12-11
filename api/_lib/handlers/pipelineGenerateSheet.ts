import { GoogleGenAI } from '@google/genai';
import {
  DEFAULT_PALETTES,
  parseRequestBody,
  sanitizeCustomActions,
  sanitizePalette,
  sanitizeSpeciesProfile,
  sanitizeVisualTraits,
} from '../defaults.js';
import {
  callGeminiWithRetryAndFallback,
  formatPipelineErrorResponse,
} from '../geminiRetry.js';
import {
  assertOrderAuthorizedForPipeline,
  downloadOrderPhotosFromStorage,
} from '../orderGuard.js';
import { ensureNeutralAnchorJpeg } from '../spriteProcessor.js';
import {
  isTemplateSheetKind,
  resolveTemplateArchetype,
  type DuoPairKey,
  type TemplateArchetypeId,
} from '../poseTemplates.js';
import {
  buildAnchoredSheetPrompt,
  buildDuoTumbleReskinPrompt,
  buildGallopSheetPrompt,
  buildPrimarySheetPrompt,
  buildTemplateReskinPrompt,
  getSheetGridSpec,
} from '../spritePrompts.js';
import type {
  ApiRequest,
  ApiResponse,
  BackendPetInput,
  CustomActionDef,
  PetPalette,
  SpeciesProfile,
  SpriteSheetKind,
} from '../types.js';

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const VALID_SHEETS = new Set<SpriteSheetKind>([
  'primary',
  'walk',
  'gallop',
  'secondary',
  'tertiary',
  'base_core_a',
  'base_core_b',
  'base_tap',
  'base_walk',
  'base_walk_a',
  'base_walk_b',
  'base_run',
  'base_run_a',
  'base_run_b',
  'personality',
  'tumble',
]);
const DEFAULT_IMAGE_MODEL_CHAIN = ['gemini-2.5-flash-image'] as const;

export const IMAGE_SHEET_TOTAL_BUDGET_MS = 45_000;
export const IMAGE_SHEET_ATTEMPT_TIMEOUT_MS = 45_000;
export const IMAGE_SHEET_MAX_ELAPSED_FOR_RETRY_MS = 20_000;
export const IMAGE_SHEET_MIN_REMAINING_FOR_RETRY_MS = 22_000;
export const IMAGE_SHEET_TIMEOUT_ERROR_MESSAGE =
  'A IA demorou mais que o esperado nesta folha. Reprocessando...';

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

function getStageLabel(sheet: SpriteSheetKind): string {
  if (sheet === 'primary') {
    return 'Fábrica de Sprites — Folha 1 (âncora visual · 12 poses base)';
  }
  if (sheet === 'walk') {
    return 'Fábrica de Sprites — Folha Caminhada 2x2 (walk1..walk4)';
  }
  if (sheet === 'gallop') {
    return 'Fábrica de Sprites — Folha Galope 2x2 (run1..run4)';
  }
  if (sheet === 'secondary') {
    return 'Fábrica de Sprites — Folha 2 (física, sono e queda)';
  }
  if (sheet === 'base_core_a') {
    return 'Fábrica de Sprites — Molde Base A (3x3)';
  }
  if (sheet === 'base_core_b') {
    return 'Fábrica de Sprites — Molde Base B (3x2)';
  }
  if (sheet === 'base_tap') {
    return 'Fábrica de Sprites — Molde Interação Tela (2x2)';
  }
  if (sheet === 'base_walk' || sheet === 'base_walk_a' || sheet === 'base_walk_b') {
    return sheet === 'base_walk_a'
      ? 'Fábrica de Sprites — Molde Caminhada A 2x2 (walk1..walk4)'
      : sheet === 'base_walk_b'
        ? 'Fábrica de Sprites — Molde Caminhada B 2x2 (walk5..walk8)'
        : 'Fábrica de Sprites — Molde Caminhada (reskin fiel)';
  }
  if (sheet === 'base_run' || sheet === 'base_run_a' || sheet === 'base_run_b') {
    return sheet === 'base_run_a'
      ? 'Fábrica de Sprites — Molde Corrida A 2x2 (run1..run4)'
      : sheet === 'base_run_b'
        ? 'Fábrica de Sprites — Molde Corrida B 2x2 (run5..run8)'
        : 'Fábrica de Sprites — Molde Corrida (reskin fiel)';
  }
  if (sheet === 'personality') {
    return 'Fábrica de Sprites — Molde Personalidade (2x2)';
  }
  if (sheet === 'tumble') {
    return 'Fábrica de Sprites — Molde Dupla Tumble (2x2)';
  }
  return 'Fábrica de Sprites — Folha 3 (ações e personalidade)';
}

export default async function pipelineGenerateSheetHandler(req: ApiRequest, res: ApiResponse) {
  const invocationStartedAt = Date.now();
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
      orderId,
      accessToken,
      sheet,
      pet,
      selectedAccessory,
      characterSheet,
      palette,
      speciesProfile,
      visualTraits,
      customActions,
      photos,
      anchorSheetBase64,
      anchorSheetMimeType,
      standingAnchorBase64,
      standingAnchorMimeType,
      previewAnchorBase64,
      previewAnchorMimeType,
      templateBase64,
      templateMimeType,
      templateArchetype,
      duoPairKey,
      templateCols,
      templateRows,
      templatePoses,
      anchorPoseLabel,
      recolorRetryPoses,
      fullSheetRecolorRetry,
      brightnessMismatchRetry,
      cloneRetry,
      secondaryPet,
      secondaryPalette,
      secondaryCharacterSheet,
      secondaryAnchorBase64,
      secondaryAnchorMimeType,
      secondaryPhotos,
    } = parsedBody as {
      orderId?: string;
      accessToken?: string;
      sheet?: SpriteSheetKind;
      pet?: BackendPetInput;
      selectedAccessory?: string;
      characterSheet?: string;
      palette?: Partial<PetPalette>;
      speciesProfile?: Partial<SpeciesProfile>;
      visualTraits?: string[];
      customActions?: CustomActionDef[];
      photos?: Array<{ mimeType: string; base64: string }>;
      anchorSheetBase64?: string;
      anchorSheetMimeType?: string;
      standingAnchorBase64?: string;
      standingAnchorMimeType?: string;
      previewAnchorBase64?: string;
      previewAnchorMimeType?: string;
      templateBase64?: string;
      templateMimeType?: string;
      templateArchetype?: TemplateArchetypeId;
      duoPairKey?: DuoPairKey;
      templateCols?: number;
      templateRows?: number;
      templatePoses?: string[];
      anchorPoseLabel?: string;
      recolorRetryPoses?: string[];
      fullSheetRecolorRetry?: boolean;
      brightnessMismatchRetry?: boolean;
      cloneRetry?: boolean;
      secondaryPet?: BackendPetInput;
      secondaryPalette?: Partial<PetPalette>;
      secondaryCharacterSheet?: string;
      secondaryAnchorBase64?: string;
      secondaryAnchorMimeType?: string;
      secondaryPhotos?: Array<{ mimeType: string; base64: string }>;
    };

    if (!sheet || !VALID_SHEETS.has(sheet)) {
      res.status(400).json({
        error:
          'Informe um valor válido para sheet ("primary", "gallop", "secondary", "tertiary" ou uma folha-molde).',
      });
      return;
    }

    stageLabel = getStageLabel(sheet);

    if (!pet || typeof pet.name !== 'string' || !pet.animalType) {
      res.status(400).json({ error: 'Dados do pet inválidos para geração da folha de sprites.' });
      return;
    }

    const isTumbleSheet = sheet === 'tumble';
    const isTemplateReskinSheet = isTemplateSheetKind(sheet) && !isTumbleSheet;
    const hasValidTemplate =
      typeof templateBase64 === 'string' &&
      templateBase64.length > 32 &&
      templateBase64.length < 8_000_000;

    if (isTumbleSheet) {
      if (!secondaryPet || typeof secondaryPet.name !== 'string' || !secondaryPet.animalType) {
        res.status(400).json({
          error:
            'A folha "tumble" é exclusiva de pedidos Pacote Dupla (2 pets) e requer secondaryPet.',
        });
        return;
      }
      if (!hasValidTemplate) {
        res.status(400).json({
          error: 'O molde templateBase64 (PNG ou JPEG) é obrigatório para gerar a folha tumble.',
        });
        return;
      }
    }

    if (isTemplateReskinSheet && !hasValidTemplate) {
      res.status(400).json({
        error: 'O molde templateBase64 (PNG ou JPEG) é obrigatório para gerar folhas-base mestras.',
      });
      return;
    }

    const isGallopSheet = sheet === 'gallop';
    const isAnchoredSheet = sheet === 'secondary' || sheet === 'tertiary' || isGallopSheet;
    const hasRawAnchor = typeof anchorSheetBase64 === 'string' && anchorSheetBase64.length > 32;
    const hasRawStanding = typeof standingAnchorBase64 === 'string' && standingAnchorBase64.length > 32;
    if (isGallopSheet && !hasRawStanding && !hasRawAnchor) {
      res.status(400).json({
        error:
          'O sprite walk1 (standingAnchorBase64) ou a folha principal (anchorSheetBase64) é obrigatório para gerar a folha 2x2 de galope.',
      });
      return;
    }
    if ((sheet === 'secondary' || sheet === 'tertiary') && !hasRawAnchor) {
      res.status(400).json({
        error:
          'A folha principal (anchorSheetBase64) é obrigatória como âncora visual para gerar a Folha 2 e a Folha 3.',
      });
      return;
    }

    // HARD PAYMENT GUARD: Must run BEFORE any Gemini image generation call
    const auth = await assertOrderAuthorizedForPipeline(req, orderId, accessToken, {
      isNewRun: false,
    });
    if (!auth.authorized) {
      res.status(auth.statusCode).json({
        error: auth.error || 'Acesso não autorizado para gerar sprites deste pedido.',
        stage: stageLabel,
        retryable: false,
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
    const safeSpeciesProfile = sanitizeSpeciesProfile(
      speciesProfile ?? pet.speciesProfile,
      pet.animalType,
      pet.customAnimalLabel
    );
    const safeVisualTraits = sanitizeVisualTraits(
      visualTraits ?? pet.visualTraits,
      pet.accessories
    );
    const safeCustomActions = sanitizeCustomActions(customActions ?? pet.customActions);
    const safeCharacterSheet =
      typeof characterSheet === 'string' && characterSheet.trim().length > 0
        ? characterSheet.trim().slice(0, 3500)
        : `Pet ${pet.name} (${safeSpeciesProfile.speciesLabel}) com aparência fiel às fotos enviadas e personalidade ${pet.personality}.`;

    const resolvedArchetype =
      templateArchetype ||
      resolveTemplateArchetype({
        animalType: pet.animalType,
        customAnimalLabel: pet.customAnimalLabel,
        speciesProfile: safeSpeciesProfile,
        description: pet.customDescription,
        characterSheet: safeCharacterSheet,
      });

    const grid = getSheetGridSpec(
      sheet,
      pet.personality || 'carinhoso',
      safeCustomActions,
      safeSpeciesProfile,
      isTemplateSheetKind(sheet)
        ? {
            archetype: resolvedArchetype,
            duoPairKey,
            cols: templateCols,
            rows: templateRows,
            poses: templatePoses,
          }
        : undefined
    );

    const hasValidPreviewAnchor =
      sheet === 'primary' &&
      typeof previewAnchorBase64 === 'string' &&
      previewAnchorBase64.length > 32 &&
      previewAnchorBase64.length < 5_000_000;

    const effectiveSelectedAccessory =
      typeof selectedAccessory === 'string' && selectedAccessory.trim()
        ? selectedAccessory.trim()
        : typeof pet.selectedAccessory === 'string' && pet.selectedAccessory.trim()
          ? pet.selectedAccessory.trim()
          : typeof auth.order?.selected_accessory === 'string' && auth.order.selected_accessory.trim()
            ? auth.order.selected_accessory.trim()
            : undefined;

    const hasValidStandingAnchor =
      isAnchoredSheet &&
      (safeSpeciesProfile.locomotionType === 'quadruped' ||
        safeSpeciesProfile.locomotionType === 'hopper') &&
      typeof standingAnchorBase64 === 'string' &&
      standingAnchorBase64.length > 32 &&
      standingAnchorBase64.length < 5_000_000;

    const safeTemplateMime =
      typeof templateMimeType === 'string' && ALLOWED_IMAGE_MIMES.has(templateMimeType)
        ? templateMimeType
        : 'image/png';

    const parts: Array<
      { inlineData: { mimeType: string; data: string } } | { text: string }
    > = [];

    let promptText: string;

    if (isTumbleSheet && secondaryPet && templateBase64) {
      // Block 4 — Exclusive Duo Tumble:
      // IMAGE 1 = 2x2 tumble template (exact PNG or JPEG)
      // IMAGE 2 = PET 1 clean neutral anchor sprite (or photo fallback)
      // IMAGE 3 = PET 2 clean neutral anchor sprite (or photo fallback)
      parts.push({
        inlineData: {
          mimeType: safeTemplateMime,
          data: templateBase64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '').trim(),
        },
      });

      if (hasRawAnchor && anchorSheetBase64) {
        const safeMime1 =
          typeof anchorSheetMimeType === 'string' && ALLOWED_IMAGE_MIMES.has(anchorSheetMimeType)
            ? anchorSheetMimeType
            : 'image/png';
        const sanitized1 = ensureNeutralAnchorJpeg(anchorSheetBase64, safeMime1);
        parts.push({
          inlineData: { mimeType: sanitized1.mimeType, data: sanitized1.base64 },
        });
      } else if (Array.isArray(photos) && photos[0]?.base64) {
        parts.push({
          inlineData: {
            mimeType: ALLOWED_IMAGE_MIMES.has(photos[0].mimeType) ? photos[0].mimeType : 'image/jpeg',
            data: photos[0].base64,
          },
        });
      }

      const hasSecAnchor =
        typeof secondaryAnchorBase64 === 'string' && secondaryAnchorBase64.length > 32;
      if (hasSecAnchor && secondaryAnchorBase64) {
        const safeMime2 =
          typeof secondaryAnchorMimeType === 'string' &&
          ALLOWED_IMAGE_MIMES.has(secondaryAnchorMimeType)
            ? secondaryAnchorMimeType
            : 'image/png';
        const sanitized2 = ensureNeutralAnchorJpeg(secondaryAnchorBase64, safeMime2);
        parts.push({
          inlineData: { mimeType: sanitized2.mimeType, data: sanitized2.base64 },
        });
      } else if (Array.isArray(secondaryPhotos) && secondaryPhotos[0]?.base64) {
        parts.push({
          inlineData: {
            mimeType: ALLOWED_IMAGE_MIMES.has(secondaryPhotos[0].mimeType)
              ? secondaryPhotos[0].mimeType
              : 'image/jpeg',
            data: secondaryPhotos[0].base64,
          },
        });
      }

      const fallbackPalette2 = DEFAULT_PALETTES[secondaryPet.animalType] || DEFAULT_PALETTES.gato;
      const safePalette2 = sanitizePalette(secondaryPalette, fallbackPalette2);

      promptText = buildDuoTumbleReskinPrompt({
        pet1: pet,
        pet2: secondaryPet,
        palette1: safePalette,
        palette2: safePalette2,
        characterSheet1: safeCharacterSheet,
        characterSheet2:
          typeof secondaryCharacterSheet === 'string' ? secondaryCharacterSheet.trim() : undefined,
        selectedAccessory: effectiveSelectedAccessory,
      });
    } else if (isTemplateReskinSheet && templateBase64) {
      // Block 3 — Template-Driven Faithful Reskin:
      // IMAGE 1 = Pose & Grid Master Template (exact PNG or JPEG)
      // IMAGE 2 = Customer's real pet photo
      // IMAGE 3 (from 2nd sheet onward) = Clean cropped anchor sprite on neutral #E6E6E6
      parts.push({
        inlineData: {
          mimeType: safeTemplateMime,
          data: templateBase64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '').trim(),
        },
      });

      let attachedClientPhotos = 0;
      if (Array.isArray(photos)) {
        for (const photo of photos.slice(0, 1)) {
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
            attachedClientPhotos++;
          }
        }
      }
      if (attachedClientPhotos === 0 && auth.order?.photo_paths?.length) {
        const storedPhotos = await downloadOrderPhotosFromStorage(auth.order.photo_paths, 1);
        for (const photo of storedPhotos) {
          parts.push({
            inlineData: {
              mimeType: photo.mimeType,
              data: photo.base64,
            },
          });
        }
      }

      let hasAnchorSprite = false;
      const chosenAnchorBase64 = hasRawStanding
        ? standingAnchorBase64
        : hasRawAnchor
          ? anchorSheetBase64
          : sheet === 'base_core_a' &&
              typeof previewAnchorBase64 === 'string' &&
              previewAnchorBase64.length > 32
            ? previewAnchorBase64
            : undefined;
      const chosenAnchorMime = hasRawStanding
        ? standingAnchorMimeType
        : hasRawAnchor
          ? anchorSheetMimeType
          : previewAnchorMimeType;

      if (chosenAnchorBase64) {
        const safeAnchorMime =
          typeof chosenAnchorMime === 'string' && ALLOWED_IMAGE_MIMES.has(chosenAnchorMime)
            ? chosenAnchorMime
            : 'image/png';
        const sanitizedAnchor = ensureNeutralAnchorJpeg(chosenAnchorBase64, safeAnchorMime);
        parts.push({
          inlineData: {
            mimeType: sanitizedAnchor.mimeType,
            data: sanitizedAnchor.base64,
          },
        });
        hasAnchorSprite = true;
      }

      promptText = buildTemplateReskinPrompt({
        pet,
        characterSheet: safeCharacterSheet,
        palette: safePalette,
        templateSpec: {
          sheetKey: sheet as
            | 'base_core_a'
            | 'base_core_b'
            | 'base_tap'
            | 'base_walk'
            | 'base_walk_a'
            | 'base_walk_b'
            | 'base_run'
            | 'base_run_a'
            | 'base_run_b'
            | 'personality',
          cols: grid.cols,
          rows: grid.rows,
          poses: grid.poses.map((p) => p.name),
        },
        visualTraits: safeVisualTraits,
        speciesProfile: safeSpeciesProfile,
        selectedAccessory: effectiveSelectedAccessory,
        hasAnchorSprite,
        anchorPoseLabel:
          typeof anchorPoseLabel === 'string' && anchorPoseLabel.trim()
            ? anchorPoseLabel.trim()
            : undefined,
        recolorRetryPoses: Array.isArray(recolorRetryPoses) ? recolorRetryPoses : undefined,
        fullSheetRecolorRetry: Boolean(fullSheetRecolorRetry),
        brightnessMismatchRetry: Boolean(brightnessMismatchRetry),
        cloneRetry: Boolean(cloneRetry),
      });
    } else {
      // Safe Textual Fallback (for archetypes whose template files have not been uploaded yet,
      // and untouched flyer pipeline)
      promptText =
        sheet === 'primary'
          ? buildPrimarySheetPrompt({
              pet,
              characterSheet: safeCharacterSheet,
              palette: safePalette,
              visualTraits: safeVisualTraits,
              speciesProfile: safeSpeciesProfile,
              hasPreviewAnchor: hasValidPreviewAnchor,
              selectedAccessory: effectiveSelectedAccessory,
            })
          : isGallopSheet
            ? buildGallopSheetPrompt({
                pet,
                characterSheet: safeCharacterSheet,
                palette: safePalette,
                grid,
                visualTraits: safeVisualTraits,
                speciesProfile: safeSpeciesProfile,
                selectedAccessory: effectiveSelectedAccessory,
                hasStandingAnchor: hasValidStandingAnchor,
              })
            : buildAnchoredSheetPrompt({
                pet,
                characterSheet: safeCharacterSheet,
                palette: safePalette,
                grid,
                visualTraits: safeVisualTraits,
                speciesProfile: safeSpeciesProfile,
                selectedAccessory: effectiveSelectedAccessory,
                hasStandingAnchor: hasValidStandingAnchor,
              });

      if (hasValidPreviewAnchor && previewAnchorBase64) {
        const safePreviewMime =
          typeof previewAnchorMimeType === 'string' && ALLOWED_IMAGE_MIMES.has(previewAnchorMimeType)
            ? previewAnchorMimeType
            : 'image/png';
        const sanitizedPreview = ensureNeutralAnchorJpeg(previewAnchorBase64, safePreviewMime);
        parts.push({
          inlineData: {
            mimeType: sanitizedPreview.mimeType,
            data: sanitizedPreview.base64,
          },
        });
      }

      if (isGallopSheet) {
        if (hasValidStandingAnchor && standingAnchorBase64) {
          const safeStandingMime =
            typeof standingAnchorMimeType === 'string' && ALLOWED_IMAGE_MIMES.has(standingAnchorMimeType)
              ? standingAnchorMimeType
              : 'image/png';
          const sanitizedStanding = ensureNeutralAnchorJpeg(standingAnchorBase64, safeStandingMime);
          parts.push({
            inlineData: {
              mimeType: sanitizedStanding.mimeType,
              data: sanitizedStanding.base64,
            },
          });
        } else if (anchorSheetBase64) {
          const safeAnchorMime =
            typeof anchorSheetMimeType === 'string' && ALLOWED_IMAGE_MIMES.has(anchorSheetMimeType)
              ? anchorSheetMimeType
              : 'image/jpeg';
          const sanitizedAnchor = ensureNeutralAnchorJpeg(anchorSheetBase64, safeAnchorMime);
          parts.push({
            inlineData: {
              mimeType: sanitizedAnchor.mimeType,
              data: sanitizedAnchor.base64,
            },
          });
        }
      } else {
        if (isAnchoredSheet && anchorSheetBase64) {
          const safeAnchorMime =
            typeof anchorSheetMimeType === 'string' && ALLOWED_IMAGE_MIMES.has(anchorSheetMimeType)
              ? anchorSheetMimeType
              : 'image/jpeg';
          const sanitizedAnchor = ensureNeutralAnchorJpeg(anchorSheetBase64, safeAnchorMime);
          parts.push({
            inlineData: {
              mimeType: sanitizedAnchor.mimeType,
              data: sanitizedAnchor.base64,
            },
          });
        }

        if (hasValidStandingAnchor && standingAnchorBase64) {
          const safeStandingMime =
            typeof standingAnchorMimeType === 'string' && ALLOWED_IMAGE_MIMES.has(standingAnchorMimeType)
              ? standingAnchorMimeType
              : 'image/png';
          const sanitizedStanding = ensureNeutralAnchorJpeg(standingAnchorBase64, safeStandingMime);
          parts.push({
            inlineData: {
              mimeType: sanitizedStanding.mimeType,
              data: sanitizedStanding.base64,
            },
          });
        }
      }

      const photoLimit = sheet === 'primary' ? 3 : 1;
      let attachedClientPhotos = 0;
      if (Array.isArray(photos)) {
        for (const photo of photos.slice(0, photoLimit)) {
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
            attachedClientPhotos++;
          }
        }
      }

      if (attachedClientPhotos === 0 && auth.order?.photo_paths?.length) {
        const storedPhotos = await downloadOrderPhotosFromStorage(auth.order.photo_paths, photoLimit);
        for (const photo of storedPhotos) {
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
      execute: (model: string, signal?: AbortSignal) =>
        ai.models.generateContent({
          model,
          contents: { parts },
          config: {
            abortSignal: signal,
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
        maxAttemptsPerModel: 2,
        backoffMs: [1200],
        startedAtMs: invocationStartedAt,
        totalBudgetMs: IMAGE_SHEET_TOTAL_BUDGET_MS,
        attemptTimeoutMs: IMAGE_SHEET_ATTEMPT_TIMEOUT_MS,
        maxElapsedForRetryMs: IMAGE_SHEET_MAX_ELAPSED_FOR_RETRY_MS,
        minRemainingForRetryMs: IMAGE_SHEET_MIN_REMAINING_FOR_RETRY_MS,
        timeoutErrorMessage: IMAGE_SHEET_TIMEOUT_ERROR_MESSAGE,
      });

    let generatedImageBase64: string | null = null;
    let generatedImageMimeType = 'image/png';
    for (const part of response.candidates?.[0]?.content?.parts ?? []) {
      if (part.inlineData?.data) {
        generatedImageBase64 = part.inlineData.data;
        if (
          typeof part.inlineData.mimeType === 'string' &&
          ALLOWED_IMAGE_MIMES.has(part.inlineData.mimeType)
        ) {
          generatedImageMimeType = part.inlineData.mimeType;
        }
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

    // Return the single generated sheet immediately (zero heavy server-side cropping here
    // so the serverless function finishes well under the Vercel timeout limit).
    // Island-detection cropping runs in the isolated /api/pipeline/crop route.
    res.status(200).json({
      sheet,
      model: modelUsed,
      usedFallback,
      expectedCount: grid.poses.length,
      rawSheetBase64: generatedImageBase64,
      rawSheetMimeType: generatedImageMimeType,
    });
  } catch (error) {
    console.error('Sprite sheet generation error:', error);
    const formatted = formatPipelineErrorResponse(error, stageLabel, modelChain[0]);
    res.status(formatted.statusCode).json(formatted.payload);
  }
}
