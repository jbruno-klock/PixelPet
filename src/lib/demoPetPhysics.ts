import type {
  DemoPetFrameSet,
  DemoPetLocomotion,
  DemoPetPose,
  DemoPetProfile,
} from '../config/demoPets';

export type SimPetMode =
  | 'walk'
  | 'run'
  | 'fly'
  | 'hop'
  | 'chase'
  | 'sleep'
  | 'happy'
  | 'stretch'
  | 'idle'
  | 'fall'
  | 'grab';

export const WALK_PX_PER_FRAME = 18;
export const RUN_PX_PER_FRAME = 24;
export const MAX_SIM_DT = 0.05;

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
  /** Distance-synced frame accumulators (eliminates foot skating & locked loops) */
  walkDistAccum: number;
  runDistAccum: number;
  walkFrameIdx: number;
  runFrameIdx: number;
  /** Smooth body pitch angle in degrees for flying species (0 for grounded poses) */
  rotationDeg: number;
}

export interface SimBounds {
  minX: number;
  maxX: number;
  maxAirY: number;
}

export function lerpValue(current: number, target: number, alpha: number): number {
  const clamped = Math.max(0, Math.min(1, alpha));
  return current + (target - current) * clamped;
}

function dampAlpha(rate: number, dt: number): number {
  return 1 - Math.exp(-rate * dt);
}

export function createInitialSimPet(pet: DemoPetProfile, bounds: SimBounds): SimPetState {
  const startX = Math.round((bounds.minX + bounds.maxX) * 0.38);
  const startMode: SimPetMode =
    pet.locomotion === 'flyer' ? 'fly' : pet.locomotion === 'hopper' ? 'hop' : 'walk';
  return {
    x: startX,
    y: pet.locomotion === 'flyer' ? Math.min(76, bounds.maxAirY * 0.48) : 0,
    vx: pet.walkSpeed * 0.55,
    vy: 0,
    facingLeft: false,
    mode: startMode,
    modeTimer: 4.8,
    animTime: 0,
    targetX: Math.min(bounds.maxX - 12, startX + 125),
    targetY: pet.locomotion === 'flyer' ? Math.min(96, bounds.maxAirY * 0.58) : 0,
    hopCooldown: 0.18,
    walkDistAccum: 0,
    runDistAccum: 0,
    walkFrameIdx: 0,
    runFrameIdx: 0,
    rotationDeg: 0,
  };
}

const DEFAULT_FALLBACK_FRAMES: DemoPetFrameSet = {
  walk: ['walk1', 'walk2', 'walk3', 'walk4'],
  run: ['run1', 'run2', 'run3', 'run4'],
  idle: ['idle1'],
  happy: ['happy1'],
  sleep: ['sleep1'],
  stretch: [],
  screenTap: [],
  hasRealPngs: true,
  urls: {},
};

/**
 * Resolves the exact pose frame from the pet's auto-detected FrameSet.
 *
 * STRICT RULES:
 * - Walk cycle ALWAYS steps exclusively through `frameSet.walk` (`walk1..4` or `walk1..8`)
 *   using distance-synced `walkFrameIdx`. NEVER mixes `idle1` into walk!
 * - Run / Fly cycle ALWAYS steps exclusively through `frameSet.run` (`run1..4` or `run1..8`)
 *   using distance-synced `runFrameIdx` (or continuous wingbeat clock for flyers).
 *   NEVER mixes `idle1` into run or flight!
 * - Supports optional multi-frame extra states: `idle1..3`, `happy1..3`, `sleep1..2`,
 *   `stretch1..2`, `screen_tap1..2`.
 */
export function resolveSimPose(
  locomotion: DemoPetLocomotion,
  state: Pick<SimPetState, 'mode' | 'animTime' | 'y' | 'walkFrameIdx' | 'runFrameIdx'>,
  frameSet: DemoPetFrameSet = DEFAULT_FALLBACK_FRAMES
): DemoPetPose {
  const walkSeq = frameSet.walk.length > 0 ? frameSet.walk : DEFAULT_FALLBACK_FRAMES.walk;
  const runSeq = frameSet.run.length > 0 ? frameSet.run : walkSeq;
  const idleSeq = frameSet.idle.length > 0 ? frameSet.idle : DEFAULT_FALLBACK_FRAMES.idle;
  const happySeq = frameSet.happy.length > 0 ? frameSet.happy : DEFAULT_FALLBACK_FRAMES.happy;
  const sleepSeq = frameSet.sleep.length > 0 ? frameSet.sleep : DEFAULT_FALLBACK_FRAMES.sleep;

  if (state.mode === 'sleep') {
    return sleepSeq[Math.floor(state.animTime * 1.1) % sleepSeq.length];
  }

  if (state.mode === 'stretch') {
    if (frameSet.stretch.length > 0) {
      return frameSet.stretch[Math.floor(state.animTime * 1.6) % frameSet.stretch.length];
    }
    return happySeq[0];
  }

  if (state.mode === 'happy') {
    if (locomotion === 'flyer' && state.y > 8) {
      // Airborne happy flyer keeps wings flapping cleanly
      return runSeq[Math.floor(state.animTime * 11) % runSeq.length];
    }
    return happySeq[Math.floor(state.animTime * 4) % happySeq.length];
  }

  if (state.mode === 'idle') {
    if (idleSeq.length === 1) return idleSeq[0];
    // Natural blink cadence (mostly idle1, brief idle2/idle3)
    const tick = Math.floor(state.animTime * 2.5) % (idleSeq.length + 4);
    if (tick < 4) return idleSeq[0];
    return idleSeq[(tick - 3) % idleSeq.length];
  }

  if (locomotion === 'flyer') {
    if (state.mode === 'fly' || state.mode === 'chase' || state.mode === 'run' || state.mode === 'fall' || state.mode === 'grab' || state.y > 4) {
      return runSeq[Math.abs(state.runFrameIdx) % runSeq.length];
    }
    return walkSeq[Math.abs(state.walkFrameIdx) % walkSeq.length];
  }

  if (locomotion === 'hopper') {
    if (state.mode === 'chase' || state.mode === 'run') {
      return runSeq[Math.abs(state.runFrameIdx) % runSeq.length];
    }
    if (state.mode === 'grab' || state.mode === 'fall') {
      return runSeq[0];
    }
    // Rhythmic hop cycle strictly uses walk1..N (NEVER mixes idle1!)
    return walkSeq[Math.abs(state.walkFrameIdx) % walkSeq.length];
  }

  // Quadruped (Mostarda, Lily, Cão, Capivara)
  if (state.mode === 'chase' || state.mode === 'run' || state.mode === 'fall' || state.mode === 'grab') {
    return runSeq[Math.abs(state.runFrameIdx) % runSeq.length];
  }

  return walkSeq[Math.abs(state.walkFrameIdx) % walkSeq.length];
}

export function stepSimToy(
  toy: SimToyState,
  dt: number,
  bounds: SimBounds
): SimToyState {
  const clampedDt = Math.min(MAX_SIM_DT, Math.max(0.001, dt));
  const next = { ...toy };
  const gravity = 560;
  next.x += next.vx * clampedDt;
  next.vy -= gravity * clampedDt;
  next.y += next.vy * clampedDt;
  next.rotation += next.vx * clampedDt * 2.1;

  if (next.y <= 0) {
    next.y = 0;
    if (Math.abs(next.vy) > 45) {
      next.vy = Math.abs(next.vy) * 0.62;
      next.vx *= 0.88;
      next.bounces += 1;
    } else {
      next.vy = 0;
      next.vx *= Math.pow(0.28, clampedDt);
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
  rng: () => number = Math.random,
  speedMultiplier = 1
): StepSimResult {
  const clampedDt = Math.min(MAX_SIM_DT, Math.max(0.001, dt));
  const next: SimPetState = { ...current, animTime: current.animTime + clampedDt };
  const prevX = next.x;
  const prevY = next.y;
  let nextToy = toy ? stepSimToy(toy, clampedDt, bounds) : null;
  let batchedHit = false;

  const walkSpd = petProfile.walkSpeed * speedMultiplier;
  const runSpd = petProfile.runSpeed * speedMultiplier;

  if (next.mode === 'grab') {
    next.vx = lerpValue(next.vx, 0, dampAlpha(14, clampedDt));
    next.vy = lerpValue(next.vy, 0, dampAlpha(14, clampedDt));
    next.rotationDeg = lerpValue(next.rotationDeg, 0, dampAlpha(12, clampedDt));
    return { pet: next, toy: nextToy, batchedHit: false };
  }

  const finalizeFrameSync = () => {
    const movedX = Math.abs(next.x - prevX);
    const movedY = Math.abs(next.y - prevY);
    const moved2D = Math.hypot(movedX, movedY);

    if (petProfile.locomotion === 'flyer' && (next.mode === 'fly' || next.mode === 'chase' || next.mode === 'run' || next.mode === 'fall' || next.y > 4)) {
      // Smooth continuous wing flap accelerated gently by flight speed
      next.runDistAccum += moved2D + clampedDt * 230;
      while (next.runDistAccum >= RUN_PX_PER_FRAME) {
        next.runDistAccum -= RUN_PX_PER_FRAME;
        next.runFrameIdx = (next.runFrameIdx + 1) % 8;
      }
      // Natural climb/descent pitch tilt (positive vy = climbing nose-up -> negative CSS rotation when facing right!)
      const rawTilt = Math.max(-20, Math.min(20, -next.vy * 0.14));
      next.rotationDeg = lerpValue(next.rotationDeg, rawTilt, dampAlpha(9, clampedDt));
    } else {
      // Grounded locomotion: smoothly level pitch back to 0deg
      next.rotationDeg = lerpValue(next.rotationDeg, 0, dampAlpha(12, clampedDt));

      if (next.mode === 'run' || next.mode === 'chase') {
        next.runDistAccum += movedX;
        while (next.runDistAccum >= RUN_PX_PER_FRAME) {
          next.runDistAccum -= RUN_PX_PER_FRAME;
          next.runFrameIdx = (next.runFrameIdx + 1) % 8;
        }
      } else if (next.mode === 'walk' || next.mode === 'hop') {
        if (petProfile.locomotion === 'hopper') {
          // Sync hop frames cleanly to parabola phase + displacement
          if (next.y > 2) {
            next.walkFrameIdx = next.vy > 45 ? 1 : next.vy > -45 ? 2 : 3;
          } else {
            next.walkDistAccum += movedX;
            if (next.walkDistAccum >= WALK_PX_PER_FRAME) {
              next.walkDistAccum -= WALK_PX_PER_FRAME;
              next.walkFrameIdx = (next.walkFrameIdx + 1) % 4;
            } else {
              next.walkFrameIdx = 0;
            }
          }
        } else {
          // Quadruped & perched flyer walk: strictly synced to real horizontal pixels (~18px/frame)
          next.walkDistAccum += movedX;
          while (next.walkDistAccum >= WALK_PX_PER_FRAME) {
            next.walkDistAccum -= WALK_PX_PER_FRAME;
            next.walkFrameIdx = (next.walkFrameIdx + 1) % 8;
          }
        }
      }
    }
  };

  // Handle falling / smooth gliding after drag release
  if (next.mode === 'fall') {
    if (petProfile.locomotion === 'flyer') {
      const glideVx = next.facingLeft ? -44 : 44;
      next.vx = lerpValue(next.vx, glideVx, dampAlpha(5, clampedDt));
      next.vy = lerpValue(next.vy, -72, dampAlpha(6, clampedDt));
      next.x += next.vx * clampedDt;
      next.y = Math.max(0, next.y + next.vy * clampedDt);
      if (next.y <= 2) {
        next.y = 0;
        next.vy = 0;
        next.mode = 'happy';
        next.modeTimer = 1.4;
      }
    } else {
      next.vx = lerpValue(next.vx, 0, dampAlpha(4, clampedDt));
      next.vy -= 680 * clampedDt;
      next.x += next.vx * clampedDt;
      next.y += next.vy * clampedDt;
      if (next.y <= 0) {
        next.y = 0;
        next.vy = 0;
        next.mode = 'happy';
        next.modeTimer = 1.1;
      }
    }
    next.x = Math.max(bounds.minX, Math.min(bounds.maxX, next.x));
    finalizeFrameSync();
    return { pet: next, toy: nextToy, batchedHit: false };
  }

  // Active toy chase behavior
  if (nextToy && next.mode !== 'sleep') {
    const dx = nextToy.x - next.x;
    const dy = nextToy.y - next.y;
    const dist = Math.hypot(dx, dy);
    if (Math.abs(dx) > 4) {
      next.facingLeft = dx < 0;
    }

    if (petProfile.locomotion === 'flyer') {
      next.mode = 'chase';
      if (dist > 26) {
        const targetVx = (dx / dist) * runSpd;
        const targetVy = (dy / dist) * runSpd;
        next.vx = lerpValue(next.vx, targetVx, dampAlpha(7.5, clampedDt));
        next.vy = lerpValue(next.vy, targetVy, dampAlpha(7.5, clampedDt));
        next.x += next.vx * clampedDt;
        next.y = Math.max(8, Math.min(bounds.maxAirY, next.y + next.vy * clampedDt));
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
        const targetVx = Math.sign(dx) * runSpd;
        next.vx = lerpValue(next.vx, targetVx, dampAlpha(12, clampedDt));
        next.vy = 220;
      } else {
        batchedHit = true;
        nextToy = {
          ...nextToy,
          vx: (next.facingLeft ? -1 : 1) * (165 + rng() * 80),
          vy: 235 + rng() * 60,
        };
      }
    } else {
      // Quadruped grounded sprint after toy (stays firmly at y = 0!)
      next.mode = 'chase';
      next.y = 0;
      next.vy = 0;
      if (Math.abs(dx) > 28) {
        const targetVx = Math.sign(dx) * runSpd;
        next.vx = lerpValue(next.vx, targetVx, dampAlpha(9.5, clampedDt));
        next.x += next.vx * clampedDt;
      } else {
        next.vx = lerpValue(next.vx, 0, dampAlpha(12, clampedDt));
        batchedHit = true;
        nextToy = {
          ...nextToy,
          vx: (next.facingLeft ? -1 : 1) * (170 + rng() * 95),
          vy: 245 + rng() * 65,
        };
      }
    }

    next.x = Math.max(bounds.minX, Math.min(bounds.maxX, next.x));
    finalizeFrameSync();
    return { pet: next, toy: nextToy, batchedHit };
  }

  // Autonomous mode countdown & species-authentic behavior
  next.modeTimer -= clampedDt;

  if (next.mode === 'sleep') {
    next.vx = lerpValue(next.vx, 0, dampAlpha(10, clampedDt));
    if (next.y > 0) {
      next.vy = lerpValue(next.vy, -140, dampAlpha(8, clampedDt));
      next.y = Math.max(0, next.y + next.vy * clampedDt);
    } else {
      next.vy = 0;
    }
    finalizeFrameSync();
    return { pet: next, toy: nextToy, batchedHit: false };
  }

  if (next.mode === 'happy' || next.mode === 'stretch') {
    next.vx = lerpValue(next.vx, 0, dampAlpha(10, clampedDt));
    if (petProfile.locomotion === 'flyer' && next.y > 0) {
      const hoverVy = Math.sin(next.animTime * 7) * 24;
      next.vy = lerpValue(next.vy, hoverVy, dampAlpha(8, clampedDt));
      next.y = Math.max(12, Math.min(bounds.maxAirY, next.y + next.vy * clampedDt));
    } else {
      next.y = 0;
      next.vy = 0;
    }
    if (next.modeTimer <= 0) {
      next.mode =
        petProfile.locomotion === 'flyer'
          ? 'fly'
          : petProfile.locomotion === 'hopper'
            ? 'hop'
            : 'walk';
      next.modeTimer = 3.6 + rng() * 3.0;
    }
    finalizeFrameSync();
    return { pet: next, toy: nextToy, batchedHit: false };
  }

  if (petProfile.locomotion === 'flyer') {
    if (next.mode === 'fly') {
      const dx = next.targetX - next.x;
      const dy = next.targetY - next.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 16 || next.modeTimer <= 0) {
        if (rng() < 0.28 && next.y > 16) {
          // Smooth descent to perch & walk on taskbar
          next.mode = 'walk';
          next.modeTimer = 2.6 + rng() * 2.2;
          next.targetY = 0;
        } else {
          next.targetX = bounds.minX + rng() * Math.max(24, bounds.maxX - bounds.minX);
          next.targetY = 28 + rng() * Math.max(26, bounds.maxAirY - 28);
          next.modeTimer = 3.2 + rng() * 2.4;
        }
      } else {
        const cruiseSpeed = Math.max(108, petProfile.runSpeed * 0.76) * speedMultiplier;
        const desiredVx = (dx / dist) * cruiseSpeed;
        const waveVy = Math.sin(next.animTime * 5.2) * 28;
        const desiredVy = (dy / dist) * cruiseSpeed + waveVy;
        next.vx = lerpValue(next.vx, desiredVx, dampAlpha(4.8, clampedDt));
        next.vy = lerpValue(next.vy, desiredVy, dampAlpha(4.8, clampedDt));
        if (Math.abs(next.vx) > 6) {
          next.facingLeft = next.vx < 0;
        }
        next.x += next.vx * clampedDt;
        next.y = Math.max(10, Math.min(bounds.maxAirY, next.y + next.vy * clampedDt));
      }
    } else {
      // Perched on taskbar: descend smoothly, then walk a few steps before taking off again
      if (next.y > 0) {
        next.vy = lerpValue(next.vy, -110, dampAlpha(6, clampedDt));
        next.vx = lerpValue(next.vx, (next.facingLeft ? -1 : 1) * walkSpd * 0.5, dampAlpha(6, clampedDt));
        next.x += next.vx * clampedDt;
        next.y = Math.max(0, next.y + next.vy * clampedDt);
      } else {
        next.vy = 0;
        const desiredVx = (next.facingLeft ? -1 : 1) * walkSpd * 0.72;
        next.vx = lerpValue(next.vx, desiredVx, dampAlpha(8, clampedDt));
        next.x += next.vx * clampedDt;
      }
      if (next.modeTimer <= 0) {
        next.mode = 'fly';
        next.targetX = bounds.minX + rng() * Math.max(24, bounds.maxX - bounds.minX);
        next.targetY = 38 + rng() * Math.max(26, bounds.maxAirY - 38);
        next.modeTimer = 4.4 + rng() * 2.6;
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
        next.vx = lerpValue(next.vx, 0, 0.75);
        next.hopCooldown = 0.24 + rng() * 0.22;
      }
    } else {
      next.vx = lerpValue(next.vx, 0, dampAlpha(12, clampedDt));
      next.x += next.vx * clampedDt;
      next.hopCooldown -= clampedDt;
      if (next.mode === 'idle') {
        if (next.modeTimer <= 0) {
          next.mode = 'hop';
          next.facingLeft = rng() < 0.5;
          next.modeTimer = 3.6 + rng() * 2.8;
        }
      } else if (next.hopCooldown <= 0) {
        next.vx = (next.facingLeft ? -1 : 1) * walkSpd * 1.18;
        next.vy = 212 + rng() * 34;
      }
      if (next.modeTimer <= 0) {
        next.mode = rng() < 0.22 ? 'idle' : 'hop';
        next.facingLeft = rng() < 0.5;
        next.modeTimer = 2.8 + rng() * 2.8;
      }
    }
  } else {
    // Quadruped (Mostarda, Lily, Cão, Capivara): ALWAYS grounded on taskbar (y = 0)
    next.y = 0;
    next.vy = 0;
    if (next.mode === 'walk') {
      const targetVx = (next.facingLeft ? -1 : 1) * walkSpd;
      next.vx = lerpValue(next.vx, targetVx, dampAlpha(7.5, clampedDt));
      next.x += next.vx * clampedDt;
    } else if (next.mode === 'run') {
      const targetVx = (next.facingLeft ? -1 : 1) * runSpd * 0.88;
      next.vx = lerpValue(next.vx, targetVx, dampAlpha(9.0, clampedDt));
      next.x += next.vx * clampedDt;
    } else {
      next.vx = lerpValue(next.vx, 0, dampAlpha(10, clampedDt));
      next.x += next.vx * clampedDt;
    }

    if (next.modeTimer <= 0) {
      const r = rng();
      if (petProfile.calm && r < 0.36) {
        next.mode = 'idle';
        next.modeTimer = 2.4 + rng() * 2.0;
      } else if (!petProfile.calm && r < 0.18) {
        // Brief energetic ground zoomie run along taskbar!
        next.mode = 'run';
        next.facingLeft = rng() < 0.5;
        next.modeTimer = 1.9 + rng() * 1.3;
      } else if (r < 0.30) {
        next.mode = 'idle';
        next.modeTimer = 1.6 + rng() * 1.4;
      } else {
        next.mode = 'walk';
        next.facingLeft = rng() < 0.5;
        next.modeTimer = 3.4 + rng() * 3.0;
      }
    }
  }

  // Smooth turnaround at stage edges
  if (next.x <= bounds.minX) {
    next.x = bounds.minX;
    next.facingLeft = false;
    next.vx = Math.abs(next.vx);
  } else if (next.x >= bounds.maxX) {
    next.x = bounds.maxX;
    next.facingLeft = true;
    next.vx = -Math.abs(next.vx);
  }

  finalizeFrameSync();
  return { pet: next, toy: nextToy, batchedHit: false };
}
