import { useMemo, useState } from 'react';
import { Download, Loader2, RefreshCw, Search } from 'lucide-react';
import { computeSalesSummary, extractOrderDateKey, formatBRL } from '../../lib/pricing';
import { extractApiErrorMessage } from '../../lib/httpResponse';
import type { Order, OrderStatus } from '../../types';

interface AdminSalesTabProps {
  orders: Order[];
  loading: boolean;
  onRefresh: () => Promise<void>;
  onReprocessOrder: (order: Order) => Promise<void>;
  onChangeOrderStatus: (order: Order, status: OrderStatus) => Promise<void>;
}

const STATUS_LABELS: Record<OrderStatus, { label: string; color: string }> = {
  queued: { label: 'Na fila', color: 'text-[#525866]' },
  analyzing: { label: 'Analisando IA', color: 'text-[#2563EB]' },
  generating: { label: 'Gerando sprites', color: 'text-[#2563EB]' },
  cleaning: { label: 'Limpeza anti-halo', color: 'text-[#2563EB]' },
  packaging: { label: 'Empacotando ZIP', color: 'text-[#2563EB]' },
  ready: { label: 'Pronto', color: 'text-[#16A34A]' },
  error: { label: 'Erro na IA', color: 'text-[#DC2626]' },
  cancelled: { label: 'Cancelado', color: 'text-[#DC2626]' },
  refunded: { label: 'Reembolsado', color: 'text-[#D97706]' },
};

export function AdminSalesTab({
  orders,
  loading,
  onRefresh,
  onReprocessOrder,
  onChangeOrderStatus,
}: AdminSalesTabProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | OrderStatus>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);

  const summary = useMemo(() => computeSalesSummary(orders), [orders]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((ord) => {
      if (statusFilter !== 'all' && ord.status !== statusFilter) return false;
      if (!q) return true;
      const petsText = ord.pets.map((p) => p.name).join(' ').toLowerCase();
      return (
        ord.orderNumber.toLowerCase().includes(q) ||
        ord.customerName.toLowerCase().includes(q) ||
        ord.customerEmail.toLowerCase().includes(q) ||
        petsText.includes(q) ||
        (ord.couponCode || '').toLowerCase().includes(q)
      );
    });
  }, [orders, search, statusFilter]);

  const maxDailyRevenue = Math.max(1, ...summary.dailyRevenue.map((d) => d.revenue));

  const [downloadError, setDownloadError] = useState<string | null>(null);

  const handleDownloadOrderZip = async (order: Order) => {
    setBusyId(order.id);
    setDownloadError(null);
    try {
      const res = await fetch('/api/pipeline/package', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ order }),
      });
      if (!res.ok) {
        throw new Error(await extractApiErrorMessage(res, 'Falha ao baixar pacote ZIP.'));
      }
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (contentType.includes('text/html') || contentType.includes('application/json')) {
        throw new Error(
          await extractApiErrorMessage(res, 'Resposta inesperada ao baixar arquivo ZIP.')
        );
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `PixelPet-${order.orderNumber}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'Erro ao baixar pacote ZIP.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-semibold text-[#111318]">
            Vendas e Pedidos
          </h2>
          <p className="text-sm text-[#525866] mt-0.5">
            Acompanhe faturamento, uso de cupons, desempenho de pacotes e reprocessamento da IA.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void onRefresh()}
          disabled={loading}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[#111318] bg-white border border-[#E4E6EB] hover:border-[#111318] rounded-lg transition-colors whitespace-nowrap"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Atualizar dados
        </button>
      </div>

      {downloadError && (
        <div role="alert" className="p-3 text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg">
          {downloadError}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E4E6EB] rounded-xl p-5">
          <p className="text-xs text-[#525866]">Receita Líquida</p>
          <p className="font-mono text-2xl font-semibold text-[#111318] tabular-nums mt-1.5">
            {formatBRL(summary.netRevenue)}
          </p>
          <p className="text-xs text-[#525866] mt-1">
            Bruto {formatBRL(summary.grossRevenue)} · Desc. {formatBRL(summary.totalDiscounts)}
          </p>
        </div>

        <div className="bg-white border border-[#E4E6EB] rounded-xl p-5">
          <p className="text-xs text-[#525866]">Pedidos Pagos</p>
          <p className="font-mono text-2xl font-semibold text-[#111318] tabular-nums mt-1.5">
            {summary.paidOrders}
          </p>
          <p className="text-xs text-[#525866] mt-1">
            Total registrado: {summary.totalOrders} pedidos
          </p>
        </div>

        <div className="bg-white border border-[#E4E6EB] rounded-xl p-5">
          <p className="text-xs text-[#525866]">Ticket Médio</p>
          <p className="font-mono text-2xl font-semibold text-[#111318] tabular-nums mt-1.5">
            {formatBRL(summary.averageTicket)}
          </p>
          <p className="text-xs text-[#525866] mt-1">
            Pacote Dupla: {summary.duoSharePercent}% dos pedidos
          </p>
        </div>

        <div className="bg-white border border-[#E4E6EB] rounded-xl p-5">
          <p className="text-xs text-[#525866]">Uso de Cupons</p>
          <p className="font-mono text-2xl font-semibold text-[#2563EB] tabular-nums mt-1.5">
            {summary.couponUsageRatePercent}%
          </p>
          <p className="text-xs text-[#525866] mt-1">
            Total em descontos: {formatBRL(summary.totalDiscounts)}
          </p>
        </div>
      </div>

      {/* Revenue Chart + Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-[#E4E6EB] rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-[#111318]">Receita por dia</h3>
            <span className="text-xs text-[#525866] font-mono">Pedidos pagos</span>
          </div>
          {summary.dailyRevenue.length === 0 ? (
            <div className="h-44 flex items-center justify-center text-xs text-[#525866]">
              Nenhuma venda paga registrada ainda. Os gráficos aparecerão automaticamente após o primeiro pedido.
            </div>
          ) : (
            <div className="h-44 flex items-end gap-3 pt-4">
              {summary.dailyRevenue.slice(-10).map((day) => {
                const pct = Math.max(8, Math.round((day.revenue / maxDailyRevenue) * 100));
                return (
                  <div key={day.date} className="flex-1 flex flex-col items-center gap-1.5 min-w-0">
                    <span className="font-mono text-[10px] text-[#525866] tabular-nums truncate">
                      {formatBRL(day.revenue)}
                    </span>
                    <div className="w-full bg-[#F1F3F5] rounded-t-md h-28 flex items-end overflow-hidden">
                      <div
                        className="w-full bg-[#2563EB] rounded-t-md transition-all"
                        style={{ height: `${pct}%` }}
                      />
                    </div>
                    <span className="font-mono text-[10px] text-[#525866]">{day.date.slice(5)}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-white border border-[#E4E6EB] rounded-xl p-5 space-y-4">
          <h3 className="text-sm font-semibold text-[#111318]">Mix por Espécie e Personalidade</h3>
          {summary.byAnimal.length === 0 ? (
            <p className="text-xs text-[#525866] pt-4">Sem dados de pets vendidos ainda.</p>
          ) : (
            <div className="space-y-3">
              <div>
                <p className="text-xs text-[#525866] mb-1.5">Animais mais pedidos</p>
                <div className="space-y-1.5">
                  {summary.byAnimal.slice(0, 4).map((row) => (
                    <div key={row.animal} className="flex items-center justify-between text-xs">
                      <span className="capitalize text-[#111318]">{row.animal}</span>
                      <span className="font-mono tabular-nums text-[#525866]">{row.count}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="pt-3 border-t border-[#E4E6EB]">
                <p className="text-xs text-[#525866] mb-1.5">Personalidades escolhidas</p>
                <div className="space-y-1.5">
                  {summary.byPersonality.slice(0, 4).map((row) => (
                    <div key={row.personality} className="flex items-center justify-between text-xs">
                      <span className="capitalize text-[#111318]">{row.personality}</span>
                      <span className="font-mono tabular-nums text-[#525866]">{row.count}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Orders Table */}
      <div className="bg-white border border-[#E4E6EB] rounded-xl overflow-hidden">
        <div className="p-4 border-b border-[#E4E6EB] flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-[#525866] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              aria-label="Buscar pedidos"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por pedido, cliente, pet ou cupom..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-[#D0D5DD] rounded-lg focus:outline-none focus:border-[#2563EB]"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#F1F3F5] rounded-lg">
            {(
              [
                { id: 'all', label: 'Todos' },
                { id: 'ready', label: 'Prontos' },
                { id: 'analyzing', label: 'Em geração' },
                { id: 'error', label: 'Erros' },
                { id: 'refunded', label: 'Reembolsados' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  statusFilter === f.id
                    ? 'bg-white text-[#111318] shadow-sm'
                    : 'text-[#525866] hover:text-[#111318]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E4E6EB] text-[11px] font-medium text-[#525866] bg-[#F8F9FA]">
                <th className="py-3 px-4">Pedido</th>
                <th className="py-3 px-4">Cliente</th>
                <th className="py-3 px-4">Pet(s) e Pacote</th>
                <th className="py-3 px-4">Cupom</th>
                <th className="py-3 px-4 text-right">Total</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E6EB] text-xs">
              {filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 px-4 text-center text-[#525866]">
                    Nenhum pedido encontrado com os filtros atuais.
                  </td>
                </tr>
              ) : (
                filteredOrders.map((order) => {
                  const statusMeta = STATUS_LABELS[order.status] || STATUS_LABELS.queued;
                  const isBusy = busyId === order.id;
                  return (
                    <tr key={order.id} className="hover:bg-[#F8F9FA]">
                      <td className="py-3 px-4 font-mono font-medium text-[#111318] whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setSelectedOrder(selectedOrder?.id === order.id ? null : order)}
                          className="underline decoration-[#D0D5DD] hover:decoration-[#111318]"
                        >
                          {order.orderNumber}
                        </button>
                        <span className="block text-[10px] text-[#525866]">
                          {extractOrderDateKey(order)}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <span className="block font-medium text-[#111318]">{order.customerName}</span>
                        <span className="block text-[#525866]">{order.customerEmail}</span>
                      </td>
                      <td className="py-3 px-4">
                        <span className="block font-medium text-[#111318]">
                          {order.pets.map((p) => p.name).join(' & ')}
                        </span>
                        <span className="block text-[#525866]">
                          {order.packageType === 'duo' ? 'Dupla' : 'Individual'} · {order.pets[0]?.personality}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono text-[#525866]">
                        {order.couponCode ? (
                          <span>
                            {order.couponCode} (-{formatBRL(order.discountAmount)})
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-[#111318] tabular-nums whitespace-nowrap">
                        {formatBRL(order.totalAmount)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <select
                          aria-label={`Status do pedido ${order.orderNumber}`}
                          value={order.status}
                          disabled={isBusy}
                          onChange={async (e) => {
                            setBusyId(order.id);
                            try {
                              await onChangeOrderStatus(order, e.target.value as OrderStatus);
                            } finally {
                              setBusyId(null);
                            }
                          }}
                          className={`text-xs font-medium bg-transparent border border-[#E4E6EB] rounded-md px-2 py-1 ${statusMeta.color}`}
                        >
                          <option value="queued">Na fila</option>
                          <option value="analyzing">Analisando IA</option>
                          <option value="ready">Pronto</option>
                          <option value="error">Erro na IA</option>
                          <option value="refunded">Reembolsado</option>
                        </select>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              setBusyId(order.id);
                              try {
                                await onReprocessOrder(order);
                              } finally {
                                setBusyId(null);
                              }
                            }}
                            title="Reprocessar análise de IA e sprites"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#111318] bg-[#F1F3F5] hover:bg-[#E4E6EB] rounded-md"
                          >
                            {isBusy ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <RefreshCw className="w-3 h-3" />
                            )}
                            Reprocessar IA
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            aria-label={`Baixar ZIP do pedido ${order.orderNumber}`}
                            onClick={() => void handleDownloadOrderZip(order)}
                            className="p-1.5 text-[#525866] hover:text-[#111318] border border-[#E4E6EB] rounded-md"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Selected Order Character Sheet Drawer */}
        {selectedOrder && (
          <div className="p-5 bg-[#F8F9FA] border-t border-[#E4E6EB] space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-[#111318]">
                Detalhes do pedido {selectedOrder.orderNumber} (Reprocessamentos:{' '}
                {selectedOrder.reprocessCount || 0})
              </p>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                className="text-xs text-[#525866] hover:text-[#111318]"
              >
                Fechar
              </button>
            </div>
            <p className="text-xs text-[#525866] leading-relaxed">
              {selectedOrder.characterSheet || 'Sem Character Sheet salvo neste pedido ainda.'}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
