import { useState } from 'react';
import { Check, Download, Loader2, Package, RefreshCw } from 'lucide-react';
import { PixelSpriteCanvas } from './PixelSpriteCanvas';
import { DEFAULT_PALETTES, SECONDARY_DUO_PALETTE } from '../lib/defaults';
import { extractApiErrorMessage } from '../lib/httpResponse';
import { formatBRL } from '../lib/pricing';
import type { SpritePoseName } from '../lib/pixelRenderer';
import type { Order } from '../types';

interface OrdersTrackerProps {
  orders: Order[];
  activeOrderId: string | null;
  onSelectOrder: (orderId: string) => void;
  onStartNewOrder: () => void;
  onRetryOrder?: (order: Order) => Promise<void>;
}

const PIPELINE_STAGES = [
  { step: 1, label: 'Analisando fotos do seu pet...' },
  { step: 2, label: 'Desenhando sprites em Pixel Art...' },
  { step: 3, label: 'Recortando e limpando animações...' },
  { step: 4, label: 'Empacotando seu Desktop Pet...' },
  { step: 5, label: 'Pronto! Pacote disponível para download.' },
];

const PREVIEW_POSES: Array<{ pose: SpritePoseName; label: string }> = [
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

export function OrdersTracker({
  orders,
  activeOrderId,
  onSelectOrder,
  onStartNewOrder,
  onRetryOrder,
}: OrdersTrackerProps) {
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const activeOrder = orders.find((o) => o.id === activeOrderId) || orders[0] || null;

  const handleDownloadZip = async (order: Order) => {
    setDownloadingId(order.id);
    setDownloadError(null);
    try {
      const response = await fetch('/api/pipeline/package', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ order }),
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
      const safeName = (order.pets[0]?.name || 'PixelPet').replace(/[^a-zA-Z0-9_-]/g, '');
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
        <div className="bg-white border border-[#E4E6EB] rounded-2xl p-10 text-center">
          <Package className="w-8 h-8 text-[#525866] mx-auto mb-3" />
          <h1 className="font-display text-2xl font-semibold text-[#111318]">
            Você ainda não criou nenhum Pixel Pet
          </h1>
          <p className="text-sm text-[#525866] mt-2 max-w-md mx-auto">
            Configure seu bichinho em poucos passos para acompanhar a geração dos sprites em tempo real e baixar o pacote Windows.
          </p>
          <button
            type="button"
            onClick={onStartNewOrder}
            className="mt-6 px-5 py-2.5 text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg transition-colors"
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

  return (
    <section className="max-w-6xl mx-auto px-6 py-10 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#111318] tracking-tight">
            Acompanhamento de Pedidos
          </h1>
          <p className="text-sm text-[#525866] mt-1">
            Status da fábrica automática de sprites em tempo real e downloads dos seus Desktop Pets.
          </p>
        </div>
        <button
          type="button"
          onClick={onStartNewOrder}
          className="px-4 py-2 text-sm font-semibold text-white bg-[#111318] hover:bg-[#272B36] rounded-lg transition-colors"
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
                onClick={() => onSelectOrder(ord.id)}
                className={`w-full p-4 rounded-xl border text-left transition-colors ${
                  isSelected
                    ? 'bg-white border-[#111318]'
                    : 'bg-white border-[#E4E6EB] hover:border-[#98A2B3]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-[#111318]">
                    {ord.orderNumber}
                  </span>
                  <span className="font-mono text-xs text-[#525866] tabular-nums">
                    {formatBRL(ord.totalAmount)}
                  </span>
                </div>
                <p className="text-sm font-semibold text-[#111318] mt-1">
                  {ord.pets.map((p) => p.name).join(' & ')}
                </p>
                <p className="text-xs text-[#525866] mt-1">
                  {ord.status === 'ready'
                    ? 'Pronto para download'
                    : ord.status === 'error'
                      ? 'Falha na geração'
                      : `Etapa ${ord.pipelineStep}/5 em andamento`}
                  {ord.couponCode ? ` · Cupom ${ord.couponCode}` : ''}
                </p>
              </button>
            );
          })}
        </div>

        {/* Active Order Pipeline Detail */}
        {activeOrder && pet1 && (
          <div className="lg:col-span-8 bg-white border border-[#E4E6EB] rounded-2xl p-6 sm:p-8 space-y-7">
            <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-[#E4E6EB]">
              <div>
                <p className="font-mono text-xs text-[#525866]">
                  Pedido {activeOrder.orderNumber} · {activeOrder.customerEmail}
                  {activeOrder.isLocalDemo ? ' · Sessão local (entre com Google para salvar na nuvem)' : ''}
                </p>
                <h2 className="font-display text-2xl font-semibold text-[#111318] mt-1">
                  {activeOrder.pets.map((p) => p.name).join(' & ')}
                </h2>
                <p className="text-xs text-[#525866] mt-1">
                  {activeOrder.packageType === 'duo' ? 'Pacote Dupla (2 pets)' : 'Pacote Individual'} ·{' '}
                  {pet1.animalType} · Perfil {pet1.personality}
                </p>
              </div>

              {activeOrder.status === 'ready' && (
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
              <div role="alert" className="p-3.5 text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg">
                {downloadError}
              </div>
            )}

            {activeOrder.status === 'error' && (
              <div role="alert" className="p-4 rounded-xl bg-red-50 border border-red-200 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-red-900">
                    A geração encontrou um erro na análise multimodal
                  </p>
                  <p className="text-xs text-red-800 mt-0.5">
                    {activeOrder.errorMessage || 'Tente reprocessar o pedido.'}
                  </p>
                </div>
                {onRetryOrder && (
                  <button
                    type="button"
                    onClick={() => void onRetryOrder(activeOrder)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-lg"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Reprocessar agora
                  </button>
                )}
              </div>
            )}

            {/* Real-time 5-step progress tracker */}
            <div>
              <div className="flex items-center justify-between text-xs text-[#525866] mb-2">
                <span>Progresso da Fábrica Automática</span>
                <span className="font-mono tabular-nums font-semibold text-[#111318]">
                  {Math.min(100, Math.round((activeOrder.pipelineStep / 5) * 100))}%
                </span>
              </div>
              <div className="w-full h-2 bg-[#F1F3F5] rounded-full overflow-hidden mb-5">
                <div
                  className="h-full bg-[#2563EB] transition-all duration-500"
                  style={{ width: `${Math.min(100, (activeOrder.pipelineStep / 5) * 100)}%` }}
                />
              </div>

              <ol className="space-y-2.5">
                {PIPELINE_STAGES.map((stage) => {
                  const done = activeOrder.pipelineStep >= stage.step;
                  const current = activeOrder.pipelineStep === stage.step - 1 && activeOrder.status !== 'error';
                  return (
                    <li
                      key={stage.step}
                      className={`flex items-center gap-3 text-sm ${
                        done ? 'text-[#111318] font-medium' : current ? 'text-[#2563EB] font-medium' : 'text-[#98A2B3]'
                      }`}
                    >
                      <span
                        className={`w-5 h-5 rounded-full flex items-center justify-center text-xs shrink-0 ${
                          done
                            ? 'bg-[#16A34A] text-white'
                            : current
                              ? 'bg-[#2563EB]/15 text-[#2563EB]'
                              : 'bg-[#F1F3F5] text-[#98A2B3]'
                        }`}
                      >
                        {done ? <Check className="w-3 h-3" /> : current ? <Loader2 className="w-3 h-3 animate-spin" /> : stage.step}
                      </span>
                      <span>{stage.label}</span>
                    </li>
                  );
                })}
              </ol>
            </div>

            {/* AI Character Sheet + Extracted Palette */}
            {activeOrder.characterSheet && (
              <div className="pt-5 border-t border-[#E4E6EB] space-y-3">
                <h3 className="text-sm font-semibold text-[#111318]">
                  Character Sheet gerado pela IA
                </h3>
                <p className="text-sm text-[#525866] leading-relaxed bg-[#F8F9FA] p-4 rounded-xl border border-[#E4E6EB]">
                  {activeOrder.characterSheet}
                </p>
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  {Object.entries(palette1)
                    .filter(([k]) => k !== 'pattern')
                    .map(([key, hex]) => (
                      <div key={key} className="flex items-center gap-1.5 text-xs text-[#525866]">
                        <span
                          className="w-3.5 h-3.5 rounded border border-black/15"
                          style={{ backgroundColor: String(hex) }}
                        />
                        <span className="font-mono text-[11px]">{String(hex)}</span>
                      </div>
                    ))}
                </div>
              </div>
            )}

            {/* Sprite Sheet Preview on Dark Wallpaper */}
            {activeOrder.status === 'ready' && (
              <div className="pt-5 border-t border-[#E4E6EB] space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-[#111318]">
                    Amostra da Folha de Sprites (pronta para fundo escuro)
                  </h3>
                  <span className="text-xs text-[#525866] font-mono">RGBA(0,0,0,0) · 35+ PNGs no ZIP</span>
                </div>
                <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2.5 bg-[#14171F] p-4 rounded-xl">
                  {PREVIEW_POSES.map((item) => (
                    <div
                      key={item.pose}
                      className="flex flex-col items-center justify-end p-2 rounded-lg bg-white/[0.04]"
                    >
                      <PixelSpriteCanvas
                        animalType={pet1.animalType}
                        palette={palette1}
                        pose={item.pose}
                        accessories={pet1.accessories}
                        scale={2}
                        label={`${pet1.name} ${item.label}`}
                      />
                      <span className="mt-1.5 font-mono text-[10px] text-white/60">{item.label}</span>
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
                        Pasta <code className="font-mono">sprites/pet2/</code> e modo Dupla ativado no <code className="font-mono">pet-config.json</code>.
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
