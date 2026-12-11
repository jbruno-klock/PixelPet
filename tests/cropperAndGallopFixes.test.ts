import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import { PNG } from 'pngjs';
import {
  MEGA_ISLAND_MAX_RATIO,
  TARGET_BOTTOM_Y,
  TARGET_FRAME_HEIGHT,
  TARGET_FRAME_WIDTH,
  assignIslandsToGridSlots,
  clearOuterBorderMargin,
  decodeImageRgba,
  detectCellBackground,
  detectSpriteIslands,
  extractOpaqueBoundingBox,
  removeGlobalSheetChroma,
  sliceAndProcessSpriteSheet,
} from '../api/_lib/spriteProcessor.js';
import {
  buildAnchoredSheetPrompt,
  buildGallopSheetPrompt,
  getGallopSheetGrid,
  getSecondarySheetGrid,
} from '../api/_lib/spritePrompts.js';
import { buildWindowsEnginePs1 } from '../api/_lib/windowsEngine.js';
import { buildOrderZipBuffer } from '../api/_lib/handlers/pipelinePackage.js';
import { DEFAULT_PALETTES, buildDefaultSpeciesProfile } from '../api/_lib/defaults.js';
import type { BackendOrderInput, GeneratedSpriteAsset } from '../api/_lib/types.js';

function makeSolidImage(w: number, h: number, r: number, g: number, b: number, a = 255) {
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const idx = i << 2;
    data[idx] = r;
    data[idx + 1] = g;
    data[idx + 2] = b;
    data[idx + 3] = a;
  }
  return { width: w, height: h, data };
}

function paintRect(
  img: { width: number; height: number; data: Uint8Array },
  x0: number,
  y0: number,
  w: number,
  h: number,
  r: number,
  g: number,
  b: number,
  a = 255
) {
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      if (x < 0 || x >= img.width || y < 0 || y >= img.height) continue;
      const idx = (y * img.width + x) << 2;
      img.data[idx] = r;
      img.data[idx + 1] = g;
      img.data[idx + 2] = b;
      img.data[idx + 3] = a;
    }
  }
}

function paintPetSprite(
  img: { width: number; height: number; data: Uint8Array },
  x0: number,
  y0: number,
  w: number,
  h: number,
  bodyRgb: [number, number, number]
) {
  paintRect(img, x0, y0, w, h, 28, 25, 22, 255);
  paintRect(img, x0 + 2, y0 + 2, w - 4, h - 4, bodyRgb[0], bodyRgb[1], bodyRgb[2], 255);
}

function toPngBuffer(img: { width: number; height: number; data: Uint8Array }): Buffer {
  const png = new PNG({ width: img.width, height: img.height });
  png.data = Buffer.from(img.data);
  return PNG.sync.write(png);
}

const SHEET2_POSES = [
  'run1',
  'run2',
  'run3',
  'run4',
  'crouch',
  'stalk',
  'jump',
  'sprint',
  'sleep1',
  'sleep2',
  'stretch2',
  'grab',
];

const DISTINCT_COLORS: Array<[number, number, number]> = [
  [210, 60, 60],
  [210, 120, 40],
  [210, 190, 40],
  [120, 160, 50],
  [50, 160, 170],
  [50, 110, 210],
  [110, 70, 210],
  [185, 65, 195],
  [220, 85, 145],
  [165, 115, 75],
  [140, 150, 165],
  [235, 165, 110],
];

test('Fix 1A: 4px outer border cleanup wipes dark outer frame so 12 sprites never fuse into 1 mega-island', () => {
  const sheetW = 800;
  const sheetH = 600;
  const sheet = makeSolidImage(sheetW, sheetH, 0, 255, 0, 255);

  // Paint a solid 3px dark border frame around the ENTIRE sheet (would trap flood-fill without 4px cleanup)
  paintRect(sheet, 0, 0, sheetW, 3, 24, 24, 24, 255);
  paintRect(sheet, 0, sheetH - 3, sheetW, 3, 24, 24, 24, 255);
  paintRect(sheet, 0, 0, 3, sheetH, 24, 24, 24, 255);
  paintRect(sheet, sheetW - 3, 0, 3, sheetH, 24, 24, 24, 255);

  // Draw 12 clean sprites in 4x3 layout
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 4; c++) {
      const idx = r * 4 + c;
      paintPetSprite(sheet, c * 200 + 45, r * 200 + 45, 110, 105, DISTINCT_COLORS[idx]);
    }
  }

  // Also test clearOuterBorderMargin directly
  const maskCheck = new Uint8Array(sheetW * sheetH).fill(1);
  clearOuterBorderMargin(null, maskCheck, sheetW, sheetH, 4);
  assert.equal(maskCheck[0], 0);
  assert.equal(maskCheck[3 * sheetW + 3], 0);
  assert.equal(maskCheck[4 * sheetW + 4], 1);

  const { sprites, metrics } = sliceAndProcessSpriteSheet({
    imageBuffer: toPngBuffer(sheet),
    poseNames: SHEET2_POSES,
    cols: 4,
    rows: 3,
    sheet: 'secondary',
    locomotionType: 'quadruped',
  });

  assert.equal(metrics.detectedIslands, 12);
  assert.equal(sprites.length, 12);
  assert.deepEqual(
    sprites.map((s) => s.name),
    SHEET2_POSES
  );
});

test('Fix 1B: Anti-mega-island lock splits a fused full-sheet island (>45% W/H) instead of saving all 12 sprites into run1.png', () => {
  const sheetW = 800;
  const sheetH = 600;
  const sheet = makeSolidImage(sheetW, sheetH, 0, 255, 0, 255);

  // Paint all 12 sprites in 4x3 cells
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 4; c++) {
      const idx = r * 4 + c;
      paintPetSprite(sheet, c * 200 + 45, r * 200 + 45, 110, 105, DISTINCT_COLORS[idx]);
    }
  }

  // Connect ALL 12 sprites with thin dark interior bridges (horizontally & vertically) so BFS sees 1 giant mega-island!
  for (let r = 0; r < 3; r++) {
    paintRect(sheet, 100, r * 200 + 96, 620, 4, 30, 27, 24, 255);
  }
  for (let c = 0; c < 4; c++) {
    paintRect(sheet, c * 200 + 98, 100, 4, 420, 30, 27, 24, 255);
  }

  const bg = detectCellBackground(sheet);
  const { fgMask } = removeGlobalSheetChroma(sheet, bg);
  const { islands, splitCount } = detectSpriteIslands({
    fgMask,
    width: sheetW,
    height: sheetH,
    expectedCount: 12,
    cols: 4,
    rows: 3,
  });

  assert.ok(splitCount > 0, 'mega-island must trigger valley/grid splits');
  assert.equal(islands.length, 12, 'fused 4x3 sheet must be split into 12 individual sprites');
  for (const isl of islands) {
    assert.ok(
      isl.width <= sheetW * MEGA_ISLAND_MAX_RATIO,
      `island width ${isl.width} must stay <= 45% of sheet width`
    );
    assert.ok(
      isl.height <= sheetH * MEGA_ISLAND_MAX_RATIO,
      `island height ${isl.height} must stay <= 45% of sheet height`
    );
  }

  // End-to-end check: run1 must contain ONLY sprite 0's color and NOT all 12 mini-sprites
  const processed = sliceAndProcessSpriteSheet({
    imageBuffer: toPngBuffer(sheet),
    poseNames: SHEET2_POSES,
    cols: 4,
    rows: 3,
    sheet: 'secondary',
    locomotionType: 'quadruped',
  });
  assert.equal(processed.sprites.length, 12);
  const run1 = processed.sprites.find((s) => s.name === 'run1')!;
  const run1Img = decodeImageRgba(
    Buffer.from(run1.dataUrl.replace('data:image/png;base64,', ''), 'base64')
  );
  const run1Box = extractOpaqueBoundingBox(run1Img.data, TARGET_FRAME_WIDTH, TARGET_FRAME_HEIGHT)!;
  const cx = Math.floor((run1Box.minX + run1Box.maxX) / 2);
  const cy = Math.floor((run1Box.minY + run1Box.maxY) / 2);
  const pIdx = (cy * TARGET_FRAME_WIDTH + cx) << 2;
  // Reddish color of sprite 0 (210, 60, 60) -> R must clearly dominate B
  assert.ok(run1Img.data[pIdx] > 170 && run1Img.data[pIdx + 2] < 100);
});

test('Fix 1C: Slot-anchored (row, col) mapping prevents missing pose from shifting sleep1 into jump while preserving full island bbox', () => {
  const sheetW = 800;
  const sheetH = 600;
  const sheet = makeSolidImage(sheetW, sheetH, 0, 255, 0, 255);

  // Paint 11 of 12 sprites, deliberately OMITTING slot 6 ("jump" at row=1, col=2)!
  // Also shift "run1" (slot 0) slightly past x=200 boundary to verify full island bbox is NEVER sliced!
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 4; c++) {
      const idx = r * 4 + c;
      if (idx === 6) continue; // Missing "jump"
      const x0 = idx === 0 ? 115 : c * 200 + 45; // run1 crosses x=200 rigid cell line (x=115..225)
      paintPetSprite(sheet, x0, r * 200 + 45, 110, 105, DISTINCT_COLORS[idx]);
    }
  }

  const processed = sliceAndProcessSpriteSheet({
    imageBuffer: toPngBuffer(sheet),
    poseNames: SHEET2_POSES,
    cols: 4,
    rows: 3,
    sheet: 'secondary',
    locomotionType: 'quadruped',
  });

  assert.equal(processed.sprites.length, 11);
  assert.equal(
    processed.sprites.some((s) => s.name === 'jump'),
    false,
    'missing slot "jump" must remain absent instead of stealing "sprint" or "sleep1"'
  );

  // Verify sleep1 (slot 8) has exact color DISTINCT_COLORS[8] (220, 85, 145)
  const sleep1 = processed.sprites.find((s) => s.name === 'sleep1');
  assert.ok(sleep1, 'sleep1 must remain mapped to sleep1');
  const sleepImg = decodeImageRgba(
    Buffer.from(sleep1.dataUrl.replace('data:image/png;base64,', ''), 'base64')
  );
  const sleepBox = extractOpaqueBoundingBox(sleepImg.data, TARGET_FRAME_WIDTH, TARGET_FRAME_HEIGHT)!;
  const scx = Math.floor((sleepBox.minX + sleepBox.maxX) / 2);
  const scy = Math.floor((sleepBox.minY + sleepBox.maxY) / 2);
  const sIdx = (scy * TARGET_FRAME_WIDTH + scx) << 2;
  assert.deepEqual(
    [sleepImg.data[sIdx], sleepImg.data[sIdx + 1], sleepImg.data[sIdx + 2]],
    DISTINCT_COLORS[8]
  );

  // Also test assignIslandsToGridSlots directly with an empty middle slot
  const syntheticIslands = [0, 1, 2, 3, 4, 5, 7, 8, 9, 10, 11].map((slotIdx, i) => {
    const r = Math.floor(slotIdx / 4);
    const c = slotIdx % 4;
    const minX = c * 200 + 45;
    const minY = r * 200 + 45;
    return {
      id: i + 1,
      minX,
      minY,
      maxX: minX + 109,
      maxY: minY + 104,
      width: 110,
      height: 105,
      fgPixels: 11000,
      bboxArea: 11550,
      centerX: minX + 54.5,
      centerY: minY + 52,
      memberIds: [i + 1],
    };
  });
  const matched = assignIslandsToGridSlots({
    islands: syntheticIslands,
    poseNames: SHEET2_POSES,
    cols: 4,
    rows: 3,
    sheetWidth: 800,
    sheetHeight: 600,
  });
  assert.deepEqual(
    matched.map((m) => m.poseName),
    SHEET2_POSES.filter((n) => n !== 'jump')
  );
});

test('Fix 1D: buildOrderZipBuffer does NOT clone walk1..4 to walk5..8 or run1..4 to run5..8', async () => {
  const dummyFrame = makeSolidImage(220, 180, 0, 0, 0, 0);
  paintPetSprite(dummyFrame, 50, 50, 120, 100, [210, 130, 60]);
  const dummyDataUrl = `data:image/png;base64,${toPngBuffer(dummyFrame).toString('base64')}`;

  const hdSprites: GeneratedSpriteAsset[] = [
    'idle1',
    'walk1',
    'walk2',
    'walk3',
    'walk4',
    'run1',
    'run2',
    'run3',
    'run4',
  ].map((name) => ({
    name,
    width: 220,
    height: 180,
    bottomY: 176,
    sheet: name.startsWith('run') ? 'secondary' : 'primary',
    dataUrl: dummyDataUrl,
  }));

  const order: BackendOrderInput = {
    orderNumber: 'PP-2026-8801',
    packageType: 'individual',
    pets: [
      {
        name: 'Toby',
        animalType: 'cachorro',
        personality: 'carinhoso',
        accessories: [],
      },
    ],
    toys: ['ball'],
    generatedSprites: { pet1: hdSprites },
  };

  const zipBuf = await buildOrderZipBuffer(order);
  const zip = await JSZip.loadAsync(zipBuf);

  for (let i = 1; i <= 4; i++) {
    assert.ok(zip.file(`sprites/pet1/walk${i}.png`), `walk${i}.png must exist`);
    assert.ok(zip.file(`sprites/pet1/run${i}.png`), `run${i}.png must exist`);
  }
  for (let i = 5; i <= 8; i++) {
    assert.equal(zip.file(`sprites/pet1/walk${i}.png`), null, `walk${i}.png must NOT be cloned`);
    assert.equal(zip.file(`sprites/pet1/run${i}.png`), null, `run${i}.png must NOT be cloned`);
  }
});

test('Fix 2: Quadruped dedicated 2x2 gallop prompt enforces grounded low gallop (4 distinct silhouettes) and cropper grounds quadruped run1..4 while leaving flyer/hopper untouched', () => {
  const dogProfile = buildDefaultSpeciesProfile('cachorro');
  const gallopGrid = getGallopSheetGrid(dogProfile);
  assert.equal(gallopGrid.cols, 2);
  assert.equal(gallopGrid.rows, 2);
  const runPoses = gallopGrid.poses.filter((p) => p.name.startsWith('run'));
  assert.equal(runPoses.length, 4);

  assert.ok(runPoses[0].promptHint.includes('Top-Left = run1 (DRIVE / PUSH-OFF)') && runPoses[0].promptHint.includes('Hind paws planted on the bottom line'));
  assert.ok(runPoses[1].promptHint.includes('Top-Right = run2 (FULL AIRBORNE LEAP)') && runPoses[1].promptHint.includes('generous empty space under the belly'));
  assert.ok(runPoses[2].promptHint.includes('Bottom-Left = run3 (FRONT CATCH / LANDING)') && runPoses[2].promptHint.includes('Front paws firmly planted on the bottom line'));
  assert.ok(runPoses[3].promptHint.includes('Bottom-Right = run4 (TIGHT COILED SPRING)') && runPoses[3].promptHint.includes('NEVER sitting upright on its butt!'));

  const gallopPrompt = buildGallopSheetPrompt({
    pet: { name: 'Rex', animalType: 'cachorro', personality: 'eletrico', accessories: [] },
    characterSheet: 'Cachorro caramelo',
    palette: DEFAULT_PALETTES.cachorro,
    grid: gallopGrid,
    speciesProfile: dogProfile,
    hasStandingAnchor: true,
  });
  assert.ok(gallopPrompt.includes('EXACT 2x2 GRID'));
  assert.ok(gallopPrompt.includes('NEVER draw the pet flat on its belly like a rug or flying horizontally like Superman'));

  // Flyer uses explicit 4-beat wing cycle & hopper uses grounded 4-phase bounding gallop on secondary
  const flyerProfile = buildDefaultSpeciesProfile('passaro');
  const flyerGrid = getSecondarySheetGrid('carinhoso', flyerProfile);
  assert.ok(flyerGrid.poses[0].promptHint.includes('upstroke: solid opaque outlined wings spread wide upward'));

  const hopperProfile = buildDefaultSpeciesProfile('coelho');
  const hopperGrid = getSecondarySheetGrid('carinhoso', hopperProfile);
  assert.ok(hopperGrid.poses[1].promptHint.includes('run2 (ELEVATED STRIDE EXTENSION)'));

  // Cropper grounds quadruped run1..4 on TARGET_BOTTOM_Y - 1 instead of floating mid-canvas
  const sheet = makeSolidImage(600, 240, 0, 255, 0, 255);
  paintPetSprite(sheet, 40, 50, 110, 90, [210, 120, 50]); // run1
  paintPetSprite(sheet, 245, 50, 110, 90, [210, 120, 50]); // run2
  paintPetSprite(sheet, 450, 50, 110, 90, [210, 120, 50]); // run3

  const res = sliceAndProcessSpriteSheet({
    imageBuffer: toPngBuffer(sheet),
    poseNames: ['run1', 'run2', 'run3'],
    cols: 3,
    rows: 1,
    sheet: 'secondary',
    alignmentMode: 'bottom',
    locomotionType: 'quadruped',
  });
  for (const sp of res.sprites) {
    const decoded = decodeImageRgba(
      Buffer.from(sp.dataUrl.replace('data:image/png;base64,', ''), 'base64')
    );
    const box = extractOpaqueBoundingBox(decoded.data, TARGET_FRAME_WIDTH, TARGET_FRAME_HEIGHT)!;
    assert.equal(box.maxY, TARGET_BOTTOM_Y - 1, `quadruped ${sp.name} must anchor to floor baseline`);
  }
});

test('Fixes 2, 3 & 4 in Windows C# 5.0 engine: grounded quadruped gallop cadence, opaque-aspect WalkFrames filter, and independent 2-pet rhythm', () => {
  const script = buildWindowsEnginePs1({
    orderNumber: 'PP-2026-8802',
    packageType: 'duo',
    pets: [
      { name: 'Rex', animalType: 'cachorro', personality: 'carinhoso', accessories: [] },
      { name: 'Mimi', animalType: 'gato', personality: 'eletrico', accessories: [] },
    ],
    toys: ['ball'],
  });

  // Fix 2: Quadruped gallop cadence (+2px on 0,2,3 and -3px on 1) + dust in run/sprint/tag
  assert.ok(script.includes('internal bool IsQuadruped()'));
  assert.ok(
    script.includes(
      'bool isQuadrupedGallop = (IsQuadruped() && Y >= GroundY - 2.0f &&\n                (State == "run" || State == "sprint" || State == "tag"));'
    ) ||
      script.includes(
        'bool isQuadrupedGallop = (IsQuadruped() && Y >= GroundY - 2.0f &&\r\n                (State == "run" || State == "sprint" || State == "tag"));'
      )
  );
  assert.ok(script.includes('float gallopOffsetY = (gallopFrame == 1) ? -3.0f : 2.0f;'));
  assert.ok(
    script.includes('if (isQuadrupedGallop && (runCycleIdx == 0 || runCycleIdx == 2 || runCycleIdx == 4 || runCycleIdx == 6))')
  );
  assert.ok(script.includes('SpawnDustPuff();'));

  // Fix 3: WalkFrames loads all walk1..walk8 frames WITHOUT discarding narrower passing frames (walk3/walk7) by aspect ratio
  assert.ok(script.includes('internal static float MeasureOpaqueAspectRatio(Bitmap bmp)'));
  assert.equal(script.includes('if (aspect < walk1Aspect * 0.78f)'), false);
  assert.ok(script.includes('string[] walkCandidates = new string[] { "walk1", "walk2", "walk3", "walk4", "walk5", "walk6", "walk7", "walk8" };'));

  // Fix 4: Independent 2-pet rhythm in PixelBichoController
  assert.ok(script.includes('internal void ApplyIndependentPhaseOffset('));
  assert.ok(script.includes('if (pets.Count > 1)'));
  assert.ok(script.includes('pets[0].ApplyIndependentPhaseOffset('));
  assert.ok(script.includes('pets[1].ApplyIndependentPhaseOffset('));

  // Strict C# 5.0 compliance inside $csharpCode
  const csStart = script.indexOf("$csharpCode = @'");
  const csEnd = script.indexOf("'@\r\n\r\nAdd-Type");
  assert.ok(csStart > 0 && csEnd > csStart);
  const cs = script.slice(csStart, csEnd);
  assert.equal(/\?\./.test(cs), false, 'Must not contain C# 6 null-conditional ?.');
  assert.equal(/\$"/.test(cs), false, 'Must not contain C# 6 string interpolation $"');
  assert.equal(/\bout\s+var\b/.test(cs), false, 'Must not contain C# 7 out var');
  assert.equal(/\bnameof\s*\(/.test(cs), false, 'Must not contain C# 6 nameof(');
  assert.equal(/=>/.test(cs), false, 'Must not contain C# lambda/expression-body =>');
});
