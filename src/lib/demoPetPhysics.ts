import type { DemoPetLocomotion, DemoPetPose, DemoPetProfile } from '../data/demoPets';

export type SimPetMode = 'walk' | 'fly' | 'hop' | 'chase' | 'sleep' | 'happy' | 'idle' | 'fall' | 'grab';

export interface SimToyState {
  x: number;
  y: number; // height above ground (>= 0)
  vx: number;
  vy: number;
  rotation: number;
  bounces: number;
}

export interface SimPetState {
  x: number;
  y: number; // height above ground (>= 0)
  vx: number;
  vy: number;
  facingLeft: boolean;
  mode: SimPetMode;
  modeTimer: number; // seconds remaining
  animTime: number;
  targetX: number;
  targetY: number;
  hopCooldown: number;
}

export interface SimBounds {
  minX: number;
  maxX: number;
  maxAirY: number;
}

export function createInitialSimPet(pet: DemoPetProfile, bounds: SimBounds): SimPetState {
  const startX = Math.round((bounds.minX + bounds.maxX) * 0.42);
  const startMode: SimPetMode =
    pet.locomotion === 'flyer' ? 'fly' : pet.locomotion === 'hopper' ? 'hop' : 'walk';
  return {
    x: startX,
    y: pet.locomotion === 'flyer' ? Math.min(72, bounds.maxAirY * 0.45) : 0,
    vx: pet.walkSpeed,
    vy: 0,
    facingLeft: false,
    mode: startMode,
    modeTimer: 4.5,
    animTime: 0,
    targetX: Math.min(bounds.maxX - 12, startX + 110),
    targetY: pet.locomotion === 'flyer' ? Math.min(92, bounds.maxAirY * 0.55) : 0,
    hopCooldown: 0.25,
  };
}

export function resolveSimPose(
  locomotion: DemoPetLocomotion,
  mode: SimPetMode,
  animTime: number,
  y: number
): DemoPetPose {
  if (mode === 'sleep') return 'sleep1';
  if (mode === 'happy') {
    if (locomotion === 'flyer' && y > 10) {
      return Math.floor(animTime * 8) % 2 === 0 ? 'run1' : 'happy1';
    }
    return 'happy1';
  }
  if (mode === 'idle') return 'idle1';

  if (locomotion === 'flyer') {
    if (mode === 'fly' || mode === 'chase' || mode === 'fall' || mode === 'grab' || y > 8) {
      return Math.floor(animTime * 9) % 2 === 0 ? 'run1' : 'happy1';
    }
    return Math.floor(animTime * 6) % 2 === 0 ? 'walk1' : 'walk2';
  }

  if (locomotion === 'hopper') {
    if (y > 6 || mode === 'fall' || mode === 'grab') {
      return mode === 'chase' ? 'run1' : 'walk2';
    }
    if (mode === 'hop' || mode === 'walk') {
      return Math.floor(animTime * 6) % 2 === 0 ? 'walk1' : 'idle1';
    }
    return 'run1';
  }

  // Quadruped
  if (mode === 'chase') {
    return Math.floor(animTime * 10) % 2 === 0 ? 'run1' : 'walk2';
  }
  if (mode === 'fall' || mode === 'grab') return 'run1';
  return Math.floor(animTime * 6) % 2 === 0 ? 'walk1' : 'walk2';
}

export function stepSimToy(
  toy: SimToyState,
  dt: number,
  bounds: SimBounds
): SimToyState {
  const next = { ...toy };
  const gravity = 560;
  next.x += next.vx * dt;
  next.vy -= gravity * dt;
  next.y += next.vy * dt;
  next.rotation += next.vx * dt * 2.1;

  if (next.y <= 0) {
    next.y = 0;
    if (Math.abs(next.vy) > 45) {
      next.vy = Math.abs(next.vy) * 0.62;
      next.vx *= 0.88;
      next.bounces += 1;
    } else {
      next.vy = 0;
      next.vx *= Math.pow(0.28, dt);
      if (Math.abs(next.vx) < 8) next.vx = 0;
    }
  }

  if (next.x < bounds.minX) {
    next.x = bounds.minX;
    next.vx = Math.abs(next.vx) * 0.8;
  } else if (next.x > bounds.maxX) {
    next.x = bounds.maxX;
    next.vx = -Math.abs(next.vx) * 0.8;
  }

  return next;
}

export interface StepSimResult {
  pet: SimPetState;
  toy: SimToyState | null;
  batchedHit: boolean;
}

export function stepSimPet(
  current: SimPetState,
  petProfile: DemoPetProfile,
  toy: SimToyState | null,
  dt: number,
  bounds: SimBounds,
  rng: () => number = Math.random
): StepSimResult {
  const clampedDt = Math.min(0.05, Math.max(0.001, dt));
  const next: SimPetState = { ...current, animTime: current.animTime + clampedDt };
  let nextToy = toy ? stepSimToy(toy, clampedDt, bounds) : null;
  let batchedHit = false;

  if (next.mode === 'grab') {
    return { pet: next, toy: nextToy, batchedHit: false };
  }

  // Handle falling / smooth gliding after drag release
  if (next.mode === 'fall') {
    if (petProfile.locomotion === 'flyer') {
      // Gentle aerial glide instead of hard drop
      next.y = Math.max(0, next.y - 68 * clampedDt);
      next.x += (next.facingLeft ? -28 : 28) * clampedDt;
      if (next.y <= 2) {
        next.y = 0;
        next.vy = 0;
        next.mode = 'happy';
        next.modeTimer = 1.4;
      }
    } else {
      next.vy -= 680 * clampedDt;
      next.y += next.vy * clampedDt;
      if (next.y <= 0) {
        next.y = 0;
        next.vy = 0;
        next.mode = 'happy';
        next.modeTimer = 1.1;
      }
    }
    next.x = Math.max(bounds.minX, Math.min(bounds.maxX, next.x));
    return { pet: next, toy: nextToy, batchedHit: false };
  }

  // Active toy chase behavior
  if (nextToy && next.mode !== 'sleep') {
    const dx = nextToy.x - next.x;
    const dy = nextToy.y - next.y;
    const dist = Math.hypot(dx, dy);
    next.facingLeft = dx < 0;

    if (petProfile.locomotion === 'flyer') {
      next.mode = 'chase';
      if (dist > 26) {
        const speed = petProfile.runSpeed;
        next.x += (dx / dist) * speed * clampedDt;
        next.y = Math.max(4, Math.min(bounds.maxAirY, next.y + (dy / dist) * speed * clampedDt));
      } else {
        batchedHit = true;
        nextToy = {
          ...nextToy,
          vx: (next.facingLeft ? -1 : 1) * (150 + rng() * 90),
          vy: 230 + rng() * 70,
        };
      }
    } else if (petProfile.locomotion === 'hopper') {
      next.mode = 'chase';
      if (next.y > 0 || next.vy > 0) {
        next.vy -= 620 * clampedDt;
        next.y += next.vy * clampedDt;
        next.x += next.vx * clampedDt;
        if (next.y <= 0) {
          next.y = 0;
          next.vy = 0;
        }
      } else if (Math.abs(dx) > 28) {
        next.vx = Math.sign(dx) * petProfile.runSpeed;
        next.vy = 215;
      } else {
        batchedHit = true;
        nextToy = {
          ...nextToy,
          vx: (next.facingLeft ? -1 : 1) * (165 + rng() * 80),
          vy: 235 + rng() * 60,
        };
      }
    } else {
      next.mode = 'chase';
      if (Math.abs(dx) > 28) {
        next.x += Math.sign(dx) * petProfile.runSpeed * clampedDt;
      } else {
        batchedHit = true;
        nextToy = {
          ...nextToy,
          vx: (next.facingLeft ? -1 : 1) * (170 + rng() * 95),
          vy: 245 + rng() * 65,
        };
      }
    }

    next.x = Math.max(bounds.minX, Math.min(bounds.maxX, next.x));
    return { pet: next, toy: nextToy, batchedHit };
  }

  // Autonomous mode countdown & behavior
  next.modeTimer -= clampedDt;

  if (next.mode === 'sleep') {
    if (next.y > 0) {
      next.y = Math.max(0, next.y - 160 * clampedDt);
    }
    return { pet: next, toy: nextToy, batchedHit: false };
  }

  if (next.mode === 'happy') {
    if (petProfile.locomotion === 'flyer' && next.y > 0) {
      next.y = Math.max(12, next.y + Math.sin(next.animTime * 8) * 18 * clampedDt);
    }
    if (next.modeTimer <= 0) {
      next.mode =
        petProfile.locomotion === 'flyer'
          ? 'fly'
          : petProfile.locomotion === 'hopper'
            ? 'hop'
            : 'walk';
      next.modeTimer = 3.5 + rng() * 3;
    }
    return { pet: next, toy: nextToy, batchedHit: false };
  }

  if (petProfile.locomotion === 'flyer') {
    if (next.mode === 'fly') {
      const dx = next.targetX - next.x;
      const dy = next.targetY - next.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 14 || next.modeTimer <= 0) {
        if (rng() < 0.32 && next.y > 16) {
          // Land gently to perch on taskbar
          next.mode = 'walk';
          next.modeTimer = 2.6 + rng() * 2;
          next.targetY = 0;
        } else {
          next.targetX = bounds.minX + rng() * Math.max(20, bounds.maxX - bounds.minX);
          next.targetY = 26 + rng() * Math.max(24, bounds.maxAirY - 26);
          next.modeTimer = 3.2 + rng() * 2.5;
        }
      } else {
        const speed = 112;
        next.facingLeft = dx < 0;
        next.x += (dx / dist) * speed * clampedDt;
        next.y += (dy / dist) * speed * clampedDt + Math.sin(next.animTime * 6) * 14 * clampedDt;
        next.y = Math.max(8, Math.min(bounds.maxAirY, next.y));
      }
    } else {
      // Perched / gentle ground hop on taskbar, then take off again
      if (next.y > 0) {
        next.y = Math.max(0, next.y - 120 * clampedDt);
      } else {
        next.x += (next.facingLeft ? -1 : 1) * petProfile.walkSpeed * 0.65 * clampedDt;
      }
      if (next.modeTimer <= 0) {
        next.mode = 'fly';
        next.targetX = bounds.minX + rng() * Math.max(20, bounds.maxX - bounds.minX);
        next.targetY = 36 + rng() * Math.max(24, bounds.maxAirY - 36);
        next.modeTimer = 4.2 + rng() * 2.4;
      }
    }
  } else if (petProfile.locomotion === 'hopper') {
    if (next.y > 0 || next.vy > 0) {
      next.vy -= 620 * clampedDt;
      next.y += next.vy * clampedDt;
      next.x += next.vx * clampedDt;
      if (next.y <= 0) {
        next.y = 0;
        next.vy = 0;
        next.vx = 0;
        next.hopCooldown = 0.28 + rng() * 0.25;
      }
    } else {
      next.hopCooldown -= clampedDt;
      if (next.mode === 'idle') {
        if (next.modeTimer <= 0) {
          next.mode = 'hop';
          next.facingLeft = rng() < 0.5;
          next.modeTimer = 3.5 + rng() * 3;
        }
      } else if (next.hopCooldown <= 0) {
        next.vx = (next.facingLeft ? -1 : 1) * petProfile.walkSpeed * 1.15;
        next.vy = 205 + rng() * 35;
      }
      if (next.modeTimer <= 0) {
        next.mode = rng() < 0.25 ? 'idle' : 'hop';
        next.facingLeft = rng() < 0.5;
        next.modeTimer = 2.6 + rng() * 3;
      }
    }
  } else {
    // Quadruped (Gato, Cão, Capivara)
    if (next.y > 0) {
      next.y = Math.max(0, next.y - 240 * clampedDt);
    }
    if (next.mode === 'walk') {
      next.x += (next.facingLeft ? -1 : 1) * petProfile.walkSpeed * clampedDt;
    }
    if (next.modeTimer <= 0) {
      const r = rng();
      if (petProfile.calm && r < 0.45) {
        next.mode = 'idle';
        next.modeTimer = 2.8 + rng() * 2.4;
      } else if (r < 0.22) {
        next.mode = 'idle';
        next.modeTimer = 1.8 + rng() * 1.6;
      } else {
        next.mode = 'walk';
        next.facingLeft = rng() < 0.5;
        next.modeTimer = 3.2 + rng() * 3.2;
      }
    }
  }

  // Bounce cleanly off screen bounds
  if (next.x <= bounds.minX) {
    next.x = bounds.minX;
    next.facingLeft = false;
    next.vx = Math.abs(next.vx);
  } else if (next.x >= bounds.maxX) {
    next.x = bounds.maxX;
    next.facingLeft = true;
    next.vx = -Math.abs(next.vx);
  }

  return { pet: next, toy: nextToy, batchedHit: false };
}
