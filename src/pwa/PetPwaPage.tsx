import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bug,
  Circle,
  Download,
  Eye,
  EyeOff,
  Hand,
  Heart,
  Loader2,
  MousePointer2,
  Palette,
  RefreshCw,
  RotateCw,
  Sparkles,
  Users,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import {
  PWA_BACKDROP_OPTIONS,
  PetPwaCanvasController,
  createPetPwaSimulation,
  togglePwaToy,
  triggerDuoActivity,
  triggerPetCustomAction,
  triggerPetQuickAction,
  type PwaBackdropId,
  type PwaLongPressEvent,
  type PwaPetData,
  type PwaSimulationState,
} from './PetPwaEngine';
import { PwaInstallGuideModal } from './PwaInstallGuideModal';
import { useOnlineStatus, usePwaInstall } from './usePwaInstall';

interface PwaPetApiResponse {
  status: 'ready' | 'pending' | 'not_found';
  orderCode?: string;
  planType?: '1_pet' | '2_pets';
  selectedAddons?: string[];
  pets?: PwaPetData[];
  message?: string;
  error?: string;
}

const BACKDROP_STORAGE_KEY = 'pixelpet_pwa_backdrop_v1';

function readStoredBackdrop(): PwaBackdropId {
  try {
    const raw = window.localStorage.getItem(BACKDROP_STORAGE_KEY);
    if (
      raw === 'garden' ||
      raw === 'cream' ||
      raw === 'desk_clock' ||
      raw === 'oled_night' ||
      raw === 'dark_hd'
    ) {
      return raw;
    }
  } catch {
    // Ignore storage restriction
  }
  return 'garden';
}

function getCompactBaseToyLabel(toyStyle?: string): string {
  switch (toyStyle) {
    case 'seed_treat':
      return 'Petisco';
    case 'bubble_orb':
      return 'Bolha';
    case 'insect_toy':
      return 'Inseto';
    case 'ball_tennis':
    case 'ball_yarn':
    default:
      return 'Bolinha';
  }
}

function upsertHeadMeta(name: string, content: string): void {
  let tag = document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
  if (!tag) {
    tag = document.createElement('meta');
    tag.setAttribute('name', name);
    document.head.appendChild(tag);
  }
  tag.setAttribute('content', content);
}

function upsertHeadLink(rel: string, href: string): void {
  let link = document.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', rel);
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

/**
 * Dynamically draws a crisp 180x180 PNG apple-touch-icon from the pet's idle1 sprite
 * centered on PixelPet Studio's warm cream background (#FAF5EB).
 */
async function renderDynamicAppleTouchIcon(spriteUrl: string): Promise<string | null> {
  if (!spriteUrl || typeof document === 'undefined') return null;
  return new Promise<string | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const size = 180;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.fillStyle = '#FAF5EB';
        ctx.fillRect(0, 0, size, size);

        // Subtle warm border frame
        ctx.strokeStyle = '#E6D6BE';
        ctx.lineWidth = 4;
        ctx.strokeRect(2, 2, size - 4, size - 4);

        const pad = 20;
        const maxSide = size - pad * 2;
        const ratio = Math.min(
          maxSide / Math.max(1, img.naturalWidth),
          maxSide / Math.max(1, img.naturalHeight)
        );
        const drawW = Math.round(img.naturalWidth * ratio);
        const drawH = Math.round(img.naturalHeight * ratio);
        const dx = Math.round((size - drawW) / 2);
        const dy = Math.round((size - drawH) / 2);

        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(img, dx, dy, drawW, drawH);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = spriteUrl;
  });
}

interface PetPwaPageProps {
  token: string;
}

export function PetPwaPage({ token }: PetPwaPageProps) {
  const [loading, setLoading] = useState(true);
  const [payload, setPayload] = useState<PwaPetApiResponse | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const [backdrop, setBackdrop] = useState<PwaBackdropId>(() => readStoredBackdrop());
  const [showBackdropPicker, setShowBackdropPicker] = useState(false);
  const [cleanScreen, setCleanScreen] = useState(false);
  const [followFinger, setFollowFinger] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [ballActive, setBallActive] = useState(false);
  const [mouseActive, setMouseActive] = useState(false);
  const [butterflyActive, setButterflyActive] = useState(false);
  const [quickMenu, setQuickMenu] = useState<PwaLongPressEvent | null>(null);
  const [installModalOpen, setInstallModalOpen] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const controllerRef = useRef<PetPwaCanvasController | null>(null);
  const simRef = useRef<PwaSimulationState | null>(null);

  const isOnline = useOnlineStatus();
  const { isInstalled, isIOS, canNativeInstall, promptNativeInstall } = usePwaInstall();

  const petDisplayTitle = useMemo(() => {
    const names = (payload?.pets || []).map((p) => p.name).filter(Boolean);
    if (names.length >= 2) return `${names[0]} & ${names[1]}`;
    return names[0] || 'Meu PixelPet';
  }, [payload?.pets]);

  const loadPetPayload = useCallback(async () => {
    setLoading(true);
    setFetchError(null);
    try {
      const res = await fetch(`/api/pwa/pet?token=${encodeURIComponent(token)}`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      const json = (await res.json()) as PwaPetApiResponse;
      setPayload(json);
    } catch {
      setFetchError(
        'Não foi possível carregar seu PixelPet agora. Verifique sua conexão e tente novamente.'
      );
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadPetPayload();
  }, [loadPetPayload]);

  // Configure dynamic <title>, manifest link, mobile meta tags, apple-touch-icon, and SW registration
  useEffect(() => {
    const manifestHref = `/api/pwa/manifest?token=${encodeURIComponent(token)}`;
    upsertHeadLink('manifest', manifestHref);
    upsertHeadMeta('apple-mobile-web-app-capable', 'yes');
    upsertHeadMeta('mobile-web-app-capable', 'yes');
    upsertHeadMeta('apple-mobile-web-app-status-bar-style', 'black-translucent');
    upsertHeadMeta('theme-color', backdrop === 'oled_night' ? '#000000' : backdrop === 'dark_hd' ? '#16131E' : '#E06D4D');

    if (payload?.status === 'ready' && payload.pets && payload.pets.length > 0) {
      document.title = `PixelPet — ${petDisplayTitle}`;
      upsertHeadMeta('apple-mobile-web-app-title', petDisplayTitle.slice(0, 18));

      const firstIdleUrl =
        payload.pets[0].sprites.idle1 || Object.values(payload.pets[0].sprites)[0];
      if (firstIdleUrl) {
        void renderDynamicAppleTouchIcon(firstIdleUrl).then((pngDataUrl) => {
          if (pngDataUrl) {
            upsertHeadLink('apple-touch-icon', pngDataUrl);
          }
        });
      }
    } else {
      document.title = 'PixelPet — App Interativo';
    }
  }, [token, payload, petDisplayTitle, backdrop]);

  // Register lightweight Service Worker and warm offline cache with all pet sprites
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    let active = true;

    void navigator.serviceWorker
      .register('/pwa-sw.js', { scope: '/' })
      .then((reg) => {
        if (!active || payload?.status !== 'ready' || !payload.pets) return;
        const urlsToCache: string[] = [
          `/api/pwa/pet?token=${encodeURIComponent(token)}`,
          `/api/pwa/manifest?token=${encodeURIComponent(token)}`,
        ];
        for (const pet of payload.pets) {
          for (const url of Object.values(pet.sprites)) {
            if (url) urlsToCache.push(url);
          }
        }
        const worker = reg.active || reg.waiting || reg.installing || navigator.serviceWorker.controller;
        worker?.postMessage({ type: 'CACHE_SPRITES', urls: urlsToCache });
      })
      .catch(() => {
        // Non-fatal in environments without SW support
      });

    return () => {
      active = false;
    };
  }, [token, payload]);

  // Boot 60 FPS Canvas Engine when payload is ready
  useEffect(() => {
    if (payload?.status !== 'ready' || !payload.pets || payload.pets.length === 0) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const sim = createPetPwaSimulation({
      pets: payload.pets,
      planType: payload.planType === '2_pets' ? '2_pets' : '1_pet',
      selectedAddons: payload.selectedAddons,
      width: window.innerWidth,
      height: window.innerHeight,
      backdrop,
    });
    sim.followFinger = followFinger;
    sim.soundEnabled = soundEnabled;
    simRef.current = sim;

    const controller = new PetPwaCanvasController({
      canvas,
      simulation: sim,
      onLongPressMenu: (ev) => {
        setQuickMenu(ev);
      },
    });
    controllerRef.current = controller;

    const syncCanvasSize = () => {
      controller.resize(window.innerWidth, window.innerHeight, 14, 14);
    };
    syncCanvasSize();
    controller.start();

    window.addEventListener('resize', syncCanvasSize);
    window.addEventListener('orientationchange', syncCanvasSize);

    return () => {
      window.removeEventListener('resize', syncCanvasSize);
      window.removeEventListener('orientationchange', syncCanvasSize);
      controller.stop();
      controllerRef.current = null;
      simRef.current = null;
    };
    // Intentionally rebuild simulation only when loaded pet payload changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payload]);

  // Sync live interactive settings into the running simulation
  useEffect(() => {
    if (simRef.current) {
      simRef.current.backdrop = backdrop;
    }
    try {
      window.localStorage.setItem(BACKDROP_STORAGE_KEY, backdrop);
    } catch {
      // Ignore storage error
    }
  }, [backdrop]);

  useEffect(() => {
    if (simRef.current) {
      simRef.current.followFinger = followFinger;
    }
  }, [followFinger]);

  useEffect(() => {
    if (simRef.current) {
      simRef.current.soundEnabled = soundEnabled;
    }
  }, [soundEnabled]);

  const handleInstallClick = async () => {
    if (canNativeInstall) {
      const outcome = await promptNativeInstall();
      if (outcome !== 'unavailable') return;
    }
    setInstallModalOpen(true);
  };

  const handleToggleToy = (toy: 'ball' | 'mouse' | 'butterfly') => {
    if (!simRef.current) return;
    const isNowActive = togglePwaToy(simRef.current, toy);
    if (toy === 'ball') setBallActive(isNowActive);
    if (toy === 'mouse') setMouseActive(isNowActive);
    if (toy === 'butterfly') setButterflyActive(isNowActive);
  };

  const isDarkTheme = backdrop === 'oled_night' || backdrop === 'dark_hd';
  const primaryPet = payload?.pets?.[0];
  const isFlyer = primaryPet?.speciesProfile.locomotionType === 'flyer';
  const isDuo = payload?.planType === '2_pets' && (payload.pets?.length || 0) >= 2;
  const unlockedToys = simRef.current?.unlockedToys;

  const showMouseToy = useMemo(() => {
    if (unlockedToys) return unlockedToys.mouse;
    const set = new Set((payload?.selectedAddons || []).map((s) => s.toLowerCase()));
    return set.has('mouse') || set.has('bundle');
  }, [payload?.selectedAddons, unlockedToys]);

  const showButterflyToy = useMemo(() => {
    if (unlockedToys) return unlockedToys.butterfly;
    const set = new Set((payload?.selectedAddons || []).map((s) => s.toLowerCase()));
    return set.has('butterfly') || set.has('bundle');
  }, [payload?.selectedAddons, unlockedToys]);

  // Loading / Pending / Not Found clean states
  if (loading) {
    return (
      <div className="fixed inset-0 bg-[#FAF5EB] text-[#2A211C] flex flex-col items-center justify-center p-6 text-center">
        <div className="w-16 h-16 rounded-3xl bg-[#FFFDF9] border border-[#E6D6BE] shadow-sm flex items-center justify-center mb-4">
          <Loader2 className="w-7 h-7 text-[#E06D4D] animate-spin" />
        </div>
        <h1 className="font-display text-lg font-extrabold">Acordando seu PixelPet...</h1>
        <p className="text-xs text-[#63564D] mt-1">Preparando os sprites HD para a sua tela</p>
      </div>
    );
  }

  if (fetchError || !payload || payload.status === 'not_found') {
    return (
      <div className="fixed inset-0 bg-[#FAF5EB] text-[#2A211C] flex flex-col items-center justify-center p-6 text-center">
        <div className="max-w-sm w-full rounded-3xl bg-[#FFFDF9] border border-[#E6D6BE] p-6 shadow-sm">
          <img
            src="/pwa-icon-192.png"
            alt="PixelPet"
            className="w-16 h-16 rounded-2xl mx-auto mb-3 pixel-art border border-[#EFE3CE]"
          />
          <h1 className="font-display text-lg font-extrabold">Link do PixelPet indisponível</h1>
          <p className="text-xs text-[#63564D] mt-2 leading-relaxed">
            {fetchError ||
              payload?.error ||
              'Não encontramos um PixelPet ativo para este link. Confira o QR Code ou link enviado no seu pedido.'}
          </p>
          <button
            type="button"
            onClick={() => void loadPetPayload()}
            className="mt-5 w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-2xl bg-[#E06D4D] hover:bg-[#CC5B3C] text-white text-xs font-bold cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Tentar novamente
          </button>
        </div>
      </div>
    );
  }

  if (payload.status === 'pending') {
    return (
      <div className="fixed inset-0 bg-[#FAF5EB] text-[#2A211C] flex flex-col items-center justify-center p-6 text-center">
        <div className="max-w-sm w-full rounded-3xl bg-[#FFFDF9] border border-[#E6D6BE] p-6 shadow-sm">
          <img
            src="/pwa-icon-192.png"
            alt="PixelPet"
            className="w-16 h-16 rounded-2xl mx-auto mb-3 pixel-art border border-[#EFE3CE]"
          />
          <span className="inline-block text-[11px] font-bold uppercase tracking-wider text-[#E06D4D] bg-[#FBEAE3] px-2.5 py-1 rounded-full">
            Em preparação
          </span>
          <h1 className="font-display text-lg font-extrabold mt-2.5">
            Seu PixelPet está quase pronto!
          </h1>
          <p className="text-xs text-[#63564D] mt-2 leading-relaxed">
            {payload.message ||
              'Assim que os sprites HD forem finalizados no seu pedido, seu bichinho aparecerá automaticamente aqui.'}
          </p>
          <button
            type="button"
            onClick={() => void loadPetPayload()}
            className="mt-5 w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-2xl bg-[#2A211C] hover:bg-[#3F322B] text-[#FAF5EB] text-xs font-bold cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Atualizar agora
          </button>
        </div>
      </div>
    );
  }

  const glassCard = isDarkTheme
    ? 'bg-[#1D1826]/80 text-[#FAF5EB] border-white/12'
    : 'bg-[#FFFDF9]/88 text-[#2A211C] border-[#E6D6BE]';
  const glassBtn = isDarkTheme
    ? 'bg-white/10 hover:bg-white/18 text-[#FAF5EB] border-white/12'
    : 'bg-[#FAF5EB]/95 hover:bg-[#F1E4CE] text-[#2A211C] border-[#E6D6BE]';

  const activePetForMenu =
    payload.pets?.[quickMenu?.petIndex ?? 0] || payload.pets?.[0];

  return (
    <div
      data-testid="pwa-pet-page"
      className="fixed inset-0 overflow-hidden select-none"
      style={{
        backgroundColor: backdrop === 'oled_night' ? '#000000' : backdrop === 'dark_hd' ? '#16131E' : '#FAF5EB',
      }}
    >
      {/* Full-Screen Retina 60 FPS Interactive Canvas */}
      <canvas
        ref={canvasRef}
        data-testid="pwa-pet-canvas"
        aria-label={`Palco interativo de ${petDisplayTitle}`}
        className="block w-full h-full touch-none cursor-grab active:cursor-grabbing"
      />

      {/* Subtle Offline Indicator */}
      {!isOnline && (
        <div
          data-testid="pwa-offline-banner"
          className="fixed left-1/2 -translate-x-1/2 z-30 flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#2A211C]/90 text-[#FAF5EB] text-[11px] font-semibold shadow-md"
          style={{ top: 'calc(env(safe-area-inset-top, 0px) + 64px)' }}
        >
          <WifiOff className="w-3 h-3 text-[#F2B84B]" />
          Modo offline ativo
        </div>
      )}

      {/* Clean Screen Restore Button */}
      {cleanScreen && (
        <button
          type="button"
          data-testid="pwa-restore-ui-btn"
          onClick={() => setCleanScreen(false)}
          aria-label="Mostrar controles"
          title="Mostrar controles"
          className={`fixed right-3 z-30 w-10 h-10 rounded-full border backdrop-blur-md shadow-md flex items-center justify-center transition-opacity opacity-70 hover:opacity-100 cursor-pointer ${glassCard}`}
          style={{ top: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}
        >
          <Eye className="w-4 h-4" />
        </button>
      )}

      {/* Compact Top Cozy Bar */}
      {!cleanScreen && (
        <header
          className="fixed left-3 right-3 z-20 flex items-center justify-between gap-2 pointer-events-none"
          style={{ top: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}
        >
          {/* Pet Name Pill */}
          <div
            className={`pointer-events-auto inline-flex items-center gap-2 px-3 py-1.5 rounded-2xl border backdrop-blur-md shadow-sm min-w-0 max-w-[54vw] ${glassCard}`}
          >
            <span className="w-2 h-2 rounded-full bg-[#E06D4D] shrink-0" />
            <div className="truncate">
              <p className="font-display text-xs sm:text-sm font-extrabold truncate leading-tight">
                {petDisplayTitle}
              </p>
              <p className={`text-[10px] truncate leading-tight ${isDarkTheme ? 'text-white/65' : 'text-[#63564D]'}`}>
                {isDuo
                  ? (payload.pets || []).map((p) => p.speciesProfile.speciesLabel).join(' & ')
                  : primaryPet?.speciesProfile.speciesLabel || 'PixelPet'}
              </p>
            </div>
          </div>

          {/* Right Controls: Backdrop, Install, Clean Screen */}
          <div className="pointer-events-auto flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="pwa-backdrop-toggle"
              onClick={() => setShowBackdropPicker((prev) => !prev)}
              aria-label="Trocar cenário de fundo"
              title="Trocar cenário"
              className={`h-9 px-2.5 rounded-2xl border backdrop-blur-md shadow-sm inline-flex items-center gap-1.5 text-xs font-bold cursor-pointer ${glassBtn}`}
            >
              <Palette className="w-3.5 h-3.5 text-[#E06D4D]" />
              <span className="hidden sm:inline">
                {PWA_BACKDROP_OPTIONS.find((b) => b.id === backdrop)?.shortLabel}
              </span>
            </button>

            {!isInstalled && (
              <button
                type="button"
                data-testid="pwa-install-btn"
                onClick={() => void handleInstallClick()}
                className="h-9 px-3 rounded-2xl bg-[#E06D4D] hover:bg-[#CC5B3C] text-white text-xs font-bold shadow-sm inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Instalar
              </button>
            )}

            <button
              type="button"
              data-testid="pwa-clean-screen-btn"
              onClick={() => {
                setShowBackdropPicker(false);
                setQuickMenu(null);
                setCleanScreen(true);
              }}
              aria-label="Tela Limpa"
              title="Tela Limpa (esconder botões)"
              className={`w-9 h-9 rounded-2xl border backdrop-blur-md shadow-sm flex items-center justify-center cursor-pointer ${glassBtn}`}
            >
              <EyeOff className="w-4 h-4" />
            </button>
          </div>
        </header>
      )}

      {/* Backdrop Picker Popover */}
      {!cleanScreen && showBackdropPicker && (
        <div
          data-testid="pwa-backdrop-picker"
          className={`fixed right-3 z-30 w-56 rounded-3xl border backdrop-blur-md shadow-xl p-2 space-y-1 ${glassCard}`}
          style={{ top: 'calc(env(safe-area-inset-top, 0px) + 58px)' }}
        >
          <p className={`px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider ${isDarkTheme ? 'text-white/55' : 'text-[#7A6A5C]'}`}>
            Cenário do Palco
          </p>
          {PWA_BACKDROP_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              data-testid={`pwa-backdrop-${opt.id}`}
              onClick={() => {
                setBackdrop(opt.id);
                setShowBackdropPicker(false);
              }}
              className={`w-full text-left px-3 py-2 rounded-2xl text-xs font-bold flex items-center justify-between transition-colors cursor-pointer ${
                backdrop === opt.id
                  ? 'bg-[#E06D4D] text-white'
                  : isDarkTheme
                    ? 'hover:bg-white/10 text-[#FAF5EB]'
                    : 'hover:bg-[#F4EAD8] text-[#2A211C]'
              }`}
            >
              <span>{opt.label}</span>
              {backdrop === opt.id && <span className="text-[10px]">Ativo</span>}
            </button>
          ))}
        </div>
      )}

      {/* Compact Bottom Interactive Dock */}
      {!cleanScreen && (
        <nav
          aria-label="Controles do PixelPet"
          className="fixed left-2 right-2 z-20 flex justify-center pointer-events-none"
          style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 12px)' }}
        >
          <div
            className={`pointer-events-auto inline-flex items-center gap-1 px-1.5 py-1.5 rounded-3xl border backdrop-blur-md shadow-lg max-w-full overflow-x-auto ${glassCard}`}
          >
            {/* Base Species Toy (always unlocked) */}
            <button
              type="button"
              data-testid="pwa-toy-ball"
              title={primaryPet?.speciesProfile.toyLabelPt || 'Bolinha'}
              aria-label={primaryPet?.speciesProfile.toyLabelPt || 'Bolinha'}
              onClick={() => handleToggleToy('ball')}
              className={`h-8 sm:h-9 px-2 sm:px-2.5 rounded-2xl text-[11px] sm:text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                ballActive
                  ? 'bg-[#E06D4D] text-white'
                  : isDarkTheme
                    ? 'bg-white/10 text-[#FAF5EB]'
                    : 'bg-[#FAF5EB] text-[#2A211C]'
              }`}
            >
              <Circle className="w-3.5 h-3.5 shrink-0" />
              <span>{getCompactBaseToyLabel(primaryPet?.speciesProfile.toyStyle)}</span>
            </button>

            {/* Mouse Toy (strictly gated by selectedAddons) */}
            {showMouseToy && (
              <button
                type="button"
                data-testid="pwa-toy-mouse"
                title="Ratinho interativo"
                onClick={() => handleToggleToy('mouse')}
                className={`h-8 sm:h-9 px-2 sm:px-2.5 rounded-2xl text-[11px] sm:text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  mouseActive
                    ? 'bg-[#E06D4D] text-white'
                    : isDarkTheme
                      ? 'bg-white/10 text-[#FAF5EB]'
                      : 'bg-[#FAF5EB] text-[#2A211C]'
                }`}
              >
                <MousePointer2 className="w-3.5 h-3.5 shrink-0" />
                <span>Ratinho</span>
              </button>
            )}

            {/* Butterfly Toy (strictly gated by selectedAddons) */}
            {showButterflyToy && (
              <button
                type="button"
                data-testid="pwa-toy-butterfly"
                title="Borboleta interativa"
                onClick={() => handleToggleToy('butterfly')}
                className={`h-8 sm:h-9 px-2 sm:px-2.5 rounded-2xl text-[11px] sm:text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  butterflyActive
                    ? 'bg-[#E06D4D] text-white'
                    : isDarkTheme
                      ? 'bg-white/10 text-[#FAF5EB]'
                      : 'bg-[#FAF5EB] text-[#2A211C]'
                }`}
              >
                <Bug className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Borboleta</span>
                <span className="sm:hidden">Borb.</span>
              </button>
            )}

            {/* Follow Finger Toggle */}
            <button
              type="button"
              data-testid="pwa-follow-finger"
              aria-label="Seguir dedo / cursor"
              title="Seguir dedo / cursor"
              onClick={() => setFollowFinger((prev) => !prev)}
              className={`h-8 sm:h-9 w-8 sm:w-auto sm:px-2.5 rounded-2xl text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                followFinger
                  ? 'bg-[#2A211C] text-[#FAF5EB]'
                  : isDarkTheme
                    ? 'bg-white/10 text-[#FAF5EB]'
                    : 'bg-[#FAF5EB] text-[#2A211C]'
              }`}
            >
              <Hand className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Seguir</span>
            </button>

            {/* Quick Actions / Tricks Menu Button */}
            <button
              type="button"
              data-testid="pwa-actions-menu-btn"
              aria-label="Ações e truques"
              title="Ações e truques"
              onClick={() =>
                setQuickMenu((prev) =>
                  prev
                    ? null
                    : {
                        x: window.innerWidth * 0.5,
                        y: window.innerHeight * 0.55,
                        petIndex: 0,
                      }
                )
              }
              className={`h-8 sm:h-9 ${
                isDuo ? 'w-8 sm:w-auto sm:px-2.5 justify-center' : 'px-2 sm:px-2.5'
              } rounded-2xl text-[11px] sm:text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                isDarkTheme ? 'bg-white/10 text-[#FAF5EB]' : 'bg-[#FAF5EB] text-[#2A211C]'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 text-[#E06D4D] shrink-0" />
              <span className={isDuo ? 'hidden sm:inline' : 'inline'}>Ações</span>
            </button>

            {/* Duo Play Button */}
            {isDuo && (
              <button
                type="button"
                data-testid="pwa-duo-play-btn"
                aria-label="Brincar em dupla"
                title="Brincar em dupla"
                onClick={() => {
                  if (!simRef.current) return;
                  const nextKind =
                    simRef.current.duoActivity?.kind === 'chase' ? 'nap' : 'chase';
                  triggerDuoActivity(simRef.current, nextKind);
                }}
                className={`h-8 sm:h-9 w-8 sm:w-auto sm:px-2.5 rounded-2xl text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  isDarkTheme ? 'bg-white/10 text-[#FAF5EB]' : 'bg-[#FAF5EB] text-[#2A211C]'
                }`}
              >
                <Users className="w-3.5 h-3.5 text-[#E06D4D] shrink-0" />
                <span className="hidden sm:inline">Dupla</span>
              </button>
            )}

            {/* Sound Toggle */}
            <button
              type="button"
              data-testid="pwa-sound-btn"
              onClick={() => setSoundEnabled((prev) => !prev)}
              aria-label={soundEnabled ? 'Silenciar sons' : 'Ativar sons'}
              className={`w-8 h-8 sm:w-9 sm:h-9 rounded-2xl flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                isDarkTheme ? 'bg-white/10 text-[#FAF5EB]' : 'bg-[#FAF5EB] text-[#2A211C]'
              }`}
            >
              {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4 opacity-60" />}
            </button>
          </div>
        </nav>
      )}

      {/* Floating Quick Menu (opened by 500ms stationary long-press or "Ações" button) */}
      {quickMenu && activePetForMenu && (
        <div
          className="fixed inset-0 z-30"
          onClick={() => setQuickMenu(null)}
        >
          <div
            data-testid="pwa-quick-menu"
            onClick={(e) => e.stopPropagation()}
            className={`fixed w-64 rounded-3xl border backdrop-blur-md shadow-2xl p-3 space-y-2 ${glassCard}`}
            style={{
              left: `${Math.max(12, Math.min(window.innerWidth - 268, quickMenu.x - 128))}px`,
              top: `${Math.max(70, Math.min(window.innerHeight - 310, quickMenu.y - 120))}px`,
            }}
          >
            <div className="flex items-center justify-between px-1">
              <p className="font-display text-xs font-extrabold truncate">
                Ações de {activePetForMenu.name}
              </p>
              <button
                type="button"
                onClick={() => setQuickMenu(null)}
                aria-label="Fechar menu rápido"
                className="w-6 h-6 rounded-full flex items-center justify-center opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  if (simRef.current) triggerPetQuickAction(simRef.current, quickMenu.petIndex, 'pet');
                  setQuickMenu(null);
                }}
                className={`py-2 px-2.5 rounded-2xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${glassBtn}`}
              >
                <Heart className="w-3.5 h-3.5 text-[#E06D4D]" />
                Carinho
              </button>

              {isFlyer ? (
                <button
                  type="button"
                  onClick={() => {
                    if (simRef.current) triggerPetQuickAction(simRef.current, quickMenu.petIndex, 'pirueta');
                    setQuickMenu(null);
                  }}
                  className={`py-2 px-2.5 rounded-2xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${glassBtn}`}
                >
                  <RotateCw className="w-3.5 h-3.5 text-[#E06D4D]" />
                  Pirueta 360°
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    if (simRef.current) triggerPetQuickAction(simRef.current, quickMenu.petIndex, 'jump');
                    setQuickMenu(null);
                  }}
                  className={`py-2 px-2.5 rounded-2xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${glassBtn}`}
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#E06D4D]" />
                  Pular
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  if (simRef.current) triggerPetQuickAction(simRef.current, quickMenu.petIndex, 'stretch');
                  setQuickMenu(null);
                }}
                className={`py-2 px-2.5 rounded-2xl text-xs font-bold text-left cursor-pointer ${glassBtn}`}
              >
                Espreguiçar
              </button>

              <button
                type="button"
                onClick={() => {
                  if (simRef.current) triggerPetQuickAction(simRef.current, quickMenu.petIndex, 'sleep');
                  setQuickMenu(null);
                }}
                className={`py-2 px-2.5 rounded-2xl text-xs font-bold text-left cursor-pointer ${glassBtn}`}
              >
                Soneca Zzz
              </button>
            </div>

            {isFlyer && (
              <button
                type="button"
                onClick={() => {
                  if (simRef.current) triggerPetQuickAction(simRef.current, quickMenu.petIndex, 'fly_toggle');
                  setQuickMenu(null);
                }}
                className={`w-full py-2 px-3 rounded-2xl text-xs font-bold text-center cursor-pointer ${glassBtn}`}
              >
                Voar / Pousar
              </button>
            )}

            {activePetForMenu.customActions.length > 0 && (
              <div className="pt-1 border-t border-current/10 space-y-1">
                <p className="text-[10px] font-bold uppercase tracking-wider opacity-60 px-1">
                  Truques exclusivos
                </p>
                {activePetForMenu.customActions.map((act) => (
                  <button
                    key={act.id}
                    type="button"
                    onClick={() => {
                      if (simRef.current) {
                        triggerPetCustomAction(simRef.current, quickMenu.petIndex, act);
                      }
                      setQuickMenu(null);
                    }}
                    className="w-full py-2 px-3 rounded-2xl bg-[#E06D4D]/15 hover:bg-[#E06D4D]/25 text-[#E06D4D] text-xs font-bold text-left cursor-pointer"
                  >
                    ✨ {act.label}
                  </button>
                ))}
              </div>
            )}

            {isDuo && (
              <div className="pt-1 border-t border-current/10 grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    if (simRef.current) triggerDuoActivity(simRef.current, 'chase');
                    setQuickMenu(null);
                  }}
                  className={`py-2 px-2.5 rounded-2xl text-xs font-bold cursor-pointer ${glassBtn}`}
                >
                  Pega-pega
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (simRef.current) triggerDuoActivity(simRef.current, 'nap');
                    setQuickMenu(null);
                  }}
                  className={`py-2 px-2.5 rounded-2xl text-xs font-bold cursor-pointer ${glassBtn}`}
                >
                  Soneca juntos
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Visual Install Guide Modal (iPhone/iPad Safari & Android Chrome) */}
      <PwaInstallGuideModal
        open={installModalOpen}
        onClose={() => setInstallModalOpen(false)}
        petName={petDisplayTitle}
        defaultTab={isIOS ? 'ios' : 'android'}
      />
    </div>
  );
}
