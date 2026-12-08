import {
  parseRequestBody,
  sanitizeCustomActions,
  sanitizeSpeciesProfile,
} from '../_lib/defaults.js';
import {
  assertOrderAuthorizedForPipeline,
  markOrderStatusReady,
} from '../_lib/orderGuard.js';
import {
  TARGET_BOTTOM_Y,
  TARGET_FRAME_HEIGHT,
  TARGET_FRAME_WIDTH,
  createCompactAnchorJpeg,
  sliceAndProcessSpriteSheet,
} from '../_lib/spriteProcessor.js';
import { getSheetGridSpec } from '../_lib/spritePrompts.js';
import type {
  ApiRequest,
  ApiResponse,
  BackendPetInput,
  CustomActionDef,
  SpeciesProfile,
  SpriteSheetKind,
} from '../_lib/types.js';

export const maxDuration = 60;

const VALID_SHEETS = new Set<SpriteSheetKind>(['primary', 'secondary', 'tertiary']);

function getCropStageLabel(sheet: SpriteSheetKind): string {
  if (sheet === 'primary') return 'Recorte por detecção de ilhas — Folha 1';
  if (sheet === 'secondary') return 'Recorte por detecção de ilhas — Folha 2';
  return 'Recorte por detecção de ilhas — Folha 3';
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

  let stageLabel = 'Recorte por detecção de ilhas';

  try {
    const parsedBody = parseRequestBody(req.body);
    const {
      orderId,
      accessToken,
      isFinalSheet,
      sheet,
      pet,
      speciesProfile,
      customActions,
      imageBase64,
    } = parsedBody as {
      orderId?: string;
      accessToken?: string;
      isFinalSheet?: boolean;
      sheet?: SpriteSheetKind;
      pet?: BackendPetInput;
      speciesProfile?: Partial<SpeciesProfile>;
      customActions?: CustomActionDef[];
      imageBase64?: string;
    };

    if (!sheet || !VALID_SHEETS.has(sheet)) {
      res.status(400).json({
        error: 'Informe sheet="primary", sheet="secondary" ou sheet="tertiary" para o recorte.',
      });
      return;
    }

    stageLabel = getCropStageLabel(sheet);

    if (!pet || typeof pet.name !== 'string' || !pet.animalType) {
      res.status(400).json({ error: 'Dados do pet inválidos para o recorte da folha.' });
      return;
    }

    if (typeof imageBase64 !== 'string' || imageBase64.trim().length < 64) {
      res.status(400).json({
        error: 'Imagem da folha (imageBase64) obrigatória para o recorte por detecção de ilhas.',
      });
      return;
    }

    // HARD PAYMENT GUARD: Ensures only paid orders or admin can run server-side cropping
    const auth = await assertOrderAuthorizedForPipeline(req, orderId, accessToken, {
      isNewRun: false,
    });
    if (!auth.authorized) {
      res.status(auth.statusCode).json({
        error: auth.error || 'Acesso não autorizado para recortar sprites deste pedido.',
        stage: stageLabel,
        retryable: false,
      });
      return;
    }

    const safeSpeciesProfile = sanitizeSpeciesProfile(
      speciesProfile ?? pet.speciesProfile,
      pet.animalType,
      pet.customAnimalLabel
    );
    const safeCustomActions = sanitizeCustomActions(customActions ?? pet.customActions);

    const grid = getSheetGridSpec(
      sheet,
      pet.personality || 'carinhoso',
      safeCustomActions,
      safeSpeciesProfile
    );

    const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '').trim();
    const rawSheetBuffer = Buffer.from(cleanBase64, 'base64');

    const alignmentMode =
      safeSpeciesProfile.locomotionType === 'aquatic' ||
      safeSpeciesProfile.locomotionType === 'flyer'
        ? 'center_base'
        : 'bottom';

    const processed = sliceAndProcessSpriteSheet({
      imageBuffer: rawSheetBuffer,
      poseNames: grid.poses.map((p) => p.name),
      cols: grid.cols,
      rows: grid.rows,
      sheet,
      targetWidth: TARGET_FRAME_WIDTH,
      targetHeight: TARGET_FRAME_HEIGHT,
      bottomY: TARGET_BOTTOM_Y,
      alignmentMode,
    });

    const compactPreview = createCompactAnchorJpeg(rawSheetBuffer, 1024);
    const rawSheetDataUrl = `data:${compactPreview.mimeType};base64,${compactPreview.base64}`;

    // Mark order status as "pronto" in Supabase once the final sheet crop completes
    if (isFinalSheet === true && auth.order?.id) {
      await markOrderStatusReady(auth.order.id);
    }

    res.status(200).json({
      sheet,
      expectedCount: grid.poses.length,
      rawSheetDataUrl,
      sprites: processed.sprites,
      metrics: processed.metrics,
    });
  } catch (error) {
    console.error('Sprite sheet crop error:', error);
    const message =
      error instanceof Error ? error.message : 'Erro inesperado ao recortar os sprites da folha.';
    res.status(500).json({
      error: `Erro na etapa "${stageLabel}": ${message}`,
      stage: stageLabel,
      retryable: true,
    });
  }
}
