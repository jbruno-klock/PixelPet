import { useEffect, useMemo, useRef, useState } from 'react';
import { Bug, CircleDot, Feather, Hand, Heart, MousePointer2, Sparkles, Star, Zap } from 'lucide-react';
import type {
  AnimalTypeId,
  CustomActionDef,
  GeneratedSpriteAsset,
  LocomotionType,
  PersonalityId,
  SpeciesProfile,
  ToyStyle,
} from '../types';

interface OrderSpriteSimulatorProps {
  petName: string;
  species: AnimalTypeId;
  personality: PersonalityId;
  sprites: GeneratedSpriteAsset[];
  customActions?: CustomActionDef[];
  speciesProfile?: SpeciesProfile;
  partnerName?: string;
  partnerSprites?: GeneratedSpriteAsset[];
}

type SimState =
  | 'walk'
  | 'run'
  | 'idle'
  | 'happy'
  | 'hiss'
  | 'bite'
  | 'scratch'
  | 'zoomies'
  | 'jump'
  | 'flip'
  | 'crouch'
  | 'sleep'
  | 'stretch'
  | 'screen_tap'
  | 'grab'
  | 'fall'
  | 'fly_roam'
  | 'fly_land'
  | 'fly_follow'
  | 'lunge'
  | 'custom_action';

interface SimParticle {
  id: number;
  kind: 'text' | 'dust';
  text?: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
}

interface SimBall {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
}

interface SimPrey {
  active: boolean;
  kind: 'mouse' | 'butterfly';
  x: number;
  y: number;
  vx: number;
  vy: number;
  facingLeft: boolean;
  phase: number;
  panicCooldown: number;
}

const FALLBACK_CHAINS: Record<string, string[]> = {
  idle2: ['idle1', 'idle3', 'sit_front'],
  idle3: ['idle1', 'idle2', 'sit_front'],
  walk1: ['walk2', 'run1', 'idle1'],
  walk2: ['walk1', 'walk3', 'idle1'],
  walk3: ['walk1', 'walk2', 'idle1'],
  walk4: ['walk2', 'walk1', 'idle1'],
  run1: ['walk1', 'sprint', 'idle1'],
  run2: ['run1', 'walk2', 'idle1'],
  run3: ['run1', 'walk3', 'idle1'],
  run4: ['run2', 'walk4', 'idle1'],
  sprint: ['run1', 'run3', 'walk1', 'idle1'],
  happy1: ['happy2', 'happy3', 'sit_front', 'idle1'],
  happy2: ['happy1', 'happy3', 'jump', 'idle1'],
  happy3: ['happy1', 'happy2', 'idle1'],
  hiss: ['scratch_prep', 'stretch2', 'crouch', 'idle1'],
  bite: ['hiss', 'scratch', 'jump', 'idle1'],
  scratch_prep: ['scratch', 'hiss', 'happy2', 'idle1'],
  scratch: ['scratch_prep', 'bite', 'hiss', 'idle1'],
  jump: ['spin_jump', 'fall1', 'happy2', 'idle1'],
  flip: ['spin_jump', 'jump', 'fall1', 'idle1'],
  spin_jump: ['flip', 'jump', 'happy2', 'idle1'],
  crouch: ['stalk', 'stretch1', 'idle1'],
  sleep1: ['sleep2', 'crouch', 'idle2', 'idle1'],
  sleep2: ['sleep1', 'crouch', 'idle2', 'idle1'],
  stretch1: ['stretch2', 'crouch', 'idle1'],
  stretch2: ['stretch1', 'happy2', 'idle1'],
  screen_tap1: ['screen_tap2', 'sit_front', 'happy1', 'idle1'],
  screen_tap2: ['screen_tap1', 'sit_front', 'happy2', 'idle1'],
  grab: ['fall1', 'jump', 'idle1'],
  fall1: ['fall2', 'grab', 'jump', 'idle1'],
  fall2: ['fall1', 'grab', 'jump', 'idle1'],
  custom1_1: ['custom1_2', 'happy1', 'happy2', 'idle1'],
  custom1_2: ['custom1_1', 'happy2', 'happy1', 'idle1'],
  custom2_1: ['custom2_2', 'happy1', 'happy2', 'idle1'],
  custom2_2: ['custom2_1', 'happy2', 'happy1', 'idle1'],
  custom3_1: ['custom3_2', 'happy1', 'happy2', 'idle1'],
  custom3_2: ['custom3_1', 'happy2', 'happy1', 'idle1'],
};

function resolveSpriteUrl(map: Map<string, string>, key: string, fallbackUrl: string): string {
  const direct = map.get(key);
  if (direct) return direct;
  const chain = FALLBACK_CHAINS[key];
  if (chain) {
    for (const candidate of chain) {
      const hit = map.get(candidate);
      if (hit) return hit;
    }
  }
  return map.get('idle1') || fallbackUrl;
}

function getPersonalityActionLabel(personality: PersonalityId): string {
  if (personality === 'brabo') return 'Provocar (Brabo)';
  if (personality === 'eletrico') return 'Zoomies / Pirueta';
  if (personality === 'dorminhoco') return 'Espreguiçar & Cochilo';
  return 'Chuva de Carinho';
}

function inferFallbackProfile(species: AnimalTypeId): {
  locomotionType: LocomotionType;
  speedMultiplier: number;
  canJumpHigh: boolean;
  toyStyle: ToyStyle;
  toyLabelPt: string;
  moveParticle: 'dust' | 'bubbles' | 'feathers_notes';
  sounds: { happy: string; angry: string; tap: string; action: string };
} {
  if (species === 'passaro') {
    return {
      locomotionType: 'flyer',
      speedMultiplier: 1.1,
      canJumpHigh: true,
      toyStyle: 'seed_treat',
      toyLabelPt: 'Jogar sementinha',
      moveParticle: 'feathers_notes',
      sounds: { happy: 'PIU! ♪', angry: 'SQUAWK!', tap: 'BIC BIC!', action: 'FLAP!' },
    };
  }
  if (species === 'peixe') {
    return {
      locomotionType: 'aquatic',
      speedMultiplier: 0.85,
      canJumpHigh: false,
      toyStyle: 'bubble_orb',
      toyLabelPt: 'Jogar bolha',
      moveParticle: 'bubbles',
      sounds: { happy: 'BLUB ♥', angry: 'SPLASH!', tap: 'GLUB!', action: 'SWISH!' },
    };
  }
  if (species === 'reptil') {
    return {
      locomotionType: 'crawler',
      speedMultiplier: 0.55,
      canJumpHigh: false,
      toyStyle: 'insect_toy',
      toyLabelPt: 'Soltar insetinho',
      moveParticle: 'dust',
      sounds: { happy: 'BOP ♥', angry: 'HISSS!', tap: 'TOC!', action: 'SNAP!' },
    };
  }
  if (species === 'coelho') {
    return {
      locomotionType: 'hopper',
      speedMultiplier: 1.05,
      canJumpHigh: true,
      toyStyle: 'seed_treat',
      toyLabelPt: 'Jogar petisco',
      moveParticle: 'dust',
      sounds: { happy: 'BOING ♥', angry: 'THUMP!', tap: 'PAT PAT!', action: 'HOP!' },
    };
  }
  if (species === 'cachorro') {
    return {
      locomotionType: 'quadruped',
      speedMultiplier: 1.05,
      canJumpHigh: true,
      toyStyle: 'ball_tennis',
      toyLabelPt: 'Jogar bolinha de tênis',
      moveParticle: 'dust',
      sounds: { happy: 'AU! ♥', angry: 'GRRR!', tap: 'TOC TOC!', action: 'WOOF!' },
    };
  }
  return {
    locomotionType: 'quadruped',
    speedMultiplier: 1.0,
    canJumpHigh: true,
    toyStyle: 'ball_yarn',
    toyLabelPt: 'Jogar bolinha de lã',
    moveParticle: 'dust',
    sounds: { happy: 'MIAU ♥', angry: 'HISS!', tap: 'TOC TOC!', action: 'BOOP!' },
  };
}

function getToyBackground(toyStyle: ToyStyle): string {
  if (toyStyle === 'ball_tennis') {
    return 'radial-gradient(circle at 35% 35%, #D9F99D, #84CC16)';
  }
  if (toyStyle === 'bubble_orb') {
    return 'radial-gradient(circle at 32% 30%, rgba(255,255,255,0.92), rgba(125,211,252,0.72) 45%, rgba(56,189,248,0.45))';
  }
  if (toyStyle === 'seed_treat') {
    return 'radial-gradient(circle at 35% 35%, #FEF08A, #D97706)';
  }
  if (toyStyle === 'insect_toy') {
    return 'radial-gradient(circle at 35% 35%, #86EFAC, #15803D)';
  }
  return 'radial-gradient(circle at 35% 35%, #FBCFE8, #DB2777)';
}

export function OrderSpriteSimulator({
  petName,
  species,
  personality,
  sprites,
  customActions,
  speciesProfile,
  partnerName,
  partnerSprites,
}: OrderSpriteSimulatorProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [darkStage, setDarkStage] = useState(true);
  const [followMouse, setFollowMouse] = useState(false);
  const followMouseRef = useRef(false);
  const [renderTick, setRenderTick] = useState(0);

  useEffect(() => {
    followMouseRef.current = followMouse;
  }, [followMouse]);

  const effectiveProfile = useMemo(() => {
    const fb = inferFallbackProfile(species);
    if (!speciesProfile) return fb;
    return {
      locomotionType: speciesProfile.locomotionType || fb.locomotionType,
      speedMultiplier:
        typeof speciesProfile.speedMultiplier === 'number'
          ? Math.max(0.35, Math.min(1.35, speciesProfile.speedMultiplier))
          : fb.speedMultiplier,
      canJumpHigh:
        typeof speciesProfile.canJumpHigh === 'boolean'
          ? speciesProfile.canJumpHigh
          : fb.canJumpHigh,
      toyStyle: speciesProfile.toyStyle || fb.toyStyle,
      toyLabelPt: speciesProfile.toyLabelPt || fb.toyLabelPt,
      moveParticle: speciesProfile.moveParticle || fb.moveParticle,
      sounds: {
        happy: speciesProfile.sounds?.happy || fb.sounds.happy,
        angry: speciesProfile.sounds?.angry || fb.sounds.angry,
        tap: speciesProfile.sounds?.tap || fb.sounds.tap,
        action: speciesProfile.sounds?.action || fb.sounds.action,
      },
    };
  }, [species, speciesProfile]);

  const isAquatic = effectiveProfile.locomotionType === 'aquatic';
  const isFlyer = effectiveProfile.locomotionType === 'flyer';
  const isHopper = effectiveProfile.locomotionType === 'hopper';
  const isCrawler = effectiveProfile.locomotionType === 'crawler';

  const normalizedCustomActions = useMemo(
    () => (Array.isArray(customActions) ? customActions.slice(0, 3) : []),
    [customActions]
  );

  const spriteMap = useMemo(() => new Map(sprites.map((s) => [s.name, s.dataUrl])), [sprites]);
  const fallbackSpriteUrl = sprites[0]?.dataUrl || '';

  const partnerMap = useMemo(
    () => new Map((partnerSprites || []).map((s) => [s.name, s.dataUrl])),
    [partnerSprites]
  );
  const partnerFallbackUrl = partnerSprites?.[0]?.dataUrl || '';

  const simRef = useRef({
    x: 160,
    y: isAquatic ? -46 : 0,
    vy: 0,
    vx: 0,
    facingLeft: false,
    state: 'walk' as SimState,
    stateTicks: 90,
    stepDist: 0,
    walkFrame: 0,
    runFrame: 0,
    tick: 0,
    hopPhase: 0,
    hopOffset: 0,
    swimPhase: 0,
    swimBaseY: -46,
    flyPhase: 0,
    flyTargetX: 280,
    flyTargetY: -92,
    flyTakeoffTicks: 0,
    fallDriftClock: 0,
    spriteRotationDeg: 0,
    customClock: 0,
    customTotalSec: 3.5,
    customAnchorX: 160,
    customAnchorY: 0,
    customStartY: 0,
    customActionDir: 1,
    pointerInside: false,
    pointerX: 220,
    pointerY: 90,
    petClicks: 0,
    scratchLife: 0,
    dragging: false,
    dragOffsetX: 0,
    dragOffsetY: 0,
    activeCustomAction: null as CustomActionDef | null,
    partnerX: 340,
    partnerFacingLeft: true,
    partnerStepDist: 0,
    partnerWalkFrame: 0,
    ball: { active: false, x: 260, y: 80, vx: 6, vy: -5, angle: 0 } as SimBall,
    prey: {
      active: false,
      kind: 'mouse',
      x: 320,
      y: 0,
      vx: 3.4,
      vy: 0,
      facingLeft: false,
      phase: 0,
      panicCooldown: 0,
    } as SimPrey,
    particles: [] as SimParticle[],
    nextParticleId: 1,
  });

  useEffect(() => {
    if (isAquatic) {
      simRef.current.swimBaseY = -46;
      simRef.current.y = -46;
    } else {
      simRef.current.y = 0;
    }
  }, [isAquatic]);

  const spawnParticle = (
    kind: 'text' | 'dust',
    x: number,
    y: number,
    opts?: { text?: string; color?: string; vx?: number; vy?: number; life?: number }
  ) => {
    const s = simRef.current;
    s.particles.push({
      id: s.nextParticleId++,
      kind,
      text: opts?.text,
      x,
      y,
      vx: opts?.vx ?? (Math.random() - 0.5) * 0.8,
      vy: opts?.vy ?? (kind === 'dust' ? -0.35 : -0.9),
      life: opts?.life ?? (kind === 'dust' ? 18 : 42),
      maxLife: opts?.life ?? (kind === 'dust' ? 18 : 42),
      color: opts?.color ?? (kind === 'dust' ? '#D4D4D8' : '#F43F5E'),
    });
    if (s.particles.length > 28) {
      s.particles.shift();
    }
  };

  const spawnMoveEffect = (x: number, y: number) => {
    if (effectiveProfile.moveParticle === 'bubbles') {
      const glyphs = ['°', 'o', '○'];
      spawnParticle('text', x, y, {
        text: glyphs[Math.floor(Math.random() * glyphs.length)],
        color: '#7DD3FC',
        vx: (Math.random() - 0.5) * 0.6,
        vy: -1.25,
        life: 34,
      });
    } else if (effectiveProfile.moveParticle === 'feathers_notes') {
      const note = Math.random() < 0.5;
      spawnParticle('text', x, y, {
        text: note ? '♪' : '✦',
        color: note ? '#38BDF8' : '#FACC15',
        life: 30,
      });
    } else {
      spawnParticle('dust', x, y);
    }
  };

  useEffect(() => {
    const timer = window.setInterval(() => {
      const s = simRef.current;
      const stageW = stageRef.current?.clientWidth || 560;
      const petW = 132;
      const minX = 8;
      const maxX = Math.max(minX + 40, stageW - petW - 8);
      s.tick++;

      // Update particles & scratch overlay
      for (let i = s.particles.length - 1; i >= 0; i--) {
        const p = s.particles[i];
        p.x += p.vx;
        p.y += p.vy;
        p.life--;
        if (p.life <= 0) s.particles.splice(i, 1);
      }
      if (s.scratchLife > 0) s.scratchLife--;

      // Ball / Toy physics with buoyant bubble_orb support & anti-corner bounce
      if (s.ball.active) {
        if (effectiveProfile.toyStyle === 'bubble_orb') {
          s.ball.vy += 0.06;
          s.ball.vy *= 0.96;
          s.ball.vx *= 0.985;
          s.ball.x += s.ball.vx + Math.sin(s.tick * 0.1) * 0.45;
          s.ball.y += s.ball.vy + Math.cos(s.tick * 0.08) * 0.35;
          if (s.ball.y >= -12) {
            s.ball.y = -12;
            s.ball.vy = -1.6;
          }
          if (s.ball.y < -120) {
            s.ball.y = -120;
            s.ball.vy = 0.8;
          }
        } else {
          s.ball.vy += 0.52;
          s.ball.x += s.ball.vx;
          s.ball.y += s.ball.vy;
          if (s.ball.y >= 0) {
            s.ball.y = 0;
            s.ball.vy = Math.abs(s.ball.vy) > 2.2 ? -s.ball.vy * 0.68 : 0;
            s.ball.vx *= 0.97;
          }
          s.ball.angle = (s.ball.angle + s.ball.vx * 5) % 360;
        }
        if (s.ball.x < 12) {
          s.ball.x = 12;
          s.ball.vx = Math.max(2.2, Math.abs(s.ball.vx) * 0.85);
        } else if (s.ball.x > stageW - 38) {
          s.ball.x = stageW - 38;
          s.ball.vx = -Math.max(2.2, Math.abs(s.ball.vx) * 0.85);
        }
      }

      // Prey physics (mouse Panic Bolt + butterfly sinusoidal wave)
      if (s.prey.active) {
        if (s.prey.panicCooldown > 0) s.prey.panicCooldown--;
        if (s.prey.kind === 'butterfly') {
          s.prey.phase += 0.09;
          s.prey.x += s.prey.vx;
          s.prey.y = -76 + Math.sin(s.prey.phase) * 24;
          if (s.prey.x < 36) {
            s.prey.x = 36;
            s.prey.vx = Math.abs(s.prey.vx);
          } else if (s.prey.x > stageW - 60) {
            s.prey.x = stageW - 60;
            s.prey.vx = -Math.abs(s.prey.vx);
          }
          s.prey.facingLeft = s.prey.vx < 0;
        } else {
          const petCenter = s.x + petW / 2;
          const dist = Math.abs(petCenter - s.prey.x);
          const nearLeft = s.prey.x < 80;
          const nearRight = s.prey.x > stageW - 100;
          if (s.prey.panicCooldown === 0 && (nearLeft || nearRight) && dist < 160) {
            const toCenter = s.prey.x < stageW / 2 ? 1 : -1;
            s.prey.vx = toCenter * 7.6;
            s.prey.vy = -6.2;
            s.prey.panicCooldown = 34;
          } else if (s.prey.panicCooldown === 0 && dist < 125) {
            const away = s.prey.x >= petCenter ? 1 : -1;
            s.prey.vx = (nearLeft ? 1 : nearRight ? -1 : away) * 5.8;
            s.prey.panicCooldown = 16;
          } else if (Math.abs(s.prey.vx) > 3.2) {
            s.prey.vx *= 0.96;
          }
          s.prey.vy += 0.55;
          s.prey.x += s.prey.vx;
          s.prey.y += s.prey.vy;
          if (s.prey.y >= 0) {
            s.prey.y = 0;
            s.prey.vy = 0;
          }
          if (s.prey.x < 12) {
            s.prey.x = 12;
            s.prey.vx = Math.max(4, Math.abs(s.prey.vx));
          } else if (s.prey.x > stageW - 44) {
            s.prey.x = stageW - 44;
            s.prey.vx = -Math.max(4, Math.abs(s.prey.vx));
          }
          s.prey.facingLeft = s.prey.vx < 0;
        }
      }

      // Pet movement & universal locomotion physics
      if (!s.dragging) {
        const mult = effectiveProfile.speedMultiplier;
        const walkSpeed =
          (personality === 'eletrico' ? 3.2 : personality === 'dorminhoco' ? 1.4 : 2.2) * mult;
        const runSpeed =
          (personality === 'eletrico' ? 6.8 : personality === 'dorminhoco' ? 3.4 : 5.0) * mult;

        const updateHop = (moving: boolean, fast: boolean) => {
          if (!isHopper || isAquatic) {
            s.hopOffset = 0;
            return;
          }
          if (moving && s.y >= -2) {
            s.hopPhase += fast ? 0.36 : 0.24;
            s.hopOffset = -Math.abs(Math.sin(s.hopPhase)) * (fast ? 20 : 12);
          } else {
            s.hopOffset *= 0.72;
            if (Math.abs(s.hopOffset) < 0.4) s.hopOffset = 0;
          }
        };

        if (s.state === 'custom_action' && s.activeCustomAction) {
          const action = s.activeCustomAction;
          s.stateTicks--;
          s.customClock += 0.032;
          s.hopOffset = 0;

          if (action.motionType === 'roll') {
            const rollMove = s.facingLeft ? -(walkSpeed * 1.45) : walkSpeed * 1.45;
            s.x += rollMove;
            if (s.tick % 5 === 0) {
              spawnMoveEffect(s.x + petW / 2, isAquatic ? 110 : 166);
            }
            if (s.x <= minX) s.facingLeft = false;
            if (s.x >= maxX) s.facingLeft = true;
          } else if (action.motionType === 'hop') {
            if (isAquatic) {
              s.y = s.customAnchorY - Math.abs(Math.sin(s.customClock * 6)) * 28;
              if (s.tick % 9 === 0) spawnMoveEffect(s.x + petW / 2, 110);
            } else if (s.y < 0 || s.vy < 0) {
              s.vy += 0.62;
              s.y += s.vy;
              if (s.y >= 0) {
                s.y = 0;
                s.vy = 0;
                spawnMoveEffect(s.x + petW / 2, 164);
              }
            } else if (s.stateTicks > 14 && s.tick % 18 === 0) {
              s.vy = -7.4;
              spawnMoveEffect(s.x + petW / 2, 166);
            }
          } else if (action.motionType === 'dart') {
            s.x += s.vx;
            s.vx *= 0.94;
            if (Math.abs(s.vx) < 1.2 && s.stateTicks > 20) {
              s.facingLeft = !s.facingLeft;
              s.vx = (s.facingLeft ? -1 : 1) * Math.max(5.5, runSpeed * 1.35);
            }
            if (s.tick % 4 === 0) spawnMoveEffect(s.x + petW / 2, isAquatic ? 110 : 166);
            if (s.x <= minX) {
              s.x = minX;
              s.facingLeft = false;
              s.vx = Math.abs(s.vx);
            } else if (s.x >= maxX) {
              s.x = maxX;
              s.facingLeft = true;
              s.vx = -Math.abs(s.vx);
            }
          } else if (action.motionType === 'fly_loop') {
            // 3-phase real 360-degree mid-air loop (~2.6s), locked direction
            if (s.tick % 2 === 0) {
              s.runFrame = (s.runFrame + 1) % 4;
            }
            const progress = Math.max(0, Math.min(1, s.customClock / Math.max(0.5, s.customTotalSec)));
            const dir = s.customActionDir;
            const stageH = stageRef.current?.clientHeight || (isFlyer ? 240 : 196);
            const maxLift = Math.max(84, stageH - 126);
            const radiusX = 52;
            const radiusY = Math.min(44, Math.max(28, maxLift * 0.36));
            const entryX = Math.max(
              minX + radiusX,
              Math.min(maxX - radiusX, s.customAnchorX + dir * 32)
            );
            const entryY = Math.max(-maxLift + radiusY * 2, s.customStartY - 40);
            const circleCenterX = entryX;
            const circleCenterY = entryY - radiusY;

            if (progress < 0.16) {
              const p = progress / 0.16;
              const smooth = p * p * (3 - 2 * p);
              s.x = s.customAnchorX + (entryX - s.customAnchorX) * smooth;
              s.y = s.customStartY + (entryY - s.customStartY) * smooth;
              s.spriteRotationDeg = -dir * (16 * smooth);
            } else if (progress < 0.84) {
              const u = (progress - 0.16) / 0.68;
              const theta = u * Math.PI * 2;
              s.x = circleCenterX + dir * Math.sin(theta) * radiusX;
              s.y = circleCenterY + Math.cos(theta) * radiusY;
              s.spriteRotationDeg = -dir * (16 + u * 360);
              if (s.tick % 5 === 0) {
                const isNote = Math.random() < 0.5;
                spawnParticle('text', s.x + petW / 2, Math.max(18, stageH - 72 + s.y), {
                  text: isNote ? '♪' : '✦',
                  color: isNote ? '#38BDF8' : '#FACC15',
                  life: 28,
                });
              }
            } else {
              const p = Math.min(1, (progress - 0.84) / 0.16);
              const smooth = p * p * (3 - 2 * p);
              const landX = Math.max(minX, Math.min(maxX, entryX + dir * 24));
              s.x = entryX + (landX - entryX) * smooth;
              s.y = entryY + (0 - entryY) * smooth;
              s.spriteRotationDeg = -dir * (16 * (1 - smooth));
            }
            s.x = Math.max(minX, Math.min(maxX, s.x));
            s.y = Math.max(-maxLift, Math.min(0, s.y));
          } else if (action.motionType === 'float_spin') {
            const progress = Math.min(1, s.customClock / 3.5);
            const env = Math.sin(progress * Math.PI);
            s.y = Math.max(-88, Math.min(0, s.customAnchorY - env * 44 + Math.sin(s.customClock * 5) * 9));
            s.x = Math.max(minX, Math.min(maxX, s.customAnchorX + Math.sin(s.customClock * 2.5) * 24));
            if (s.tick % 14 === 0) {
              s.facingLeft = !s.facingLeft;
              spawnParticle('text', s.x + petW / 2, 95, {
                text: Math.random() < 0.5 ? '°' : '✦',
                color: '#7DD3FC',
                life: 32,
              });
            }
          } else if (action.motionType === 'tremble') {
            s.x = Math.max(minX, Math.min(maxX, s.customAnchorX + Math.sin(s.customClock * 56) * 4));
            s.y = (isAquatic ? s.customAnchorY : 0) + Math.cos(s.customClock * 46) * 2;
            if (s.tick % 9 === 0) spawnMoveEffect(s.x + petW / 2, isAquatic ? 110 : 164);
          }

          if (s.tick % 24 === 0) {
            spawnParticle('text', s.x + petW / 2, 34, {
              text: s.tick % 48 === 0 ? action.reactionText || effectiveProfile.sounds.action : '✦',
              color: s.tick % 48 === 0 ? '#F43F5E' : '#FACC15',
              life: 36,
            });
          }

          if (s.stateTicks <= 0 && (isAquatic || s.y >= -2 || action.motionType === 'fly_loop')) {
            if (!isAquatic) s.y = 0;
            else s.swimBaseY = Math.max(-78, Math.min(-18, s.y));
            if (action.motionType === 'tremble') s.x = s.customAnchorX;
            s.vx = 0;
            s.vy = 0;
            s.spriteRotationDeg = 0;
            s.activeCustomAction = null;
            s.state = 'walk';
            s.stateTicks = 90;
          }
        } else if (isAquatic) {
          // 100% AQUATIC PHYSICS: zero gravity, smooth sinusoidal swim, rising bubbles
          s.swimPhase += 0.08;
          if (s.tick % 18 === 0) {
            spawnMoveEffect(s.x + (s.facingLeft ? 28 : petW - 28), 110 + s.y * 0.4);
          }

          if (s.state === 'screen_tap') {
            s.stateTicks--;
            s.y = s.swimBaseY + Math.sin(s.swimPhase * 1.4) * 6;
            if (s.tick % 26 === 0) {
              spawnParticle('text', s.x + petW / 2, 34, {
                text: effectiveProfile.sounds.tap,
                color: '#38BDF8',
              });
            }
            if (s.stateTicks <= 0) {
              s.state = 'walk';
              s.stateTicks = 95;
            }
          } else if (s.state === 'sleep') {
            s.stateTicks--;
            s.y = s.swimBaseY + Math.sin(s.swimPhase * 0.7) * 4;
            if (s.tick % 34 === 0) {
              spawnParticle('text', s.x + petW / 2 + 12, 48, { text: 'Zzz', color: '#94A3B8' });
            }
            if (s.stateTicks <= 0) {
              s.state = 'stretch';
              s.stateTicks = 36;
            }
          } else if (s.ball.active) {
            const dx = s.ball.x - (s.x + petW / 2);
            const dy = Math.max(-80, Math.min(-16, s.ball.y)) - s.y;
            const dist = Math.hypot(dx, dy);
            if (dist > 34) {
              s.facingLeft = dx < 0;
              const spd = dist > 110 ? runSpeed : walkSpeed;
              s.x += (dx / dist) * spd;
              s.y += (dy / dist) * spd;
              s.swimBaseY = s.y;
              s.state = dist > 110 ? 'run' : 'walk';
              s.stepDist += spd;
              if (s.stepDist >= 16) {
                s.stepDist = 0;
                s.walkFrame = (s.walkFrame + 1) % 4;
                s.runFrame = (s.runFrame + 1) % 4;
              }
            } else {
              const nearLeft = s.ball.x < 90;
              const nearRight = s.ball.x > stageW - 90;
              const kickDir = nearLeft ? 1 : nearRight ? -1 : s.ball.x >= s.x + petW / 2 ? 1 : -1;
              s.ball.vx = kickDir * 4.8;
              s.ball.vy = -3.2;
              spawnMoveEffect(s.x + petW / 2, 100);
              spawnParticle('text', s.x + petW / 2, 38, {
                text: effectiveProfile.sounds.action,
                color: '#38BDF8',
              });
            }
          } else {
            s.stateTicks--;
            const fast = s.state === 'zoomies' || s.state === 'run';
            const spd = fast ? runSpeed + 1.2 : walkSpeed;
            if (s.state === 'walk' || s.state === 'run' || s.state === 'zoomies') {
              const move = s.facingLeft ? -spd : spd;
              s.x += move;
              s.stepDist += Math.abs(move);
              if (s.stepDist >= 16) {
                s.stepDist = 0;
                s.walkFrame = (s.walkFrame + 1) % 4;
                s.runFrame = (s.runFrame + 1) % 4;
              }
              s.y = Math.max(-80, Math.min(-14, s.swimBaseY + Math.sin(s.swimPhase) * 18));
              if (s.x <= minX) {
                s.facingLeft = false;
                s.swimBaseY = -28 - Math.random() * 44;
              }
              if (s.x >= maxX) {
                s.facingLeft = true;
                s.swimBaseY = -28 - Math.random() * 44;
              }
            } else {
              s.y = s.swimBaseY + Math.sin(s.swimPhase) * 8;
            }
            if (s.stateTicks <= 0) {
              s.state = 'walk';
              s.stateTicks = 110;
              s.swimBaseY = -26 - Math.random() * 44;
              s.facingLeft = Math.random() < 0.5;
            }
          }
        } else if (
          isFlyer &&
          followMouseRef.current &&
          s.pointerInside &&
          s.state !== 'happy' &&
          s.state !== 'hiss' &&
          s.state !== 'bite' &&
          s.state !== 'scratch'
        ) {
          // AERIAL MOUSE FOLLOWING PRIORITY (BEFORE gravity/fall!)
          const stageH = stageRef.current?.clientHeight || 240;
          const maxFlyLift = Math.max(88, stageH - 124);
          const cursorRelY = Math.min(0, Math.max(-maxFlyLift, s.pointerY - (stageH - 72)));
          const cursorAboveFloor = cursorRelY < -24;

          if (cursorAboveFloor || s.y < -5) {
            if (s.tick % 2 === 0) s.runFrame = (s.runFrame + 1) % 4;
            const targetX = Math.max(minX, Math.min(maxX, s.pointerX - petW / 2));
            const targetY = cursorRelY;
            const dx = targetX - s.x;
            const dy = targetY - s.y;
            const dist = Math.hypot(dx, dy);
            s.state = 'fly_follow';

            if (dist <= 28) {
              s.flyPhase += 0.18;
              s.vx *= 0.78;
              s.vy = Math.sin(s.flyPhase) * 0.9;
              s.y = Math.max(-maxFlyLift, Math.min(0, s.y + s.vy));
              s.spriteRotationDeg += (0 - s.spriteRotationDeg) * 0.22;
            } else {
              const spd = Math.max(4.5, Math.min(10.5, 4.2 + dist * 0.032)) * mult;
              const desiredVx = (dx / dist) * spd;
              const desiredVy = (dy / dist) * spd;
              s.vx += (desiredVx - s.vx) * 0.18;
              s.vy += (desiredVy - s.vy) * 0.18;
              s.x += s.vx;
              s.y = Math.max(-maxFlyLift, Math.min(0, s.y + s.vy));
              if (Math.abs(dx) > 6) s.facingLeft = dx < 0;
              const dir = s.facingLeft ? -1 : 1;
              const tilt = Math.max(-14, Math.min(14, (s.vy / 6.5) * 14 * dir));
              s.spriteRotationDeg += (tilt - s.spriteRotationDeg) * 0.22;
            }
            if (!cursorAboveFloor && s.y >= -3) {
              s.y = 0;
              s.vy = 0;
              s.spriteRotationDeg = 0;
            }
          } else {
            // Cursor near taskbar & pet on ground -> walk smoothly to cursor
            s.y = 0;
            s.vy = 0;
            s.spriteRotationDeg = 0;
            const dx = s.pointerX - (s.x + petW / 2);
            if (Math.abs(dx) > 22) {
              s.facingLeft = dx < 0;
              const fast = Math.abs(dx) > 120;
              const spd = fast ? runSpeed : walkSpeed;
              const move = dx < 0 ? -spd : spd;
              s.x += move;
              s.state = fast ? 'run' : 'walk';
              s.stepDist += Math.abs(move);
              if (s.stepDist >= 16) {
                s.stepDist = 0;
                if (fast) s.runFrame = (s.runFrame + 1) % 4;
                else s.walkFrame = (s.walkFrame + 1) % 4;
              }
            } else {
              s.state = 'happy';
            }
          }
        } else if (isFlyer && (s.state === 'fly_roam' || s.state === 'fly_land')) {
          // FULL-STAGE FLYER FREE FLIGHT & SMOOTH DIAGONAL LANDING
          const stageH = stageRef.current?.clientHeight || 240;
          const maxFlyLift = Math.max(88, stageH - 124);
          if (s.tick % 2 === 0) s.runFrame = (s.runFrame + 1) % 4;

          if (s.state === 'fly_roam') {
            s.stateTicks--;
            s.flyPhase += 0.14;
            if (s.flyTakeoffTicks > 0) {
              s.flyTakeoffTicks--;
              const dir = s.facingLeft ? -1 : 1;
              s.vx += (dir * 4.6 * mult - s.vx) * 0.22;
              s.vy += (-6.8 * mult - s.vy) * 0.22;
              s.x += s.vx;
              s.y = Math.max(-maxFlyLift, Math.min(0, s.y + s.vy));
              s.spriteRotationDeg += (-dir * 12 - s.spriteRotationDeg) * 0.25;
            } else {
              const waveY = Math.max(-maxFlyLift, Math.min(-22, s.flyTargetY + Math.sin(s.flyPhase) * 14));
              let dx = s.flyTargetX - s.x;
              let dy = waveY - s.y;
              let dist = Math.hypot(dx, dy);
              if (dist < 40) {
                // Pick a distant new target across full stage height
                const minTravel = Math.min((maxX - minX) * 0.45, 220);
                let bestX = minX + Math.random() * (maxX - minX);
                let bestY = -28 - Math.random() * Math.max(24, maxFlyLift - 32);
                let bestD = -1;
                for (let a = 0; a < 6; a++) {
                  const cx = minX + Math.random() * (maxX - minX);
                  const cy = -24 - Math.random() * Math.max(24, maxFlyLift - 28);
                  const d = Math.hypot(cx - s.x, cy - s.y);
                  if (d >= minTravel) {
                    bestX = cx;
                    bestY = cy;
                    break;
                  }
                  if (d > bestD) {
                    bestD = d;
                    bestX = cx;
                    bestY = cy;
                  }
                }
                s.flyTargetX = bestX;
                s.flyTargetY = bestY;
                dx = s.flyTargetX - s.x;
                dy = s.flyTargetY - s.y;
                dist = Math.hypot(dx, dy);
              }
              const cruiseSpd = Math.max(5.2, Math.min(8.4, 4.8 + dist * 0.014)) * mult;
              const invD = dist > 1 ? 1 / dist : 0;
              s.vx += (dx * invD * cruiseSpd - s.vx) * 0.1;
              s.vy += (dy * invD * cruiseSpd - s.vy) * 0.1;
              s.x += s.vx;
              s.y = Math.max(-maxFlyLift, Math.min(-10, s.y + s.vy));
              if (Math.abs(s.vx) > 0.7) s.facingLeft = s.vx < 0;
              const dir = s.facingLeft ? -1 : 1;
              const tilt = Math.max(-14, Math.min(14, (s.vy / 6.2) * 14 * dir));
              s.spriteRotationDeg += (tilt - s.spriteRotationDeg) * 0.2;
            }
            if (s.x <= minX) {
              s.x = minX;
              s.vx = Math.abs(s.vx);
              s.facingLeft = false;
            } else if (s.x >= maxX) {
              s.x = maxX;
              s.vx = -Math.abs(s.vx);
              s.facingLeft = true;
            }
            if (s.tick % 14 === 0) spawnMoveEffect(s.x + petW / 2, Math.max(24, stageH - 72 + s.y));
            if (s.stateTicks <= 0) {
              s.state = 'fly_land';
              s.stateTicks = 80;
            }
          } else {
            // fly_land: smooth diagonal descent
            const distFloor = Math.max(0, -s.y);
            const dir = s.facingLeft ? -1 : 1;
            const targetVy = Math.max(1.8, Math.min(5.2, distFloor * 0.06));
            const targetVx = dir * Math.max(1.2, Math.min(4.0, distFloor * 0.04));
            s.vx += (targetVx - s.vx) * 0.14;
            s.vy += (targetVy - s.vy) * 0.14;
            s.x += s.vx;
            s.y = Math.min(0, s.y + s.vy);
            if (s.x <= minX) {
              s.x = minX;
              s.vx = Math.abs(s.vx);
              s.facingLeft = false;
            } else if (s.x >= maxX) {
              s.x = maxX;
              s.vx = -Math.abs(s.vx);
              s.facingLeft = true;
            }
            const tilt = Math.max(-12, Math.min(12, (s.vy / 6) * 10 * dir * Math.min(1, distFloor / 50)));
            s.spriteRotationDeg += (tilt - s.spriteRotationDeg) * 0.22;
            if (s.y >= -2) {
              s.y = 0;
              s.vx = 0;
              s.vy = 0;
              s.spriteRotationDeg = 0;
              s.state = 'idle';
              s.stateTicks = 38;
              spawnMoveEffect(s.x + petW / 2, stageH - 36);
            }
          }
        } else if (s.y < 0 || s.vy < 0) {
          s.hopOffset = 0;
          if (s.state === 'fall' && isFlyer) {
            s.fallDriftClock += 0.032;
            s.vy = Math.min(2.6, s.vy + 0.14);
            s.x += Math.sin(s.fallDriftClock * 6.5) * 1.25;
            s.y += s.vy;
            s.spriteRotationDeg += (Math.sin(s.fallDriftClock * 6.5) * 8 - s.spriteRotationDeg) * 0.18;
          } else {
            const grav = s.state === 'fall' && isCrawler ? 0.3 : 0.62;
            s.vy += grav;
            s.y += s.vy;
          }
          if (s.y >= 0) {
            s.y = 0;
            s.vy = 0;
            s.spriteRotationDeg = 0;
            spawnMoveEffect(s.x + petW / 2, 162);
            if (s.state === 'fall' && personality === 'brabo') {
              s.state = 'hiss';
              s.stateTicks = 36;
              spawnParticle('text', s.x + petW / 2, 36, {
                text: effectiveProfile.sounds.angry,
                color: '#EF4444',
              });
            } else {
              s.state = 'walk';
              s.stateTicks = 80;
            }
          }
        } else if (s.state === 'lunge') {
          s.stateTicks--;
          s.x += s.vx;
          s.vx *= 0.88;
          if (s.stateTicks <= 0) {
            s.vx = 0;
            s.state = 'walk';
            s.stateTicks = 70;
          }
        } else if (s.state === 'zoomies') {
          s.stateTicks--;
          const move = s.facingLeft ? -(runSpeed + 2.2) : runSpeed + 2.2;
          s.x += move;
          s.stepDist += Math.abs(move);
          updateHop(true, true);
          if (s.stepDist >= 18) {
            s.stepDist = 0;
            s.runFrame = (s.runFrame + 1) % 4;
          }
          if (s.tick % 4 === 0) {
            spawnMoveEffect(s.x + (s.facingLeft ? petW - 18 : 18), 166);
          }
          if (s.tick % 12 === 0) {
            spawnParticle('text', s.x + petW / 2, 42, {
              text: s.tick % 24 === 0 ? '⚡' : '✦',
              color: '#FACC15',
              life: 24,
            });
          }
          if (s.x <= minX) s.facingLeft = false;
          if (s.x >= maxX) s.facingLeft = true;
          if (s.stateTicks <= 0) {
            s.hopOffset = 0;
            s.state = 'happy';
            s.stateTicks = 40;
          }
        } else if (s.prey.active && s.state !== 'screen_tap') {
          const dx = s.prey.x - (s.x + petW / 2);
          if (Math.abs(dx) > 34) {
            s.facingLeft = dx < 0;
            const move = dx < 0 ? -runSpeed : runSpeed;
            s.x += move;
            s.state = 'run';
            updateHop(true, true);
            s.stepDist += Math.abs(move);
            if (s.stepDist >= 20) {
              s.stepDist = 0;
              s.runFrame = (s.runFrame + 1) % 4;
            }
            if (s.tick % 6 === 0) {
              spawnMoveEffect(s.x + (s.facingLeft ? petW - 18 : 18), 166);
            }
          } else {
            updateHop(false, false);
            if (isFlyer && s.prey.kind === 'butterfly') {
              s.state = 'fly_roam';
              s.stateTicks = 85;
              s.flyTargetY = -66;
            } else if (!effectiveProfile.canJumpHigh) {
              s.state = 'lunge';
              s.stateTicks = 20;
              s.vx = (s.facingLeft ? -1 : 1) * 4.2;
            } else {
              s.vy = s.prey.kind === 'butterfly' ? -10.5 : -7.5;
              s.state = personality === 'eletrico' ? 'flip' : 'jump';
              s.stateTicks = 28;
            }
            spawnParticle('text', s.x + petW / 2, 40, {
              text: effectiveProfile.sounds.action,
              color: '#FACC15',
              life: 24,
            });
          }
        } else if (s.ball.active && s.state !== 'screen_tap') {
          const dx = s.ball.x - (s.x + petW / 2);
          if (Math.abs(dx) > 32) {
            s.facingLeft = dx < 0;
            const move = dx < 0 ? -runSpeed : runSpeed;
            s.x += move;
            s.state = 'run';
            updateHop(true, true);
            s.stepDist += Math.abs(move);
            if (s.stepDist >= 20) {
              s.stepDist = 0;
              s.runFrame = (s.runFrame + 1) % 4;
            }
          } else if (s.ball.y > -45) {
            updateHop(false, false);
            const nearLeft = s.ball.x < 90;
            const nearRight = s.ball.x > stageW - 90;
            const kickDir = nearLeft ? 1 : nearRight ? -1 : s.ball.x >= s.x + petW / 2 ? 1 : -1;
            const isGrumpy = personality === 'brabo';
            s.ball.vx = kickDir * (isGrumpy ? 11.5 : 8.5);
            s.ball.vy = isGrumpy ? -10.5 : -8.5;
            spawnMoveEffect(s.x + petW / 2, 164);
            spawnParticle('text', s.x + petW / 2, 42, {
              text: isGrumpy ? effectiveProfile.sounds.angry : effectiveProfile.sounds.action,
              color: isGrumpy ? '#EF4444' : '#3B82F6',
            });
          }
        } else {
          if (s.stateTicks > 0) {
            s.stateTicks--;
            if (s.state === 'walk') {
              const move = s.facingLeft ? -walkSpeed : walkSpeed;
              s.x += move;
              updateHop(true, false);
              s.stepDist += Math.abs(move);
              if (s.stepDist >= 16) {
                s.stepDist = 0;
                s.walkFrame = (s.walkFrame + 1) % 4;
              }
              if (s.x <= minX) s.facingLeft = false;
              if (s.x >= maxX) s.facingLeft = true;
            } else {
              updateHop(false, false);
              if (s.state === 'sleep' && s.tick % 32 === 0) {
                spawnParticle('text', s.x + petW / 2 + 12, 54, { text: 'Zzz', color: '#94A3B8' });
              } else if (s.state === 'screen_tap' && s.tick % 28 === 0) {
                spawnParticle('text', s.x + petW / 2, 34, {
                  text: s.tick % 56 === 0 ? effectiveProfile.sounds.tap : 'TOC TOC!',
                  color: '#60A5FA',
                });
                if (personality === 'brabo') s.scratchLife = 24;
              }
            }
          } else if (isFlyer && Math.random() < 0.38) {
            const stageH = stageRef.current?.clientHeight || 240;
            const maxFlyLift = Math.max(88, stageH - 124);
            s.state = 'fly_roam';
            s.stateTicks = 170;
            s.flyTakeoffTicks = s.y >= -6 ? 16 : 0;
            s.flyTargetX = minX + Math.random() * (maxX - minX);
            s.flyTargetY = -36 - Math.random() * Math.max(24, maxFlyLift - 44);
            s.facingLeft = s.flyTargetX < s.x;
            spawnMoveEffect(s.x + petW / 2, 140);
          } else {
            s.state = 'walk';
            s.stateTicks = 100;
            s.facingLeft = Math.random() < 0.5;
          }
        }

        s.x = Math.max(minX, Math.min(maxX, s.x));
      }

      // Optional partner gentle idle/walk patrol in duo preview
      if (partnerSprites && partnerSprites.length > 0) {
        const pMove = s.partnerFacingLeft ? -1.4 : 1.4;
        s.partnerX += pMove;
        s.partnerStepDist += Math.abs(pMove);
        if (s.partnerStepDist >= 16) {
          s.partnerStepDist = 0;
          s.partnerWalkFrame = (s.partnerWalkFrame + 1) % 4;
        }
        if (s.partnerX <= minX) s.partnerFacingLeft = false;
        if (s.partnerX >= maxX) s.partnerFacingLeft = true;
      }

      setRenderTick((t) => t + 1);
    }, 32);

    return () => window.clearInterval(timer);
  }, [personality, partnerSprites, effectiveProfile, isAquatic, isFlyer, isHopper, isCrawler]);

  const triggerCustomAction = (action: CustomActionDef) => {
    const s = simRef.current;
    const stageW = stageRef.current?.clientWidth || 560;
    s.ball.active = false;
    s.prey.active = false;
    s.activeCustomAction = action;
    s.state = 'custom_action';
    s.customTotalSec = action.motionType === 'fly_loop' ? 2.6 : 3.5;
    s.stateTicks = action.motionType === 'fly_loop' ? 82 : 110;
    s.customClock = 0;
    s.hopOffset = 0;
    s.spriteRotationDeg = 0;
    if (action.motionType === 'fly_loop') {
      s.customStartY = Math.min(s.y, 0);
      let dir = s.facingLeft ? -1 : 1;
      if (dir < 0 && s.x < 120) {
        dir = 1;
        s.facingLeft = false;
      } else if (dir > 0 && s.x > stageW - 240) {
        dir = -1;
        s.facingLeft = true;
      }
      s.customActionDir = dir;
      s.customAnchorX = s.x;
      s.customAnchorY = s.customStartY;
    } else {
      if (!isAquatic) s.y = 0;
      s.customAnchorX = s.x;
      s.customAnchorY = s.y;
      s.customStartY = s.y;
      s.customActionDir = s.facingLeft ? -1 : 1;
    }
    s.vy = action.motionType === 'hop' && !isAquatic ? -7.4 : 0;
    s.vx =
      action.motionType === 'dart'
        ? (s.facingLeft ? -1 : 1) * Math.max(5.5, 6.2 * effectiveProfile.speedMultiplier)
        : 0;
    spawnMoveEffect(s.x + 66, isAquatic ? 110 : 164);
    spawnParticle('text', s.x + 66, 32, {
      text: action.reactionText || effectiveProfile.sounds.action,
      color: '#F43F5E',
      life: 44,
    });
    spawnParticle('text', s.x + 84, 42, {
      text: '✦',
      color: '#FACC15',
      life: 36,
    });
  };

  const handleFlyRoam = () => {
    if (!isFlyer) return;
    const s = simRef.current;
    const stageW = stageRef.current?.clientWidth || 560;
    const stageH = stageRef.current?.clientHeight || 240;
    const maxFlyLift = Math.max(88, stageH - 124);
    s.activeCustomAction = null;
    s.ball.active = false;
    s.prey.active = false;
    s.spriteRotationDeg = 0;
    s.state = 'fly_roam';
    s.stateTicks = 210;
    s.flyTakeoffTicks = s.y >= -6 ? 16 : 0;
    s.flyTargetX = s.x < stageW / 2 ? stageW - 170 : 40;
    s.flyTargetY = -Math.round(maxFlyLift * 0.72);
    s.facingLeft = s.flyTargetX < s.x;
    spawnMoveEffect(s.x + 66, 130);
    spawnParticle('text', s.x + 66, 32, {
      text: effectiveProfile.sounds.action,
      color: '#38BDF8',
    });
  };

  const pickPetTriggerAction = (): CustomActionDef | null => {
    const eligible = normalizedCustomActions.filter((a) => a.triggerOnPet);
    if (eligible.length === 0) return null;
    return eligible[Math.floor(Math.random() * eligible.length)];
  };

  const handlePetAction = () => {
    const s = simRef.current;
    const petCustom = pickPetTriggerAction();
    if (personality === 'brabo') {
      s.petClicks++;
      if (s.petClicks <= 2) {
        if (petCustom && Math.random() < 0.45) {
          triggerCustomAction(petCustom);
          return;
        }
        s.activeCustomAction = null;
        s.state = 'happy';
        s.stateTicks = 42;
        spawnParticle('text', s.x + 66, 38, { text: effectiveProfile.sounds.happy, color: '#F43F5E' });
      } else {
        s.activeCustomAction = null;
        s.petClicks = 0;
        const roll = Math.floor(Math.random() * 3);
        if (roll === 0) {
          s.state = 'hiss';
          s.stateTicks = 45;
          spawnParticle('text', s.x + 66, 36, { text: effectiveProfile.sounds.angry, color: '#EF4444' });
        } else if (roll === 1) {
          s.state = 'bite';
          s.stateTicks = 40;
          spawnParticle('text', s.x + 66, 36, { text: 'NHAC!', color: '#F97316' });
        } else {
          s.state = 'scratch';
          s.stateTicks = 44;
          s.scratchLife = 28;
          spawnParticle('text', s.x + 66, 36, { text: effectiveProfile.sounds.angry, color: '#EF4444' });
        }
      }
      return;
    }

    if (petCustom && Math.random() < 0.45) {
      triggerCustomAction(petCustom);
      return;
    }

    s.activeCustomAction = null;
    s.state = 'happy';
    s.stateTicks = personality === 'carinhoso' ? 75 : 50;
    spawnParticle('text', s.x + 56, 40, { text: effectiveProfile.sounds.happy, color: '#F43F5E' });
    spawnParticle('text', s.x + 76, 32, { text: '♥', color: '#FB7185', life: 50 });
  };

  const handleTossBall = () => {
    const s = simRef.current;
    const stageW = stageRef.current?.clientWidth || 560;
    s.activeCustomAction = null;
    s.prey.active = false;
    const isBubble = effectiveProfile.toyStyle === 'bubble_orb';
    s.ball = {
      active: true,
      x: stageW / 2,
      y: isBubble ? -74 : -115,
      vx: (Math.random() < 0.5 ? 1 : -1) * (isBubble ? 3.2 : 6.5),
      vy: isBubble ? -1.4 : -4.5,
      angle: 0,
    };
    if (s.state === 'sleep' || s.state === 'screen_tap' || s.state === 'custom_action') {
      s.state = 'run';
      s.stateTicks = 80;
    }
  };

  const handleReleasePrey = () => {
    const s = simRef.current;
    const stageW = stageRef.current?.clientWidth || 560;
    const nextKind: 'mouse' | 'butterfly' =
      s.prey.active && s.prey.kind === 'mouse' ? 'butterfly' : 'mouse';
    s.activeCustomAction = null;
    s.ball.active = false;
    s.prey = {
      active: true,
      kind: nextKind,
      x: stageW * 0.68,
      y: nextKind === 'butterfly' ? -76 : 0,
      vx: nextKind === 'butterfly' ? -2.4 : -3.4,
      vy: 0,
      facingLeft: true,
      phase: 0,
      panicCooldown: 0,
    };
    if (s.state === 'sleep' || s.state === 'screen_tap' || s.state === 'custom_action') {
      s.state = 'run';
      s.stateTicks = 90;
    }
  };

  const handleScreenTap = () => {
    const s = simRef.current;
    s.activeCustomAction = null;
    s.ball.active = false;
    s.prey.active = false;
    s.state = 'screen_tap';
    s.stateTicks = 90;
    spawnParticle('text', s.x + 66, 32, { text: effectiveProfile.sounds.tap, color: '#60A5FA' });
    if (personality === 'brabo') s.scratchLife = 28;
  };

  const handlePersonalitySpecial = () => {
    const s = simRef.current;
    s.activeCustomAction = null;
    s.ball.active = false;
    s.prey.active = false;
    if (personality === 'brabo') {
      s.petClicks = 3;
      handlePetAction();
    } else if (personality === 'eletrico') {
      if (isFlyer) {
        handleFlyRoam();
      } else if (isAquatic || !effectiveProfile.canJumpHigh || Math.random() < 0.55) {
        s.state = 'zoomies';
        s.stateTicks = 95;
        spawnParticle('text', s.x + 66, 32, {
          text: `${effectiveProfile.sounds.action} ⚡`,
          color: '#FACC15',
        });
      } else {
        s.vy = -11.5;
        s.state = 'flip';
        s.stateTicks = 36;
        spawnParticle('text', s.x + 66, 32, { text: '✦ PIRUETA!', color: '#38BDF8' });
      }
    } else if (personality === 'dorminhoco') {
      s.state = s.state === 'sleep' ? 'stretch' : 'sleep';
      s.stateTicks = 100;
      spawnParticle('text', s.x + 66, 38, {
        text: s.state === 'sleep' ? 'Zzz' : 'YAWN...',
        color: '#94A3B8',
      });
    } else {
      s.state = 'happy';
      s.stateTicks = 85;
      spawnParticle('text', s.x + 52, 42, { text: effectiveProfile.sounds.happy, color: '#F43F5E' });
      spawnParticle('text', s.x + 68, 30, { text: '♥', color: '#FB7185', life: 48 });
      spawnParticle('text', s.x + 84, 40, { text: '♥', color: '#F43F5E', life: 54 });
    }
  };

  const s = simRef.current;
  void renderTick;

  const resolveCurrentPose = (): string => {
    const f2 = (Math.floor(s.tick / 10) % 2) + 1;
    const f3 = (Math.floor(s.tick / 8) % 3) + 1;
    if (s.state === 'custom_action' && s.activeCustomAction) {
      if (s.activeCustomAction.motionType === 'fly_loop') {
        return `run${s.runFrame + 1}`;
      }
      return `${s.activeCustomAction.id}_${f2}`;
    }
    if (s.state === 'fly_roam' || s.state === 'fly_land' || s.state === 'fly_follow') {
      return `run${s.runFrame + 1}`;
    }
    if (s.state === 'lunge') return s.stateTicks > 10 ? 'stretch2' : 'happy2';
    if (s.state === 'walk') return `walk${s.walkFrame + 1}`;
    if (s.state === 'run') return `run${s.runFrame + 1}`;
    if (s.state === 'zoomies') return s.tick % 10 < 5 ? `run${s.runFrame + 1}` : 'sprint';
    if (s.state === 'happy') return `happy${f3}`;
    if (s.state === 'sleep') return `sleep${f2}`;
    if (s.state === 'stretch') return `stretch${f2}`;
    if (s.state === 'screen_tap') return `screen_tap${f2}`;
    if (s.state === 'fall') return `fall${f2}`;
    if (s.state === 'scratch') return s.stateTicks > 24 ? 'scratch_prep' : 'scratch';
    if (
      s.state === 'hiss' ||
      s.state === 'bite' ||
      s.state === 'grab' ||
      s.state === 'jump' ||
      s.state === 'flip' ||
      s.state === 'crouch'
    ) {
      return s.state;
    }
    return `idle${f3}`;
  };

  const currentPoseName = resolveCurrentPose();
  const currentSpriteUrl = resolveSpriteUrl(spriteMap, currentPoseName, fallbackSpriteUrl);
  const partnerSpriteUrl =
    partnerSprites && partnerSprites.length > 0
      ? resolveSpriteUrl(partnerMap, `walk${s.partnerWalkFrame + 1}`, partnerFallbackUrl)
      : null;

  return (
    <div className="rounded-xl border border-[#E4E6EB] overflow-hidden bg-white">
      <div className="px-4 py-2.5 bg-[#F8F9FA] border-b border-[#E4E6EB] flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-semibold text-[#111318]">
            Simulador Interativo com seus Sprites Reais ({petName}
            {partnerName ? ` & ${partnerName}` : ''})
          </h4>
          <p className="text-[11px] text-[#525866]">
            Física ativa: <span className="font-mono">{effectiveProfile.locomotionType}</span> ·
            Clique ou arraste {petName} no palco, ou teste os comandos abaixo.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setDarkStage((v) => !v)}
          className="px-2.5 py-1 text-[11px] font-medium text-[#525866] hover:text-[#111318] bg-white border border-[#E4E6EB] rounded-md"
        >
          {darkStage ? 'Fundo Claro' : 'Fundo Preto'}
        </button>
      </div>

      {/* Quick Action Test Bar */}
      <div className="px-4 py-2.5 bg-white border-b border-[#E4E6EB] flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handlePetAction}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#111318] bg-[#F8F9FA] hover:bg-[#EEF2FF] border border-[#E4E6EB] hover:border-[#2563EB]/40 rounded-lg transition-colors"
        >
          <Heart className="w-3.5 h-3.5 text-rose-500" />
          Carinho
        </button>
        <button
          type="button"
          onClick={handleTossBall}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#111318] bg-[#F8F9FA] hover:bg-[#EEF2FF] border border-[#E4E6EB] hover:border-[#2563EB]/40 rounded-lg transition-colors"
        >
          <CircleDot className="w-3.5 h-3.5 text-pink-500" />
          {effectiveProfile.toyLabelPt}
        </button>
        {isFlyer && (
          <>
            <button
              type="button"
              onClick={handleFlyRoam}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0369A1] bg-[#F0F9FF] hover:bg-[#E0F2FE] border border-[#38BDF8]/40 rounded-lg transition-colors"
            >
              <Feather className="w-3.5 h-3.5 text-sky-500" />
              Dar um Voo
            </button>
            <button
              type="button"
              onClick={() => {
                setFollowMouse((prev) => {
                  const next = !prev;
                  if (!next && simRef.current.y < -5) {
                    simRef.current.state = 'fly_land';
                    simRef.current.stateTicks = 80;
                  }
                  return next;
                });
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                followMouse
                  ? 'text-white bg-[#0284C7] border-[#0284C7]'
                  : 'text-[#0369A1] bg-[#F0F9FF] hover:bg-[#E0F2FE] border-[#38BDF8]/40'
              }`}
            >
              <MousePointer2 className="w-3.5 h-3.5" />
              {followMouse ? 'Seguindo Mouse' : 'Seguir Mouse'}
            </button>
          </>
        )}
        {!isAquatic && (
          <button
            type="button"
            onClick={handleReleasePrey}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#111318] bg-[#F8F9FA] hover:bg-[#EEF2FF] border border-[#E4E6EB] hover:border-[#2563EB]/40 rounded-lg transition-colors"
          >
            <Bug className="w-3.5 h-3.5 text-amber-500" />
            {s.prey.active && s.prey.kind === 'mouse' ? 'Soltar Borboleta' : 'Soltar Presa'}
          </button>
        )}
        <button
          type="button"
          onClick={handleScreenTap}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#111318] bg-[#F8F9FA] hover:bg-[#EEF2FF] border border-[#E4E6EB] hover:border-[#2563EB]/40 rounded-lg transition-colors"
        >
          <Hand className="w-3.5 h-3.5 text-blue-500" />
          Bater na Tela
        </button>
        <button
          type="button"
          onClick={handlePersonalitySpecial}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#111318] hover:bg-[#272B36] rounded-lg transition-colors"
        >
          {personality === 'eletrico' ? (
            <Zap className="w-3.5 h-3.5 text-amber-300" />
          ) : (
            <Sparkles className="w-3.5 h-3.5 text-amber-300" />
          )}
          {getPersonalityActionLabel(personality)}
        </button>

        {normalizedCustomActions.map((action) => (
          <button
            key={action.id}
            type="button"
            onClick={() => triggerCustomAction(action)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#1D4ED8] bg-[#EEF2FF] hover:bg-[#DBEAFE] border border-[#2563EB]/30 rounded-lg transition-colors"
          >
            <Star className="w-3.5 h-3.5 text-[#2563EB]" />
            {action.label}
          </button>
        ))}
      </div>

      {/* Interactive Desktop Stage */}
      <div
        ref={stageRef}
        onPointerMove={(e) => {
          if (!stageRef.current) return;
          const rect = stageRef.current.getBoundingClientRect();
          s.pointerInside = true;
          s.pointerX = e.clientX - rect.left;
          s.pointerY = e.clientY - rect.top;
          if (!s.dragging) return;
          const maxLift = Math.max(96, rect.height - 116);
          s.x = Math.max(8, Math.min(rect.width - 140, e.clientX - rect.left - s.dragOffsetX));
          s.y = Math.min(0, Math.max(-maxLift, e.clientY - rect.bottom + 24));
        }}
        onPointerUp={() => {
          if (s.dragging) {
            s.dragging = false;
            if (isAquatic) {
              s.swimBaseY = Math.max(-80, Math.min(-14, s.y));
              s.y = s.swimBaseY;
              s.state = 'walk';
              s.vy = 0;
              spawnMoveEffect(s.x + 66, 100);
            } else {
              s.state = s.y < -6 ? 'fall' : 'idle';
              s.fallDriftClock = 0;
              s.vy = isFlyer ? 0.5 : 1.2;
            }
          }
        }}
        onPointerLeave={() => {
          s.pointerInside = false;
          if (isFlyer && followMouseRef.current && s.y < -5 && !s.dragging) {
            s.state = 'fly_land';
            s.stateTicks = 80;
          }
          if (s.dragging) {
            s.dragging = false;
            if (isAquatic) {
              s.swimBaseY = Math.max(-80, Math.min(-14, s.y));
              s.y = s.swimBaseY;
              s.state = 'walk';
              s.vy = 0;
            } else {
              s.state = s.y < -6 ? 'fall' : 'idle';
              s.fallDriftClock = 0;
              s.vy = isFlyer ? 0.5 : 1.2;
            }
          }
        }}
        className={`relative ${isFlyer ? 'h-[240px]' : 'h-[196px]'} overflow-hidden select-none transition-colors ${
          darkStage ? 'bg-black' : 'bg-[#F8FAFC]'
        }`}
      >
        <span
          className={`absolute top-2.5 left-3 font-mono text-[10px] ${
            darkStage ? 'text-white/45' : 'text-[#525866]'
          }`}
        >
          Estado:{' '}
          {s.state === 'custom_action' && s.activeCustomAction
            ? s.activeCustomAction.label
            : s.state}{' '}
          · Sprite: {currentPoseName}.png
        </span>

        {/* Partner Pet (Duo preview) */}
        {partnerSpriteUrl && (
          <div
            className="absolute bottom-[18px] w-[112px] h-[92px] pointer-events-none"
            style={{
              left: `${s.partnerX}px`,
              transform: s.partnerFacingLeft ? 'scaleX(-1)' : 'none',
            }}
          >
            <img
              src={partnerSpriteUrl}
              alt={partnerName || 'Segundo pet'}
              className="w-full h-full object-contain"
              style={{ imageRendering: 'pixelated' }}
              draggable={false}
            />
          </div>
        )}

        {/* Primary Pet */}
        <div
          onPointerDown={(e) => {
            if (!stageRef.current) return;
            const rect = stageRef.current.getBoundingClientRect();
            s.dragging = true;
            s.activeCustomAction = null;
            s.spriteRotationDeg = 0;
            s.state = 'grab';
            s.dragOffsetX = e.clientX - rect.left - s.x;
            s.dragOffsetY = e.clientY - rect.top;
          }}
          onClick={() => {
            if (!s.dragging) handlePetAction();
          }}
          title="Clique para carinho ou arraste para pegar no colo"
          className="absolute w-[132px] h-[108px] cursor-grab active:cursor-grabbing"
          style={{
            left: `${s.x}px`,
            bottom: `${18 - (s.y + s.hopOffset)}px`,
          }}
        >
          <img
            src={currentSpriteUrl}
            alt={`${petName} (${currentPoseName})`}
            className="w-full h-full object-contain pointer-events-none"
            style={{
              imageRendering: Math.abs(s.spriteRotationDeg) > 0.5 ? 'auto' : 'pixelated',
              transform: `rotate(${s.spriteRotationDeg.toFixed(1)}deg)${s.facingLeft ? ' scaleX(-1)' : ''}`,
              transformOrigin: 'center center',
            }}
            draggable={false}
          />
          {s.scratchLife > 0 && (
            <svg
              aria-hidden="true"
              viewBox="0 0 60 60"
              className="absolute inset-0 w-full h-full pointer-events-none"
              style={{ opacity: Math.min(1, s.scratchLife / 24) }}
            >
              <line
                x1="16"
                y1="14"
                x2="34"
                y2="42"
                stroke="#FFE4E6"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
              <line
                x1="25"
                y1="12"
                x2="43"
                y2="40"
                stroke="#FFE4E6"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
              <line
                x1="34"
                y1="15"
                x2="50"
                y2="41"
                stroke="#FFE4E6"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
            </svg>
          )}
        </div>

        {/* Interactive Species Toy */}
        {s.ball.active && (
          <div
            aria-label={effectiveProfile.toyLabelPt}
            className={`absolute w-7 h-7 rounded-full border-2 shadow-sm pointer-events-none ${
              effectiveProfile.toyStyle === 'bubble_orb'
                ? 'border-sky-300/80'
                : 'border-[#1E1B18]'
            }`}
            style={{
              left: `${s.ball.x}px`,
              bottom: `${18 - s.ball.y}px`,
              transform: `rotate(${s.ball.angle}deg)`,
              background: getToyBackground(effectiveProfile.toyStyle),
            }}
          />
        )}

        {/* Interactive Prey */}
        {s.prey.active && (
          <div
            aria-label={s.prey.kind === 'butterfly' ? 'Borboleta' : 'Ratinho de corda'}
            className="absolute pointer-events-none flex items-center justify-center text-sm font-bold"
            style={{
              left: `${s.prey.x}px`,
              bottom: `${20 - s.prey.y}px`,
              transform: s.prey.facingLeft ? 'scaleX(-1)' : 'none',
            }}
          >
            {s.prey.kind === 'butterfly' ? (
              <span className="inline-block px-1.5 py-0.5 rounded-full bg-amber-400/90 text-[#111318] text-[10px] font-mono border border-black/30">
                🦋
              </span>
            ) : (
              <span className="inline-block px-1.5 py-0.5 rounded-full bg-slate-300 text-[#111318] text-[10px] font-mono border border-black/40">
                🐭
              </span>
            )}
          </div>
        )}

        {/* Particles (dust, rising bubbles, musical notes + floating reactions) */}
        {s.particles.map((p) => {
          const opacity = Math.max(0, Math.min(1, p.life / p.maxLife));
          if (p.kind === 'dust') {
            return (
              <span
                key={p.id}
                aria-hidden="true"
                className="absolute rounded-full pointer-events-none"
                style={{
                  left: `${p.x}px`,
                  top: `${p.y}px`,
                  width: '8px',
                  height: '6px',
                  backgroundColor: p.color,
                  opacity: opacity * 0.7,
                }}
              />
            );
          }
          return (
            <span
              key={p.id}
              aria-hidden="true"
              className="absolute font-mono text-xs font-bold pointer-events-none drop-shadow"
              style={{
                left: `${p.x}px`,
                top: `${p.y}px`,
                color: p.color,
                opacity,
                transform: 'translateX(-50%)',
              }}
            >
              {p.text}
            </span>
          );
        })}

        {/* Simulated Windows Taskbar Floor */}
        <div
          className={`absolute inset-x-0 bottom-0 h-[18px] border-t flex items-center justify-between px-3 font-mono text-[9px] ${
            darkStage
              ? 'bg-[#181B22] border-white/10 text-white/45'
              : 'bg-[#E2E8F0] border-[#CBD5E1] text-[#475569]'
          }`}
        >
          <span>
            {isAquatic
              ? 'Área Aquática Windows (nado sem gravidade)'
              : isFlyer
                ? 'Barra de Tarefas + Espaço Aéreo Windows'
                : 'Barra de Tarefas Windows (alinhamento bottom_y)'}
          </span>
          <span>60 FPS · UpdateLayeredWindow</span>
        </div>
      </div>
    </div>
  );
}
