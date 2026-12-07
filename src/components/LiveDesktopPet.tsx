import { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, Hand, MousePointer2, Sparkles, Users } from 'lucide-react';
import { PixelSpriteCanvas } from './PixelSpriteCanvas';
import { RealSpriteCutout } from './RealSpriteCutout';
import type { PersonalityId } from '../types';

interface LiveDesktopPetProps {
  initialPersonality?: PersonalityId;
  petName?: string;
}

interface FloatingParticle {
  id: number;
  x: number;
  y: number;
  text: string;
  color: string;
}

interface ActiveToy {
  type: 'ball' | 'mouse' | 'butterfly';
  x: number;
  y: number;
  vx: number;
  vy: number;
  phase: number;
}

export function LiveDesktopPet({
  initialPersonality = 'carinhoso',
  petName = 'Mostarda',
}: LiveDesktopPetProps) {
  const [visible, setVisible] = useState(true);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [personality, setPersonality] = useState<PersonalityId>(initialPersonality);
  const [duoEnabled, setDuoEnabled] = useState(false);
  const [followMouse, setFollowMouse] = useState(false);

  const [petX, setPetX] = useState(140);
  const [petY, setPetY] = useState(0);
  const [facingLeft, setFacingLeft] = useState(false);
  const [bobY, setBobY] = useState(0);
  const [tiltDeg, setTiltDeg] = useState(0);

  const [pet2X, setPet2X] = useState(290);
  const [pet2FacingLeft, setPet2FacingLeft] = useState(true);
  const [pet2BobY, setPet2BobY] = useState(0);

  const [particles, setParticles] = useState<FloatingParticle[]>([]);
  const [toy, setToy] = useState<ActiveToy | null>(null);

  const stateRef = useRef({
    x: 140,
    y: 0,
    vy: 0,
    facingLeft: false,
    dragging: false,
    mode: 'walk' as 'walk' | 'run' | 'sprint' | 'idle' | 'sleep' | 'happy' | 'hiss' | 'jump' | 'fall' | 'grab',
    modeTicks: 90,
    tick: 0,
    mouseX: 400,
    x2: 300,
    facingLeft2: true,
    toy: null as ActiveToy | null,
  });

  const spawnParticle = (x: number, y: number, text: string, color: string) => {
    const id = Date.now() + Math.random();
    setParticles((prev) => [...prev.slice(-6), { id, x, y, text, color }]);
    window.setTimeout(() => {
      setParticles((prev) => prev.filter((p) => p.id !== id));
    }, 950);
  };

  useEffect(() => {
    setPersonality(initialPersonality);
  }, [initialPersonality]);

  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      stateRef.current.mouseX = e.clientX;
      if (stateRef.current.dragging) {
        const nextX = Math.max(16, Math.min(window.innerWidth - 96, e.clientX - 36));
        const nextY = Math.max(0, Math.min(window.innerHeight - 140, window.innerHeight - e.clientY - 48));
        stateRef.current.x = nextX;
        stateRef.current.y = nextY;
        setPetX(nextX);
        setPetY(nextY);
      }
    };
    const onMouseUp = () => {
      if (!stateRef.current.dragging) return;
      stateRef.current.dragging = false;
      if (stateRef.current.y > 8) {
        stateRef.current.mode = 'fall';
        stateRef.current.vy = 0;
      } else if (personality === 'brabo') {
        stateRef.current.mode = 'hiss';
        stateRef.current.modeTicks = 36;
        spawnParticle(stateRef.current.x + 28, 96, 'NHAC!', '#DC2626');
      } else {
        stateRef.current.mode = 'happy';
        stateRef.current.modeTicks = 34;
        spawnParticle(stateRef.current.x + 28, 96, '♥', '#DC2626');
      }
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [personality]);

  useEffect(() => {
    if (!visible) return;
    const interval = window.setInterval(() => {
      const s = stateRef.current;
      s.tick += 1;
      const maxX = Math.max(220, window.innerWidth - 96);

      // Toy physics
      if (s.toy) {
        const t = { ...s.toy };
        t.phase += 1;
        if (t.type === 'ball') {
          t.x += t.vx;
          t.vy -= 0.45;
          t.y += t.vy;
          if (t.y <= 0) {
            t.y = 0;
            t.vy = Math.abs(t.vy) * 0.62;
            t.vx *= 0.96;
            if (Math.abs(t.vy) < 0.7) t.vy = 0;
          }
          if (t.x < 18 || t.x > window.innerWidth - 52) {
            t.vx = -t.vx * 0.85;
            t.x = Math.max(18, Math.min(window.innerWidth - 52, t.x));
          }
        } else if (t.type === 'mouse') {
          t.x += t.vx;
          if (t.x < 24 || t.x > window.innerWidth - 56) {
            t.vx = -t.vx;
          }
        } else {
          t.x += t.vx;
          t.y = 48 + Math.sin(t.phase * 0.14) * 28;
          if (t.x < 24 || t.x > window.innerWidth - 56) {
            t.vx = -t.vx;
          }
        }
        s.toy = t;
        setToy(t);
      }

      if (!s.dragging) {
        const speedMult =
          personality === 'eletrico'
            ? 1.55
            : personality === 'dorminhoco'
              ? 0.7
              : personality === 'brabo'
                ? 1.1
                : 1.0;

        if (s.y > 0 || s.vy > 0) {
          s.vy -= 0.75;
          s.y += s.vy;
          if (s.y <= 0) {
            s.y = 0;
            s.vy = 0;
            if (s.mode === 'fall' && personality === 'brabo') {
              s.mode = 'hiss';
              s.modeTicks = 32;
              spawnParticle(s.x + 26, 94, 'SLASH!', '#DC2626');
            } else {
              s.mode = 'walk';
              s.modeTicks = 60;
            }
          } else {
            s.mode = s.vy > 0 ? 'jump' : 'fall';
          }
        } else if (s.toy) {
          const dx = s.toy.x - (s.x + 34);
          if (Math.abs(dx) > 26) {
            s.facingLeft = dx < 0;
            s.x += Math.sign(dx) * 3.5 * speedMult;
            s.mode = 'run';
          } else {
            if (s.toy.type === 'ball') {
              s.toy.vx = (s.facingLeft ? -1 : 1) * (5 + Math.random() * 4);
              s.toy.vy = 6.5;
              spawnParticle(s.x + 28, 86, '★', '#2563EB');
            } else if (s.toy.type === 'butterfly' && s.y === 0) {
              s.vy = 9.5;
              s.mode = 'jump';
            } else {
              s.toy.vx = (s.facingLeft ? -1 : 1) * 4.2;
            }
          }
        } else if (followMouse) {
          const dx = s.mouseX - (s.x + 34);
          if (Math.abs(dx) > 24) {
            s.facingLeft = dx < 0;
            const fast = Math.abs(dx) > 180;
            s.x += Math.sign(dx) * (fast ? 3.8 : 2.1) * speedMult;
            s.mode = fast ? 'run' : 'walk';
          } else {
            s.mode = personality === 'brabo' ? 'hiss' : 'happy';
          }
        } else {
          if (s.modeTicks > 0) {
            s.modeTicks -= 1;
            if (s.mode === 'walk') {
              s.x += (s.facingLeft ? -1.5 : 1.5) * speedMult;
            } else if (s.mode === 'run' || s.mode === 'sprint') {
              s.x += (s.facingLeft ? -3.3 : 3.3) * speedMult;
              if (s.mode === 'sprint' && s.tick % 14 === 0) {
                spawnParticle(s.x + 28, 88, '⚡', '#D97706');
              }
            } else if (s.mode === 'sleep' && s.tick % 36 === 0) {
              spawnParticle(s.x + 42, 86, 'Zzz', '#525866');
            }
          } else {
            const r = Math.random();
            if (personality === 'dorminhoco' && r < 0.48) {
              s.mode = 'sleep';
              s.modeTicks = 130;
            } else if (personality === 'eletrico' && r < 0.42) {
              s.mode = 'sprint';
              s.modeTicks = 75;
              s.facingLeft = Math.random() < 0.5;
            } else if (r < 0.52) {
              s.mode = 'walk';
              s.modeTicks = 85 + Math.floor(Math.random() * 80);
              s.facingLeft = Math.random() < 0.5;
            } else if (r < 0.72) {
              s.mode = 'idle';
              s.modeTicks = 55;
            } else if (r < 0.88) {
              s.mode = 'run';
              s.modeTicks = 60;
              s.facingLeft = Math.random() < 0.5;
            } else {
              s.mode = 'sleep';
              s.modeTicks = 95;
            }
          }
        }

        if (s.x < 14) {
          s.x = 14;
          s.facingLeft = false;
        }
        if (s.x > maxX) {
          s.x = maxX;
          s.facingLeft = true;
        }
      }

      if (duoEnabled) {
        const dist = s.x - s.x2;
        if (Math.abs(dist) > 74) {
          s.facingLeft2 = dist < 0;
          s.x2 += Math.sign(dist) * 2.0;
          setPet2BobY(Math.abs(Math.sin(s.tick * 0.35)) * 4);
        } else {
          setPet2BobY(0);
        }
        setPet2X(s.x2);
        setPet2FacingLeft(s.facingLeft2);
      }

      // Expressive motion cues preserving the authentic high-detail pixel sprite
      let nextBob = 0;
      let nextTilt = 0;
      if (s.mode === 'walk') {
        nextBob = Math.abs(Math.sin(s.tick * 0.32)) * 3.5;
        nextTilt = Math.sin(s.tick * 0.32) * 3;
      } else if (s.mode === 'run' || s.mode === 'sprint') {
        nextBob = Math.abs(Math.sin(s.tick * 0.55)) * 6;
        nextTilt = (s.facingLeft ? -1 : 1) * 5;
      } else if (s.mode === 'happy') {
        nextBob = Math.abs(Math.sin(s.tick * 0.5)) * 7;
      } else if (s.mode === 'hiss') {
        nextTilt = Math.sin(s.tick * 1.4) * 6;
      } else if (s.mode === 'grab') {
        nextTilt = Math.sin(s.tick * 0.4) * 8;
      }

      setPetX(s.x);
      setPetY(s.y);
      setFacingLeft(s.facingLeft);
      setBobY(nextBob);
      setTiltDeg(nextTilt);
    }, 34);

    return () => window.clearInterval(interval);
  }, [visible, personality, followMouse, duoEnabled]);

  const handlePetClick = () => {
    const s = stateRef.current;
    if (personality === 'brabo') {
      s.mode = 'hiss';
      s.modeTicks = 34;
      spawnParticle(s.x + 28, s.y + 98, 'NHAC!', '#DC2626');
    } else {
      s.mode = 'happy';
      s.modeTicks = 42;
      spawnParticle(s.x + 24, s.y + 98, '♥', '#DC2626');
      spawnParticle(s.x + 44, s.y + 110, '♥', '#2563EB');
    }
  };

  const handlePetDoubleClick = () => {
    const s = stateRef.current;
    s.vy = 10.5;
    s.mode = 'jump';
    spawnParticle(s.x + 30, s.y + 100, personality === 'eletrico' ? '⚡' : '★', '#2563EB');
  };

  const spawnInteractiveToy = (type: 'ball' | 'mouse' | 'butterfly') => {
    const startX = Math.max(60, Math.min(window.innerWidth - 120, stateRef.current.x + 180));
    const next: ActiveToy =
      type === 'ball'
        ? { type: 'ball', x: startX, y: 110, vx: -4.2, vy: 2, phase: 0 }
        : type === 'mouse'
          ? { type: 'mouse', x: startX, y: 0, vx: 3.4, vy: 0, phase: 0 }
          : { type: 'butterfly', x: startX, y: 50, vx: 2.2, vy: 0, phase: 0 };
    stateRef.current.toy = next;
    setToy(next);
  };

  const clearToy = () => {
    stateRef.current.toy = null;
    setToy(null);
  };

  if (!visible) {
    return (
      <div className="fixed bottom-3 right-4 z-40">
        <button
          type="button"
          onClick={() => setVisible(true)}
          aria-label="Mostrar demonstração do Pixel Pet"
          className="flex items-center gap-2 px-3 py-2 text-xs font-medium bg-[#111318] text-white rounded-lg shadow-md hover:bg-[#2563EB] transition-colors whitespace-nowrap"
        >
          <Eye className="w-3.5 h-3.5" />
          Mostrar Pet ao Vivo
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
          className="pointer-events-none absolute bottom-0 left-0 font-mono text-xs font-bold select-none transition-opacity"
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
          className="pointer-events-none absolute bottom-1 left-0"
        >
          <PixelSpriteCanvas
            toy={
              toy.type === 'ball'
                ? (`ball${((Math.floor(toy.phase / 4) % 4) + 1) as 1 | 2 | 3 | 4}`)
                : toy.type === 'mouse'
                  ? (toy.phase % 10 < 5 ? 'mouse1' : 'mouse2')
                  : (toy.phase % 12 < 6 ? 'butterfly1' : 'butterfly2')
            }
            scale={2}
          />
        </div>
      )}

      {/* Duo Companion (Real charcoal cat cutout) */}
      {duoEnabled && (
        <div
          style={{
            transform: `translate3d(${pet2X}px, ${-pet2BobY}px, 0)`,
          }}
          className="pointer-events-none absolute bottom-0 left-0"
        >
          <RealSpriteCutout
            side="left"
            height={88}
            facingLeft={pet2FacingLeft}
            alt="Segundo Pixel Pet da Dupla"
          />
        </div>
      )}

      {/* Primary Interactive Live Pet (Real cream-orange cat cutout) */}
      <button
        type="button"
        data-testid="live-desktop-pet"
        aria-label={`Interagir com ${petName} ao vivo: clique para carinho, clique duplo para pular ou arraste`}
        onClick={handlePetClick}
        onDoubleClick={handlePetDoubleClick}
        onMouseDown={() => {
          stateRef.current.dragging = true;
          stateRef.current.mode = 'grab';
        }}
        style={{
          transform: `translate3d(${petX}px, ${-(petY + bobY)}px, 0) rotate(${tiltDeg}deg)`,
        }}
        className="pointer-events-auto absolute bottom-0 left-0 cursor-grab active:cursor-grabbing bg-transparent border-0 p-0 focus-visible:outline-2 focus-visible:outline-[#2563EB] rounded"
        title="Clique: carinho · Duplo clique: pulo · Arraste e solte: gravidade"
      >
        <RealSpriteCutout
          side="right"
          height={88}
          facingLeft={facingLeft}
          alt={`${petName} andando na barra`}
        />
      </button>

      {/* Compact Interactive Pet Controls Dock */}
      <div className="pointer-events-auto fixed bottom-3 right-4 flex flex-col items-end gap-2">
        {controlsOpen && (
          <div className="w-72 bg-white border border-[#E4E6EB] rounded-xl shadow-lg p-3.5 text-left">
            <div className="flex items-center justify-between mb-2.5 pb-2 border-b border-[#E4E6EB]">
              <span className="text-xs font-semibold text-[#111318]">
                Testar {petName} ao vivo
              </span>
              <button
                type="button"
                onClick={() => setVisible(false)}
                className="text-xs text-[#525866] hover:text-[#111318] flex items-center gap-1"
              >
                <EyeOff className="w-3.5 h-3.5" />
                Ocultar
              </button>
            </div>

            <div className="space-y-2.5">
              <div>
                <p className="text-[11px] font-medium text-[#525866] mb-1">Personalidade</p>
                <div className="grid grid-cols-2 gap-1">
                  {(['carinhoso', 'brabo', 'eletrico', 'dorminhoco'] as PersonalityId[]).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPersonality(p)}
                      className={`px-2 py-1.5 text-xs rounded-md text-left transition-colors ${
                        personality === p
                          ? 'bg-[#111318] text-white font-medium'
                          : 'bg-[#F8F9FA] text-[#525866] hover:text-[#111318]'
                      }`}
                    >
                      {p === 'carinhoso'
                        ? 'Carinhoso'
                        : p === 'brabo'
                          ? 'Brabo'
                          : p === 'eletrico'
                            ? 'Elétrico'
                            : 'Dorminhoco'}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-[11px] font-medium text-[#525866] mb-1">Brinquedos</p>
                <div className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={() => spawnInteractiveToy('ball')}
                    className="px-2 py-1 text-xs rounded-md bg-[#F8F9FA] hover:bg-[#E4E6EB] text-[#111318]"
                  >
                    Bolinha
                  </button>
                  <button
                    type="button"
                    onClick={() => spawnInteractiveToy('mouse')}
                    className="px-2 py-1 text-xs rounded-md bg-[#F8F9FA] hover:bg-[#E4E6EB] text-[#111318]"
                  >
                    Ratinho
                  </button>
                  <button
                    type="button"
                    onClick={() => spawnInteractiveToy('butterfly')}
                    className="px-2 py-1 text-xs rounded-md bg-[#F8F9FA] hover:bg-[#E4E6EB] text-[#111318]"
                  >
                    Borboleta
                  </button>
                  {toy && (
                    <button
                      type="button"
                      onClick={clearToy}
                      className="px-2 py-1 text-xs rounded-md bg-red-50 text-red-700 hover:bg-red-100"
                    >
                      Guardar
                    </button>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => setFollowMouse((v) => !v)}
                  className={`flex-1 flex items-center justify-center gap-1.5 px-2 py-1.5 text-xs rounded-md transition-colors ${
                    followMouse
                      ? 'bg-[#2563EB] text-white font-medium'
                      : 'bg-[#F8F9FA] text-[#525866] hover:text-[#111318]'
                  }`}
                >
                  <MousePointer2 className="w-3.5 h-3.5" />
                  Seguir mouse
                </button>
                <button
                  type="button"
                  onClick={() => setDuoEnabled((v) => !v)}
                  className={`flex-1 flex items-center justify-center gap-1.5 px-2 py-1.5 text-xs rounded-md transition-colors ${
                    duoEnabled
                      ? 'bg-[#2563EB] text-white font-medium'
                      : 'bg-[#F8F9FA] text-[#525866] hover:text-[#111318]'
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
          className="flex items-center gap-2 px-3 py-2 text-xs font-medium bg-white border border-[#E4E6EB] text-[#111318] rounded-lg shadow-sm hover:border-[#111318] transition-colors whitespace-nowrap"
        >
          {controlsOpen ? <Hand className="w-3.5 h-3.5" /> : <Sparkles className="w-3.5 h-3.5 text-[#2563EB]" />}
          {controlsOpen ? 'Fechar controles' : 'Brincar com o Pet'}
        </button>
      </div>
    </div>
  );
}
