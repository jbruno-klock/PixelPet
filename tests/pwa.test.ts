import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import { PNG } from 'pngjs';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  buildOrderZipBuffer,
  hydrateOrderSpritesFromStorageIfNeeded,
} from '../api/_lib/handlers/pipelinePackage.js';
import { processGetPwaManifest } from '../api/_lib/handlers/pwaManifest.js';
import { processGetPwaPet } from '../api/_lib/handlers/pwaPet.js';
import {
  DEMO_PWA_DUO_TOKEN,
  DEMO_PWA_FLYER_TOKEN,
  buildDynamicPwaManifest,
  buildManifestShortName,
  downloadOrderSpritesForZip,
} from '../api/_lib/pwaData.js';
import { buildDefaultSpeciesProfile } from '../api/_lib/defaults.js';
import {
  FLYER_FLIGHT_CEILING_RATIO,
  createPetPwaSimulation,
  handlePetTap,
  resolvePwaUnlockedToys,
  selectPetSpritePoseKey,
  stepPetPwaSimulation,
  togglePwaToy,
  triggerDuoActivity,
  triggerPetCustomAction,
  triggerPetFlyLoop,
  triggerPetQuickAction,
  type PwaPetData,
} from '../src/pwa/PetPwaEngine.js';
import { extractPwaTokenFromLocation } from '../src/pwa/usePwaInstall.js';
import type { CustomActionMotionType } from '../src/types.js';

function createMockSupabase(params: {
  orderRow: Record<string, unknown> | null;
  storageFiles?: Record<string, string[]>;
  metaJson?: Record<string, unknown> | null;
}): SupabaseClient {
  const storageFiles = params.storageFiles || {};
  const client = {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: params.orderRow,
            error: null,
          }),
        }),
      }),
    }),
    storage: {
      from: (bucket: string) => ({
        list: async (folder: string) => {
          const files = storageFiles[`${bucket}/${folder}`] || [];
          return {
            data: files.map((name) => ({ name })),
            error: null,
          };
        },
        createSignedUrls: async (paths: string[]) => ({
          data: paths.map((p) => ({
            path: p,
            signedUrl: `https://storage.example.test/storage/v1/object/sign/${bucket}/${p}?token=signed`,
          })),
          error: null,
        }),
        download: async () => {
          if (!params.metaJson) return { data: null, error: { message: 'not found' } };
          return {
            data: { text: async () => JSON.stringify(params.metaJson) },
            error: null,
          };
        },
      }),
    },
  };
  return client as unknown as SupabaseClient;
}

test('GET /api/pwa/pet rejects missing or malformed non-UUID tokens with 400', async () => {
  const res1 = await processGetPwaPet({ query: { token: '' } });
  assert.equal(res1.statusCode, 400);

  const res2 = await processGetPwaPet({ query: { token: '../etc/passwd' } });
  assert.equal(res2.statusCode, 400);

  const res3 = await processGetPwaPet({ query: { token: 'not-a-uuid' } });
  assert.equal(res3.statusCode, 400);
});

test('GET /api/pwa/pet returns 404 for unknown or cancelled orders', async () => {
  const token = '11111111-2222-4333-8444-555555555555';
  const missing = await processGetPwaPet(
    { query: { token } },
    { supabaseClient: createMockSupabase({ orderRow: null }) }
  );
  assert.equal(missing.statusCode, 404);
  assert.equal(missing.body.status, 'not_found');

  const cancelled = await processGetPwaPet(
    { query: { token } },
    {
      supabaseClient: createMockSupabase({
        orderRow: {
          id: 'ord-cancel-1',
          pwa_token: token,
          status: 'cancelado',
          payment_status: 'cancelled',
          pet_name: 'Thor',
        },
      }),
    }
  );
  assert.equal(cancelled.statusCode, 404);
  assert.equal(cancelled.body.status, 'not_found');
});

test('GET /api/pwa/pet returns pending for unpaid orders or paid orders without sprites yet', async () => {
  const token = '22222222-3333-4444-8555-666666666666';
  const unpaid = await processGetPwaPet(
    { query: { token } },
    {
      supabaseClient: createMockSupabase({
        orderRow: {
          id: 'ord-unpaid-1',
          pwa_token: token,
          status: 'aguardando_pagamento',
          payment_status: 'pending',
          plan_type: '1_pet',
          selected_addons: ['ball'],
          pet_name: 'Luna',
          customer_name: 'SEGREDO CLIENTE',
          customer_email: 'segredo@cliente.com',
          customer_whatsapp: '+5511999998888',
          admin_notes: 'nota privada',
        },
      }),
    }
  );
  assert.equal(unpaid.statusCode, 200);
  assert.equal(unpaid.body.status, 'pending');
  const serializedUnpaid = JSON.stringify(unpaid.body);
  assert.equal(serializedUnpaid.includes('SEGREDO CLIENTE'), false);
  assert.equal(serializedUnpaid.includes('segredo@cliente.com'), false);
  assert.equal(serializedUnpaid.includes('999998888'), false);
  assert.equal(serializedUnpaid.includes('nota privada'), false);

  const paidNoSprites = await processGetPwaPet(
    { query: { token } },
    {
      supabaseClient: createMockSupabase({
        orderRow: {
          id: 'ord-paid-nosprites',
          pwa_token: token,
          status: 'pago',
          payment_status: 'approved',
          plan_type: '1_pet',
          selected_addons: ['ball'],
          pet_name: 'Luna',
        },
        storageFiles: {},
      }),
    }
  );
  assert.equal(paidNoSprites.statusCode, 200);
  assert.equal(paidNoSprites.body.status, 'pending');
});

test('GET /api/pwa/pet returns ready duo payload with signed sprite URLs and ZERO customer PII', async () => {
  const token = '33333333-4444-4555-8666-777777777777';
  const mockSb = createMockSupabase({
    orderRow: {
      id: 'ord-duo-999',
      pwa_token: token,
      status: 'pronto',
      payment_status: 'approved',
      plan_type: '2_pets',
      selected_addons: ['ball', 'butterfly'],
      pet_name: 'Mostarda',
      pet_species: 'gato',
      pet_personality: 'carinhoso',
      second_pet_name: 'Pipoca',
      second_pet_species: 'cachorro',
      second_pet_personality: 'eletrico',
      // Deliberately present in mock row to verify handler never echoes them
      customer_name: 'Maria Confidencial',
      customer_email: 'maria@privado.com.br',
      customer_whatsapp: '11987654321',
      admin_notes: 'endereco secreto rua X',
      access_token: 'secret-order-token',
      payment_id: 'mp-987654',
    },
    storageFiles: {
      'pet-sprites/ord-duo-999/sprites/pet1': ['idle1.png', 'walk1.png'],
      'pet-sprites/ord-duo-999/sprites/pet2': ['idle1.png', 'run1.png'],
    },
  });

  const res = await processGetPwaPet({ query: { token } }, { supabaseClient: mockSb });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.status, 'ready');
  assert.equal(res.body.planType, '2_pets');
  assert.deepEqual(res.body.selectedAddons, ['ball', 'butterfly']);
  assert.equal(res.body.pets?.length, 2);
  assert.equal(res.body.pets?.[0].name, 'Mostarda');
  assert.equal(res.body.pets?.[1].name, 'Pipoca');
  assert.match(res.body.pets?.[0].sprites.idle1 || '', /storage\/v1\/object\/sign/);
  assert.match(res.body.pets?.[1].sprites.run1 || '', /storage\/v1\/object\/sign/);

  const raw = JSON.stringify(res.body);
  for (const forbidden of [
    'Maria Confidencial',
    'maria@privado.com.br',
    '11987654321',
    'endereco secreto',
    'secret-order-token',
    'mp-987654',
    'customer_name',
    'customer_email',
    'customer_whatsapp',
    'admin_notes',
  ]) {
    assert.equal(raw.includes(forbidden), false, `Must never expose PII: ${forbidden}`);
  }
});

test('GET /api/pwa/manifest returns valid dynamic Web App Manifest with short_name <= 12', async () => {
  const res = await processGetPwaManifest({ query: { token: DEMO_PWA_FLYER_TOKEN } });
  assert.equal(res.statusCode, 200);
  assert.ok('start_url' in res.body);
  const manifest = res.body;
  assert.equal(manifest.start_url, `/pwa/${DEMO_PWA_FLYER_TOKEN}`);
  assert.equal(manifest.scope, `/pwa/${DEMO_PWA_FLYER_TOKEN}`);
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.background_color, '#FAF5EB');
  assert.equal(manifest.theme_color, '#E06D4D');
  assert.equal(manifest.name, 'PixelPet — Bento');
  assert.ok(manifest.short_name.length <= 12);
  assert.ok(manifest.icons.some((i) => i.sizes === '192x192'));
  assert.ok(manifest.icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable'));

  const longNameManifest = buildDynamicPwaManifest({
    token: DEMO_PWA_DUO_TOKEN,
    petNames: ['Bartolomeu', 'Constantine'],
  });
  assert.ok(longNameManifest.short_name.length <= 12);
  assert.ok(buildManifestShortName('Supercalifragilistic').length <= 12);
});

test('PetPwaEngine strictly locks toys according to selectedAddons', () => {
  const catProfile = buildDefaultSpeciesProfile('gato', 'Gato');
  const ballOnly = resolvePwaUnlockedToys(['ball'], catProfile);
  assert.equal(ballOnly.baseToy, true);
  assert.equal(ballOnly.mouse, false);
  assert.equal(ballOnly.butterfly, false);

  const withButterfly = resolvePwaUnlockedToys(['ball', 'butterfly'], catProfile);
  assert.equal(withButterfly.mouse, false);
  assert.equal(withButterfly.butterfly, true);

  const withBundle = resolvePwaUnlockedToys(['bundle'], catProfile);
  assert.equal(withBundle.mouse, true);
  assert.equal(withBundle.butterfly, true);
  assert.equal(withBundle.bundle, true);

  const sim = createPetPwaSimulation({
    pets: [
      {
        id: 'pet1',
        name: 'Mimi',
        personality: 'carinhoso',
        speciesProfile: catProfile,
        customActions: [],
        sprites: { idle1: '/demo-pets/gato/idle1.png' },
      },
    ],
    planType: '1_pet',
    selectedAddons: ['ball', 'butterfly'],
    width: 390,
    height: 844,
  });

  assert.equal(togglePwaToy(sim, 'ball'), true);
  assert.equal(togglePwaToy(sim, 'mouse'), false); // locked!
  assert.equal(sim.mouse.active, false);
  assert.equal(togglePwaToy(sim, 'butterfly'), true);
  assert.equal(sim.butterfly.active, true);
});

test('PetPwaEngine Flyer (Padrão Joaninha v4): 94% ceiling, fly_follow before fall, tilt & 360° loop', () => {
  const birdProfile = buildDefaultSpeciesProfile('passaro', 'Calopsita');
  const sim = createPetPwaSimulation({
    pets: [
      {
        id: 'pet1',
        name: 'Bento',
        personality: 'eletrico',
        speciesProfile: birdProfile,
        customActions: [],
        sprites: { idle1: '/demo-pets/calopsita/idle1.png' },
      },
    ],
    planType: '1_pet',
    selectedAddons: ['ball', 'bundle'],
    width: 390,
    height: 844,
  });

  assert.equal(sim.flightCeilingRatio, FLYER_FLIGHT_CEILING_RATIO);
  assert.equal(sim.flightCeilingRatio, 0.94);

  // Follow finger in mid-air must override fall physics
  sim.pets[0].state = 'fall';
  sim.pets[0].y = 300;
  sim.followFinger = true;
  sim.pointer = { active: true, x: 310, y: 140 };
  stepPetPwaSimulation(sim, 0.03, () => 0.5);
  assert.equal(sim.pets[0].state, 'fly_follow');
  assert.ok(sim.pets[0].vy < 0, 'Flyer should ascend toward finger rather than falling');
  assert.notEqual(sim.pets[0].tiltAngle, 0, 'Flyer body tilt should react to vertical speed');

  // 360° Pirueta loop
  sim.followFinger = false;
  assert.equal(triggerPetFlyLoop(sim, 0), true);
  assert.equal(sim.pets[0].state, 'fly_loop');
  stepPetPwaSimulation(sim, 0.04, () => 0.5);
  assert.ok(Math.abs(sim.pets[0].spinAngle) > 0, 'Fly loop should rotate smoothly through 360°');
});

test('PetPwaEngine supports aquatic zero-gravity bubbles, crawler speedMultiplier, all 7 customActions, gestures & duo', () => {
  const fishProfile = buildDefaultSpeciesProfile('peixe', 'Peixe Betta');
  const turtleProfile = buildDefaultSpeciesProfile('reptil', 'Tartaruga');
  turtleProfile.speedMultiplier = 0.35;

  const fishSim = createPetPwaSimulation({
    pets: [
      {
        id: 'pet1',
        name: 'Nemo',
        personality: 'carinhoso',
        speciesProfile: fishProfile,
        customActions: [],
        sprites: { idle1: '/demo-pets/gato/idle1.png' },
      },
    ],
    planType: '1_pet',
    width: 400,
    height: 700,
  });

  const startFishY = fishSim.pets[0].y;
  for (let i = 0; i < 45; i++) {
    stepPetPwaSimulation(fishSim, 0.04, () => 0.5);
  }
  assert.ok(fishSim.pets[0].y < fishSim.groundY - 5, 'Aquatic pet should float/swim without falling to floor');
  assert.ok(startFishY > 0);
  assert.ok(
    fishSim.particles.some((p) => ['°', 'o', '○'].includes(p.text)),
    'Aquatic pet should emit rising bubble particles'
  );

  // All 7 customActions motion types
  const allMotions: CustomActionMotionType[] = [
    'stationary',
    'roll',
    'hop',
    'dart',
    'fly_loop',
    'float_spin',
    'tremble',
  ];
  for (const motionType of allMotions) {
    triggerPetCustomAction(fishSim, 0, {
      id: 'custom1',
      label: `Truque ${motionType}`,
      frame1Prompt: '',
      frame2Prompt: '',
      motionType,
      reactionText: 'Yay!',
      triggerOnPet: false,
    });
    assert.equal(fishSim.pets[0].state, 'custom');
    stepPetPwaSimulation(fishSim, 0.03, () => 0.5);
    assert.ok(Number.isFinite(fishSim.pets[0].x) && Number.isFinite(fishSim.pets[0].y));
  }

  // Gestures: 1 tap -> happy, 4 rapid taps -> hiss
  const duoPets: PwaPetData[] = [
    {
      id: 'pet1',
      name: 'Tartaruga',
      personality: 'dorminhoco',
      speciesProfile: turtleProfile,
      customActions: [],
      sprites: { idle1: '/demo-pets/gato/idle1.png' },
    },
    {
      id: 'pet2',
      name: 'Pipoca',
      personality: 'eletrico',
      speciesProfile: buildDefaultSpeciesProfile('cachorro', 'Cachorro'),
      customActions: [],
      sprites: { idle1: '/demo-pets/cao/idle1.png' },
    },
  ];
  const duoSim = createPetPwaSimulation({
    pets: duoPets,
    planType: '2_pets',
    selectedAddons: ['ball', 'butterfly'],
    width: 420,
    height: 800,
  });

  assert.equal(handlePetTap(duoSim, 0, 1000), 'pet');
  assert.equal(duoSim.pets[0].state, 'happy');
  handlePetTap(duoSim, 0, 1450);
  handlePetTap(duoSim, 0, 1850);
  const fourth = handlePetTap(duoSim, 0, 2100);
  assert.equal(fourth, 'hiss');
  assert.equal(duoSim.pets[0].state, 'hiss');

  // Duo mode chase & nap
  assert.equal(triggerDuoActivity(duoSim, 'chase'), true);
  stepPetPwaSimulation(duoSim, 0.03, () => 0.5);
  assert.equal(duoSim.duoActivity?.kind, 'chase');

  assert.equal(triggerDuoActivity(duoSim, 'nap'), true);
  stepPetPwaSimulation(duoSim, 0.03, () => 0.5);
  assert.equal(duoSim.duoActivity?.kind, 'nap');

  // Coherent happy/idle poses (no 5Hz strobing between disconnected happy1..3 or front/side idle1..2)
  const catSim = createPetPwaSimulation({
    pets: [
      {
        id: 'pet1',
        name: 'Mostarda',
        personality: 'eletrico',
        speciesProfile: buildDefaultSpeciesProfile('gato', 'Gato'),
        customActions: [],
        sprites: {
          idle1: '/idle1.png',
          idle2: '/idle2.png',
          idle3: '/idle3.png',
          happy1: '/happy1.png',
          happy2: '/happy2.png',
          happy3: '/happy3.png',
          walk1: '/walk1.png',
          run1: '/run1.png',
          stretch1: '/stretch1.png',
        },
      },
    ],
    planType: '1_pet',
    selectedAddons: ['ball'],
    width: 420,
    height: 800,
  });
  const cat = catSim.pets[0];
  cat.state = 'happy';
  cat.activeHappyPose = 'happy2';
  const happySamples = [0.05, 0.25, 0.45, 0.65, 0.85].map((t) => {
    cat.animTimer = t;
    return selectPetSpritePoseKey(cat);
  });
  assert.deepEqual(happySamples, ['happy2', 'happy2', 'happy2', 'happy2', 'happy2']);

  cat.state = 'idle';
  cat.activeIdlePose = 'idle2';
  cat.animTimer = 0.2;
  assert.equal(selectPetSpritePoseKey(cat), 'idle2');
  cat.animTimer = 2.6; // Math.floor(2.6 * 2) % 6 === 5 -> soft blink to idle3
  assert.equal(selectPetSpritePoseKey(cat), 'idle3');

  // Eletrico breather pause after running
  cat.state = 'run';
  cat.needBreather = true;
  cat.stateTimer = 99;
  cat.stateDuration = 1;
  stepPetPwaSimulation(catSim, 0.05, () => 0.7);
  assert.equal(cat.state, 'idle');
  assert.equal(cat.needBreather, false);

  // Full 8-frame walk1..walk8 & run1..run8 stride progression + graceful jump arc (never flips to fall at apex, even with active toys)
  const fullCatSim = createPetPwaSimulation({
    pets: [
      {
        id: 'pet1',
        name: 'Mostarda',
        personality: 'carinhoso',
        speciesProfile: buildDefaultSpeciesProfile('gato', 'Gato'),
        customActions: [],
        sprites: {
          idle1: '/idle1.png',
          jump: '/jump.png',
          fall1: '/fall1.png',
          fall2: '/fall2.png',
          walk1: '/walk1.png',
          walk2: '/walk2.png',
          walk3: '/walk3.png',
          walk4: '/walk4.png',
          walk5: '/walk5.png',
          walk6: '/walk6.png',
          walk7: '/walk7.png',
          walk8: '/walk8.png',
          run1: '/run1.png',
          run2: '/run2.png',
          run3: '/run3.png',
          run4: '/run4.png',
          run5: '/run5.png',
          run6: '/run6.png',
          run7: '/run7.png',
          run8: '/run8.png',
        },
      },
    ],
    planType: '1_pet',
    selectedAddons: ['ball', 'butterfly'],
    width: 420,
    height: 800,
  });
  const fullCat = fullCatSim.pets[0];
  assert.equal(fullCat.walkFrames.length, 8);
  assert.equal(fullCat.runFrames.length, 8);

  fullCat.state = 'walk';
  fullCat.vx = 90;
  fullCat.stateDuration = 10;
  const seenWalk = new Set<string>();
  for (let i = 0; i < 40; i++) {
    stepPetPwaSimulation(fullCatSim, 0.05, () => 0.5);
    if (fullCat.state === 'walk') seenWalk.add(selectPetSpritePoseKey(fullCat));
  }
  assert.ok(seenWalk.has('walk5') && seenWalk.has('walk8'), `Expected 8-frame walk cycle to reach walk5..walk8, got ${Array.from(seenWalk).join(',')}`);

  fullCat.state = 'run';
  fullCat.vx = 150;
  fullCat.stateDuration = 10;
  const seenRun = new Set<string>();
  for (let i = 0; i < 35; i++) {
    stepPetPwaSimulation(fullCatSim, 0.05, () => 0.5);
    if (fullCat.state === 'run') seenRun.add(selectPetSpritePoseKey(fullCat));
  }
  assert.ok(seenRun.has('run4') && seenRun.has('run8'), `Expected 8-frame run cycle to reach run4..run8, got ${Array.from(seenRun).join(',')}`);

  // Jump with active ball toy must NOT be cancelled mid-air and must stay 'jump' (not panic 'fall') through descent
  togglePwaToy(fullCatSim, 'ball');
  assert.equal(fullCatSim.ball.active, true);
  fullCat.y = fullCatSim.groundY;
  fullCat.state = 'idle';
  triggerPetQuickAction(fullCatSim, 0, 'jump');
  assert.equal(fullCat.state, 'jump');
  let reachedAirborne = false;
  let sawDescendingJumpPose = false;
  let sawFallDuringJump = false;
  for (let i = 0; i < 40; i++) {
    stepPetPwaSimulation(fullCatSim, 0.04, () => 0.5);
    if (fullCat.y < fullCatSim.groundY - 20) reachedAirborne = true;
    if (fullCat.state === 'fall') sawFallDuringJump = true;
    if (fullCat.state === 'jump' && fullCat.vy > 40) {
      assert.equal(selectPetSpritePoseKey(fullCat), 'jump');
      sawDescendingJumpPose = true;
    }
    if (reachedAirborne && fullCat.y >= fullCatSim.groundY) break;
  }
  assert.equal(reachedAirborne, true, 'Jump must lift off the ground even when a toy is active');
  assert.equal(sawDescendingJumpPose, true, 'Jump descent must hold jump sprite');
  assert.equal(sawFallDuringJump, false, 'Normal jump must never flip into panic fall1/fall2');
});

test('extractPwaTokenFromLocation matches /pwa/:token and ignores store routes', () => {
  assert.equal(extractPwaTokenFromLocation(`/pwa/${DEMO_PWA_FLYER_TOKEN}`), DEMO_PWA_FLYER_TOKEN);
  assert.equal(extractPwaTokenFromLocation('/', `#/pwa/${DEMO_PWA_DUO_TOKEN}`), DEMO_PWA_DUO_TOKEN);
  assert.equal(extractPwaTokenFromLocation('/', ''), null);
  assert.equal(extractPwaTokenFromLocation('/mostardafofinho', ''), null);
});

function makeSolidTestPng(width: number, height: number, r: number, g: number, b: number): Buffer {
  const png = new PNG({ width, height });
  for (let i = 0; i < png.data.length; i += 4) {
    png.data[i] = r;
    png.data[i + 1] = g;
    png.data[i + 2] = b;
    png.data[i + 3] = 255;
  }
  return PNG.sync.write(png);
}

test('ZIP packager hydrates real HD sprites from Supabase Storage when client order has no generatedSprites (post-reload)', async () => {
  const hdIdlePng = makeSolidTestPng(220, 180, 18, 18, 22);
  const hdWalk1Png = makeSolidTestPng(220, 180, 30, 180, 90);
  const hdJumpPng = makeSolidTestPng(220, 180, 240, 120, 40);
  const hdPet2Png = makeSolidTestPng(220, 180, 220, 160, 60);
  const hdTumblePng = makeSolidTestPng(220, 180, 140, 90, 220);

  const blobMap: Record<string, Buffer> = {
    'pet-sprites/ord-lula-3223/sprites/idle1.png': hdIdlePng,
    'pet-sprites/ord-lula-3223/sprites/walk1.png': hdWalk1Png,
    'pet-sprites/ord-lula-3223/sprites/jump.png': hdJumpPng,
    'pet-sprites/ord-duo-777/sprites/pet1/idle1.png': hdIdlePng,
    'pet-sprites/ord-duo-777/sprites/pet2/idle1.png': hdPet2Png,
    'pet-sprites/ord-duo-777/sprites/extras/tumble1.png': hdTumblePng,
  };

  const mockStorageClient = {
    storage: {
      from: (bucket: string) => ({
        list: async (folder: string) => {
          const prefix = `${bucket}/${folder}/`;
          const names = Object.keys(blobMap)
            .filter((k) => k.startsWith(prefix))
            .map((k) => k.slice(prefix.length))
            .filter((n) => !n.includes('/'));
          return { data: names.map((name) => ({ name })), error: null };
        },
        download: async (path: string) => {
          const buf = blobMap[`${bucket}/${path}`];
          if (!buf) return { data: null, error: { message: 'not found' } };
          return {
            data: {
              arrayBuffer: async () =>
                buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
            },
            error: null,
          };
        },
      }),
    },
  } as unknown as SupabaseClient;

  // 1) Single-pet order downloaded after page reload (generatedSprites === undefined)
  const storedSingle = await downloadOrderSpritesForZip('ord-lula-3223', false, {
    supabaseClient: mockStorageClient,
  });
  assert.equal(storedSingle.pet1.length, 3);

  const singleResult = await hydrateOrderSpritesFromStorageIfNeeded(
    {
      id: 'ord-lula-3223',
      orderNumber: 'PP-2026-3223',
      packageType: 'individual',
      pets: [
        {
          name: 'Lula',
          animalType: 'gato',
          size: 'medio',
          personality: 'eletrico',
          accessories: [],
          customDescription: '',
        },
      ],
    },
    'ord-lula-3223',
    { supabaseClient: mockStorageClient }
  );

  assert.equal(singleResult.spriteSource, 'hd-storage');
  assert.equal(singleResult.order.generatedSprites?.pet1?.length, 3);

  const zipBuf = await buildOrderZipBuffer(singleResult.order);
  const zip = await JSZip.loadAsync(zipBuf);
  const packedWalk1 = await zip.file('sprites/pet1/walk1.png')?.async('nodebuffer');
  assert.ok(packedWalk1, 'sprites/pet1/walk1.png must exist in ZIP');
  const parsedWalk1 = PNG.sync.read(packedWalk1);
  assert.equal(parsedWalk1.width, 220, 'ZIP must contain the real 220x180 HD PNG, not 128x96 fallback');
  assert.equal(parsedWalk1.height, 180);

  // 2) Duo order downloaded after reload restores pet1, pet2, AND extras/tumble1.png
  const duoResult = await hydrateOrderSpritesFromStorageIfNeeded(
    {
      id: 'ord-duo-777',
      orderNumber: 'PP-2026-0777',
      packageType: 'duo',
      pets: [
        {
          name: 'Mostarda',
          animalType: 'gato',
          size: 'medio',
          personality: 'carinhoso',
          accessories: [],
          customDescription: '',
        },
        {
          name: 'Lily',
          animalType: 'gato',
          size: 'medio',
          personality: 'eletrico',
          accessories: [],
          customDescription: '',
        },
      ],
    },
    'ord-duo-777',
    { supabaseClient: mockStorageClient }
  );

  assert.equal(duoResult.spriteSource, 'hd-storage');
  const duoZip = await JSZip.loadAsync(await buildOrderZipBuffer(duoResult.order));
  assert.ok(duoZip.file('sprites/pet1/idle1.png'));
  assert.ok(duoZip.file('sprites/pet2/idle1.png'));
  assert.ok(duoZip.file('sprites/extras/tumble1.png'));
});
