import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import JSZip from 'jszip';
import { PNG } from 'pngjs';
import {
  ALL_DUO_PAIR_KEYS,
  ALL_TEMPLATE_ARCHETYPES,
  PERSONALITY_TEMPLATE_POSES,
  TEMPLATE_EXTENSIONS_ORDER,
  getArchetypeTemplateSheets,
  getDuoTumbleSheetSpec,
  getPersonalityTemplateSheetSpec,
  resolveDuoTumblePairKey,
  resolveTemplateArchetype,
} from '../api/_lib/poseTemplates.js';
import {
  TEMPLATE_FETCH_TIMEOUT_MS,
  fetchTemplateImageWithFallback,
  getClientArchetypeTemplateSheets,
  getClientLegacyLocomotionFallbackSpec,
  resolveClientDuoPairKey,
  resolveClientTemplateArchetype,
} from '../src/lib/templateLoader.js';
import {
  BASE_CORE_A_ANTI_MANNEQUIN_WARNING,
  CRITICAL_FULL_SHEET_RECOLOR_RULE,
  EXACT_SILHOUETTE_LEG_ANGLE_TRACE_RULE,
  GRAB_DANGLING_SILHOUETTE_RULE,
  RUN_A_SIDE_ANCHOR_RULE,
  RUN_B_CHAINING_RULE,
  STRICT_COAT_FIDELITY_RULE,
  STRICT_SIDE_PROFILE_90_RULE,
  WALK_B_CHAINING_RULE,
  buildDuoTumbleReskinPrompt,
  buildTemplateReskinPrompt,
} from '../api/_lib/spritePrompts.js';
import {
  HALF_CYCLE_LUMINANCE_MAX_DELTA,
  WALK_RUN_CLONE_SIMILARITY_THRESHOLD,
  compareHalfCycleLuminance,
  computeNormalizedAlphaMaskIoU,
  detectClippedSpriteFrames,
  detectClonedWalkRunFrames,
  detectGrayMannequinCells,
  detectUnrecoloredMannequinSheet,
  isExpectedDarkOrColoredPet,
  isExpectedGrayCoat,
  isUnrecoloredMannequin,
  measurePngDataUrlColorMetrics,
} from '../api/_lib/templateColorCheck.js';
import { sliceAndProcessSpriteSheet } from '../api/_lib/spriteProcessor.js';
import { DEFAULT_PALETTES, buildDefaultSpeciesProfile } from '../api/_lib/defaults.js';
import { buildOrderZipBuffer } from '../api/_lib/handlers/pipelinePackage.js';
import { buildWindowsEnginePs1 } from '../api/_lib/windowsEngine.js';
import type { BackendOrderInput, GeneratedSpriteAsset } from '../api/_lib/types.js';

function makeValidPngDataUrl(r = 180, g = 110, b = 50): string {
  const png = new PNG({ width: 16, height: 16 });
  for (let i = 0; i < 16 * 16; i++) {
    png.data[i * 4] = r;
    png.data[i * 4 + 1] = g;
    png.data[i * 4 + 2] = b;
    png.data[i * 4 + 3] = 255;
  }
  return `data:image/png;base64,${PNG.sync.write(png).toString('base64')}`;
}

test('Block 1: all 20 physical folders under public/templates/ exist on disk and are Git-preserved', () => {
  const root = path.resolve(process.cwd(), 'public', 'templates');
  assert.ok(fs.existsSync(root), 'public/templates directory must exist');

  const expectedDirs = [
    ...ALL_TEMPLATE_ARCHETYPES.map((arch) => path.join(root, arch)),
    ...ALL_TEMPLATE_ARCHETYPES.map((arch) => path.join(root, arch, 'personalities')),
    ...ALL_DUO_PAIR_KEYS.map((pair) => path.join(root, 'duo', pair)),
  ];

  assert.equal(expectedDirs.length, 20, 'Expected exactly 20 template folders');

  for (const dir of expectedDirs) {
    assert.ok(fs.existsSync(dir) && fs.statSync(dir).isDirectory(), `Missing folder: ${dir}`);
    const entries = fs.readdirSync(dir);
    assert.ok(
      entries.includes('.gitkeep') || entries.includes('README.txt'),
      `Folder ${dir} must contain .gitkeep or README.txt so Git tracks it`
    );
  }
});

test('Block 2a: universal archetype resolver maps all 8 species identically on backend and client', () => {
  const cases: Array<{
    input: Parameters<typeof resolveTemplateArchetype>[0];
    expected: (typeof ALL_TEMPLATE_ARCHETYPES)[number];
  }> = [
    { input: { animalType: 'gato' }, expected: 'quadruped_cat' },
    { input: { animalType: 'outro', customAnimalLabel: 'Gato Siamês' }, expected: 'quadruped_cat' },
    { input: { animalType: 'cachorro' }, expected: 'quadruped_dog' },
    { input: { animalType: 'outro', customAnimalLabel: 'Golden Retriever' }, expected: 'quadruped_dog' },
    { input: { animalType: 'outro', customAnimalLabel: 'Abelha' }, expected: 'flyer_insect' },
    { input: { animalType: 'outro', customAnimalLabel: 'Joaninha' }, expected: 'flyer_insect' },
    { input: { animalType: 'passaro', customAnimalLabel: 'Calopsita' }, expected: 'flyer_bird' },
    { input: { animalType: 'coelho', customAnimalLabel: 'Coelho Lop' }, expected: 'hopper_rabbit' },
    { input: { animalType: 'reptil', customAnimalLabel: 'Cobra Corn Snake' }, expected: 'crawler_snake' },
    { input: { animalType: 'reptil', customAnimalLabel: 'Tartaruga Jabuti' }, expected: 'crawler_turtle' },
    { input: { animalType: 'peixe', customAnimalLabel: 'Peixe Betta' }, expected: 'aquatic_fish' },
  ];

  for (const tc of cases) {
    assert.equal(resolveTemplateArchetype(tc.input), tc.expected);
    assert.equal(resolveClientTemplateArchetype(tc.input), tc.expected);
  }
});

test('Block 2b: manifest defines 4 split 2x2 walk/run sheets for quadruped_cat (4:3), 4x2 for quadruped_dog, 2x2 for others, and 4 personality packs', () => {
  assert.deepEqual(TEMPLATE_EXTENSIONS_ORDER, ['.png', '.jpg', '.jpeg']);

  // quadruped_cat: 4 split 2x2 sheets at native 4:3 (base_walk_a/b + base_run_a/b) => 8 sheets with personality
  const catSheets = getArchetypeTemplateSheets('quadruped_cat', 'carinhoso');
  const catClientSheets = getClientArchetypeTemplateSheets('quadruped_cat', 'carinhoso');
  assert.equal(catSheets.length, 8);
  assert.equal(catClientSheets.length, 8);
  assert.equal(catSheets[0].sheetKey, 'base_core_a', 'base_core_a MUST be strictly first so idle1 anchor is extracted first');

  const catByKey = new Map(catSheets.map((s) => [s.sheetKey, s]));
  assert.equal(catByKey.get('base_core_a')?.cols, 3);
  assert.equal(catByKey.get('base_core_a')?.rows, 3);
  assert.equal(catByKey.get('base_core_a')?.poses.length, 9);

  assert.equal(catByKey.get('base_core_b')?.cols, 3);
  assert.equal(catByKey.get('base_core_b')?.rows, 2);
  assert.equal(catByKey.get('base_core_b')?.poses.length, 6);

  assert.equal(catByKey.get('base_tap')?.cols, 2);
  assert.equal(catByKey.get('base_tap')?.rows, 2);
  assert.deepEqual(catByKey.get('base_tap')?.poses, ['tap1', 'tap2', 'tap3', 'tap4']);

  assert.equal(catByKey.get('base_walk_a')?.cols, 2);
  assert.equal(catByKey.get('base_walk_a')?.rows, 2);
  assert.equal(catByKey.get('base_walk_a')?.aspectRatio, '4:3');
  assert.deepEqual(catByKey.get('base_walk_a')?.poses, ['walk1', 'walk2', 'walk3', 'walk4']);
  assert.equal(catByKey.get('base_walk_a')?.publicBasePath, '/templates/quadruped_cat/base_walk_a');

  assert.equal(catByKey.get('base_walk_b')?.cols, 2);
  assert.equal(catByKey.get('base_walk_b')?.rows, 2);
  assert.equal(catByKey.get('base_walk_b')?.aspectRatio, '4:3');
  assert.deepEqual(catByKey.get('base_walk_b')?.poses, ['walk5', 'walk6', 'walk7', 'walk8']);
  assert.equal(catByKey.get('base_walk_b')?.publicBasePath, '/templates/quadruped_cat/base_walk_b');

  assert.equal(catByKey.get('base_run_a')?.cols, 2);
  assert.equal(catByKey.get('base_run_a')?.rows, 2);
  assert.equal(catByKey.get('base_run_a')?.aspectRatio, '4:3');
  assert.deepEqual(catByKey.get('base_run_a')?.poses, ['run1', 'run2', 'run3', 'run4']);
  assert.equal(catByKey.get('base_run_a')?.publicBasePath, '/templates/quadruped_cat/base_run_a');

  assert.equal(catByKey.get('base_run_b')?.cols, 2);
  assert.equal(catByKey.get('base_run_b')?.rows, 2);
  assert.equal(catByKey.get('base_run_b')?.aspectRatio, '4:3');
  assert.deepEqual(catByKey.get('base_run_b')?.poses, ['run5', 'run6', 'run7', 'run8']);
  assert.equal(catByKey.get('base_run_b')?.publicBasePath, '/templates/quadruped_cat/base_run_b');

  assert.equal(catByKey.get('personality')?.publicBasePath, '/templates/quadruped_cat/personalities/carinhoso');
  assert.deepEqual(catByKey.get('personality')?.poses, ['purr_rub', 'knead1', 'knead2', 'beg_hug']);

  // Client legacy fallback spec for quadruped_cat still resolves single-file base_walk / base_run when split PNGs are absent
  const legacyCatWalk = getClientLegacyLocomotionFallbackSpec('quadruped_cat', 'base_walk');
  assert.equal(legacyCatWalk.cols, 4);
  assert.equal(legacyCatWalk.rows, 2);
  assert.equal(legacyCatWalk.publicBasePath, '/templates/quadruped_cat/base_walk');

  // quadruped_dog: keeps single-file 4x2 walk1..walk8 & run1..run8 => 6 sheets
  const dogSheets = getArchetypeTemplateSheets('quadruped_dog', 'carinhoso');
  const dogClientSheets = getClientArchetypeTemplateSheets('quadruped_dog', 'carinhoso');
  assert.equal(dogSheets.length, 6);
  assert.equal(dogClientSheets.length, 6);
  const dogByKey = new Map(dogSheets.map((s) => [s.sheetKey, s]));
  assert.equal(dogByKey.get('base_walk')?.cols, 4);
  assert.equal(dogByKey.get('base_walk')?.rows, 2);
  assert.equal(dogByKey.get('base_walk')?.poses.length, 8);
  assert.equal(dogByKey.get('base_walk')?.poses[7], 'walk8');
  assert.equal(dogByKey.get('base_run')?.cols, 4);
  assert.equal(dogByKey.get('base_run')?.rows, 2);
  assert.equal(dogByKey.get('base_run')?.poses.length, 8);
  assert.equal(dogByKey.get('base_run')?.poses[7], 'run8');

  // Non-cat/dog archetypes: 2x2 walk1..walk4 & run1..run4
  for (const arch of ['flyer_insect', 'flyer_bird', 'hopper_rabbit', 'crawler_snake', 'crawler_turtle', 'aquatic_fish'] as const) {
    const sheets = getArchetypeTemplateSheets(arch, 'eletrico');
    const byKey = new Map(sheets.map((s) => [s.sheetKey, s]));
    assert.equal(byKey.get('base_walk')?.cols, 2);
    assert.equal(byKey.get('base_walk')?.rows, 2);
    assert.equal(byKey.get('base_walk')?.poses.length, 4);
    assert.equal(byKey.get('base_run')?.cols, 2);
    assert.equal(byKey.get('base_run')?.rows, 2);
    assert.equal(byKey.get('base_run')?.poses.length, 4);
  }

  // All 4 personality packs match expected 2x2 pose sets (including preguicoso -> dorminhoco alias)
  assert.deepEqual(PERSONALITY_TEMPLATE_POSES.carinhoso, ['purr_rub', 'knead1', 'knead2', 'beg_hug']);
  assert.deepEqual(PERSONALITY_TEMPLATE_POSES.brabo, ['hiss', 'bite', 'scratch_prep', 'scratch']);
  assert.deepEqual(PERSONALITY_TEMPLATE_POSES.eletrico, ['stalk', 'sprint', 'flip', 'spin_jump']);
  assert.deepEqual(PERSONALITY_TEMPLATE_POSES.dorminhoco, ['yawn', 'loaf', 'drowsy_sit', 'deep_sleep']);

  assert.equal(
    getPersonalityTemplateSheetSpec('quadruped_cat', 'preguicoso')?.publicBasePath,
    '/templates/quadruped_cat/personalities/dorminhoco'
  );

  // 'personalizado' MUST NOT load a fixed personality template sheet (7 base sheets for quadruped_cat)
  assert.equal(getPersonalityTemplateSheetSpec('quadruped_cat', 'personalizado'), null);
  assert.equal(getArchetypeTemplateSheets('quadruped_cat', 'personalizado').length, 7);
  assert.equal(getClientArchetypeTemplateSheets('quadruped_cat', 'personalizado').length, 7);
});

test('Block 2c: fetchTemplateImageWithFallback tries .png -> .jpg -> .jpeg, rejects SPA text/html 200 fallbacks, and validates magic bytes', async () => {
  const pngBytes = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(128, 1)]);
  const jpgBytes = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(128, 2)]);
  const htmlBytes = Buffer.from('<!doctype html><html><body>SPA Fallback</body></html>'.repeat(4));

  // Case 1: .png returns SPA 200 text/html, .jpg returns 404, .jpeg returns valid JPEG
  const calls1: string[] = [];
  const mockFetch1 = (async (input: RequestInfo | URL) => {
    const url = String(input);
    calls1.push(url);
    if (url.endsWith('.png')) {
      return new Response(htmlBytes, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
    }
    if (url.endsWith('.jpg')) {
      return new Response('Not Found', { status: 404 });
    }
    return new Response(jpgBytes, { status: 200, headers: { 'content-type': 'image/jpeg' } });
  }) as typeof fetch;

  const res1 = await fetchTemplateImageWithFallback('/templates/quadruped_cat/base_core_a', mockFetch1);
  assert.deepEqual(calls1, [
    '/templates/quadruped_cat/base_core_a.png',
    '/templates/quadruped_cat/base_core_a.jpg',
    '/templates/quadruped_cat/base_core_a.jpeg',
  ]);
  assert.ok(res1);
  assert.equal(res1.mimeType, 'image/jpeg');
  assert.equal(res1.extension, '.jpeg');
  assert.equal(res1.base64, jpgBytes.toString('base64'));

  // Case 2: .png returns valid PNG immediately (stops on first match)
  const calls2: string[] = [];
  const mockFetch2 = (async (input: RequestInfo | URL) => {
    const url = String(input);
    calls2.push(url);
    return new Response(pngBytes, { status: 200, headers: { 'content-type': 'image/png' } });
  }) as typeof fetch;

  const res2 = await fetchTemplateImageWithFallback('/templates/quadruped_cat/base_walk', mockFetch2);
  assert.deepEqual(calls2, ['/templates/quadruped_cat/base_walk.png']);
  assert.ok(res2);
  assert.equal(res2.mimeType, 'image/png');
  assert.equal(res2.extension, '.png');

  // Case 3: Fake image/png header with HTML/corrupt bytes MUST be rejected -> returns null (safe textual fallback)
  const mockFetch3 = (async () => {
    return new Response(htmlBytes, { status: 200, headers: { 'content-type': 'image/png' } });
  }) as typeof fetch;

  const res3 = await fetchTemplateImageWithFallback('/templates/quadruped_dog/base_core_a', mockFetch3);
  assert.equal(res3, null);

  // Case 4: Stalled template fetch MUST abort at timeoutMs (default 8000ms) and resolve to null without ever hanging
  assert.equal(TEMPLATE_FETCH_TIMEOUT_MS, 8000);
  let abortCount = 0;
  const stalledFetch = ((_url: RequestInfo | URL, init?: RequestInit) => {
    return new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        abortCount++;
        const err = new Error('Aborted');
        err.name = 'AbortError';
        reject(err);
      });
    });
  }) as typeof fetch;

  const t0 = Date.now();
  const res4 = await fetchTemplateImageWithFallback('/templates/quadruped_dog/base_walk', stalledFetch, 60);
  const elapsedMs = Date.now() - t0;
  assert.equal(res4, null);
  assert.equal(abortCount, 3, 'All 3 extension probes (.png, .jpg, .jpeg) must abort cleanly on timeout');
  assert.ok(elapsedMs < 2000, `Expected fast abort across 3 extensions, took ${elapsedMs}ms`);
});

test('Block 3 & 4a: Duo pair resolver and faithful Template / Duo Tumble Reskin prompts obey all locks', () => {
  // Duo pair keys (order-independent)
  assert.equal(resolveDuoTumblePairKey('quadruped_cat', 'quadruped_cat'), 'cat_cat');
  assert.equal(resolveDuoTumblePairKey('quadruped_dog', 'quadruped_dog'), 'dog_dog');
  assert.equal(resolveDuoTumblePairKey('quadruped_cat', 'quadruped_dog'), 'cat_dog');
  assert.equal(resolveDuoTumblePairKey('quadruped_dog', 'quadruped_cat'), 'cat_dog');
  assert.equal(resolveDuoTumblePairKey('quadruped_cat', 'hopper_rabbit'), 'generic_quadruped');
  assert.equal(resolveDuoTumblePairKey('quadruped_cat', 'flyer_insect'), null);
  assert.equal(resolveDuoTumblePairKey('quadruped_dog', 'aquatic_fish'), null);
  assert.equal(resolveClientDuoPairKey('quadruped_dog', 'quadruped_cat'), 'cat_dog');
  assert.equal(resolveClientDuoPairKey('flyer_bird', 'crawler_snake'), null);

  const tumbleSpec = getDuoTumbleSheetSpec('cat_cat');
  assert.equal(tumbleSpec.publicBasePath, '/templates/duo/cat_cat/tumble');
  assert.deepEqual(tumbleSpec.poses, ['tumble1', 'tumble2', 'tumble3', 'tumble4']);

  // Block 3: Template reskin prompt (with IMAGE 3 anchor) on 2x2 base_walk_a
  const catProfile = buildDefaultSpeciesProfile('gato', 'Gato');
  const walkSpec = getArchetypeTemplateSheets('quadruped_cat', 'carinhoso').find(
    (s) => s.sheetKey === 'base_walk_a'
  )!;
  const reskinPrompt = buildTemplateReskinPrompt({
    pet: {
      name: 'Mimi',
      animalType: 'gato',
      personality: 'carinhoso',
      accessories: ['coleira'],
      selectedAccessory: 'coleira',
    },
    characterSheet: 'Gata siamesa de pelagem creme lisa sem listras',
    palette: DEFAULT_PALETTES.gato,
    templateSpec: walkSpec,
    speciesProfile: catProfile,
    hasAnchorSprite: true,
  });
  assert.ok(reskinPrompt.includes('IMAGE 1 is the MASTER POSE & GRID TEMPLATE (2 columns x 2 rows = 4 cells)'));
  assert.ok(reskinPrompt.includes('IMAGE 2 is the CUSTOMER\'S REAL PET PHOTO'));
  assert.ok(reskinPrompt.includes('IMAGE 3 is the APPROVED 16-BIT PIXEL ART ANCHOR SPRITE'));
  assert.ok(reskinPrompt.includes('#E6E6E6'));
  assert.ok(reskinPrompt.includes('#FF00FF'));
  assert.ok(reskinPrompt.includes('ACCESSORY LOCK'));
  assert.ok(reskinPrompt.includes('Row 2, Col 2 = walk4'));
  assert.ok(reskinPrompt.includes(EXACT_SILHOUETTE_LEG_ANGLE_TRACE_RULE));
  assert.ok(reskinPrompt.includes(STRICT_COAT_FIDELITY_RULE));

  // Block 4: Duo tumble reskin prompt (two distinct gray mannequins)
  const tumblePrompt = buildDuoTumbleReskinPrompt({
    pet1: { name: 'Mimi', animalType: 'gato', personality: 'carinhoso', accessories: [] },
    pet2: { name: 'Thor', animalType: 'gato', personality: 'eletrico', accessories: [] },
    palette1: DEFAULT_PALETTES.gato,
    palette2: DEFAULT_PALETTES.gato,
  });
  assert.ok(tumblePrompt.includes('VERY LIGHT WHITE-GRAY mannequin is PET 1'));
  assert.ok(tumblePrompt.includes('MEDIUM-GRAY mannequin is PET 2'));
  assert.ok(tumblePrompt.includes('IMAGE 2 is PET 1 (Mimi)'));
  assert.ok(tumblePrompt.includes('IMAGE 3 is PET 2 (Thor)'));
  assert.ok(tumblePrompt.includes('#FF00FF'));
  assert.ok(tumblePrompt.includes('tumble4'));
});

test('Block 4b: ZIP packager NEVER includes sprites/extras/tumble*.png for 1-pet individual orders, and packages them for 2-pet Duo orders', async () => {
  const sampleDataUrl = makeValidPngDataUrl();
  const tumbleExtras: GeneratedSpriteAsset[] = [
    { name: 'tumble1', dataUrl: sampleDataUrl, width: 16, height: 16, bottomY: 16, sheet: 'tumble' },
    { name: 'tumble2', dataUrl: sampleDataUrl, width: 16, height: 16, bottomY: 16, sheet: 'tumble' },
    { name: 'tumble3', dataUrl: sampleDataUrl, width: 16, height: 16, bottomY: 16, sheet: 'tumble' },
    { name: 'tumble4', dataUrl: sampleDataUrl, width: 16, height: 16, bottomY: 16, sheet: 'tumble' },
  ];

  // 1-pet individual order MUST NEVER include sprites/extras even if extras array is accidentally supplied
  const singleOrder: BackendOrderInput = {
    orderNumber: 'PP-2026-SOLO',
    packageType: 'individual',
    pets: [
      {
        name: 'Mimi',
        animalType: 'gato',
        personality: 'carinhoso',
        accessories: [],
      },
    ],
    toys: ['ball'],
    generatedSprites: {
      pet1: [{ name: 'idle1', dataUrl: sampleDataUrl, width: 16, height: 16, bottomY: 16, sheet: 'base_core_a' }],
      extras: tumbleExtras,
    },
  };
  const soloZip = await JSZip.loadAsync(await buildOrderZipBuffer(singleOrder));
  const soloPaths = Object.keys(soloZip.files);
  assert.equal(
    soloPaths.some((p) => p.includes('extras') || p.includes('tumble')),
    false,
    `Single-pet ZIP must NEVER contain sprites/extras or tumble files; found: ${soloPaths.filter((p) => p.includes('tumble') || p.includes('extras')).join(', ')}`
  );

  // 2-pet Duo order MUST package sprites/extras/tumble1.png..tumble4.png
  const duoOrder: BackendOrderInput = {
    orderNumber: 'PP-2026-DUO-TUMBLE',
    packageType: 'duo',
    pets: [
      { name: 'Mimi', animalType: 'gato', personality: 'carinhoso', accessories: [] },
      { name: 'Thor', animalType: 'gato', personality: 'eletrico', accessories: [] },
    ],
    toys: ['ball'],
    generatedSprites: {
      pet1: [{ name: 'idle1', dataUrl: sampleDataUrl, width: 16, height: 16, bottomY: 16, sheet: 'base_core_a' }],
      pet2: [{ name: 'idle1', dataUrl: sampleDataUrl, width: 16, height: 16, bottomY: 16, sheet: 'base_core_a' }],
      extras: tumbleExtras,
    },
  };
  const duoZip = await JSZip.loadAsync(await buildOrderZipBuffer(duoOrder));
  for (let i = 1; i <= 4; i++) {
    assert.ok(
      duoZip.file(`sprites/extras/tumble${i}.png`),
      `Duo ZIP must include sprites/extras/tumble${i}.png`
    );
  }
});

test('Block 5: Windows C# 5.0 engine supports 8-frame walk/run, tap1..4, all 4 personality packs, and Duo-only TumbleForm', () => {
  const ps1 = buildWindowsEnginePs1();

  for (const snippet of [
    // 8-frame walk/run & tap1..4 fallbacks
    'map["walk8"] = new string[]',
    'map["run8"] = new string[]',
    'map["tap1"] = new string[]',
    'map["tap4"] = new string[]',
    'private string[] TapFrames;',
    'private string GetCurrentTapFrameKey()',
    // All 4 personality packs (carinhoso, brabo, eletrico, dorminhoco/preguicoso)
    'map["purr_rub"] = new string[]',
    'map["knead1"] = new string[]',
    'map["knead2"] = new string[]',
    'map["beg_hug"] = new string[]',
    'map["yawn"] = new string[]',
    'map["loaf"] = new string[]',
    'map["drowsy_sit"] = new string[]',
    'map["deep_sleep"] = new string[]',
    'State == "purr_rub"',
    'State == "knead"',
    'State == "beg_hug"',
    'State == "yawn"',
    'State == "loaf"',
    'State == "drowsy_sit"',
    'HasSprite("deep_sleep")',
    'HasSprite("yawn")',
    // Duo-only TumbleForm
    'internal class TumbleForm : Form',
    'internal void HideTumble()',
    'Path.Combine(Path.Combine(baseDir, "sprites"), "extras")',
    'if (pets.Count > 1)',
    'internal void TriggerDuoTumbleCatch(PetForm chaser, PetForm runner)',
    'private void CompleteDuoTumbleForm()',
  ]) {
    assert.ok(ps1.includes(snippet), `Missing Block 5 Windows C# 5.0 engine feature: ${snippet}`);
  }
});

test('Anti-mannequin guard: CRITICAL FULL-SHEET RECOLOR RULE in reskin prompts + targeted retry + post-crop PNG color detection', () => {
  const catProfile = buildDefaultSpeciesProfile('gato', 'Gato');
  const dorminhocoSpec = getPersonalityTemplateSheetSpec('quadruped_cat', 'dorminhoco')!;
  const walkSpec = getArchetypeTemplateSheets('quadruped_cat', 'dorminhoco').find(
    (s) => s.sheetKey === 'base_walk_a'
  )!;

  // 1. Exact CRITICAL FULL-SHEET RECOLOR RULE present on BOTH base sheets and personality sheets
  const basePrompt = buildTemplateReskinPrompt({
    pet: { name: 'Mostarda', animalType: 'gato', personality: 'dorminhoco', accessories: [] },
    characterSheet: 'Gato laranja tigrado.',
    palette: DEFAULT_PALETTES.gato,
    templateSpec: walkSpec,
    speciesProfile: catProfile,
    hasAnchorSprite: true,
  });
  const persPrompt = buildTemplateReskinPrompt({
    pet: { name: 'Mostarda', animalType: 'gato', personality: 'dorminhoco', accessories: [] },
    characterSheet: 'Gato laranja tigrado.',
    palette: DEFAULT_PALETTES.gato,
    templateSpec: dorminhocoSpec,
    speciesProfile: catProfile,
    hasAnchorSprite: true,
  });
  assert.ok(basePrompt.includes(CRITICAL_FULL_SHEET_RECOLOR_RULE));
  assert.ok(persPrompt.includes(CRITICAL_FULL_SHEET_RECOLOR_RULE));
  assert.ok(
    persPrompt.includes(
      'CRITICAL FULL-SHEET RECOLOR RULE: You MUST replace the light-gray mannequin fur in EVERY SINGLE CELL of the grid (especially top-left cell #1 as well as all other cells). ZERO cells may remain light-gray like IMAGE 1. Double-check that every single pose in the sheet has the exact same coat colors, spots/stripes, and markings as IMAGE 2 / IMAGE 3.'
    )
  );

  // 2. Targeted retry prompt reinforces the exact suspect pose ('yawn') against idle1 anchor
  const retryPrompt = buildTemplateReskinPrompt({
    pet: { name: 'Mostarda', animalType: 'gato', personality: 'dorminhoco', accessories: [] },
    characterSheet: 'Gato laranja tigrado.',
    palette: DEFAULT_PALETTES.gato,
    templateSpec: dorminhocoSpec,
    speciesProfile: catProfile,
    hasAnchorSprite: true,
    recolorRetryPoses: ['yawn'],
  });
  assert.ok(retryPrompt.includes('MANDATORY RECOLOR CORRECTION FOR POSE(S) [yawn]'));
  assert.ok(retryPrompt.includes('idle1 anchor sprite (IMAGE 3)'));

  // 3. Real PNG pixel measurement + detection on exact reported "dorminhoco" case (yawn gray, 3 siblings orange)
  const orangePng = makeValidPngDataUrl(228, 138, 56); // Orange tabby fur (high saturation > 0.18)
  const lightGrayMannequinPng = makeValidPngDataUrl(196, 196, 198); // Light-gray mannequin (sat ~0.01, brightness ~0.78)
  const darkShadowPng = makeValidPngDataUrl(38, 38, 40); // Dark black/charcoal silhouette (brightness ~0.16)

  const idleOrangeMetrics = measurePngDataUrlColorMetrics(orangePng)!;
  const yawnGrayMetrics = measurePngDataUrlColorMetrics(lightGrayMannequinPng)!;
  const darkMetrics = measurePngDataUrlColorMetrics(darkShadowPng)!;

  assert.ok(idleOrangeMetrics.meanSaturation > 0.18, 'Orange pet anchor must exceed 0.18 saturation');
  assert.ok(yawnGrayMetrics.meanSaturation < 0.08, 'Light-gray mannequin must be below 0.08 saturation');
  assert.ok(
    yawnGrayMetrics.meanBrightness >= 0.42 && yawnGrayMetrics.meanBrightness <= 0.92,
    'Light-gray mannequin brightness must fall in mannequin range'
  );

  // Case A: Colored orange pet + 1 gray mannequin cell ('yawn') + 3 colored siblings -> flags ['yawn']
  const detected = detectGrayMannequinCells({
    anchorSaturation: idleOrangeMetrics.meanSaturation,
    cells: [
      { name: 'yawn', ...yawnGrayMetrics },
      { name: 'loaf', ...idleOrangeMetrics },
      { name: 'drowsy_sit', ...idleOrangeMetrics },
      { name: 'deep_sleep', ...idleOrangeMetrics },
    ],
  });
  assert.equal(detected.anchorIsColored, true);
  assert.deepEqual(detected.suspectPoses, ['yawn']);
  assert.equal(detected.coloredSiblingCount, 3);

  // Case B: All 4 cells colored properly -> zero retry
  const cleanSheet = detectGrayMannequinCells({
    anchorSaturation: idleOrangeMetrics.meanSaturation,
    cells: [
      { name: 'yawn', ...idleOrangeMetrics },
      { name: 'loaf', ...idleOrangeMetrics },
      { name: 'drowsy_sit', ...idleOrangeMetrics },
      { name: 'deep_sleep', ...idleOrangeMetrics },
    ],
  });
  assert.deepEqual(cleanSheet.suspectPoses, []);

  // Case C: Naturally gray/white pet (idle1 saturation <= 0.18) -> NEVER triggers false retry
  const naturallyGrayPet = detectGrayMannequinCells({
    anchorSaturation: yawnGrayMetrics.meanSaturation,
    cells: [
      { name: 'yawn', ...yawnGrayMetrics },
      { name: 'loaf', ...idleOrangeMetrics },
    ],
  });
  assert.equal(naturallyGrayPet.anchorIsColored, false);
  assert.deepEqual(naturallyGrayPet.suspectPoses, []);

  // Case D: Dark silhouette cell (not light-gray mannequin) -> NOT flagged as mannequin
  const darkCellCheck = detectGrayMannequinCells({
    anchorSaturation: idleOrangeMetrics.meanSaturation,
    cells: [
      { name: 'yawn', ...darkMetrics },
      { name: 'loaf', ...idleOrangeMetrics },
      { name: 'drowsy_sit', ...idleOrangeMetrics },
      { name: 'deep_sleep', ...idleOrangeMetrics },
    ],
  });
  assert.deepEqual(darkCellCheck.suspectPoses, []);
});

test('2x2 Walk/Run Locks, Dangling Grab Lock, Anti-Clone IoU Validator, and Narrow-Frame Cropper Preservation', () => {
  const catProfile = buildDefaultSpeciesProfile('gato', 'Gato');
  const catSheets = getArchetypeTemplateSheets('quadruped_cat', 'eletrico');
  const byKey = new Map(catSheets.map((s) => [s.sheetKey, s]));

  // 1. All 4 split walk/run sheets inject STRICT 90-DEGREE SIDE PROFILE + EXACT SILHOUETTE & LEG-ANGLE TRACE + STRICT COAT FIDELITY
  for (const key of ['base_walk_a', 'base_walk_b', 'base_run_a', 'base_run_b'] as const) {
    const prompt = buildTemplateReskinPrompt({
      pet: { name: 'Luna', animalType: 'gato', personality: 'eletrico', accessories: [] },
      characterSheet: 'Gata siamesa creme com orelhas e pontas chocolate.',
      palette: DEFAULT_PALETTES.gato,
      templateSpec: byKey.get(key)!,
      speciesProfile: catProfile,
      hasAnchorSprite: true,
      anchorPoseLabel: key === 'base_run_a' || key === 'base_walk_b' ? 'walk1' : key === 'base_run_b' ? 'run1' : 'idle1',
    });
    assert.ok(prompt.includes(STRICT_SIDE_PROFILE_90_RULE), `${key} missing strict 90-degree side profile rule`);
    assert.ok(prompt.includes(EXACT_SILHOUETTE_LEG_ANGLE_TRACE_RULE), `${key} missing silhouette trace rule`);
    assert.ok(prompt.includes(STRICT_COAT_FIDELITY_RULE), `${key} missing strict coat fidelity rule`);
    if (key === 'base_run_a') {
      assert.ok(prompt.includes(RUN_A_SIDE_ANCHOR_RULE), 'base_run_a chained from walk1 must inject RUN_A_SIDE_ANCHOR_RULE');
    }
  }

  // 1b. Verify quadruped_cat/base_core_b.png grab cell has ZERO leftover hand pixels above the cat's arched back
  const coreBPath = path.join(process.cwd(), 'public', 'templates', 'quadruped_cat', 'base_core_b.png');
  const coreBPng = PNG.sync.read(fs.readFileSync(coreBPath));
  const bgR = coreBPng.data[0];
  const bgG = coreBPng.data[1];
  const bgB = coreBPng.data[2];
  let strayHandPixels = 0;
  for (let y = 378; y <= 400; y++) {
    for (let x = 120; x <= 195; x++) {
      const idx = (y * coreBPng.width + x) * 4;
      const dist =
        Math.abs(coreBPng.data[idx] - bgR) +
        Math.abs(coreBPng.data[idx + 1] - bgG) +
        Math.abs(coreBPng.data[idx + 2] - bgB);
      if (dist > 15) strayHandPixels++;
    }
  }
  assert.equal(strayHandPixels, 0, `Expected 0 stray hand pixels above grab back in base_core_b.png, found ${strayHandPixels}`);

  // 2. base_core_b injects the dangling grab lock (Cell 4, bottom-left, never upright)
  const coreBPrompt = buildTemplateReskinPrompt({
    pet: { name: 'Luna', animalType: 'gato', personality: 'eletrico', accessories: [] },
    characterSheet: 'Gata siamesa.',
    palette: DEFAULT_PALETTES.gato,
    templateSpec: byKey.get('base_core_b')!,
    speciesProfile: catProfile,
    hasAnchorSprite: true,
  });
  assert.ok(coreBPrompt.includes(GRAB_DANGLING_SILHOUETTE_RULE), 'base_core_b missing GRAB_DANGLING_SILHOUETTE_RULE');
  assert.ok(coreBPrompt.includes('Cell 4 (`grab`, bottom-left)'), 'base_core_b must lock Cell 4 grab pose');

  // 3. cloneRetry reinforces bent lifted front paw on walk2 and crossed legs under belly on walk3
  const cloneRetryPrompt = buildTemplateReskinPrompt({
    pet: { name: 'Luna', animalType: 'gato', personality: 'eletrico', accessories: [] },
    characterSheet: 'Gata siamesa.',
    palette: DEFAULT_PALETTES.gato,
    templateSpec: byKey.get('base_walk_a')!,
    speciesProfile: catProfile,
    hasAnchorSprite: true,
    cloneRetry: true,
  });
  assert.ok(cloneRetryPrompt.includes('MANDATORY ANTI-CLONE CORRECTION'));
  assert.ok(cloneRetryPrompt.includes('walk2 MUST clearly show the front paw lifted and bent forward off the ground'));
  assert.ok(cloneRetryPrompt.includes('walk3 MUST clearly show the legs crossed tightly underneath the belly'));

  // 4. Anti-clone normalized alpha-mask IoU validator (> 0.93 triggers; genuinely distinct silhouettes pass)
  assert.equal(WALK_RUN_CLONE_SIMILARITY_THRESHOLD, 0.93);

  function makeSilhouettePng(rects: Array<[number, number, number, number]>): { buf: Buffer; dataUrl: string } {
    const png = new PNG({ width: 64, height: 64 });
    for (const [x0, y0, w, h] of rects) {
      for (let y = y0; y < y0 + h; y++) {
        for (let x = x0; x < x0 + w; x++) {
          if (x < 0 || x >= 64 || y < 0 || y >= 64) continue;
          const idx = (y * 64 + x) << 2;
          png.data[idx] = 220;
          png.data[idx + 1] = 140;
          png.data[idx + 2] = 60;
          png.data[idx + 3] = 255;
        }
      }
    }
    const buf = PNG.sync.write(png);
    return { buf, dataUrl: `data:image/png;base64,${buf.toString('base64')}` };
  }

  // Cloned stiff cat (same silhouette, slightly shifted horizontally in canvas -> normalized IoU = 1.0 > 0.93)
  const stiffA = makeSilhouettePng([[16, 20, 30, 18], [18, 38, 6, 16], [38, 38, 6, 16]]);
  const stiffB = makeSilhouettePng([[19, 20, 30, 18], [21, 38, 6, 16], [41, 38, 6, 16]]);
  const stiffC = makeSilhouettePng([[15, 20, 30, 18], [17, 38, 6, 16], [37, 38, 6, 16]]);

  assert.equal(computeNormalizedAlphaMaskIoU(stiffA.buf, stiffB.buf), 1);
  const clonedCheck = detectClonedWalkRunFrames([
    { name: 'walk1', dataUrl: stiffA.dataUrl },
    { name: 'walk2', dataUrl: stiffB.dataUrl },
    { name: 'walk3', dataUrl: stiffC.dataUrl },
    { name: 'walk4', dataUrl: stiffA.dataUrl },
  ]);
  assert.equal(clonedCheck.isCloned, true);
  assert.ok(clonedCheck.minPairSimilarity > 0.93);

  // Genuine varied 3-phase walk: wide stride -> lifted bent front paw -> narrow passing under belly
  const walk1 = makeSilhouettePng([[14, 22, 34, 16], [10, 38, 7, 18], [44, 38, 7, 18]]);
  const walk2 = makeSilhouettePng([[16, 20, 32, 16], [42, 30, 12, 8], [18, 36, 7, 20]]);
  const walk3 = makeSilhouettePng([[20, 22, 24, 16], [28, 38, 8, 18]]);

  const variedCheck = detectClonedWalkRunFrames([
    { name: 'walk1', dataUrl: walk1.dataUrl },
    { name: 'walk2', dataUrl: walk2.dataUrl },
    { name: 'walk3', dataUrl: walk3.dataUrl },
    { name: 'walk4', dataUrl: walk1.dataUrl },
  ]);
  assert.equal(variedCheck.isCloned, false);
  assert.ok(variedCheck.minPairSimilarity < 0.93);

  // 5. Cropper preserves narrower passing frames (walk3 / run4) without discarding or overwriting them
  const sheetPng = new PNG({ width: 240, height: 180 });
  // Fill pure #FF00FF magenta background
  for (let i = 0; i < 240 * 180; i++) {
    sheetPng.data[i * 4] = 255;
    sheetPng.data[i * 4 + 1] = 0;
    sheetPng.data[i * 4 + 2] = 255;
    sheetPng.data[i * 4 + 3] = 255;
  }
  const paintRect = (x0: number, y0: number, w: number, h: number, r: number, g: number, b: number) => {
    for (let y = y0; y < y0 + h; y++) {
      for (let x = x0; x < x0 + w; x++) {
        const idx = (y * 240 + x) << 2;
        sheetPng.data[idx] = r;
        sheetPng.data[idx + 1] = g;
        sheetPng.data[idx + 2] = b;
        sheetPng.data[idx + 3] = 255;
      }
    }
  };
  // Cell 1 (walk1): wide (68x48)
  paintRect(24, 24, 68, 48, 220, 140, 60);
  // Cell 2 (walk2): medium (60x48)
  paintRect(148, 24, 60, 48, 220, 140, 60);
  // Cell 3 (walk3): intentionally NARROW passing silhouette (32x52, < 50% width of walk1)
  paintRect(44, 112, 32, 52, 220, 140, 60);
  // Cell 4 (walk4): wide (66x48)
  paintRect(146, 116, 66, 48, 220, 140, 60);

  const slicedResult = sliceAndProcessSpriteSheet({
    imageBuffer: PNG.sync.write(sheetPng),
    cols: 2,
    rows: 2,
    poseNames: ['walk1', 'walk2', 'walk3', 'walk4'],
    sheet: 'base_walk_a',
  });
  const sliced = slicedResult.sprites;
  assert.equal(sliced.length, 4);
  const slicedWalk3 = sliced.find((s) => s.name === 'walk3')!;
  assert.ok(slicedWalk3, 'walk3 must be preserved by cropper');
  assert.ok(slicedWalk3.dataUrl !== sliced[0].dataUrl, 'narrow walk3 must NOT be overwritten with walk1');
});

test('Vercel ESM isolation: api/_lib/poseTemplates.ts and templateColorCheck.ts have zero /src imports and .js extensions on relative imports', () => {
  for (const fname of ['poseTemplates.ts', 'templateColorCheck.ts']) {
    const filePath = path.resolve(process.cwd(), 'api', '_lib', fname);
    const content = fs.readFileSync(filePath, 'utf8');
    assert.equal(/from\s+['"][^'"]*\/src\//.test(content), false, `Must not import from /src inside api/_lib/${fname}`);
    const relImports = [...content.matchAll(/from\s+['"](\.[^'"]+)['"]/g)].map((m) => m[1]);
    for (const imp of relImports) {
      assert.ok(imp.endsWith('.js'), `Relative import "${imp}" in api/_lib/${fname} must end with .js`);
    }
  }
});

test('Real-palette anti-mannequin validator (tuxedo/black/colored vs pure white), half-cycle luminance guard, and base_core_a/walk_b/run_b prompts', () => {
  // Helper: draw 32x32 sprite with 1px dark outline (#141418) around a 20x20 body
  function makeOutlinedBodyPng(
    bodyColorFn: (x: number, y: number) => [number, number, number]
  ): string {
    const png = new PNG({ width: 32, height: 32 });
    for (let y = 6; y <= 25; y++) {
      for (let x = 6; x <= 25; x++) {
        const idx = (y * 32 + x) << 2;
        const isOutline = x === 6 || x === 25 || y === 6 || y === 25;
        const [r, g, b] = isOutline ? [20, 20, 24] : bodyColorFn(x, y);
        png.data[idx] = r;
        png.data[idx + 1] = g;
        png.data[idx + 2] = b;
        png.data[idx + 3] = 255;
      }
    }
    return `data:image/png;base64,${PNG.sync.write(png).toString('base64')}`;
  }

  // 1. Real-palette classification NEVER depends on generated idle1
  assert.equal(
    isExpectedDarkOrColoredPet({
      palette: { primary: '#1e2028', secondary: '#f8fafc', accent: '#22c55e' },
      characterSheet: 'Gato frajola preto e branco com peito branco e dorso preto.',
    }),
    true,
    'Tuxedo/frajola cat MUST be recognized as expectedDarkOrColored'
  );
  assert.equal(
    isExpectedDarkOrColoredPet({
      palette: { primary: '#d97706', secondary: '#fef3c7', accent: '#16a34a' },
      characterSheet: 'Gato laranja tigrado.',
    }),
    true,
    'Orange tabby cat MUST be recognized as expectedDarkOrColored'
  );
  assert.equal(
    isExpectedDarkOrColoredPet({
      palette: { primary: '#f8fafc', secondary: '#e5e7eb', accent: '#60a5fa' },
      characterSheet: 'Gato 100% branco liso sem manchas.',
    }),
    false,
    'Solid 100% pure white cat MUST NOT trigger anti-mannequin false positive'
  );

  // 2. Unpainted white/light-gray mannequin sprite with 1px black outline
  const blankMannequinPng = makeOutlinedBodyPng(() => [232, 232, 236]);
  // Painted tuxedo (frajola) cat: rich dark charcoal body (lum ~ 62) with white chest patch (lum ~ 242)
  const paintedTuxedoPng = makeOutlinedBodyPng((x, y) =>
    y >= 17 && x >= 12 && x <= 19 ? [242, 242, 245] : [60, 62, 68]
  );
  // Washed-out gray torso cat (like broken run5..8 where torso stayed gray lum ~ 155)
  const paleGrayTorsoPng = makeOutlinedBodyPng(() => [156, 156, 160]);
  // Painted orange tabby cat
  const paintedOrangePng = makeOutlinedBodyPng(() => [226, 134, 54]);

  assert.equal(
    isUnrecoloredMannequin(blankMannequinPng, true),
    true,
    'Blank white mannequin with 1px black outline MUST fail isUnrecoloredMannequin for tuxedo/black/colored pets'
  );
  assert.equal(
    isUnrecoloredMannequin(blankMannequinPng, false),
    false,
    'Solid 100% white pet MUST pass isUnrecoloredMannequin'
  );
  assert.equal(
    isUnrecoloredMannequin(paintedTuxedoPng, true),
    false,
    'Properly painted black-and-white tuxedo cat MUST pass isUnrecoloredMannequin'
  );
  assert.equal(
    isUnrecoloredMannequin(paintedOrangePng, true),
    false,
    'Properly painted orange cat MUST pass isUnrecoloredMannequin'
  );

  // 3. Entire base_core_a (9 poses) coming out blank white for a tuxedo cat -> sheetAverageFailed & validAnchorPoseName === null
  const blankMetrics = measurePngDataUrlColorMetrics(blankMannequinPng)!;
  const tuxedoMetrics = measurePngDataUrlColorMetrics(paintedTuxedoPng)!;
  const paleGrayMetrics = measurePngDataUrlColorMetrics(paleGrayTorsoPng)!;

  assert.ok(blankMetrics.brightNeutralRatio > 0.78);
  assert.ok(blankMetrics.darkFurRatio < 0.08);
  assert.ok(blankMetrics.coloredRatio < 0.06);
  assert.ok(tuxedoMetrics.darkFurRatio > 0.5, 'Tuxedo cat must show strong darkFurRatio');

  const allBlankCoreA = detectUnrecoloredMannequinSheet({
    expectedDarkOrColored: true,
    sheet: 'base_core_a',
    cells: ['idle1', 'idle2', 'idle3', 'happy1', 'happy2', 'happy3', 'sleep1', 'sleep2', 'stretch1'].map(
      (name) => ({ name, ...blankMetrics })
    ),
  });
  assert.equal(allBlankCoreA.failedRecolor, true);
  assert.equal(allBlankCoreA.sheetAverageFailed, true);
  assert.equal(allBlankCoreA.idle1PassedMannequinCheck, false);
  assert.equal(allBlankCoreA.validAnchorPoseName, null, 'NEVER return unpainted idle1 as valid anchor');
  assert.equal(allBlankCoreA.suspectPoses.length, 9);

  // Partial failure (only idle1 unpainted, idle2..stretch1 painted tuxedo) -> validAnchorPoseName picks 'idle2', NOT 'idle1'
  const partialCoreA = detectUnrecoloredMannequinSheet({
    expectedDarkOrColored: true,
    sheet: 'base_core_a',
    cells: [
      { name: 'idle1', ...blankMetrics },
      { name: 'idle2', ...tuxedoMetrics },
      { name: 'idle3', ...tuxedoMetrics },
    ],
  });
  assert.equal(partialCoreA.failedRecolor, true);
  assert.equal(partialCoreA.idle1PassedMannequinCheck, false);
  assert.equal(partialCoreA.validAnchorPoseName, 'idle2');
  assert.deepEqual(partialCoreA.suspectPoses, ['idle1']);

  // 4. Half-cycle torso luminance comparison (max delta 35 pts) catches pale-gray run5..8 vs dark tuxedo run1
  assert.equal(HALF_CYCLE_LUMINANCE_MAX_DELTA, 35);
  const mismatchRunB = compareHalfCycleLuminance({
    referenceTorsoLuminance: tuxedoMetrics.torsoMeanLuminance,
    cells: ['run5', 'run6', 'run7', 'run8'].map((name) => ({ name, ...paleGrayMetrics })),
  });
  assert.equal(mismatchRunB.brightnessMismatch, true);
  assert.ok(mismatchRunB.delta > 35);

  const consistentRunB = compareHalfCycleLuminance({
    referenceTorsoLuminance: tuxedoMetrics.torsoMeanLuminance,
    cells: ['run5', 'run6', 'run7', 'run8'].map((name) => ({ name, ...tuxedoMetrics })),
  });
  assert.equal(consistentRunB.brightnessMismatch, false);
  assert.ok(consistentRunB.delta <= 35);

  // 5. Prompt reinforcements on base_core_a, base_walk_b (walk1), and base_run_b (run1)
  const catProfile = buildDefaultSpeciesProfile('gato', 'Gato');
  const catSheets = getArchetypeTemplateSheets('quadruped_cat', 'carinhoso');
  const byKey = new Map(catSheets.map((s) => [s.sheetKey, s]));
  const tuxedoPalette = {
    ...DEFAULT_PALETTES.gato,
    primary: '#1e2028',
    secondary: '#f8fafc',
    accent: '#22c55e',
    belly: '#f8fafc',
    eyes: '#eab308',
    pattern: 'tuxedo' as const,
  };

  const coreAPrompt = buildTemplateReskinPrompt({
    pet: { name: 'Frajola', animalType: 'gato', personality: 'carinhoso', accessories: [] },
    characterSheet: 'Gato frajola preto e branco.',
    palette: tuxedoPalette,
    templateSpec: byKey.get('base_core_a')!,
    speciesProfile: catProfile,
    hasAnchorSprite: false,
  });
  assert.ok(coreAPrompt.includes(BASE_CORE_A_ANTI_MANNEQUIN_WARNING));
  assert.ok(
    coreAPrompt.includes('WARNING — IMAGE 1 IS A BLANK COLORLESS POSE MANNEQUIN ONLY. DO NOT KEEP ITS WHITE/LIGHT-GRAY FUR COLOR IN ANY OF THE 9 CELLS!')
  );

  const walkBPrompt = buildTemplateReskinPrompt({
    pet: { name: 'Frajola', animalType: 'gato', personality: 'carinhoso', accessories: [] },
    characterSheet: 'Gato frajola preto e branco.',
    palette: tuxedoPalette,
    templateSpec: byKey.get('base_walk_b')!,
    speciesProfile: catProfile,
    hasAnchorSprite: true,
    anchorPoseLabel: 'walk1',
  });
  assert.ok(walkBPrompt.includes('ANCHOR SPRITE (`walk1`)'));
  assert.ok(walkBPrompt.includes(WALK_B_CHAINING_RULE));

  const runBPrompt = buildTemplateReskinPrompt({
    pet: { name: 'Frajola', animalType: 'gato', personality: 'carinhoso', accessories: [] },
    characterSheet: 'Gato frajola preto e branco.',
    palette: tuxedoPalette,
    templateSpec: byKey.get('base_run_b')!,
    speciesProfile: catProfile,
    hasAnchorSprite: true,
    anchorPoseLabel: 'run1',
    brightnessMismatchRetry: true,
  });
  assert.ok(runBPrompt.includes('ANCHOR SPRITE (`run1`)'));
  assert.ok(runBPrompt.includes(RUN_B_CHAINING_RULE));
  assert.ok(runBPrompt.includes('MANDATORY COAT-DARKNESS & TORSO-SHADE CORRECTION'));
});

test('Mid-gray mannequin detection, white eletrico.png template, and clipped half-sprite detector', () => {
  // 1) Medium-gray mannequin sprite (~RGB 155,155,155) must be flagged for tuxedo/black pets, but allowed for real gray pets
  const grayMannequinUrl = makeValidPngDataUrl(156, 156, 158);
  const grayMetrics = measurePngDataUrlColorMetrics(grayMannequinUrl)!;
  assert.ok((grayMetrics.flatGrayMannequinRatio ?? 0) > 0.8);

  const tuxedoExpectedGray = isExpectedGrayCoat({
    characterSheet: 'Gato preto com peito e patinhas brancas.',
    palette: { primary: '#1A1A1E', secondary: '#FFFFFF' },
  });
  assert.equal(tuxedoExpectedGray, false);
  assert.equal(isUnrecoloredMannequin(grayMetrics, true, tuxedoExpectedGray), true);

  const russianBlueExpectedGray = isExpectedGrayCoat({
    characterSheet: 'Gato cinza azul russo de pelagem prateada.',
    palette: { primary: '#8C929C', secondary: '#B0B6C0' },
  });
  assert.equal(russianBlueExpectedGray, true);
  assert.equal(isUnrecoloredMannequin(grayMetrics, true, russianBlueExpectedGray), false);

  // 2) eletrico.png template must be white mannequin interior (lum >= 235), matching brabo.png
  const eletricoPath = path.resolve(
    process.cwd(),
    'public',
    'templates',
    'quadruped_cat',
    'personalities',
    'eletrico.png'
  );
  const eletricoPng = PNG.sync.read(fs.readFileSync(eletricoPath));
  let whiteBodyPixels = 0;
  for (let i = 0; i < eletricoPng.data.length; i += 4) {
    const lum =
      0.299 * eletricoPng.data[i] +
      0.587 * eletricoPng.data[i + 1] +
      0.114 * eletricoPng.data[i + 2];
    if (lum >= 236) whiteBodyPixels++;
  }
  assert.ok(
    whiteBodyPixels >= 10000,
    `eletrico.png must have whitened mannequin body (>=10000 px with lum>=236), got ${whiteBodyPixels}`
  );

  // 3) Clipped half-sprite detector: flags a straight vertical cut wall (>= 34% height) and ignores rounded cat silhouettes
  const makeHalfCutPng = (): string => {
    const png = new PNG({ width: 200, height: 180 });
    png.data.fill(0);
    // Draw a sliced rectangle with a 76px tall flat vertical wall on the left edge (x=60)
    for (let y = 40; y < 160; y++) {
      for (let x = 60; x < 160; x++) {
        // Keep left wall solid for y=60..138 (78px out of 120px = 65%)
        if (x === 60 && (y < 60 || y >= 138)) continue;
        const idx = (y * 200 + x) << 2;
        png.data[idx] = 30;
        png.data[idx + 1] = 30;
        png.data[idx + 2] = 34;
        png.data[idx + 3] = 255;
      }
    }
    return `data:image/png;base64,${PNG.sync.write(png).toString('base64')}`;
  };

  const makeOvalCatPng = (): string => {
    const png = new PNG({ width: 200, height: 180 });
    png.data.fill(0);
    for (let y = 40; y < 160; y++) {
      for (let x = 20; x < 180; x++) {
        const dx = (x - 100) / 76;
        const dy = (y - 100) / 56;
        if (dx * dx + dy * dy <= 1) {
          const idx = (y * 200 + x) << 2;
          png.data[idx] = 30;
          png.data[idx + 1] = 30;
          png.data[idx + 2] = 34;
          png.data[idx + 3] = 255;
        }
      }
    }
    return `data:image/png;base64,${PNG.sync.write(png).toString('base64')}`;
  };

  const clipRes = detectClippedSpriteFrames([
    { name: 'walk1', dataUrl: makeOvalCatPng() },
    { name: 'walk5', dataUrl: makeHalfCutPng() },
  ]);
  assert.equal(clipRes.hasClippedFrames, true);
  assert.deepEqual(clipRes.clippedPoses, ['walk5']);
});
