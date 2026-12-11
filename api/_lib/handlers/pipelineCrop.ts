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
import {
  isTemplateSheetKind,
  resolveTemplateArchetype,
  type DuoPairKey,
  type TemplateArchetypeId,
} from '../poseTemplates.js';
import {
  HALF_CYCLE_LUMINANCE_MAX_DELTA,
  compareHalfCycleLuminance,
  detectClippedSpriteFrames,
  detectClonedWalkRunFrames,
  detectGrayMannequinCells,
  detectUnrecoloredMannequinSheet,
  isExpectedDarkOrColoredPet,
  isExpectedGrayCoat,
  measurePngDataUrlColorMetrics,
  type SpriteCellColorMetric,
} from '../templateColorCheck.js';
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

function getCropStageLabel(sheet: SpriteSheetKind): string {
  if (sheet === 'primary') return 'Recorte por detecção de ilhas — Folha 1';
  if (sheet === 'walk') return 'Recorte por detecção de ilhas — Folha Caminhada 2x2';
  if (sheet === 'gallop') return 'Recorte por detecção de ilhas — Folha Galope 2x2';
  if (sheet === 'secondary') return 'Recorte por detecção de ilhas — Folha 2';
  if (sheet === 'base_core_a') return 'Recorte por detecção de ilhas — Molde Base A (3x3)';
  if (sheet === 'base_core_b') return 'Recorte por detecção de ilhas — Molde Base B (3x2)';
  if (sheet === 'base_tap') return 'Recorte por detecção de ilhas — Molde Interação (2x2)';
  if (sheet === 'base_walk_a') return 'Recorte por detecção de ilhas — Molde Caminhada A (2x2)';
  if (sheet === 'base_walk_b') return 'Recorte por detecção de ilhas — Molde Caminhada B (2x2)';
  if (sheet === 'base_walk') return 'Recorte por detecção de ilhas — Molde Caminhada';
  if (sheet === 'base_run_a') return 'Recorte por detecção de ilhas — Molde Corrida A (2x2)';
  if (sheet === 'base_run_b') return 'Recorte por detecção de ilhas — Molde Corrida B (2x2)';
  if (sheet === 'base_run') return 'Recorte por detecção de ilhas — Molde Corrida';
  if (sheet === 'personality') return 'Recorte por detecção de ilhas — Molde Personalidade (2x2)';
  if (sheet === 'tumble') return 'Recorte por detecção de ilhas — Molde Dupla Tumble (2x2)';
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
      templateArchetype,
      duoPairKey,
      templateCols,
      templateRows,
      templatePoses,
      anchorSaturation,
      characterSheet,
      visualTraits,
      dominantColors,
      referenceTorsoLuminance,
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
      templateArchetype?: TemplateArchetypeId;
      duoPairKey?: DuoPairKey;
      templateCols?: number;
      templateRows?: number;
      templatePoses?: string[];
      anchorSaturation?: number;
      characterSheet?: string;
      visualTraits?: string[];
      dominantColors?: string[];
      referenceTorsoLuminance?: number;
    };

    if (!sheet || !VALID_SHEETS.has(sheet)) {
      res.status(400).json({
        error:
          'Informe um valor válido de sheet ("primary", "gallop", "secondary", "tertiary" ou folha-molde) para o recorte.',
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

    const resolvedArchetype =
      templateArchetype ||
      resolveTemplateArchetype({
        animalType: pet.animalType,
        customAnimalLabel: pet.customAnimalLabel,
        speciesProfile: safeSpeciesProfile,
        description: pet.customDescription,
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

    const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '').trim();
    const rawSheetBuffer = Buffer.from(cleanBase64, 'base64');

    const alignmentMode =
      sheet === 'tumble'
        ? 'bottom'
        : safeSpeciesProfile.locomotionType === 'aquatic' ||
            safeSpeciesProfile.locomotionType === 'flyer'
          ? 'center_base'
          : 'bottom';

    const naturallyGreen = isPetNaturallyGreen({
      palettePrimaryHex: palette?.primary,
      speciesLabel: safeSpeciesProfile.speciesLabel,
      customAnimalLabel: pet.customAnimalLabel,
      description: pet.customDescription,
    });

    const isAnchorOriginSheet = sheet === 'primary' || sheet === 'base_core_a';
    const validRefStats =
      !isAnchorOriginSheet && sheet !== 'tumble' && isValidSheetColorStats(referenceColorStats)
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
      generateNeutralAnchor: isAnchorOriginSheet,
      neutralAnchorMaxWidth: 768,
    });

    const compactPreview = createCompactAnchorJpeg(rawSheetBuffer, 1024);
    const rawSheetDataUrl = `data:${compactPreview.mimeType};base64,${compactPreview.base64}`;

    // Post-crop anti-mannequin color validation based on the customer's REAL palette / multimodal profile
    // (NEVER relying on generated idle1 to decide whether the pet is dark/colored!)
    let resolvedAnchorSaturation: number | undefined =
      typeof anchorSaturation === 'number' && Number.isFinite(anchorSaturation)
        ? anchorSaturation
        : undefined;
    let grayMannequinPoses: string[] = [];
    let expectedDarkOrColored = false;
    let expectedGrayCoat = false;
    let mannequinRecolorFailed = false;
    let sheetAverageFailed = false;
    let idle1PassedMannequinCheck = true;
    let validAnchorPoseName: string | null = null;
    let sheetMeanTorsoLuminance: number | undefined;
    let torsoLuminanceByPose: Record<string, number> | undefined;
    let halfCycleBrightnessMismatch = false;
    let halfCycleLuminanceDelta: number | undefined;

    if (isTemplateSheetKind(sheet) && sheet !== 'tumble' && processed.sprites.length > 0) {
      const cellMetrics: SpriteCellColorMetric[] = [];
      for (const sprite of processed.sprites) {
        const metric = measurePngDataUrlColorMetrics(sprite.dataUrl);
        if (metric) {
          cellMetrics.push({ name: sprite.name, ...metric });
        }
      }

      const coatInfo = {
        palette,
        dominantColors: Array.isArray(dominantColors) ? dominantColors : undefined,
        characterSheet: typeof characterSheet === 'string' ? characterSheet : undefined,
        description: pet.customDescription,
        visualTraits: Array.isArray(visualTraits) ? visualTraits : pet.visualTraits,
      };
      expectedDarkOrColored = isExpectedDarkOrColoredPet(coatInfo);
      expectedGrayCoat = isExpectedGrayCoat(coatInfo);

      const realPaletteCheck = detectUnrecoloredMannequinSheet({
        expectedDarkOrColored,
        expectedGrayCoat,
        sheet,
        cells: cellMetrics,
      });
      mannequinRecolorFailed = realPaletteCheck.failedRecolor;
      sheetAverageFailed = realPaletteCheck.sheetAverageFailed;
      idle1PassedMannequinCheck = realPaletteCheck.idle1PassedMannequinCheck;
      validAnchorPoseName = realPaletteCheck.validAnchorPoseName;
      sheetMeanTorsoLuminance = realPaletteCheck.sheetMeanTorsoLuminance;
      torsoLuminanceByPose = realPaletteCheck.torsoLuminanceByPose;

      const mergedSuspects = new Set<string>(realPaletteCheck.suspectPoses);

      if (sheet === 'base_core_a' && realPaletteCheck.validAnchorPoseName) {
        const validAnchorMetric = cellMetrics.find(
          (c) => c.name === realPaletteCheck.validAnchorPoseName
        );
        if (validAnchorMetric) {
          resolvedAnchorSaturation = validAnchorMetric.meanSaturation;
        }
      }

      // Complementary sibling-saturation guard for vibrant colored pets
      if (typeof resolvedAnchorSaturation === 'number' && cellMetrics.length >= 2) {
        const legacyDetection = detectGrayMannequinCells({
          anchorSaturation: resolvedAnchorSaturation,
          cells: cellMetrics,
        });
        for (const pose of legacyDetection.suspectPoses) {
          mergedSuspects.add(pose);
        }
      }

      grayMannequinPoses = Array.from(mergedSuspects);
      if (grayMannequinPoses.length > 0) {
        mannequinRecolorFailed = true;
      }

      // Half-cycle torso luminance comparison for base_walk_b (vs walk1) and base_run_b (vs run1)
      if (
        (sheet === 'base_walk_b' || sheet === 'base_run_b') &&
        typeof referenceTorsoLuminance === 'number' &&
        Number.isFinite(referenceTorsoLuminance) &&
        cellMetrics.length > 0
      ) {
        const halfCycleCheck = compareHalfCycleLuminance({
          referenceTorsoLuminance,
          cells: cellMetrics,
          maxDelta: HALF_CYCLE_LUMINANCE_MAX_DELTA,
        });
        halfCycleBrightnessMismatch = halfCycleCheck.brightnessMismatch;
        halfCycleLuminanceDelta = halfCycleCheck.delta;
      }
    }

    // Post-crop anti-clone & clipped-frame validation for template sheets
    let clonedLocomotionDetected = false;
    let locomotionSimilarity: number | undefined;
    const isLocomotionTemplateSheet =
      sheet === 'base_walk_a' ||
      sheet === 'base_walk_b' ||
      sheet === 'base_run_a' ||
      sheet === 'base_run_b' ||
      sheet === 'base_walk' ||
      sheet === 'base_run';
    if (isLocomotionTemplateSheet && processed.sprites.length >= 3) {
      const cloneCheck = detectClonedWalkRunFrames(processed.sprites);
      clonedLocomotionDetected = cloneCheck.isCloned;
      locomotionSimilarity = cloneCheck.avgSimilarity;
    }

    const clippedCheck =
      isTemplateSheetKind(sheet) && sheet !== 'tumble' && processed.sprites.length > 0
        ? detectClippedSpriteFrames(processed.sprites)
        : { hasClippedFrames: false, clippedPoses: [], maxEdgeRatio: 0 };
    const clippedPoses = clippedCheck.clippedPoses;

    // Best-effort sprite persistence in Supabase Storage so /pwa/:token and later ZIP downloads always have HD PNGs.
    // Guard: never upload sliced-in-half second-half walk/run frames or unrecolored gray/white personality frames.
    const clippedSet = new Set(clippedPoses);
    const mannequinSet = new Set(grayMannequinPoses);
    const spritesToPersist = processed.sprites.filter((s) => {
      if ((sheet === 'base_walk_b' || sheet === 'base_run_b') && clippedSet.has(s.name)) {
        return false;
      }
      if (sheet === 'personality' && mannequinSet.has(s.name)) {
        return false;
      }
      return true;
    });

    let pwaToken: string | null = null;
    if (auth.order?.id && spritesToPersist.length > 0) {
      const persisted = await persistOrderSpritesForPwa({
        orderId: auth.order.id,
        planType: planType === '2_pets' || petIndex === 2 || sheet === 'tumble' ? '2_pets' : '1_pet',
        petIndex: petIndex === 2 ? 2 : 1,
        isExtras: sheet === 'tumble',
        sprites: spritesToPersist,
        speciesProfile: sheet === 'tumble' ? undefined : safeSpeciesProfile,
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
      ...(typeof resolvedAnchorSaturation === 'number'
        ? { anchorSaturation: resolvedAnchorSaturation }
        : {}),
      ...(expectedDarkOrColored ? { expectedDarkOrColored: true } : {}),
      ...(mannequinRecolorFailed ? { mannequinRecolorFailed: true } : {}),
      ...(sheetAverageFailed ? { sheetAverageFailed: true } : {}),
      idle1PassedMannequinCheck,
      validAnchorPoseName,
      ...(typeof sheetMeanTorsoLuminance === 'number' ? { sheetMeanTorsoLuminance } : {}),
      ...(torsoLuminanceByPose ? { torsoLuminanceByPose } : {}),
      ...(grayMannequinPoses.length > 0 ? { grayMannequinPoses } : {}),
      ...(halfCycleBrightnessMismatch ? { halfCycleBrightnessMismatch: true } : {}),
      ...(typeof halfCycleLuminanceDelta === 'number' ? { halfCycleLuminanceDelta } : {}),
      ...(clonedLocomotionDetected ? { clonedLocomotionDetected: true } : {}),
      ...(typeof locomotionSimilarity === 'number' ? { locomotionSimilarity } : {}),
      ...(clippedPoses.length > 0 ? { clippedPoses } : {}),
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
