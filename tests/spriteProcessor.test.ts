import assert from 'node:assert/strict';
import test from 'node:test';
import { PNG } from 'pngjs';
import {
  TARGET_BOTTOM_Y,
  TARGET_FRAME_HEIGHT,
  TARGET_FRAME_WIDTH,
  applyAntiHaloAndCleanAlpha,
  createCompactAnchorJpeg,
  createTrayIconFromPngBuffer,
  decodeImageRgba,
  detectCellBackground,
  detectSpriteIslands,
  extractOpaqueBoundingBox,
  removeChromaBackgroundAndPockets,
  removeGlobalSheetChroma,
  sliceAndProcessSpriteSheet,
} from '../api/_lib/spriteProcessor.js';
import {
  PRIMARY_SHEET_GRID,
  SECONDARY_SHEET_GRID,
  buildAnchoredSheetPrompt,
  buildPrimarySheetPrompt,
  getTertiarySheetGrid,
} from '../api/_lib/spritePrompts.js';
import { DEFAULT_PALETTES } from '../api/_lib/defaults.js';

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
  bodyRgb: [number, number, number] = [224, 138, 60]
) {
  // Crisp dark 2px outline + warm body color
  paintRect(img, x0, y0, w, h, 30, 27, 24, 255);
  paintRect(img, x0 + 2, y0 + 2, w - 4, h - 4, bodyRgb[0], bodyRgb[1], bodyRgb[2], 255);
}

function toPngBuffer(img: { width: number; height: number; data: Uint8Array }): Buffer {
  const png = new PNG({ width: img.width, height: img.height });
  png.data = Buffer.from(img.data);
  return PNG.sync.write(png);
}

test('flood-fill + isolated interior pocket removal clears exterior #00FF00 and leg-gap #00FF00 pocket', () => {
  const cell = makeSolidImage(80, 80, 0, 255, 0, 255);
  paintPetSprite(cell, 16, 16, 48, 48);
  // Isolated interior green pocket between crossed legs
  paintRect(cell, 34, 34, 12, 12, 0, 255, 0, 255);

  const bg = detectCellBackground(cell);
  assert.equal(bg.mode, 'green');
  assert.equal(bg.hex, '#00FF00');

  const cleaned = removeChromaBackgroundAndPockets(cell, bg);
  assert.deepEqual(Array.from(cleaned.slice(0, 4)), [0, 0, 0, 0]);
  const pocketIdx = (40 * 80 + 40) << 2;
  assert.deepEqual(Array.from(cleaned.slice(pocketIdx, pocketIdx + 4)), [0, 0, 0, 0]);
  const bodyIdx = (24 * 80 + 24) << 2;
  assert.deepEqual(Array.from(cleaned.slice(bodyIdx, bodyIdx + 4)), [224, 138, 60, 255]);
});

test('1px anti-halo cleanup strips white/green/semi-transparent fringe and zeroes RGB on alpha=0', () => {
  const cell = makeSolidImage(60, 60, 0, 255, 0, 255);
  paintRect(cell, 14, 14, 32, 32, 232, 236, 232, 255);
  paintRect(cell, 15, 15, 30, 30, 30, 27, 24, 255);
  paintRect(cell, 16, 16, 28, 28, 210, 130, 60, 255);
  paintRect(cell, 13, 25, 1, 4, 240, 255, 240, 120);

  const bg = detectCellBackground(cell);
  const noBg = removeChromaBackgroundAndPockets(cell, bg);
  const clean = applyAntiHaloAndCleanAlpha(noBg, 60, 60, bg);

  const haloIdx = (20 * 60 + 14) << 2;
  assert.deepEqual(Array.from(clean.slice(haloIdx, haloIdx + 4)), [0, 0, 0, 0]);
  const outlineIdx = (20 * 60 + 15) << 2;
  assert.equal(clean[outlineIdx + 3], 255);

  for (let i = 0; i < 60 * 60; i++) {
    const idx = i << 2;
    if (clean[idx + 3] === 0) {
      assert.equal(clean[idx], 0);
      assert.equal(clean[idx + 1], 0);
      assert.equal(clean[idx + 2], 0);
    }
  }
});

test('magenta #FF00FF chroma key background is detected and cleanly removed', () => {
  const cell = makeSolidImage(60, 60, 255, 0, 255, 255);
  paintPetSprite(cell, 16, 16, 28, 28, [240, 240, 245]);

  const bg = detectCellBackground(cell);
  assert.equal(bg.mode, 'magenta');
  const cleaned = applyAntiHaloAndCleanAlpha(removeChromaBackgroundAndPockets(cell, bg), 60, 60, bg);
  assert.deepEqual(Array.from(cleaned.slice(0, 4)), [0, 0, 0, 0]);
  const centerIdx = (30 * 60 + 30) << 2;
  assert.equal(cleaned[centerIdx + 3], 255);
});

test('connected-components island detection recovers whole sprites even when they cross rigid grid lines', () => {
  // 600x400 sheet with 6 poses arranged in 2 irregular rows that deliberately straddle x=200, x=400, and y=200!
  // A rigid 3x2 grid slicer would slice heads/bodies in half; island detection must preserve all 6 whole sprites!
  const sheet = makeSolidImage(600, 400, 0, 255, 0, 255);

  // Row 1 (each sprite uses a distinct body color so we can prove row/col ordering is 100% exact!)
  paintPetSprite(sheet, 130, 80, 90, 110, [210, 60, 60]); // idle1 — crosses rigid x=200 boundary!
  paintPetSprite(sheet, 270, 95, 90, 125, [60, 120, 210]); // idle2 — crosses rigid y=200 boundary!
  paintPetSprite(sheet, 430, 65, 90, 110, [220, 160, 40]); // idle3

  // Row 2
  paintPetSprite(sheet, 60, 245, 95, 110, [160, 70, 200]); // walk1
  paintPetSprite(sheet, 240, 255, 110, 100, [40, 180, 180]); // walk2
  paintPetSprite(sheet, 440, 240, 95, 115, [230, 110, 50]); // walk3

  const rawBuf = toPngBuffer(sheet);
  const { sprites, metrics } = sliceAndProcessSpriteSheet({
    imageBuffer: rawBuf,
    poseNames: ['idle1', 'idle2', 'idle3', 'walk1', 'walk2', 'walk3'],
    cols: 3,
    rows: 2,
    sheet: 'primary',
  });

  assert.equal(sprites.length, 6);
  assert.equal(metrics.detectedIslands, 6);
  assert.equal(metrics.splitCount, 0);

  // Verify every sprite landed whole with its exact color (proving row-by-row left-to-right ordering)
  const expectedColors: Record<string, [number, number, number]> = {
    idle1: [210, 60, 60],
    idle2: [60, 120, 210],
    idle3: [220, 160, 40],
    walk1: [160, 70, 200],
    walk2: [40, 180, 180],
    walk3: [230, 110, 50],
  };

  for (const sp of sprites) {
    const buf = Buffer.from(sp.dataUrl.replace('data:image/png;base64,', ''), 'base64');
    const decoded = decodeImageRgba(buf);
    const bbox = extractOpaqueBoundingBox(decoded.data, 220, 180);
    assert.ok(bbox, `expected intact sprite for ${sp.name}`);
    // Sample center pixel of the sprite's opaque bbox
    const cx = Math.floor((bbox.minX + bbox.maxX) / 2);
    const cy = Math.floor((bbox.minY + bbox.maxY) / 2);
    const idx = (cy * 220 + cx) << 2;
    assert.deepEqual(
      [decoded.data[idx], decoded.data[idx + 1], decoded.data[idx + 2]],
      expectedColors[sp.name],
      `pose ${sp.name} matched wrong island`
    );
    assert.equal(bbox.maxY, TARGET_BOTTOM_Y - 1);
  }
});

test('merges nearby detached paw/ear fragment and discards tiny stray noise (<2% area)', () => {
  const sheet = makeSolidImage(500, 260, 0, 255, 0, 255);
  // Sprite 1 at x=50..150, y=60..180 (100x120 = 12,000px)
  paintPetSprite(sheet, 50, 60, 100, 120);
  // Detached ear/paw fragment 10px above Sprite 1 (16x16 = 256px) -> should merge into Sprite 1
  paintPetSprite(sheet, 90, 34, 16, 16);

  // Sprite 2 at x=280..380, y=60..180
  paintPetSprite(sheet, 280, 60, 100, 120);

  // Tiny stray noise speck far away in bottom-right corner (8x8 = 64px < 2% of 12,000px) -> must be discarded!
  paintRect(sheet, 470, 230, 8, 8, 30, 27, 24, 255);

  const bg = detectCellBackground(sheet);
  const { fgMask } = removeGlobalSheetChroma(sheet, bg);
  const { islands } = detectSpriteIslands({
    fgMask,
    width: sheet.width,
    height: sheet.height,
    expectedCount: 2,
    dilationRadius: 4,
  });

  assert.equal(islands.length, 2, 'must produce exactly 2 sprites (noise discarded, paw merged)');
  // Sprite 1 bbox must include the merged detached ear at y=34
  assert.equal(islands[0].minY, 34);
  assert.equal(islands[0].maxY, 179);
  // Sprite 2 bbox must stay clean
  assert.equal(islands[1].minX, 280);
});

test('splits a touching double-island along its lowest-density valley without cutting solid bodies', () => {
  const sheet = makeSolidImage(660, 240, 0, 255, 0, 255);
  // Normal Sprite 1 (width 100)
  paintPetSprite(sheet, 40, 60, 100, 110, [210, 60, 60]);
  // Touching pair: Sprite 2 (x=220..320) and Sprite 3 (x=326..426) bridged by a thin 6px paw/tail touch at y=120..124
  paintPetSprite(sheet, 220, 60, 100, 110, [60, 120, 210]);
  paintPetSprite(sheet, 326, 60, 100, 110, [220, 160, 40]);
  paintRect(sheet, 318, 120, 12, 4, 30, 27, 24, 255); // thin bridge causing dilation/touch merge

  const rawBuf = toPngBuffer(sheet);
  const { sprites, metrics } = sliceAndProcessSpriteSheet({
    imageBuffer: rawBuf,
    poseNames: ['idle1', 'idle2', 'idle3'],
    cols: 3,
    rows: 1,
    sheet: 'primary',
  });

  assert.equal(metrics.splitCount, 1, 'touching double-island should trigger 1 valley split');
  assert.equal(metrics.detectedIslands, 3);
  assert.equal(sprites.length, 3);

  // Verify the split produced 3 distinct balanced sprites (none cut in half through a solid body)
  const widths: number[] = [];
  for (const sp of sprites) {
    const buf = Buffer.from(sp.dataUrl.replace('data:image/png;base64,', ''), 'base64');
    const decoded = decodeImageRgba(buf);
    const bbox = extractOpaqueBoundingBox(decoded.data, 220, 180);
    assert.ok(bbox);
    widths.push(bbox.width);
  }
  assert.ok(Math.abs(widths[1] - widths[0]) <= 12, `expected balanced valley split, got widths=${widths}`);
  assert.ok(Math.abs(widths[2] - widths[0]) <= 12, `expected balanced valley split, got widths=${widths}`);
});

test('median-based per-sheet scale keeps crouched/sleeping poses proportional and aligned on fixed bottom_y', () => {
  // 3 sprites: two standing (110x140) and one crouched/sleeping (120x65)
  const sheet = makeSolidImage(720, 300, 0, 255, 0, 255);
  paintPetSprite(sheet, 50, 50, 110, 140);
  paintPetSprite(sheet, 260, 50, 110, 140);
  paintPetSprite(sheet, 480, 175, 120, 65);

  const rawBuf = toPngBuffer(sheet);
  const { sprites, metrics } = sliceAndProcessSpriteSheet({
    imageBuffer: rawBuf,
    poseNames: ['idle1', 'idle2', 'sleep1'],
    cols: 3,
    rows: 1,
    sheet: 'primary',
  });

  assert.equal(sprites.length, 3);
  assert.equal(metrics.frameWidth, TARGET_FRAME_WIDTH);
  assert.equal(metrics.frameHeight, TARGET_FRAME_HEIGHT);
  assert.equal(metrics.bottomY, TARGET_BOTTOM_Y);

  const heights: number[] = [];
  for (const sp of sprites) {
    const buf = Buffer.from(sp.dataUrl.replace('data:image/png;base64,', ''), 'base64');
    const decoded = decodeImageRgba(buf);
    const bbox = extractOpaqueBoundingBox(decoded.data, 220, 180);
    assert.ok(bbox);
    assert.equal(bbox.maxY, TARGET_BOTTOM_Y - 1);
    heights.push(bbox.height);
  }

  // Sleeping pose must stay noticeably shorter (~half height) than standing poses (NOT blown up to full height!)
  assert.ok(
    heights[2] < heights[0] * 0.65,
    `expected crouched pose (${heights[2]}px) to stay proportional to standing pose (${heights[0]}px)`
  );

  // Verify compact anchor JPEG and 64x64 tray icon helpers still work cleanly
  const anchor = createCompactAnchorJpeg(rawBuf, 512);
  assert.equal(anchor.mimeType, 'image/jpeg');
  assert.ok(anchor.base64.length > 100);

  const firstPng = Buffer.from(sprites[0].dataUrl.replace('data:image/png;base64,', ''), 'base64');
  const trayIcon = createTrayIconFromPngBuffer(firstPng);
  const decodedIcon = decodeImageRgba(trayIcon);
  assert.equal(decodedIcon.width, 64);
  assert.equal(decodedIcon.height, 64);
});

test('3 roomy sheets have <=12 poses each, enforce wide #00FF00 spacing, and forbid glass/frames in screen_tap and scratch', () => {
  const pet = {
    name: 'Mostarda',
    animalType: 'gato' as const,
    personality: 'eletrico' as const,
    accessories: ['coleira'],
    customDescription: 'Gato branco com manchas laranja',
  };

  const grid3 = getTertiarySheetGrid('eletrico');

  assert.ok(PRIMARY_SHEET_GRID.poses.length <= 12);
  assert.ok(SECONDARY_SHEET_GRID.poses.length <= 12);
  assert.ok(grid3.poses.length <= 12);
  assert.equal(PRIMARY_SHEET_GRID.cols * PRIMARY_SHEET_GRID.rows, PRIMARY_SHEET_GRID.poses.length);
  assert.equal(
    SECONDARY_SHEET_GRID.cols * SECONDARY_SHEET_GRID.rows,
    SECONDARY_SHEET_GRID.poses.length
  );
  assert.equal(grid3.cols * grid3.rows, grid3.poses.length);

  const p1 = buildPrimarySheetPrompt({
    pet,
    characterSheet: 'Gato branco com manchas laranja.',
    palette: DEFAULT_PALETTES.gato,
  });
  const p2 = buildAnchoredSheetPrompt({
    pet,
    characterSheet: 'Gato branco com manchas laranja.',
    palette: DEFAULT_PALETTES.gato,
    grid: SECONDARY_SHEET_GRID,
  });
  const p3 = buildAnchoredSheetPrompt({
    pet,
    characterSheet: 'Gato branco com manchas laranja.',
    palette: DEFAULT_PALETTES.gato,
    grid: grid3,
  });

  for (const prompt of [p1, p2, p3]) {
    assert.ok(
      prompt.includes('Generous wide empty spacing between every sprite on a flat solid chroma green (#00FF00)')
    );
    assert.ok(prompt.includes('NO grid lines, NO borders, NO frames, NO drop shadows, NO text labels'));
    assert.ok(prompt.includes('NEVER draw a glass pane, screen border'));
  }

  assert.ok(p2.includes('PRIMARY MASTER SPRITE SHEET'));
  assert.ok(p3.includes('PRIMARY MASTER SPRITE SHEET'));
  assert.ok(p3.includes('screen_tap1'));
  assert.ok(p3.includes('screen_tap2'));
  assert.ok(p3.includes('scratch'));
  assert.ok(!p3.includes('tap the glass monitor screen'));
  assert.ok(!p3.includes('against the invisible glass screen'));
});
