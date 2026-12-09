import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEMO_PETS,
  DEMO_PET_POSES,
  WIN11_BLOOM_WALLPAPER_URL,
  getDemoPet,
} from '../src/data/demoPets';
import {
  createInitialSimPet,
  resolveSimPose,
  stepSimPet,
  type SimToyState,
} from '../src/lib/demoPetPhysics';

const PUBLIC_DIR = path.resolve(process.cwd(), 'public');

test('all 5 demo species sprites and Win11 wallpaper exist on disk as non-empty files', () => {
  assert.equal(DEMO_PETS.length, 5);

  for (const pet of DEMO_PETS) {
    for (const pose of DEMO_PET_POSES) {
      const rel = pet.sprites[pose].replace(/^\//, '');
      const fullPath = path.join(PUBLIC_DIR, rel);
      assert.equal(
        fs.existsSync(fullPath),
        true,
        `Missing sprite file on disk: ${fullPath}`
      );
      const stat = fs.statSync(fullPath);
      assert.ok(stat.size > 1000, `Sprite ${rel} is unexpectedly tiny (${stat.size} bytes)`);
    }
  }

  const wpPath = path.join(PUBLIC_DIR, WIN11_BLOOM_WALLPAPER_URL.replace(/^\//, ''));
  assert.equal(fs.existsSync(wpPath), true, `Missing wallpaper on disk: ${wpPath}`);
  assert.ok(fs.statSync(wpPath).size > 10000);
});

test('flyer (Calopsita) glides smoothly instead of hard-dropping and uses aerial poses', () => {
  const bird = getDemoPet('calopsita');
  const bounds = { minX: 16, maxX: 460, maxAirY: 180 };
  const initial = createInitialSimPet(bird, bounds);
  assert.equal(initial.mode, 'fly');
  assert.ok(initial.y > 0);

  const falling = { ...initial, mode: 'fall' as const, y: 120, vy: 0 };
  const afterStep = stepSimPet(falling, bird, null, 0.05, bounds, () => 0.5);
  assert.ok(afterStep.pet.y < 120 && afterStep.pet.y > 100, 'Flyer should glide gently');
  assert.ok(['run1', 'happy1'].includes(resolveSimPose('flyer', 'fly', 0.1, 60)));
});

test('hopper (Coelho) executes parabolic hops above ground', () => {
  const bunny = getDemoPet('coelho');
  const bounds = { minX: 16, maxX: 460, maxAirY: 180 };
  let state = createInitialSimPet(bunny, bounds);
  state.hopCooldown = 0;

  let maxY = 0;
  for (let i = 0; i < 30; i++) {
    const res = stepSimPet(state, bunny, null, 0.03, bounds, () => 0.5);
    state = res.pet;
    if (state.y > maxY) maxY = state.y;
  }
  assert.ok(maxY > 20, `Expected bunny to hop above ground, got maxY=${maxY}`);
});

test('quadruped (Gato) chases and bats a bouncing toy', () => {
  const cat = getDemoPet('gato');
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
  for (let i = 0; i < 40; i++) {
    const res = stepSimPet(state, cat, toy, 0.03, bounds, () => 0.5);
    state = res.pet;
    toy = res.toy;
    if (res.batchedHit) hitCount += 1;
  }
  assert.ok(hitCount >= 1, 'Expected cat to reach and bat the toy');
});
