import type {
  CustomActionDef,
  CustomActionMotionType,
  LocomotionType,
  PersonalityId,
  SpeciesProfile,
  ToyStyle,
} from '../types';

export type PwaBackdropId = 'garden' | 'cream' | 'desk_clock' | 'oled_night' | 'dark_hd';

export interface PwaPetData {
  id: 'pet1' | 'pet2';
  name: string;
  personality: PersonalityId;
  speciesProfile: SpeciesProfile;
  customActions: CustomActionDef[];
  sprites: Record<string, string>;
}

export interface PwaUnlockedToys {
  baseToy: boolean;
  mouse: boolean;
  butterfly: boolean;
  bundle: boolean;
  baseToyStyle: ToyStyle;
  baseToyLabel: string;
}

export type PwaPetState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'jump'
  | 'fall'
  | 'sleep'
  | 'stretch'
  | 'happy'
  | 'hiss'
  | 'grab'
  | 'fly_takeoff'
  | 'fly_cruise'
  | 'fly_follow'
  | 'fly_land'
  | 'fly_loop'
  | 'swim'
  | 'custom';

export interface PwaPetActor {
  id: 'pet1' | 'pet2';
  index: number;
  name: string;
  personality: PersonalityId;
  speciesProfile: SpeciesProfile;
  customActions: CustomActionDef[];
  sprites: Record<string, string>;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  state: PwaPetState;
  stateTimer: number;
  stateDuration: number;
  animTimer: number;
  tiltAngle: number;
  spinAngle: number;
  scale: number;
  sizePx: number;
  targetX: number;
  targetY: number;
  hopPhase: number;
  swimPhase: number;
  bubbleTimer: number;
  loopStartX: number;
  loopStartY: number;
  loopRadius: number;
  loopProgress: number;
  activeCustomAction: CustomActionDef | null;
  recentTapTimestamps: number[];
  lastTapTimestamp: number;
  dragShakeAccumulator: number;
  lastDragX: number;
  activeHappyPose: 'happy1' | 'happy2' | 'happy3';
  activeIdlePose: 'idle1' | 'idle2';
  needBreather: boolean;
  walkFrames: string[];
  runFrames: string[];
  strideAccum: number;
  walkFrameIdx: number;
  runFrameIdx: number;
  jumpCooldown: number;
}

export interface PwaBallToy {
  active: boolean;
  style: ToyStyle;
  label: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  rotation: number;
  grabbed: boolean;
}

export interface PwaMouseToy {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  facing: 1 | -1;
  turnTimer: number;
  animPhase: number;
}

export interface PwaButterflyToy {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  wingPhase: number;
  targetX: number;
  targetY: number;
  retargetTimer: number;
}

export interface PwaParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  text: string;
  color: string;
  size: number;
}

export interface PwaSpeechBubble {
  petIndex: number;
  text: string;
  life: number;
  maxLife: number;
}

export interface PwaDuoActivity {
  kind: 'chase' | 'nap';
  chaserIndex: number;
  timer: number;
  duration: number;
  particleTimer: number;
}

export interface PwaSimulationState {
  width: number;
  height: number;
  safeTop: number;
  safeBottom: number;
  groundY: number;
  planType: '1_pet' | '2_pets';
  backdrop: PwaBackdropId;
  unlockedToys: PwaUnlockedToys;
  followFinger: boolean;
  soundEnabled: boolean;
  pointer: {
    active: boolean;
    x: number;
    y: number;
  };
  pets: PwaPetActor[];
  ball: PwaBallToy;
  mouse: PwaMouseToy;
  butterfly: PwaButterflyToy;
  particles: PwaParticle[];
  bubbles: PwaSpeechBubble[];
  duoActivity: PwaDuoActivity | null;
  duoCooldown: number;
  elapsedSec: number;
  /** Padrão Joaninha v4: flyers explore up to 94% of viewport height */
  flightCeilingRatio: number;
}

export interface PwaLongPressEvent {
  x: number;
  y: number;
  petIndex: number;
}

export const FLYER_FLIGHT_CEILING_RATIO = 0.94;
export const MAX_DT_SECONDS = 0.05;
export const RAPID_TAP_HISS_WINDOW_MS = 1400;
export const RAPID_TAP_HISS_COUNT = 4;
export const DOUBLE_TAP_WINDOW_MS = 320;
export const LONG_PRESS_DURATION_MS = 500;
export const LONG_PRESS_MAX_MOVE_PX = 14;

export const PWA_BACKDROP_OPTIONS: Array<{
  id: PwaBackdropId;
  label: string;
  shortLabel: string;
  isDark: boolean;
}> = [
  { id: 'garden', label: 'Jardim', shortLabel: 'Jardim', isDark: false },
  { id: 'cream', label: 'Creme Cozy', shortLabel: 'Creme', isDark: false },
  { id: 'desk_clock', label: 'Relógio de Mesa', shortLabel: 'Relógio', isDark: false },
  { id: 'oled_night', label: 'Noite OLED', shortLabel: 'OLED', isDark: true },
  { id: 'dark_hd', label: 'Escuro HD', shortLabel: 'Escuro', isDark: true },
];

export function resolvePwaUnlockedToys(
  selectedAddons: string[] | undefined,
  primarySpecies?: SpeciesProfile
): PwaUnlockedToys {
  const normalized = new Set(
    (Array.isArray(selectedAddons) ? selectedAddons : [])
      .map((s) => String(s || '').trim().toLowerCase())
      .filter(Boolean)
  );
  const bundle =
    normalized.has('bundle') ||
    normalized.has('pacote_completo') ||
    normalized.has('brinquedos_completo');
  const mouse = bundle || normalized.has('mouse') || normalized.has('ratinho');
  const butterfly = bundle || normalized.has('butterfly') || normalized.has('borboleta');

  return {
    baseToy: true,
    mouse,
    butterfly,
    bundle,
    baseToyStyle: primarySpecies?.toyStyle || 'ball_yarn',
    baseToyLabel: primarySpecies?.toyLabelPt || 'Bolinha',
  };
}

function clamp(v: number, min: number, max: number): number {
  if (min > max) return min;
  return Math.max(min, Math.min(max, v));
}

function detectOrderedFrames(
  sprites: Record<string, string>,
  prefix: 'walk' | 'run',
  maxFrames = 8
): string[] {
  const found: string[] = [];
  for (let i = 1; i <= maxFrames; i++) {
    const key = `${prefix}${i}`;
    if (sprites[key]) found.push(key);
  }
  return found;
}

function advanceGroundStride(pet: PwaPetActor, movedDx: number, isRun: boolean): void {
  const dist = Math.abs(movedDx);
  if (dist < 0.05) return;
  const frames = isRun ? pet.runFrames : pet.walkFrames;
  const frameCount = Math.max(1, frames.length);
  const sizeScale = clamp(pet.sizePx / 128, 0.75, 1.35);
  // Distance-synced stride matching Windows engine: 8-frame cycles step smoothly every ~13-16px
  const baseThreshold = isRun
    ? frameCount >= 6
      ? 15
      : 22
    : frameCount >= 6
      ? 13
      : 20;
  const threshold = baseThreshold * sizeScale;
  pet.strideAccum += dist;
  while (pet.strideAccum >= threshold) {
    pet.strideAccum -= threshold;
    if (isRun) {
      pet.runFrameIdx = (pet.runFrameIdx + 1) % frameCount;
    } else {
      pet.walkFrameIdx = (pet.walkFrameIdx + 1) % frameCount;
    }
  }
}

function personalitySpeedFactor(personality: PersonalityId): number {
  if (personality === 'eletrico') return 1.14;
  if (personality === 'dorminhoco') return 0.78;
  if (personality === 'brabo') return 1.08;
  return 1.0;
}

function computeGroundY(height: number, safeBottom: number): number {
  const bottomInset = Math.max(82, safeBottom + 74);
  return Math.max(140, height - bottomInset);
}

function computeFlightMinY(sim: PwaSimulationState): number {
  const usableHeight = Math.max(120, sim.groundY - sim.safeTop);
  const ceilingOffset = usableHeight * (1 - sim.flightCeilingRatio);
  return Math.max(sim.safeTop + 56, sim.safeTop + ceilingOffset + 40);
}

function pickWideFlyTarget(
  sim: PwaSimulationState,
  pet: PwaPetActor,
  rng: () => number = Math.random
): { x: number; y: number } {
  const padX = Math.max(58, pet.sizePx * 0.45);
  const minX = padX;
  const maxX = Math.max(minX + 20, sim.width - padX);
  const minY = computeFlightMinY(sim);
  const maxY = Math.max(minY + 30, sim.groundY - 46);

  // Pick a target far enough from current position so flyers never get stuck oscillating in corners
  let bestX = minX + rng() * (maxX - minX);
  let bestY = minY + rng() * (maxY - minY);
  for (let attempt = 0; attempt < 4; attempt++) {
    const candX = minX + rng() * (maxX - minX);
    const candY = minY + rng() * (maxY - minY);
    const dist = Math.hypot(candX - pet.x, candY - pet.y);
    if (dist >= Math.min(sim.width, sim.height) * 0.34) {
      bestX = candX;
      bestY = candY;
      break;
    }
  }
  return { x: bestX, y: bestY };
}

function spawnParticle(
  sim: PwaSimulationState,
  x: number,
  y: number,
  text: string,
  color: string,
  vx = 0,
  vy = -44,
  size = 18,
  life = 1.05
): void {
  if (sim.particles.length > 72) {
    sim.particles.splice(0, sim.particles.length - 72);
  }
  sim.particles.push({
    x,
    y,
    vx,
    vy,
    life,
    maxLife: life,
    text,
    color,
    size,
  });
}

function pushSpeechBubble(sim: PwaSimulationState, petIndex: number, text: string, duration = 1.8): void {
  const clean = String(text || '').trim();
  if (!clean) return;
  sim.bubbles = sim.bubbles.filter((b) => b.petIndex !== petIndex);
  sim.bubbles.push({
    petIndex,
    text: clean.slice(0, 28),
    life: duration,
    maxLife: duration,
  });
}

export function createPetPwaSimulation(params: {
  pets: PwaPetData[];
  planType: '1_pet' | '2_pets';
  selectedAddons?: string[];
  width: number;
  height: number;
  safeTop?: number;
  safeBottom?: number;
  backdrop?: PwaBackdropId;
}): PwaSimulationState {
  const width = Math.max(280, params.width);
  const height = Math.max(360, params.height);
  const safeTop = Math.max(0, params.safeTop ?? 12);
  const safeBottom = Math.max(0, params.safeBottom ?? 12);
  const groundY = computeGroundY(height, safeBottom);
  const baseSizePx = clamp(Math.round(Math.min(width, height) * 0.27), 108, 168);

  const primarySpecies = params.pets[0]?.speciesProfile;
  const unlockedToys = resolvePwaUnlockedToys(params.selectedAddons, primarySpecies);

  const actors: PwaPetActor[] = params.pets.slice(0, 2).map((petData, idx) => {
    const loco: LocomotionType = petData.speciesProfile.locomotionType || 'quadruped';
    const x =
      params.pets.length >= 2
        ? idx === 0
          ? width * 0.34
          : width * 0.66
        : width * 0.5;
    const startY =
      loco === 'aquatic'
        ? Math.max(safeTop + 110, height * 0.48)
        : loco === 'flyer'
          ? Math.max(safeTop + 120, groundY - 90)
          : groundY;

    const petSprites = petData.sprites || {};
    const detectedWalk = detectOrderedFrames(petSprites, 'walk', 8);
    const detectedRun = detectOrderedFrames(petSprites, 'run', 8);
    const walkFrames = detectedWalk.length > 0 ? detectedWalk : ['walk1'];
    const runFrames = detectedRun.length > 0 ? detectedRun : walkFrames;

    return {
      id: petData.id,
      index: idx,
      name: petData.name,
      personality: petData.personality,
      speciesProfile: petData.speciesProfile,
      customActions: Array.isArray(petData.customActions) ? petData.customActions : [],
      sprites: petSprites,
      x,
      y: startY,
      vx: 0,
      vy: 0,
      facing: idx === 1 ? -1 : 1,
      state: loco === 'aquatic' ? 'swim' : loco === 'flyer' ? 'fly_cruise' : 'idle',
      stateTimer: 0,
      stateDuration: loco === 'flyer' ? 3.2 : 2.2,
      animTimer: idx * 0.5,
      tiltAngle: 0,
      spinAngle: 0,
      scale: 1,
      sizePx: params.pets.length >= 2 ? Math.round(baseSizePx * 0.92) : baseSizePx,
      targetX: clamp(x + (idx === 0 ? 110 : -110), 64, width - 64),
      targetY: startY,
      hopPhase: 0,
      swimPhase: idx * 1.7,
      bubbleTimer: 0.9,
      loopStartX: x,
      loopStartY: startY,
      loopRadius: 56,
      loopProgress: 0,
      activeCustomAction: null,
      recentTapTimestamps: [],
      lastTapTimestamp: 0,
      dragShakeAccumulator: 0,
      lastDragX: x,
      activeHappyPose: 'happy1',
      activeIdlePose: 'idle1',
      needBreather: false,
      walkFrames,
      runFrames,
      strideAccum: 0,
      walkFrameIdx: 0,
      runFrameIdx: 0,
      jumpCooldown: 0,
    };
  });

  return {
    width,
    height,
    safeTop,
    safeBottom,
    groundY,
    planType: params.planType,
    backdrop: params.backdrop || 'garden',
    unlockedToys,
    followFinger: false,
    soundEnabled: true,
    pointer: { active: false, x: width * 0.5, y: height * 0.45 },
    pets: actors,
    ball: {
      active: false,
      style: unlockedToys.baseToyStyle,
      label: unlockedToys.baseToyLabel,
      x: width * 0.5,
      y: Math.max(safeTop + 90, groundY - 120),
      vx: 140,
      vy: -80,
      radius: 17,
      rotation: 0,
      grabbed: false,
    },
    mouse: {
      active: false,
      x: width * 0.25,
      y: groundY - 10,
      vx: 105,
      facing: 1,
      turnTimer: 2.4,
      animPhase: 0,
    },
    butterfly: {
      active: false,
      x: width * 0.72,
      y: Math.max(safeTop + 100, height * 0.34),
      vx: 65,
      vy: 20,
      wingPhase: 0,
      targetX: width * 0.3,
      targetY: Math.max(safeTop + 110, height * 0.36),
      retargetTimer: 2.0,
    },
    particles: [],
    bubbles: [],
    duoActivity: null,
    duoCooldown: 9.0,
    elapsedSec: 0,
    flightCeilingRatio: FLYER_FLIGHT_CEILING_RATIO,
  };
}

export function resizePetPwaSimulation(
  sim: PwaSimulationState,
  width: number,
  height: number,
  safeTop = sim.safeTop,
  safeBottom = sim.safeBottom
): void {
  sim.width = Math.max(280, width);
  sim.height = Math.max(360, height);
  sim.safeTop = Math.max(0, safeTop);
  sim.safeBottom = Math.max(0, safeBottom);
  sim.groundY = computeGroundY(sim.height, sim.safeBottom);

  const baseSizePx = clamp(Math.round(Math.min(sim.width, sim.height) * 0.27), 108, 168);
  for (const pet of sim.pets) {
    pet.sizePx = sim.pets.length >= 2 ? Math.round(baseSizePx * 0.92) : baseSizePx;
    const padX = Math.max(48, pet.sizePx * 0.4);
    pet.x = clamp(pet.x, padX, sim.width - padX);
    if (pet.speciesProfile.locomotionType === 'aquatic') {
      pet.y = clamp(pet.y, sim.safeTop + 70, sim.groundY);
    } else if (pet.speciesProfile.locomotionType === 'flyer') {
      pet.y = clamp(pet.y, computeFlightMinY(sim), sim.groundY);
    } else if (pet.state !== 'grab' && pet.state !== 'jump' && pet.state !== 'fall') {
      pet.y = sim.groundY;
    }
  }
  sim.mouse.y = sim.groundY - 10;
  sim.ball.x = clamp(sim.ball.x, 24, sim.width - 24);
  sim.ball.y = clamp(sim.ball.y, sim.safeTop + 24, sim.groundY - sim.ball.radius);
}

export function togglePwaToy(
  sim: PwaSimulationState,
  toy: 'ball' | 'mouse' | 'butterfly'
): boolean {
  if (toy === 'mouse' && !sim.unlockedToys.mouse) return false;
  if (toy === 'butterfly' && !sim.unlockedToys.butterfly) return false;

  if (toy === 'ball') {
    sim.ball.active = !sim.ball.active;
    if (sim.ball.active) {
      sim.ball.x = sim.width * 0.5;
      sim.ball.y = Math.max(sim.safeTop + 90, sim.groundY - 150);
      sim.ball.vx = (Math.random() < 0.5 ? -1 : 1) * 155;
      sim.ball.vy = -120;
      sim.ball.grabbed = false;
    }
    return sim.ball.active;
  }

  if (toy === 'mouse') {
    sim.mouse.active = !sim.mouse.active;
    if (sim.mouse.active) {
      sim.mouse.x = clamp(sim.width * 0.22, 48, sim.width - 48);
      sim.mouse.y = sim.groundY - 10;
      sim.mouse.vx = 110;
      sim.mouse.facing = 1;
      sim.mouse.turnTimer = 2.4;
    }
    return sim.mouse.active;
  }

  sim.butterfly.active = !sim.butterfly.active;
  if (sim.butterfly.active) {
    sim.butterfly.x = clamp(sim.width * 0.72, 60, sim.width - 60);
    sim.butterfly.y = Math.max(sim.safeTop + 96, sim.height * 0.32);
    sim.butterfly.targetX = clamp(sim.width * 0.28, 60, sim.width - 60);
    sim.butterfly.targetY = Math.max(sim.safeTop + 105, sim.height * 0.38);
    sim.butterfly.retargetTimer = 2.1;
  }
  return sim.butterfly.active;
}

export function triggerPetFlyLoop(sim: PwaSimulationState, petIndex = 0): boolean {
  const pet = sim.pets[petIndex];
  if (!pet) return false;
  sim.duoActivity = null;
  pet.state = 'fly_loop';
  pet.stateTimer = 0;
  pet.stateDuration = 1.25;
  pet.loopProgress = 0;
  pet.loopRadius = clamp(Math.min(sim.width, sim.height) * 0.13, 42, 74);
  const minY = computeFlightMinY(sim) + pet.loopRadius;
  const maxY = Math.max(minY + 10, sim.groundY - pet.loopRadius - 18);
  pet.loopStartX = clamp(pet.x, pet.loopRadius + 36, sim.width - pet.loopRadius - 36);
  pet.loopStartY = clamp(pet.y - 26, minY, maxY);
  pet.y = pet.loopStartY;
  pet.spinAngle = 0;
  pet.activeCustomAction = null;
  pushSpeechBubble(sim, pet.index, pet.speciesProfile.sounds.action || 'Pirueta!');
  spawnParticle(sim, pet.x, pet.y - 36, '✨', '#E06D4D', -24, -52, 18);
  spawnParticle(sim, pet.x + 14, pet.y - 28, '★', '#F2B84B', 26, -46, 16);
  return true;
}

export function triggerPetCustomAction(
  sim: PwaSimulationState,
  petIndex: number,
  action: CustomActionDef
): boolean {
  const pet = sim.pets[petIndex];
  if (!pet) return false;
  sim.duoActivity = null;
  pet.activeCustomAction = action;
  pet.state = 'custom';
  pet.stateTimer = 0;
  pet.spinAngle = 0;
  pet.tiltAngle = 0;

  const motion: CustomActionMotionType = action.motionType || 'stationary';
  switch (motion) {
    case 'fly_loop':
      pet.stateDuration = 1.3;
      pet.loopProgress = 0;
      pet.loopRadius = clamp(Math.min(sim.width, sim.height) * 0.13, 40, 72);
      pet.loopStartX = clamp(pet.x, pet.loopRadius + 36, sim.width - pet.loopRadius - 36);
      pet.loopStartY = clamp(
        pet.y - 34,
        computeFlightMinY(sim) + pet.loopRadius,
        Math.max(computeFlightMinY(sim) + pet.loopRadius + 10, sim.groundY - pet.loopRadius - 16)
      );
      break;
    case 'roll':
      pet.stateDuration = 1.15;
      pet.vx = pet.facing * 175 * Math.max(0.6, pet.speciesProfile.speedMultiplier);
      pet.vy = 0;
      break;
    case 'hop':
      pet.stateDuration = 1.2;
      pet.vy = -270;
      pet.vx = pet.facing * 55;
      break;
    case 'dart':
      pet.stateDuration = 0.95;
      pet.vx = pet.facing * 270 * Math.max(0.75, pet.speciesProfile.speedMultiplier);
      pet.vy = 0;
      break;
    case 'float_spin':
      pet.stateDuration = 1.45;
      pet.vx = 0;
      pet.vy = -34;
      break;
    case 'tremble':
      pet.stateDuration = 1.05;
      pet.vx = 0;
      pet.vy = 0;
      break;
    case 'stationary':
    default:
      pet.stateDuration = 1.3;
      pet.vx = 0;
      pet.vy = 0;
      break;
  }

  pushSpeechBubble(sim, pet.index, action.reactionText || action.label);
  spawnParticle(sim, pet.x, pet.y - pet.sizePx * 0.55, '✦', '#E06D4D', 0, -48, 18);
  return true;
}

export function triggerPetQuickAction(
  sim: PwaSimulationState,
  petIndex: number,
  action: 'pet' | 'jump' | 'sleep' | 'stretch' | 'fly_toggle' | 'pirueta'
): void {
  const pet = sim.pets[petIndex];
  if (!pet) return;
  sim.duoActivity = null;
  pet.activeCustomAction = null;
  pet.spinAngle = 0;

  if (action === 'pet') {
    pet.state = 'happy';
    pet.activeHappyPose = Math.random() < 0.5 ? 'happy1' : 'happy2';
    pet.stateTimer = 0;
    pet.stateDuration = 1.8;
    pet.vx = 0;
    pushSpeechBubble(sim, pet.index, pet.speciesProfile.sounds.happy || '♥');
    for (let i = 0; i < 3; i++) {
      spawnParticle(
        sim,
        pet.x + (i - 1) * 18,
        pet.y - pet.sizePx * 0.65,
        '♥',
        '#E06D4D',
        (i - 1) * 18,
        -50 - i * 10,
        18
      );
    }
    return;
  }

  if (action === 'pirueta') {
    triggerPetFlyLoop(sim, petIndex);
    return;
  }

  if (action === 'sleep') {
    pet.state = 'sleep';
    pet.stateTimer = 0;
    pet.stateDuration = 5.5;
    pet.vx = 0;
    pet.vy = 0;
    if (pet.speciesProfile.locomotionType !== 'aquatic') {
      pet.y = sim.groundY;
    }
    pushSpeechBubble(sim, pet.index, 'Zzz...');
    return;
  }

  if (action === 'stretch') {
    pet.state = 'stretch';
    pet.stateTimer = 0;
    pet.stateDuration = 1.8;
    pet.vx = 0;
    pushSpeechBubble(sim, pet.index, pet.speciesProfile.sounds.action || 'Aaaah~');
    return;
  }

  if (action === 'fly_toggle' && pet.speciesProfile.locomotionType === 'flyer') {
    if (
      pet.state === 'fly_cruise' ||
      pet.state === 'fly_takeoff' ||
      pet.state === 'fly_follow'
    ) {
      pet.state = 'fly_land';
      pet.stateTimer = 0;
      pet.stateDuration = 1.6;
      pet.targetX = clamp(pet.x + pet.facing * 70, 56, sim.width - 56);
      pet.targetY = sim.groundY;
    } else {
      pet.state = 'fly_takeoff';
      pet.stateTimer = 0;
      pet.stateDuration = 0.85;
      const target = pickWideFlyTarget(sim, pet);
      pet.targetX = target.x;
      pet.targetY = target.y;
    }
    return;
  }

  // jump
  if (pet.speciesProfile.locomotionType === 'flyer') {
    pet.state = 'fly_takeoff';
    pet.stateTimer = 0;
    pet.stateDuration = 0.8;
    const t = pickWideFlyTarget(sim, pet);
    pet.targetX = t.x;
    pet.targetY = t.y;
  } else if (pet.speciesProfile.locomotionType === 'aquatic') {
    pet.vy = -125;
    pet.vx = pet.facing * 95;
    spawnParticle(sim, pet.x, pet.y - 26, '○', '#6EC6E6', 0, -55, 16);
  } else if (pet.y >= sim.groundY - 6) {
    pet.state = 'jump';
    pet.stateTimer = 0;
    pet.stateDuration = 0.95;
    pet.vy = pet.speciesProfile.canJumpHigh ? -390 : -280;
    pet.vx = pet.facing * 85;
  }
  pushSpeechBubble(sim, pet.index, pet.speciesProfile.sounds.action || 'Upa!');
}

export function triggerDuoActivity(
  sim: PwaSimulationState,
  kind: 'chase' | 'nap'
): boolean {
  if (sim.pets.length < 2) return false;
  sim.duoActivity = {
    kind,
    chaserIndex: 0,
    timer: 0,
    duration: kind === 'nap' ? 6.0 : 5.2,
    particleTimer: 0,
  };
  sim.duoCooldown = 14;

  if (kind === 'nap') {
    const midX = clamp((sim.pets[0].x + sim.pets[1].x) * 0.5, 92, sim.width - 92);
    sim.pets[0].targetX = midX - 42;
    sim.pets[1].targetX = midX + 42;
    pushSpeechBubble(sim, 0, 'Soneca juntos ♥');
    pushSpeechBubble(sim, 1, 'Zzz ♥');
  } else {
    pushSpeechBubble(sim, 0, 'Pega-pega!');
    pushSpeechBubble(sim, 1, 'Haha!');
  }
  return true;
}

export function handlePetTap(
  sim: PwaSimulationState,
  petIndex: number,
  nowMs: number
): 'pet' | 'double_tap' | 'hiss' {
  const pet = sim.pets[petIndex];
  if (!pet) return 'pet';

  const isDoubleTap =
    pet.lastTapTimestamp > 0 && nowMs - pet.lastTapTimestamp <= DOUBLE_TAP_WINDOW_MS;
  pet.lastTapTimestamp = nowMs;

  pet.recentTapTimestamps = pet.recentTapTimestamps
    .filter((t) => nowMs - t <= RAPID_TAP_HISS_WINDOW_MS)
    .concat(nowMs);

  // 4 rapid taps irritate the pet -> hiss!
  if (pet.recentTapTimestamps.length >= RAPID_TAP_HISS_COUNT) {
    pet.recentTapTimestamps = [];
    sim.duoActivity = null;
    pet.state = 'hiss';
    pet.stateTimer = 0;
    pet.stateDuration = 1.35;
    pet.activeCustomAction = null;
    pet.vx = -pet.facing * 50;
    if (pet.speciesProfile.locomotionType !== 'aquatic' && pet.y >= sim.groundY - 4) {
      pet.vy = -120;
    }
    pushSpeechBubble(sim, pet.index, pet.speciesProfile.sounds.angry || 'Ei!');
    spawnParticle(sim, pet.x, pet.y - pet.sizePx * 0.65, '💢', '#D64545', 0, -45, 18);
    return 'hiss';
  }

  // Double tap -> 360° Pirueta for flyers or primary trick/jump
  if (isDoubleTap) {
    if (pet.speciesProfile.locomotionType === 'flyer') {
      triggerPetFlyLoop(sim, petIndex);
    } else if (pet.customActions.length > 0) {
      triggerPetCustomAction(sim, petIndex, pet.customActions[0]);
    } else if (pet.speciesProfile.locomotionType === 'aquatic') {
      triggerPetCustomAction(sim, petIndex, {
        id: 'custom1',
        label: 'Giro Aquático',
        frame1Prompt: '',
        frame2Prompt: '',
        motionType: 'float_spin',
        reactionText: pet.speciesProfile.sounds.action || 'Glub!',
        triggerOnPet: false,
      });
    } else {
      triggerPetQuickAction(sim, petIndex, 'jump');
    }
    return 'double_tap';
  }

  // Single tap -> affectionate petting + hearts + species sound
  triggerPetQuickAction(sim, petIndex, 'pet');
  return 'pet';
}

export function startPetGrab(sim: PwaSimulationState, petIndex: number, x: number, y: number): void {
  const pet = sim.pets[petIndex];
  if (!pet) return;
  sim.duoActivity = null;
  pet.state = 'grab';
  pet.stateTimer = 0;
  pet.activeCustomAction = null;
  pet.vx = 0;
  pet.vy = 0;
  pet.spinAngle = 0;
  pet.dragShakeAccumulator = 0;
  pet.lastDragX = x;
  pet.x = clamp(x, 36, sim.width - 36);
  pet.y = clamp(y + pet.sizePx * 0.25, sim.safeTop + 56, sim.groundY);
}

export function movePetGrab(
  sim: PwaSimulationState,
  petIndex: number,
  x: number,
  y: number
): boolean {
  const pet = sim.pets[petIndex];
  if (!pet || pet.state !== 'grab') return false;
  const dx = x - pet.lastDragX;
  pet.lastDragX = x;
  pet.x = clamp(x, 36, sim.width - 36);
  pet.y = clamp(y + pet.sizePx * 0.25, sim.safeTop + 56, sim.groundY);
  if (Math.abs(dx) > 2) {
    pet.facing = dx > 0 ? 1 : -1;
    pet.tiltAngle = clamp(dx * 0.012, -0.25, 0.25);
  }
  pet.dragShakeAccumulator = Math.max(0, pet.dragShakeAccumulator * 0.92 + Math.abs(dx));
  if (pet.dragShakeAccumulator > 190) {
    pet.dragShakeAccumulator = 0;
    pushSpeechBubble(sim, pet.index, pet.speciesProfile.sounds.angry || 'Eita!');
    spawnParticle(sim, pet.x, pet.y - pet.sizePx * 0.65, '💢', '#D64545', 0, -45, 16);
    return true;
  }
  return false;
}

export function releasePetGrab(
  sim: PwaSimulationState,
  petIndex: number,
  releaseVx = 0,
  releaseVy = 0
): void {
  const pet = sim.pets[petIndex];
  if (!pet || pet.state !== 'grab') return;
  const loco = pet.speciesProfile.locomotionType;
  pet.vx = clamp(releaseVx, -340, 340);
  pet.vy = clamp(releaseVy, -280, 220);

  if (loco === 'aquatic') {
    pet.state = 'swim';
    pet.stateTimer = 0;
    pet.stateDuration = 2.8;
    return;
  }

  if (loco === 'flyer') {
    // If released high in the air, flyers either gracefully catch air or flutter down
    if (sim.followFinger) {
      pet.state = 'fly_follow';
    } else if (pet.y < sim.groundY - 75 && releaseVy < 110) {
      pet.state = 'fly_cruise';
      const target = pickWideFlyTarget(sim, pet);
      pet.targetX = target.x;
      pet.targetY = target.y;
    } else {
      pet.state = 'fall';
      pet.vy = Math.min(pet.vy, 75);
    }
    pet.stateTimer = 0;
    pet.stateDuration = 2.8;
    return;
  }

  if (pet.y < sim.groundY - 4) {
    pet.state = 'fall';
    pet.stateTimer = 0;
    pet.stateDuration = 2.0;
  } else {
    pet.y = sim.groundY;
    pet.state = 'idle';
    pet.stateTimer = 0;
    pet.stateDuration = 1.6;
  }
}

export function hitTestPet(sim: PwaSimulationState, x: number, y: number): number {
  for (let i = sim.pets.length - 1; i >= 0; i--) {
    const pet = sim.pets[i];
    const halfW = pet.sizePx * 0.44;
    const topY = pet.y - pet.sizePx * 0.92;
    const botY = pet.y + 12;
    if (x >= pet.x - halfW && x <= pet.x + halfW && y >= topY && y <= botY) {
      return i;
    }
  }
  return -1;
}

export function hitTestBall(sim: PwaSimulationState, x: number, y: number): boolean {
  if (!sim.ball.active) return false;
  const hitRadius = Math.max(30, sim.ball.radius + 14);
  return Math.hypot(x - sim.ball.x, y - sim.ball.y) <= hitRadius;
}

function chooseNextAutonomousState(
  sim: PwaSimulationState,
  pet: PwaPetActor,
  rng: () => number
): void {
  const loco = pet.speciesProfile.locomotionType;
  const speed = clamp(pet.speciesProfile.speedMultiplier || 1, 0.25, 1.8) * personalitySpeedFactor(pet.personality);
  pet.stateTimer = 0;
  pet.activeCustomAction = null;
  pet.spinAngle = 0;

  if (loco === 'aquatic') {
    pet.state = 'swim';
    pet.stateDuration = 2.2 + rng() * 2.4;
    pet.targetX = clamp(56 + rng() * (sim.width - 112), 56, sim.width - 56);
    pet.targetY = clamp(
      sim.safeTop + 88 + rng() * Math.max(40, sim.groundY - sim.safeTop - 120),
      sim.safeTop + 88,
      sim.groundY - 20
    );
    return;
  }

  if (loco === 'flyer') {
    // Padrão Joaninha v4: flyers alternate curved takeoff, wide cruise across 94% height, smooth landing, and brief ground rest
    const onGround = pet.y >= sim.groundY - 12;
    if (onGround) {
      const roll = rng();
      if (roll < 0.55) {
        pet.state = 'fly_takeoff';
        pet.stateDuration = 0.82;
        const target = pickWideFlyTarget(sim, pet, rng);
        pet.targetX = target.x;
        pet.targetY = target.y;
      } else if (roll < 0.82) {
        pet.state = 'walk';
        pet.stateDuration = 1.8 + rng() * 1.6;
        pet.targetX = clamp(56 + rng() * (sim.width - 112), 56, sim.width - 56);
        pet.vx = (pet.targetX >= pet.x ? 1 : -1) * 76 * speed;
      } else {
        pet.state = rng() < 0.5 ? 'idle' : 'stretch';
        pet.stateDuration = 1.6 + rng() * 1.4;
        pet.vx = 0;
      }
      return;
    }

    const airRoll = rng();
    if (airRoll < 0.64) {
      pet.state = 'fly_cruise';
      pet.stateDuration = 2.2 + rng() * 2.2;
      const target = pickWideFlyTarget(sim, pet, rng);
      pet.targetX = target.x;
      pet.targetY = target.y;
    } else if (airRoll < 0.8) {
      triggerPetFlyLoop(sim, pet.index);
    } else {
      pet.state = 'fly_land';
      pet.stateDuration = 1.6;
      pet.targetX = clamp(56 + rng() * (sim.width - 112), 56, sim.width - 56);
      pet.targetY = sim.groundY;
    }
    return;
  }

  // Ground archetypes: quadruped, hopper, crawler
  const roll = rng();
  if (pet.personality === 'eletrico' && pet.needBreather) {
    pet.needBreather = false;
    pet.state = roll < 0.35 ? 'stretch' : 'idle';
    if (pet.state === 'idle') {
      pet.activeIdlePose = rng() < 0.62 ? 'idle2' : 'idle1';
    }
    pet.stateDuration = pet.state === 'stretch' ? 1.8 + rng() * 0.8 : 2.2 + rng() * 1.6;
    pet.vx = 0;
    return;
  }
  const sleepChance = pet.personality === 'dorminhoco' ? 0.28 : pet.personality === 'eletrico' ? 0.12 : 0.1;
  if (roll < sleepChance) {
    pet.state = 'sleep';
    pet.stateDuration = 3.8 + rng() * 2.6;
    pet.vx = 0;
  } else if (roll < sleepChance + 0.12) {
    pet.state = 'stretch';
    pet.stateDuration = 1.6 + rng() * 0.6;
    pet.vx = 0;
  } else if (roll < sleepChance + 0.24 && pet.customActions.length > 0) {
    const pick = pet.customActions[Math.floor(rng() * pet.customActions.length)];
    triggerPetCustomAction(sim, pet.index, pick);
  } else if (roll < 0.78) {
    pet.state = loco === 'crawler' ? 'walk' : rng() < 0.25 ? 'run' : 'walk';
    if (pet.personality === 'eletrico' && pet.state === 'run') {
      pet.needBreather = true;
    }
    pet.stateDuration = 2.2 + rng() * 2.2;
    pet.targetX = clamp(56 + rng() * (sim.width - 112), 56, sim.width - 56);
    const baseSpeed = pet.state === 'run' ? 142 : 84;
    pet.vx = (pet.targetX >= pet.x ? 1 : -1) * baseSpeed * speed;
  } else {
    pet.state = 'idle';
    pet.activeIdlePose = rng() < 0.62 ? 'idle2' : 'idle1';
    pet.stateDuration = 2.0 + rng() * 1.6;
    pet.vx = 0;
  }
}

function stepToys(sim: PwaSimulationState, dt: number, rng: () => number): void {
  // Base toy (ball / yarn / seed / bubble / insect)
  if (sim.ball.active && !sim.ball.grabbed) {
    const isBubble = sim.ball.style === 'bubble_orb';
    if (isBubble) {
      sim.ball.vy += Math.sin(sim.elapsedSec * 2.4) * 28 * dt - 8 * dt;
      sim.ball.vx *= 0.992;
      sim.ball.vy *= 0.985;
    } else {
      sim.ball.vy += 680 * dt;
      sim.ball.vx *= 0.995;
    }

    sim.ball.x += sim.ball.vx * dt;
    sim.ball.y += sim.ball.vy * dt;
    sim.ball.rotation += sim.ball.vx * dt * 0.04;

    const minX = sim.ball.radius + 10;
    const maxX = sim.width - sim.ball.radius - 10;
    const minY = sim.safeTop + sim.ball.radius + 16;
    const maxY = sim.groundY - sim.ball.radius;

    if (sim.ball.x < minX) {
      sim.ball.x = minX;
      sim.ball.vx = Math.abs(sim.ball.vx) * 0.78;
    } else if (sim.ball.x > maxX) {
      sim.ball.x = maxX;
      sim.ball.vx = -Math.abs(sim.ball.vx) * 0.78;
    }

    if (sim.ball.y < minY) {
      sim.ball.y = minY;
      sim.ball.vy = Math.abs(sim.ball.vy) * 0.7;
    } else if (sim.ball.y > maxY) {
      sim.ball.y = maxY;
      sim.ball.vy = isBubble ? -Math.abs(sim.ball.vy) * 0.7 : -Math.abs(sim.ball.vy) * 0.62;
      if (!isBubble && Math.abs(sim.ball.vy) < 34) {
        sim.ball.vy = 0;
        sim.ball.vx *= 0.92;
      }
    }
  }

  // Mouse toy (ground scurrier)
  if (sim.mouse.active) {
    sim.mouse.animPhase += dt * 11;
    sim.mouse.turnTimer -= dt;
    sim.mouse.y = sim.groundY - 10;
    sim.mouse.x += sim.mouse.vx * dt;
    if (sim.mouse.x < 36) {
      sim.mouse.x = 36;
      sim.mouse.vx = Math.abs(sim.mouse.vx);
      sim.mouse.facing = 1;
    } else if (sim.mouse.x > sim.width - 36) {
      sim.mouse.x = sim.width - 36;
      sim.mouse.vx = -Math.abs(sim.mouse.vx);
      sim.mouse.facing = -1;
    } else if (sim.mouse.turnTimer <= 0) {
      sim.mouse.turnTimer = 1.6 + rng() * 2.2;
      sim.mouse.facing = rng() < 0.5 ? 1 : -1;
      sim.mouse.vx = sim.mouse.facing * (95 + rng() * 45);
    }
  }

  // Butterfly toy (graceful aerial waves)
  if (sim.butterfly.active) {
    sim.butterfly.wingPhase += dt * 15;
    sim.butterfly.retargetTimer -= dt;
    const dx = sim.butterfly.targetX - sim.butterfly.x;
    const dy = sim.butterfly.targetY - sim.butterfly.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 26 || sim.butterfly.retargetTimer <= 0) {
      sim.butterfly.retargetTimer = 1.8 + rng() * 1.8;
      sim.butterfly.targetX = clamp(46 + rng() * (sim.width - 92), 46, sim.width - 46);
      sim.butterfly.targetY = clamp(
        sim.safeTop + 82 + rng() * Math.max(50, (sim.groundY - sim.safeTop) * 0.58),
        sim.safeTop + 82,
        sim.groundY - 76
      );
    }
    const desiredVx = dist > 1 ? (dx / dist) * 112 : 0;
    const desiredVy = dist > 1 ? (dy / dist) * 86 : 0;
    sim.butterfly.vx += (desiredVx - sim.butterfly.vx) * Math.min(1, dt * 3.5);
    sim.butterfly.vy += (desiredVy - sim.butterfly.vy) * Math.min(1, dt * 3.5);
    sim.butterfly.x = clamp(sim.butterfly.x + sim.butterfly.vx * dt, 30, sim.width - 30);
    sim.butterfly.y = clamp(
      sim.butterfly.y + (sim.butterfly.vy + Math.sin(sim.butterfly.wingPhase * 0.45) * 32) * dt,
      sim.safeTop + 60,
      sim.groundY - 64
    );
  }
}

function stepPetActor(
  sim: PwaSimulationState,
  pet: PwaPetActor,
  dt: number,
  rng: () => number
): void {
  const loco = pet.speciesProfile.locomotionType;
  const speed = clamp(pet.speciesProfile.speedMultiplier || 1, 0.25, 1.8) * personalitySpeedFactor(pet.personality);
  const padX = Math.max(46, pet.sizePx * 0.38);

  pet.animTimer += dt;
  pet.stateTimer += dt;
  if (pet.jumpCooldown > 0) {
    pet.jumpCooldown = Math.max(0, pet.jumpCooldown - dt);
  }

  // Grabbed by pointer -> position driven directly by movePetGrab
  if (pet.state === 'grab') {
    return;
  }

  // 1. Custom action state (all 7 motion types)
  if (pet.state === 'custom' && pet.activeCustomAction) {
    const motion = pet.activeCustomAction.motionType;
    if (motion === 'fly_loop') {
      pet.loopProgress = Math.min(1, pet.stateTimer / Math.max(0.4, pet.stateDuration));
      const angle = pet.loopProgress * Math.PI * 2;
      pet.x = clamp(
        pet.loopStartX + Math.sin(angle) * pet.loopRadius * pet.facing,
        padX,
        sim.width - padX
      );
      pet.y = clamp(
        pet.loopStartY - (1 - Math.cos(angle)) * pet.loopRadius * 0.85,
        computeFlightMinY(sim),
        sim.groundY
      );
      pet.spinAngle = angle * pet.facing;
    } else if (motion === 'roll') {
      pet.x = clamp(pet.x + pet.vx * dt, padX, sim.width - padX);
      pet.spinAngle = (pet.stateTimer / Math.max(0.3, pet.stateDuration)) * Math.PI * 2 * pet.facing;
      if (loco !== 'aquatic') pet.y = sim.groundY;
    } else if (motion === 'hop') {
      pet.vy += 680 * dt;
      pet.x = clamp(pet.x + pet.vx * dt, padX, sim.width - padX);
      pet.y += pet.vy * dt;
      if (pet.y >= sim.groundY) {
        pet.y = sim.groundY;
        if (pet.stateTimer < pet.stateDuration * 0.65) {
          pet.vy = -245;
        } else {
          pet.vy = 0;
        }
      }
    } else if (motion === 'dart') {
      pet.x = clamp(pet.x + pet.vx * dt, padX, sim.width - padX);
      if (pet.x <= padX + 2 || pet.x >= sim.width - padX - 2) {
        pet.vx = -pet.vx;
        pet.facing = pet.vx >= 0 ? 1 : -1;
      }
      if (loco !== 'aquatic' && loco !== 'flyer') pet.y = sim.groundY;
    } else if (motion === 'float_spin') {
      pet.y = clamp(pet.y + Math.sin(pet.stateTimer * 5) * 28 * dt + pet.vy * dt * 0.4, sim.safeTop + 78, sim.groundY);
      pet.spinAngle = pet.stateTimer * Math.PI * 2.4;
    } else if (motion === 'tremble') {
      pet.tiltAngle = Math.sin(pet.stateTimer * 44) * 0.14;
    }

    if (pet.stateTimer >= pet.stateDuration) {
      pet.activeCustomAction = null;
      pet.spinAngle = 0;
      pet.tiltAngle = 0;
      chooseNextAutonomousState(sim, pet, rng);
    }
    return;
  }

  // 2. Real 360° Pirueta (fly_loop)
  if (pet.state === 'fly_loop') {
    pet.loopProgress = Math.min(1, pet.stateTimer / Math.max(0.4, pet.stateDuration));
    const angle = pet.loopProgress * Math.PI * 2;
    pet.x = clamp(
      pet.loopStartX + Math.sin(angle) * pet.loopRadius * pet.facing,
      padX,
      sim.width - padX
    );
    pet.y = clamp(
      pet.loopStartY - (1 - Math.cos(angle)) * pet.loopRadius * 0.88,
      computeFlightMinY(sim),
      sim.groundY
    );
    pet.spinAngle = angle * pet.facing;
    if (pet.loopProgress >= 1) {
      pet.spinAngle = 0;
      pet.state = loco === 'flyer' ? 'fly_cruise' : 'idle';
      pet.stateTimer = 0;
      pet.stateDuration = 2.0;
      if (loco === 'flyer') {
        const next = pickWideFlyTarget(sim, pet, rng);
        pet.targetX = next.x;
        pet.targetY = next.y;
      }
    }
    return;
  }

  // 3. Flyer "Seguir dedo/cursor no ar" — ALWAYS evaluated BEFORE fall physics (Padrão Joaninha v4)
  if (
    loco === 'flyer' &&
    sim.followFinger &&
    pet.state !== 'happy' &&
    pet.state !== 'hiss' &&
    pet.state !== 'sleep'
  ) {
    pet.state = 'fly_follow';
    const aimX = clamp(sim.pointer.x, padX, sim.width - padX);
    const aimY = clamp(sim.pointer.y, computeFlightMinY(sim), sim.groundY - 12);
    const dx = aimX - pet.x;
    const dy = aimY - pet.y;
    const dist = Math.hypot(dx, dy);
    const maxSpeed = 235 * speed;
    if (dist > 14) {
      const desiredVx = (dx / dist) * Math.min(maxSpeed, dist * 3.4);
      const desiredVy = (dy / dist) * Math.min(maxSpeed, dist * 3.4);
      pet.vx += (desiredVx - pet.vx) * Math.min(1, dt * 6.5);
      pet.vy += (desiredVy - pet.vy) * Math.min(1, dt * 6.5);
    } else {
      pet.vx *= 0.85;
      pet.vy = Math.sin(sim.elapsedSec * 4.5) * 18;
    }
    pet.x = clamp(pet.x + pet.vx * dt, padX, sim.width - padX);
    pet.y = clamp(pet.y + pet.vy * dt, computeFlightMinY(sim), sim.groundY);
    if (Math.abs(pet.vx) > 8) pet.facing = pet.vx >= 0 ? 1 : -1;
    pet.tiltAngle = clamp((pet.vy / 220) * 0.34, -0.36, 0.36);
    return;
  }

  // 4. Duo activity override (chase / nap)
  if (sim.duoActivity && sim.pets.length >= 2) {
    const other = sim.pets[pet.index === 0 ? 1 : 0];
    if (sim.duoActivity.kind === 'nap') {
      const dx = pet.targetX - pet.x;
      if (Math.abs(dx) > 8) {
        pet.state = loco === 'aquatic' ? 'swim' : 'walk';
        pet.facing = dx >= 0 ? 1 : -1;
        pet.vx = pet.facing * 86 * speed;
        const prevX = pet.x;
        pet.x = clamp(pet.x + pet.vx * dt, padX, sim.width - padX);
        advanceGroundStride(pet, pet.x - prevX, false);
        if (loco !== 'aquatic') {
          pet.y = Math.min(sim.groundY, pet.y + 160 * dt);
        }
      } else {
        pet.state = 'sleep';
        pet.vx = 0;
        pet.vy = 0;
        if (loco !== 'aquatic') pet.y = sim.groundY;
      }
      pet.tiltAngle *= 0.85;
      return;
    }

    // Pega-pega (chase)
    const isChaser = sim.duoActivity.chaserIndex === pet.index;
    const dx = other.x - pet.x;
    const targetDir: 1 | -1 = isChaser ? (dx >= 0 ? 1 : -1) : dx >= 0 ? -1 : 1;
    pet.facing = targetDir;
    pet.state = loco === 'flyer' ? 'fly_cruise' : loco === 'aquatic' ? 'swim' : 'run';
    pet.vx = targetDir * (isChaser ? 155 : 138) * speed;
    const prevChaseX = pet.x;
    pet.x = clamp(pet.x + pet.vx * dt, padX, sim.width - padX);
    advanceGroundStride(pet, pet.x - prevChaseX, true);
    if (pet.x <= padX + 4 || pet.x >= sim.width - padX - 4) {
      sim.duoActivity.chaserIndex = sim.duoActivity.chaserIndex === 0 ? 1 : 0;
    }
    if (loco === 'hopper') {
      pet.hopPhase += dt * 9;
      pet.y = sim.groundY - Math.abs(Math.sin(pet.hopPhase)) * 22;
    } else if (loco === 'flyer') {
      pet.y = clamp(
        sim.groundY - 95 + Math.sin(sim.elapsedSec * 4 + pet.index) * 28,
        computeFlightMinY(sim),
        sim.groundY - 24
      );
    }
    return;
  }

  // 5. Active toy pursuit (Ball, Mouse, Butterfly) when not sleeping/happy/hiss/airborne
  const busyEmotion =
    pet.state === 'happy' ||
    pet.state === 'hiss' ||
    pet.state === 'sleep' ||
    pet.state === 'stretch' ||
    pet.state === 'jump' ||
    pet.state === 'fall';
  if (!busyEmotion) {
    const toyTarget =
      sim.butterfly.active
        ? { kind: 'butterfly' as const, x: sim.butterfly.x, y: sim.butterfly.y }
        : sim.mouse.active
          ? { kind: 'mouse' as const, x: sim.mouse.x, y: sim.mouse.y }
          : sim.ball.active
            ? { kind: 'ball' as const, x: sim.ball.x, y: sim.ball.y }
            : null;

    if (toyTarget) {
      const dx = toyTarget.x - pet.x;
      const dy = toyTarget.y - (pet.y - pet.sizePx * 0.35);
      const distX = Math.abs(dx);
      const dist = Math.hypot(dx, dy);

      if (loco === 'flyer' || loco === 'aquatic') {
        pet.state = loco === 'flyer' ? 'fly_cruise' : 'swim';
        const chaseSpeed = (loco === 'flyer' ? 190 : 125) * speed;
        if (dist > 18) {
          pet.vx += (((dx / dist) * chaseSpeed) - pet.vx) * Math.min(1, dt * 5);
          pet.vy += (((dy / dist) * chaseSpeed) - pet.vy) * Math.min(1, dt * 5);
        }
        pet.x = clamp(pet.x + pet.vx * dt, padX, sim.width - padX);
        pet.y = clamp(
          pet.y + pet.vy * dt,
          loco === 'flyer' ? computeFlightMinY(sim) : sim.safeTop + 76,
          sim.groundY
        );
        if (Math.abs(pet.vx) > 6) pet.facing = pet.vx >= 0 ? 1 : -1;
        pet.tiltAngle = loco === 'flyer' ? clamp((pet.vy / 220) * 0.32, -0.34, 0.34) : 0;

        if (toyTarget.kind === 'ball' && !sim.ball.grabbed && dist < 44) {
          sim.ball.vx = pet.facing * 200;
          sim.ball.vy = -170;
          spawnParticle(sim, sim.ball.x, sim.ball.y - 16, '✨', '#E06D4D', 0, -42, 16);
        }
        return;
      }

      // Ground pets chasing ball, mouse, or hopping below butterfly
      if (distX > 24) {
        pet.facing = dx >= 0 ? 1 : -1;
        pet.state = loco === 'crawler' ? 'walk' : 'run';
        const chaseVx = (loco === 'crawler' ? 76 : 148) * speed;
        pet.vx = pet.facing * chaseVx;
        const prevToyX = pet.x;
        pet.x = clamp(pet.x + pet.vx * dt, padX, sim.width - padX);
        advanceGroundStride(pet, pet.x - prevToyX, pet.state === 'run');
        if (loco === 'hopper') {
          pet.hopPhase += dt * 9;
          pet.y = sim.groundY - Math.abs(Math.sin(pet.hopPhase)) * 22;
        } else {
          pet.y = sim.groundY;
        }
      } else {
        if (toyTarget.kind === 'ball' && !sim.ball.grabbed && Math.abs(sim.ball.y - (sim.groundY - sim.ball.radius)) < 48) {
          sim.ball.vx = pet.facing * (185 + rng() * 65);
          sim.ball.vy = -240 - rng() * 80;
          spawnParticle(sim, sim.ball.x, sim.ball.y - 12, '★', '#F2B84B', 0, -48, 16);
        } else if (
          toyTarget.kind === 'butterfly' &&
          pet.y >= sim.groundY - 2 &&
          pet.jumpCooldown <= 0 &&
          loco !== 'crawler'
        ) {
          pet.state = 'jump';
          pet.vy = pet.speciesProfile.canJumpHigh ? -360 : -250;
          pet.vx = pet.facing * 45;
          pet.stateTimer = 0;
          pet.stateDuration = 0.85;
        }
      }
      return;
    }
  }

  // 6. Follow finger for ground/aquatic pets when active
  if (sim.followFinger && !busyEmotion) {
    const dx = sim.pointer.x - pet.x;
    if (loco === 'aquatic') {
      const dy = clamp(sim.pointer.y, sim.safeTop + 76, sim.groundY) - pet.y;
      const dist = Math.hypot(dx, dy);
      pet.state = 'swim';
      if (dist > 18) {
        pet.vx += (((dx / dist) * 145 * speed) - pet.vx) * Math.min(1, dt * 4.5);
        pet.vy += (((dy / dist) * 120 * speed) - pet.vy) * Math.min(1, dt * 4.5);
      } else {
        pet.vx *= 0.9;
        pet.vy *= 0.9;
      }
      pet.x = clamp(pet.x + pet.vx * dt, padX, sim.width - padX);
      pet.y = clamp(pet.y + pet.vy * dt, sim.safeTop + 76, sim.groundY);
      if (Math.abs(pet.vx) > 6) pet.facing = pet.vx >= 0 ? 1 : -1;
      return;
    }
    if (Math.abs(dx) > 22) {
      pet.facing = dx >= 0 ? 1 : -1;
      pet.state = loco === 'crawler' ? 'walk' : Math.abs(dx) > 120 ? 'run' : 'walk';
      pet.vx = pet.facing * (pet.state === 'run' ? 150 : 88) * speed;
      const prevFollowX = pet.x;
      pet.x = clamp(pet.x + pet.vx * dt, padX, sim.width - padX);
      advanceGroundStride(pet, pet.x - prevFollowX, pet.state === 'run');
      if (loco === 'hopper') {
        pet.hopPhase += dt * 8.5;
        pet.y = sim.groundY - Math.abs(Math.sin(pet.hopPhase)) * 20;
      } else {
        pet.y = sim.groundY;
      }
      return;
    }
  }

  // 7. Species-specific physics & state machine
  if (loco === 'aquatic') {
    pet.swimPhase += dt * 2.4;
    pet.bubbleTimer -= dt;
    if (pet.bubbleTimer <= 0) {
      pet.bubbleTimer = 1.1 + rng() * 1.4;
      const glyphs = ['°', 'o', '○'];
      const glyph = glyphs[Math.floor(rng() * glyphs.length)];
      spawnParticle(
        sim,
        pet.x + pet.facing * (pet.sizePx * 0.22),
        pet.y - pet.sizePx * 0.45,
        glyph,
        '#72C7E8',
        (rng() - 0.5) * 16,
        -42 - rng() * 18,
        14,
        1.4
      );
    }

    if (!busyEmotion) {
      const dx = pet.targetX - pet.x;
      const dy = pet.targetY - pet.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 22 || pet.stateTimer >= pet.stateDuration) {
        chooseNextAutonomousState(sim, pet, rng);
      } else {
        const swimSpeed = 96 * speed;
        pet.vx += (((dx / dist) * swimSpeed) - pet.vx) * Math.min(1, dt * 3.2);
        pet.vy += (((dy / dist) * swimSpeed) - pet.vy) * Math.min(1, dt * 3.2);
        pet.x = clamp(pet.x + pet.vx * dt, padX, sim.width - padX);
        pet.y = clamp(
          pet.y + (pet.vy + Math.sin(pet.swimPhase) * 18) * dt,
          sim.safeTop + 76,
          sim.groundY - 12
        );
        if (Math.abs(pet.vx) > 6) pet.facing = pet.vx >= 0 ? 1 : -1;
        pet.tiltAngle = clamp((pet.vy / 190) * 0.22, -0.24, 0.24);
      }
    } else if (pet.stateTimer >= pet.stateDuration) {
      chooseNextAutonomousState(sim, pet, rng);
    }
    return;
  }

  if (loco === 'flyer') {
    const minFlyY = computeFlightMinY(sim);
    if (pet.state === 'fly_takeoff') {
      const progress = clamp(pet.stateTimer / Math.max(0.35, pet.stateDuration), 0, 1);
      // Curved upward takeoff arc
      const arcVx = (pet.targetX >= pet.x ? 1 : -1) * 118 * speed;
      const arcVy = -210 * (1 - progress * 0.35);
      pet.vx += (arcVx - pet.vx) * Math.min(1, dt * 6);
      pet.vy += (arcVy - pet.vy) * Math.min(1, dt * 6);
      pet.x = clamp(pet.x + pet.vx * dt, padX, sim.width - padX);
      pet.y = clamp(pet.y + pet.vy * dt, minFlyY, sim.groundY);
      if (Math.abs(pet.vx) > 6) pet.facing = pet.vx >= 0 ? 1 : -1;
      pet.tiltAngle = clamp((pet.vy / 230) * 0.35, -0.38, 0.38);
      if (progress >= 1 || pet.y <= minFlyY + 12) {
        pet.state = 'fly_cruise';
        pet.stateTimer = 0;
        pet.stateDuration = 2.4 + rng() * 1.8;
      }
      return;
    }

    if (pet.state === 'fly_cruise') {
      const dx = pet.targetX - pet.x;
      const dy = pet.targetY - pet.y;
      const dist = Math.hypot(dx, dy);
      const cruiseSpeed = 165 * speed;
      if (dist > 20) {
        pet.vx += (((dx / dist) * cruiseSpeed) - pet.vx) * Math.min(1, dt * 4.2);
        pet.vy += (((dy / dist) * cruiseSpeed) - pet.vy) * Math.min(1, dt * 4.2);
      }
      pet.x = clamp(pet.x + pet.vx * dt, padX, sim.width - padX);
      pet.y = clamp(
        pet.y + (pet.vy + Math.sin(sim.elapsedSec * 4.2 + pet.index) * 18) * dt,
        minFlyY,
        sim.groundY - 22
      );
      if (Math.abs(pet.vx) > 6) pet.facing = pet.vx >= 0 ? 1 : -1;
      pet.tiltAngle = clamp((pet.vy / 220) * 0.34, -0.36, 0.36);

      if (dist <= 24 || pet.stateTimer >= pet.stateDuration) {
        chooseNextAutonomousState(sim, pet, rng);
      }
      return;
    }

    if (pet.state === 'fly_land') {
      const dx = pet.targetX - pet.x;
      const dy = sim.groundY - pet.y;
      const dist = Math.hypot(dx, dy);
      const landSpeed = 135 * speed;
      if (dist > 10 && pet.y < sim.groundY - 4) {
        pet.vx += (((dx / dist) * landSpeed) - pet.vx) * Math.min(1, dt * 5);
        pet.vy += (((dy / dist) * landSpeed) - pet.vy) * Math.min(1, dt * 5);
        pet.x = clamp(pet.x + pet.vx * dt, padX, sim.width - padX);
        pet.y = Math.min(sim.groundY, pet.y + pet.vy * dt);
        if (Math.abs(pet.vx) > 6) pet.facing = pet.vx >= 0 ? 1 : -1;
        pet.tiltAngle = clamp((pet.vy / 240) * 0.28, -0.3, 0.3);
      } else {
        pet.y = sim.groundY;
        pet.vx = 0;
        pet.vy = 0;
        pet.tiltAngle = 0;
        pet.state = 'idle';
        pet.stateTimer = 0;
        pet.stateDuration = 1.8;
      }
      return;
    }

    if (pet.state === 'fall') {
      // Gentle fluttering fall alternating fall1 / fall2 with low terminal velocity
      pet.vy = Math.min(125, pet.vy + 210 * dt);
      pet.vx *= 0.96;
      pet.x = clamp(
        pet.x + (pet.vx + Math.sin(pet.animTimer * 8) * 32) * dt,
        padX,
        sim.width - padX
      );
      pet.y += pet.vy * dt;
      pet.tiltAngle = Math.sin(pet.animTimer * 8) * 0.14;
      if (pet.y >= sim.groundY) {
        pet.y = sim.groundY;
        pet.vy = 0;
        pet.vx = 0;
        pet.tiltAngle = 0;
        pet.state = 'idle';
        pet.stateTimer = 0;
        pet.stateDuration = 1.4;
      }
      return;
    }
  }

  // Ground physics (quadruped, hopper, crawler, and landed flyer)
  if (pet.state === 'jump' || pet.state === 'fall') {
    pet.vy += 860 * dt;
    pet.x = clamp(pet.x + pet.vx * dt, padX, sim.width - padX);
    pet.y += pet.vy * dt;
    // Keep graceful 'jump' pose through the entire jump arc (never flip upside down into panic 'fall' at apex);
    // 'fall' is reserved strictly for pets dropped from a user drag.
    if (pet.state === 'jump') {
      pet.tiltAngle = clamp((pet.vy / 420) * 0.12 * pet.facing, -0.14, 0.14);
    } else {
      pet.tiltAngle = Math.sin(pet.animTimer * 10) * 0.12;
    }
    if (pet.y >= sim.groundY) {
      pet.y = sim.groundY;
      pet.vy = 0;
      pet.vx = 0;
      pet.tiltAngle = 0;
      pet.jumpCooldown = 0.85;
      pet.state = 'idle';
      pet.stateTimer = 0;
      pet.stateDuration = 1.4;
    }
    return;
  }

  if (pet.state === 'walk' || pet.state === 'run') {
    const prevWalkX = pet.x;
    pet.x += pet.vx * dt;
    if (pet.x <= padX) {
      pet.x = padX;
      pet.vx = Math.abs(pet.vx);
    } else if (pet.x >= sim.width - padX) {
      pet.x = sim.width - padX;
      pet.vx = -Math.abs(pet.vx);
    }
    advanceGroundStride(pet, pet.x - prevWalkX, pet.state === 'run');
    if (Math.abs(pet.vx) > 4) {
      pet.facing = pet.vx >= 0 ? 1 : -1;
    }
    if (loco === 'hopper') {
      pet.hopPhase += dt * (pet.state === 'run' ? 10 : 7.5);
      pet.y = sim.groundY - Math.abs(Math.sin(pet.hopPhase)) * (pet.state === 'run' ? 24 : 16);
    } else {
      pet.y = sim.groundY;
    }
    pet.tiltAngle *= 0.85;
  } else {
    pet.vx *= 0.85;
    if (pet.y < sim.groundY) {
      pet.vy += 860 * dt;
      pet.y = Math.min(sim.groundY, pet.y + pet.vy * dt);
      if (pet.y >= sim.groundY) pet.vy = 0;
    }
    pet.tiltAngle *= 0.85;
  }

  if (pet.state === 'sleep' && Math.floor(pet.animTimer * 1.1) > Math.floor((pet.animTimer - dt) * 1.1)) {
    spawnParticle(
      sim,
      pet.x + pet.facing * 18,
      pet.y - pet.sizePx * 0.62,
      'Z',
      '#7B6D63',
      12,
      -26,
      14,
      1.3
    );
  }

  if (pet.stateTimer >= pet.stateDuration) {
    chooseNextAutonomousState(sim, pet, rng);
  }
}

export function stepPetPwaSimulation(
  sim: PwaSimulationState,
  rawDt: number,
  rng: () => number = Math.random
): void {
  const dt = clamp(Number.isFinite(rawDt) ? rawDt : 0.016, 0.001, MAX_DT_SECONDS);
  sim.elapsedSec += dt;

  // Step duo activity lifecycle
  if (sim.duoActivity) {
    sim.duoActivity.timer += dt;
    sim.duoActivity.particleTimer += dt;
    if (sim.duoActivity.kind === 'nap' && sim.duoActivity.particleTimer >= 1.1) {
      sim.duoActivity.particleTimer = 0;
      const midX = (sim.pets[0].x + sim.pets[1].x) * 0.5;
      const topY = Math.min(sim.pets[0].y, sim.pets[1].y) - sim.pets[0].sizePx * 0.72;
      spawnParticle(sim, midX - 8, topY, '♥', '#E06D4D', -8, -32, 16, 1.3);
      spawnParticle(sim, midX + 12, topY - 4, 'Zzz', '#7B6D63', 10, -28, 13, 1.3);
    }
    if (sim.duoActivity.timer >= sim.duoActivity.duration) {
      sim.duoActivity = null;
    }
  } else if (sim.pets.length >= 2 && !sim.followFinger && !sim.ball.active && !sim.mouse.active && !sim.butterfly.active) {
    sim.duoCooldown -= dt;
    if (sim.duoCooldown <= 0) {
      triggerDuoActivity(sim, rng() < 0.5 ? 'chase' : 'nap');
    }
  }

  stepToys(sim, dt, rng);

  for (const pet of sim.pets) {
    stepPetActor(sim, pet, dt, rng);
  }

  // Update floating particles
  for (let i = sim.particles.length - 1; i >= 0; i--) {
    const p = sim.particles[i];
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.life <= 0) {
      sim.particles.splice(i, 1);
    }
  }

  // Update speech bubbles
  for (let i = sim.bubbles.length - 1; i >= 0; i--) {
    sim.bubbles[i].life -= dt;
    if (sim.bubbles[i].life <= 0) {
      sim.bubbles.splice(i, 1);
    }
  }
}

export function selectPetSpritePoseKey(pet: PwaPetActor): string {
  const sprites = pet.sprites;
  const pick = (...candidates: string[]): string => {
    for (const key of candidates) {
      if (sprites[key]) return key;
    }
    return Object.keys(sprites)[0] || 'idle1';
  };

  const t = pet.animTimer;
  const f2 = Math.floor(t * 5) % 2 === 0 ? 1 : 2;

  if (pet.state === 'custom' && pet.activeCustomAction) {
    const base = pet.activeCustomAction.id;
    return pick(`${base}_${f2}`, f2 === 1 ? 'happy1' : 'jump', 'idle1');
  }
  if (pet.state === 'fly_loop' || pet.state === 'fly_takeoff' || pet.state === 'fly_cruise' || pet.state === 'fly_follow' || pet.state === 'fly_land') {
    const flyFrames = pet.runFrames.length > 0 ? pet.runFrames : pet.walkFrames;
    const flyKey = flyFrames[Math.floor(t * 7) % flyFrames.length] || 'run1';
    return pick(flyKey, 'run1', 'walk1', 'jump', 'idle1');
  }
  if (pet.state === 'fall') {
    return pick(f2 === 1 ? 'fall1' : 'fall2', 'fall', 'jump', 'idle1');
  }
  if (pet.state === 'grab') {
    return pick('grab', 'fall1', 'jump', 'idle1');
  }
  if (pet.state === 'jump') {
    return pick('jump', 'run1', 'walk1', 'idle1');
  }
  if (pet.state === 'sleep') {
    return pick(f2 === 1 ? 'sleep1' : 'sleep2', 'sleep1', 'idle1');
  }
  if (pet.state === 'happy') {
    return pick(pet.activeHappyPose, 'happy1', 'happy2', 'happy3', 'idle1');
  }
  if (pet.state === 'hiss') {
    return pick('hiss', 'angry', 'jump', 'idle1');
  }
  if (pet.state === 'stretch') {
    return pick(f2 === 1 ? 'stretch1' : 'stretch2', 'stretch1', 'idle1');
  }
  if (pet.state === 'run') {
    const runKey = pet.runFrames[pet.runFrameIdx % Math.max(1, pet.runFrames.length)] || 'run1';
    return pick(runKey, 'run1', 'walk1', 'idle1');
  }
  if (pet.state === 'swim') {
    const swimKey = pet.walkFrames[Math.floor(t * 6) % Math.max(1, pet.walkFrames.length)] || 'walk1';
    return pick(swimKey, 'walk1', 'idle1');
  }
  if (pet.state === 'walk') {
    const walkKey = pet.walkFrames[pet.walkFrameIdx % Math.max(1, pet.walkFrames.length)] || 'walk1';
    return pick(walkKey, 'walk1', 'idle1');
  }
  if (pet.activeIdlePose === 'idle2') {
    const blinkFrame = Math.floor(t * 2.0) % 6 === 5 ? 'idle3' : 'idle2';
    return pick(blinkFrame, 'idle2', 'idle1');
  }
  return pick('idle1', 'idle2');
}

// ============================================================================
// Canvas 2D Retina HD Renderer + Pointer Gesture Controller
// ============================================================================

function drawBackdrop(
  ctx: CanvasRenderingContext2D,
  sim: PwaSimulationState,
  nowDate: Date
): void {
  const { width, height, groundY, backdrop, elapsedSec } = sim;

  if (backdrop === 'oled_night') {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, width, height);

    // Soft twinkling stars (deterministic uncorrelated positions)
    for (let i = 0; i < 42; i++) {
      const hashX = Math.sin((i + 1) * 12.9898 + 4.1414) * 43758.5453;
      const hashY = Math.sin((i + 1) * 78.233 + 1.618) * 43758.5453;
      const ux = hashX - Math.floor(hashX);
      const uy = hashY - Math.floor(hashY);
      const sx = 12 + ux * Math.max(40, width - 24);
      const sy = Math.max(18, sim.safeTop + 12) + uy * Math.max(120, groundY - sim.safeTop - 72);
      const alpha = 0.22 + 0.58 * (0.5 + 0.5 * Math.sin(elapsedSec * (1.2 + (i % 5) * 0.35) + i * 1.9));
      ctx.fillStyle = `rgba(255, 245, 214, ${alpha.toFixed(2)})`;
      const s = i % 7 === 0 ? 3 : 2;
      ctx.fillRect(Math.round(sx), Math.round(sy), s, s);
    }

    // Crescent moon
    const moonX = width * 0.82;
    const moonY = Math.max(96, sim.safeTop + 76);
    ctx.fillStyle = '#FBE9B7';
    ctx.beginPath();
    ctx.arc(moonX, moonY, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#000000';
    ctx.beginPath();
    ctx.arc(moonX + 7, moonY - 4, 15, 0, Math.PI * 2);
    ctx.fill();

    // Subtle dark horizon
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, groundY + 1);
    ctx.lineTo(width, groundY + 1);
    ctx.stroke();
    return;
  }

  if (backdrop === 'dark_hd') {
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, '#16131E');
    grad.addColorStop(0.7, '#221C2E');
    grad.addColorStop(1, '#1A1522');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Subtle studio floor highlight
    const floorGrad = ctx.createLinearGradient(0, groundY - 2, 0, height);
    floorGrad.addColorStop(0, '#2B2338');
    floorGrad.addColorStop(1, '#16121E');
    ctx.fillStyle = floorGrad;
    ctx.fillRect(0, groundY, width, height - groundY);

    ctx.strokeStyle = 'rgba(224, 109, 77, 0.25)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, groundY);
    ctx.lineTo(width, groundY);
    ctx.stroke();
    return;
  }

  if (backdrop === 'desk_clock') {
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, '#FBF6EC');
    grad.addColorStop(1, '#F0E4CE');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Desk wood shelf at groundY
    ctx.fillStyle = '#E6D4B8';
    ctx.fillRect(0, groundY, width, height - groundY);
    ctx.fillStyle = '#D6BF9C';
    ctx.fillRect(0, groundY, width, 3);

    // Live big digital clock centered in upper-middle backdrop
    const hh = String(nowDate.getHours()).padStart(2, '0');
    const mm = String(nowDate.getMinutes()).padStart(2, '0');
    const clockFontSize = clamp(Math.round(Math.min(width * 0.23, height * 0.16)), 56, 136);
    const clockY = Math.max(sim.safeTop + clockFontSize + 36, groundY * 0.44);

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(42, 33, 28, 0.16)';
    ctx.font = `800 ${clockFontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.fillText(`${hh}:${mm}`, width * 0.5, clockY);

    const dateStr = nowDate.toLocaleDateString('pt-BR', {
      weekday: 'long',
      day: '2-digit',
      month: 'long',
    });
    const formattedDate = dateStr.charAt(0).toUpperCase() + dateStr.slice(1);
    ctx.fillStyle = 'rgba(99, 86, 77, 0.46)';
    ctx.font = `600 ${clamp(Math.round(clockFontSize * 0.17), 13, 20)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.fillText(formattedDate, width * 0.5, clockY + clockFontSize * 0.54);
    ctx.restore();
    return;
  }

  if (backdrop === 'cream') {
    const grad = ctx.createRadialGradient(
      width * 0.5,
      groundY * 0.55,
      24,
      width * 0.5,
      groundY * 0.6,
      Math.max(width, height) * 0.78
    );
    grad.addColorStop(0, '#FFFDF9');
    grad.addColorStop(1, '#F6ECD8');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = '#EFE2CB';
    ctx.fillRect(0, groundY, width, height - groundY);
    ctx.fillStyle = '#E4D3B7';
    ctx.fillRect(0, groundY, width, 2);
    return;
  }

  // Default: 'garden' (Cozy pastel meadow)
  const sky = ctx.createLinearGradient(0, 0, 0, groundY);
  sky.addColorStop(0, '#CFEAF7');
  sky.addColorStop(0.55, '#EAF5EC');
  sky.addColorStop(1, '#FAF5E4');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);

  // Soft sunlit clouds
  const drawCloud = (cx: number, cy: number, r: number) => {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.arc(cx + r * 0.9, cy - r * 0.25, r * 0.85, 0, Math.PI * 2);
    ctx.arc(cx + r * 1.75, cy, r * 0.75, 0, Math.PI * 2);
    ctx.fill();
  };
  const drift = (elapsedSec * 6) % (width + 180);
  drawCloud(((drift + 60) % (width + 180)) - 90, Math.max(90, sim.safeTop + 76), 18);
  drawCloud(((drift + width * 0.55) % (width + 180)) - 90, Math.max(122, sim.safeTop + 114), 14);

  // Rolling pastel hills
  ctx.fillStyle = '#C9E1B4';
  ctx.beginPath();
  ctx.moveTo(0, groundY);
  ctx.quadraticCurveTo(width * 0.26, groundY - 56, width * 0.56, groundY - 12);
  ctx.quadraticCurveTo(width * 0.82, groundY - 54, width, groundY - 18);
  ctx.lineTo(width, groundY + 10);
  ctx.lineTo(0, groundY + 10);
  ctx.closePath();
  ctx.fill();

  // Foreground meadow grass
  const grass = ctx.createLinearGradient(0, groundY, 0, height);
  grass.addColorStop(0, '#A9CF8E');
  grass.addColorStop(1, '#8EB874');
  ctx.fillStyle = grass;
  ctx.fillRect(0, groundY, width, height - groundY);

  // Tiny pixel flowers
  for (let i = 0; i < 8; i++) {
    const fx = ((i + 0.5) / 8) * width + Math.sin(i * 3.1) * 18;
    const fy = groundY + 14 + (i % 3) * 14;
    ctx.fillStyle = i % 2 === 0 ? '#FFF7D6' : '#F6B6A3';
    ctx.fillRect(Math.round(fx), Math.round(fy), 5, 5);
    ctx.fillStyle = '#E8A838';
    ctx.fillRect(Math.round(fx + 1), Math.round(fy + 1), 3, 3);
  }
}

function drawToys(ctx: CanvasRenderingContext2D, sim: PwaSimulationState): void {
  // Base toy
  if (sim.ball.active) {
    const { x, y, radius, style, rotation } = sim.ball;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rotation);
    if (style === 'bubble_orb') {
      ctx.fillStyle = 'rgba(130, 214, 245, 0.35)';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.beginPath();
      ctx.arc(-radius * 0.34, -radius * 0.34, radius * 0.24, 0, Math.PI * 2);
      ctx.fill();
    } else if (style === 'ball_tennis') {
      ctx.fillStyle = '#C7EA46';
      ctx.strokeStyle = '#334218';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(-radius * 0.6, 0, radius * 0.65, -0.8, 0.8);
      ctx.stroke();
    } else if (style === 'seed_treat') {
      ctx.fillStyle = '#E6A94B';
      ctx.strokeStyle = '#4B3219';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 0, radius * 0.95, radius * 0.65, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#FFF0CC';
      ctx.beginPath();
      ctx.moveTo(-radius * 0.5, 0);
      ctx.lineTo(radius * 0.5, 0);
      ctx.stroke();
    } else if (style === 'insect_toy') {
      ctx.fillStyle = '#79B465';
      ctx.strokeStyle = '#253D1E';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 0, radius * 0.95, radius * 0.65, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#253D1E';
      ctx.fillRect(radius * 0.35, -3, 3, 3);
    } else {
      // ball_yarn
      ctx.fillStyle = '#E06D4D';
      ctx.strokeStyle = '#4A2418';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#F7C6B3';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, radius * 0.62, 0.2, 2.3);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, radius * 0.45, 3.1, 5.4);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Mouse toy
  if (sim.mouse.active) {
    const { x, y, facing, animPhase } = sim.mouse;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(facing, 1);
    const bob = Math.sin(animPhase) * 1.5;
    // Tail
    ctx.strokeStyle = '#D98E9A';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-12, 2);
    ctx.quadraticCurveTo(-22, -4 + bob, -26, 2);
    ctx.stroke();
    // Body
    ctx.fillStyle = '#A8A29E';
    ctx.strokeStyle = '#2A211C';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, bob, 14, 9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Ear
    ctx.fillStyle = '#F2B8C2';
    ctx.beginPath();
    ctx.arc(6, -8 + bob, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Eye & nose
    ctx.fillStyle = '#2A211C';
    ctx.fillRect(8, -2 + bob, 2.5, 2.5);
    ctx.fillStyle = '#E06D4D';
    ctx.fillRect(13, 0 + bob, 3, 3);
    ctx.restore();
  }

  // Butterfly toy
  if (sim.butterfly.active) {
    const { x, y, wingPhase, vx } = sim.butterfly;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(vx >= 0 ? 1 : -1, 1);
    const flap = 0.55 + 0.45 * Math.abs(Math.sin(wingPhase));
    // Wings
    ctx.fillStyle = '#F5A623';
    ctx.strokeStyle = '#4A2B0E';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(-6, -4, 9 * flap, 11, -0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#FFD166';
    ctx.beginPath();
    ctx.ellipse(6, -4, 9 * flap, 11, 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Body
    ctx.fillStyle = '#3B281E';
    ctx.fillRect(-1.5, -8, 3, 14);
    ctx.restore();
  }
}

export class PetPwaCanvasController {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private sim: PwaSimulationState;
  private imageCache = new Map<string, HTMLImageElement>();
  private rafId: number | null = null;
  private lastFrameTs = 0;
  private onLongPressMenu?: (ev: PwaLongPressEvent) => void;
  private onPetInteract?: (kind: 'pet' | 'double_tap' | 'hiss') => void;

  // Pointer gesture tracking
  private activePointerId: number | null = null;
  private pointerDownX = 0;
  private pointerDownY = 0;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private lastPointerTs = 0;
  private pointerVx = 0;
  private pointerVy = 0;
  private grabbedPetIndex = -1;
  private grabbedBall = false;
  private pointerMovedEnoughForDrag = false;
  private longPressTimer: number | null = null;
  private longPressFired = false;
  private audioCtx: AudioContext | null = null;

  constructor(params: {
    canvas: HTMLCanvasElement;
    simulation: PwaSimulationState;
    onLongPressMenu?: (ev: PwaLongPressEvent) => void;
    onPetInteract?: (kind: 'pet' | 'double_tap' | 'hiss') => void;
  }) {
    this.canvas = params.canvas;
    const context = params.canvas.getContext('2d');
    if (!context) {
      throw new Error('Canvas 2D indisponível neste dispositivo.');
    }
    this.ctx = context;
    this.sim = params.simulation;
    this.onLongPressMenu = params.onLongPressMenu;
    this.onPetInteract = params.onPetInteract;

    this.preloadSprites();
    this.bindPointerEvents();
  }

  private preloadSprites(): void {
    for (const pet of this.sim.pets) {
      for (const url of Object.values(pet.sprites)) {
        if (!url || this.imageCache.has(url)) continue;
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.src = url;
        this.imageCache.set(url, img);
      }
    }
  }

  private playSoftTone(kind: 'pet' | 'double_tap' | 'hiss'): void {
    if (!this.sim.soundEnabled || typeof window === 'undefined') return;
    try {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return;
      if (!this.audioCtx) {
        this.audioCtx = new AudioCtor();
      }
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume();
      }
      const now = this.audioCtx.currentTime;
      const osc = this.audioCtx.createOscillator();
      const gain = this.audioCtx.createGain();
      osc.connect(gain);
      gain.connect(this.audioCtx.destination);

      if (kind === 'hiss') {
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(240, now);
        osc.frequency.exponentialRampToValueAtTime(140, now + 0.14);
        gain.gain.setValueAtTime(0.05, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
        osc.start(now);
        osc.stop(now + 0.17);
      } else if (kind === 'double_tap') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(520, now);
        osc.frequency.exponentialRampToValueAtTime(860, now + 0.18);
        gain.gain.setValueAtTime(0.07, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
        osc.start(now);
        osc.stop(now + 0.23);
      } else {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(620, now);
        osc.frequency.exponentialRampToValueAtTime(780, now + 0.11);
        gain.gain.setValueAtTime(0.055, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
        osc.start(now);
        osc.stop(now + 0.14);
      }
    } catch {
      // Ignore blocked audio context
    }
  }

  public getSimulation(): PwaSimulationState {
    return this.sim;
  }

  public resize(width: number, height: number, safeTop = 12, safeBottom = 12): void {
    const dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    resizePetPwaSimulation(this.sim, width, height, safeTop, safeBottom);
  }

  public start(): void {
    if (this.rafId !== null) return;
    this.lastFrameTs = performance.now();
    const tick = (now: number) => {
      const rawDt = (now - this.lastFrameTs) / 1000;
      this.lastFrameTs = now;
      stepPetPwaSimulation(this.sim, rawDt);
      this.render();
      this.rafId = window.requestAnimationFrame(tick);
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  public stop(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.clearLongPressTimer();
    this.unbindPointerEvents();
  }

  private clearLongPressTimer(): void {
    if (this.longPressTimer !== null) {
      window.clearTimeout(this.longPressTimer);
      this.longPressTimer = null;
    }
  }

  private getCanvasPoint(ev: PointerEvent): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: ev.clientX - rect.left,
      y: ev.clientY - rect.top,
    };
  }

  private handlePointerDown = (ev: PointerEvent): void => {
    if (this.activePointerId !== null) return;
    this.activePointerId = ev.pointerId;
    try {
      this.canvas.setPointerCapture(ev.pointerId);
    } catch {
      // Ignore synthetic events in automated tests
    }

    const pt = this.getCanvasPoint(ev);
    this.pointerDownX = pt.x;
    this.pointerDownY = pt.y;
    this.lastPointerX = pt.x;
    this.lastPointerY = pt.y;
    this.lastPointerTs = performance.now();
    this.pointerVx = 0;
    this.pointerVy = 0;
    this.pointerMovedEnoughForDrag = false;
    this.longPressFired = false;

    this.sim.pointer = { active: true, x: pt.x, y: pt.y };

    if (hitTestBall(this.sim, pt.x, pt.y)) {
      this.grabbedBall = true;
      this.sim.ball.grabbed = true;
      this.grabbedPetIndex = -1;
      return;
    }

    const hitPet = hitTestPet(this.sim, pt.x, pt.y);
    this.grabbedPetIndex = hitPet;
    this.grabbedBall = false;

    this.clearLongPressTimer();
    this.longPressTimer = window.setTimeout(() => {
      if (this.activePointerId === ev.pointerId && !this.pointerMovedEnoughForDrag) {
        this.longPressFired = true;
        this.onLongPressMenu?.({
          x: pt.x,
          y: pt.y,
          petIndex: hitPet >= 0 ? hitPet : 0,
        });
      }
    }, LONG_PRESS_DURATION_MS);
  };

  private handlePointerMove = (ev: PointerEvent): void => {
    const pt = this.getCanvasPoint(ev);
    this.sim.pointer = { active: true, x: pt.x, y: pt.y };

    if (this.activePointerId !== ev.pointerId) return;

    const now = performance.now();
    const dtSec = Math.max(0.008, (now - this.lastPointerTs) / 1000);
    this.pointerVx = (pt.x - this.lastPointerX) / dtSec;
    this.pointerVy = (pt.y - this.lastPointerY) / dtSec;
    this.lastPointerX = pt.x;
    this.lastPointerY = pt.y;
    this.lastPointerTs = now;

    const moveDist = Math.hypot(pt.x - this.pointerDownX, pt.y - this.pointerDownY);
    if (moveDist > LONG_PRESS_MAX_MOVE_PX) {
      this.clearLongPressTimer();
      if (!this.pointerMovedEnoughForDrag) {
        this.pointerMovedEnoughForDrag = true;
        if (this.grabbedPetIndex >= 0 && !this.longPressFired) {
          startPetGrab(this.sim, this.grabbedPetIndex, pt.x, pt.y);
        }
      }
    }

    if (this.grabbedBall) {
      this.sim.ball.x = clamp(pt.x, this.sim.ball.radius, this.sim.width - this.sim.ball.radius);
      this.sim.ball.y = clamp(
        pt.y,
        this.sim.safeTop + this.sim.ball.radius,
        this.sim.groundY - this.sim.ball.radius
      );
      return;
    }

    if (this.grabbedPetIndex >= 0 && this.pointerMovedEnoughForDrag) {
      const shook = movePetGrab(this.sim, this.grabbedPetIndex, pt.x, pt.y);
      if (shook) {
        this.playSoftTone('hiss');
      }
    }
  };

  private handlePointerUp = (ev: PointerEvent): void => {
    if (this.activePointerId !== ev.pointerId) return;
    this.clearLongPressTimer();
    try {
      this.canvas.releasePointerCapture(ev.pointerId);
    } catch {
      // Ignore
    }

    if (this.grabbedBall) {
      this.sim.ball.grabbed = false;
      this.sim.ball.vx = clamp(this.pointerVx * 0.45, -520, 520);
      this.sim.ball.vy = clamp(this.pointerVy * 0.45, -560, 420);
    } else if (this.grabbedPetIndex >= 0) {
      if (this.pointerMovedEnoughForDrag) {
        releasePetGrab(
          this.sim,
          this.grabbedPetIndex,
          this.pointerVx * 0.32,
          this.pointerVy * 0.32
        );
      } else if (!this.longPressFired) {
        const result = handlePetTap(this.sim, this.grabbedPetIndex, performance.now());
        this.playSoftTone(result);
        this.onPetInteract?.(result);
      }
    }

    this.activePointerId = null;
    this.grabbedPetIndex = -1;
    this.grabbedBall = false;
    this.pointerMovedEnoughForDrag = false;
  };

  private handlePointerCancel = (ev: PointerEvent): void => {
    if (this.activePointerId !== ev.pointerId) return;
    this.clearLongPressTimer();
    if (this.grabbedBall) {
      this.sim.ball.grabbed = false;
    }
    if (this.grabbedPetIndex >= 0 && this.pointerMovedEnoughForDrag) {
      releasePetGrab(this.sim, this.grabbedPetIndex, 0, 0);
    }
    this.activePointerId = null;
    this.grabbedPetIndex = -1;
    this.grabbedBall = false;
  };

  private bindPointerEvents(): void {
    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    this.canvas.addEventListener('pointermove', this.handlePointerMove);
    this.canvas.addEventListener('pointerup', this.handlePointerUp);
    this.canvas.addEventListener('pointercancel', this.handlePointerCancel);
  }

  private unbindPointerEvents(): void {
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    this.canvas.removeEventListener('pointermove', this.handlePointerMove);
    this.canvas.removeEventListener('pointerup', this.handlePointerUp);
    this.canvas.removeEventListener('pointercancel', this.handlePointerCancel);
  }

  public render(): void {
    const ctx = this.ctx;
    const sim = this.sim;

    drawBackdrop(ctx, sim, new Date());
    drawToys(ctx, sim);

    // Draw each pet with crisp pixel-art scaling, ground shadow, tilt & 360° spin
    for (const pet of sim.pets) {
      const altitude = Math.max(0, sim.groundY - pet.y);
      const shadowScale = clamp(1 - altitude / 340, 0.28, 1);
      const isDarkBackdrop = sim.backdrop === 'oled_night' || sim.backdrop === 'dark_hd';

      // Soft contact shadow on ground
      ctx.save();
      ctx.fillStyle = isDarkBackdrop ? 'rgba(0,0,0,0.42)' : 'rgba(42,33,28,0.16)';
      ctx.beginPath();
      ctx.ellipse(
        pet.x,
        sim.groundY + 3,
        pet.sizePx * 0.28 * shadowScale,
        7 * shadowScale,
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();
      ctx.restore();

      const poseKey = selectPetSpritePoseKey(pet);
      const spriteUrl = pet.sprites[poseKey] || Object.values(pet.sprites)[0];
      const img = spriteUrl ? this.imageCache.get(spriteUrl) : undefined;

      ctx.save();
      ctx.translate(pet.x, pet.y - pet.sizePx * 0.45);
      const totalRot = pet.spinAngle + pet.tiltAngle;
      if (Math.abs(totalRot) > 0.001) {
        ctx.rotate(totalRot);
      }
      ctx.scale(pet.facing, 1);
      ctx.imageSmoothingEnabled = false;

      if (img && img.complete && img.naturalWidth > 0) {
        const aspect = img.naturalWidth / Math.max(1, img.naturalHeight);
        const drawH = pet.sizePx;
        const drawW = drawH * aspect;
        ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
      } else {
        // Warm fallback silhouette while sprite PNG decodes
        ctx.fillStyle = '#E06D4D';
        ctx.beginPath();
        ctx.arc(0, 0, pet.sizePx * 0.26, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Draw speech bubbles above pets
    for (const bubble of sim.bubbles) {
      const pet = sim.pets[bubble.petIndex];
      if (!pet) continue;
      const alpha = clamp(bubble.life / Math.min(0.4, bubble.maxLife), 0, 1);
      const bx = clamp(pet.x, 76, sim.width - 76);
      const by = Math.max(sim.safeTop + 72, pet.y - pet.sizePx - 14);

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = '700 13px "Plus Jakarta Sans", system-ui, sans-serif';
      const tw = ctx.measureText(bubble.text).width;
      const pillW = tw + 22;
      const pillH = 28;

      ctx.fillStyle = 'rgba(255, 253, 249, 0.96)';
      ctx.strokeStyle = '#E6D6BE';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(bx - pillW / 2, by - pillH / 2, pillW, pillH, 12);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#2A211C';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(bubble.text, bx, by + 0.5);
      ctx.restore();
    }

    // Draw particles
    for (const p of sim.particles) {
      const alpha = clamp(p.life / p.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.font = `700 ${p.size}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(p.text, p.x, p.y);
      ctx.restore();
    }
  }
}
