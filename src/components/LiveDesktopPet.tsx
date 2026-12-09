import { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, Gamepad2, MousePointer2, Users, X } from 'lucide-react';
import {
  DEMO_PETS,
  getDemoPet,
  type DemoPetId,
  type DemoPetPose,
} from '../data/demoPets';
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

export function LiveDesktopPet({
  selectedPetId = 'gato',
  onSelectPet,
  initialPersonality = 'carinhoso',
}: LiveDesktopPetProps) {
  const [internalPetId, setInternalPetId] = useState<DemoPetId>(selectedPetId);
  const activePetId = onSelectPet ? selectedPetId : internalPetId;
  const setActivePetId = (id: DemoPetId) => {
    setInternalPetId(id);
    onSelectPet?.(id);
  };

  const activeProfile = getDemoPet(activePetId);
  const companionProfile = getDemoPet(activePetId === 'gato' ? 'cao' : 'gato');

  const [visible, setVisible] = useState(true);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [personality, setPersonality] = useState<PersonalityId>(initialPersonality);
  const [duoEnabled, setDuoEnabled] = useState(false);
  const [followMouse, setFollowMouse] = useState(false);

  const [petX, setPetX] = useState(() =>
    typeof window !== 'undefined' && window.innerWidth < 640 ? 24 : 84
  );
  const [petY, setPetY] = useState(0);
  const [facingLeft, setFacingLeft] = useState(false);
  const [activePose, setActivePose] = useState<DemoPetPose>('walk1');

  const [pet2X, setPet2X] = useState(140);
  const [pet2FacingLeft, setPet2FacingLeft] = useState(true);
  const [pet2Pose, setPet2Pose] = useState<DemoPetPose>('idle1');

  const [particles, setParticles] = useState<FloatingParticle[]>([]);
  const [toy, setToy] = useState<ActiveToy | null>(null);

  const profileRef = useRef(activeProfile);
  profileRef.current = activeProfile;

  const stateRef = useRef({
    x: typeof window !== 'undefined' && window.innerWidth < 640 ? 24 : 84,
    y: 0,
    vy: 0,
    facingLeft: false,
    dragging: false,
    mode: 'walk' as
      | 'walk'
      | 'run'
      | 'fly'
      | 'idle'
      | 'sleep'
      | 'happy'
      | 'jump'
      | 'fall'
      | 'grab',
    modeTicks: 90,
    tick: 0,
    mouseX: 420,
    flyTargetY: 74,
    hopCooldown: 0,
    x2: 230,
    facingLeft2: true,
    toy: null as ActiveToy | null,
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

  // React immediately when user switches the active pet (from Hero or from Controls menu)
  useEffect(() => {
    const s = stateRef.current;
    const p = getDemoPet(activePetId);
    s.y = p.locomotion === 'flyer' ? 54 : 0;
    s.vy = 0;
    s.mode = p.locomotion === 'flyer' ? 'fly' : 'walk';
    s.modeTicks = 95;
    s.hopCooldown = 0;
    setPetY(s.y);
    spawnParticle(s.x + 36, s.y + 84, p.defaultSpeech, '#E06D4D');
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
        stateRef.current.x = nextX;
        stateRef.current.y = nextY;
        setPetX(nextX);
        setPetY(nextY);
      }
    };
    const onMouseUp = () => {
      if (!stateRef.current.dragging) return;
      stateRef.current.dragging = false;
      const p = profileRef.current;
      if (stateRef.current.y > 8) {
        stateRef.current.mode = 'fall';
        stateRef.current.vy = 0;
      } else {
        stateRef.current.mode = 'happy';
        stateRef.current.modeTicks = 36;
        spawnParticle(stateRef.current.x + 34, 92, p.defaultSpeech, '#E06D4D');
      }
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, []);

  useEffect(() => {
    if (!visible) return;
    const interval = window.setInterval(() => {
      const s = stateRef.current;
      const profile = profileRef.current;
      s.tick += 1;
      const isCompact = window.innerWidth < 640;
      const maxX = Math.max(48, window.innerWidth - (isCompact ? 248 : 265));

      // Toy physics
      if (s.toy) {
        const t = { ...s.toy };
        t.phase += 1;
        if (t.type === 'ball' || t.type === 'seeds') {
          t.x += t.vx;
          t.vy -= 0.45;
          t.y += t.vy;
          if (t.y <= 0) {
            t.y = 0;
            t.vy = Math.abs(t.vy) * 0.6;
            t.vx *= 0.95;
            if (Math.abs(t.vy) < 0.7) t.vy = 0;
          }
          if (t.x < 18 || t.x > window.innerWidth - 180) {
            t.vx = -t.vx * 0.85;
            t.x = Math.max(18, Math.min(window.innerWidth - 180, t.x));
          }
        } else {
          t.x += t.vx;
          t.y = 56 + Math.sin(t.phase * 0.14) * 32;
          if (t.x < 24 || t.x > window.innerWidth - 180) {
            t.vx = -t.vx;
          }
        }
        s.toy = t;
        setToy(t);
      }

      if (!s.dragging) {
        const speedMult =
          personality === 'eletrico'
            ? 1.45
            : personality === 'dorminhoco'
              ? 0.72
              : profile.calm
                ? 0.78
                : 1.0;

        if (s.mode === 'fall') {
          if (profile.locomotion === 'flyer') {
            s.y = Math.max(0, s.y - 2.3);
            s.x += s.facingLeft ? -1.1 : 1.1;
            if (s.y <= 0) {
              s.y = 0;
              s.mode = 'happy';
              s.modeTicks = 30;
            }
          } else {
            s.vy -= 0.75;
            s.y += s.vy;
            if (s.y <= 0) {
              s.y = 0;
              s.vy = 0;
              s.mode = 'walk';
              s.modeTicks = 50;
            }
          }
        } else if (s.toy) {
          const dx = s.toy.x - (s.x + 36);
          s.facingLeft = dx < 0;
          if (profile.locomotion === 'flyer') {
            s.mode = 'fly';
            const dy = s.toy.y - s.y;
            if (Math.hypot(dx, dy) > 26) {
              s.x += Math.sign(dx) * 3.4 * speedMult;
              s.y = Math.max(6, Math.min(130, s.y + Math.sign(dy) * 2.4));
            } else {
              s.toy.vx = (s.facingLeft ? -1 : 1) * (4.6 + Math.random() * 3.2);
              s.toy.vy = 6.2;
              spawnParticle(s.x + 32, s.y + 88, '♪', '#E06D4D');
            }
          } else if (Math.abs(dx) > 26) {
            s.x += Math.sign(dx) * 3.2 * speedMult;
            s.mode = 'run';
            if (profile.locomotion === 'hopper' && s.y === 0) {
              s.vy = 7.4;
            }
          } else {
            s.toy.vx = (s.facingLeft ? -1 : 1) * (5 + Math.random() * 3.5);
            s.toy.vy = 6.5;
            spawnParticle(s.x + 32, s.y + 88, '♥', '#E06D4D');
          }
        } else if (followMouse) {
          const dx = s.mouseX - (s.x + 40);
          if (Math.abs(dx) > 28) {
            s.facingLeft = dx < 0;
            const fast = Math.abs(dx) > 180;
            s.x += Math.sign(dx) * (fast ? 3.5 : 2.0) * speedMult;
            s.mode = profile.locomotion === 'flyer' ? 'fly' : fast ? 'run' : 'walk';
            if (profile.locomotion === 'flyer') {
              s.y += (52 - s.y) * 0.06;
            }
          } else {
            s.mode = 'happy';
          }
        } else {
          // Autonomous species-authentic locomotion
          if (profile.locomotion === 'hopper' && (s.y > 0 || s.vy > 0)) {
            s.vy -= 0.72;
            s.y += s.vy;
            s.x += (s.facingLeft ? -2.6 : 2.6) * speedMult;
            if (s.y <= 0) {
              s.y = 0;
              s.vy = 0;
              s.hopCooldown = 14;
            }
          } else if (s.modeTicks > 0) {
            s.modeTicks -= 1;
            if (profile.locomotion === 'flyer' && s.mode === 'fly') {
              s.x += (s.facingLeft ? -2.2 : 2.2) * speedMult;
              s.y += (s.flyTargetY - s.y) * 0.05 + Math.sin(s.tick * 0.2) * 1.1;
              s.y = Math.max(14, Math.min(125, s.y));
            } else if (profile.locomotion === 'hopper' && (s.mode === 'walk' || s.mode === 'run')) {
              if (s.hopCooldown > 0) {
                s.hopCooldown -= 1;
              } else {
                s.vy = 7.2;
              }
            } else if (s.mode === 'walk') {
              if (s.y > 0) s.y = Math.max(0, s.y - 3);
              s.x += (s.facingLeft ? -1.45 : 1.45) * speedMult;
            } else if (s.mode === 'run') {
              if (s.y > 0) s.y = Math.max(0, s.y - 3);
              s.x += (s.facingLeft ? -2.85 : 2.85) * speedMult;
            } else if (s.mode === 'sleep') {
              if (s.y > 0) s.y = Math.max(0, s.y - 2.5);
              if (s.tick % 42 === 0) {
                spawnParticle(s.x + 48, 84, 'Zzz', '#5A4636');
              }
            }
          } else {
            const r = Math.random();
            if (personality === 'dorminhoco' && r < 0.45) {
              s.mode = 'sleep';
              s.modeTicks = 120;
            } else if (profile.locomotion === 'flyer' && r < 0.62) {
              s.mode = 'fly';
              s.flyTargetY = 34 + Math.random() * 82;
              s.facingLeft = Math.random() < 0.5;
              s.modeTicks = 85 + Math.floor(Math.random() * 70);
            } else if (r < 0.58) {
              s.mode = 'walk';
              s.facingLeft = Math.random() < 0.5;
              s.modeTicks = 80 + Math.floor(Math.random() * 80);
            } else if (r < 0.78) {
              s.mode = 'idle';
              s.modeTicks = 55;
            } else {
              s.mode = 'sleep';
              s.modeTicks = 95;
            }
          }
        }

        // Apply bunny/jump vertical physics when running after toy
        if (profile.locomotion !== 'flyer' && (s.y > 0 || s.vy > 0) && s.mode !== 'fall') {
          s.vy -= 0.72;
          s.y += s.vy;
          if (s.y <= 0) {
            s.y = 0;
            s.vy = 0;
          }
        }

        if (s.x < 12) {
          s.x = 12;
          s.facingLeft = false;
        }
        if (s.x > maxX) {
          s.x = maxX;
          s.facingLeft = true;
        }
      }

      // Duo companion follow
      if (duoEnabled) {
        const dist = s.x - s.x2;
        if (Math.abs(dist) > 78) {
          s.facingLeft2 = dist < 0;
          s.x2 += Math.sign(dist) * 1.9;
          setPet2Pose(Math.floor(s.tick / 7) % 2 === 0 ? 'walk1' : 'walk2');
        } else {
          setPet2Pose('idle1');
        }
        setPet2X(s.x2);
        setPet2FacingLeft(s.facingLeft2);
      }

      // Choose crisp 16-bit pose frame
      let pose: DemoPetPose = 'idle1';
      if (s.mode === 'sleep') {
        pose = 'sleep1';
      } else if (s.mode === 'happy') {
        pose = 'happy1';
      } else if (profile.locomotion === 'flyer' && (s.mode === 'fly' || s.mode === 'fall' || s.y > 10)) {
        pose = Math.floor(s.tick / 4) % 2 === 0 ? 'run1' : 'happy1';
      } else if (s.mode === 'run' || s.mode === 'grab' || s.y > 8) {
        pose = Math.floor(s.tick / 4) % 2 === 0 ? 'run1' : 'walk2';
      } else if (s.mode === 'walk') {
        pose = Math.floor(s.tick / 7) % 2 === 0 ? 'walk1' : 'walk2';
      }

      setPetX(s.x);
      setPetY(s.y);
      setFacingLeft(s.facingLeft);
      setActivePose(pose);
    }, 34);

    return () => window.clearInterval(interval);
  }, [visible, personality, followMouse, duoEnabled]);

  const handlePetClick = () => {
    const s = stateRef.current;
    const p = profileRef.current;
    s.mode = 'happy';
    s.modeTicks = 42;
    spawnParticle(s.x + 28, s.y + 92, p.defaultSpeech, '#E06D4D');
    spawnParticle(s.x + 54, s.y + 104, p.locomotion === 'flyer' ? '♪' : '♥', '#EF4444');
  };

  const handlePetDoubleClick = () => {
    const s = stateRef.current;
    if (profileRef.current.locomotion === 'flyer') {
      s.mode = 'fly';
      s.flyTargetY = 96;
      s.modeTicks = 90;
      spawnParticle(s.x + 36, s.y + 96, '♪', '#E06D4D');
    } else {
      s.vy = 9.5;
      s.mode = 'jump';
      spawnParticle(s.x + 36, s.y + 96, '★', '#E06D4D');
    }
  };

  const spawnInteractiveToy = (type: 'ball' | 'seeds' | 'butterfly') => {
    const startX = Math.max(60, Math.min(window.innerWidth - 220, stateRef.current.x + 160));
    const next: ActiveToy =
      type === 'ball'
        ? { type: 'ball', x: startX, y: 96, vx: -4.0, vy: 2, phase: 0 }
        : type === 'seeds'
          ? { type: 'seeds', x: startX, y: 74, vx: -2.6, vy: 1.5, phase: 0 }
          : { type: 'butterfly', x: startX, y: 64, vx: 2.2, vy: 0, phase: 0 };
    stateRef.current.toy = next;
    setToy(next);
  };

  const clearToy = () => {
    stateRef.current.toy = null;
    setToy(null);
  };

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
            transform: `translate3d(${pet2X}px, 0px, 0)`,
          }}
          className="pointer-events-none absolute bottom-0 left-0"
        >
          <img
            src={companionProfile.sprites[pet2Pose]}
            alt={`${companionProfile.petName} acompanhando no modo dupla`}
            draggable={false}
            style={{
              transform: pet2FacingLeft ? 'scaleX(-1)' : undefined,
            }}
            className="pixel-art w-[78px] h-[78px] object-contain block drop-shadow-[0_2px_4px_rgba(42,33,28,0.18)]"
          />
        </div>
      )}

      {/* Primary Interactive Floating Pet (Synced 16-bit HD PNG) */}
      <button
        type="button"
        data-testid="live-desktop-pet"
        data-pet-id={activePetId}
        aria-label={`Interagir com ${activeProfile.petName} (${activeProfile.speciesLabel}): clique para carinho, duplo clique para pular/voar ou arraste`}
        onClick={handlePetClick}
        onDoubleClick={handlePetDoubleClick}
        onMouseDown={() => {
          stateRef.current.dragging = true;
          stateRef.current.mode = 'grab';
        }}
        style={{
          transform: `translate3d(${petX}px, ${-petY}px, 0)`,
        }}
        className="pointer-events-auto absolute bottom-0 left-0 cursor-grab active:cursor-grabbing bg-transparent border-0 p-0 focus-visible:outline-2 focus-visible:outline-[#E06D4D] rounded-lg"
        title={`Clique: carinho · Duplo clique: ${activeProfile.locomotion === 'flyer' ? 'voar' : 'pular'} · Arraste e solte`}
      >
        <img
          src={activeProfile.sprites[activePose]}
          alt={`${activeProfile.petName} (${activeProfile.speciesLabel}) andando na tela`}
          draggable={false}
          style={{
            transform: facingLeft ? 'scaleX(-1)' : undefined,
          }}
          className="pixel-art w-[68px] h-[68px] sm:w-[82px] sm:h-[82px] object-contain block drop-shadow-[0_2px_4px_rgba(42,33,28,0.18)]"
        />
      </button>

      {/* Cozy Floating Interactive Controls Dock */}
      <div className="pointer-events-auto fixed bottom-4 right-4 flex flex-col items-end gap-2">
        {controlsOpen && (
          <div className="w-76 bg-[#FFFDF9] border border-[#E5D7C0] rounded-2xl shadow-[0_14px_34px_rgba(42,33,28,0.14)] p-4 text-left">
            <div className="flex items-center justify-between mb-3 pb-2.5 border-b border-[#ECE2D0]">
              <div className="flex items-center gap-2">
                <img
                  src={activeProfile.iconSrc}
                  alt=""
                  aria-hidden="true"
                  className="pixel-art w-6 h-6 object-contain"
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
              {/* Quick 5-Pet Switcher */}
              <div>
                <p className="text-[11px] font-semibold text-[#7A6655] mb-1.5">
                  Trocar bichinho
                </p>
                <div className="grid grid-cols-5 gap-1">
                  {DEMO_PETS.map((pet) => {
                    const active = pet.id === activePetId;
                    return (
                      <button
                        key={pet.id}
                        type="button"
                        onClick={() => setActivePetId(pet.id)}
                        title={`${pet.speciesLabel} (${pet.petName})`}
                        aria-label={`Trocar pet flutuante para ${pet.speciesLabel} ${pet.petName}`}
                        className={`flex flex-col items-center p-1.5 rounded-xl border transition-all cursor-pointer ${
                          active
                            ? 'bg-[#F8E7CF] border-[#E06D4D]'
                            : 'bg-[#FAF5EB] border-transparent hover:border-[#E2D3BC]'
                        }`}
                      >
                        <img
                          src={pet.iconSrc}
                          alt=""
                          aria-hidden="true"
                          className="pixel-art w-6 h-6 object-contain"
                        />
                        <span className="text-[9px] font-semibold text-[#5A4636] truncate w-full text-center mt-0.5">
                          {pet.speciesLabel}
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
