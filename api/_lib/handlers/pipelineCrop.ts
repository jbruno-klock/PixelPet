import {
  parseRequestBody,
  sanitizeCustomActions,
  sanitizeSpeciesProfile,
} from '../defaults.js';
import {
  assertOrderAuthorizedForPipeline,
  markOrderStatusReady,
} from '../orderGuard.js';
import { persistOrderSpritesForPwa } from '../pwaData.js';
import {
  TARGET_BOTTOM_Y,
  TARGET_FRAME_HEIGHT,
  TARGET_FRAME_WIDTH,
  createCompactAnchorJpeg,
  isPetNaturallyGreen,
  isValidSheetColorStats,
  sliceAndProcessSpriteSheet,
  type SheetColorStats,
} from '../spriteProcessor.js';
import { getSheetGridSpec } from '../spritePrompts.js';
import type {
  ApiRequest,
  ApiResponse,
  BackendPetInput,
  CustomActionDef,
  PetPalette,
  SpeciesProfile,
  SpriteSheetKind,
} from '../types.js';

const VALID_SHEETS = new Set<SpriteSheetKind>(['primary', 'gallop', 'secondary', 'tertiary']);

function getCropStageLabel(sheet: SpriteSheetKind): string {
  if (sheet === 'primary') return 'Recorte por detecção de ilhas — Folha 1';
  if (sheet === 'gallop') return 'Recorte por detecção de ilhas — Folha Galope 2x2';
  if (sheet === 'secondary') return 'Recorte por detecção de ilhas — Folha 2';
  return 'Recorte por detecção de ilhas — Folha 3';
}

export default async function pipelineCropHandler(req: ApiRequest, res: ApiResponse) {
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
      planType,
      petIndex,
      sheet,
      pet,
      palette,
      speciesProfile,
      customActions,
      imageBase64,
      referenceColorStats,
    } = parsedBody as {
      orderId?: string;
      accessToken?: string;
      isFinalSheet?: boolean;
      planType?: '1_pet' | '2_pets';
      petIndex?: 1 | 2;
      sheet?: SpriteSheetKind;
      pet?: BackendPetInput;
      palette?: Partial<PetPalette>;
      speciesProfile?: Partial<SpeciesProfile>;
      customActions?: CustomActionDef[];
      imageBase64?: string;
      referenceColorStats?: SheetColorStats;
    };

    if (!sheet || !VALID_SHEETS.has(sheet)) {
      res.status(400).json({
        error: 'Informe sheet="primary", sheet="gallop", sheet="secondary" ou sheet="tertiary" para o recorte.',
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

    const naturallyGreen = isPetNaturallyGreen({
      palettePrimaryHex: palette?.primary,
      speciesLabel: safeSpeciesProfile.speciesLabel,
      customAnimalLabel: pet.customAnimalLabel,
      description: pet.customDescription,
    });

    const validRefStats =
      sheet !== 'primary' && isValidSheetColorStats(referenceColorStats)
        ? referenceColorStats
        : undefined;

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
      locomotionType: safeSpeciesProfile.locomotionType,
      isNaturallyGreen: naturallyGreen,
      referenceColorStats: validRefStats,
      generateNeutralAnchor: sheet === 'primary',
      neutralAnchorMaxWidth: 768,
    });

    const compactPreview = createCompactAnchorJpeg(rawSheetBuffer, 1024);
    const rawSheetDataUrl = `data:${compactPreview.mimeType};base64,${compactPreview.base64}`;

    // Best-effort sprite persistence in Supabase Storage so /pwa/:token works across phones & tablets
    let pwaToken: string | null = null;
    if (auth.order?.id && processed.sprites.length > 0) {
      const persisted = await persistOrderSpritesForPwa({
        orderId: auth.order.id,
        planType: planType === '2_pets' || petIndex === 2 ? '2_pets' : '1_pet',
        petIndex: petIndex === 2 ? 2 : 1,
        sprites: processed.sprites,
        speciesProfile: safeSpeciesProfile,
        customActions: sheet === 'tertiary' ? safeCustomActions : undefined,
      });
      pwaToken = persisted.pwaToken;
    }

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
      colorStats: processed.colorStats,
      neutralAnchorBase64: processed.neutralAnchor?.base64,
      neutralAnchorMimeType: processed.neutralAnchor?.mimeType,
      neutralAnchorWidth: processed.neutralAnchor?.width,
      neutralAnchorHeight: processed.neutralAnchor?.height,
      ...(pwaToken ? { pwaToken } : {}),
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
