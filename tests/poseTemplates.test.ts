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
  fetchTemplateImageWithFallback,
  getClientArchetypeTemplateSheets,
  resolveClientDuoPairKey,
  resolveClientTemplateArchetype,
} from '../src/lib/templateLoader.js';
import {
  CRITICAL_FULL_SHEET_RECOLOR_RULE,
  buildDuoTumbleReskinPrompt,
  buildTemplateReskinPrompt,
} from '../api/_lib/spritePrompts.js';
import {
  detectGrayMannequinCells,
  measurePngDataUrlColorMetrics,
} from '../api/_lib/templateColorCheck.js';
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

test('Block 2b: manifest defines exact base grids (4x2 walk/run for cat/dog, 2x2 for others) and 4 personality packs (none for personalizado)', () => {
  assert.deepEqual(TEMPLATE_EXTENSIONS_ORDER, ['.png', '.jpg', '.jpeg']);

  // Cat & Dog: 4x2 walk1..walk8 & run1..run8
  for (const arch of ['quadruped_cat', 'quadruped_dog'] as const) {
    const sheets = getArchetypeTemplateSheets(arch, 'carinhoso');
    const clientSheets = getClientArchetypeTemplateSheets(arch, 'carinhoso');
    assert.equal(sheets.length, 6);
    assert.equal(clientSheets.length, 6);

    const byKey = new Map(sheets.map((s) => [s.sheetKey, s]));
    assert.equal(byKey.get('base_core_a')?.cols, 3);
    assert.equal(byKey.get('base_core_a')?.rows, 3);
    assert.equal(byKey.get('base_core_a')?.poses.length, 9);

    assert.equal(byKey.get('base_core_b')?.cols, 3);
    assert.equal(byKey.get('base_core_b')?.rows, 2);
    assert.equal(byKey.get('base_core_b')?.poses.length, 6);

    assert.equal(byKey.get('base_tap')?.cols, 2);
    assert.equal(byKey.get('base_tap')?.rows, 2);
    assert.deepEqual(byKey.get('base_tap')?.poses, ['tap1', 'tap2', 'tap3', 'tap4']);

    assert.equal(byKey.get('base_walk')?.cols, 4);
    assert.equal(byKey.get('base_walk')?.rows, 2);
    assert.equal(byKey.get('base_walk')?.poses.length, 8);
    assert.equal(byKey.get('base_walk')?.poses[7], 'walk8');

    assert.equal(byKey.get('base_run')?.cols, 4);
    assert.equal(byKey.get('base_run')?.rows, 2);
    assert.equal(byKey.get('base_run')?.poses.length, 8);
    assert.equal(byKey.get('base_run')?.poses[7], 'run8');

    assert.equal(byKey.get('personality')?.publicBasePath, `/templates/${arch}/personalities/carinhoso`);
    assert.deepEqual(byKey.get('personality')?.poses, ['purr_rub', 'knead1', 'knead2', 'beg_hug']);
  }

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

  // 'personalizado' MUST NOT load a fixed personality template sheet
  assert.equal(getPersonalityTemplateSheetSpec('quadruped_cat', 'personalizado'), null);
  assert.equal(getArchetypeTemplateSheets('quadruped_cat', 'personalizado').length, 5);
  assert.equal(getClientArchetypeTemplateSheets('quadruped_cat', 'personalizado').length, 5);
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

  // Block 3: Template reskin prompt (with IMAGE 3 anchor)
  const catProfile = buildDefaultSpeciesProfile('gato', 'Gato');
  const walkSpec = getArchetypeTemplateSheets('quadruped_cat', 'carinhoso').find(
    (s) => s.sheetKey === 'base_walk'
  )!;
  const reskinPrompt = buildTemplateReskinPrompt({
    pet: {
      name: 'Mimi',
      animalType: 'gato',
      personality: 'carinhoso',
      accessories: ['coleira'],
      selectedAccessory: 'coleira',
    },
    characterSheet: 'Gata tricolor fofa',
    palette: DEFAULT_PALETTES.gato,
    templateSpec: walkSpec,
    speciesProfile: catProfile,
    hasAnchorSprite: true,
  });
  assert.ok(reskinPrompt.includes('IMAGE 1 is the MASTER POSE & GRID TEMPLATE (4 columns x 2 rows = 8 cells)'));
  assert.ok(reskinPrompt.includes('IMAGE 2 is the CUSTOMER\'S REAL PET PHOTO'));
  assert.ok(reskinPrompt.includes('IMAGE 3 is the APPROVED 16-BIT PIXEL ART ANCHOR SPRITE'));
  assert.ok(reskinPrompt.includes('#E6E6E6'));
  assert.ok(reskinPrompt.includes('#FF00FF'));
  assert.ok(reskinPrompt.includes('ACCESSORY LOCK'));
  assert.ok(reskinPrompt.includes('Row 2, Col 4 = walk8'));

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
    (s) => s.sheetKey === 'base_walk'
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
