import { useEffect, useMemo, useRef, useState } from 'react';
import { Bug, CircleDot, Hand, Heart, Sparkles, Zap } from 'lucide-react';
import type { AnimalTypeId, GeneratedSpriteAsset, PersonalityId } from '../types';

interface OrderSpriteSimulatorProps {
  petName: string;
  species: AnimalTypeId;
  personality: PersonalityId;
  sprites: GeneratedSpriteAsset[];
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
  | 'fall';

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

export function OrderSpriteSimulator({
  petName,
  species,
  personality,
  sprites,
  partnerName,
  partnerSprites,
}: OrderSpriteSimulatorProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [darkStage, setDarkStage] = useState(true);
  const [renderTick, setRenderTick] = useState(0);

  const spriteMap = useMemo(() => new Map(sprites.map((s) => [s.name, s.dataUrl])), [sprites]);
  const fallbackSpriteUrl = sprites[0]?.dataUrl || '';

  const partnerMap = useMemo(
    () => new Map((partnerSprites || []).map((s) => [s.name, s.dataUrl])),
    [partnerSprites]
  );
  const partnerFallbackUrl = partnerSprites?.[0]?.dataUrl || '';

  const simRef = useRef({
    x: 160,
    y: 0,
    vy: 0,
    facingLeft: false,
    state: 'walk' as SimState,
    stateTicks: 90,
    stepDist: 0,
    walkFrame: 0,
    runFrame: 0,
    tick: 0,
    petClicks: 0,
    scratchLife: 0,
    dragging: false,
    dragOffsetX: 0,
    dragOffsetY: 0,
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
    if (s.particles.length > 26) {
      s.particles.shift();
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

      // Ball physics with anti-corner bounce
      if (s.ball.active) {
        s.ball.vy += 0.52;
        s.ball.x += s.ball.vx;
        s.ball.y += s.ball.vy;
        if (s.ball.y >= 0) {
          s.ball.y = 0;
          s.ball.vy = Math.abs(s.ball.vy) > 2.2 ? -s.ball.vy * 0.68 : 0;
          s.ball.vx *= 0.97;
        }
        if (s.ball.x < 12) {
          s.ball.x = 12;
          s.ball.vx = Math.max(2.6, Math.abs(s.ball.vx) * 0.85);
        } else if (s.ball.x > stageW - 38) {
          s.ball.x = stageW - 38;
          s.ball.vx = -Math.max(2.6, Math.abs(s.ball.vx) * 0.85);
        }
        s.ball.angle = (s.ball.angle + s.ball.vx * 5) % 360;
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

      // Pet movement & distance-synced steps
      if (!s.dragging) {
        const walkSpeed =
          personality === 'eletrico' ? 3.2 : personality === 'dorminhoco' ? 1.4 : 2.2;
        const runSpeed =
          personality === 'eletrico' ? 6.8 : personality === 'dorminhoco' ? 3.4 : 5.0;

        if (s.y < 0 || s.vy < 0) {
          s.vy += 0.62;
          s.y += s.vy;
          if (s.y >= 0) {
            s.y = 0;
            s.vy = 0;
            spawnParticle('dust', s.x + petW / 2, 162);
            if (s.state === 'fall' && personality === 'brabo') {
              s.state = 'hiss';
              s.stateTicks = 36;
              spawnParticle('text', s.x + petW / 2, 36, { text: 'GRRR!', color: '#EF4444' });
            } else {
              s.state = 'walk';
              s.stateTicks = 80;
            }
          }
        } else if (s.state === 'zoomies') {
          s.stateTicks--;
          const move = s.facingLeft ? -(runSpeed + 2.2) : runSpeed + 2.2;
          s.x += move;
          s.stepDist += Math.abs(move);
          if (s.stepDist >= 18) {
            s.stepDist = 0;
            s.runFrame = (s.runFrame + 1) % 4;
          }
          if (s.tick % 4 === 0) {
            spawnParticle('dust', s.x + (s.facingLeft ? petW - 18 : 18), 166);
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
            s.stepDist += Math.abs(move);
            if (s.stepDist >= 20) {
              s.stepDist = 0;
              s.runFrame = (s.runFrame + 1) % 4;
            }
            if (s.tick % 6 === 0) {
              spawnParticle('dust', s.x + (s.facingLeft ? petW - 18 : 18), 166);
            }
          } else {
            s.vy = s.prey.kind === 'butterfly' ? -10.5 : -7.5;
            s.state = personality === 'eletrico' ? 'flip' : 'jump';
            s.stateTicks = 28;
            spawnParticle('text', s.x + petW / 2, 40, { text: '✦', color: '#FACC15', life: 24 });
          }
        } else if (s.ball.active && s.state !== 'screen_tap') {
          const dx = s.ball.x - (s.x + petW / 2);
          if (Math.abs(dx) > 32) {
            s.facingLeft = dx < 0;
            const move = dx < 0 ? -runSpeed : runSpeed;
            s.x += move;
            s.state = 'run';
            s.stepDist += Math.abs(move);
            if (s.stepDist >= 20) {
              s.stepDist = 0;
              s.runFrame = (s.runFrame + 1) % 4;
            }
          } else if (s.ball.y > -45) {
            // Anti-corner mandatory center impulse
            const nearLeft = s.ball.x < 90;
            const nearRight = s.ball.x > stageW - 90;
            const kickDir = nearLeft ? 1 : nearRight ? -1 : s.ball.x >= s.x + petW / 2 ? 1 : -1;
            const isGrumpy = personality === 'brabo';
            s.ball.vx = kickDir * (isGrumpy ? 11.5 : 8.5);
            s.ball.vy = isGrumpy ? -10.5 : -8.5;
            spawnParticle('dust', s.x + petW / 2, 164);
            spawnParticle('text', s.x + petW / 2, 42, {
              text: isGrumpy ? 'POW!' : 'BOOP!',
              color: isGrumpy ? '#EF4444' : '#3B82F6',
            });
          }
        } else {
          if (s.stateTicks > 0) {
            s.stateTicks--;
            if (s.state === 'walk') {
              const move = s.facingLeft ? -walkSpeed : walkSpeed;
              s.x += move;
              s.stepDist += Math.abs(move);
              if (s.stepDist >= 16) {
                s.stepDist = 0;
                s.walkFrame = (s.walkFrame + 1) % 4;
              }
              if (s.x <= minX) s.facingLeft = false;
              if (s.x >= maxX) s.facingLeft = true;
            } else if (s.state === 'sleep' && s.tick % 32 === 0) {
              spawnParticle('text', s.x + petW / 2 + 12, 54, { text: 'Zzz', color: '#94A3B8' });
            } else if (s.state === 'screen_tap' && s.tick % 28 === 0) {
              spawnParticle('text', s.x + petW / 2, 34, {
                text: s.tick % 56 === 0 ? 'TOC TOC!' : 'PAT PAT!',
                color: '#60A5FA',
              });
              if (personality === 'brabo') s.scratchLife = 24;
            }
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
  }, [personality, partnerSprites]);

  const handlePetAction = () => {
    const s = simRef.current;
    if (personality === 'brabo') {
      s.petClicks++;
      if (s.petClicks <= 2) {
        s.state = 'happy';
        s.stateTicks = 42;
        spawnParticle('text', s.x + 66, 38, { text: '♥', color: '#F43F5E' });
      } else {
        s.petClicks = 0;
        const roll = Math.floor(Math.random() * 3);
        if (roll === 0) {
          s.state = 'hiss';
          s.stateTicks = 45;
          spawnParticle('text', s.x + 66, 36, { text: 'GRRR!', color: '#EF4444' });
        } else if (roll === 1) {
          s.state = 'bite';
          s.stateTicks = 40;
          spawnParticle('text', s.x + 66, 36, { text: 'NHAC!', color: '#F97316' });
        } else {
          s.state = 'scratch';
          s.stateTicks = 44;
          s.scratchLife = 28;
          spawnParticle('text', s.x + 66, 36, { text: 'SLASH!', color: '#EF4444' });
        }
      }
      return;
    }

    s.state = 'happy';
    s.stateTicks = personality === 'carinhoso' ? 75 : 50;
    spawnParticle('text', s.x + 56, 40, { text: '♥', color: '#F43F5E' });
    spawnParticle('text', s.x + 76, 32, { text: '♥', color: '#FB7185', life: 50 });
  };

  const handleTossBall = () => {
    const s = simRef.current;
    const stageW = stageRef.current?.clientWidth || 560;
    s.prey.active = false;
    s.ball = {
      active: true,
      x: stageW / 2,
      y: -115,
      vx: Math.random() < 0.5 ? 6.5 : -6.5,
      vy: -4.5,
      angle: 0,
    };
    if (s.state === 'sleep' || s.state === 'screen_tap') {
      s.state = 'run';
      s.stateTicks = 80;
    }
  };

  const handleReleasePrey = () => {
    const s = simRef.current;
    const stageW = stageRef.current?.clientWidth || 560;
    const nextKind: 'mouse' | 'butterfly' =
      s.prey.active && s.prey.kind === 'mouse' ? 'butterfly' : 'mouse';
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
    if (s.state === 'sleep' || s.state === 'screen_tap') {
      s.state = 'run';
      s.stateTicks = 90;
    }
  };

  const handleScreenTap = () => {
    const s = simRef.current;
    s.ball.active = false;
    s.prey.active = false;
    s.state = 'screen_tap';
    s.stateTicks = 90;
    spawnParticle('text', s.x + 66, 32, { text: 'TOC TOC!', color: '#60A5FA' });
    if (personality === 'brabo') s.scratchLife = 28;
  };

  const handlePersonalitySpecial = () => {
    const s = simRef.current;
    s.ball.active = false;
    s.prey.active = false;
    if (personality === 'brabo') {
      s.petClicks = 3;
      handlePetAction();
    } else if (personality === 'eletrico') {
      if (Math.random() < 0.55) {
        s.state = 'zoomies';
        s.stateTicks = 95;
        spawnParticle('text', s.x + 66, 32, { text: 'ZOOM! ⚡', color: '#FACC15' });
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
      spawnParticle('text', s.x + 52, 42, { text: '♥', color: '#F43F5E' });
      spawnParticle('text', s.x + 68, 30, { text: '♥', color: '#FB7185', life: 48 });
      spawnParticle('text', s.x + 84, 40, { text: '♥', color: '#F43F5E', life: 54 });
    }
  };

  const s = simRef.current;
  void renderTick;

  const resolveCurrentPose = (): string => {
    const f2 = (Math.floor(s.tick / 10) % 2) + 1;
    const f3 = (Math.floor(s.tick / 8) % 3) + 1;
    if (s.state === 'walk') return `walk${s.walkFrame + 1}`;
    if (s.state === 'run') return `run${s.runFrame + 1}`;
    if (s.state === 'zoomies') return s.tick % 10 < 5 ? `run${s.runFrame + 1}` : 'sprint';
    if (s.state === 'happy') return `happy${f3}`;
    if (s.state === 'sleep') return `sleep${f2}`;
    if (s.state === 'stretch') return `stretch${f2}`;
    if (s.state === 'screen_tap') return `screen_tap${f2}`;
    if (s.state === 'fall') return `fall${f2}`;
    if (s.state === 'scratch') return s.stateTicks > 24 ? 'scratch_prep' : 'scratch';
    if (s.state === 'hiss' || s.state === 'bite' || s.state === 'grab' || s.state === 'jump' || s.state === 'flip' || s.state === 'crouch') {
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
            Clique ou arraste {petName} no palco, ou teste os comandos abaixo antes de baixar o pacote Windows.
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
          Jogar Bolinha
        </button>
        <button
          type="button"
          onClick={handleReleasePrey}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#111318] bg-[#F8F9FA] hover:bg-[#EEF2FF] border border-[#E4E6EB] hover:border-[#2563EB]/40 rounded-lg transition-colors"
        >
          <Bug className="w-3.5 h-3.5 text-amber-500" />
          {s.prey.active && s.prey.kind === 'mouse' ? 'Soltar Borboleta' : 'Soltar Presa'}
        </button>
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
      </div>

      {/* Interactive Desktop Stage */}
      <div
        ref={stageRef}
        onPointerMove={(e) => {
          if (!s.dragging || !stageRef.current) return;
          const rect = stageRef.current.getBoundingClientRect();
          s.x = Math.max(8, Math.min(rect.width - 140, e.clientX - rect.left - s.dragOffsetX));
          s.y = Math.min(0, Math.max(-96, e.clientY - rect.bottom + 24));
        }}
        onPointerUp={() => {
          if (s.dragging) {
            s.dragging = false;
            s.state = s.y < -6 ? 'fall' : 'idle';
            s.vy = 1.2;
          }
        }}
        onPointerLeave={() => {
          if (s.dragging) {
            s.dragging = false;
            s.state = s.y < -6 ? 'fall' : 'idle';
            s.vy = 1.2;
          }
        }}
        className={`relative h-[196px] overflow-hidden select-none transition-colors ${
          darkStage ? 'bg-black' : 'bg-[#F8FAFC]'
        }`}
      >
        <span
          className={`absolute top-2.5 left-3 font-mono text-[10px] ${
            darkStage ? 'text-white/45' : 'text-[#525866]'
          }`}
        >
          Estado: {s.state} · Sprite: {currentPoseName}.png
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
            bottom: `${18 - s.y}px`,
          }}
        >
          <img
            src={currentSpriteUrl}
            alt={`${petName} (${currentPoseName})`}
            className="w-full h-full object-contain pointer-events-none"
            style={{
              imageRendering: 'pixelated',
              transform: s.facingLeft ? 'scaleX(-1)' : 'none',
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
              <line x1="16" y1="14" x2="34" y2="42" stroke="#FFE4E6" strokeWidth="2.5" strokeLinecap="round" />
              <line x1="25" y1="12" x2="43" y2="40" stroke="#FFE4E6" strokeWidth="2.5" strokeLinecap="round" />
              <line x1="34" y1="15" x2="50" y2="41" stroke="#FFE4E6" strokeWidth="2.5" strokeLinecap="round" />
            </svg>
          )}
        </div>

        {/* Interactive Ball */}
        {s.ball.active && (
          <div
            aria-label="Bolinha interativa"
            className="absolute w-7 h-7 rounded-full border-2 border-[#1E1B18] shadow-sm pointer-events-none"
            style={{
              left: `${s.ball.x}px`,
              bottom: `${18 - s.ball.y}px`,
              transform: `rotate(${s.ball.angle}deg)`,
              background:
                species === 'cachorro'
                  ? 'radial-gradient(circle at 35% 35%, #D9F99D, #84CC16)'
                  : 'radial-gradient(circle at 35% 35%, #FBCFE8, #DB2777)',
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

        {/* Particles (dust + floating reactions) */}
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
          <span>Barra de Tarefas Windows (alinhamento bottom_y)</span>
          <span>50 FPS · UpdateLayeredWindow</span>
        </div>
      </div>
    </div>
  );
}
