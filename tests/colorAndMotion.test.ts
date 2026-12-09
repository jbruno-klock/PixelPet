import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyGreenDespill,
  computeSheetColorStats,
  decodeImageRgba,
  encodeRgbaToPngBuffer,
  equalizeRgbaToReferenceStats,
  isPetNaturallyGreen,
  sliceAndProcessSpriteSheet,
} from '../api/_lib/spriteProcessor.js';
import {
  buildAnchoredSheetPrompt,
  buildPrimarySheetPrompt,
  getPrimarySheetGrid,
  getSecondarySheetGrid,
  getTertiarySheetGrid,
} from '../api/_lib/spritePrompts.js';
import { DEFAULT_PALETTES, buildDefaultSpeciesProfile } from '../api/_lib/defaults.js';
import { buildWindowsEnginePs1 } from '../api/_lib/windowsEngine.js';

function makeSyntheticGreenSheetPng(
  cols: number,
  rows: number,
  fillRgb: { r: number; g: number; b: number },
  outlineRgb: { r: number; g: number; b: number } = { r: 24, g: 24, b: 28 }
): Buffer {
  const cellW = 120;
  const cellH = 120;
  const width = cols * cellW;
  const height = rows * cellH;
  const rgba = new Uint8Array(width * height * 4);

  // Fill entire background with pure chroma green #00FF00
  for (let i = 0; i < width * height; i++) {
    const idx = i << 2;
    rgba[idx] = 0;
    rgba[idx + 1] = 255;
    rgba[idx + 2] = 0;
    rgba[idx + 3] = 255;
  }

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cx = c * cellW + Math.floor(cellW / 2);
      const cy = r * cellH + Math.floor(cellH / 2);
      const rx = 28;
      const ry = 28;
      for (let y = cy - ry; y <= cy + ry; y++) {
        for (let x = cx - rx; x <= cx + rx; x++) {
          const isBorder = x === cx - rx || x === cx + rx || y === cy - ry || y === cy + ry;
          const idx = (y * width + x) << 2;
          const col = isBorder ? outlineRgb : fillRgb;
          rgba[idx] = col.r;
          rgba[idx + 1] = col.g;
          rgba[idx + 2] = col.b;
          rgba[idx + 3] = 255;
        }
      }
    }
  }

  return encodeRgbaToPngBuffer({ width, height, data: rgba });
}

test('isPetNaturallyGreen distinguishes frogs/parrots/iguanas from gray/brown/white pets', () => {
  assert.equal(
    isPetNaturallyGreen({ speciesLabel: 'Gato cinza', palettePrimaryHex: '#8E8F94' }),
    false
  );
  assert.equal(
    isPetNaturallyGreen({ speciesLabel: 'Cachorro caramelo', palettePrimaryHex: '#C68B59' }),
    false
  );
  assert.equal(
    isPetNaturallyGreen({ speciesLabel: 'Coelho branco', palettePrimaryHex: '#F3EFEA' }),
    false
  );
  assert.equal(
    isPetNaturallyGreen({ speciesLabel: 'Sapo-cururu', palettePrimaryHex: '#4E8E4A' }),
    true
  );
  assert.equal(
    isPetNaturallyGreen({ speciesLabel: 'Papagaio verdadeiro', palettePrimaryHex: '#33A852' }),
    true
  );
  assert.equal(
    isPetNaturallyGreen({ customAnimalLabel: 'Iguana', palettePrimaryHex: '#666666' }),
    true
  );
  assert.equal(
    isPetNaturallyGreen({ speciesLabel: 'Dragão', palettePrimaryHex: '#38A14B' }),
    true
  );
});

test('applyGreenDespill clamps green bounce on gray/white/brown fur while preserving warm/blue tones', () => {
  const rgba = new Uint8Array([
    // Green-tinted gray fur: (124, 146, 122) -> G clamped to max(124,122)+3 = 127
    124, 146, 122, 255,
    // Green-tinted white fur: (235, 252, 232) -> G clamped to 238
    235, 252, 232, 255,
    // Warm golden fur: (220, 175, 90) -> G <= max(220,90), untouched
    220, 175, 90, 255,
    // Transparent pixel: untouched
    0, 255, 0, 0,
  ]);

  const despilled = applyGreenDespill(rgba, 4, 1);

  assert.equal(despilled[0], 124);
  assert.equal(despilled[1], 127);
  assert.equal(despilled[2], 122);

  assert.equal(despilled[4], 235);
  assert.equal(despilled[5], 238);
  assert.equal(despilled[6], 232);

  assert.equal(despilled[8], 220);
  assert.equal(despilled[9], 175);
  assert.equal(despilled[10], 90);

  assert.equal(despilled[15], 0);
});

test('neutral #EFEFEF anchor removes #00FF00 background completely and keeps <= 768px width', () => {
  const sheet1Png = makeSyntheticGreenSheetPng(2, 2, { r: 168, g: 174, b: 166 });
  const processed = sliceAndProcessSpriteSheet({
    imageBuffer: sheet1Png,
    poseNames: ['idle1', 'idle2', 'walk1', 'walk2'],
    cols: 2,
    rows: 2,
    sheet: 'primary',
    isNaturallyGreen: false,
    generateNeutralAnchor: true,
    neutralAnchorMaxWidth: 768,
  });

  assert.ok(processed.neutralAnchor, 'Sheet 1 crop must return a neutralAnchor JPEG');
  assert.equal(processed.neutralAnchor.mimeType, 'image/jpeg');
  assert.ok(processed.neutralAnchor.width <= 768);

  const decodedAnchor = decodeImageRgba(Buffer.from(processed.neutralAnchor.base64, 'base64'));
  // Top-left corner pixel must be neutral light gray (~239, 239, 239), NEVER chroma green
  const cornerR = decodedAnchor.data[0];
  const cornerG = decodedAnchor.data[1];
  const cornerB = decodedAnchor.data[2];
  assert.ok(Math.abs(cornerR - 239) <= 6, `Expected neutral gray R near 239, got ${cornerR}`);
  assert.ok(Math.abs(cornerG - 239) <= 6, `Expected neutral gray G near 239, got ${cornerG}`);
  assert.ok(Math.abs(cornerB - 239) <= 6, `Expected neutral gray B near 239, got ${cornerB}`);

  // Zero pure chroma-green pixels anywhere in the neutral anchor image
  let greenChromaPixels = 0;
  for (let i = 0; i < decodedAnchor.width * decodedAnchor.height; i++) {
    const idx = i << 2;
    const r = decodedAnchor.data[idx];
    const g = decodedAnchor.data[idx + 1];
    const b = decodedAnchor.data[idx + 2];
    if (g >= 180 && g - Math.max(r, b) >= 60) {
      greenChromaPixels++;
    }
  }
  assert.equal(greenChromaPixels, 0, 'Neutral anchor must contain ZERO chroma green pixels');
});

test('RGB color equalization aligns greenish/shifted Sheet 2 sprites smoothly to Sheet 1 stats while preserving dark outlines', () => {
  // Sheet 1: clean warm gray fur (165, 160, 155)
  const sheet1Png = makeSyntheticGreenSheetPng(2, 1, { r: 165, g: 160, b: 155 });
  const res1 = sliceAndProcessSpriteSheet({
    imageBuffer: sheet1Png,
    poseNames: ['idle1', 'idle2'],
    cols: 2,
    rows: 1,
    sheet: 'primary',
    isNaturallyGreen: false,
  });

  // Sheet 2: cooler/darker & slightly green-contaminated fur (144, 166, 138)
  const sheet2Png = makeSyntheticGreenSheetPng(2, 1, { r: 144, g: 166, b: 138 });
  const res2WithoutEq = sliceAndProcessSpriteSheet({
    imageBuffer: sheet2Png,
    poseNames: ['run1', 'run2'],
    cols: 2,
    rows: 1,
    sheet: 'secondary',
    isNaturallyGreen: false,
  });
  const res2WithEq = sliceAndProcessSpriteSheet({
    imageBuffer: sheet2Png,
    poseNames: ['run1', 'run2'],
    cols: 2,
    rows: 1,
    sheet: 'secondary',
    isNaturallyGreen: false,
    referenceColorStats: res1.colorStats,
  });

  const diffBefore =
    Math.abs(res2WithoutEq.colorStats.meanR - res1.colorStats.meanR) +
    Math.abs(res2WithoutEq.colorStats.meanG - res1.colorStats.meanG) +
    Math.abs(res2WithoutEq.colorStats.meanB - res1.colorStats.meanB);
  const diffAfter =
    Math.abs(res2WithEq.colorStats.meanR - res1.colorStats.meanR) +
    Math.abs(res2WithEq.colorStats.meanG - res1.colorStats.meanG) +
    Math.abs(res2WithEq.colorStats.meanB - res1.colorStats.meanB);

  assert.ok(
    diffAfter < diffBefore * 0.4,
    `Equalized Sheet 2 color delta (${diffAfter.toFixed(1)}) should be much closer to Sheet 1 than un-equalized (${diffBefore.toFixed(1)})`
  );
  assert.ok(
    res2WithEq.colorStats.meanG <= Math.max(res2WithEq.colorStats.meanR, res2WithEq.colorStats.meanB) + 3.5,
    'Equalized non-green Sheet 2 must stay free of green cast'
  );

  // Verify direct equalizeRgbaToReferenceStats preserves dark 1px outline pixels (<= 34)
  const sample = new Uint8Array([20, 20, 24, 255, 140, 142, 136, 255]);
  const eq = equalizeRgbaToReferenceStats(
    sample,
    2,
    1,
    { meanR: 140, meanG: 142, meanB: 136, stdR: 12, stdG: 12, stdB: 12, sampleCount: 100 },
    { meanR: 165, meanG: 160, meanB: 155, stdR: 12, stdG: 12, stdB: 12, sampleCount: 100 },
    true
  );
  assert.deepEqual(Array.from(eq.slice(0, 4)), [20, 20, 24, 255]);
  assert.ok(eq[4] > 155, 'Interior fur pixel should warm/brighten toward Sheet 1');
});

test('naturally green pets keep intentional green color when isNaturallyGreen=true', () => {
  const frogSheetPng = makeSyntheticGreenSheetPng(1, 1, { r: 78, g: 128, b: 72 });
  const resGreen = sliceAndProcessSpriteSheet({
    imageBuffer: frogSheetPng,
    poseNames: ['idle1'],
    cols: 1,
    rows: 1,
    sheet: 'primary',
    isNaturallyGreen: true,
  });
  const resDespilled = sliceAndProcessSpriteSheet({
    imageBuffer: frogSheetPng,
    poseNames: ['idle1'],
    cols: 1,
    rows: 1,
    sheet: 'primary',
    isNaturallyGreen: false,
  });

  assert.ok(
    resGreen.colorStats.meanG > resGreen.colorStats.meanR + 40,
    `Expected frog green channel (${resGreen.colorStats.meanG}) to stay intentionally green vs R (${resGreen.colorStats.meanR})`
  );
  assert.ok(
    resDespilled.colorStats.meanG <= resDespilled.colorStats.meanR + 4,
    `Expected non-green pet despill to clamp G (${resDespilled.colorStats.meanG}) near R (${resDespilled.colorStats.meanR})`
  );
  const statsCheck = computeSheetColorStats([
    { rgba: new Uint8Array(64 * 4).fill(120), width: 8, height: 8 },
  ]);
  assert.equal(statsCheck.sampleCount, 64);
});

test('Sheet 2 & Sheet 3 prompts enforce STRICT COLOR & PALETTE LOCK and continuous walk/run cycles', () => {
  const catProfile = buildDefaultSpeciesProfile('gato');
  const pet = {
    name: 'Mimi',
    animalType: 'gato' as const,
    personality: 'carinhoso' as const,
    accessories: [],
  };

  const primaryPrompt = buildPrimarySheetPrompt({
    pet,
    characterSheet: 'Gato cinza rajado',
    palette: DEFAULT_PALETTES.gato,
    speciesProfile: catProfile,
    hasPreviewAnchor: true,
  });

  const secondaryPrompt = buildAnchoredSheetPrompt({
    pet,
    characterSheet: 'Gato cinza rajado',
    palette: DEFAULT_PALETTES.gato,
    grid: getSecondarySheetGrid('carinhoso', catProfile),
    speciesProfile: catProfile,
  });

  const tertiaryPrompt = buildAnchoredSheetPrompt({
    pet,
    characterSheet: 'Gato cinza rajado',
    palette: DEFAULT_PALETTES.gato,
    grid: getTertiarySheetGrid('carinhoso', [], catProfile),
    speciesProfile: catProfile,
  });

  const exactLock =
    'STRICT COLOR & PALETTE LOCK: Match the EXACT fur/coat RGB colors, warmth, and shading tones of the reference sprites. NEVER let the #00FF00 background tint or shift gray, white, or brown fur toward green/olive.';

  assert.ok(primaryPrompt.includes(exactLock));
  assert.ok(secondaryPrompt.includes(exactLock));
  assert.ok(tertiaryPrompt.includes(exactLock));
  assert.ok(secondaryPrompt.includes('#EFEFEF'));
  assert.ok(tertiaryPrompt.includes('#EFEFEF'));

  // Continuous 4-phase walk cycle without static/sitting poses
  const primaryGrid = getPrimarySheetGrid(catProfile);
  const walkPoses = primaryGrid.poses.filter((p) => p.name.startsWith('walk'));
  assert.equal(walkPoses.length, 4);
  for (const pose of walkPoses) {
    assert.ok(pose.promptHint.includes('NEVER standing still or sitting'));
  }
  assert.ok(walkPoses[0].promptHint.includes('left stride extended forward'));
  assert.ok(walkPoses[1].promptHint.includes('mid-stride passing weight'));
  assert.ok(walkPoses[2].promptHint.includes('right stride extended forward'));
  assert.ok(walkPoses[3].promptHint.includes('fluid recovery transition'));

  // Continuous 4-phase gallop run cycle forbidding sitting or standing still
  const secondaryGrid = getSecondarySheetGrid('carinhoso', catProfile);
  const runPoses = secondaryGrid.poses.filter((p) => p.name.startsWith('run'));
  assert.equal(runPoses.length, 4);
  for (const pose of runPoses) {
    assert.ok(pose.promptHint.includes('STRICTLY FORBIDDEN to sit or stand still'));
  }
  assert.ok(runPoses[0].promptHint.includes('powerful rear push-off'));
  assert.ok(runPoses[1].promptHint.includes('aerial gallop suspension'));
  assert.ok(runPoses[2].promptHint.includes('front paws landing'));
  assert.ok(runPoses[3].promptHint.includes('gathered tucked body'));
});

test('Windows C# 5.0 engine uses smooth Vx inertia, 18px/26px stride-synced frames, and 1.5px ground stride micro-bob', () => {
  const script = buildWindowsEnginePs1();

  assert.ok(
    script.includes('Vx += (targetVx - Vx) * Math.Min(1.0f, dt * 9.0f);'),
    'Must smoothly interpolate horizontal velocity Vx toward targetVx'
  );
  assert.ok(
    script.includes('strideAccum += absMove;') &&
      script.includes('float threshold = (isRunning ? 26.0f : 18.0f) * scaleFactor;'),
    'Must synchronize walk/run cycle with real float distance (~18px walk / ~26px run)'
  );
  assert.ok(
    script.includes('strideBobOffsetY = (float)Math.Sin(stridePhase) * 1.5f;'),
    'Must apply subtle 1.5px vertical stride micro-bob on the ground'
  );
  assert.ok(
    script.includes('int ry = (int)Math.Round(Y + hopOffsetY + strideBobOffsetY);'),
    'RenderFrame must include strideBobOffsetY in vertical placement'
  );
  assert.ok(
    !script.includes('stepDistAccum'),
    'Old unused stepDistAccum field must be removed for zero-warning Add-Type compilation'
  );
});
