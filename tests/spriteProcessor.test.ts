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
  extractOpaqueBoundingBox,
  removeChromaBackgroundAndPockets,
  sliceAndProcessSpriteSheet,
} from '../api/_lib/spriteProcessor.js';
import {
  PRIMARY_SHEET_GRID,
  buildPrimarySheetPrompt,
  buildSecondarySheetPrompt,
  getSecondarySheetGrid,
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

function toPngBuffer(img: { width: number; height: number; data: Uint8Array }): Buffer {
  const png = new PNG({ width: img.width, height: img.height });
  png.data = Buffer.from(img.data);
  return PNG.sync.write(png);
}

test('flood-fill + isolated interior pocket removal clears exterior #00FF00 and leg-gap #00FF00 pocket', () => {
  const cell = makeSolidImage(80, 80, 0, 255, 0, 255);
  // Dark outline + warm orange body forming a ring with an isolated #00FF00 leg-gap inside
  paintRect(cell, 16, 16, 48, 48, 30, 27, 24, 255);
  paintRect(cell, 18, 18, 44, 44, 224, 138, 60, 255);
  // Isolated interior green pocket between crossed legs (not touching outer border)
  paintRect(cell, 34, 34, 12, 12, 0, 255, 0, 255);

  const bg = detectCellBackground(cell);
  assert.equal(bg.mode, 'green');
  assert.equal(bg.hex, '#00FF00');

  const cleaned = removeChromaBackgroundAndPockets(cell, bg);

  // Corner exterior must be RGBA(0,0,0,0)
  assert.deepEqual(Array.from(cleaned.slice(0, 4)), [0, 0, 0, 0]);
  // Interior leg-gap pocket at (40,40) must ALSO be RGBA(0,0,0,0)
  const pocketIdx = (40 * 80 + 40) << 2;
  assert.deepEqual(Array.from(cleaned.slice(pocketIdx, pocketIdx + 4)), [0, 0, 0, 0]);
  // Warm fur body at (24,24) must remain intact
  const bodyIdx = (24 * 80 + 24) << 2;
  assert.deepEqual(Array.from(cleaned.slice(bodyIdx, bodyIdx + 4)), [224, 138, 60, 255]);
});

test('1px anti-halo cleanup strips white/green/semi-transparent fringe and zeroes RGB on alpha=0', () => {
  const cell = makeSolidImage(60, 60, 0, 255, 0, 255);
  // White compression halo ring around exterior
  paintRect(cell, 14, 14, 32, 32, 232, 236, 232, 255);
  // Crisp dark 1px outline inside
  paintRect(cell, 15, 15, 30, 30, 30, 27, 24, 255);
  // Inner fur
  paintRect(cell, 16, 16, 28, 28, 210, 130, 60, 255);
  // Semi-transparent stray fringe pixel
  paintRect(cell, 13, 25, 1, 4, 240, 255, 240, 120);

  const bg = detectCellBackground(cell);
  const noBg = removeChromaBackgroundAndPockets(cell, bg);
  const clean = applyAntiHaloAndCleanAlpha(noBg, 60, 60, bg);

  // Exterior white halo at (14, 20) must be removed -> RGBA(0,0,0,0)
  const haloIdx = (20 * 60 + 14) << 2;
  assert.deepEqual(Array.from(clean.slice(haloIdx, haloIdx + 4)), [0, 0, 0, 0]);

  // Crisp dark outline at (15, 20) must survive
  const outlineIdx = (20 * 60 + 15) << 2;
  assert.equal(clean[outlineIdx + 3], 255);

  // Every single transparent pixel MUST have R=0, G=0, B=0 (premultiplied clean alpha)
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
  paintRect(cell, 16, 16, 28, 28, 30, 27, 24, 255);
  paintRect(cell, 18, 18, 24, 24, 240, 240, 245, 255);

  const bg = detectCellBackground(cell);
  assert.equal(bg.mode, 'magenta');
  const cleaned = applyAntiHaloAndCleanAlpha(removeChromaBackgroundAndPockets(cell, bg), 60, 60, bg);

  assert.deepEqual(Array.from(cleaned.slice(0, 4)), [0, 0, 0, 0]);
  const centerIdx = (30 * 60 + 30) << 2;
  assert.equal(cleaned[centerIdx + 3], 255);
});

test('sliceAndProcessSpriteSheet outputs 220x180 PNGs aligned to exact same bottom_y across tall & curled poses', () => {
  // Synthetic 2x1 sheet (600x300) on pure #00FF00
  const sheet = makeSolidImage(600, 300, 0, 255, 0, 255);
  // Cell 0 (idle1): tall sitting pet (120x150) floating higher in cell
  paintRect(sheet, 90, 40, 120, 150, 30, 27, 24, 255);
  paintRect(sheet, 94, 44, 112, 142, 224, 138, 60, 255);
  // Cell 1 (sleep1): low curled pet (140x70) positioned lower in cell
  paintRect(sheet, 380, 190, 140, 70, 30, 27, 24, 255);
  paintRect(sheet, 384, 194, 132, 62, 224, 138, 60, 255);

  const rawBuf = toPngBuffer(sheet);
  const { sprites, metrics } = sliceAndProcessSpriteSheet({
    imageBuffer: rawBuf,
    poseNames: ['idle1', 'sleep1'],
    cols: 2,
    rows: 1,
    sheet: 'primary',
  });

  assert.equal(sprites.length, 2);
  assert.equal(metrics.frameWidth, TARGET_FRAME_WIDTH);
  assert.equal(metrics.frameHeight, TARGET_FRAME_HEIGHT);
  assert.equal(metrics.bottomY, TARGET_BOTTOM_Y);

  const bottoms: number[] = [];
  for (const sp of sprites) {
    assert.equal(sp.width, 220);
    assert.equal(sp.height, 180);
    assert.ok(sp.dataUrl.startsWith('data:image/png;base64,'));
    const pngBuf = Buffer.from(sp.dataUrl.replace('data:image/png;base64,', ''), 'base64');
    const decoded = decodeImageRgba(pngBuf);
    assert.equal(decoded.width, 220);
    assert.equal(decoded.height, 180);
    const bbox = extractOpaqueBoundingBox(decoded.data, 220, 180);
    assert.ok(bbox, `expected opaque sprite in ${sp.name}`);
    bottoms.push(bbox.maxY);
  }

  // Both tall and curled poses must land on the exact same floor baseline (bottomY - 1 = 175)
  assert.equal(bottoms[0], TARGET_BOTTOM_Y - 1);
  assert.equal(bottoms[1], TARGET_BOTTOM_Y - 1);

  // Verify compact anchor JPEG and 64x64 tray icon helpers
  const anchor = createCompactAnchorJpeg(rawBuf, 512);
  assert.equal(anchor.mimeType, 'image/jpeg');
  assert.ok(anchor.base64.length > 100);

  const firstPng = Buffer.from(sprites[0].dataUrl.replace('data:image/png;base64,', ''), 'base64');
  const trayIcon = createTrayIconFromPngBuffer(firstPng);
  const decodedIcon = decodeImageRgba(trayIcon);
  assert.equal(decodedIcon.width, 64);
  assert.equal(decodedIcon.height, 64);
});

test('primary and secondary prompts enforce 16-bit/32-bit HD style, prohibitions, #00FF00, and visual anchor', () => {
  const pet = {
    name: 'Mostarda',
    animalType: 'gato' as const,
    personality: 'eletrico' as const,
    accessories: ['coleira'],
    customDescription: 'Gato branco com manchas laranja',
  };

  const p1 = buildPrimarySheetPrompt({
    pet,
    characterSheet: 'Gato branco com manchas laranja e olhos verdes.',
    palette: DEFAULT_PALETTES.gato,
  });

  assert.equal(PRIMARY_SHEET_GRID.cols * PRIMARY_SHEET_GRID.rows, PRIMARY_SHEET_GRID.poses.length);
  assert.ok(p1.includes('High-detail 16-bit / 32-bit modern pixel art sprite sheet'));
  assert.ok(p1.includes('NOT chunky 8-bit Atari blocks'));
  assert.ok(p1.includes('NO blurry anti-aliasing'));
  assert.ok(p1.includes('NO checkerboard background'));
  assert.ok(p1.includes('NO drop shadows'));
  assert.ok(p1.includes('NO text or labels inside the cells'));
  assert.ok(p1.includes('#00FF00'));

  const grid2 = getSecondarySheetGrid('eletrico');
  const p2 = buildSecondarySheetPrompt({
    pet,
    characterSheet: 'Gato branco com manchas laranja e olhos verdes.',
    palette: DEFAULT_PALETTES.gato,
    grid: grid2,
  });

  assert.equal(grid2.cols * grid2.rows, grid2.poses.length);
  assert.ok(p2.includes('PRIMARY MASTER SPRITE SHEET'));
  assert.ok(p2.includes('screen_tap1'));
  assert.ok(p2.includes('run1'));
  assert.ok(p2.includes('#00FF00'));
});
