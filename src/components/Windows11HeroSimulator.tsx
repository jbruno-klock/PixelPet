import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Hand, Moon, Play, Sparkles, Sun, Volume2, Wifi } from 'lucide-react';
import {
  DEMO_PETS,
  WIN11_BLOOM_WALLPAPER_URL,
  getDemoPet,
  getDemoPetFrameSet,
  loadDemoPetsManifest,
  normalizeDemoPetId,
  preloadDemoPetFrames,
  resolveDemoPetIconSrc,
  resolveDemoPetSpriteSrc,
  type DemoPetId,
  type DemoToyKind,
} from '../config/demoPets';
import {
  createInitialSimPet,
  resolveSimPose,
  stepSimPet,
  type SimBounds,
  type SimPetState,
  type SimToyState,
} from '../lib/demoPetPhysics';

interface Windows11HeroSimulatorProps {
  selectedPetId: DemoPetId;
  onSelectPet: (petId: DemoPetId) => void;
}

interface SimParticle {
  id: number;
  x: number;
  y: number;
  text: string;
  color: string;
}

function ToySprite({ kind, rotation }: { kind: DemoToyKind; rotation: number }) {
  if (kind === 'tennis') {
    return (
      <div
        style={{ transform: `rotate(${rotation}deg)` }}
        className="w-7 h-7 rounded-full bg-[#C7EA46] border-2 border-[#365314] shadow-sm relative overflow-hidden"
      >
        <div className="absolute -left-2 top-1 w-5 h-5 rounded-full border-2 border-white/90" />
        <div className="absolute -right-2 top-1 w-5 h-5 rounded-full border-2 border-white/90" />
      </div>
    );
  }
  if (kind === 'seeds') {
    return (
      <div
        style={{ transform: `rotate(${rotation * 0.4}deg)` }}
        className="w-7 h-6 flex items-center justify-center"
      >
        <svg viewBox="0 0 28 24" className="w-7 h-6 drop-shadow-xs">
          <ellipse cx="9" cy="14" rx="5" ry="3.2" fill="#F59E0B" stroke="#451A03" strokeWidth="1.6" transform="rotate(-25 9 14)" />
          <ellipse cx="18" cy="14" rx="5" ry="3.2" fill="#FBBF24" stroke="#451A03" strokeWidth="1.6" transform="rotate(20 18 14)" />
          <ellipse cx="14" cy="9" rx="4.5" ry="3" fill="#FDE68A" stroke="#451A03" strokeWidth="1.6" />
        </svg>
      </div>
    );
  }
  if (kind === 'flower') {
    return (
      <div
        style={{ transform: `rotate(${rotation * 0.5}deg)` }}
        className="w-7 h-7 flex items-center justify-center"
      >
        <svg viewBox="0 0 28 28" className="w-7 h-7 drop-shadow-xs">
          <circle cx="14" cy="7" r="4.2" fill="#F472B6" stroke="#831843" strokeWidth="1.4" />
          <circle cx="21" cy="14" r="4.2" fill="#F472B6" stroke="#831843" strokeWidth="1.4" />
          <circle cx="14" cy="21" r="4.2" fill="#F472B6" stroke="#831843" strokeWidth="1.4" />
          <circle cx="7" cy="14" r="4.2" fill="#F472B6" stroke="#831843" strokeWidth="1.4" />
          <circle cx="14" cy="14" r="4" fill="#FACC15" stroke="#854D0E" strokeWidth="1.4" />
        </svg>
      </div>
    );
  }
  if (kind === 'tangerine') {
    return (
      <div
        style={{ transform: `rotate(${rotation * 0.6}deg)` }}
        className="w-7 h-7 rounded-full bg-[#F97316] border-2 border-[#7C2D12] shadow-sm relative flex items-center justify-center"
      >
        <span className="absolute -top-1.5 right-1.5 w-2.5 h-1.5 rounded-full bg-[#22C55E] border border-[#14532D] rotate-12" />
        <span className="w-2 h-1.5 rounded-full bg-[#FDBA74]/80 -translate-x-1 -translate-y-1" />
      </div>
    );
  }
  const yarnBg = kind === 'yarn_mint' ? 'bg-[#34D399] border-[#065F46]' : 'bg-[#EA580C] border-[#7C2D12]';
  const yarnLine = kind === 'yarn_mint' ? 'border-[#A7F3D0]/85' : 'border-[#FDBA74]/85';
  return (
    <div
      style={{ transform: `rotate(${rotation}deg)` }}
      className={`w-7 h-7 rounded-full ${yarnBg} border-2 shadow-sm relative overflow-hidden`}
    >
      <div className={`absolute inset-0.5 rounded-full border-t-2 ${yarnLine} rotate-12`} />
      <div className={`absolute inset-1 rounded-full border-b-2 ${yarnLine} -rotate-24`} />
      <div className={`absolute left-1 top-2 w-5 h-3 rounded-full border-t-2 ${yarnLine} rotate-45`} />
    </div>
  );
}

export function Windows11HeroSimulator({
  selectedPetId,
  onSelectPet,
}: Windows11HeroSimulatorProps) {
  const canonicalPetId = normalizeDemoPetId(selectedPetId);
  const petProfile = getDemoPet(canonicalPetId);

  const [manifest, setManifest] = useState<Record<string, string[]> | undefined>(undefined);
  const [darkDesktop, setDarkDesktop] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const petProfileRef = useRef(petProfile);
  petProfileRef.current = petProfile;

  // Auto-detect all PNG frames in public/demo-pets/<petId>/ once (zero 404 probes)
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
    () => getDemoPetFrameSet(canonicalPetId, manifest),
    [canonicalPetId, manifest]
  );

  // Preload every frame of the active pet so switching walk1..8 / run1..8 has ZERO flicker
  useEffect(() => {
    preloadDemoPetFrames(canonicalPetId, activeFrameSet);
  }, [canonicalPetId, activeFrameSet]);

  const getBounds = (): SimBounds => {
    const w = stageRef.current?.clientWidth || 500;
    const h = stageRef.current?.clientHeight || 280;
    return {
      minX: 54,
      maxX: Math.max(140, w - 76),
      maxAirY: Math.max(105, h - 135),
    };
  };

  const simRef = useRef<{
    pet: SimPetState;
    toy: SimToyState | null;
    dragging: boolean;
    dragOffsetX: number;
    dragOffsetY: number;
    movedDuringDrag: boolean;
  }>({
    pet: createInitialSimPet(petProfile, { minX: 54, maxX: 430, maxAirY: 165 }),
    toy: null,
    dragging: false,
    dragOffsetX: 0,
    dragOffsetY: 0,
    movedDuringDrag: false,
  });

  const [renderPet, setRenderPet] = useState<SimPetState>(simRef.current.pet);
  const [renderToy, setRenderToy] = useState<SimToyState | null>(null);
  const [speechText, setSpeechText] = useState<string | null>(petProfile.defaultSpeech);
  const [particles, setParticles] = useState<SimParticle[]>([]);

  const speechTimeoutRef = useRef<number | null>(null);

  const showSpeech = (text: string, durationMs = 2400) => {
    setSpeechText(text);
    if (speechTimeoutRef.current) window.clearTimeout(speechTimeoutRef.current);
    speechTimeoutRef.current = window.setTimeout(() => {
      setSpeechText(null);
    }, durationMs);
  };

  const spawnParticle = (x: number, y: number, text: string, color: string) => {
    const id = Date.now() + Math.random();
    setParticles((prev) => [...prev.slice(-6), { id, x, y, text, color }]);
    window.setTimeout(() => {
      setParticles((prev) => prev.filter((p) => p.id !== id));
    }, 1150);
  };

  // Reset simulator smoothly whenever user switches the selected animal
  useEffect(() => {
    const profile = getDemoPet(canonicalPetId);
    const bounds = getBounds();
    const fresh = createInitialSimPet(profile, bounds);
    simRef.current.pet = fresh;
    simRef.current.toy = null;
    simRef.current.dragging = false;
    setRenderPet(fresh);
    setRenderToy(null);
    showSpeech(profile.defaultSpeech, 2600);
    spawnParticle(fresh.x, fresh.y + 84, '♥', '#E06D4D');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canonicalPetId]);

  // True 60 FPS requestAnimationFrame loop with real clamped deltaTime
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let sleepZzzAccum = 0;

    const loop = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const bounds = getBounds();
      const s = simRef.current;

      if (!s.dragging) {
        const res = stepSimPet(s.pet, petProfileRef.current, s.toy, dt, bounds);
        s.pet = res.pet;
        s.toy = res.toy;

        if (res.batchedHit) {
          spawnParticle(
            s.pet.x + (s.pet.facingLeft ? -12 : 12),
            s.pet.y + 82,
            petProfileRef.current.locomotion === 'flyer' ? '♪' : '★',
            '#E06D4D'
          );
        }

        if (s.pet.mode === 'sleep') {
          sleepZzzAccum += dt;
          if (sleepZzzAccum >= 1.55) {
            sleepZzzAccum = 0;
            spawnParticle(s.pet.x + 22, s.pet.y + 66, 'Zzz', '#3B82F6');
          }
        } else {
          sleepZzzAccum = 0;
        }

        setRenderPet({ ...s.pet });
        setRenderToy(s.toy ? { ...s.toy } : null);
      }

      rafId = window.requestAnimationFrame(loop);
    };

    rafId = window.requestAnimationFrame(loop);
    return () => {
      window.cancelAnimationFrame(rafId);
      if (speechTimeoutRef.current) window.clearTimeout(speechTimeoutRef.current);
    };
  }, []);

  // Pointer drag & drop handlers inside the Windows 11 desktop
  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!simRef.current.dragging || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const bounds = getBounds();
    const rawX = e.clientX - rect.left - simRef.current.dragOffsetX;
    const rawY = rect.bottom - 38 - e.clientY - simRef.current.dragOffsetY;
    const nextX = Math.max(bounds.minX, Math.min(bounds.maxX, rawX));
    const nextY = Math.max(0, Math.min(bounds.maxAirY + 24, rawY));

    if (
      Math.abs(nextX - simRef.current.pet.x) > 3 ||
      Math.abs(nextY - simRef.current.pet.y) > 3
    ) {
      simRef.current.movedDuringDrag = true;
    }

    simRef.current.pet = {
      ...simRef.current.pet,
      x: nextX,
      y: nextY,
      vx: 0,
      vy: 0,
      rotationDeg: 0,
      mode: 'grab',
    };
    setRenderPet({ ...simRef.current.pet });
  };

  const handleStagePointerUp = () => {
    if (!simRef.current.dragging) return;
    simRef.current.dragging = false;
    const p = simRef.current.pet;

    if (!simRef.current.movedDuringDrag) {
      triggerPetting();
      return;
    }

    if (p.y > 10) {
      simRef.current.pet = {
        ...p,
        mode: 'fall',
        vy: 0,
      };
      if (petProfile.locomotion === 'flyer') {
        showSpeech('Planando! ♪', 1800);
      }
    } else {
      triggerPetting();
    }
  };

  // Interactive simulator action buttons
  const triggerWalkOrFly = () => {
    const profile = petProfileRef.current;
    const bounds = getBounds();
    simRef.current.toy = null;
    setRenderToy(null);
    const nextMode =
      profile.locomotion === 'flyer'
        ? 'fly'
        : profile.locomotion === 'hopper'
          ? 'hop'
          : 'walk';
    simRef.current.pet = {
      ...simRef.current.pet,
      mode: nextMode,
      modeTimer: 5.5,
      targetX: bounds.minX + Math.random() * Math.max(40, bounds.maxX - bounds.minX),
      targetY: profile.locomotion === 'flyer' ? 56 + Math.random() * Math.max(30, bounds.maxAirY - 56) : 0,
      hopCooldown: 0,
    };
    setRenderPet({ ...simRef.current.pet });
    showSpeech(
      profile.locomotion === 'flyer' ? 'Voando! ♪' : profile.defaultSpeech,
      1900
    );
  };

  const triggerSleep = () => {
    simRef.current.toy = null;
    setRenderToy(null);
    simRef.current.pet = {
      ...simRef.current.pet,
      mode: 'sleep',
      modeTimer: 12,
      vx: 0,
      vy: 0,
    };
    setRenderPet({ ...simRef.current.pet });
    showSpeech(petProfileRef.current.sleepSpeech, 2600);
    spawnParticle(simRef.current.pet.x + 16, simRef.current.pet.y + 68, 'Zzz', '#2563EB');
  };

  const triggerPetting = () => {
    const profile = petProfileRef.current;
    simRef.current.pet = {
      ...simRef.current.pet,
      mode: 'happy',
      modeTimer: 2.6,
      vx: 0,
      vy: 0,
    };
    setRenderPet({ ...simRef.current.pet });
    const line =
      profile.pettingLines[Math.floor(Math.random() * profile.pettingLines.length)] ||
      profile.defaultSpeech;
    showSpeech(line, 2200);
    spawnParticle(simRef.current.pet.x - 10, simRef.current.pet.y + 88, '♥', '#EF4444');
    spawnParticle(simRef.current.pet.x + 18, simRef.current.pet.y + 102, profile.locomotion === 'flyer' ? '♪' : '♥', '#E06D4D');
  };

  const triggerThrowBall = () => {
    const bounds = getBounds();
    const petX = simRef.current.pet.x;
    const spawnOnRight = petX < (bounds.minX + bounds.maxX) / 2;
    const newToy: SimToyState = {
      x: spawnOnRight ? Math.min(bounds.maxX - 10, petX + 150) : Math.max(bounds.minX + 10, petX - 150),
      y: 125,
      vx: spawnOnRight ? -115 : 115,
      vy: 145,
      rotation: 0,
      bounces: 0,
    };
    simRef.current.toy = newToy;
    if (simRef.current.pet.mode === 'sleep') {
      simRef.current.pet = {
        ...simRef.current.pet,
        mode: 'chase',
        modeTimer: 6,
      };
    }
    setRenderToy(newToy);
    showSpeech(
      petProfileRef.current.locomotion === 'flyer'
        ? petProfileRef.current.toyKind === 'flower'
          ? 'Florzinha! ♪'
          : 'Sementinhas! ♪'
        : petProfileRef.current.defaultSpeech,
      1900
    );
  };

  const activePose = resolveSimPose(petProfile.locomotion, renderPet, activeFrameSet);
  const spriteSrc = resolveDemoPetSpriteSrc(canonicalPetId, activePose, activeFrameSet);
  const isAerial = petProfile.locomotion === 'flyer' && renderPet.y > 4;
  const spriteTransform = [
    renderPet.facingLeft ? 'scaleX(-1)' : '',
    isAerial && Math.abs(renderPet.rotationDeg) > 0.25
      ? `rotate(${renderPet.rotationDeg.toFixed(1)}deg)`
      : '',
  ]
    .filter(Boolean)
    .join(' ');

  const isWalkingOrFlying =
    renderPet.mode === 'walk' ||
    renderPet.mode === 'run' ||
    renderPet.mode === 'fly' ||
    renderPet.mode === 'hop';

  return (
    <div className="flex flex-col">
      {/* Selector Title */}
      <p className="text-center font-display text-sm sm:text-base font-bold text-[#2A211C] mb-3">
        Experimente trocar o animal na tela! <span aria-hidden="true">👇</span>
      </p>

      {/* Reference Pets Selector Grid (Mostarda, Lily, Cão, Joaninha, Abelha + espécies extras) */}
      <div
        role="tablist"
        aria-label="Escolher animal para testar no simulador"
        className="bg-[#F4E8D4] border border-[#E7D8BE] rounded-2xl p-1.5 grid grid-cols-4 gap-1 mb-4 shadow-[0_2px_10px_rgba(90,70,54,0.06)]"
      >
        {DEMO_PETS.map((pet) => {
          const active = pet.id === canonicalPetId;
          const iconUrl = resolveDemoPetIconSrc(pet.id, manifest);
          return (
            <button
              key={pet.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onSelectPet(pet.id)}
              className={`flex items-center justify-center sm:justify-start gap-1.5 px-2 py-1.5 rounded-xl text-left transition-all cursor-pointer ${
                active
                  ? 'bg-[#FFFDF9] border border-[#E06D4D]/75 text-[#2A211C] shadow-[0_2px_8px_rgba(90,70,54,0.10)]'
                  : 'border border-transparent text-[#5A4636] hover:bg-[#FFFDF9]/65'
              }`}
            >
              <img
                src={iconUrl}
                alt=""
                aria-hidden="true"
                className="pixel-art w-7 h-7 object-contain object-bottom shrink-0"
              />
              <span className="leading-tight min-w-0">
                <span className="block text-[11px] font-bold truncate">
                  {pet.petName}
                </span>
                <span className="hidden sm:block text-[10px] text-[#7A6655] truncate">
                  {pet.speciesLabel === pet.petName
                    ? pet.selectorSubtitle.replace(/[()]/g, '')
                    : pet.speciesLabel}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {/* Realistic Laptop Screen Frame */}
      <div className="relative">
        <div className="rounded-[22px] bg-[#2D3139] p-[9px] shadow-[0_18px_40px_rgba(42,33,28,0.16)] border border-[#474D59]">
          <div
            ref={stageRef}
            data-testid="win11-hero-simulator"
            data-active-pet={canonicalPetId}
            data-pet-mode={renderPet.mode}
            data-pet-pose={activePose}
            onPointerMove={handleStagePointerMove}
            onPointerUp={handleStagePointerUp}
            onPointerLeave={handleStagePointerUp}
            className={`relative aspect-[16/10] w-full rounded-[14px] overflow-hidden select-none transition-colors duration-300 ${
              darkDesktop ? 'bg-[#0D1117]' : 'bg-[#C7E0FB]'
            }`}
          >
            {/* Windows 11 Bloom Wallpaper (Light or Dark Theme Preview) */}
            <img
              src={WIN11_BLOOM_WALLPAPER_URL}
              alt="Papel de parede Windows 11 do simulador interativo"
              draggable={false}
              className={`absolute inset-0 w-full h-full object-cover pointer-events-none transition-all duration-300 ${
                darkDesktop ? 'brightness-[0.34] saturate-125 contrast-110' : ''
              }`}
            />

            {/* Top-Left Light/Dark Theme Switcher to inspect clean sprite cutout */}
            <button
              type="button"
              onClick={() => setDarkDesktop((v) => !v)}
              aria-label={darkDesktop ? 'Mudar simulador para tema claro' : 'Mudar simulador para tema escuro'}
              className={`absolute top-3 left-3 z-20 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-semibold border backdrop-blur-md transition-all cursor-pointer shadow-xs whitespace-nowrap ${
                darkDesktop
                  ? 'bg-[#161B22]/85 border-white/15 text-[#F8FAFC] hover:bg-[#1E2530]'
                  : 'bg-[#FFFDF9]/90 border-white/80 text-[#2A211C] hover:bg-[#FFFDF9]'
              }`}
            >
              {darkDesktop ? (
                <>
                  <Sun className="w-3.5 h-3.5 text-[#FACC15]" />
                  Tema Claro
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5 text-[#475569]" />
                  Tema Escuro
                </>
              )}
            </button>

            {/* Floating Interactive Controls (Top-Right inside Screen) */}
            <div className="absolute top-3 right-3 z-20 flex flex-col gap-1.5">
              <button
                type="button"
                onClick={triggerWalkOrFly}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border backdrop-blur-md transition-all cursor-pointer shadow-xs whitespace-nowrap ${
                  isWalkingOrFlying && !renderToy
                    ? 'bg-[#FFFDF9] border-[#E06D4D] text-[#2A211C]'
                    : 'bg-[#FFFDF9]/92 border-white/80 text-[#2A211C] hover:bg-[#FFFDF9]'
                }`}
              >
                <Play className="w-3.5 h-3.5 text-[#3B82F6] fill-[#3B82F6]" />
                {petProfile.primaryActionLabel}
              </button>

              <button
                type="button"
                onClick={triggerSleep}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border backdrop-blur-md transition-all cursor-pointer shadow-xs whitespace-nowrap ${
                  renderPet.mode === 'sleep'
                    ? 'bg-[#FFFDF9] border-[#E06D4D] text-[#2A211C]'
                    : 'bg-[#FFFDF9]/92 border-white/80 text-[#2A211C] hover:bg-[#FFFDF9]'
                }`}
              >
                <Moon className="w-3.5 h-3.5 text-[#6366F1]" />
                Dormir
              </button>

              <button
                type="button"
                onClick={triggerPetting}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border backdrop-blur-md transition-all cursor-pointer shadow-xs whitespace-nowrap ${
                  renderPet.mode === 'happy'
                    ? 'bg-[#FFFDF9] border-[#E06D4D] text-[#2A211C]'
                    : 'bg-[#FFFDF9]/92 border-white/80 text-[#2A211C] hover:bg-[#FFFDF9]'
                }`}
              >
                <Hand className="w-3.5 h-3.5 text-[#E06D4D]" />
                Fazer Carinho
              </button>

              <button
                type="button"
                onClick={triggerThrowBall}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border backdrop-blur-md transition-all cursor-pointer shadow-xs whitespace-nowrap ${
                  renderToy
                    ? 'bg-[#E06D4D] border-[#CC5B3C] text-white'
                    : 'bg-[#FFFDF9]/92 border-white/80 text-[#2A211C] hover:bg-[#FFFDF9]'
                }`}
              >
                <Sparkles className={`w-3.5 h-3.5 ${renderToy ? 'text-white' : 'text-[#84CC16]'}`} />
                {petProfile.toyLabel}
              </button>
            </div>

            {/* Floating Particles (Hearts, Notes, Zzz) */}
            {particles.map((p) => (
              <span
                key={p.id}
                style={{
                  left: `${p.x}px`,
                  bottom: `${38 + p.y}px`,
                  color: p.color,
                }}
                className="pointer-events-none absolute z-20 -translate-x-1/2 font-display text-base font-extrabold drop-shadow-[0_1px_2px_rgba(255,255,255,0.9)] animate-cozy-float"
              >
                {p.text}
              </span>
            ))}

            {/* Bouncing Physics Toy */}
            {renderToy && (
              <div
                style={{
                  left: `${renderToy.x}px`,
                  bottom: `${39 + renderToy.y}px`,
                }}
                className="pointer-events-none absolute z-10 -translate-x-1/2"
              >
                <ToySprite kind={petProfile.toyKind} rotation={renderToy.rotation} />
              </div>
            )}

            {/* Animated Interactive 16-bit HD Pixel Pet */}
            <button
              type="button"
              aria-label={`Fazer carinho ou arrastar ${petProfile.petName} (${petProfile.speciesLabel}) no simulador`}
              onPointerDown={(e) => {
                e.stopPropagation();
                if (!stageRef.current) return;
                const rect = stageRef.current.getBoundingClientRect();
                simRef.current.dragging = true;
                simRef.current.movedDuringDrag = false;
                simRef.current.dragOffsetX = e.clientX - rect.left - simRef.current.pet.x;
                simRef.current.dragOffsetY = rect.bottom - 38 - e.clientY - simRef.current.pet.y;
                (e.currentTarget as HTMLButtonElement).setPointerCapture(e.pointerId);
              }}
              style={{
                left: `${renderPet.x}px`,
                bottom: `${38 + renderPet.y}px`,
              }}
              className="absolute z-10 -translate-x-1/2 bg-transparent border-0 p-0 cursor-grab active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-[#E06D4D] rounded-lg"
            >
              {/* Speech Bubble */}
              {speechText && (
                <span className="pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 bg-[#FFFDF9] text-[#2A211C] border-2 border-[#2A211C] rounded-xl px-2.5 py-0.5 text-xs font-display font-bold whitespace-nowrap shadow-xs">
                  {speechText}
                </span>
              )}

              {/* Subtle Ground Contact Shadow (scales down softly as flyers climb) */}
              <span
                style={{
                  transform: `translate(-50%, ${Math.round(renderPet.y)}px) scale(${Math.max(0.38, 1 - renderPet.y / 210)})`,
                  opacity: Math.max(0.12, 0.32 - renderPet.y / 320),
                }}
                className="pointer-events-none absolute bottom-0 left-1/2 w-16 h-2 rounded-full bg-[#0F172A] blur-[2px]"
              />

              <img
                src={spriteSrc}
                alt={`${petProfile.petName} (${petProfile.speciesLabel}) em pixel art 16-bit HD`}
                draggable={false}
                style={{
                  transform: spriteTransform || undefined,
                }}
                className={`pixel-art w-[112px] h-[112px] sm:w-[126px] sm:h-[126px] object-contain block drop-shadow-[0_2px_4px_rgba(15,23,42,0.18)] ${
                  isAerial ? 'object-center' : 'object-bottom'
                }`}
              />
            </button>

            {/* Realistic Translucent Windows 11 Taskbar (Light or Dark) */}
            <div
              className={`absolute inset-x-0 bottom-0 h-[38px] backdrop-blur-md border-t px-3 flex items-center justify-between z-20 transition-colors duration-300 ${
                darkDesktop
                  ? 'bg-[#1A1F29]/90 border-white/12 text-[#E2E8F0]'
                  : 'bg-[#E8F0FA]/88 border-white/75 text-[#334155]'
              }`}
            >
              <div className="w-16 hidden sm:block" />

              {/* Centered Win11 Icons */}
              <div className="flex items-center gap-3 mx-auto">
                <span className="grid grid-cols-2 gap-[1.5px] w-4 h-4 p-0.5" aria-hidden="true">
                  <span className="bg-[#0078D4] rounded-[1px]" />
                  <span className="bg-[#00A4EF] rounded-[1px]" />
                  <span className="bg-[#0078D4] rounded-[1px]" />
                  <span className="bg-[#00A4EF] rounded-[1px]" />
                </span>
                <span
                  aria-hidden="true"
                  className={`w-4 h-4 rounded-full border-2 relative ${
                    darkDesktop ? 'border-[#CBD5E1]' : 'border-[#475569]'
                  }`}
                >
                  <span
                    className={`absolute -right-1 -bottom-1 w-1.5 h-0.5 rotate-45 rounded-full ${
                      darkDesktop ? 'bg-[#CBD5E1]' : 'bg-[#475569]'
                    }`}
                  />
                </span>
                <span
                  aria-hidden="true"
                  className="w-4 h-3.5 rounded-[3px] bg-[#F59E0B] border border-[#D97706] relative"
                >
                  <span className="absolute -top-1 left-0.5 w-2 h-1 rounded-t-[2px] bg-[#FBBF24]" />
                </span>
                <span
                  aria-hidden="true"
                  className="w-4 h-4 rounded-full bg-gradient-to-br from-[#38BDF8] via-[#2563EB] to-[#22C55E]"
                />
              </div>

              {/* System Tray */}
              <div className="flex items-center gap-2 text-[10px] font-medium tabular-nums">
                <Wifi className="w-3 h-3" />
                <Volume2 className="w-3 h-3" />
                <div className="leading-none text-right">
                  <div className="font-semibold">14:30</div>
                  <div
                    className={`text-[8px] hidden sm:block ${
                      darkDesktop ? 'text-[#94A3B8]' : 'text-[#64748B]'
                    }`}
                  >
                    12/09/2025
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Sleek Metallic Laptop Base Lip */}
        <div className="mx-auto w-[96%] h-2.5 bg-gradient-to-b from-[#9CA3AF] via-[#D1D5DB] to-[#6B7280] rounded-b-xl shadow-md" />
      </div>

      {/* Caption */}
      <p className="text-center text-xs sm:text-sm text-[#63564D] mt-3">
        Troque o pet ou alterne entre tema claro e escuro para ver a caminhada completa e o voo em 60 FPS!
      </p>
    </div>
  );
}
