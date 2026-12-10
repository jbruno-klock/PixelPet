import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSinglePetPreviewPrompt,
  detectImageMagicMime,
  isSafePublicHttpsUrl,
  PreviewRateLimiter,
  processSinglePreviewSprite,
  validateAndNormalizePreviewPayload,
} from '../api/_lib/previewPet.js';
import {
  decodeImageRgba,
  encodeRgbaToPngBuffer,
} from '../api/_lib/spriteProcessor.js';
import { buildPrimarySheetPrompt } from '../api/_lib/spritePrompts.js';
import { DEFAULT_PALETTES } from '../api/_lib/defaults.js';
import {
  buildPreviewInputSignature,
  canConsumeFreePreview,
  formatPreviewCaption,
  loadOrderPreviewAnchors,
  MAX_FREE_PREVIEWS_PER_VISITOR,
  readPreviewQuotaState,
  recordFreePreviewGeneration,
  saveOrderPreviewAnchors,
  type StorageLike,
} from '../src/lib/previewQuota';

function createSyntheticGreenScreenPetPng(): Buffer {
  const width = 256;
  const height = 256;
  const rgba = new Uint8Array(width * height * 4);

  // Fill entire background with pure chroma green #00FF00
  for (let i = 0; i < width * height; i++) {
    rgba[i * 4] = 0;
    rgba[i * 4 + 1] = 255;
    rgba[i * 4 + 2] = 0;
    rgba[i * 4 + 3] = 255;
  }

  // Draw a centered pixel-art-like pet silhouette with 2px dark outline and warm orange fur fill
  const left = 72;
  const right = 184;
  const top = 64;
  const bottom = 196;
  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      const idx = (y * width + x) * 4;
      const isBorder = x <= left + 2 || x >= right - 2 || y <= top + 2 || y >= bottom - 2;
      if (isBorder) {
        rgba[idx] = 24;
        rgba[idx + 1] = 20;
        rgba[idx + 2] = 22;
        rgba[idx + 3] = 255;
      } else {
        rgba[idx] = 228;
        rgba[idx + 1] = 132;
        rgba[idx + 2] = 66;
        rgba[idx + 3] = 255;
      }
    }
  }

  return encodeRgbaToPngBuffer({ width, height, data: rgba });
}

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, val) => {
      map.set(key, val);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

test('PreviewRateLimiter enforces per-session and per-IP sliding window limits', () => {
  let fakeNow = 1_000_000;
  const limiter = new PreviewRateLimiter({
    ipWindowMs: 60_000,
    maxPerIp: 3,
    sessionWindowMs: 120_000,
    maxPerSession: 2,
    now: () => fakeNow,
  });

  const d1 = limiter.checkAndConsume('203.0.113.10', 'sess_a');
  assert.equal(d1.allowed, true);
  assert.equal(d1.remainingSession, 1);

  const d2 = limiter.checkAndConsume('203.0.113.10', 'sess_a');
  assert.equal(d2.allowed, true);
  assert.equal(d2.remainingSession, 0);

  // 3rd request from same session is blocked
  const d3 = limiter.checkAndConsume('203.0.113.10', 'sess_a');
  assert.equal(d3.allowed, false);
  assert.equal(d3.reason, 'session');
  assert.ok(d3.retryAfterSec > 0);

  // New session on same IP consumes 3rd IP slot, 4th IP slot is blocked
  const d4 = limiter.checkAndConsume('203.0.113.10', 'sess_b');
  assert.equal(d4.allowed, true);
  const d5 = limiter.checkAndConsume('203.0.113.10', 'sess_c');
  assert.equal(d5.allowed, false);
  assert.equal(d5.reason, 'ip');

  // After IP window expires, new requests are allowed again
  fakeNow += 61_000;
  const d6 = limiter.checkAndConsume('203.0.113.10', 'sess_c');
  assert.equal(d6.allowed, true);
});

test('isSafePublicHttpsUrl blocks SSRF, localhost, metadata, private IPs, and non-HTTPS', () => {
  assert.equal(isSafePublicHttpsUrl('https://cdn.example.com/pets/thor.jpg'), true);

  const blocked = [
    'http://cdn.example.com/pets/thor.jpg',
    'http://169.254.169.254/latest/meta-data/',
    'https://169.254.169.254/latest/meta-data/',
    'https://127.0.0.1/secret.png',
    'https://localhost/test.png',
    'https://metadata.google.internal/computeMetadata/v1/',
    'https://10.0.0.5/internal.png',
    'https://192.168.1.10/photo.jpg',
    'https://172.16.0.2/photo.jpg',
    'https://[::1]/photo.jpg',
    'https://user:pass@cdn.example.com/pet.jpg',
    'file:///etc/passwd',
  ];

  for (const url of blocked) {
    assert.equal(isSafePublicHttpsUrl(url), false, `Expected blocked URL: ${url}`);
  }
});

test('validateAndNormalizePreviewPayload rejects spoofed base64, oversized images, and accepts real PNG', async () => {
  // Spoofed non-image base64
  const spoofed = validateAndNormalizePreviewPayload({
    photos: [
      {
        mimeType: 'image/jpeg',
        base64: Buffer.from('not a real image payload at all!! 1234567890').toString('base64'),
      },
    ],
  });
  assert.equal(spoofed.ok, false);
  assert.equal(spoofed.statusCode, 400);

  // Oversized image (> 2.5MB)
  const huge = validateAndNormalizePreviewPayload({
    photos: [
      {
        mimeType: 'image/png',
        base64: 'A'.repeat(3_600_000),
      },
    ],
  });
  assert.equal(huge.ok, false);
  assert.equal(huge.statusCode, 413);

  // Valid PNG
  const realPng = await createSyntheticGreenScreenPetPng();
  assert.equal(detectImageMagicMime(realPng), 'image/png');
  const valid = validateAndNormalizePreviewPayload({
    sessionId: 'vis_test_123',
    petName: 'Thor',
    animalType: 'cachorro',
    personality: 'eletrico',
    accessories: ['bandana'],
    visualDetails: 'mancha caramelo na orelha esquerda',
    photos: [{ mimeType: 'image/png', base64: realPng.toString('base64') }],
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.data.petName, 'Thor');
  assert.equal(valid.data.photos.length, 1);
  assert.equal(valid.data.photos[0].mimeType, 'image/png');

  const prompt = buildSinglePetPreviewPrompt(valid.data);
  assert.match(prompt, /idle1/);
  assert.match(prompt, /#FF00FF/);
  assert.match(prompt, /16-bit/);
  assert.match(prompt, /mancha caramelo/);
});

test('processSinglePreviewSprite crops single centered sprite with island detection, zero green bg, and bottom alignment', async () => {
  const greenScreenPng = createSyntheticGreenScreenPetPng();
  const processed = await processSinglePreviewSprite(greenScreenPng, 'quadruped');

  assert.equal(processed.width, 268);
  assert.equal(processed.height, 198);
  assert.ok(processed.spriteDataUrl.startsWith('data:image/png;base64,'));
  assert.ok(processed.anchorBase64.length > 100);

  const decoded = await decodeImageRgba(Buffer.from(processed.anchorBase64, 'base64'));

  assert.equal(decoded.width, 268);
  assert.equal(decoded.height, 198);

  // Top-left corner must be completely transparent
  assert.equal(decoded.data[3], 0);

  // Count opaque pixels & verify no pure chroma green pixels survive
  let opaqueCount = 0;
  let pureGreenCount = 0;
  let maxOpaqueY = 0;
  for (let y = 0; y < decoded.height; y++) {
    for (let x = 0; x < decoded.width; x++) {
      const idx = (y * decoded.width + x) * 4;
      const a = decoded.data[idx + 3];
      if (a > 0) {
        opaqueCount++;
        if (y > maxOpaqueY) maxOpaqueY = y;
        const r = decoded.data[idx];
        const g = decoded.data[idx + 1];
        const b = decoded.data[idx + 2];
        if (g > 200 && r < 40 && b < 40) {
          pureGreenCount++;
        }
      }
    }
  }

  assert.ok(opaqueCount > 500, `Expected visible pet pixels, got ${opaqueCount}`);
  assert.equal(pureGreenCount, 0, 'Pure chroma green pixels must be completely removed');
  assert.ok(maxOpaqueY >= 188 && maxOpaqueY <= 196, `Expected bottom alignment near 194, got ${maxOpaqueY}`);
});

test('buildPrimarySheetPrompt injects approved preview visual anchor instructions when hasPreviewAnchor is true', () => {
  const promptWithAnchor = buildPrimarySheetPrompt({
    pet: {
      name: 'Thor',
      animalType: 'cachorro',
      accessories: ['coleira'],
      personality: 'eletrico',
      customDescription: 'Golden retriever filhote',
    },
    characterSheet: 'Golden retriever filhote fofo',
    palette: DEFAULT_PALETTES.cachorro,
    hasPreviewAnchor: true,
  });

  assert.match(promptWithAnchor, /APPROVED PIXEL ART PREVIEW ANCHOR/);
  assert.match(promptWithAnchor, /STRICT VISUAL MASTER ANCHOR/);

  const promptWithoutAnchor = buildPrimarySheetPrompt({
    pet: {
      name: 'Thor',
      animalType: 'cachorro',
      accessories: ['coleira'],
      personality: 'eletrico',
      customDescription: 'Golden retriever filhote',
    },
    characterSheet: 'Golden retriever filhote fofo',
    palette: DEFAULT_PALETTES.cachorro,
    hasPreviewAnchor: false,
  });

  assert.doesNotMatch(promptWithoutAnchor, /APPROVED PIXEL ART PREVIEW ANCHOR/);
});

test('previewQuota enforces max 2 free previews per visitor, deduplicates signatures, and formats captions', () => {
  const store = createMemoryStorage();
  const initial = readPreviewQuotaState(store);
  assert.equal(initial.usedCount, 0);
  assert.equal(initial.remainingCount, MAX_FREE_PREVIEWS_PER_VISITOR);
  assert.equal(canConsumeFreePreview(store), true);

  const after1 = recordFreePreviewGeneration(store);
  assert.equal(after1.usedCount, 1);
  assert.equal(after1.remainingCount, 1);
  assert.equal(after1.sessionId, initial.sessionId);

  const after2 = recordFreePreviewGeneration(store);
  assert.equal(after2.usedCount, 2);
  assert.equal(after2.remainingCount, 0);
  assert.equal(canConsumeFreePreview(store), false);

  const sigA = buildPreviewInputSignature({
    photos: [{ name: 'thor.jpg', base64: 'AAAABBBBCCCCDDDDEEEEFFFFGGGGHHHH' }],
    animalType: 'cachorro',
    accessories: ['coleira'],
    customDescription: 'mancha branca',
  });
  const sigB = buildPreviewInputSignature({
    photos: [{ name: 'thor.jpg', base64: 'AAAABBBBCCCCDDDDEEEEFFFFGGGGHHHH' }],
    animalType: 'cachorro',
    accessories: ['bandana'],
    customDescription: 'mancha branca',
  });
  assert.notEqual(sigA, sigB);

  assert.equal(
    formatPreviewCaption({
      packageType: 'individual',
      pet1: { name: 'Thor', personality: 'eletrico' },
    }),
    'Thor • brincalhão'
  );
  assert.equal(
    formatPreviewCaption({
      packageType: 'duo',
      pet1: { name: 'Thor', personality: 'carinhoso' },
      pet2: { name: 'Luna', personality: 'carinhoso' },
    }),
    'Thor & Luna • carinhoso'
  );

  const sessionStore = createMemoryStorage();
  saveOrderPreviewAnchors(
    'ord_123',
    {
      pet1: {
        previewId: 'prev_abc',
        spriteDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
        anchorBase64: 'iVBORw0KGgo=',
        anchorMimeType: 'image/png',
        width: 220,
        height: 180,
      },
    },
    sessionStore
  );
  const loaded = loadOrderPreviewAnchors('ord_123', sessionStore);
  assert.equal(loaded?.pet1?.previewId, 'prev_abc');
});
