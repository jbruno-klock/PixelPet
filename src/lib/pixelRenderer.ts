import type { AnimalTypeId, PetPalette } from '../types';

export type SpritePoseName =
  | 'idle1'
  | 'idle2'
  | 'idle3'
  | 'walk1'
  | 'walk2'
  | 'walk3'
  | 'walk4'
  | 'walk5'
  | 'walk6'
  | 'walk7'
  | 'walk8'
  | 'run1'
  | 'run2'
  | 'run3'
  | 'run4'
  | 'run5'
  | 'run6'
  | 'run7'
  | 'run8'
  | 'stretch1'
  | 'stretch2'
  | 'sleep1'
  | 'sleep2'
  | 'happy1'
  | 'happy2'
  | 'happy3'
  | 'crouch'
  | 'jump'
  | 'grab'
  | 'fall1'
  | 'fall2'
  | 'hiss'
  | 'bite'
  | 'scratch_prep'
  | 'scratch'
  | 'stalk'
  | 'sprint'
  | 'flip'
  | 'spin_jump';

export type ToySpriteName =
  | 'ball1'
  | 'ball2'
  | 'ball3'
  | 'ball4'
  | 'mouse1'
  | 'mouse2'
  | 'butterfly1'
  | 'butterfly2';

export const BASE_35_SPRITES: SpritePoseName[] = [
  'idle1', 'idle2', 'idle3',
  'walk1', 'walk2', 'walk3', 'walk4', 'walk5', 'walk6', 'walk7', 'walk8',
  'run1', 'run2', 'run3', 'run4', 'run5', 'run6', 'run7', 'run8',
  'stretch1', 'stretch2',
  'sleep1', 'sleep2',
  'happy1', 'happy2', 'happy3',
  'crouch', 'jump', 'grab', 'fall1', 'fall2',
  'hiss', 'bite', 'scratch_prep', 'scratch',
];

export const PERSONALITY_EXTRA_SPRITES: Record<string, SpritePoseName[]> = {
  brabo: ['hiss', 'bite', 'scratch_prep', 'scratch'],
  eletrico: ['stalk', 'sprint', 'flip', 'spin_jump'],
  carinhoso: ['happy1', 'happy2', 'happy3'],
  dorminhoco: ['sleep1', 'sleep2', 'stretch1', 'stretch2'],
  personalizado: ['stalk', 'sprint', 'hiss', 'flip'],
};

export interface PixelRect {
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
}

export interface PixelSpriteFrame {
  gridWidth: number;
  gridHeight: number;
  pixels: Array<{ x: number; y: number; color: string }>;
}

function createCanvasGrid(width: number, height: number) {
  const grid = new Map<string, string>();
  const set = (x: number, y: number, color: string) => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix >= 0 && ix < width && iy >= 0 && iy < height) {
      grid.set(`${ix},${iy}`, color);
    }
  };
  const rect = (x: number, y: number, w: number, h: number, color: string) => {
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        set(x + dx, y + dy, color);
      }
    }
  };
  const addOutline = (outlineColor: string) => {
    const filled = Array.from(grid.keys()).map((k) => {
      const [x, y] = k.split(',').map(Number);
      return { x, y };
    });
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    for (const { x, y } of filled) {
      for (const [dx, dy] of dirs) {
        const nx = x + dx;
        const ny = y + dy;
        const key = `${nx},${ny}`;
        if (nx >= 0 && nx < width && ny >= 0 && ny < height && !grid.has(key)) {
          grid.set(key, outlineColor);
        }
      }
    }
  };
  const toFrame = (): PixelSpriteFrame => {
    const pixels: Array<{ x: number; y: number; color: string }> = [];
    grid.forEach((color, key) => {
      const [x, y] = key.split(',').map(Number);
      pixels.push({ x, y, color });
    });
    return { gridWidth: width, gridHeight: height, pixels };
  };
  return { set, rect, addOutline, toFrame };
}

export function buildPetSpriteFrame(
  animalType: AnimalTypeId,
  palette: PetPalette,
  pose: SpritePoseName,
  accessories: string[] = []
): PixelSpriteFrame {
  const W = 32;
  const H = 24;
  const g = createCanvasGrid(W, H);

  const isSleep = pose.startsWith('sleep');
  const isStretch = pose.startsWith('stretch');
  const isGrab = pose === 'grab';
  const isFall = pose.startsWith('fall');
  const isJump = pose === 'jump' || pose === 'flip' || pose === 'spin_jump';
  const isCrouch = pose === 'crouch' || pose === 'stalk';
  const isHiss = pose === 'hiss' || pose === 'bite' || pose === 'scratch' || pose === 'scratch_prep';
  const isHappy = pose.startsWith('happy');
  const isRun = pose.startsWith('run') || pose === 'sprint';
  const isWalk = pose.startsWith('walk');

  const stepNum = Number(pose.replace(/\D/g, '')) || 1;
  const bob = isJump ? -4 : isFall ? -2 : isWalk ? (stepNum % 2 === 0 ? -1 : 0) : isRun ? (stepNum % 2 === 0 ? -2 : 0) : 0;

  if (isSleep) {
    // Curled sleeping pet resting on the taskbar baseline (y = 21)
    g.rect(7, 15, 16, 6, palette.primary);
    g.rect(9, 14, 12, 2, palette.primary);
    g.rect(10, 17, 9, 3, palette.belly);
    if (palette.pattern === 'tabby' || palette.pattern === 'spotted') {
      g.rect(10, 15, 2, 2, palette.secondary);
      g.rect(14, 15, 2, 2, palette.secondary);
    }
    // Head tucked right
    g.rect(18, 14, 7, 6, palette.primary);
    g.rect(19, 12, 2, 2, palette.primary);
    g.rect(23, 12, 2, 2, palette.primary);
    // Closed eyes
    g.rect(21, 17, 2, 1, palette.outline);
    g.set(24, 18, palette.nose);
    // Tail curled front
    g.rect(6, 19, 4, 2, palette.secondary);
    if (pose === 'sleep2') {
      g.set(12, 14, palette.accent);
    }
    g.addOutline(palette.outline);
    return g.toFrame();
  }

  const baseY = 12 + bob + (isCrouch ? 2 : 0);
  const bodyLen = isStretch ? 15 : isRun ? 13 : animalType === 'hamster' || animalType === 'passaro' ? 9 : 11;
  const bodyH = isStretch ? 5 : animalType === 'hamster' ? 7 : 6;
  const bodyX = isStretch ? 6 : 8;

  // Tail with rhythmic walk/run sway
  const walkPhase = (stepNum - 1) % 8;
  const tailLift =
    isHiss || isHappy
      ? -3
      : isRun
        ? [-2, -3, -2, -1, -2, -3, -2, -1][walkPhase]
        : isWalk
          ? [0, -1, -1, 0, 0, -1, -1, 0][walkPhase]
          : 0;
  const tailSwayX = isWalk ? [-1, 0, 1, 0, -1, 0, 1, 0][walkPhase] : isRun ? -1 : 0;
  if (animalType === 'coelho' || animalType === 'hamster') {
    g.rect(bodyX - 2, baseY + 2 + (isWalk && stepNum % 2 === 0 ? -1 : 0), 2, 2, palette.belly);
  } else if (animalType === 'passaro') {
    g.rect(bodyX - 4, baseY + 2, 4, 2, palette.secondary);
    g.rect(bodyX - 5, baseY + 1 + tailLift, 2, 1, palette.accent);
  } else {
    g.rect(bodyX - 3, baseY + 1 + tailLift, 3, 2, palette.primary);
    g.rect(bodyX - 4 + tailSwayX, baseY - 2 + tailLift, 2, 4, palette.secondary);
    if (palette.pattern === 'tuxedo') {
      g.set(bodyX - 4 + tailSwayX, baseY - 2 + tailLift, palette.belly);
    }
  }

  // Body (subtle hip sway on walk/run)
  const hipOffset = isWalk ? [0, 0, -1, 0, 0, 0, -1, 0][walkPhase] : 0;
  g.rect(bodyX, baseY + hipOffset, bodyLen, bodyH, palette.primary);
  // Belly / chest highlight
  g.rect(bodyX + 2, baseY + hipOffset + bodyH - 2, Math.max(4, bodyLen - 4), 2, palette.belly);

  // Coat markings
  if (palette.pattern === 'tabby') {
    g.rect(bodyX + 2, baseY + hipOffset, 2, 3, palette.secondary);
    g.rect(bodyX + 6, baseY + hipOffset, 2, 3, palette.secondary);
  } else if (palette.pattern === 'spotted' || palette.pattern === 'calico') {
    g.rect(bodyX + 2, baseY + hipOffset + 1, 3, 2, palette.secondary);
    g.rect(bodyX + 7, baseY + hipOffset + 2, 2, 2, palette.accent);
  } else if (palette.pattern === 'tuxedo') {
    g.rect(bodyX + bodyLen - 3, baseY + hipOffset + 2, 3, bodyH - 2, palette.belly);
  }

  // Bird wing (4-phase organic flap on run/jump)
  if (animalType === 'passaro') {
    const wingBeat = isRun || isJump ? [-3, -1, 1, -1][(stepNum - 1) % 4] : isWalk ? (stepNum % 2 === 0 ? 0 : 1) : 1;
    const wingY = baseY + wingBeat;
    g.rect(bodyX + 2, wingY, 5, 3, palette.secondary);
    g.rect(bodyX + 3, wingY + 1, 3, 1, palette.accent);
  }

  // Head
  const headX = bodyX + bodyLen - 3;
  const headY = baseY - (isGrab ? 5 : 4) + (isCrouch ? 1 : 0);
  const headW = 8;
  const headH = 7;
  g.rect(headX, headY, headW, headH, palette.primary);
  // Muzzle / cheeks
  g.rect(headX + 4, headY + 4, 4, 3, palette.belly);

  // Ears per animal type
  if (animalType === 'coelho') {
    g.rect(headX + 1, headY - 5, 2, 5, palette.primary);
    g.rect(headX + 4, headY - 5, 2, 5, palette.primary);
    g.rect(headX + 2, headY - 4, 1, 3, palette.accent);
    g.rect(headX + 5, headY - 4, 1, 3, palette.accent);
  } else if (animalType === 'cachorro') {
    g.rect(headX, headY - 2, 2, 4, palette.secondary);
    g.rect(headX + 5, headY - 2, 2, 3, palette.secondary);
  } else if (animalType === 'hamster') {
    g.rect(headX + 1, headY - 1, 2, 2, palette.accent);
    g.rect(headX + 5, headY - 1, 2, 2, palette.accent);
  } else if (animalType === 'passaro') {
    g.rect(headX + 2, headY - 2, 2, 2, palette.accent);
    // Beak
    g.rect(headX + headW, headY + 3, 2, 2, palette.nose);
  } else {
    // Cat / default pointy ears
    g.rect(headX + 1, headY - 2, 2, 2, palette.primary);
    g.rect(headX + 5, headY - 2, 2, 2, palette.primary);
    g.set(headX + 1, headY - 1, palette.accent);
    g.set(headX + 6, headY - 1, palette.accent);
  }

  // Eyes & expressions
  const blink = pose === 'idle2';
  if (blink || isHappy) {
    g.rect(headX + 3, headY + 3, 2, 1, palette.outline);
    g.rect(headX + 6, headY + 3, 1, 1, palette.outline);
  } else if (isHiss) {
    g.set(headX + 3, headY + 2, '#DC2626');
    g.set(headX + 6, headY + 2, '#DC2626');
    g.rect(headX + 5, headY + 5, 2, 2, '#DC2626');
  } else {
    g.rect(headX + 3, headY + 2, 1, 2, palette.eyes);
    g.rect(headX + 6, headY + 2, 1, 2, palette.eyes);
    g.set(headX + 3, headY + 2, '#FFFFFF');
  }

  // Nose (non-bird)
  if (animalType !== 'passaro') {
    g.set(headX + 7, headY + 4, palette.nose);
  }

  // Full 4-paw alternating diagonal articulation (BOTH hind legs + BOTH front legs move clearly!)
  const legY = baseY + bodyH;
  const gaitIdx = (stepNum - 1) % 4;

  // Diagonal pairs: (hindNear + frontFar) vs (hindFar + frontNear)
  const walkHindNearX = [-2, 0, 2, 0][gaitIdx];
  const walkHindNearLift = [0, -1, 0, 0][gaitIdx];
  const walkHindFarX = [2, 0, -2, 0][gaitIdx];
  const walkHindFarLift = [0, 0, 0, -1][gaitIdx];
  const walkFrontNearX = [2, 0, -2, 0][gaitIdx];
  const walkFrontNearLift = [0, 0, 0, -1][gaitIdx];
  const walkFrontFarX = [-2, 0, 2, 0][gaitIdx];
  const walkFrontFarLift = [0, -1, 0, 0][gaitIdx];

  // Grounded gallop run cycle (all 4 paws push off & tuck dynamically)
  const runHindNearX = [-3, 1, 2, -2][gaitIdx];
  const runHindFarX = [-2, 2, 1, -3][gaitIdx];
  const runFrontNearX = [3, -1, -2, 2][gaitIdx];
  const runFrontFarX = [2, -2, -1, 3][gaitIdx];
  const runLiftHind = [0, -1, 0, -1][gaitIdx];
  const runLiftFront = [-1, 0, -1, 0][gaitIdx];

  if (isGrab || isFall) {
    // Dangling legs
    g.rect(bodyX + 1, legY, 2, 4, palette.primary);
    g.rect(bodyX + bodyLen - 3, legY, 2, 4, palette.primary);
  } else if (isJump) {
    g.rect(bodyX - 1, legY - 1, 2, 2, palette.belly);
    g.rect(bodyX + bodyLen - 1, legY - 1, 2, 2, palette.belly);
  } else if (isWalk) {
    // Far legs drawn first (darker secondary tone)
    g.rect(bodyX + 3 + walkHindFarX, legY + walkHindFarLift, 2, 3, palette.secondary);
    g.rect(bodyX + bodyLen - 4 + walkFrontFarX, legY + walkFrontFarLift, 2, 3, palette.secondary);
    // Near legs drawn on top (primary + belly paw tip)
    g.rect(bodyX + 1 + walkHindNearX, legY + walkHindNearLift, 2, 3, palette.primary);
    g.set(bodyX + 1 + walkHindNearX, legY + 2 + walkHindNearLift, palette.belly);
    g.rect(bodyX + bodyLen - 2 + walkFrontNearX, legY + walkFrontNearLift, 2, 3, palette.primary);
    g.set(bodyX + bodyLen - 1 + walkFrontNearX, legY + 2 + walkFrontNearLift, palette.belly);
  } else if (isRun) {
    g.rect(bodyX + 3 + runHindFarX, legY + runLiftHind, 2, 3, palette.secondary);
    g.rect(bodyX + bodyLen - 4 + runFrontFarX, legY + runLiftFront, 2, 3, palette.secondary);
    g.rect(bodyX + 1 + runHindNearX, legY + runLiftHind, 2, 3, palette.primary);
    g.rect(bodyX + bodyLen - 2 + runFrontNearX, legY + runLiftFront, 2, 3, palette.belly);
  } else {
    g.rect(bodyX + 1, legY, 2, 3, palette.primary);
    g.rect(bodyX + 3, legY, 2, 3, palette.secondary);
    g.rect(bodyX + bodyLen - 4, legY, 2, 3, palette.secondary);
    g.rect(bodyX + bodyLen - 2, legY, 2, 3, palette.belly);
  }

  // Accessories
  if (accessories.includes('coleira')) {
    g.rect(headX - 1, baseY, 4, 1, palette.collar);
    g.set(headX + 2, baseY + 1, '#FACC15');
  }
  if (accessories.includes('bandana')) {
    g.rect(headX - 1, baseY, 4, 2, palette.collar);
    g.rect(headX, baseY + 2, 2, 1, palette.collar);
  }
  if (accessories.includes('lacinho')) {
    g.rect(headX + 2, headY - 2, 3, 1, '#EC4899');
    g.set(headX + 3, headY - 1, '#F472B6');
  }
  if (accessories.includes('oculos')) {
    g.rect(headX + 2, headY + 2, 6, 1, '#111827');
    g.set(headX + 3, headY + 3, '#38BDF8');
    g.set(headX + 6, headY + 3, '#38BDF8');
  }
  if (accessories.includes('chapeu')) {
    g.rect(headX + 1, headY - 3, 6, 1, '#1E293B');
    g.rect(headX + 2, headY - 5, 4, 2, '#334155');
  }

  g.addOutline(palette.outline);
  return g.toFrame();
}

export function buildToySpriteFrame(toy: ToySpriteName): PixelSpriteFrame {
  const g = createCanvasGrid(16, 16);
  if (toy.startsWith('ball')) {
    const phase = Number(toy.replace(/\D/g, '')) || 1;
    g.rect(5, 4, 6, 8, '#DC2626');
    g.rect(4, 5, 8, 6, '#DC2626');
    g.rect(5 + (phase % 2), 5, 4, 2, '#F87171');
    g.rect(6, 7 + (phase % 3 === 0 ? 1 : 0), 4, 1, '#991B1B');
    g.addOutline('#1E1B18');
  } else if (toy.startsWith('mouse')) {
    const step = toy === 'mouse2' ? 1 : 0;
    g.rect(5, 8, 7, 4, '#9CA3AF');
    g.rect(10, 7, 3, 2, '#D1D5DB');
    g.set(11, 9, '#111318');
    g.set(12, 10, '#F472B6');
    g.rect(2, 10 - step, 3, 1, '#F472B6');
    g.addOutline('#1E1B18');
  } else {
    const flap = toy === 'butterfly2' ? 1 : 0;
    g.rect(7, 6, 2, 5, '#1E293B');
    g.rect(3, 5 + flap, 4, 4 - flap, '#3B82F6');
    g.rect(9, 5 + flap, 4, 4 - flap, '#3B82F6');
    g.set(4, 6 + flap, '#93C5FD');
    g.set(11, 6 + flap, '#93C5FD');
    g.addOutline('#111827');
  }
  return g.toFrame();
}
