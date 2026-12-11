import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Package,
  Pause,
  Play,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { OrderSpriteSimulator } from './OrderSpriteSimulator';
import { PixelSpriteCanvas } from './PixelSpriteCanvas';
import { QrCodeImage } from './QrCodeImage';
import { PwaInstallGuideModal } from '../pwa/PwaInstallGuideModal';
import { DEFAULT_PALETTES, SECONDARY_DUO_PALETTE } from '../lib/defaults';
import { extractApiErrorMessage } from '../lib/httpResponse';
import { formatFriendlyPipelineError } from '../lib/pipelineClient';
import { formatBRL } from '../lib/pricing';
import { getSupabaseSessionAccessToken } from '../lib/supabaseAdminService';
import type { SpritePoseName } from '../lib/pixelRenderer';
import type {
  CustomActionDef,
  GeneratedSpriteAsset,
  Order,
  RawSpriteSheetPreview,
  SpeciesProfile,
} from '../types';

interface OrdersTrackerProps {
  orders: Order[];
  activeOrderId: string | null;
  onSelectOrder: (orderId: string) => void;
  onStartNewOrder: () => void;
  onRetryOrder?: (order: Order) => Promise<void>;
  onCheckPaymentStatus?: (order: Order) => Promise<void>;
  checkingPaymentOrderId?: string | null;
  generatingOrderId?: string | null;
  onCancelOrder?: (order: Order) => Promise<void>;
  cancellingOrderId?: string | null;
  cancelOrderError?: string | null;
  onRemoveOrderAndStartNew?: (orderId: string) => void;
}

function isOrderCancelledOrRejected(order: Order | null | undefined): boolean {
  if (!order) return false;
  return (
    order.status === 'cancelled' ||
    order.paymentStatus === 'cancelled' ||
    order.paymentStatus === 'rejected' ||
    order.paymentStatus === 'refunded'
  );
}

function isOrderPaymentApproved(order: Order | null | undefined): boolean {
  if (!order || isOrderCancelledOrRejected(order)) return false;
  return order.paymentStatus === 'approved' || order.paymentStatus === 'paid';
}

function isSafeMercadoPagoUrl(rawUrl: string | undefined): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'mercadopago.com' ||
      host.endsWith('.mercadopago.com') ||
      host === 'mercadopago.com.br' ||
      host.endsWith('.mercadopago.com.br') ||
      host === 'mercadolibre.com' ||
      host.endsWith('.mercadolibre.com') ||
      host === 'mercadolivre.com.br' ||
      host.endsWith('.mercadolivre.com.br')
    );
  } catch {
    return false;
  }
}

function buildDynamicPipelineStages(order: Order): Array<{ step: number; label: string }> {
  const q = order.pipelineQueueProgress;
  const sheetStageLabel = q
    ? q.phase === 'cropping'
      ? `Recortando folha ${q.currentIndex} de ${q.totalSheets} (${q.currentSheetKey})...`
      : q.phase === 'done'
        ? `Folhas HD geradas (${q.totalSheets} de ${q.totalSheets} concluídas)`
        : `Gerando folha ${q.currentIndex} de ${q.totalSheets} (${q.currentSheetKey})...`
    : order.pipelineStep >= 4.5
      ? 'Folhas de sprites HD 16-bit geradas'
      : 'Gerando fila dinâmica de folhas de sprites HD 16-bit...';

  const cropStageLabel = q
    ? `Recorte limpo, validação anti-clone e alinhamento pela base (${q.currentIndex}/${q.totalSheets})`
    : 'Recorte limpo, validação de silhueta/cores e alinhamento pela base...';

  return [
    { step: 1, label: 'Analisando fotos do pet e extraindo paleta fiel (multimodal)...' },
    { step: 2, label: sheetStageLabel },
    { step: 3, label: cropStageLabel },
    { step: 4, label: 'Finalizando sprites HD, âncoras de animação e motor Windows...' },
    { step: 5, label: 'Pronto! Sprites HD limpos, alinhados pela base e pacote ZIP disponível.' },
  ];
}

const LEGACY_PREVIEW_POSES: Array<{ pose: SpritePoseName; label: string }> = [
  { pose: 'idle1', label: 'idle1' },
  { pose: 'walk2', label: 'walk2' },
  { pose: 'walk6', label: 'walk6' },
  { pose: 'run3', label: 'run3' },
  { pose: 'stretch1', label: 'stretch' },
  { pose: 'sleep1', label: 'sleep1' },
  { pose: 'happy1', label: 'happy1' },
  { pose: 'jump', label: 'jump' },
  { pose: 'grab', label: 'grab' },
  { pose: 'fall1', label: 'fall1' },
  { pose: 'hiss', label: 'hiss' },
  { pose: 'sprint', label: 'sprint' },
];

type PreviewBgMode = 'split' | 'black' | 'light';
type SheetFilterMode = 'all' | 'primary' | 'gallop' | 'secondary' | 'tertiary';

const ANIMATION_CYCLES: Array<{ id: string; label: string; poses: string[] }> = [
  { id: 'idle', label: 'Idle', poses: ['idle1', 'idle2', 'idle3', 'idle1'] },
  { id: 'walk', label: 'Caminhada', poses: ['walk1', 'walk2', 'walk3', 'walk4'] },
  { id: 'run', label: 'Corrida', poses: ['run1', 'run2', 'run3', 'run4'] },
  { id: 'happy', label: 'Carinho', poses: ['happy1', 'happy2', 'happy3'] },
  { id: 'screen_tap', label: 'Bater na tela', poses: ['screen_tap1', 'screen_tap2'] },
];

export function OrdersTracker({
  orders,
  activeOrderId,
  onSelectOrder,
  onStartNewOrder,
  onRetryOrder,
  onCheckPaymentStatus,
  checkingPaymentOrderId,
  generatingOrderId,
  onCancelOrder,
  cancellingOrderId,
  cancelOrderError,
  onRemoveOrderAndStartNew,
}: OrdersTrackerProps) {
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [copiedPixOrderId, setCopiedPixOrderId] = useState<string | null>(null);
  const [copiedPwaOrderId, setCopiedPwaOrderId] = useState<string | null>(null);
  const [pwaGuideOpen, setPwaGuideOpen] = useState<boolean>(false);
  const [previewBgMode, setPreviewBgMode] = useState<PreviewBgMode>('split');
  const [sheetFilter, setSheetFilter] = useState<SheetFilterMode>('all');
  const [activePetTab, setActivePetTab] = useState<'pet1' | 'pet2'>('pet1');
  const [selectedPoseName, setSelectedPoseName] = useState<string>('idle1');
  const [showBaselineGuide, setShowBaselineGuide] = useState<boolean>(true);
  const [showRawDebugSheets, setShowRawDebugSheets] = useState<boolean>(false);
  const [isPlayingCycle, setIsPlayingCycle] = useState<boolean>(false);
  const [activeCycleId, setActiveCycleId] = useState<string>('walk');
  const [cycleFrameIdx, setCycleFrameIdx] = useState<number>(0);
  const [hydratedSpritesByOrder, setHydratedSpritesByOrder] = useState<
    Record<string, { pet1: GeneratedSpriteAsset[]; pet2?: GeneratedSpriteAsset[] }>
  >({});

  const activeOrder = orders.find((o) => o.id === activeOrderId) || orders[0] || null;

  // Hydrate HD sprite previews from Supabase Storage (/api/pwa/pet) after page reloads when local RAM cache is empty
  useEffect(() => {
    if (
      !activeOrder ||
      !activeOrder.pwaToken ||
      !isOrderPaymentApproved(activeOrder) ||
      (activeOrder.generatedSprites?.pet1?.length ?? 0) > 0 ||
      hydratedSpritesByOrder[activeOrder.id]
    ) {
      return;
    }

    let cancelled = false;
    const orderId = activeOrder.id;
    const pwaToken = activeOrder.pwaToken;

    const mapSpritesRecord = (
      spritesMap: Record<string, string> | undefined
    ): GeneratedSpriteAsset[] => {
      if (!spritesMap || typeof spritesMap !== 'object') return [];
      return Object.entries(spritesMap)
        .filter(([, url]) => typeof url === 'string' && url.length > 0)
        .map(([name, url]) => {
          const sheet: GeneratedSpriteAsset['sheet'] = /^walk[1-4]$/i.test(name)
            ? 'base_walk_a'
            : /^walk[5-8]$/i.test(name)
              ? 'base_walk_b'
              : /^run[1-4]$/i.test(name)
                ? 'base_run_a'
                : /^run[5-8]$/i.test(name) || name === 'sprint'
                  ? 'base_run_b'
                  : /^(custom|hiss|bite|scratch|flip|spin)/i.test(name)
                    ? 'tertiary'
                    : /^(sleep|stretch|jump|fall|grab|crouch|stalk)/i.test(name)
                      ? 'secondary'
                      : 'primary';
          return {
            name,
            width: 220,
            height: 180,
            bottomY: 168,
            dataUrl: url,
            sheet,
          };
        });
    };

    void (async () => {
      try {
        const res = await fetch(`/api/pwa/pet?token=${encodeURIComponent(pwaToken)}`);
        if (!res.ok || cancelled) return;
        const payload = (await res.json()) as {
          status?: string;
          pets?: Array<{ id?: string; sprites?: Record<string, string> }>;
        };
        if (cancelled || payload?.status !== 'ready' || !Array.isArray(payload.pets)) return;
        const pet1Entry = payload.pets.find((p) => p.id === 'pet1') || payload.pets[0];
        const pet2Entry = payload.pets.find((p) => p.id === 'pet2');
        const pet1 = mapSpritesRecord(pet1Entry?.sprites);
        const pet2 = mapSpritesRecord(pet2Entry?.sprites);
        if (pet1.length === 0) return;
        setHydratedSpritesByOrder((prev) => ({
          ...prev,
          [orderId]: {
            pet1,
            ...(pet2.length > 0 ? { pet2 } : {}),
          },
        }));
      } catch {
        // Non-fatal: fallback preview remains visible if offline
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    activeOrder?.id,
    activeOrder?.pwaToken,
    activeOrder?.status,
    activeOrder?.paymentStatus,
    activeOrder?.generatedSprites?.pet1?.length,
    hydratedSpritesByOrder,
  ]);

  // Immediate check + 4-second polling while payment is strictly pending (stops immediately on approved/cancelled)
  useEffect(() => {
    if (
      !activeOrder ||
      !onCheckPaymentStatus ||
      activeOrder.paymentStatus !== 'pending' ||
      isOrderCancelledOrRejected(activeOrder) ||
      !activeOrder.accessToken
    ) {
      return;
    }

    void onCheckPaymentStatus(activeOrder);

    const timer = window.setInterval(() => {
      void onCheckPaymentStatus(activeOrder);
    }, 4000);

    return () => window.clearInterval(timer);
  }, [
    activeOrder?.id,
    activeOrder?.status,
    activeOrder?.paymentStatus,
    activeOrder?.accessToken,
    onCheckPaymentStatus,
  ]);

  const handleCopyPixCode = async (orderId: string, qrCode: string) => {
    if (!qrCode) return;
    try {
      await navigator.clipboard.writeText(qrCode);
      setCopiedPixOrderId(orderId);
      window.setTimeout(() => {
        setCopiedPixOrderId((prev) => (prev === orderId ? null : prev));
      }, 3000);
    } catch {
      // Fallback for non-clipboard contexts
      const textarea = document.createElement('textarea');
      textarea.value = qrCode;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      textarea.remove();
      setCopiedPixOrderId(orderId);
      window.setTimeout(() => {
        setCopiedPixOrderId((prev) => (prev === orderId ? null : prev));
      }, 3000);
    }
  };

  const handleCopyPwaLink = async (orderId: string, pwaUrl: string) => {
    if (!pwaUrl) return;
    try {
      await navigator.clipboard.writeText(pwaUrl);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = pwaUrl;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      textarea.remove();
    }
    setCopiedPwaOrderId(orderId);
    window.setTimeout(() => {
      setCopiedPwaOrderId((prev) => (prev === orderId ? null : prev));
    }, 3000);
  };

  const effectiveGeneratedSprites = useMemo(() => {
    if (activeOrder?.generatedSprites?.pet1?.length) {
      return activeOrder.generatedSprites;
    }
    if (activeOrder?.id && hydratedSpritesByOrder[activeOrder.id]) {
      return hydratedSpritesByOrder[activeOrder.id];
    }
    return undefined;
  }, [activeOrder, hydratedSpritesByOrder]);

  const activeHdSprites: GeneratedSpriteAsset[] = useMemo(() => {
    if (!effectiveGeneratedSprites) return [];
    if (activePetTab === 'pet2' && effectiveGeneratedSprites.pet2?.length) {
      return effectiveGeneratedSprites.pet2;
    }
    return effectiveGeneratedSprites.pet1 || [];
  }, [effectiveGeneratedSprites, activePetTab]);

  const activeRawSheets: RawSpriteSheetPreview[] = useMemo(() => {
    if (!activeOrder?.rawSheets) return [];
    if (activePetTab === 'pet2' && activeOrder.rawSheets.pet2?.length) {
      return activeOrder.rawSheets.pet2;
    }
    return activeOrder.rawSheets.pet1 || [];
  }, [activeOrder, activePetTab]);

  const filteredHdSprites = useMemo(() => {
    if (sheetFilter === 'all') return activeHdSprites;
    return activeHdSprites.filter((s) => s.sheet === sheetFilter);
  }, [activeHdSprites, sheetFilter]);

  const activeVisualTraits: string[] = useMemo(() => {
    if (!activeOrder) return [];
    if (activePetTab === 'pet2' && activeOrder.secondaryVisualTraits?.length) {
      return activeOrder.secondaryVisualTraits;
    }
    return activeOrder.visualTraits || [];
  }, [activeOrder, activePetTab]);

  const activeCustomActions: CustomActionDef[] = useMemo(() => {
    if (!activeOrder) return [];
    if (activePetTab === 'pet2' && activeOrder.secondaryCustomActions?.length) {
      return activeOrder.secondaryCustomActions;
    }
    return activeOrder.customActions || [];
  }, [activeOrder, activePetTab]);

  const activeSpeciesProfile: SpeciesProfile | undefined = useMemo(() => {
    if (!activeOrder) return undefined;
    if (activePetTab === 'pet2' && activeOrder.secondarySpeciesProfile) {
      return activeOrder.secondarySpeciesProfile;
    }
    return activeOrder.speciesProfile;
  }, [activeOrder, activePetTab]);

  const customPoseLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const action of activeCustomActions) {
      map.set(`${action.id}_1`, `${action.label} (1/2)`);
      map.set(`${action.id}_2`, `${action.label} (2/2)`);
    }
    return map;
  }, [activeCustomActions]);

  const allAnimationCycles = useMemo(() => {
    const extras = activeCustomActions.map((action) => ({
      id: action.id,
      label: action.label,
      poses: [`${action.id}_1`, `${action.id}_2`],
    }));
    return [...ANIMATION_CYCLES, ...extras];
  }, [activeCustomActions]);

  const activeCycle = useMemo(
    () => allAnimationCycles.find((c) => c.id === activeCycleId) || allAnimationCycles[0],
    [allAnimationCycles, activeCycleId]
  );

  const cycleSprites = useMemo(() => {
    const byName = new Map(activeHdSprites.map((s) => [s.name, s]));
    const resolved = activeCycle.poses
      .map((name) => byName.get(name))
      .filter((s): s is GeneratedSpriteAsset => Boolean(s));
    return resolved.length > 0 ? resolved : activeHdSprites.slice(0, 4);
  }, [activeHdSprites, activeCycle]);

  useEffect(() => {
    if (!isPlayingCycle || cycleSprites.length <= 1) return;
    const timer = window.setInterval(() => {
      setCycleFrameIdx((prev) => (prev + 1) % cycleSprites.length);
    }, 220);
    return () => window.clearInterval(timer);
  }, [isPlayingCycle, cycleSprites.length]);

  const inspectedSprite = useMemo(() => {
    if (activeHdSprites.length === 0) return null;
    if (isPlayingCycle && cycleSprites.length > 0) {
      return cycleSprites[cycleFrameIdx % cycleSprites.length];
    }
    return (
      activeHdSprites.find((s) => s.name === selectedPoseName) || activeHdSprites[0]
    );
  }, [activeHdSprites, isPlayingCycle, cycleSprites, cycleFrameIdx, selectedPoseName]);

  const handleDownloadZip = async (order: Order) => {
    setDownloadingId(order.id);
    setDownloadError(null);
    try {
      // Omit rawSheets debug previews from ZIP packaging request to keep payload lightweight
      const { rawSheets: _omitRawSheets, ...packageOrder } = order;
      void _omitRawSheets;
      const adminToken = await getSupabaseSessionAccessToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (adminToken) {
        headers.Authorization = `Bearer ${adminToken}`;
      }
      const response = await fetch('/api/pipeline/package', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          orderId: order.id,
          accessToken: order.accessToken,
          order: packageOrder,
        }),
      });
      if (!response.ok) {
        throw new Error(
          await extractApiErrorMessage(response, 'Falha ao gerar o pacote ZIP.')
        );
      }
      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      if (contentType.includes('text/html') || contentType.includes('application/json')) {
        throw new Error(
          await extractApiErrorMessage(
            response,
            'O servidor retornou uma resposta inesperada em vez do arquivo ZIP.'
          )
        );
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const rawPetSlug =
        order.packageType === 'duo' && order.pets[1]?.name
          ? `${order.pets[0]?.name || 'PixelPet'} & ${order.pets[1].name}`
          : order.pets[0]?.name || 'PixelPet';
      const safeName =
        rawPetSlug
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/&/g, '-e-')
          .replace(/[^a-zA-Z0-9_-]+/g, '-')
          .replace(/-+/g, '-')
          .replace(/^[-_]+|[-_]+$/g, '')
          .slice(0, 36) || 'PixelPet';
      a.download = `PixelPet-${safeName}-${order.orderNumber}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'Erro ao baixar o pacote ZIP.');
    } finally {
      setDownloadingId(null);
    }
  };

  if (orders.length === 0) {
    return (
      <section className="max-w-4xl mx-auto px-6 py-16">
        <div className="bg-[#FFFDF9] border border-[#ECE2D0] rounded-2xl p-10 text-center">
          <Package className="w-8 h-8 text-[#63564D] mx-auto mb-3" />
          <h1 className="font-display text-2xl font-semibold text-[#2A211C]">
            Você ainda não criou nenhum Pixel Pet
          </h1>
          <p className="text-sm text-[#63564D] mt-2 max-w-md mx-auto">
            Configure seu bichinho em poucos passos para acompanhar a geração dos sprites em alta definição 16-bit/32-bit e baixar o pacote Windows.
          </p>
          <button
            type="button"
            onClick={onStartNewOrder}
            className="mt-6 px-5 py-2.5 text-sm font-semibold text-white bg-[#E06D4D] hover:bg-[#CC5B3C] rounded-lg transition-colors"
          >
            Criar meu primeiro Pixel Pet
          </button>
        </div>
      </section>
    );
  }

  const pet1 = activeOrder?.pets[0];
  const palette1 =
    activeOrder?.palette || (pet1 ? DEFAULT_PALETTES[pet1.animalType] : DEFAULT_PALETTES.gato);
  const hasHdSprites = activeHdSprites.length > 0;
  const hasPet2Hd = Boolean(effectiveGeneratedSprites?.pet2?.length);

  return (
    <section className="max-w-6xl mx-auto px-6 py-10 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#2A211C] tracking-tight">
            Acompanhamento de Pedidos
          </h1>
          <p className="text-sm text-[#63564D] mt-1">
            Fábrica automática 16-bit/32-bit HD em tempo real, inspeção de recorte em fundo preto e claro e download do pacote Windows.
          </p>
        </div>
        <button
          type="button"
          onClick={onStartNewOrder}
          className="px-4 py-2 text-sm font-semibold text-white bg-[#2A211C] hover:bg-[#272B36] rounded-lg transition-colors"
        >
          Criar novo Pet
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Order list sidebar */}
        <div className="lg:col-span-4 space-y-2.5">
          {orders.map((ord) => {
            const isSelected = activeOrder?.id === ord.id;
            return (
              <button
                key={ord.id}
                type="button"
                onClick={() => {
                  onSelectOrder(ord.id);
                  setActivePetTab('pet1');
                  setIsPlayingCycle(false);
                }}
                className={`w-full p-4 rounded-xl border text-left transition-colors ${
                  isSelected
                    ? 'bg-[#FFFDF9] border-[#2A211C]'
                    : 'bg-[#FFFDF9] border-[#ECE2D0] hover:border-[#98A2B3]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-[#2A211C]">
                    {ord.orderNumber}
                  </span>
                  <span className="font-mono text-xs text-[#63564D] tabular-nums">
                    {formatBRL(ord.totalAmount)}
                  </span>
                </div>
                <p className="text-sm font-semibold text-[#2A211C] mt-1">
                  {ord.pets.map((p) => p.name).join(' & ')}
                </p>
                <p className="text-xs text-[#63564D] mt-1">
                  {!isOrderPaymentApproved(ord)
                    ? isOrderCancelledOrRejected(ord)
                      ? ord.status === 'cancelled' || ord.paymentStatus === 'cancelled'
                        ? 'Pedido cancelado'
                        : 'Pagamento não aprovado'
                      : 'Aguardando pagamento'
                    : ord.status === 'ready'
                      ? 'Pronto para download'
                      : ord.status === 'error'
                        ? 'Falha na geração'
                        : `Etapa ${Math.min(5, Math.max(1, Math.ceil(ord.pipelineStep)))}/5 em andamento`}
                  {ord.couponCode ? ` · Cupom ${ord.couponCode}` : ''}
                </p>
              </button>
            );
          })}
        </div>

        {/* Active Order Pipeline Detail */}
        {activeOrder && pet1 && (
          <div className="lg:col-span-8 bg-[#FFFDF9] border border-[#ECE2D0] rounded-2xl p-6 sm:p-8 space-y-7">
            <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-[#ECE2D0]">
              <div>
                <p className="font-mono text-xs text-[#63564D]">
                  Pedido {activeOrder.orderNumber} · {activeOrder.customerEmail}
                  {activeOrder.isLocalDemo
                    ? ' · Sessão local (entre com Google para salvar na nuvem)'
                    : ''}
                </p>
                <h2 className="font-display text-2xl font-semibold text-[#2A211C] mt-1">
                  {activeOrder.pets.map((p) => p.name).join(' & ')}
                </h2>
                <p className="text-xs text-[#63564D] mt-1">
                  {activeOrder.packageType === 'duo'
                    ? 'Pacote Dupla (2 pets)'
                    : 'Pacote Individual'}{' '}
                  · {pet1.animalType} · Perfil {pet1.personality}
                </p>
              </div>

              {isOrderPaymentApproved(activeOrder) && activeOrder.status === 'ready' && (
                <button
                  type="button"
                  disabled={downloadingId === activeOrder.id}
                  onClick={() => void handleDownloadZip(activeOrder)}
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
                >
                  {downloadingId === activeOrder.id ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  Baixar Desktop Pet (.zip)
                </button>
              )}
            </div>

            {downloadError && (
              <div
                role="alert"
                className="p-3.5 text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg"
              >
                {downloadError}
              </div>
            )}

            {/* Mobile & Tablet Interactive PWA Delivery Card */}
            {isOrderPaymentApproved(activeOrder) && activeOrder.status === 'ready' && (
              <div
                data-testid="order-pwa-delivery-card"
                className="p-5 sm:p-6 rounded-2xl bg-[#FAF5EB] border border-[#E6D6BE] flex flex-col md:flex-row items-center gap-5"
              >
                {activeOrder.pwaToken ? (
                  <>
                    <div className="flex flex-col items-center shrink-0">
                      <QrCodeImage
                        value={`${typeof window !== 'undefined' ? window.location.origin : ''}/pwa/${activeOrder.pwaToken}`}
                        size={140}
                        alt={`QR Code para abrir ${activeOrder.pets.map((p) => p.name).join(' & ')} no celular`}
                      />
                      <p className="text-[11px] text-[#63564D] mt-2 text-center max-w-[160px] leading-snug">
                        Aponte a câmera do seu celular para abrir na hora
                      </p>
                    </div>

                    <div className="flex-1 space-y-3 text-center md:text-left">
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FBEAE3] text-[#CC5B3C] text-[11px] font-bold">
                        <Smartphone className="w-3.5 h-3.5" />
                        Incluso no seu pedido (Android, iPhone e iPad)
                      </div>
                      <h3 className="font-display text-lg font-bold text-[#2A211C] leading-snug">
                        Tenha seu Pet no Celular e Tablet
                      </h3>
                      <p className="text-xs text-[#63564D] leading-relaxed">
                        Abra a versão interativa com os sprites HD do seu pedido em tela cheia, adicione como ícone na Tela de Início e brinque até offline.
                      </p>

                      <div className="flex flex-wrap items-center justify-center md:justify-start gap-2.5 pt-1">
                        <a
                          href={`/pwa/${activeOrder.pwaToken}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold text-white bg-[#E06D4D] hover:bg-[#CC5B3C] rounded-xl transition-colors shadow-xs"
                        >
                          <Smartphone className="w-3.5 h-3.5" />
                          Abrir no Celular / Tablet
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>

                        <button
                          type="button"
                          onClick={() =>
                            void handleCopyPwaLink(
                              activeOrder.id,
                              `${window.location.origin}/pwa/${activeOrder.pwaToken}`
                            )
                          }
                          className={`inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold rounded-xl border transition-colors cursor-pointer ${
                            copiedPwaOrderId === activeOrder.id
                              ? 'bg-[#16A34A] border-[#16A34A] text-white'
                              : 'bg-[#FFFDF9] hover:bg-[#F4EAD8] border-[#DFCEB2] text-[#2A211C]'
                          }`}
                        >
                          {copiedPwaOrderId === activeOrder.id ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              Link copiado!
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              Copiar link do meu pet
                            </>
                          )}
                        </button>
                      </div>

                      <div className="pt-0.5">
                        <button
                          type="button"
                          onClick={() => setPwaGuideOpen(true)}
                          className="text-xs font-semibold text-[#5A4636] hover:text-[#E06D4D] underline underline-offset-2 cursor-pointer"
                        >
                          Como adicionar à Tela de Início (Android e iPhone)
                        </button>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="flex-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <p className="font-display text-sm font-bold text-[#2A211C] flex items-center gap-2">
                        <Smartphone className="w-4 h-4 text-[#E06D4D]" />
                        Tenha seu Pet no Celular e Tablet
                      </p>
                      <p className="text-xs text-[#63564D]">
                        Clique em atualizar para sincronizar o link exclusivo e o QR Code do seu PixelPet no celular.
                      </p>
                    </div>
                    {onCheckPaymentStatus && (
                      <button
                        type="button"
                        disabled={checkingPaymentOrderId === activeOrder.id}
                        onClick={() => void onCheckPaymentStatus(activeOrder)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-[#E06D4D] bg-[#FFFDF9] hover:bg-[#F4EAD8] border border-[#DFCEB2] rounded-xl whitespace-nowrap cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Sincronizar link mobile
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            <PwaInstallGuideModal
              open={pwaGuideOpen}
              onClose={() => setPwaGuideOpen(false)}
              petName={activeOrder.pets.map((p) => p.name).join(' & ')}
            />

            {/* HARD PAYMENT GATE: While paymentStatus !== 'approved', lock Sprite Factory & show Pix / Card Mercado Pago flow */}
            {!isOrderPaymentApproved(activeOrder) && (
              <div className="space-y-5">
                {activeOrder.paymentReturnState === 'success' && (
                  <div className="p-3.5 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] text-xs text-[#065F46] flex items-center gap-2.5">
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    <span>
                      Retorno do Mercado Pago recebido! Estamos confirmando a aprovação do seu pagamento para liberar a produção...
                    </span>
                  </div>
                )}

                {activeOrder.paymentReturnState === 'failure' && (
                  <div className="p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B] flex items-center gap-2.5">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>
                      O pagamento no Mercado Pago não foi finalizado. Você pode tentar novamente abaixo ou gerar um novo pedido.
                    </span>
                  </div>
                )}

                {isOrderCancelledOrRejected(activeOrder) ? (
                  <div
                    role="alert"
                    className="p-6 rounded-2xl bg-[#FEF2F2] border border-[#FECACA] space-y-4"
                  >
                    <div className="flex items-start gap-3">
                      <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                      <div>
                        <h3 className="text-base font-semibold text-red-900">
                          {activeOrder.paymentStatus === 'refunded'
                            ? 'Pedido estornado'
                            : activeOrder.paymentStatus === 'rejected'
                              ? 'Pagamento recusado'
                              : 'Pedido cancelado'}
                        </h3>
                        <p className="text-xs text-red-800 mt-1 leading-relaxed">
                          {activeOrder.paymentStatus === 'refunded'
                            ? 'O pagamento deste pedido foi estornado e a produção dos sprites foi encerrada.'
                            : activeOrder.paymentStatus === 'rejected'
                              ? 'O pagamento não foi aprovado pelo Mercado Pago. Você pode remover este pedido e tentar novamente.'
                              : 'Este pedido foi cancelado e o QR Code/cobrança não é mais válido. Remova-o para criar um novo Pixel Pet.'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (onRemoveOrderAndStartNew) {
                          onRemoveOrderAndStartNew(activeOrder.id);
                        } else {
                          onStartNewOrder();
                        }
                      }}
                      className="px-4 py-2.5 text-xs font-semibold text-white bg-[#2A211C] hover:bg-[#272B36] rounded-lg transition-colors"
                    >
                      Remover este pedido e criar novo Pet
                    </button>
                  </div>
                ) : (
                  <div className="p-6 rounded-2xl bg-[#FAF5EB] border border-[#ECE2D0] space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#ECE2D0]">
                      <div className="flex items-center gap-2.5">
                        <span className="w-8 h-8 rounded-lg bg-[#FEF3C7] text-[#B45309] flex items-center justify-center shrink-0">
                          {activeOrder.paymentMethod === 'pix' ? (
                            <QrCode className="w-4 h-4" />
                          ) : (
                            <CreditCard className="w-4 h-4" />
                          )}
                        </span>
                        <div>
                          <p className="text-sm font-semibold text-[#2A211C] flex items-center gap-2">
                            <span>Aguardando pagamento...</span>
                            <Loader2 className="w-3.5 h-3.5 text-[#E06D4D] animate-spin" />
                          </p>
                          <p className="text-xs text-[#63564D]">
                            A fábrica de sprites é liberada automaticamente assim que o Mercado Pago confirmar.
                          </p>
                        </div>
                      </div>
                      <span className="font-mono text-base font-semibold text-[#2A211C] tabular-nums">
                        {formatBRL(activeOrder.totalAmount)}
                      </span>
                    </div>

                    {/* PIX TRANSPARENT VIEW */}
                    {activeOrder.paymentMethod === 'pix' && (
                      <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
                        <div className="md:col-span-5 flex flex-col items-center">
                          <div className="p-3 bg-[#FFFDF9] rounded-xl border border-[#D0D5DD] shadow-sm">
                            {activeOrder.pix?.qrCodeBase64 ? (
                              <img
                                src={`data:image/png;base64,${activeOrder.pix.qrCodeBase64}`}
                                alt="QR Code Pix Mercado Pago"
                                className="w-48 h-48 object-contain"
                              />
                            ) : (
                              <div className="w-48 h-48 flex flex-col items-center justify-center text-xs text-[#63564D] text-center p-4 bg-[#FAF5EB] rounded-lg">
                                <QrCode className="w-8 h-8 mb-2 text-[#98A2B3]" />
                                QR Code Pix indisponível — utilize o código Copia e Cola ou verifique o pagamento.
                              </div>
                            )}
                          </div>
                          <p className="text-[11px] text-[#63564D] mt-2 text-center">
                            Escaneie pelo app do seu banco
                          </p>
                        </div>

                        <div className="md:col-span-7 space-y-3.5">
                          <div>
                            <label
                              htmlFor="pix-copia-cola-box"
                              className="block text-xs font-semibold text-[#2A211C] mb-1.5"
                            >
                              Pix Copia e Cola
                            </label>
                            <textarea
                              id="pix-copia-cola-box"
                              readOnly
                              rows={3}
                              value={activeOrder.pix?.qrCode || ''}
                              onFocus={(e) => e.currentTarget.select()}
                              className="w-full p-2.5 text-[11px] font-mono text-[#2A211C] bg-[#FFFDF9] border border-[#D0D5DD] rounded-lg resize-none"
                            />
                          </div>

                          <div className="flex flex-wrap items-center gap-2.5">
                            <button
                              type="button"
                              disabled={!activeOrder.pix?.qrCode}
                              onClick={() =>
                                void handleCopyPixCode(
                                  activeOrder.id,
                                  activeOrder.pix?.qrCode || ''
                                )
                              }
                              className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg transition-colors ${
                                copiedPixOrderId === activeOrder.id
                                  ? 'bg-[#16A34A] text-white'
                                  : 'bg-[#2A211C] hover:bg-[#272B36] text-white disabled:opacity-50'
                              }`}
                            >
                              {copiedPixOrderId === activeOrder.id ? (
                                <>
                                  <Check className="w-3.5 h-3.5" />
                                  Código Pix copiado!
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5" />
                                  Copiar código Pix (Copia e Cola)
                                </>
                              )}
                            </button>

                            {onCheckPaymentStatus && (
                              <button
                                type="button"
                                disabled={checkingPaymentOrderId === activeOrder.id}
                                onClick={() => void onCheckPaymentStatus(activeOrder)}
                                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-[#E06D4D] bg-[#FFFDF9] hover:bg-[#FBF0E4] border border-[#E06D4D]/30 rounded-lg transition-colors disabled:opacity-60"
                              >
                                {checkingPaymentOrderId === activeOrder.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <RefreshCw className="w-3.5 h-3.5" />
                                )}
                                Já paguei, verificar agora
                              </button>
                            )}
                          </div>

                          {isSafeMercadoPagoUrl(activeOrder.pix?.ticketUrl) && (
                            <a
                              href={activeOrder.pix?.ticketUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#E06D4D] hover:underline"
                            >
                              Abrir tela de pagamento no Mercado Pago
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}

                          <p className="text-[11px] text-[#63564D] flex items-center gap-1.5">
                            <Clock className="w-3.5 h-3.5 shrink-0" />
                            Verificação automática ativa a cada 4 segundos.
                          </p>
                        </div>
                      </div>
                    )}

                    {/* CARD CHECKOUT PRO VIEW */}
                    {activeOrder.paymentMethod === 'card' && (
                      <div className="space-y-4">
                        <p className="text-sm text-[#63564D] leading-relaxed">
                          Clique no botão abaixo para concluir o pagamento no ambiente seguro do <strong>Mercado Pago (Checkout Pro)</strong>. Assim que o cartão for aprovado, você voltará automaticamente para esta página e a fábrica de sprites será liberada.
                        </p>

                        <div className="flex flex-wrap items-center gap-3">
                          {isSafeMercadoPagoUrl(activeOrder.checkoutUrl) ? (
                            <a
                              href={activeOrder.checkoutUrl}
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#E06D4D] hover:bg-[#CC5B3C] rounded-lg transition-colors"
                            >
                              <ShieldCheck className="w-4 h-4" />
                              Ir para pagamento seguro (Mercado Pago)
                              <ExternalLink className="w-4 h-4" />
                            </a>
                          ) : (
                            <span className="text-xs text-red-700">
                              Link de pagamento indisponível. Clique em verificar ou crie um novo pedido.
                            </span>
                          )}

                          {onCheckPaymentStatus && (
                            <button
                              type="button"
                              disabled={checkingPaymentOrderId === activeOrder.id}
                              onClick={() => void onCheckPaymentStatus(activeOrder)}
                              className="inline-flex items-center gap-1.5 px-4 py-3 text-xs font-semibold text-[#2A211C] bg-[#FFFDF9] hover:bg-[#F1F3F5] border border-[#D0D5DD] rounded-lg transition-colors disabled:opacity-60"
                            >
                              {checkingPaymentOrderId === activeOrder.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <RefreshCw className="w-3.5 h-3.5" />
                              )}
                              Já paguei, verificar agora
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {cancelOrderError && (
                      <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                        {cancelOrderError}
                      </p>
                    )}

                    <div className="pt-3 border-t border-[#ECE2D0] flex flex-wrap items-center justify-between gap-3 text-xs text-[#63564D]">
                      <div className="flex items-center gap-2">
                        <Lock className="w-3.5 h-3.5 text-[#63564D] shrink-0" />
                        <span>
                          Fábrica de sprites e download do pacote Windows bloqueados até a confirmação oficial do pagamento.
                        </span>
                      </div>

                      {onCancelOrder && (
                        <button
                          type="button"
                          disabled={cancellingOrderId === activeOrder.id}
                          onClick={() => void onCancelOrder(activeOrder)}
                          className="text-xs font-medium text-[#667085] hover:text-red-700 underline underline-offset-2 transition-colors disabled:opacity-50 whitespace-nowrap"
                        >
                          {cancellingOrderId === activeOrder.id
                            ? 'Cancelando...'
                            : 'Cancelar pedido'}
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* APPROVED PAYMENT: Unlock Sprite Factory Progress & Controls */}
            {isOrderPaymentApproved(activeOrder) && (
              <>
                <div className="p-3.5 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] flex flex-wrap items-center justify-between gap-2 text-xs text-[#065F46]">
                  <div className="flex items-center gap-2 font-medium">
                    <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0" />
                    <span>Pagamento confirmado! Produção do seu Desktop Pet liberada.</span>
                  </div>
                  {typeof activeOrder.generationAttempts === 'number' &&
                    typeof activeOrder.maxGenerationAttempts === 'number' && (
                      <span className="font-mono text-[11px] text-[#047857]">
                        Gerações: {activeOrder.generationAttempts}/{activeOrder.maxGenerationAttempts}
                      </span>
                    )}
                </div>

                {(() => {
                  const isGeneratingActive = generatingOrderId === activeOrder.id;
                  const isInterruptedStall =
                    !isGeneratingActive &&
                    activeOrder.status !== 'ready' &&
                    activeOrder.status !== 'error';
                  const dynamicStages = buildDynamicPipelineStages(activeOrder);

                  return (
                    <>
                      {activeOrder.status === 'error' && (
                        <div
                          role="alert"
                          className="p-4 rounded-xl bg-red-50 border border-red-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-red-900">
                              Ops! Tivemos uma pequena pausa na criação do seu pet
                            </p>
                            <p className="text-xs text-red-800 mt-1 leading-relaxed">
                              {formatFriendlyPipelineError(activeOrder.errorMessage)}
                            </p>
                          </div>
                          {onRetryOrder && (
                            <button
                              type="button"
                              disabled={isGeneratingActive}
                              onClick={() => void onRetryOrder(activeOrder)}
                              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 sm:py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-lg disabled:opacity-60 shrink-0 cursor-pointer"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              Tentar novamente
                            </button>
                          )}
                        </div>
                      )}

                      {isInterruptedStall && onRetryOrder && (
                        <div
                          role="status"
                          className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-amber-900">
                              Geração pausada ou interrompida
                            </p>
                            <p className="text-xs text-amber-800 mt-1 leading-relaxed">
                              Clique abaixo para retomar a geração sem perder as etapas já concluídas.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => void onRetryOrder(activeOrder)}
                            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 sm:py-2 text-xs font-semibold text-white bg-[#E06D4D] hover:bg-[#CC5B3C] rounded-lg shrink-0 cursor-pointer"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            Tentar novamente
                          </button>
                        </div>
                      )}

                      {/* Real-time dynamic 5-step progress tracker */}
                      <div>
                        <div className="flex items-center justify-between gap-3 text-xs text-[#63564D] mb-2">
                          <span>
                            {activeOrder.status === 'error'
                              ? 'Geração pausada. Clique em "Tentar novamente" para continuar de onde parou.'
                              : activeOrder.pipelineStatusMessage || 'Progresso da Fábrica Automática HD'}
                          </span>
                          <span className="font-mono tabular-nums font-semibold text-[#2A211C] shrink-0">
                            {Math.min(100, Math.round((activeOrder.pipelineStep / 5) * 100))}%
                          </span>
                        </div>
                        <div className="w-full h-2 bg-[#F1F3F5] rounded-full overflow-hidden mb-5">
                          <div
                            className={`h-full transition-all duration-500 ${
                              activeOrder.status === 'error' ? 'bg-red-500' : 'bg-[#E06D4D]'
                            }`}
                            style={{ width: `${Math.min(100, (activeOrder.pipelineStep / 5) * 100)}%` }}
                          />
                        </div>

                        <ol className="space-y-2.5">
                          {dynamicStages.map((stage) => {
                            const done = activeOrder.pipelineStep >= stage.step;
                            const current =
                              isGeneratingActive &&
                              activeOrder.pipelineStep >= stage.step - 1 &&
                              activeOrder.pipelineStep < stage.step &&
                              activeOrder.status !== 'error' &&
                              activeOrder.status !== 'ready';
                            return (
                              <li
                                key={stage.step}
                                className={`flex items-center gap-3 text-sm ${
                                  done
                                    ? 'text-[#2A211C] font-medium'
                                    : current
                                      ? 'text-[#E06D4D] font-medium'
                                      : 'text-[#98A2B3]'
                                }`}
                              >
                                <span
                                  className={`w-5 h-5 rounded-full flex items-center justify-center text-xs shrink-0 ${
                                    done
                                      ? 'bg-[#16A34A] text-white'
                                      : current
                                        ? 'bg-[#E06D4D]/15 text-[#E06D4D]'
                                        : 'bg-[#F1F3F5] text-[#98A2B3]'
                                  }`}
                                >
                                  {done ? (
                                    <Check className="w-3 h-3" />
                                  ) : current ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    stage.step
                                  )}
                                </span>
                                <span>{stage.label}</span>
                              </li>
                            );
                          })}
                        </ol>
                      </div>
                    </>
                  );
                })()}
              </>
            )}

            {/* AI Character Sheet + Extracted Palette */}
            {isOrderPaymentApproved(activeOrder) && activeOrder.characterSheet && (
              <div className="pt-5 border-t border-[#ECE2D0] space-y-3">
                <h3 className="text-sm font-semibold text-[#2A211C]">
                  Character Sheet gerado pela IA
                </h3>
                <p className="text-sm text-[#63564D] leading-relaxed bg-[#FAF5EB] p-4 rounded-xl border border-[#ECE2D0]">
                  {activeOrder.characterSheet}
                </p>
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  {Object.entries(palette1)
                    .filter(([k]) => k !== 'pattern')
                    .map(([key, hex]) => (
                      <div key={key} className="flex items-center gap-1.5 text-xs text-[#63564D]">
                        <span
                          className="w-3.5 h-3.5 rounded border border-black/15"
                          style={{ backgroundColor: String(hex) }}
                        />
                        <span className="font-mono text-[11px]">{String(hex)}</span>
                      </div>
                    ))}
                </div>

                {activeSpeciesProfile && (
                  <div className="p-3.5 rounded-xl bg-[#FAF5EB] border border-[#ECE2D0] flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="space-y-0.5">
                      <p className="font-semibold text-[#2A211C]">
                        Perfil de Espécie: {activeSpeciesProfile.speciesLabel}
                      </p>
                      <p className="text-[#63564D]">
                        Locomoção:{' '}
                        <span className="font-mono text-[#2A211C]">
                          {activeSpeciesProfile.locomotionType}
                        </span>{' '}
                        · Velocidade {Math.round(activeSpeciesProfile.speedMultiplier * 100)}% ·
                        Brinquedo: {activeSpeciesProfile.toyLabelPt}
                      </p>
                    </div>
                    <div className="font-mono text-[11px] text-[#63564D]">
                      Sons: {activeSpeciesProfile.sounds.happy} / {activeSpeciesProfile.sounds.action}
                    </div>
                  </div>
                )}

                {(activeVisualTraits.length > 0 || activeCustomActions.length > 0) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                    {activeVisualTraits.length > 0 && (
                      <div className="p-3.5 rounded-xl bg-[#FAF5EB] border border-[#ECE2D0]">
                        <p className="text-[11px] font-semibold text-[#2A211C] uppercase tracking-wide">
                          Detalhes visuais aplicados nas 3 folhas
                        </p>
                        <ul className="mt-1.5 space-y-1 text-xs text-[#63564D]">
                          {activeVisualTraits.map((trait, idx) => (
                            <li key={`${trait}-${idx}`}>• {trait}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {activeCustomActions.length > 0 && (
                      <div className="p-3.5 rounded-xl bg-[#EEF2FF]/60 border border-[#E06D4D]/20">
                        <p className="text-[11px] font-semibold text-[#CC5B3C] uppercase tracking-wide">
                          Truques exclusivos do pedido ({activeCustomActions.length})
                        </p>
                        <ul className="mt-1.5 space-y-1 text-xs text-[#1E3A8A]">
                          {activeCustomActions.map((act) => (
                            <li key={act.id} className="flex items-center justify-between gap-2">
                              <span className="font-medium">• {act.label}</span>
                              <span className="font-mono text-[10px] text-[#E06D4D]">
                                {act.id}_1 / {act.id}_2
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Real Generated HD Sprites Preview (Dark + Light Cutout Verification) */}
            {isOrderPaymentApproved(activeOrder) && hasHdSprites && inspectedSprite && (
              <div className="pt-5 border-t border-[#ECE2D0] space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-[#2A211C]">
                      Prévia Real dos Sprites HD (Recorte em Fundo Preto × Fundo Claro)
                    </h3>
                    <p className="text-xs text-[#63564D] mt-0.5">
                      {activeOrder.spriteMetrics
                        ? `${activeOrder.spriteMetrics.frameWidth}×${activeOrder.spriteMetrics.frameHeight}px PNG transparente · bottom_y ${activeOrder.spriteMetrics.bottomY}px · RGBA(0,0,0,0) anti-halo · ${activeHdSprites.length} poses`
                        : `220×180px PNG transparente · RGBA(0,0,0,0) anti-halo · ${activeHdSprites.length} poses`}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {activeRawSheets.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowRawDebugSheets((v) => !v)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-[#63564D] hover:text-[#2A211C] bg-[#FAF5EB] hover:bg-[#F1F3F5] border border-[#ECE2D0] rounded-lg transition-colors"
                      >
                        {showRawDebugSheets ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                        {showRawDebugSheets
                          ? 'Ocultar folhas originais (debug)'
                          : 'Ver folhas originais (debug)'}
                      </button>
                    )}

                    {hasPet2Hd && activeOrder.pets[1] && (
                      <div className="flex items-center gap-1 p-1 bg-[#F1F3F5] rounded-lg">
                        <button
                          type="button"
                          onClick={() => {
                            setActivePetTab('pet1');
                            setIsPlayingCycle(false);
                          }}
                          className={`px-2.5 py-1 text-xs font-medium rounded-md ${
                            activePetTab === 'pet1'
                              ? 'bg-[#FFFDF9] text-[#2A211C] shadow-sm'
                              : 'text-[#63564D]'
                          }`}
                        >
                          Pet 1: {pet1.name}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setActivePetTab('pet2');
                            setIsPlayingCycle(false);
                          }}
                          className={`px-2.5 py-1 text-xs font-medium rounded-md ${
                            activePetTab === 'pet2'
                              ? 'bg-[#FFFDF9] text-[#2A211C] shadow-sm'
                              : 'text-[#63564D]'
                          }`}
                        >
                          Pet 2: {activeOrder.pets[1].name}
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Collapsible Debug Inspection Panel: Raw Uncropped Sheets Before Island Slicing */}
                {showRawDebugSheets && activeRawSheets.length > 0 && (
                  <div className="rounded-xl border border-[#ECE2D0] bg-[#FAF5EB] p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h4 className="text-xs font-semibold text-[#2A211C]">
                          Inspeção das Folhas Originais (antes do recorte por ilhas)
                        </h4>
                        <p className="text-[11px] text-[#63564D]">
                          Folhas brutas retornadas pelo modelo de imagem antes da remoção de chroma-key e detecção de componentes conectados.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowRawDebugSheets(false)}
                        className="text-[11px] font-medium text-[#63564D] hover:text-[#2A211C]"
                      >
                        Fechar
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      {activeRawSheets.map((rawSheet) => (
                        <div
                          key={rawSheet.sheet}
                          className="rounded-lg border border-[#ECE2D0] bg-[#FFFDF9] overflow-hidden"
                        >
                          <div className="px-3 py-2 border-b border-[#ECE2D0] bg-[#FAF5EB]">
                            <p className="text-[11px] font-semibold text-[#2A211C] truncate">
                              {rawSheet.label}
                            </p>
                            <p className="font-mono text-[10px] text-[#63564D] mt-0.5">
                              {rawSheet.detectedIslands !== undefined
                                ? `${rawSheet.detectedIslands}/${rawSheet.expectedCount ?? 12} ilhas`
                                : 'Folha bruta'}
                              {rawSheet.detectedBgHex ? ` · BG ${rawSheet.detectedBgHex}` : ''}
                              {rawSheet.model ? ` · ${rawSheet.model}` : ''}
                            </p>
                          </div>
                          <div className="p-2 bg-[#2A211C]">
                            <img
                              src={rawSheet.dataUrl}
                              alt={`Folha original bruta — ${rawSheet.label}`}
                              className="w-full h-auto rounded object-contain select-none"
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Interactive Web Simulator using the real newly generated HD sprites */}
                <OrderSpriteSimulator
                  petName={
                    activePetTab === 'pet2' && activeOrder.pets[1]
                      ? activeOrder.pets[1].name
                      : pet1.name
                  }
                  species={
                    activePetTab === 'pet2' && activeOrder.pets[1]
                      ? activeOrder.pets[1].animalType
                      : pet1.animalType
                  }
                  personality={
                    activePetTab === 'pet2' && activeOrder.pets[1]
                      ? activeOrder.pets[1].personality
                      : pet1.personality
                  }
                  sprites={activeHdSprites}
                  customActions={activeCustomActions}
                  speciesProfile={activeSpeciesProfile}
                  partnerName={
                    activePetTab === 'pet1' && hasPet2Hd ? activeOrder.pets[1]?.name : undefined
                  }
                  partnerSprites={
                    activePetTab === 'pet1' && hasPet2Hd
                      ? effectiveGeneratedSprites?.pet2
                      : undefined
                  }
                />

                {/* Enlarged Side-by-Side Dark (#000000) vs Light (#FFFFFF) Cutout Inspector */}
                <div className="rounded-xl border border-[#ECE2D0] overflow-hidden">
                  <div className="px-4 py-2.5 bg-[#FAF5EB] border-b border-[#ECE2D0] flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold text-[#2A211C]">
                        {inspectedSprite.name}.png
                      </span>
                      {customPoseLabelMap.get(inspectedSprite.name) && (
                        <span className="px-2 py-0.5 text-[11px] font-medium text-[#CC5B3C] bg-[#EEF2FF] border border-[#E06D4D]/25 rounded">
                          {customPoseLabelMap.get(inspectedSprite.name)}
                        </span>
                      )}
                      <span className="text-[#63564D] font-mono">
                        ({inspectedSprite.width}×{inspectedSprite.height}px)
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setIsPlayingCycle((v) => !v)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 font-medium text-[#2A211C] bg-[#FFFDF9] border border-[#D0D5DD] hover:border-[#2A211C] rounded-md"
                      >
                        {isPlayingCycle ? (
                          <Pause className="w-3 h-3" />
                        ) : (
                          <Play className="w-3 h-3" />
                        )}
                        {isPlayingCycle ? 'Pausar ciclo' : 'Testar animação'}
                      </button>

                      {isPlayingCycle && (
                        <div className="flex flex-wrap items-center gap-1">
                          {allAnimationCycles.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => {
                                setActiveCycleId(c.id);
                                setCycleFrameIdx(0);
                              }}
                              className={`px-2 py-1 text-[11px] rounded-md ${
                                activeCycleId === c.id
                                  ? 'bg-[#2A211C] text-white'
                                  : 'bg-[#FFFDF9] border border-[#ECE2D0] text-[#63564D]'
                              }`}
                            >
                              {c.label}
                            </button>
                          ))}
                        </div>
                      )}

                      <label className="inline-flex items-center gap-1.5 text-[11px] text-[#63564D] cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={showBaselineGuide}
                          onChange={(e) => setShowBaselineGuide(e.target.checked)}
                          className="rounded border-[#D0D5DD]"
                        />
                        Linha do chão
                      </label>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2">
                    {/* Pure Pitch-Black Monitor Preview */}
                    <div className="relative bg-black p-5 flex flex-col items-center justify-center">
                      <span className="absolute top-2.5 left-3 font-mono text-[10px] text-white/55">
                        Fundo Preto Puro (#000000) — Zero pingos brancos
                      </span>
                      <div className="relative w-full max-w-[260px] aspect-[220/180] flex items-end justify-center mt-4">
                        <img
                          src={inspectedSprite.dataUrl}
                          alt={`Prévia em fundo preto de ${inspectedSprite.name}`}
                          className="w-full h-full object-contain select-none"
                          style={{ imageRendering: 'pixelated' }}
                        />
                        {showBaselineGuide && (
                          <div
                            aria-hidden="true"
                            className="absolute inset-x-0 border-b border-dashed border-emerald-400/50 pointer-events-none"
                            style={{
                              bottom: `${((inspectedSprite.height - inspectedSprite.bottomY) / inspectedSprite.height) * 100}%`,
                            }}
                          />
                        )}
                      </div>
                    </div>

                    {/* Pure White Light Window Preview */}
                    <div className="relative bg-[#FFFDF9] p-5 flex flex-col items-center justify-center border-t sm:border-t-0 sm:border-l border-[#ECE2D0]">
                      <span className="absolute top-2.5 left-3 font-mono text-[10px] text-[#63564D]">
                        Fundo Claro (#FFFFFF) — Contorno 1px nítido
                      </span>
                      <div className="relative w-full max-w-[260px] aspect-[220/180] flex items-end justify-center mt-4">
                        <img
                          src={inspectedSprite.dataUrl}
                          alt={`Prévia em fundo claro de ${inspectedSprite.name}`}
                          className="w-full h-full object-contain select-none"
                          style={{ imageRendering: 'pixelated' }}
                        />
                        {showBaselineGuide && (
                          <div
                            aria-hidden="true"
                            className="absolute inset-x-0 border-b border-dashed border-[#E06D4D]/45 pointer-events-none"
                            style={{
                              bottom: `${((inspectedSprite.height - inspectedSprite.bottomY) / inspectedSprite.height) * 100}%`,
                            }}
                          />
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Full Sprite Sheet Grid Controls */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F1F3F5] rounded-lg text-xs">
                    {(
                      [
                        { id: 'all', label: `Todas (${activeHdSprites.length})` },
                        {
                          id: 'primary',
                          label: `Folha 1 (${activeHdSprites.filter((s) => s.sheet === 'primary').length})`,
                        },
                        ...(activeHdSprites.some((s) => s.sheet === 'gallop')
                          ? [
                              {
                                id: 'gallop' as const,
                                label: `Galope 2x2 (${activeHdSprites.filter((s) => s.sheet === 'gallop').length})`,
                              },
                            ]
                          : []),
                        {
                          id: 'secondary',
                          label: `Folha 2 (${activeHdSprites.filter((s) => s.sheet === 'secondary').length})`,
                        },
                        {
                          id: 'tertiary',
                          label: `Folha 3 (${activeHdSprites.filter((s) => s.sheet === 'tertiary').length})`,
                        },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setSheetFilter(tab.id)}
                        className={`px-2.5 py-1 font-medium rounded-md transition-colors ${
                          sheetFilter === tab.id
                            ? 'bg-[#FFFDF9] text-[#2A211C] shadow-sm'
                            : 'text-[#63564D] hover:text-[#2A211C]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1 p-1 bg-[#F1F3F5] rounded-lg text-xs">
                    {(
                      [
                        { id: 'black', label: 'Fundo Preto' },
                        { id: 'light', label: 'Fundo Claro' },
                        { id: 'split', label: 'Preto / Claro' },
                      ] as const
                    ).map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => setPreviewBgMode(mode.id)}
                        className={`px-2.5 py-1 font-medium rounded-md transition-colors ${
                          previewBgMode === mode.id
                            ? 'bg-[#FFFDF9] text-[#2A211C] shadow-sm'
                            : 'text-[#63564D] hover:text-[#2A211C]'
                        }`}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Clickable Grid of Real 220x180 Transparent PNGs (No Aspect Ratio Distortion) */}
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                  {filteredHdSprites.map((sprite) => {
                    const isSelected = !isPlayingCycle && inspectedSprite.name === sprite.name;
                    const cellBgClass =
                      previewBgMode === 'black'
                        ? 'bg-black text-white/70'
                        : previewBgMode === 'light'
                          ? 'bg-[#FFFDF9] text-[#63564D]'
                          : 'bg-[linear-gradient(90deg,#000000_50%,#FFFFFF_50%)] text-[#2A211C]';

                    return (
                      <button
                        key={`${sprite.sheet}-${sprite.name}`}
                        type="button"
                        onClick={() => {
                          setIsPlayingCycle(false);
                          setSelectedPoseName(sprite.name);
                        }}
                        className={`group rounded-xl border overflow-hidden text-left transition-all ${
                          isSelected
                            ? 'border-[#E06D4D] ring-2 ring-[#E06D4D]/25'
                            : 'border-[#ECE2D0] hover:border-[#98A2B3]'
                        }`}
                      >
                        <div
                          className={`w-full aspect-[220/180] p-2 flex items-end justify-center ${cellBgClass}`}
                        >
                          <img
                            src={sprite.dataUrl}
                            alt={`${pet1.name} — ${sprite.name}`}
                            className="w-full h-full object-contain select-none"
                            style={{ imageRendering: 'pixelated' }}
                          />
                        </div>
                        <div className="px-2.5 py-1.5 bg-[#FAF5EB] border-t border-[#ECE2D0] flex items-center justify-between gap-1.5 text-[11px]">
                          <div className="min-w-0">
                            <span className="block font-mono font-medium text-[#2A211C] truncate">
                              {customPoseLabelMap.get(sprite.name) || sprite.name}
                            </span>
                            {customPoseLabelMap.has(sprite.name) && (
                              <span className="block font-mono text-[9px] text-[#E06D4D] truncate">
                                {sprite.name}.png
                              </span>
                            )}
                          </div>
                          <span className="font-mono text-[10px] text-[#63564D] shrink-0">
                            {sprite.sheet === 'primary'
                              ? 'F1'
                              : sprite.sheet === 'secondary'
                                ? 'F2'
                                : 'F3'}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Legacy Fallback Preview (only for archived orders without generatedSprites) */}
            {isOrderPaymentApproved(activeOrder) && !hasHdSprites && activeOrder.status === 'ready' && (
              <div className="pt-5 border-t border-[#ECE2D0] space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-[#2A211C]">
                    Amostra da Folha de Sprites (pronta para fundo escuro)
                  </h3>
                  <span className="text-xs text-[#63564D] font-mono">
                    RGBA(0,0,0,0) · PNGs no ZIP
                  </span>
                </div>
                <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2.5 bg-[#14171F] p-4 rounded-xl">
                  {LEGACY_PREVIEW_POSES.map((item) => (
                    <div
                      key={item.pose}
                      className="flex flex-col items-center justify-end p-2 rounded-lg bg-[#FFFDF9]/[0.04]"
                    >
                      <PixelSpriteCanvas
                        animalType={pet1.animalType}
                        palette={palette1}
                        pose={item.pose}
                        accessories={pet1.accessories}
                        scale={2}
                        label={`${pet1.name} ${item.label}`}
                      />
                      <span className="mt-1.5 font-mono text-[10px] text-white/60">
                        {item.label}
                      </span>
                    </div>
                  ))}
                </div>

                {activeOrder.packageType === 'duo' && activeOrder.pets[1] && (
                  <div className="flex items-center gap-4 p-4 rounded-xl bg-[#14171F] text-white/80 text-xs">
                    <PixelSpriteCanvas
                      animalType={activeOrder.pets[1].animalType}
                      palette={activeOrder.secondaryPalette || SECONDARY_DUO_PALETTE}
                      pose="happy1"
                      accessories={activeOrder.pets[1].accessories}
                      scale={2}
                      label={`Segundo pet ${activeOrder.pets[1].name}`}
                    />
                    <div>
                      <p className="font-semibold text-white">
                        Pet 2 incluído no ZIP: {activeOrder.pets[1].name}
                      </p>
                      <p className="text-white/65 mt-0.5">
                        Pasta <code className="font-mono">sprites/pet2/</code> e modo Dupla ativado
                        no <code className="font-mono">pet-config.json</code>.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
