import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyAntiHaloAndCleanAlpha,
  applyGreenDespill,
  computeSheetColorStats,
  decodeImageRgba,
  detectCellBackground,
  encodeRgbaToPngBuffer,
  equalizeRgbaToReferenceStats,
  fillAccidentalMicroHoles,
  isChromaGreen,
  isInteriorChromaGreenPocket,
  isPetNaturallyGreen,
  removeChromaBackgroundAndPockets,
  sliceAndProcessSpriteSheet,
} from '../api/_lib/spriteProcessor.js';
import {
  buildAnchoredSheetPrompt,
  buildPrimarySheetPrompt,
  getGallopSheetGrid,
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

test('applyGreenDespill clamps green bounce strictly on RGB (G <= max(R,B)+2) and NEVER zeroes alpha', () => {
  const rgba = new Uint8Array([
    // Green-tinted gray fur: (124, 146, 122) -> G clamped to max(124,122)+2 = 126, alpha stays 255
    124, 146, 122, 255,
    // Green-tinted white fur: (235, 252, 232) -> G clamped to 237, alpha stays 255
    235, 252, 232, 255,
    // Dark shaded chest fur with slight green spill: (34, 58, 30) -> G clamped to 36, alpha stays 255
    34, 58, 30, 255,
    // Warm golden fur: (220, 175, 90) -> G <= max(220,90), untouched
    220, 175, 90, 255,
    // Transparent pixel: untouched
    0, 255, 0, 0,
  ]);

  const despilled = applyGreenDespill(rgba, 5, 1);

  assert.equal(despilled[0], 124);
  assert.equal(despilled[1], 126);
  assert.equal(despilled[2], 122);
  assert.equal(despilled[3], 255);

  assert.equal(despilled[4], 235);
  assert.equal(despilled[5], 237);
  assert.equal(despilled[6], 232);
  assert.equal(despilled[7], 255);

  assert.equal(despilled[8], 34);
  assert.equal(despilled[9], 36);
  assert.equal(despilled[10], 30);
  assert.equal(despilled[11], 255);

  assert.equal(despilled[12], 220);
  assert.equal(despilled[13], 175);
  assert.equal(despilled[14], 90);
  assert.equal(despilled[15], 255);

  assert.equal(despilled[19], 0);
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
  // Top-left corner pixel must be neutral light gray (~230, 230, 230 = #E6E6E6), NEVER chroma green
  const cornerR = decodedAnchor.data[0];
  const cornerG = decodedAnchor.data[1];
  const cornerB = decodedAnchor.data[2];
  assert.ok(Math.abs(cornerR - 230) <= 6, `Expected neutral gray R near 230, got ${cornerR}`);
  assert.ok(Math.abs(cornerG - 230) <= 6, `Expected neutral gray G near 230, got ${cornerG}`);
  assert.ok(Math.abs(cornerB - 230) <= 6, `Expected neutral gray B near 230, got ${cornerB}`);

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

  assert.ok(primaryPrompt.includes('STRICT COLOR & PALETTE LOCK:'));
  assert.ok(secondaryPrompt.includes('STRICT COLOR & PALETTE LOCK:'));
  assert.ok(tertiaryPrompt.includes('STRICT COLOR & PALETTE LOCK:'));
  assert.ok(primaryPrompt.includes('#E6E6E6'));
  assert.ok(secondaryPrompt.includes('#E6E6E6'));
  assert.ok(tertiaryPrompt.includes('#E6E6E6'));
  assert.ok(primaryPrompt.includes('#FF00FF'));
  assert.ok(secondaryPrompt.includes('#FF00FF'));
  assert.ok(tertiaryPrompt.includes('#FF00FF'));

  // Complete 4-paw side-profile walk cycle without static hind legs
  assert.ok(
    primaryPrompt.includes(
      'NEVER freeze the back legs, NEVER draw a sitting or standing-still pose in walk1..walk4, all 4 legs must visibly alternate positions across the 4 frames.'
    )
  );
  const primaryGrid = getPrimarySheetGrid(catProfile);
  const walkPoses = primaryGrid.poses.filter((p) => p.name.startsWith('walk'));
  assert.equal(walkPoses.length, 4);
  assert.ok(walkPoses[0].promptHint.includes('FULL STANDING wide stride A') && walkPoses[0].promptHint.includes('HIND-RIGHT leg stepping forward'));
  assert.ok(walkPoses[1].promptHint.includes('FULL STANDING passing A') && walkPoses[1].promptHint.includes('HIND-LEFT hind paw lifted'));
  assert.ok(walkPoses[2].promptHint.includes('FULL STANDING wide stride B') && walkPoses[2].promptHint.includes('HIND-LEFT leg stepping forward'));
  assert.ok(walkPoses[3].promptHint.includes('FULL STANDING passing B') && walkPoses[3].promptHint.includes('HIND-RIGHT hind paw lifted'));

  // Dedicated 2x2 gallop run cycle for quadrupeds forbidding calm walking, flat Superman, or sitting upright
  const gallopGrid = getGallopSheetGrid(catProfile);
  assert.equal(gallopGrid.cols, 2);
  assert.equal(gallopGrid.rows, 2);
  const runPoses = gallopGrid.poses.filter((p) => p.name.startsWith('run'));
  assert.equal(runPoses.length, 4);
  assert.ok(runPoses[0].promptHint.includes('Top-Left = run1 (DRIVE / PUSH-OFF)') && runPoses[0].promptHint.includes('Hind paws planted on the bottom line'));
  assert.ok(runPoses[1].promptHint.includes('Top-Right = run2 (FULL AIRBORNE LEAP)') && runPoses[1].promptHint.includes('generous empty space under the belly'));
  assert.ok(runPoses[2].promptHint.includes('Bottom-Left = run3 (FRONT CATCH / LANDING)') && runPoses[2].promptHint.includes('Front paws firmly planted on the bottom line'));
  assert.ok(runPoses[3].promptHint.includes('Bottom-Right = run4 (TIGHT COILED SPRING)') && runPoses[3].promptHint.includes('NEVER sitting upright on its butt!'));
});

test('Windows C# 5.0 engine uses smooth Vx inertia, dynamic WalkFrames, 18px/24px stride-synced frames, and 1.5px ground stride micro-bob', () => {
  const script = buildWindowsEnginePs1();

  assert.ok(
    script.includes('Vx += (targetVx - Vx) * Math.Min(1.0f, dt * 8.5f);'),
    'Must smoothly interpolate horizontal velocity Vx toward targetVx'
  );
  assert.ok(
    script.includes('strideAccum += absMove;') &&
      script.includes('float sizeRatio = (float)PetW / 188.0f;') &&
      script.includes('threshold = 11.5f * sizeRatio;') &&
      script.includes('threshold = 17.5f * sizeRatio;') &&
      script.includes('threshold = 18.0f * sizeRatio;') &&
      script.includes('threshold = 26.0f * sizeRatio;'),
    'Must synchronize walk/run cycle with real float distance calibrated proportionally to PetW/188f (Mostarda v7/v10)'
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
    script.includes('private string[] WalkFrames;') &&
      script.includes('if (rawSprites.ContainsKey(walkCandidates[wi]))') &&
      script.includes('WalkFrames = loadedWalkFrames.ToArray();') &&
      script.includes('return WalkFrames[walkCycleIdx % WalkFrames.Length];'),
    'WalkFrames must be built dynamically from loaded walk1..walk8 sprites without padding missing slots with idle1'
  );
  assert.ok(
    !script.includes('stepDistAccum'),
    'Old unused stepDistAccum field must be removed for zero-warning Add-Type compilation'
  );
});

test('Windows C# 5.0 butterfly chase has reachable periodic swoops, 32px flip deadzone hysteresis, jump cooldown, and mid-air OnSwatted hit', () => {
  const script = buildWindowsEnginePs1();

  // PreyForm periodic reachable swoops (85-160px high, ~3.5s cycle -> ~1.4s swoop to 30-55px) + OnSwatted
  assert.ok(script.includes('internal void OnSwatted(int dir)'));
  assert.ok(script.includes('if (swoopCycleTimer >= 3.5f)'));
  assert.ok(script.includes('swoopActiveTimer = 1.4f;'));
  assert.ok(script.includes('swoopTargetHeight = 30.0f + (float)(rng.NextDouble() * 25.0f);'));
  assert.ok(script.includes('highBaseHeight = 85.0f + (float)(rng.NextDouble() * 75.0f);'));
  assert.ok(script.includes('float minX = wa.Left + 80.0f;') && script.includes('float maxX = wa.Right - preyW - 80.0f;'));

  // PetForm anti-freeze cooldowns, 32px deadzone + 0.32s flip hysteresis via SetFacingSmooth, 65px crouch (0.22s) -> -430f jump + 1.65s cooldown, mid-air swat
  assert.ok(script.includes('private float butterflyJumpCooldown = 0f;'));
  assert.ok(script.includes('private float preyFlipCooldown = 0f;'));
  assert.ok(script.includes('if (absDx > 32.0f && preyFlipCooldown <= 0f)'));
  assert.ok(script.includes('preyFlipCooldown = 0.32f;'));
  assert.ok(script.includes('if (absDx < 65.0f && butterflyJumpCooldown <= 0f && Y >= GroundY - 2.0f)'));
  assert.ok(script.includes('StateTimer = 0.22f;'));
  assert.ok(script.includes('Vy = -430.0f;'));
  assert.ok(script.includes('butterflyJumpCooldown = 1.65f;'));
  assert.ok(script.includes('if (dist < 62.0f)') && script.includes('prey.OnSwatted(FacingLeft ? -1 : 1);'));
});

test('Rule 1: isChromaGreen strictly matches vivid chroma green and NEVER classifies dark/charcoal/brown fur (g <= 115) as background', () => {
  // Vivid chroma greens -> true
  assert.equal(isChromaGreen(0, 255, 0), true);
  assert.equal(isChromaGreen(45, 210, 48), true);
  assert.equal(isChromaGreen(60, 180, 60), true);
  assert.equal(isChromaGreen(70, 116, 70), true);

  // Dark / charcoal / black / brown shaded fur (g <= 115 or weak green margin) -> false
  assert.equal(isChromaGreen(0, 0, 0), false);
  assert.equal(isChromaGreen(24, 34, 22), false);
  assert.equal(isChromaGreen(30, 50, 28), false);
  assert.equal(isChromaGreen(42, 88, 38), false);
  assert.equal(isChromaGreen(55, 115, 50), false);
  assert.equal(isChromaGreen(88, 120, 82), false); // g - r = 32 <= 42
  assert.equal(isChromaGreen(95, 110, 72), false); // dark olive/brown fur

  // Interior pocket predicate is even stricter: medG > 125 && medG - medR > 45 && medG - medB > 45
  assert.equal(isInteriorChromaGreenPocket(10, 245, 12), true);
  assert.equal(isInteriorChromaGreenPocket(75, 126, 75), true);
  assert.equal(isInteriorChromaGreenPocket(75, 125, 75), false);
  assert.equal(isInteriorChromaGreenPocket(82, 126, 80), false); // medG - medR = 44 <= 45
  assert.equal(isInteriorChromaGreenPocket(45, 52, 42), false);
});

test('Rule 2: closed interior pockets keep dark/brown/gray/cream belly shading 100% opaque while removing vivid #00FF00 leg gaps', () => {
  const width = 44;
  const height = 44;
  const data = new Uint8Array(width * height * 4);

  // Fill entire crop with pure #00FF00 background
  for (let i = 0; i < width * height; i++) {
    const idx = i << 2;
    data[idx] = 0;
    data[idx + 1] = 255;
    data[idx + 2] = 0;
    data[idx + 3] = 255;
  }

  // Draw a crouched pet silhouette from x=6..37, y=6..37 with warm brown coat (148, 112, 82)
  for (let y = 6; y <= 37; y++) {
    for (let x = 6; x <= 37; x++) {
      const idx = (y * width + x) << 2;
      const isOutline = x === 6 || x === 37 || y === 6 || y === 37;
      data[idx] = isOutline ? 28 : 148;
      data[idx + 1] = isOutline ? 28 : 112;
      data[idx + 2] = isOutline ? 30 : 82;
      data[idx + 3] = 255;
    }
  }

  // Paint a dark shaded chest/belly patch (x=10..18, y=10..18) with slightly greenish dark shading (38, 62, 34)
  for (let y = 10; y <= 18; y++) {
    for (let x = 10; x <= 18; x++) {
      const idx = (y * width + x) << 2;
      data[idx] = 38;
      data[idx + 1] = 62;
      data[idx + 2] = 34;
      data[idx + 3] = 255;
    }
  }

  // Paint a cream/gray inner belly shadow patch (x=22..30, y=10..16) -> (180, 192, 178)
  for (let y = 10; y <= 16; y++) {
    for (let x = 22; x <= 30; x++) {
      const idx = (y * width + x) << 2;
      data[idx] = 180;
      data[idx + 1] = 192;
      data[idx + 2] = 178;
      data[idx + 3] = 255;
    }
  }

  // Paint a genuine vivid #00FF00 interior leg gap (x=16..23, y=24..30 -> 56px > 12px)
  for (let y = 24; y <= 30; y++) {
    for (let x = 16; x <= 23; x++) {
      const idx = (y * width + x) << 2;
      data[idx] = 4;
      data[idx + 1] = 250;
      data[idx + 2] = 6;
      data[idx + 3] = 255;
    }
  }

  const img = { width, height, data };
  const bg = detectCellBackground(img);
  assert.equal(bg.mode, 'green');

  const cleaned = removeChromaBackgroundAndPockets(img, bg);

  // Exterior background must be transparent
  assert.equal(cleaned[3], 0);

  // Dark shaded chest/belly patch must remain 100% opaque
  for (let y = 10; y <= 18; y++) {
    for (let x = 10; x <= 18; x++) {
      assert.equal(
        cleaned[((y * width + x) << 2) + 3],
        255,
        `Dark chest shading pixel (${x},${y}) must stay opaque`
      );
    }
  }

  // Cream/gray interior belly patch must remain 100% opaque
  for (let y = 10; y <= 16; y++) {
    for (let x = 22; x <= 30; x++) {
      assert.equal(
        cleaned[((y * width + x) << 2) + 3],
        255,
        `Cream/gray belly pixel (${x},${y}) must stay opaque`
      );
    }
  }

  // Vivid #00FF00 leg gap must be removed cleanly
  for (let y = 24; y <= 30; y++) {
    for (let x = 16; x <= 23; x++) {
      assert.equal(
        cleaned[((y * width + x) << 2) + 3],
        0,
        `Vivid chroma leg-gap pixel (${x},${y}) must become transparent`
      );
    }
  }
});

test('Rule 3: 1px anti-halo preserves dark outlines/shaded fur (r<85,g<85,b<85) while erasing clear green outer halo', () => {
  const width = 12;
  const height = 12;
  const rgba = new Uint8Array(width * height * 4); // starts transparent

  // Solid pet interior block x=3..8, y=3..8
  for (let y = 3; y <= 8; y++) {
    for (let x = 3; x <= 8; x++) {
      const idx = (y * width + x) << 2;
      rgba[idx] = 160;
      rgba[idx + 1] = 130;
      rgba[idx + 2] = 100;
      rgba[idx + 3] = 255;
    }
  }

  // Dark outline pixel on top border with slight green tint: (40, 64, 38) -> MUST NOT be erased
  const darkEdgeIdx = (3 * width + 5) << 2;
  rgba[darkEdgeIdx] = 40;
  rgba[darkEdgeIdx + 1] = 64;
  rgba[darkEdgeIdx + 2] = 38;
  rgba[darkEdgeIdx + 3] = 255;

  // Bright green halo pixel sticking out on exterior ring: (45, 130, 42) -> MUST be erased
  const greenHaloIdx = (2 * width + 5) << 2;
  rgba[greenHaloIdx] = 45;
  rgba[greenHaloIdx + 1] = 130;
  rgba[greenHaloIdx + 2] = 42;
  rgba[greenHaloIdx + 3] = 255;

  const cleaned = applyAntiHaloAndCleanAlpha(rgba, width, height, {
    color: { r: 0, g: 255, b: 0 },
    mode: 'green',
    hex: '#00ff00',
  });

  assert.equal(cleaned[greenHaloIdx + 3], 0, 'Bright green exterior halo must be erased');
  assert.equal(cleaned[darkEdgeIdx + 3], 255, 'Dark outline pixel (r<85,g<85,b<85) must stay 100% opaque');
  // And its slight green tint gets despilled on RGB only
  assert.ok(cleaned[darkEdgeIdx + 1] <= 42, 'Dark outline green spill should be neutralized in RGB only');
});

test('Rule 4: fillAccidentalMicroHoles restores enclosed <=12px micro-holes from original fur while keeping exterior bg & >12px leg gaps transparent', () => {
  const width = 30;
  const height = 30;
  const original = new Uint8Array(width * height * 4);
  const cleaned = new Uint8Array(width * height * 4);

  // Solid pet body x=3..26, y=3..26
  for (let y = 3; y <= 26; y++) {
    for (let x = 3; x <= 26; x++) {
      const idx = (y * width + x) << 2;
      original[idx] = 64;
      original[idx + 1] = 52;
      original[idx + 2] = 48;
      original[idx + 3] = 255;

      cleaned[idx] = 64;
      cleaned[idx + 1] = 52;
      cleaned[idx + 2] = 48;
      cleaned[idx + 3] = 255;
    }
  }

  // Accidental 3x3 = 9px transparent pinhole inside dark chest (<= 12px)
  for (let y = 7; y <= 9; y++) {
    for (let x = 7; x <= 9; x++) {
      const idx = (y * width + x) << 2;
      cleaned[idx] = 0;
      cleaned[idx + 1] = 0;
      cleaned[idx + 2] = 0;
      cleaned[idx + 3] = 0;
    }
  }

  // Genuine 5x4 = 20px transparent leg gap (> 12px)
  for (let y = 16; y <= 19; y++) {
    for (let x = 14; x <= 18; x++) {
      const idx = (y * width + x) << 2;
      cleaned[idx] = 0;
      cleaned[idx + 1] = 0;
      cleaned[idx + 2] = 0;
      cleaned[idx + 3] = 0;
    }
  }

  const restored = fillAccidentalMicroHoles(cleaned, original, width, height, 12);

  // Exterior corner stays transparent
  assert.equal(restored[3], 0);

  // 9px enclosed pinhole must be restored to original opaque fur color (64, 52, 48, 255)
  for (let y = 7; y <= 9; y++) {
    for (let x = 7; x <= 9; x++) {
      const idx = (y * width + x) << 2;
      assert.equal(restored[idx], 64);
      assert.equal(restored[idx + 1], 52);
      assert.equal(restored[idx + 2], 48);
      assert.equal(restored[idx + 3], 255);
    }
  }

  // 20px genuine leg gap (> 12px) must remain transparent
  for (let y = 16; y <= 19; y++) {
    for (let x = 14; x <= 18; x++) {
      assert.equal(restored[((y * width + x) << 2) + 3], 0);
    }
  }
});

test('End-to-end sliceAndProcessSpriteSheet keeps crouched/shaded dark chest, belly, and snout 100% hole-free', () => {
  const width = 140;
  const height = 140;
  const rgba = new Uint8Array(width * height * 4);

  // Pure #00FF00 background
  for (let i = 0; i < width * height; i++) {
    const idx = i << 2;
    rgba[idx] = 0;
    rgba[idx + 1] = 255;
    rgba[idx + 2] = 0;
    rgba[idx + 3] = 255;
  }

  // Draw a crouched pose (x=30..110, y=50..115) with dark shaded snout, chest, belly, and inner paws
  for (let y = 50; y <= 115; y++) {
    for (let x = 30; x <= 110; x++) {
      const idx = (y * width + x) << 2;
      const isBorder = x === 30 || x === 110 || y === 50 || y === 115;
      const isDarkShadedBelly = x >= 45 && x <= 95 && y >= 78 && y <= 105;
      if (isBorder) {
        rgba[idx] = 22;
        rgba[idx + 1] = 30;
        rgba[idx + 2] = 22;
      } else if (isDarkShadedBelly) {
        // Shaded dark fur with mild green bounce (g <= 115)
        rgba[idx] = 44;
        rgba[idx + 1] = 74;
        rgba[idx + 2] = 40;
      } else {
        rgba[idx] = 152;
        rgba[idx + 1] = 130;
        rgba[idx + 2] = 108;
      }
      rgba[idx + 3] = 255;
    }
  }

  const sheetPng = encodeRgbaToPngBuffer({ width, height, data: rgba });
  const processed = sliceAndProcessSpriteSheet({
    imageBuffer: sheetPng,
    poseNames: ['stretch1'],
    cols: 1,
    rows: 1,
    sheet: 'tertiary',
    isNaturallyGreen: false,
  });

  assert.equal(processed.sprites.length, 1);
  const spriteBuf = Buffer.from(
    processed.sprites[0].dataUrl.replace(/^data:image\/png;base64,/, ''),
    'base64'
  );
  const decoded = decodeImageRgba(spriteBuf);

  // Verify zero interior transparent holes inside the scaled silhouette bounding box
  let minX = decoded.width;
  let maxX = -1;
  let minY = decoded.height;
  let maxY = -1;
  for (let y = 0; y < decoded.height; y++) {
    for (let x = 0; x < decoded.width; x++) {
      if (decoded.data[((y * decoded.width + x) << 2) + 3] > 0) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  assert.ok(maxX > minX + 20 && maxY > minY + 20, 'Processed stretch1 sprite must have a full solid silhouette');

  // Check every pixel strictly inside the solid rectangle silhouette is opaque (no holes!)
  let holesInsideBody = 0;
  for (let y = minY + 3; y <= maxY - 3; y++) {
    for (let x = minX + 3; x <= maxX - 3; x++) {
      if (decoded.data[((y * decoded.width + x) << 2) + 3] !== 255) {
        holesInsideBody++;
      }
    }
  }
  assert.equal(holesInsideBody, 0, 'Crouched/shaded pose must have ZERO transparent holes inside the body');
});

