import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEMO_PETS,
  DEMO_PET_POSES,
  WIN11_BLOOM_WALLPAPER_URL,
  buildDemoPetFrameSet,
  getDemoPet,
  normalizeDemoPetId,
} from '../src/config/demoPets';
import {
  WALK_PX_PER_FRAME,
  createInitialSimPet,
  lerpValue,
  resolveSimPose,
  stepSimPet,
  type SimToyState,
} from '../src/lib/demoPetPhysics';
import { measureProceduralHindLegDelta } from '../src/lib/demoPetProceduralArt';
import { buildPetSpriteFrame } from '../src/lib/pixelRenderer';

const PUBLIC_DIR = path.resolve(process.cwd(), 'public');
const PETS_WITH_PNGS_ON_DISK = ['mostarda', 'cao', 'calopsita', 'coelho', 'capivara'] as const;
const REQUIRED_READY_FOLDERS = ['mostarda', 'lily', 'cao', 'joaninha', 'abelha', 'calopsita', 'coelho', 'capivara'] as const;

test('centralized manifest exposes all 8 canonical demo pets + legacy gato alias', () => {
  assert.equal(DEMO_PETS.length, 8);
  const ids = DEMO_PETS.map((p) => p.id);
  for (const expected of REQUIRED_READY_FOLDERS) {
    assert.ok(ids.includes(expected), `Missing canonical demo pet "${expected}"`);
  }
  assert.equal(normalizeDemoPetId('gato'), 'mostarda');
  assert.equal(getDemoPet('gato').id, 'mostarda');
});

test('all demo pet folders, manifest.json, Win11 wallpaper, and 4-frame PNG sets exist on disk', () => {
  for (const folder of REQUIRED_READY_FOLDERS) {
    const dir = path.join(PUBLIC_DIR, 'demo-pets', folder);
    assert.equal(fs.existsSync(dir), true, `Missing ready folder on disk: ${dir}`);
  }

  const manifestPath = path.join(PUBLIC_DIR, 'demo-pets', 'manifest.json');
  assert.equal(fs.existsSync(manifestPath), true, 'Missing public/demo-pets/manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Record<string, string[]>;

  for (const petId of PETS_WITH_PNGS_ON_DISK) {
    const pet = getDemoPet(petId);
    assert.ok(Array.isArray(manifest[pet.folder]), `Manifest missing folder "${pet.folder}"`);
    for (const pose of DEMO_PET_POSES) {
      const rel = pet.sprites[pose].replace(/^\//, '');
      const fullPath = path.join(PUBLIC_DIR, rel);
      assert.equal(fs.existsSync(fullPath), true, `Missing sprite file on disk: ${fullPath}`);
      const stat = fs.statSync(fullPath);
      assert.ok(stat.size > 1000, `Sprite ${rel} is unexpectedly tiny (${stat.size} bytes)`);
    }
    // Verify walk1..4 and run1..4 are distinct files (not identical frozen copies)
    const walk1 = fs.readFileSync(path.join(PUBLIC_DIR, pet.sprites.walk1.replace(/^\//, '')));
    const walk3 = fs.readFileSync(path.join(PUBLIC_DIR, pet.sprites.walk3.replace(/^\//, '')));
    assert.equal(walk1.equals(walk3), false, `${petId}: walk1.png and walk3.png must not be identical`);
  }

  const wpPath = path.join(PUBLIC_DIR, WIN11_BLOOM_WALLPAPER_URL.replace(/^\//, ''));
  assert.equal(fs.existsSync(wpPath), true, `Missing wallpaper on disk: ${wpPath}`);
  assert.ok(fs.statSync(wpPath).size > 10000);
});

test('auto-detection supports 4-frame and 8-frame cycles + extra poses and never mixes idle1 into walk/run', () => {
  const full8 = buildDemoPetFrameSet('mostarda', [
    'idle1.png', 'idle2.png', 'idle3.png',
    'walk1.png', 'walk2.png', 'walk3.png', 'walk4.png',
    'walk5.png', 'walk6.png', 'walk7.png', 'walk8.png',
    'run1.png', 'run2.png', 'run3.png', 'run4.png',
    'run5.png', 'run6.png', 'run7.png', 'run8.png',
    'happy1.png', 'happy2.png', 'happy3.png',
    'sleep1.png', 'sleep2.png',
    'stretch1.png', 'stretch2.png',
    'screen_tap1.png', 'screen_tap2.png',
  ]);

  assert.equal(full8.walk.length, 8);
  assert.equal(full8.run.length, 8);
  assert.equal(full8.idle.length, 3);
  assert.equal(full8.happy.length, 3);
  assert.equal(full8.sleep.length, 2);
  assert.equal(full8.stretch.length, 2);
  assert.equal(full8.screenTap.length, 2);
  assert.equal(full8.walk.includes('idle1'), false);
  assert.equal(full8.run.includes('idle1'), false);

  const fallback4 = buildDemoPetFrameSet('lily', []);
  assert.equal(fallback4.hasRealPngs, false);
  assert.deepEqual(fallback4.walk, ['walk1', 'walk2', 'walk3', 'walk4']);
  assert.deepEqual(fallback4.run, ['run1', 'run2', 'run3', 'run4']);
});

test('procedural renderers articulate hind legs clearly between walk1 and walk3', () => {
  const lilyDelta = measureProceduralHindLegDelta('lily', 'walk1', 'walk3');
  assert.ok(lilyDelta >= 15, `Expected Lily hind legs to clearly shift between walk1 and walk3, got delta=${lilyDelta}`);

  const defaultPalette = {
    primary: '#E68A3E',
    secondary: '#FFF8F0',
    accent: '#C96B27',
    belly: '#FFF8F0',
    eyes: '#2B7A4B',
    nose: '#F497A9',
    collar: '#E06D4D',
    outline: '#1E1B18',
    pattern: 'tabby' as const,
  };
  const frame1 = buildPetSpriteFrame('gato', defaultPalette, 'walk1');
  const frame3 = buildPetSpriteFrame('gato', defaultPalette, 'walk3');
  const hindPixels1 = new Set(
    frame1.pixels.filter((p) => p.x <= 15 && p.y >= 16).map((p) => `${p.x},${p.y}:${p.color}`)
  );
  const hindPixels3 = new Set(
    frame3.pixels.filter((p) => p.x <= 15 && p.y >= 16).map((p) => `${p.x},${p.y}:${p.color}`)
  );
  let pixelRendererDelta = 0;
  for (const k of hindPixels1) if (!hindPixels3.has(k)) pixelRendererDelta += 1;
  for (const k of hindPixels3) if (!hindPixels1.has(k)) pixelRendererDelta += 1;
  assert.ok(
    pixelRendererDelta >= 12,
    `Expected pixelRenderer hind legs to articulate between walk1 and walk3, got delta=${pixelRendererDelta}`
  );
});

test('quadruped (Mostarda) walks grounded with lerp velocity, distance-synced frames, and never mixes idle1', () => {
  const cat = getDemoPet('mostarda');
  const bounds = { minX: 16, maxX: 460, maxAirY: 180 };
  let state = createInitialSimPet(cat, bounds);
  state = { ...state, mode: 'walk', vx: 0, facingLeft: false, x: 40, modeTimer: 10 };

  const seenPoses = new Set<string>();
  const vxHistory: number[] = [];

  for (let i = 0; i < 90; i++) {
    const res = stepSimPet(state, cat, null, 1 / 60, bounds, () => 0.5);
    state = res.pet;
    assert.equal(state.y, 0, 'Quadruped walk must stay strictly grounded (y === 0)');
    vxHistory.push(state.vx);
    const pose = resolveSimPose('quadruped', state);
    assert.notEqual(pose, 'idle1', 'Walk cycle must NEVER inject idle1');
    seenPoses.add(pose);
  }

  // Smooth lerp acceleration (not instant teleport from 0 to full walkSpeed)
  assert.ok(vxHistory[0] > 0 && vxHistory[0] < cat.walkSpeed * 0.5, 'Velocity should ramp smoothly via lerp');
  assert.ok(vxHistory[vxHistory.length - 1] > cat.walkSpeed * 0.9, 'Velocity should reach target walkSpeed');
  assert.ok(
    seenPoses.size >= 4,
    `Expected quadruped to cycle through all 4 walk frames over ~${WALK_PX_PER_FRAME * 4}px, got ${Array.from(seenPoses).join(', ')}`
  );
  assert.equal(lerpValue(0, 100, 0.25), 25);
});

test('flyers (Calopsita, Joaninha, Abelha) glide smoothly, tilt nose on climb/descent, and flap run1..4', () => {
  for (const flyerId of ['calopsita', 'joaninha', 'abelha'] as const) {
    const flyer = getDemoPet(flyerId);
    const bounds = { minX: 16, maxX: 460, maxAirY: 180 };
    const initial = createInitialSimPet(flyer, bounds);
    assert.equal(initial.mode, 'fly');
    assert.ok(initial.y > 0);

    // Climbing produces smooth non-zero pitch tilt & continuous wing frames
    let climb = { ...initial, targetX: 420, targetY: 165, y: 40, vy: 80, modeTimer: 5 };
    const poses = new Set<string>();
    for (let i = 0; i < 30; i++) {
      const res = stepSimPet(climb, flyer, null, 1 / 60, bounds, () => 0.5);
      climb = res.pet;
      poses.add(resolveSimPose('flyer', climb));
    }
    assert.ok(Math.abs(climb.rotationDeg) > 1, `${flyerId} should tilt smoothly during flight`);
    assert.ok(poses.size >= 3, `${flyerId} should flap through multiple run frames, got ${Array.from(poses).join(', ')}`);
    assert.equal(poses.has('idle1'), false, `${flyerId} flight must never flash idle1`);

    // Gentle glide when falling
    const falling = { ...initial, mode: 'fall' as const, y: 120, vy: 0 };
    const afterStep = stepSimPet(falling, flyer, null, 0.05, bounds, () => 0.5);
    assert.ok(afterStep.pet.y < 120 && afterStep.pet.y > 100, `${flyerId} should glide gently`);
  }
});

test('hopper (Coelho) executes parabolic hops above ground and never injects idle1 while hopping', () => {
  const bunny = getDemoPet('coelho');
  const bounds = { minX: 16, maxX: 460, maxAirY: 180 };
  let state = createInitialSimPet(bunny, bounds);
  state.hopCooldown = 0;

  let maxY = 0;
  for (let i = 0; i < 35; i++) {
    const res = stepSimPet(state, bunny, null, 0.03, bounds, () => 0.5);
    state = res.pet;
    if (state.y > maxY) maxY = state.y;
    if (state.mode === 'hop') {
      assert.notEqual(resolveSimPose('hopper', state), 'idle1');
    }
  }
  assert.ok(maxY > 20, `Expected bunny to hop above ground, got maxY=${maxY}`);
});

test('quadruped (Mostarda) chases grounded and bats a bouncing toy', () => {
  const cat = getDemoPet('mostarda');
  const bounds = { minX: 16, maxX: 460, maxAirY: 180 };
  let state = createInitialSimPet(cat, bounds);
  let toy: SimToyState | null = {
    x: state.x + 60,
    y: 12,
    vx: 0,
    vy: 0,
    rotation: 0,
    bounces: 0,
  };

  let hitCount = 0;
  for (let i = 0; i < 45; i++) {
    const res = stepSimPet(state, cat, toy, 0.03, bounds, () => 0.5);
    state = res.pet;
    toy = res.toy;
    assert.equal(state.y, 0, 'Quadruped chase must remain grounded');
    if (res.batchedHit) hitCount += 1;
  }
  assert.ok(hitCount >= 1, 'Expected cat to reach and bat the toy');
});

test('StorefrontHero contains zero hardcoded test prices', () => {
  const heroSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/StorefrontHero.tsx'),
    'utf8'
  );
  assert.equal(/R\$\s*[13],00/.test(heroSrc), false, 'Found hardcoded test price in StorefrontHero.tsx');
  assert.ok(heroSrc.includes('config.pricing.individualPrice'), 'StorefrontHero must read dynamic individualPrice from store_settings');
  assert.ok(heroSrc.includes('config.pricing.duoPrice'), 'StorefrontHero must read dynamic duoPrice from store_settings');
  assert.ok(heroSrc.includes('config.toys'), 'StorefrontHero must read dynamic toys from store_settings');
  assert.ok(heroSrc.includes('config.accessories'), 'StorefrontHero must read dynamic accessories from store_settings');
});
