import { useEffect, useMemo, useRef, useState } from 'react';
import { Eye, EyeOff, Gamepad2, MousePointer2, Users, X } from 'lucide-react';
import {
  DEMO_PETS,
  getDemoPet,
  getDemoPetFrameSet,
  loadDemoPetsManifest,
  normalizeDemoPetId,
  preloadDemoPetFrames,
  resolveDemoPetIconSrc,
  resolveDemoPetSpriteSrc,
  type DemoPetId,
  type DemoPetPose,
} from '../config/demoPets';
import {
  RUN_PX_PER_FRAME,
  WALK_PX_PER_FRAME,
  createInitialSimPet,
  lerpValue,
  resolveSimPose,
  stepSimPet,
  type SimBounds,
  type SimPetState,
} from '../lib/demoPetPhysics';
import type { PersonalityId } from '../types';

interface LiveDesktopPetProps {
  selectedPetId?: DemoPetId;
  onSelectPet?: (petId: DemoPetId) => void;
  initialPersonality?: PersonalityId;
}

interface FloatingParticle {
  id: number;
  x: number;
  y: number;
  text: string;
  color: string;
}

interface ActiveToy {
  type: 'ball' | 'seeds' | 'butterfly';
  x: number;
  y: number;
  vx: number;
  vy: number;
  phase: number;
}

interface CompanionState {
  x: number;
  vx: number;
  facingLeft: boolean;
  walkDistAccum: number;
  walkFrameIdx: number;
  moving: boolean;
}

export function LiveDesktopPet({
  selectedPetId = 'mostarda',
  onSelectPet,
  initialPersonality = 'carinhoso',
}: LiveDesktopPetProps) {
  const [internalPetId, setInternalPetId] = useState<DemoPetId>(normalizeDemoPetId(selectedPetId));
  const activePetId = normalizeDemoPetId(onSelectPet ? selectedPetId : internalPetId);
  const setActivePetId = (id: DemoPetId) => {
    const norm = normalizeDemoPetId(id);
    setInternalPetId(norm);
    onSelectPet?.(norm);
  };

  const [manifest, setManifest] = useState<Record<string, string[]> | undefined>(undefined);
  const activeProfile = getDemoPet(activePetId);
  const companionId = activePetId === 'mostarda' ? 'cao' : 'mostarda';
  const companionProfile = getDemoPet(companionId);

  useEffect(() => {
    let mounted = true;
    void loadDemoPetsManifest().then((loaded) => {
      if (mounted) setManifest(loaded);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const activeFrameSet = useMemo(
    () => getDemoPetFrameSet(activePetId, manifest),
    [activePetId, manifest]
  );
  const companionFrameSet = useMemo(
    () => getDemoPetFrameSet(companionId, manifest),
    [companionId, manifest]
  );

  // Preload active & duo companion frames for zero flicker
  useEffect(() => {
    preloadDemoPetFrames(activePetId, activeFrameSet);
  }, [activePetId, activeFrameSet]);

  useEffect(() => {
    preloadDemoPetFrames(companionId, companionFrameSet);
  }, [companionId, companionFrameSet]);

  const [visible, setVisible] = useState(true);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [personality, setPersonality] = useState<PersonalityId>(initialPersonality);
  const [duoEnabled, setDuoEnabled] = useState(false);
  const [followMouse, setFollowMouse] = useState(false);

  const getViewportBounds = (): SimBounds => {
    if (typeof window === 'undefined') {
      return { minX: 24, maxX: 720, maxAirY: 140 };
    }
    const isCompact = window.innerWidth < 640;
    return {
      minX: 18,
      maxX: Math.max(96, window.innerWidth - (isCompact ? 236 : 265)),
      maxAirY: Math.min(165, Math.max(95, window.innerHeight * 0.25)),
    };
  };

  const initialSim = createInitialSimPet(activeProfile, getViewportBounds());
  const [renderPet, setRenderPet] = useState<SimPetState>(initialSim);
  const [companionRender, setCompanionRender] = useState<{
    x: number;
    facingLeft: boolean;
    pose: DemoPetPose;
  }>({
    x: 210,
    facingLeft: true,
    pose: 'idle1',
  });

  const [particles, setParticles] = useState<FloatingParticle[]>([]);
  const [toy, setToy] = useState<ActiveToy | null>(null);

  const profileRef = useRef(activeProfile);
  profileRef.current = activeProfile;
  const companionFrameSetRef = useRef(companionFrameSet);
  companionFrameSetRef.current = companionFrameSet;

  const stateRef = useRef<{
    pet: SimPetState;
    dragging: boolean;
    mouseX: number;
    toy: ActiveToy | null;
    sleepZzzAccum: number;
    companion: CompanionState;
  }>({
    pet: initialSim,
    dragging: false,
    mouseX: 420,
    toy: null,
    sleepZzzAccum: 0,
    companion: {
      x: 210,
      vx: 0,
      facingLeft: true,
      walkDistAccum: 0,
      walkFrameIdx: 0,
      moving: false,
    },
  });

  const spawnParticle = (x: number, y: number, text: string, color: string) => {
    const id = Date.now() + Math.random();
    setParticles((prev) => [...prev.slice(-6), { id, x, y, text, color }]);
    window.setTimeout(() => {
      setParticles((prev) => prev.filter((p) => p.id !== id));
    }, 1050);
  };

  useEffect(() => {
    setPersonality(initialPersonality);
  }, [initialPersonality]);

  // React immediately when user switches the active pet
  useEffect(() => {
    const profile = getDemoPet(activePetId);
    const bounds = getViewportBounds();
    const prevX = Math.max(bounds.minX, Math.min(bounds.maxX, stateRef.current.pet.x));
    const fresh = createInitialSimPet(profile, bounds);
    fresh.x = prevX;
    stateRef.current.pet = fresh;
    setRenderPet(fresh);
    spawnParticle(fresh.x + 36, fresh.y + 84, profile.defaultSpeech, '#E06D4D');
  }, [activePetId]);

  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      stateRef.current.mouseX = e.clientX;
      if (stateRef.current.dragging) {
        const nextX = Math.max(12, Math.min(window.innerWidth - 96, e.clientX - 42));
        const nextY = Math.max(
          0,
          Math.min(window.innerHeight - 140, window.innerHeight - e.clientY - 46)
        );
        stateRef.current.pet = {
          ...stateRef.current.pet,
          x: nextX,
          y: nextY,
          vx: 0,
          vy: 0,
          rotationDeg: 0,
          mode: 'grab',
        };
        setRenderPet({ ...stateRef.current.pet });
      }
    };
    const onMouseUp = () => {
      if (!stateRef.current.dragging) return;
      stateRef.current.dragging = false;
      const p = profileRef.current;
      if (stateRef.current.pet.y > 8) {
        stateRef.current.pet = {
          ...stateRef.current.pet,
          mode: 'fall',
          vy: 0,
        };
      } else {
        stateRef.current.pet = {
          ...stateRef.current.pet,
          mode: 'happy',
          modeTimer: 1.5,
          vx: 0,
          vy: 0,
        };
        spawnParticle(stateRef.current.pet.x + 34, 92, p.defaultSpeech, '#E06D4D');
      }
      setRenderPet({ ...stateRef.current.pet });
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, []);

  // True 60 FPS requestAnimationFrame loop (replaces legacy setInterval)
  useEffect(() => {
    if (!visible) return;
    let rafId = 0;
    let lastTime = performance.now();

    const loop = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const s = stateRef.current;
      const profile = profileRef.current;
      const bounds = getViewportBounds();

      const speedMult =
        personality === 'eletrico'
          ? 1.45
          : personality === 'dorminhoco'
            ? 0.72
            : profile.calm
              ? 0.8
              : 1.0;

      // Step active interactive toy (seconds-based real physics)
      if (s.toy) {
        const t = { ...s.toy };
        t.phase += dt * 4.5;
        if (t.type === 'ball' || t.type === 'seeds') {
          t.x += t.vx * dt;
          t.vy -= 560 * dt;
          t.y += t.vy * dt;
          if (t.y <= 0) {
            t.y = 0;
            if (Math.abs(t.vy) > 45) {
              t.vy = Math.abs(t.vy) * 0.62;
              t.vx *= 0.9;
            } else {
              t.vy = 0;
              t.vx *= Math.pow(0.32, dt);
              if (Math.abs(t.vx) < 6) t.vx = 0;
            }
          }
          if (t.x < 18 || t.x > window.innerWidth - 190) {
            t.vx = -t.vx * 0.84;
            t.x = Math.max(18, Math.min(window.innerWidth - 190, t.x));
          }
        } else {
          // Organic butterfly sinusoidal glide
          t.x += t.vx * dt;
          t.y = 66 + Math.sin(t.phase) * 34;
          if (t.x < 24 || t.x > window.innerWidth - 190) {
            t.vx = -t.vx;
          }
        }
        s.toy = t;
        setToy(t);
      }

      if (!s.dragging) {
        if (s.toy) {
          // Smooth chase of active floating toy
          const toySim = {
            x: s.toy.x,
            y: s.toy.y,
            vx: s.toy.vx,
            vy: s.toy.vy,
            rotation: 0,
            bounces: 0,
          };
          const res = stepSimPet(s.pet, profile, toySim, dt, bounds, Math.random, speedMult);
          s.pet = res.pet;
          if (res.batchedHit && s.toy) {
            s.toy = {
              ...s.toy,
              vx: (s.pet.facingLeft ? -1 : 1) * (155 + Math.random() * 95),
              vy: s.toy.type === 'butterfly' ? 0 : 240,
            };
            spawnParticle(
              s.pet.x + 32,
              s.pet.y + 88,
              profile.locomotion === 'flyer' ? '♪' : '♥',
              '#E06D4D'
            );
          }
        } else if (followMouse) {
          const dx = s.mouseX - (s.pet.x + 40);
          const nextPet = { ...s.pet, animTime: s.pet.animTime + dt };
          const prevX = nextPet.x;
          const prevY = nextPet.y;
          const damp = 1 - Math.exp(-8 * dt);

          if (Math.abs(dx) > 28) {
            nextPet.facingLeft = dx < 0;
            const fast = Math.abs(dx) > 190;
            const targetSpd = (fast ? profile.runSpeed : profile.walkSpeed) * speedMult;
            nextPet.vx = lerpValue(nextPet.vx, Math.sign(dx) * targetSpd, damp);
            nextPet.x = Math.max(bounds.minX, Math.min(bounds.maxX, nextPet.x + nextPet.vx * dt));
            nextPet.mode = profile.locomotion === 'flyer' ? 'fly' : fast ? 'run' : 'walk';
            if (profile.locomotion === 'flyer') {
              const targetY = 58 + Math.sin(nextPet.animTime * 4.5) * 16;
              nextPet.vy = lerpValue(nextPet.vy, (targetY - nextPet.y) * 3.5, damp);
              nextPet.y = Math.max(12, Math.min(bounds.maxAirY, nextPet.y + nextPet.vy * dt));
              nextPet.rotationDeg = lerpValue(
                nextPet.rotationDeg,
                Math.max(-18, Math.min(18, -nextPet.vy * 0.14)),
                damp
              );
            } else {
              nextPet.y = 0;
              nextPet.vy = 0;
              nextPet.rotationDeg = 0;
            }
          } else {
            nextPet.vx = lerpValue(nextPet.vx, 0, damp);
            nextPet.mode = 'happy';
            nextPet.rotationDeg = lerpValue(nextPet.rotationDeg, 0, damp);
          }

          const movedX = Math.abs(nextPet.x - prevX);
          const moved2D = Math.hypot(movedX, Math.abs(nextPet.y - prevY));
          if (nextPet.mode === 'fly') {
            nextPet.runDistAccum += moved2D + dt * 230;
            while (nextPet.runDistAccum >= RUN_PX_PER_FRAME) {
              nextPet.runDistAccum -= RUN_PX_PER_FRAME;
              nextPet.runFrameIdx = (nextPet.runFrameIdx + 1) % 8;
            }
          } else if (nextPet.mode === 'run') {
            nextPet.runDistAccum += movedX;
            while (nextPet.runDistAccum >= RUN_PX_PER_FRAME) {
              nextPet.runDistAccum -= RUN_PX_PER_FRAME;
              nextPet.runFrameIdx = (nextPet.runFrameIdx + 1) % 8;
            }
          } else if (nextPet.mode === 'walk') {
            nextPet.walkDistAccum += movedX;
            while (nextPet.walkDistAccum >= WALK_PX_PER_FRAME) {
              nextPet.walkDistAccum -= WALK_PX_PER_FRAME;
              nextPet.walkFrameIdx = (nextPet.walkFrameIdx + 1) % 8;
            }
          }
          s.pet = nextPet;
        } else {
          // Autonomous 60 FPS species physics
          const res = stepSimPet(s.pet, profile, null, dt, bounds, Math.random, speedMult);
          s.pet = res.pet;
          if (personality === 'dorminhoco' && s.pet.mode === 'idle' && s.pet.modeTimer < 0.2) {
            s.pet.mode = 'sleep';
            s.pet.modeTimer = 6.5;
          }
        }

        if (s.pet.mode === 'sleep') {
          s.sleepZzzAccum += dt;
          if (s.sleepZzzAccum >= 1.65) {
            s.sleepZzzAccum = 0;
            spawnParticle(s.pet.x + 48, 84, 'Zzz', '#5A4636');
          }
        } else {
          s.sleepZzzAccum = 0;
        }
      }

      // Duo companion smooth follow with distance-synced 4-paw walk
      if (duoEnabled) {
        const c = s.companion;
        const dist = s.pet.x - c.x;
        const damp = 1 - Math.exp(-7 * dt);
        const prevC = c.x;
        if (Math.abs(dist) > 84) {
          c.facingLeft = dist < 0;
          c.vx = lerpValue(c.vx, Math.sign(dist) * 74, damp);
          c.x += c.vx * dt;
          c.moving = true;
        } else {
          c.vx = lerpValue(c.vx, 0, damp);
          c.x += c.vx * dt;
          c.moving = Math.abs(c.vx) > 8;
        }
        const movedC = Math.abs(c.x - prevC);
        if (c.moving) {
          c.walkDistAccum += movedC;
          while (c.walkDistAccum >= WALK_PX_PER_FRAME) {
            c.walkDistAccum -= WALK_PX_PER_FRAME;
            c.walkFrameIdx = (c.walkFrameIdx + 1) % 8;
          }
        }
        const cWalkSeq = companionFrameSetRef.current.walk;
        const cPose: DemoPetPose = c.moving
          ? cWalkSeq[c.walkFrameIdx % cWalkSeq.length]
          : companionFrameSetRef.current.idle[0] || 'idle1';
        setCompanionRender({ x: c.x, facingLeft: c.facingLeft, pose: cPose });
      }

      setRenderPet({ ...s.pet });
      rafId = window.requestAnimationFrame(loop);
    };

    rafId = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(rafId);
  }, [visible, personality, followMouse, duoEnabled]);

  const handlePetClick = () => {
    const s = stateRef.current;
    const p = profileRef.current;
    s.pet = {
      ...s.pet,
      mode: 'happy',
      modeTimer: 1.8,
      vx: 0,
      vy: 0,
    };
    setRenderPet({ ...s.pet });
    spawnParticle(s.pet.x + 28, s.pet.y + 92, p.defaultSpeech, '#E06D4D');
    spawnParticle(s.pet.x + 54, s.pet.y + 104, p.locomotion === 'flyer' ? '♪' : '♥', '#EF4444');
  };

  const handlePetDoubleClick = () => {
    const s = stateRef.current;
    if (profileRef.current.locomotion === 'flyer') {
      s.pet = {
        ...s.pet,
        mode: 'fly',
        targetY: 96,
        modeTimer: 4.5,
      };
      spawnParticle(s.pet.x + 36, s.pet.y + 96, '♪', '#E06D4D');
    } else {
      s.pet = {
        ...s.pet,
        vy: 240,
        mode: profileRef.current.locomotion === 'hopper' ? 'hop' : 'run',
        modeTimer: 2.2,
      };
      spawnParticle(s.pet.x + 36, s.pet.y + 96, '★', '#E06D4D');
    }
    setRenderPet({ ...s.pet });
  };

  const spawnInteractiveToy = (type: 'ball' | 'seeds' | 'butterfly') => {
    const startX = Math.max(60, Math.min(window.innerWidth - 220, stateRef.current.pet.x + 160));
    const next: ActiveToy =
      type === 'ball'
        ? { type: 'ball', x: startX, y: 110, vx: -135, vy: 85, phase: 0 }
        : type === 'seeds'
          ? { type: 'seeds', x: startX, y: 84, vx: -95, vy: 65, phase: 0 }
          : { type: 'butterfly', x: startX, y: 74, vx: 82, vy: 0, phase: 0 };
    stateRef.current.toy = next;
    setToy(next);
  };

  const clearToy = () => {
    stateRef.current.toy = null;
    setToy(null);
  };

  const activePose = resolveSimPose(activeProfile.locomotion, renderPet, activeFrameSet);
  const activeSpriteSrc = resolveDemoPetSpriteSrc(activePetId, activePose, activeFrameSet);
  const companionSpriteSrc = resolveDemoPetSpriteSrc(
    companionId,
    companionRender.pose,
    companionFrameSet
  );
  const isAerial = activeProfile.locomotion === 'flyer' && renderPet.y > 4;
  const activeSpriteTransform = [
    renderPet.facingLeft ? 'scaleX(-1)' : '',
    isAerial && Math.abs(renderPet.rotationDeg) > 0.25
      ? `rotate(${renderPet.rotationDeg.toFixed(1)}deg)`
      : '',
  ]
    .filter(Boolean)
    .join(' ');

  if (!visible) {
    return (
      <div className="fixed bottom-4 right-4 z-40">
        <button
          type="button"
          onClick={() => setVisible(true)}
          aria-label="Mostrar pet interativo na página"
          className="flex items-center gap-2 px-3.5 py-2 text-xs font-semibold bg-[#FFFDF9] border border-[#E5D7C0] text-[#2A211C] rounded-xl shadow-[0_6px_20px_rgba(42,33,28,0.10)] hover:border-[#E06D4D] transition-colors whitespace-nowrap cursor-pointer"
        >
          <Eye className="w-3.5 h-3.5 text-[#E06D4D]" />
          Mostrar {activeProfile.petName}
        </button>
      </div>
    );
  }

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 h-0">
      {/* Floating Particles */}
      {particles.map((p) => (
        <span
          key={p.id}
          style={{
            transform: `translate3d(${p.x}px, ${-(p.y + 12)}px, 0)`,
            color: p.color,
          }}
          className="pointer-events-none absolute bottom-0 left-0 font-display text-xs font-extrabold select-none drop-shadow-[0_1px_1px_rgba(255,255,255,0.9)] animate-cozy-float"
        >
          {p.text}
        </span>
      ))}

      {/* Active Toy */}
      {toy && (
        <div
          style={{
            transform: `translate3d(${toy.x}px, ${-toy.y}px, 0)`,
          }}
          className="pointer-events-none absolute bottom-2 left-0"
        >
          {toy.type === 'ball' ? (
            <div className="w-6 h-6 rounded-full bg-[#E06D4D] border-2 border-[#7C2D12] shadow-sm" />
          ) : toy.type === 'seeds' ? (
            <div className="w-6 h-6 rounded-full bg-[#F59E0B] border-2 border-[#78350F] shadow-sm" />
          ) : (
            <span className="text-lg leading-none select-none" aria-hidden="true">
              🦋
            </span>
          )}
        </div>
      )}

      {/* Duo Companion (Second 16-bit HD Pet) */}
      {duoEnabled && (
        <div
          style={{
            transform: `translate3d(${companionRender.x}px, 0px, 0)`,
          }}
          className="pointer-events-none absolute bottom-0 left-0"
        >
          <img
            src={companionSpriteSrc}
            alt={`${companionProfile.petName} acompanhando no modo dupla`}
            draggable={false}
            style={{
              transform: companionRender.facingLeft ? 'scaleX(-1)' : undefined,
            }}
            className="pixel-art w-[78px] h-[78px] object-contain object-bottom block drop-shadow-[0_2px_4px_rgba(42,33,28,0.18)]"
          />
        </div>
      )}

      {/* Primary Interactive Floating Pet (Synced 60 FPS 16-bit HD) */}
      <button
        type="button"
        data-testid="live-desktop-pet"
        data-pet-id={activePetId}
        data-pet-pose={activePose}
        aria-label={`Interagir com ${activeProfile.petName} (${activeProfile.speciesLabel}): clique para carinho, duplo clique para pular/voar ou arraste`}
        onClick={handlePetClick}
        onDoubleClick={handlePetDoubleClick}
        onMouseDown={() => {
          stateRef.current.dragging = true;
          stateRef.current.pet = { ...stateRef.current.pet, mode: 'grab' };
        }}
        style={{
          transform: `translate3d(${renderPet.x}px, ${-renderPet.y}px, 0)`,
        }}
        className="pointer-events-auto absolute bottom-0 left-0 cursor-grab active:cursor-grabbing bg-transparent border-0 p-0 focus-visible:outline-2 focus-visible:outline-[#E06D4D] rounded-lg"
        title={`Clique: carinho · Duplo clique: ${activeProfile.locomotion === 'flyer' ? 'voar' : 'pular'} · Arraste e solte`}
      >
        <img
          src={activeSpriteSrc}
          alt={`${activeProfile.petName} (${activeProfile.speciesLabel}) andando na tela`}
          draggable={false}
          style={{
            transform: activeSpriteTransform || undefined,
          }}
          className={`pixel-art w-[68px] h-[68px] sm:w-[82px] sm:h-[82px] object-contain block drop-shadow-[0_2px_4px_rgba(42,33,28,0.18)] ${
            isAerial ? 'object-center' : 'object-bottom'
          }`}
        />
      </button>

      {/* Cozy Floating Interactive Controls Dock */}
      <div className="pointer-events-auto fixed bottom-4 right-4 flex flex-col items-end gap-2">
        {controlsOpen && (
          <div className="w-80 bg-[#FFFDF9] border border-[#E5D7C0] rounded-2xl shadow-[0_14px_34px_rgba(42,33,28,0.14)] p-4 text-left">
            <div className="flex items-center justify-between mb-3 pb-2.5 border-b border-[#ECE2D0]">
              <div className="flex items-center gap-2">
                <img
                  src={resolveDemoPetIconSrc(activePetId, manifest)}
                  alt=""
                  aria-hidden="true"
                  className="pixel-art w-6 h-6 object-contain object-bottom"
                />
                <span className="text-xs font-bold text-[#2A211C]">
                  {activeProfile.petName} ({activeProfile.speciesLabel})
                </span>
              </div>
              <button
                type="button"
                onClick={() => setVisible(false)}
                className="text-xs text-[#7A6655] hover:text-[#2A211C] flex items-center gap-1 cursor-pointer"
              >
                <EyeOff className="w-3.5 h-3.5" />
                Ocultar
              </button>
            </div>

            <div className="space-y-3">
              {/* Quick Reference Pet Switcher */}
              <div>
                <p className="text-[11px] font-semibold text-[#7A6655] mb-1.5">
                  Trocar bichinho
                </p>
                <div className="grid grid-cols-4 gap-1">
                  {DEMO_PETS.map((pet) => {
                    const active = pet.id === activePetId;
                    return (
                      <button
                        key={pet.id}
                        type="button"
                        onClick={() => setActivePetId(pet.id)}
                        title={`${pet.petName} (${pet.speciesLabel})`}
                        aria-label={`Trocar pet flutuante para ${pet.petName} (${pet.speciesLabel})`}
                        className={`flex flex-col items-center p-1.5 rounded-xl border transition-all cursor-pointer ${
                          active
                            ? 'bg-[#F8E7CF] border-[#E06D4D]'
                            : 'bg-[#FAF5EB] border-transparent hover:border-[#E2D3BC]'
                        }`}
                      >
                        <img
                          src={resolveDemoPetIconSrc(pet.id, manifest)}
                          alt=""
                          aria-hidden="true"
                          className="pixel-art w-6 h-6 object-contain object-bottom"
                        />
                        <span className="text-[9px] font-semibold text-[#5A4636] truncate w-full text-center mt-0.5">
                          {pet.petName}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Personality */}
              <div>
                <p className="text-[11px] font-semibold text-[#7A6655] mb-1.5">
                  Personalidade
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {(['carinhoso', 'eletrico', 'dorminhoco', 'brabo'] as PersonalityId[]).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPersonality(p)}
                      className={`px-2.5 py-1.5 text-xs rounded-xl text-left transition-colors cursor-pointer ${
                        personality === p
                          ? 'bg-[#2A211C] text-[#FFFDF9] font-semibold'
                          : 'bg-[#FAF5EB] text-[#63564D] hover:bg-[#F3E8D4]'
                      }`}
                    >
                      {p === 'carinhoso'
                        ? 'Carinhoso'
                        : p === 'eletrico'
                          ? 'Brincalhão'
                          : p === 'dorminhoco'
                            ? 'Dorminhoco'
                            : 'Marrento'}
                    </button>
                  ))}
                </div>
              </div>

              {/* Toys */}
              <div>
                <p className="text-[11px] font-semibold text-[#7A6655] mb-1.5">Brinquedos</p>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => spawnInteractiveToy('ball')}
                    className="px-2.5 py-1 text-xs font-medium rounded-xl bg-[#FAF5EB] border border-[#ECE2D0] hover:border-[#E06D4D] text-[#2A211C] cursor-pointer"
                  >
                    Bolinha
                  </button>
                  <button
                    type="button"
                    onClick={() => spawnInteractiveToy('seeds')}
                    className="px-2.5 py-1 text-xs font-medium rounded-xl bg-[#FAF5EB] border border-[#ECE2D0] hover:border-[#E06D4D] text-[#2A211C] cursor-pointer"
                  >
                    Petisco
                  </button>
                  <button
                    type="button"
                    onClick={() => spawnInteractiveToy('butterfly')}
                    className="px-2.5 py-1 text-xs font-medium rounded-xl bg-[#FAF5EB] border border-[#ECE2D0] hover:border-[#E06D4D] text-[#2A211C] cursor-pointer"
                  >
                    Borboleta
                  </button>
                  {toy && (
                    <button
                      type="button"
                      onClick={clearToy}
                      className="px-2.5 py-1 text-xs font-medium rounded-xl bg-[#FEE2E2] text-[#B91C1C] hover:bg-[#FECACA] cursor-pointer"
                    >
                      Guardar
                    </button>
                  )}
                </div>
              </div>

              {/* Toggles */}
              <div className="flex items-center gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => setFollowMouse((v) => !v)}
                  className={`flex-1 flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-semibold rounded-xl transition-colors cursor-pointer ${
                    followMouse
                      ? 'bg-[#E06D4D] text-white'
                      : 'bg-[#FAF5EB] text-[#5A4636] hover:bg-[#F3E8D4]'
                  }`}
                >
                  <MousePointer2 className="w-3.5 h-3.5" />
                  Seguir mouse
                </button>
                <button
                  type="button"
                  onClick={() => setDuoEnabled((v) => !v)}
                  className={`flex-1 flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-semibold rounded-xl transition-colors cursor-pointer ${
                    duoEnabled
                      ? 'bg-[#E06D4D] text-white'
                      : 'bg-[#FAF5EB] text-[#5A4636] hover:bg-[#F3E8D4]'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  Modo Dupla
                </button>
              </div>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={() => setControlsOpen((v) => !v)}
          aria-expanded={controlsOpen}
          className="flex items-center gap-2 px-4 py-2.5 text-xs font-semibold bg-[#FFFDF9] border border-[#E5D7C0] text-[#2A211C] rounded-xl shadow-[0_6px_20px_rgba(42,33,28,0.10)] hover:border-[#E06D4D] transition-all whitespace-nowrap cursor-pointer"
        >
          {controlsOpen ? (
            <X className="w-3.5 h-3.5 text-[#5A4636]" />
          ) : (
            <Gamepad2 className="w-4 h-4 text-[#5A4636]" />
          )}
          {controlsOpen ? 'Fechar controles' : 'Brincar com o Pet'}
        </button>
      </div>
    </div>
  );
}
