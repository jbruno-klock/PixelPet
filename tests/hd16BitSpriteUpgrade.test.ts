import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { PNG } from 'pngjs';
import {
  buildDefaultSpeciesProfile,
  clampSpeciesScale,
  DEFAULT_PALETTES,
  inferDefaultSpeciesScale,
  MAX_SPECIES_SCALE,
  MIN_SPECIES_SCALE,
  sanitizeSpeciesProfile,
} from '../api/_lib/defaults.js';
import { buildSinglePetPreviewPrompt, validateAndNormalizePreviewPayload } from '../api/_lib/previewPet.js';
import {
  MAX_ISLAND_CELL_MULTIPLIER,
  MIN_VALID_SPRITE_PIXELS,
  NEUTRAL_ANCHOR_BG,
  TARGET_BOTTOM_Y,
  TARGET_FRAME_HEIGHT,
  TARGET_FRAME_WIDTH,
  applyAntiHaloAndCleanAlpha,
  decodeImageRgba,
  detectCellBackground,
  ensureNeutralAnchorJpeg,
  extractOpaqueBoundingBox,
  findValleyGridSeams,
  isChromaGreen,
  isChromaMagenta,
  isInteriorChromaMagentaPocket,
  isProtectedWingPixel,
  removeChromaBackgroundAndPockets,
  removeGlobalSheetChroma,
  removeStraySpeckles,
  resolveSafePoseFallback,
  sliceAndProcessSpriteSheet,
} from '../api/_lib/spriteProcessor.js';
import {
  buildAnchoredSheetPrompt,
  buildGallopSheetPrompt,
  buildPrimarySheetPrompt,
  CHROMA_BG_HEX,
  FLYER_DIRECTION_LOCK_RULE,
  GALLOP_2X2_DIFFERENTIATION_RULE,
  getGallopSheetGrid,
  getPrimarySheetGrid,
  getSecondarySheetGrid,
  getTertiarySheetGrid,
  isWingedSpecies,
  MANDATORY_LEFT_TO_RIGHT_ANATOMY_RULE,
  MANDATORY_LEFT_TO_RIGHT_GALLOP_RULE,
  NEUTRAL_ANCHOR_HEX,
  QUADRUPED_ANCHOR_STYLE_ONLY_RULE,
  QUADRUPED_ANTI_POSE_BLEED_RULE,
  QUADRUPED_GALLOP_ANTI_SUPERMAN_RULE,
  QUADRUPED_HIND_LEG_PROHIBITION,
  QUADRUPED_STANDING_WALK_RULE,
  SINGLE_PET_PER_CELL_RULE,
  STRICT_DIRECTION_LOCK_RULE,
  WINGED_SPECIES_MANDATORY_RULE,
} from '../api/_lib/spritePrompts.js';
import { hasExplicitCustomActionRequest } from '../api/_lib/handlers/pipelineAnalyze.js';

function makeRgbaSheet(
  width: number,
  height: number,
  bg: [number, number, number]
): { width: number; height: number; data: Uint8Array } {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const idx = i << 2;
    data[idx] = bg[0];
    data[idx + 1] = bg[1];
    data[idx + 2] = bg[2];
    data[idx + 3] = 255;
  }
  return { width, height, data };
}

function paintRect(
  img: { width: number; height: number; data: Uint8Array },
  x0: number,
  y0: number,
  w: number,
  h: number,
  rgb: [number, number, number]
) {
  for (let y = y0; y < y0 + h; y++) {
    if (y < 0 || y >= img.height) continue;
    for (let x = x0; x < x0 + w; x++) {
      if (x < 0 || x >= img.width) continue;
      const idx = (y * img.width + x) << 2;
      img.data[idx] = rgb[0];
      img.data[idx + 1] = rgb[1];
      img.data[idx + 2] = rgb[2];
      img.data[idx + 3] = 255;
    }
  }
}

function toPngBuffer(img: { width: number; height: number; data: Uint8Array }): Buffer {
  const png = new PNG({ width: img.width, height: img.height });
  png.data = Buffer.from(img.data);
  return PNG.sync.write(png);
}

test('16-bit HD frame resolution targets 268x198px with bottomY=196 (canvasHeight - 2, never downscaled to 32/48/64px)', () => {
  assert.equal(TARGET_FRAME_WIDTH, 268);
  assert.equal(TARGET_FRAME_HEIGHT, 198);
  assert.equal(TARGET_BOTTOM_Y, 196);
  assert.equal(TARGET_BOTTOM_Y, TARGET_FRAME_HEIGHT - 2);
  assert.equal(MAX_ISLAND_CELL_MULTIPLIER, 1.45);
  assert.equal(MIN_VALID_SPRITE_PIXELS, 22);
  assert.equal(CHROMA_BG_HEX, '#FF00FF');
  assert.equal(NEUTRAL_ANCHOR_HEX, '#E6E6E6');
  assert.deepEqual(NEUTRAL_ANCHOR_BG, { r: 230, g: 230, b: 230 });
});

test('pure magenta (#FF00FF) sheet cropper strips chroma cleanly while preserving dark fur, pastel pink nose, and crisp white/sky-blue outlined bee wings', () => {
  // Verify strict magenta predicates never classify dark fur, pastel pink, white, or sky-blue as background
  assert.equal(isChromaMagenta(255, 0, 255), true);
  assert.equal(isChromaMagenta(235, 140, 155), false, 'pastel pink nose must NOT be classified as chroma magenta');
  assert.equal(isChromaMagenta(45, 35, 30), false, 'dark brown/black fur must NOT be classified as chroma magenta');
  assert.equal(isChromaMagenta(250, 250, 255), false, 'crisp white wing must NOT be classified as chroma magenta');
  assert.equal(isChromaMagenta(170, 220, 248), false, 'pale sky-blue wing shading must NOT be classified as chroma magenta');
  assert.equal(isInteriorChromaMagentaPocket(250, 5, 250), true);
  assert.equal(isInteriorChromaMagentaPocket(230, 150, 165), false);

  // Build a 2x1 magenta-keyed sheet with a bee sprite featuring dark 1px outline, yellow/black body,
  // pastel pink cheek, and crisp white + pale sky-blue opaque outlined wings!
  const sheet = makeRgbaSheet(600, 300, [255, 0, 255]);
  for (const xBase of [60, 350]) {
    // Opaque white & sky-blue wing enclosed in crisp 1px dark outline attached above back
    paintRect(sheet, xBase + 35, 45, 52, 42, [28, 24, 24]); // wing 1px dark outline
    paintRect(sheet, xBase + 37, 47, 48, 38, [248, 250, 255]); // crisp white wing
    paintRect(sheet, xBase + 37, 68, 48, 17, [175, 222, 248]); // pale sky-blue wing shading

    // Bee body enclosed in crisp 1px dark outline
    paintRect(sheet, xBase + 15, 85, 110, 95, [28, 24, 24]);
    paintRect(sheet, xBase + 18, 88, 104, 89, [245, 200, 45]); // golden yellow body
    paintRect(sheet, xBase + 45, 88, 18, 89, [42, 34, 30]); // dark brown/black stripe
    paintRect(sheet, xBase + 80, 88, 18, 89, [42, 34, 30]); // second dark stripe
    paintRect(sheet, xBase + 24, 125, 16, 12, [238, 148, 162]); // pastel pink cheek/nose
  }

  const processed = sliceAndProcessSpriteSheet({
    imageBuffer: toPngBuffer(sheet),
    poseNames: ['idle1', 'idle2'],
    cols: 2,
    rows: 1,
    sheet: 'primary',
    locomotionType: 'flyer',
    generateNeutralAnchor: true,
  });

  assert.equal(processed.sprites.length, 2);
  assert.equal(processed.metrics.detectedBgHex, '#FF00FF');
  assert.equal(processed.metrics.frameWidth, 268);
  assert.equal(processed.metrics.frameHeight, 198);

  const decoded = decodeImageRgba(
    Buffer.from(processed.sprites[0].dataUrl.replace('data:image/png;base64,', ''), 'base64')
  );
  assert.equal(decoded.width, 268);
  assert.equal(decoded.height, 198);

  // Corner must be 100% transparent RGBA(0,0,0,0)
  assert.deepEqual(Array.from(decoded.data.slice(0, 4)), [0, 0, 0, 0]);

  let whiteWingPixels = 0;
  let skyBlueWingPixels = 0;
  let pinkCheekPixels = 0;
  let darkStripePixels = 0;
  let magentaLeakPixels = 0;

  for (let i = 0; i < decoded.width * decoded.height; i++) {
    const idx = i << 2;
    const a = decoded.data[idx + 3];
    if (a === 0) continue;
    const r = decoded.data[idx];
    const g = decoded.data[idx + 1];
    const b = decoded.data[idx + 2];

    if (isChromaMagenta(r, g, b)) magentaLeakPixels++;
    if (r >= 240 && g >= 242 && b >= 248) whiteWingPixels++;
    if (r >= 165 && r <= 190 && g >= 210 && g <= 235 && b >= 240) skyBlueWingPixels++;
    if (r >= 225 && g >= 135 && g <= 165 && b >= 150 && b <= 178) pinkCheekPixels++;
    if (r >= 34 && r <= 52 && g >= 26 && g <= 44 && b >= 22 && b <= 40) darkStripePixels++;
  }

  assert.equal(magentaLeakPixels, 0, 'Zero #FF00FF pixels may survive in cropped sprite');
  assert.ok(whiteWingPixels > 100, `Crisp white wing must stay intact (got ${whiteWingPixels}px)`);
  assert.ok(skyBlueWingPixels > 60, `Pale sky-blue wing shading must stay intact (got ${skyBlueWingPixels}px)`);
  assert.ok(pinkCheekPixels > 40, `Pastel pink cheek/nose must stay intact (got ${pinkCheekPixels}px)`);
  assert.ok(darkStripePixels > 200, `Dark brown/black fur stripes must stay intact (got ${darkStripePixels}px)`);

  // Neutral anchor generated from magenta Sheet 1 must have #E6E6E6 background and ZERO magenta
  assert.ok(processed.neutralAnchor);
  const anchorImg = decodeImageRgba(Buffer.from(processed.neutralAnchor.base64, 'base64'));
  assert.ok(Math.abs(anchorImg.data[0] - 230) <= 6);
  assert.ok(Math.abs(anchorImg.data[1] - 230) <= 6);
  assert.ok(Math.abs(anchorImg.data[2] - 230) <= 6);
});

test('server-side ensureNeutralAnchorJpeg strips raw #00FF00 and #FF00FF backgrounds onto solid #E6E6E6 and passes neutral anchors untouched', () => {
  // 1. Raw #FF00FF magenta anchor -> must be sanitized to #E6E6E6
  const magentaSheet = makeRgbaSheet(200, 150, [255, 0, 255]);
  paintRect(magentaSheet, 60, 40, 80, 70, [190, 145, 95]);
  const magentaB64 = toPngBuffer(magentaSheet).toString('base64');

  const sanitizedMagenta = ensureNeutralAnchorJpeg(magentaB64, 'image/png');
  assert.equal(sanitizedMagenta.sanitized, true);
  assert.equal(sanitizedMagenta.detectedMode, 'magenta');
  assert.equal(sanitizedMagenta.mimeType, 'image/jpeg');
  const decodedMag = decodeImageRgba(Buffer.from(sanitizedMagenta.base64, 'base64'));
  assert.ok(Math.abs(decodedMag.data[0] - 230) <= 6);
  assert.ok(Math.abs(decodedMag.data[1] - 230) <= 6);
  assert.ok(Math.abs(decodedMag.data[2] - 230) <= 6);

  // 2. Raw #00FF00 green anchor -> must be sanitized to #E6E6E6
  const greenSheet = makeRgbaSheet(200, 150, [0, 255, 0]);
  paintRect(greenSheet, 60, 40, 80, 70, [180, 180, 180]);
  const greenB64 = toPngBuffer(greenSheet).toString('base64');

  const sanitizedGreen = ensureNeutralAnchorJpeg(greenB64, 'image/png');
  assert.equal(sanitizedGreen.sanitized, true);
  assert.equal(sanitizedGreen.detectedMode, 'green');
  const decodedGrn = decodeImageRgba(Buffer.from(sanitizedGreen.base64, 'base64'));
  assert.ok(Math.abs(decodedGrn.data[0] - 230) <= 6);
  assert.ok(Math.abs(decodedGrn.data[1] - 230) <= 6);
  assert.ok(Math.abs(decodedGrn.data[2] - 230) <= 6);

  // 3. Already neutral #E6E6E6 anchor -> must pass straight through untouched
  const neutralPass = ensureNeutralAnchorJpeg(sanitizedMagenta.base64, 'image/jpeg');
  assert.equal(neutralPass.sanitized, false);
  assert.equal(neutralPass.base64, sanitizedMagenta.base64);
});

test('winged insects (Abelha, Joaninha, Borboleta) & birds inject mandatory opaque wing rule across Sheet 1/2/3 + Live Preview and insect profiles avoid bird beaks', () => {
  const beeProfile = buildDefaultSpeciesProfile('outro', 'Abelha');
  assert.equal(beeProfile.locomotionType, 'flyer');
  assert.ok(beeProfile.anatomySummary.includes('NO bird beak'));
  assert.ok(beeProfile.sounds.happy.includes('BZZ'));

  assert.equal(isWingedSpecies({ animalType: 'outro', customAnimalLabel: 'Abelha' }), true);
  assert.equal(isWingedSpecies({ animalType: 'outro', customAnimalLabel: 'Joaninha' }), true);
  assert.equal(isWingedSpecies({ animalType: 'passaro', customAnimalLabel: 'Calopsita' }), true);
  assert.equal(isWingedSpecies({ animalType: 'cachorro', customAnimalLabel: 'Golden Retriever' }), false);

  const beePet = {
    name: 'Mel',
    animalType: 'outro' as const,
    customAnimalLabel: 'Abelha',
    personality: 'eletrico' as const,
    accessories: [],
  };

  const p1 = buildPrimarySheetPrompt({
    pet: beePet,
    characterSheet: 'Abelha listrada amarela e preta fofa.',
    palette: DEFAULT_PALETTES.passaro,
    speciesProfile: beeProfile,
  });
  const p2 = buildAnchoredSheetPrompt({
    pet: beePet,
    characterSheet: 'Abelha listrada amarela e preta fofa.',
    palette: DEFAULT_PALETTES.passaro,
    grid: getSecondarySheetGrid('eletrico', beeProfile),
    speciesProfile: beeProfile,
  });
  const p3 = buildAnchoredSheetPrompt({
    pet: beePet,
    characterSheet: 'Abelha listrada amarela e preta fofa.',
    palette: DEFAULT_PALETTES.passaro,
    grid: getTertiarySheetGrid('eletrico', [], beeProfile),
    speciesProfile: beeProfile,
  });

  const dummyPng = toPngBuffer(makeRgbaSheet(32, 32, [240, 200, 40]));
  const previewReq = validateAndNormalizePreviewPayload({
    petName: 'Mel',
    animalType: 'outro',
    customAnimalLabel: 'Abelha',
    personality: 'eletrico',
    photos: [{ mimeType: 'image/png', base64: dummyPng.toString('base64') }],
  });
  assert.equal(previewReq.ok, true);
  const previewPrompt = buildSinglePetPreviewPrompt(previewReq.data);

  for (const prompt of [p1, p2, p3, previewPrompt]) {
    assert.ok(
      prompt.includes(WINGED_SPECIES_MANDATORY_RULE),
      'Winged species prompt must include exact opaque wing pixel-art rule'
    );
    assert.ok(
      prompt.includes(
        'High-detail 16-bit / 32-bit modern pixel art sprite sheet (SNES/GBA anime-cute style), crisp 1px dark closed outline around the entire silhouette, rich 3-to-4 tone cel shading'
      )
    );
    assert.ok(
      prompt.includes(
        'NOT chunky 8-bit Atari blocks, NO blurry anti-aliasing, NO semi-transparent feathers/wings, NO drop shadows, NO ground lines, NO glass frames/rectangles around poses, NO checkerboard background, NO text or labels'
      )
    );
  }

  // Flyer Sheet 2 run1..4 must be explicit 4-beat flight cycle
  const beeGrid2 = getSecondarySheetGrid('eletrico', beeProfile);
  assert.ok(beeGrid2.poses[0].promptHint.includes('upstroke'));
  assert.ok(beeGrid2.poses[1].promptHint.includes('mid-downstroke'));
  assert.ok(beeGrid2.poses[2].promptHint.includes('downstroke'));
  assert.ok(beeGrid2.poses[3].promptHint.includes('mid-upstroke'));

  // Non-winged dog must NOT get winged rule, and MUST get 4-paw walk + grounded 4-phase gallop
  const dogProfile = buildDefaultSpeciesProfile('cachorro');
  const dogGrid1 = getPrimarySheetGrid(dogProfile);
  const dogP1 = buildPrimarySheetPrompt({
    pet: { name: 'Thor', animalType: 'cachorro', personality: 'carinhoso', accessories: [] },
    characterSheet: 'Golden retriever caramelo.',
    palette: DEFAULT_PALETTES.cachorro,
    speciesProfile: dogProfile,
  });
  assert.equal(dogP1.includes(WINGED_SPECIES_MANDATORY_RULE), false);
  assert.ok(dogGrid1.poses.length <= 12);
  assert.ok(dogP1.includes('NEVER freeze the back legs, NEVER draw a sitting or standing-still pose in walk1..walk4'));
  assert.ok(extractOpaqueBoundingBox(new Uint8Array(16), 2, 2) === null);
});

test('Rule 1 & 2: Valley projection finds shifted empty seams without decapitating sprites, and chroma-key strictly protects dark charcoal fur & white/sky-blue wings', () => {
  // Rule 2 strict checks:
  assert.equal(isProtectedWingPixel(255, 255, 255), true); // white wing
  assert.equal(isProtectedWingPixel(215, 218, 222), true); // light gray wing
  assert.equal(isProtectedWingPixel(168, 218, 248), true); // pale sky-blue wing (B > G)
  assert.equal(isProtectedWingPixel(50, 53, 51), true); // dark wolf/dog fur where G is +2..+3 over R/B
  assert.equal(isChromaGreen(50, 53, 51), false);
  assert.equal(isChromaGreen(90, 128, 92), false); // low spread < 45
  assert.equal(isChromaGreen(10, 220, 15), true); // vivid chroma green
  assert.equal(isChromaMagenta(255, 0, 255), true); // vivid chroma magenta
  assert.equal(isChromaMagenta(135, 40, 135), true); // R>120, B>120, min(R,B)-G=95>45
  assert.equal(isChromaMagenta(115, 20, 115), false); // R<=120
  assert.equal(isChromaMagenta(168, 218, 248), false); // sky-blue wing protected

  // Rule 1 valley projection: Sprite 1 leans across rigid x=200 (x=140..230), Sprite 2 at x=255..345
  const sheet = makeRgbaSheet(400, 200, [255, 0, 255]);
  paintRect(sheet, 140, 40, 90, 110, [62, 65, 63]); // dark wolf fur leaning past x=200
  paintRect(sheet, 255, 40, 90, 110, [195, 145, 90]);
  const bg = detectCellBackground(sheet);
  const { fgMask } = removeGlobalSheetChroma(sheet, bg, false);
  const seams = findValleyGridSeams(fgMask, 400, 200, 2, 1);
  assert.equal(seams.xSeams.length, 3);
  assert.ok(
    seams.xSeams[1] >= 230 && seams.xSeams[1] <= 255,
    `Valley seam must bend into empty gap [230..255], got ${seams.xSeams[1]}`
  );
});

test('Rule 3, 4 & 5: Interior pockets preserve white eyes/wings & dark shading, removeStraySpeckles keeps detached >=22px wings while stripping <22px dust & neighbor edge intrusions, and anti-halo preserves un-outlined white wings', () => {
  // Rule 3: Dark charcoal wolf belly + white eye pocket + vivid magenta leg-gap pocket
  const cell = makeRgbaSheet(100, 100, [255, 0, 255]);
  paintRect(cell, 15, 15, 70, 70, [24, 22, 22]); // dark 1px outline
  paintRect(cell, 17, 17, 66, 66, [52, 55, 53]); // dark wolf body shading
  paintRect(cell, 25, 25, 12, 12, [250, 252, 255]); // white eye/wing interior
  paintRect(cell, 55, 55, 12, 12, [255, 0, 255]); // vivid interior magenta pocket between legs
  const bg = detectCellBackground(cell);
  const noPockets = removeChromaBackgroundAndPockets(cell, bg, false);
  assert.equal(noPockets[((60 * 100 + 60) << 2) + 3], 0, 'Interior vivid magenta leg gap must become transparent');
  assert.equal(noPockets[((30 * 100 + 30) << 2) + 3], 255, 'Interior white eye/wing must stay opaque');
  assert.equal(noPockets[((45 * 100 + 45) << 2) + 3], 255, 'Dark charcoal shading must stay opaque');

  // Rule 4: Detached bee wing (36px >= 22px) + happy sparkle (25px >= 22px) MUST survive,
  // while tiny 12px dust speck (< 22px) and disconnected neighbor fragment touching cell edge MUST be removed
  const crop = new Uint8Array(120 * 120 * 4);
  const paintOpaque = (x0: number, y0: number, w: number, h: number, rgb: [number, number, number]) => {
    for (let y = y0; y < y0 + h; y++) {
      for (let x = x0; x < x0 + w; x++) {
        const idx = (y * 120 + x) << 2;
        crop[idx] = rgb[0];
        crop[idx + 1] = rgb[1];
        crop[idx + 2] = rgb[2];
        crop[idx + 3] = 255;
      }
    }
  };
  paintOpaque(35, 45, 50, 45, [245, 200, 40]); // main bee body (2250px)
  paintOpaque(48, 35, 9, 4, [248, 250, 255]); // detached bee wing 36px (>= 22px), 6px gap above body
  paintOpaque(89, 36, 5, 5, [255, 235, 110]); // happy1 sparkle 25px (>= 22px) near silhouette
  paintOpaque(18, 20, 3, 4, [180, 120, 80]); // tiny 12px dust speck (< 22px)
  paintOpaque(0, 50, 8, 8, [200, 80, 80]); // neighbor-sprite intrusion touching left edge x=0 far from main body

  const cleaned = removeStraySpeckles(crop, 120, 120);
  assert.equal(cleaned[((37 * 120 + 52) << 2) + 3], 255, 'Detached 36px wing must be preserved');
  assert.equal(cleaned[((38 * 120 + 91) << 2) + 3], 255, '25px happy1 sparkle must be preserved');
  assert.equal(cleaned[((21 * 120 + 19) << 2) + 3], 0, 'Tiny 12px dust speck must be removed');
  assert.equal(cleaned[((54 * 120 + 3) << 2) + 3], 0, 'Disconnected neighbor edge fragment must be removed');

  // Rule 5: Un-outlined pure white wing & sky-blue wing touching transparency must NOT be bitten by anti-halo,
  // while magenta fringe IS stripped and all alpha===0 pixels have RGB(0,0,0)
  const wingTest = makeRgbaSheet(60, 60, [255, 0, 255]);
  paintRect(wingTest, 16, 16, 20, 20, [252, 252, 255]); // pure white wing directly touching #FF00FF
  paintRect(wingTest, 36, 16, 10, 20, [172, 222, 248]); // pale sky-blue wing directly touching #FF00FF
  paintRect(wingTest, 15, 20, 1, 10, [235, 180, 238]); // 1px magenta JPEG halo fringe
  const wingBg = detectCellBackground(wingTest);
  const wingNoBg = removeChromaBackgroundAndPockets(wingTest, wingBg, false);
  const wingAntiHalo = applyAntiHaloAndCleanAlpha(wingNoBg, 60, 60, wingBg);

  assert.equal(wingAntiHalo[((24 * 60 + 15) << 2) + 3], 0, '1px magenta fringe must be stripped');
  assert.equal(wingAntiHalo[((24 * 60 + 16) << 2) + 3], 255, 'Pure white wing edge must NOT be bitten');
  assert.equal(wingAntiHalo[((24 * 60 + 45) << 2) + 3], 255, 'Pale sky-blue wing edge must NOT be bitten');
  for (let i = 0; i < 60 * 60; i++) {
    const idx = i << 2;
    if (wingAntiHalo[idx + 3] === 0) {
      assert.equal(wingAntiHalo[idx], 0);
      assert.equal(wingAntiHalo[idx + 1], 0);
      assert.equal(wingAntiHalo[idx + 2], 0);
    }
  }
});

test('Rule 6: Anti-corruption fallback maps missing walk/run/sleep2 ONLY within same family (never idle1/sit) and geometrically centers flyer run/fly/grab/fall poses', () => {
  // Pure resolver tests
  assert.equal(resolveSafePoseFallback('walk4', ['idle1', 'sit_front', 'walk1', 'walk2', 'walk3']), 'walk3');
  assert.equal(resolveSafePoseFallback('walk1', ['idle1', 'sit_front']), null, 'walk must NEVER fallback to idle1/sit_front');
  assert.equal(resolveSafePoseFallback('run3', ['idle1', 'run1', 'run2']), 'run2');
  assert.equal(resolveSafePoseFallback('run2', ['idle1', 'sit_front', 'walk1', 'walk2']), 'walk2');
  assert.equal(resolveSafePoseFallback('run1', ['idle1', 'sit_front']), null, 'run must NEVER fallback to idle/sit');
  assert.equal(resolveSafePoseFallback('sleep2', ['idle1', 'sleep1']), 'sleep1');
  assert.equal(resolveSafePoseFallback('sleep2', ['idle1']), null, 'sleep2 must NEVER fallback to idle1');
  assert.equal(resolveSafePoseFallback('jump', ['idle1', 'walk1']), null);

  // End-to-end: Sheet with idle1 (blue), walk1 (red), walk2 (orange), walk3 (yellow), and MISSING walk4 ->
  // walk4 must fall back to walk3 (yellow), NEVER idle1 (blue)!
  const walkSheet = makeRgbaSheet(600, 400, [255, 0, 255]);
  const paintBox = (x: number, y: number, rgb: [number, number, number]) => {
    paintRect(walkSheet, x, y, 100, 100, [24, 22, 22]);
    paintRect(walkSheet, x + 3, y + 3, 94, 94, rgb);
  };
  paintBox(50, 50, [40, 100, 230]); // idle1 (blue)
  paintBox(250, 50, [220, 50, 50]); // walk1 (red)
  paintBox(450, 50, [235, 130, 40]); // walk2 (orange)
  paintBox(50, 250, [240, 210, 40]); // walk3 (yellow)
  // walk4 at (250, 250) deliberately empty!
  paintBox(450, 250, [140, 80, 200]); // happy1 (purple)

  const resWalk = sliceAndProcessSpriteSheet({
    imageBuffer: toPngBuffer(walkSheet),
    poseNames: ['idle1', 'walk1', 'walk2', 'walk3', 'walk4', 'happy1'],
    cols: 3,
    rows: 2,
    sheet: 'primary',
    locomotionType: 'quadruped',
  });
  const walk4 = resWalk.sprites.find((s) => s.name === 'walk4');
  const walk3 = resWalk.sprites.find((s) => s.name === 'walk3');
  const idle1 = resWalk.sprites.find((s) => s.name === 'idle1');
  assert.ok(walk4 && walk3 && idle1);
  assert.equal(walk4.dataUrl, walk3.dataUrl, 'Missing walk4 must fall back to walk3, NEVER idle1');
  assert.notEqual(walk4.dataUrl, idle1.dataUrl);

  // Flyer run1..run2 & grab must be geometrically centered in 268x198 canvas (never clipped at top or pinned to floor)
  const beeSheet = makeRgbaSheet(600, 260, [255, 0, 255]);
  paintRect(beeSheet, 40, 60, 110, 110, [24, 22, 22]);
  paintRect(beeSheet, 43, 63, 104, 104, [245, 200, 45]);
  paintRect(beeSheet, 245, 60, 110, 110, [24, 22, 22]);
  paintRect(beeSheet, 248, 63, 104, 104, [245, 200, 45]);
  paintRect(beeSheet, 450, 60, 110, 110, [24, 22, 22]);
  paintRect(beeSheet, 453, 63, 104, 104, [245, 200, 45]);

  const beeRes = sliceAndProcessSpriteSheet({
    imageBuffer: toPngBuffer(beeSheet),
    poseNames: ['run1', 'fly1', 'grab'],
    cols: 3,
    rows: 1,
    sheet: 'secondary',
    alignmentMode: 'center_base',
    locomotionType: 'flyer',
  });
  for (const sp of beeRes.sprites) {
    const dec = decodeImageRgba(
      Buffer.from(sp.dataUrl.replace('data:image/png;base64,', ''), 'base64')
    );
    const box = extractOpaqueBoundingBox(dec.data, TARGET_FRAME_WIDTH, TARGET_FRAME_HEIGHT)!;
    const cy = (box.minY + box.maxY) / 2;
    assert.ok(
      Math.abs(cy - TARGET_FRAME_HEIGHT / 2) <= 4,
      `Flyer ${sp.name} must be geometrically centered near ${TARGET_FRAME_HEIGHT / 2}, got ${cy}`
    );
    assert.ok(box.minY >= 4, `Flyer ${sp.name} top wings must never clip (minY=${box.minY})`);
  }
});

test('Surgical Prompt Rules 1 & 2: STRICT DIRECTION LOCK at top of Sheet 1 & 2, flyer right-facing flight lock, and exaggerated 4-paw quadruped walk biomechanics', () => {
  // 1. Quadruped (cat & dog) Sheet 1 & Sheet 2
  const catProfile = buildDefaultSpeciesProfile('gato', 'Gato Laranja');
  const catPet = { name: 'Mostarda', animalType: 'gato' as const, personality: 'eletrico' as const, accessories: [] };
  const catP1 = buildPrimarySheetPrompt({
    pet: catPet,
    characterSheet: 'Gato tigrado laranja e branco.',
    palette: DEFAULT_PALETTES.gato,
    speciesProfile: catProfile,
  });
  const catP2 = buildAnchoredSheetPrompt({
    pet: catPet,
    characterSheet: 'Gato tigrado laranja e branco.',
    palette: DEFAULT_PALETTES.gato,
    grid: getSecondarySheetGrid('eletrico', catProfile),
    speciesProfile: catProfile,
  });

  // STRICT DIRECTION LOCK must appear right near the top of Sheet 1 & Sheet 2
  const lockIdx1 = catP1.indexOf(STRICT_DIRECTION_LOCK_RULE);
  const lockIdx2 = catP2.indexOf(STRICT_DIRECTION_LOCK_RULE);
  assert.ok(lockIdx1 > 0 && lockIdx1 < 350, `STRICT_DIRECTION_LOCK_RULE must appear near top of Sheet 1 (idx=${lockIdx1})`);
  assert.ok(lockIdx2 > 0 && lockIdx2 < 450, `STRICT_DIRECTION_LOCK_RULE must appear near top of Sheet 2 (idx=${lockIdx2})`);

  // Exaggerated 4-paw standing horizontal walk biomechanics & hind-leg prohibition in Sheet 1
  assert.ok(catP1.includes('FULL STANDING wide stride A'));
  assert.ok(catP1.includes('FULL STANDING passing A'));
  assert.ok(catP1.includes('FULL STANDING wide stride B'));
  assert.ok(catP1.includes('FULL STANDING passing B'));
  assert.ok(catP1.includes('Clear empty background gap (daylight) under belly'));
  assert.ok(catP1.includes(QUADRUPED_HIND_LEG_PROHIBITION));

  // Every walk1..4 (Sheet 1) and run1..4 (dedicated 2x2 gallop sheet) pose must specify STRICT 90-DEGREE SIDE PROFILE FACING RIGHT
  const catWalkPoses = getPrimarySheetGrid(catProfile).poses.filter((p) => p.name.startsWith('walk'));
  const catRunPoses = getGallopSheetGrid(catProfile).poses.filter((p) => p.name.startsWith('run'));
  assert.equal(catWalkPoses.length, 4);
  assert.equal(catRunPoses.length, 4);
  for (const p of [...catWalkPoses, ...catRunPoses]) {
    assert.ok(p.promptHint.includes('STRICT 90-DEGREE SIDE PROFILE FACING RIGHT'), `${p.name} missing strict right-facing lock`);
  }

  // 2. Winged insect (Abelha) & Bird (Calopsita) Sheet 1 & Sheet 2
  for (const [animalType, customLabel] of [
    ['outro', 'Abelha'],
    ['outro', 'Joaninha'],
    ['outro', 'Borboleta'],
    ['passaro', 'Calopsita'],
  ] as const) {
    const profile = buildDefaultSpeciesProfile(animalType, customLabel);
    const pet = { name: customLabel, animalType, customAnimalLabel: customLabel, personality: 'eletrico' as const, accessories: [] };
    const p1 = buildPrimarySheetPrompt({ pet, characterSheet: customLabel, palette: DEFAULT_PALETTES.passaro, speciesProfile: profile });
    const p2 = buildAnchoredSheetPrompt({
      pet,
      characterSheet: customLabel,
      palette: DEFAULT_PALETTES.passaro,
      grid: getSecondarySheetGrid('eletrico', profile),
      speciesProfile: profile,
    });
    assert.ok(p1.includes(STRICT_DIRECTION_LOCK_RULE), `${customLabel} Sheet 1 missing STRICT_DIRECTION_LOCK_RULE`);
    assert.ok(p1.includes(FLYER_DIRECTION_LOCK_RULE), `${customLabel} Sheet 1 missing FLYER_DIRECTION_LOCK_RULE`);
    assert.ok(p2.includes(STRICT_DIRECTION_LOCK_RULE), `${customLabel} Sheet 2 missing STRICT_DIRECTION_LOCK_RULE`);
    assert.ok(p2.includes(FLYER_DIRECTION_LOCK_RULE), `${customLabel} Sheet 2 missing FLYER_DIRECTION_LOCK_RULE`);

    const flyerRuns = getSecondarySheetGrid('eletrico', profile).poses.filter((p) => p.name.startsWith('run'));
    for (const r of flyerRuns) {
      assert.ok(r.promptHint.includes('head on the right, stinger/tail on the left'), `${customLabel} ${r.name} missing head/tail orientation lock`);
      assert.ok(r.promptHint.includes('subtle 2px body bob'), `${customLabel} ${r.name} missing 2px body bob`);
    }
  }
});

test('Surgical Prompt Rule 3: Multimodal analysis speciesScale covers all 4 size tiers, clamps strictly to [0.42, 1.15], and leaves PNG HD resolution untouched', () => {
  assert.equal(MIN_SPECIES_SCALE, 0.42);
  assert.equal(MAX_SPECIES_SCALE, 1.15);

  // Small insects -> 0.45
  for (const label of ['Abelha', 'Joaninha', 'Borboleta', 'Besouro', 'Libélula', 'Formiga']) {
    assert.equal(inferDefaultSpeciesScale('outro', label), 0.45, `${label} should infer 0.45`);
    assert.equal(buildDefaultSpeciesProfile('outro', label).speciesScale, 0.45);
  }

  // Very small animals -> 0.68
  assert.equal(inferDefaultSpeciesScale('hamster'), 0.68);
  assert.equal(inferDefaultSpeciesScale('peixe', 'Peixe Betta'), 0.68);
  assert.equal(inferDefaultSpeciesScale('passaro', 'Calopsita pequena'), 0.68);
  assert.equal(inferDefaultSpeciesScale('passaro', 'Periquito'), 0.68);
  assert.equal(inferDefaultSpeciesScale('outro', 'Sapinho'), 0.68);
  assert.equal(inferDefaultSpeciesScale('reptil', 'Tartaruguinha'), 0.68);

  // Medium animals -> 0.95..1.00
  const catScale = inferDefaultSpeciesScale('gato');
  const rabbitScale = inferDefaultSpeciesScale('coelho');
  const medDogScale = inferDefaultSpeciesScale('cachorro', 'Vira-lata', 'medio');
  const owlScale = inferDefaultSpeciesScale('passaro', 'Coruja');
  const parrotScale = inferDefaultSpeciesScale('passaro', 'Papagaio');
  for (const [name, s] of [
    ['gato', catScale],
    ['coelho', rabbitScale],
    ['cão médio', medDogScale],
    ['coruja', owlScale],
    ['papagaio', parrotScale],
  ] as const) {
    assert.ok(s >= 0.95 && s <= 1.0, `${name} scale should be 0.95..1.00, got ${s}`);
  }

  // Large animals -> 1.10
  assert.equal(inferDefaultSpeciesScale('cachorro', 'Cão grande', 'grande'), 1.1);
  assert.equal(inferDefaultSpeciesScale('outro', 'Lobo'), 1.1);
  assert.equal(inferDefaultSpeciesScale('outro', 'Capivara'), 1.1);
  assert.equal(inferDefaultSpeciesScale('outro', 'Cavalo'), 1.1);
  assert.equal(inferDefaultSpeciesScale('outro', 'Dragão'), 1.1);

  // Strict clamping [0.42, 1.15] in clampSpeciesScale & sanitizeSpeciesProfile
  assert.equal(clampSpeciesScale(0.1, 1.0), 0.42);
  assert.equal(clampSpeciesScale(2.5, 1.0), 1.15);
  assert.equal(clampSpeciesScale('bad', 0.45), 0.45);
  assert.equal(sanitizeSpeciesProfile({ speciesScale: 0.2 }, 'outro', 'Abelha').speciesScale, 0.42);
  assert.equal(sanitizeSpeciesProfile({ speciesScale: 1.9 }, 'cachorro', 'Golden').speciesScale, 1.15);
  assert.equal(sanitizeSpeciesProfile(undefined, 'outro', 'Abelha', undefined, 0.48).speciesScale, 0.48);

  // Verify pipelineAnalyze.ts prompt, schema & response JSON include speciesScale
  const analyzeSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'api/_lib/handlers/pipelineAnalyze.ts'),
    'utf8'
  );
  assert.ok(analyzeSrc.includes('"speciesScale"'), 'pipelineAnalyze prompt must instruct speciesScale');
  assert.ok(analyzeSrc.includes('0.45') && analyzeSrc.includes('0.68') && analyzeSrc.includes('1.10'));
  assert.ok(analyzeSrc.includes('speciesScale: speciesProfile.speciesScale'), 'pipelineAnalyze JSON output must expose speciesScale');

  // PNG HD target dimensions remain untouched (never reduced by speciesScale)
  assert.equal(TARGET_FRAME_WIDTH, 268);
  assert.equal(TARGET_FRAME_HEIGHT, 198);
});

test('Surgical Quadruped Rules 1-5: anti-pose bleed, standing horizontal walk1..4, 4-silhouette gallop (zero Superman), anti-seated Sheet 2/3 anchoring, fixed sleep/crouch/action poses, and untouched flyers', () => {
  const quadrupedCases = [
    { name: 'Mimi', animalType: 'gato' as const, customAnimalLabel: 'Gato Siamês' },
    { name: 'Thor', animalType: 'cachorro' as const, customAnimalLabel: 'Cachorro SRD' },
    { name: 'Pipoca', animalType: 'coelho' as const, customAnimalLabel: 'Coelho' },
    { name: 'Capi', animalType: 'outro' as const, customAnimalLabel: 'Capivara' },
  ];

  for (const tc of quadrupedCases) {
    const profile = buildDefaultSpeciesProfile(tc.animalType, tc.customAnimalLabel);
    assert.ok(
      profile.locomotionType === 'quadruped' || profile.locomotionType === 'hopper',
      `${tc.customAnimalLabel} should resolve to quadruped or hopper`
    );

    const pet = {
      name: tc.name,
      animalType: tc.animalType,
      customAnimalLabel: tc.customAnimalLabel,
      personality: 'brabo' as const,
      accessories: [],
    };
    const palette = DEFAULT_PALETTES[tc.animalType] || DEFAULT_PALETTES.gato;

    const p1 = buildPrimarySheetPrompt({ pet, characterSheet: tc.customAnimalLabel, palette, speciesProfile: profile });
    const p2NoStand = buildAnchoredSheetPrompt({
      pet,
      characterSheet: tc.customAnimalLabel,
      palette,
      grid: getSecondarySheetGrid('brabo', profile),
      speciesProfile: profile,
      hasStandingAnchor: false,
    });
    const p2WithStand = buildAnchoredSheetPrompt({
      pet,
      characterSheet: tc.customAnimalLabel,
      palette,
      grid: getSecondarySheetGrid('brabo', profile),
      speciesProfile: profile,
      hasStandingAnchor: true,
    });
    const p3WithStand = buildAnchoredSheetPrompt({
      pet,
      characterSheet: tc.customAnimalLabel,
      palette,
      grid: getTertiarySheetGrid('brabo', [], profile),
      speciesProfile: profile,
      hasStandingAnchor: true,
    });

    // Rule 1: Anti-pose bleed at top of ALL 3 sheets receiving client photo
    assert.ok(p1.includes(QUADRUPED_ANTI_POSE_BLEED_RULE), `${tc.customAnimalLabel} Sheet 1 missing QUADRUPED_ANTI_POSE_BLEED_RULE`);
    assert.ok(p2WithStand.includes(QUADRUPED_ANTI_POSE_BLEED_RULE), `${tc.customAnimalLabel} Sheet 2 missing QUADRUPED_ANTI_POSE_BLEED_RULE`);
    assert.ok(p3WithStand.includes(QUADRUPED_ANTI_POSE_BLEED_RULE), `${tc.customAnimalLabel} Sheet 3 missing QUADRUPED_ANTI_POSE_BLEED_RULE`);
    assert.ok(p1.indexOf(QUADRUPED_ANTI_POSE_BLEED_RULE) < 950, `${tc.customAnimalLabel} Sheet 1 anti-pose bleed must appear near top`);
    assert.ok(p2WithStand.indexOf(QUADRUPED_ANTI_POSE_BLEED_RULE) < 1050, `${tc.customAnimalLabel} Sheet 2 anti-pose bleed must appear near top`);
    assert.ok(p3WithStand.indexOf(QUADRUPED_ANTI_POSE_BLEED_RULE) < 1050, `${tc.customAnimalLabel} Sheet 3 anti-pose bleed must appear near top`);

    // Rule 2: Standing horizontal walk1..4 with clear daylight gap under belly
    assert.ok(p1.includes(QUADRUPED_STANDING_WALK_RULE), `${tc.customAnimalLabel} Sheet 1 missing QUADRUPED_STANDING_WALK_RULE`);
    const walks = getPrimarySheetGrid(profile).poses.filter((p) => p.name.startsWith('walk'));
    assert.equal(walks.length, 4);
    for (const w of walks) {
      assert.ok(w.promptHint.includes('wider than tall, NEVER sitting'), `${w.name} must require standing horizontal profile`);
      assert.ok(w.promptHint.includes('gap') && w.promptHint.includes('belly'), `${w.name} must require clear gap under belly`);
    }

    // Rule 3: 4 distinct gallop silhouettes + anti-Superman (2x2 gallop sheet for quadruped, secondary for hopper)
    const secPoses = getSecondarySheetGrid('brabo', profile).poses;
    const byName = new Map(secPoses.map((p) => [p.name, p.promptHint]));
    if (profile.locomotionType === 'quadruped') {
      const gallopGrid = getGallopSheetGrid(profile);
      assert.equal(gallopGrid.cols, 2);
      assert.equal(gallopGrid.rows, 2);
      assert.equal(gallopGrid.poses.length, 4);
      const gallopPrompt = buildGallopSheetPrompt({
        pet,
        characterSheet: tc.customAnimalLabel,
        palette,
        grid: gallopGrid,
        speciesProfile: profile,
        hasStandingAnchor: true,
      });
      assert.ok(gallopPrompt.includes(QUADRUPED_GALLOP_ANTI_SUPERMAN_RULE), `${tc.customAnimalLabel} Gallop 2x2 missing QUADRUPED_GALLOP_ANTI_SUPERMAN_RULE`);
      assert.ok(gallopPrompt.includes(GALLOP_2X2_DIFFERENTIATION_RULE), `${tc.customAnimalLabel} Gallop 2x2 missing GALLOP_2X2_DIFFERENTIATION_RULE`);
      const gallopByName = new Map(gallopGrid.poses.map((p) => [p.name, p.promptHint]));
      assert.ok(gallopByName.get('run1')?.includes('DRIVE / PUSH-OFF') && gallopByName.get('run1')?.includes('Distinct silhouette #1'));
      assert.ok(gallopByName.get('run2')?.includes('FULL AIRBORNE LEAP') && gallopByName.get('run2')?.includes('Distinct silhouette #2'));
      assert.ok(gallopByName.get('run3')?.includes('FRONT CATCH / LANDING') && gallopByName.get('run3')?.includes('Distinct silhouette #3'));
      assert.ok(gallopByName.get('run4')?.includes('TIGHT COILED SPRING') && gallopByName.get('run4')?.includes('Distinct silhouette #4'));
      assert.ok(!byName.has('sprint'), `${tc.customAnimalLabel} must NOT generate a frozen sprint cell`);
      assert.ok(!byName.has('run1'), `${tc.customAnimalLabel} secondary sheet must NOT mix run1..4 with physics poses`);
    } else {
      assert.ok(p2WithStand.includes(QUADRUPED_GALLOP_ANTI_SUPERMAN_RULE), `${tc.customAnimalLabel} Sheet 2 missing QUADRUPED_GALLOP_ANTI_SUPERMAN_RULE`);
      assert.ok(byName.get('run1')?.includes('REAR PUSH-OFF') && byName.get('run1')?.includes('Distinct silhouette #1'));
      assert.ok(byName.get('run2')?.includes('ELEVATED STRIDE EXTENSION') && byName.get('run2')?.includes('Distinct silhouette #2'));
      assert.ok(byName.get('run3')?.includes('FRONT LANDING / CATCH') && byName.get('run3')?.includes('Distinct silhouette #3'));
      assert.ok(byName.get('run4')?.includes('COILED / GATHERED SPRING') && byName.get('run4')?.includes('Distinct silhouette #4'));
    }

    // Rule 4: Anti-seated Sheet 1 -> Sheet 2/3 anchoring + optional standing walk1 reference
    assert.ok(p2NoStand.includes(QUADRUPED_ANCHOR_STYLE_ONLY_RULE), `${tc.customAnimalLabel} Sheet 2 missing QUADRUPED_ANCHOR_STYLE_ONLY_RULE`);
    assert.ok(p3WithStand.includes(QUADRUPED_ANCHOR_STYLE_ONLY_RULE), `${tc.customAnimalLabel} Sheet 3 missing QUADRUPED_ANCHOR_STYLE_ONLY_RULE`);
    assert.ok(!p2NoStand.includes('STANDING FOUR-LEGGED REFERENCE (walk1)'), 'Should omit walk1 anchor text when hasStandingAnchor=false');
    assert.ok(p2WithStand.includes('STANDING FOUR-LEGGED REFERENCE (walk1)'), 'Should include walk1 anchor text when hasStandingAnchor=true');
    assert.ok(p3WithStand.includes('STANDING FOUR-LEGGED REFERENCE (walk1)'), 'Should include walk1 anchor text in Sheet 3 when hasStandingAnchor=true');

    // Rule 5: Fixed swapped/cloned poses — sleep1/sleep2, crouch, and all 4 personalities' Sheet 3 poses
    assert.ok(
      byName.get('sleep1')?.includes('COMPLETELY LYING DOWN / CURLED UP FLAT ON THE GROUND') &&
        byName.get('sleep1')?.includes('NEVER sitting upright awake')
    );
    assert.ok(
      byName.get('sleep2')?.includes('SAME COMPLETELY LYING DOWN / CURLED UP SLEEPING POSE') &&
        byName.get('sleep2')?.includes('NEVER sitting upright')
    );
    assert.ok(
      byName.get('crouch')?.includes('EYES WIDE OPEN') &&
        byName.get('crouch')?.includes('NEVER sleeping, NEVER eyes closed')
    );

    for (const pers of ['brabo', 'eletrico', 'dorminhoco', 'carinhoso'] as const) {
      const tPoses = getTertiarySheetGrid(pers, [], profile).poses;
      for (const actionName of ['hiss', 'bite', 'scratch_prep', 'scratch', 'flip', 'spin_jump']) {
        const pose = tPoses.find((p) => p.name === actionName);
        assert.ok(pose, `${tc.customAnimalLabel} (${pers}) missing ${actionName}`);
        assert.ok(
          pose.promptHint.includes('NEVER') && pose.promptHint.includes('DYNAMIC'),
          `${tc.customAnimalLabel} (${pers}) ${actionName} must be explicitly dynamic and forbid idle1 sitting clones`
        );
      }
    }
  }

  // Verify pipelineGenerateSheet.ts and App.tsx wire optional standingAnchorBase64 ONLY for quadruped/hopper Sheets 2 & 3
  const genSheetSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'api/_lib/handlers/pipelineGenerateSheet.ts'),
    'utf8'
  );
  assert.ok(genSheetSrc.includes('standingAnchorBase64'), 'pipelineGenerateSheet must accept optional standingAnchorBase64');
  assert.ok(genSheetSrc.includes('hasStandingAnchor'), 'pipelineGenerateSheet must forward hasStandingAnchor to buildAnchoredSheetPrompt');

  const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  assert.ok(appSrc.includes('standingAnchorBase64'), 'App.tsx orchestrator must forward cropped walk1 as standingAnchorBase64 for quadruped/hopper Sheets 2 & 3');

  // Strict preservation: Flyer (Abelha, Joaninha, Borboleta, Calopsita) MUST NOT receive quadruped rules
  for (const [animalType, customLabel] of [
    ['outro', 'Abelha'],
    ['outro', 'Joaninha'],
    ['outro', 'Borboleta'],
    ['passaro', 'Calopsita'],
  ] as const) {
    const flyerProfile = buildDefaultSpeciesProfile(animalType, customLabel);
    const flyerPet = { name: customLabel, animalType, customAnimalLabel: customLabel, personality: 'eletrico' as const, accessories: [] };
    const f1 = buildPrimarySheetPrompt({ pet: flyerPet, characterSheet: customLabel, palette: DEFAULT_PALETTES.passaro, speciesProfile: flyerProfile });
    const f2 = buildAnchoredSheetPrompt({
      pet: flyerPet,
      characterSheet: customLabel,
      palette: DEFAULT_PALETTES.passaro,
      grid: getSecondarySheetGrid('eletrico', flyerProfile),
      speciesProfile: flyerProfile,
      hasStandingAnchor: true,
    });
    assert.ok(!f1.includes(QUADRUPED_ANTI_POSE_BLEED_RULE), `Flyer ${customLabel} Sheet 1 must NOT get quadruped anti-pose bleed rule`);
    assert.ok(!f1.includes(QUADRUPED_STANDING_WALK_RULE), `Flyer ${customLabel} Sheet 1 must NOT get quadruped standing walk rule`);
    assert.ok(!f2.includes(QUADRUPED_GALLOP_ANTI_SUPERMAN_RULE), `Flyer ${customLabel} Sheet 2 must NOT get quadruped gallop rule`);
    assert.ok(!f2.includes(QUADRUPED_ANCHOR_STYLE_ONLY_RULE), `Flyer ${customLabel} Sheet 2 must NOT get quadruped anchor rule`);
    assert.ok(!f2.includes('STANDING FOUR-LEGGED REFERENCE (walk1)'), `Flyer ${customLabel} Sheet 2 must NOT reference four-legged walk1`);
    assert.ok(f1.includes(FLYER_DIRECTION_LOCK_RULE), `Flyer ${customLabel} Sheet 1 must preserve FLYER_DIRECTION_LOCK_RULE`);
    assert.ok(f2.includes(FLYER_DIRECTION_LOCK_RULE), `Flyer ${customLabel} Sheet 2 must preserve FLYER_DIRECTION_LOCK_RULE`);
  }
});

test('Surgical Quadruped 4-Fix Suite: opt-in customActions gate, dedicated 2x2 gallop sheet (+ cropper), left-to-right walk4 lock, single-pet guard, and fixed grab/fall/jump/hiss/scratch/flip/screen_tap/stretch', () => {
  // 1. Hard opt-in customActions gate: empty fields MUST return false (never invent custom1_1..custom3_2)
  assert.equal(hasExplicitCustomActionRequest({}), false);
  assert.equal(hasExplicitCustomActionRequest({ customBehaviors: [], customDescription: '   ', notes: '' }, ''), false);
  assert.equal(hasExplicitCustomActionRequest({ customBehaviors: [''] }), false);
  assert.equal(hasExplicitCustomActionRequest({ customDescription: 'rolar no chão' }), true);
  assert.equal(hasExplicitCustomActionRequest({ customBehaviors: ['dar patinha'] }), true);
  assert.equal(hasExplicitCustomActionRequest({ notes: 'pular no sofá' }), true);
  assert.equal(hasExplicitCustomActionRequest({}, 'fazer cambalhota'), true);

  // Verify ALL mandatory standard poses exist across quadruped sheets when customActions=[] (ZERO custom* poses!)
  const catProfile = buildDefaultSpeciesProfile('gato', 'Gato');
  const p1Grid = getPrimarySheetGrid(catProfile);
  const gallopGrid = getGallopSheetGrid(catProfile);
  const p2Grid = getSecondarySheetGrid('brabo', catProfile);
  const p3GridEmpty = getTertiarySheetGrid('brabo', [], catProfile);

  assert.equal(p1Grid.cols * p1Grid.rows, p1Grid.poses.length);
  assert.equal(gallopGrid.cols, 2);
  assert.equal(gallopGrid.rows, 2);
  assert.equal(gallopGrid.poses.length, 4);
  assert.equal(p2Grid.cols, 3);
  assert.equal(p2Grid.rows, 3);
  assert.equal(p2Grid.poses.length, 9);
  assert.equal(p3GridEmpty.cols, 4);
  assert.equal(p3GridEmpty.rows, 2);
  assert.equal(p3GridEmpty.poses.length, 8);

  const allStandardNames = new Set([
    ...p1Grid.poses.map((p) => p.name),
    ...gallopGrid.poses.map((p) => p.name),
    ...p2Grid.poses.map((p) => p.name),
    ...p3GridEmpty.poses.map((p) => p.name),
  ]);
  for (const requiredPose of [
    'idle1', 'idle2', 'idle3', 'sit_front',
    'walk1', 'walk2', 'walk3', 'walk4',
    'run1', 'run2', 'run3', 'run4',
    'happy1', 'happy2', 'happy3',
    'sleep1', 'sleep2',
    'stretch1', 'stretch2',
    'crouch', 'stalk', 'jump', 'grab',
    'fall1', 'fall2',
    'screen_tap1', 'screen_tap2',
  ]) {
    assert.ok(allStandardNames.has(requiredPose), `Mandatory pose "${requiredPose}" missing from quadruped sheets`);
  }
  for (const name of allStandardNames) {
    assert.ok(!name.startsWith('custom'), `Unrequested custom pose "${name}" must NOT appear when customActions=[]`);
  }
  assert.ok(!allStandardNames.has('sprint'), 'Static frozen sprint sprite must NOT be generated for quadrupeds');

  // 2. Left-to-right anatomy lock + single pet per cell lock in primary (walk1..4) and gallop 2x2 (run1..4)
  const catPet = { name: 'Frajola', animalType: 'gato' as const, personality: 'brabo' as const, accessories: [] };
  const primaryPrompt = buildPrimarySheetPrompt({
    pet: catPet,
    characterSheet: 'Gato preto e branco.',
    palette: DEFAULT_PALETTES.gato,
    speciesProfile: catProfile,
  });
  const gallopPrompt = buildGallopSheetPrompt({
    pet: catPet,
    characterSheet: 'Gato preto e branco.',
    palette: DEFAULT_PALETTES.gato,
    grid: gallopGrid,
    speciesProfile: catProfile,
    hasStandingAnchor: true,
  });

  assert.ok(primaryPrompt.includes(MANDATORY_LEFT_TO_RIGHT_ANATOMY_RULE));
  assert.ok(primaryPrompt.includes(SINGLE_PET_PER_CELL_RULE));
  assert.ok(gallopPrompt.includes(MANDATORY_LEFT_TO_RIGHT_GALLOP_RULE));
  assert.ok(gallopPrompt.includes(SINGLE_PET_PER_CELL_RULE));
  assert.ok(gallopPrompt.includes(GALLOP_2X2_DIFFERENTIATION_RULE));
  assert.ok(gallopPrompt.includes('CLEAN STANDING "walk1" VISUAL ANCHOR'));

  const walk4Pose = p1Grid.poses.find((p) => p.name === 'walk4');
  assert.ok(walk4Pose?.promptHint.includes('HEAD & NOSE on RIGHT, TAIL on LEFT') && walk4Pose.promptHint.includes('NEVER facing left!'));

  // 3. Fixed quadruped poses (grab, fall1, fall2, jump, hiss, scratch, flip, screen_tap1, screen_tap2, stretch1, stretch2)
  const p1Map = new Map(p1Grid.poses.map((p) => [p.name, p.promptHint]));
  const p2Map = new Map(p2Grid.poses.map((p) => [p.name, p.promptHint]));
  const p3Map = new Map(p3GridEmpty.poses.map((p) => [p.name, p.promptHint]));

  assert.ok(p2Map.get('grab')?.includes('dangling helplessly in mid-air') && p2Map.get('grab')?.includes('NEVER lying down or sleeping!'));
  assert.ok(p2Map.get('fall1')?.includes('upright/belly-down') && p2Map.get('fall1')?.includes('all 4 legs spread out bracing to land'));
  assert.ok(p2Map.get('fall2')?.includes('upright/belly-down') && p2Map.get('fall2')?.includes('all 4 legs spread out bracing to land'));
  assert.ok(p2Map.get('jump')?.includes('Dynamic upward diagonal leap') && p2Map.get('jump')?.includes('front paws reaching up-right'));
  assert.ok(p1Map.get('stretch1')?.includes('Classic downward-dog morning stretch'));
  assert.ok(p2Map.get('stretch2')?.includes('Classic downward-dog morning stretch'));
  assert.ok(p3Map.get('hiss')?.includes('NO dinosaur spikes, NO shark fin, NO bumpy alien ridge on the back!'));
  assert.ok(p3Map.get('scratch')?.includes('NO spikes/ridge on back'));
  assert.ok(p3Map.get('flip')?.includes('NO weird dorsal fin/ridge'));
  assert.ok(p3Map.get('screen_tap1')?.includes('NEVER standing like a human T-posing'));
  assert.ok(p3Map.get('screen_tap2')?.includes('NEVER standing like a human T-posing'));

  // 4. End-to-end 2x2 gallop sheet slicing through UNTOUCHED sliceAndProcessSpriteSheet produces 4 clean grounded sprites
  const sheetW = 800;
  const sheetH = 600;
  const png = new PNG({ width: sheetW, height: sheetH });
  for (let i = 0; i < sheetW * sheetH; i++) {
    png.data[i * 4] = 255;
    png.data[i * 4 + 1] = 0;
    png.data[i * 4 + 2] = 255;
    png.data[i * 4 + 3] = 255;
  }
  const boxes = [
    { x0: 90, y0: 70, w: 220, h: 150 },   // Top-Left = run1
    { x0: 490, y0: 70, w: 220, h: 150 },  // Top-Right = run2
    { x0: 90, y0: 370, w: 220, h: 150 },  // Bottom-Left = run3
    { x0: 490, y0: 370, w: 220, h: 150 }, // Bottom-Right = run4
  ];
  for (const b of boxes) {
    for (let y = b.y0; y < b.y0 + b.h; y++) {
      for (let x = b.x0; x < b.x0 + b.w; x++) {
        const idx = (y * sheetW + x) * 4;
        const border = x === b.x0 || x === b.x0 + b.w - 1 || y === b.y0 || y === b.y0 + b.h - 1;
        png.data[idx] = border ? 24 : 210;
        png.data[idx + 1] = border ? 24 : 130;
        png.data[idx + 2] = border ? 28 : 60;
        png.data[idx + 3] = 255;
      }
    }
  }
  const sliced = sliceAndProcessSpriteSheet({
    imageBuffer: PNG.sync.write(png),
    poseNames: ['run1', 'run2', 'run3', 'run4'],
    cols: 2,
    rows: 2,
    sheet: 'gallop',
    alignmentMode: 'bottom',
    locomotionType: 'quadruped',
  });
  assert.equal(sliced.sprites.length, 4);
  assert.deepEqual(
    sliced.sprites.map((s) => s.name),
    ['run1', 'run2', 'run3', 'run4']
  );
  for (const sp of sliced.sprites) {
    assert.equal(sp.sheet, 'gallop');
    assert.equal(sp.width, TARGET_FRAME_WIDTH);
    assert.equal(sp.height, TARGET_FRAME_HEIGHT);
  }

  // 5. Verify pipelineGenerateSheet.ts, pipelineCrop.ts, and App.tsx wire 'gallop' cleanly without affecting flyers
  const genSrc = fs.readFileSync(path.resolve(process.cwd(), 'api/_lib/handlers/pipelineGenerateSheet.ts'), 'utf8');
  const cropSrc = fs.readFileSync(path.resolve(process.cwd(), 'api/_lib/handlers/pipelineCrop.ts'), 'utf8');
  const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  assert.ok(genSrc.includes("'gallop'") && genSrc.includes('buildGallopSheetPrompt'));
  assert.ok(cropSrc.includes("'gallop'"));
  assert.ok(appSrc.includes("sheet: 'gallop'") && appSrc.includes("const isQuadrupedPet = locoType === 'quadruped'"));
});

