import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  Check,
  Download,
  Eye,
  LogOut,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import {
  HIDDEN_ADMIN_STATUSES,
  computeHiddenAdminMetrics,
  getAdminStatusLabel,
  isSafeImageUrl,
  sanitizeDownloadFilename,
} from '../../lib/adminOrders';
import { formatBRL, roundCurrency } from '../../lib/pricing';
import {
  fetchAdminOrdersFromSupabase,
  fetchAdminSettingsFromSupabase,
  saveAdminSettingsToSupabase,
  updateAdminOrderStatusInSupabase,
} from '../../lib/supabaseAdminService';
import type {
  HiddenAdminOrder,
  HiddenAdminOrderPhoto,
  HiddenAdminOrderStatus,
  HiddenAdminQuickSettings,
  StoreConfig,
} from '../../types';

interface HiddenAdminDashboardProps {
  session: Session;
  storeConfig: StoreConfig;
  onSyncStoreSettings: (settings: HiddenAdminQuickSettings) => void;
  onSignOut: () => Promise<void>;
}

const STATUS_BADGE_CLASSES: Record<HiddenAdminOrderStatus, string> = {
  aguardando_pagamento: 'bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]',
  gerando_sprites: 'bg-[#DBEAFE] text-[#1E40AF] border-[#BFDBFE]',
  pronto: 'bg-[#DCFCE7] text-[#166534] border-[#BBF7D0]',
  enviado: 'bg-[#F3F4F6] text-[#1F2937] border-[#E5E7EB]',
};

async function triggerPhotoDownload(photo: HiddenAdminOrderPhoto, petName: string, index: number) {
  if (!isSafeImageUrl(photo.url)) return;
  const filename = sanitizeDownloadFilename(petName, index, photo.url);

  try {
    if (photo.url.startsWith('data:image/') || photo.url.startsWith('blob:')) {
      const a = document.createElement('a');
      a.href = photo.url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      return;
    }

    const res = await fetch(photo.url);
    if (!res.ok) throw new Error('Falha ao baixar imagem.');
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
  } catch {
    // Fallback to safe direct link click
    const a = document.createElement('a');
    a.href = photo.url;
    a.download = filename;
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
}

export default function HiddenAdminDashboard({
  session,
  storeConfig,
  onSyncStoreSettings,
  onSignOut,
}: HiddenAdminDashboardProps) {
  const [orders, setOrders] = useState<HiddenAdminOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | HiddenAdminOrderStatus>('all');
  const [searchTerm, setSearchTerm] = useState('');

  // Draft status per order row for explicit "Alterar" confirmation
  const [draftStatuses, setDraftStatuses] = useState<Record<string, HiddenAdminOrderStatus>>({});
  const [savingOrderId, setSavingOrderId] = useState<string | null>(null);
  const [orderFeedback, setOrderFeedback] = useState<string | null>(null);

  // Quick settings state
  const [individualPrice, setIndividualPrice] = useState<string>(
    String(storeConfig.pricing.individualPrice)
  );
  const [duoPrice, setDuoPrice] = useState<string>(String(storeConfig.pricing.duoPrice));
  const [acceptingOrders, setAcceptingOrders] = useState<boolean>(
    storeConfig.acceptingOrders !== false
  );
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsFeedback, setSettingsFeedback] = useState<{
    type: 'ok' | 'error';
    message: string;
  } | null>(null);

  // Photo viewer modal state
  const [photoModal, setPhotoModal] = useState<{
    petName: string;
    customerName: string;
    photos: HiddenAdminOrderPhoto[];
  } | null>(null);

  const [signingOut, setSigningOut] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [ordersRes, settingsRes] = await Promise.all([
        fetchAdminOrdersFromSupabase(),
        fetchAdminSettingsFromSupabase(),
      ]);

      if (ordersRes.error) {
        setLoadError(
          ordersRes.missingTable
            ? 'Tabela "orders" não encontrada no projeto Supabase. Crie as tabelas "orders" e "store_settings" no SQL Editor do Supabase.'
            : ordersRes.error
        );
      } else {
        setOrders(ordersRes.data);
        const drafts: Record<string, HiddenAdminOrderStatus> = {};
        for (const ord of ordersRes.data) {
          drafts[ord.id] = ord.status;
        }
        setDraftStatuses(drafts);
      }

      if (settingsRes.data) {
        setIndividualPrice(String(settingsRes.data.individualPrice));
        setDuoPrice(String(settingsRes.data.duoPrice));
        setAcceptingOrders(settingsRes.data.acceptingOrders);
        onSyncStoreSettings(settingsRes.data);
      }
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Não foi possível carregar os dados do painel.'
      );
    } finally {
      setLoading(false);
    }
  }, [onSyncStoreSettings]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const metrics = useMemo(() => computeHiddenAdminMetrics(orders), [orders]);

  const filteredOrders = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return orders.filter((ord) => {
      if (statusFilter !== 'all' && ord.status !== statusFilter) return false;
      if (!q) return true;
      return (
        ord.customerName.toLowerCase().includes(q) ||
        (ord.customerEmail || '').toLowerCase().includes(q) ||
        ord.petName.toLowerCase().includes(q) ||
        ord.species.toLowerCase().includes(q) ||
        ord.personality.toLowerCase().includes(q) ||
        (ord.orderNumber || '').toLowerCase().includes(q)
      );
    });
  }, [orders, statusFilter, searchTerm]);

  const handleUpdateOrderStatus = async (order: HiddenAdminOrder) => {
    const nextStatus = draftStatuses[order.id] || order.status;
    setSavingOrderId(order.id);
    setOrderFeedback(null);
    try {
      const res = await updateAdminOrderStatusInSupabase(order.id, nextStatus);
      if (!res.ok) {
        setOrderFeedback(`Erro ao atualizar status: ${res.error || 'falha inesperada.'}`);
        return;
      }
      setOrders((prev) =>
        prev.map((item) => (item.id === order.id ? { ...item, status: nextStatus } : item))
      );
      setOrderFeedback(
        `Status de ${order.customerName} (${order.petName}) alterado para "${getAdminStatusLabel(nextStatus)}".`
      );
    } catch (err) {
      setOrderFeedback(
        err instanceof Error ? err.message : 'Erro ao atualizar status do pedido.'
      );
    } finally {
      setSavingOrderId(null);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setSettingsFeedback(null);

    const parsedIndividual = roundCurrency(Math.max(0, Number(individualPrice.replace(',', '.')) || 0));
    const parsedDuo = roundCurrency(Math.max(0, Number(duoPrice.replace(',', '.')) || 0));

    const payload: HiddenAdminQuickSettings = {
      individualPrice: parsedIndividual,
      duoPrice: parsedDuo,
      acceptingOrders,
    };

    try {
      const res = await saveAdminSettingsToSupabase(payload);
      if (!res.ok) {
        setSettingsFeedback({
          type: 'error',
          message: res.error || 'Não foi possível salvar as configurações no Supabase.',
        });
        return;
      }
      onSyncStoreSettings(payload);
      setIndividualPrice(String(parsedIndividual));
      setDuoPrice(String(parsedDuo));
      setSettingsFeedback({
        type: 'ok',
        message: 'Configurações rápidas salvas e aplicadas na loja.',
      });
    } catch (err) {
      setSettingsFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao salvar configurações.',
      });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSignOutClick = async () => {
    setSigningOut(true);
    try {
      setOrders([]);
      setPhotoModal(null);
      await onSignOut();
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F9FA] text-[#111318]">
      {/* Minimal Admin Header */}
      <header className="bg-white border-b border-[#E4E6EB]">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="font-display text-base sm:text-lg font-semibold text-[#111318] truncate">
              Painel Administrativo
            </h1>
            <p className="text-xs text-[#525866] truncate">
              Sessão autenticada: {session.user.email}
            </p>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => void loadData()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#111318] bg-white border border-[#D0D5DD] hover:bg-[#F8F9FA] rounded-lg transition-colors disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Atualizar
            </button>
            <button
              type="button"
              onClick={() => void handleSignOutClick()}
              disabled={signingOut}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#111318] hover:bg-[#272B36] rounded-lg transition-colors disabled:opacity-60"
            >
              <LogOut className="w-3.5 h-3.5" />
              {signingOut ? 'Saindo...' : 'Sair'}
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 py-8 space-y-8">
        {/* 1. Resumo Rápido */}
        <section aria-label="Resumo rápido">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white border border-[#E4E6EB] rounded-xl p-5">
              <p className="text-xs font-medium text-[#525866]">Total de pedidos</p>
              <p className="font-mono text-2xl font-semibold text-[#111318] tabular-nums mt-1.5">
                {metrics.totalOrders}
              </p>
            </div>
            <div className="bg-white border border-[#E4E6EB] rounded-xl p-5">
              <p className="text-xs font-medium text-[#525866]">Pedidos pendentes</p>
              <p className="font-mono text-2xl font-semibold text-[#D97706] tabular-nums mt-1.5">
                {metrics.pendingOrders}
              </p>
            </div>
            <div className="bg-white border border-[#E4E6EB] rounded-xl p-5">
              <p className="text-xs font-medium text-[#525866]">Faturamento do mês</p>
              <p className="font-mono text-2xl font-semibold text-[#16A34A] tabular-nums mt-1.5">
                {formatBRL(metrics.monthlyRevenue)}
              </p>
            </div>
          </div>
        </section>

        {/* 2. Configurações Rápidas */}
        <section
          aria-label="Configurações rápidas"
          className="bg-white border border-[#E4E6EB] rounded-xl p-6"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-5">
            <div>
              <h2 className="font-display text-base font-semibold text-[#111318]">
                Configurações rápidas
              </h2>
              <p className="text-xs text-[#525866] mt-0.5">
                Edite os preços dos planos (1 pet / 2 pets) e controle o recebimento de novos pedidos.
              </p>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border self-start sm:self-auto ${
                acceptingOrders
                  ? 'bg-[#DCFCE7] text-[#166534] border-[#BBF7D0]'
                  : 'bg-[#FEE2E2] text-[#991B1B] border-[#FECACA]'
              }`}
            >
              {acceptingOrders ? (
                <>
                  <PlayCircle className="w-3.5 h-3.5" />
                  Pedidos ativos
                </>
              ) : (
                <>
                  <PauseCircle className="w-3.5 h-3.5" />
                  Novos pedidos pausados
                </>
              )}
            </span>
          </div>

          <form
            onSubmit={handleSaveSettings}
            className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end"
          >
            <div className="md:col-span-3">
              <label
                htmlFor="quick-price-individual"
                className="block text-xs font-medium text-[#525866] mb-1.5"
              >
                Plano 1 Pet (R$)
              </label>
              <input
                id="quick-price-individual"
                type="number"
                step="0.01"
                min="0"
                max="100000"
                required
                value={individualPrice}
                onChange={(e) => setIndividualPrice(e.target.value)}
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums border border-[#D0D5DD] rounded-lg focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            <div className="md:col-span-3">
              <label
                htmlFor="quick-price-duo"
                className="block text-xs font-medium text-[#525866] mb-1.5"
              >
                Plano 2 Pets (R$)
              </label>
              <input
                id="quick-price-duo"
                type="number"
                step="0.01"
                min="0"
                max="100000"
                required
                value={duoPrice}
                onChange={(e) => setDuoPrice(e.target.value)}
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums border border-[#D0D5DD] rounded-lg focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            <div className="md:col-span-3">
              <span className="block text-xs font-medium text-[#525866] mb-1.5">
                Recebimento de novos pedidos
              </span>
              <button
                type="button"
                onClick={() => setAcceptingOrders((prev) => !prev)}
                className={`w-full px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors ${
                  acceptingOrders
                    ? 'bg-white text-[#111318] border-[#D0D5DD] hover:bg-[#F8F9FA]'
                    : 'bg-[#FEF2F2] text-[#991B1B] border-[#FECACA] hover:bg-[#FEE2E2]'
                }`}
              >
                {acceptingOrders ? 'Pausar novos pedidos' : 'Reativar novos pedidos'}
              </button>
            </div>

            <div className="md:col-span-3">
              <button
                type="submit"
                disabled={savingSettings}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 rounded-lg transition-colors"
              >
                <Check className="w-4 h-4" />
                {savingSettings ? 'Salvando...' : 'Salvar configurações'}
              </button>
            </div>
          </form>

          {settingsFeedback && (
            <p
              className={`mt-3 text-xs font-medium ${
                settingsFeedback.type === 'ok' ? 'text-[#16A34A]' : 'text-[#DC2626]'
              }`}
            >
              {settingsFeedback.message}
            </p>
          )}
        </section>

        {/* 3. Tabela de Pedidos */}
        <section
          aria-label="Tabela de pedidos"
          className="bg-white border border-[#E4E6EB] rounded-xl overflow-hidden"
        >
          <div className="p-5 border-b border-[#E4E6EB] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-semibold text-[#111318]">
                Pedidos ({filteredOrders.length})
              </h2>
              <p className="text-xs text-[#525866] mt-0.5">
                Acompanhe os pedidos recebidos, visualize ou baixe fotos e atualize o status.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#667085] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Buscar cliente ou pet..."
                  aria-label="Buscar cliente ou pet"
                  className="pl-8 pr-3 py-1.5 text-xs border border-[#D0D5DD] rounded-lg focus:outline-none focus:border-[#2563EB] w-52"
                />
              </div>

              <select
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as 'all' | HiddenAdminOrderStatus)
                }
                aria-label="Filtrar por status"
                className="px-3 py-1.5 text-xs border border-[#D0D5DD] rounded-lg bg-white focus:outline-none focus:border-[#2563EB]"
              >
                <option value="all">Todos os status</option>
                {HIDDEN_ADMIN_STATUSES.map((st) => (
                  <option key={st.value} value={st.value}>
                    {st.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {loadError && (
            <div className="px-5 py-4 bg-[#FEF2F2] border-b border-[#FECACA] text-xs text-[#991B1B]">
              {loadError}
            </div>
          )}

          {orderFeedback && (
            <div className="px-5 py-3 bg-[#F0FDF4] border-b border-[#BBF7D0] text-xs text-[#166534]">
              {orderFeedback}
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F8F9FA] border-b border-[#E4E6EB] text-[11px] font-semibold uppercase tracking-wider text-[#525866]">
                  <th className="py-3 px-4">Cliente</th>
                  <th className="py-3 px-4">Pet</th>
                  <th className="py-3 px-4">Espécie</th>
                  <th className="py-3 px-4">Personalidade</th>
                  <th className="py-3 px-4">Fotos enviadas</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Alterar status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E6EB] text-sm">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-xs text-[#525866]">
                      Carregando pedidos...
                    </td>
                  </tr>
                ) : filteredOrders.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-xs text-[#525866]">
                      Nenhum pedido encontrado.
                    </td>
                  </tr>
                ) : (
                  filteredOrders.map((order) => {
                    const draftStatus = draftStatuses[order.id] ?? order.status;
                    const hasChanged = draftStatus !== order.status;
                    return (
                      <tr key={order.id} className="hover:bg-[#F8F9FA]/70 align-middle">
                        <td className="py-3.5 px-4">
                          <p className="font-medium text-[#111318]">{order.customerName}</p>
                          <p className="text-xs text-[#525866]">
                            {order.customerEmail || order.orderNumber || order.id}
                          </p>
                          <p className="text-[11px] font-mono text-[#667085] tabular-nums mt-0.5">
                            {formatBRL(order.totalAmount)} ·{' '}
                            {new Date(order.createdAtIso).toLocaleDateString('pt-BR')}
                          </p>
                        </td>

                        <td className="py-3.5 px-4">
                          <p className="font-medium text-[#111318]">{order.petName}</p>
                          <p className="text-xs text-[#525866]">
                            {order.packageType === 'duo' ? 'Plano 2 Pets' : 'Plano 1 Pet'}
                          </p>
                        </td>

                        <td className="py-3.5 px-4 text-xs text-[#111318] capitalize">
                          {order.species}
                        </td>

                        <td className="py-3.5 px-4 text-xs text-[#111318] capitalize">
                          {order.personality}
                        </td>

                        <td className="py-3.5 px-4">
                          {order.photos.length === 0 ? (
                            <span className="text-xs text-[#667085]">Sem fotos</span>
                          ) : (
                            <div className="flex items-center gap-2">
                              <div className="flex -space-x-1.5">
                                {order.photos.slice(0, 3).map((photo, idx) => (
                                  <img
                                    key={`${order.id}-thumb-${idx}`}
                                    src={photo.url}
                                    alt={`Foto ${idx + 1} de ${order.petName}`}
                                    className="w-8 h-8 rounded-md object-cover border border-white bg-[#F3F4F6]"
                                  />
                                ))}
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  setPhotoModal({
                                    petName: order.petName,
                                    customerName: order.customerName,
                                    photos: order.photos,
                                  })
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#2563EB] hover:text-[#1D4ED8] bg-[#EFF6FF] hover:bg-[#DBEAFE] rounded-md transition-colors whitespace-nowrap"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                Ver ({order.photos.length})
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void triggerPhotoDownload(order.photos[0], order.petName, 0)
                                }
                                aria-label={`Baixar foto de ${order.petName}`}
                                title="Baixar foto"
                                className="inline-flex items-center justify-center p-1.5 text-[#525866] hover:text-[#111318] border border-[#D0D5DD] rounded-md transition-colors"
                              >
                                <Download className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </td>

                        <td className="py-3.5 px-4">
                          <span
                            className={`inline-block px-2.5 py-1 text-xs font-medium rounded-md border whitespace-nowrap ${STATUS_BADGE_CLASSES[order.status]}`}
                          >
                            {getAdminStatusLabel(order.status)}
                          </span>
                        </td>

                        <td className="py-3.5 px-4">
                          <div className="flex items-center justify-end gap-2">
                            <select
                              aria-label={`Novo status para ${order.petName}`}
                              value={draftStatus}
                              onChange={(e) =>
                                setDraftStatuses((prev) => ({
                                  ...prev,
                                  [order.id]: e.target.value as HiddenAdminOrderStatus,
                                }))
                              }
                              className="px-2.5 py-1.5 text-xs border border-[#D0D5DD] rounded-lg bg-white focus:outline-none focus:border-[#2563EB]"
                            >
                              {HIDDEN_ADMIN_STATUSES.map((st) => (
                                <option key={st.value} value={st.value}>
                                  {st.label}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              disabled={savingOrderId === order.id || !hasChanged}
                              onClick={() => void handleUpdateOrderStatus(order)}
                              className="px-3 py-1.5 text-xs font-semibold text-white bg-[#111318] hover:bg-[#272B36] disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap"
                            >
                              {savingOrderId === order.id ? 'Salvando...' : 'Alterar'}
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
        </section>
      </main>

      {/* Photo Preview & Download Modal */}
      {photoModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Fotos enviadas por ${photoModal.customerName}`}
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          onClick={() => setPhotoModal(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-3xl w-full max-h-[85vh] overflow-hidden flex flex-col border border-[#E4E6EB]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[#E4E6EB] flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-semibold text-[#111318]">
                  Fotos de {photoModal.petName}
                </h3>
                <p className="text-xs text-[#525866]">
                  Enviadas por {photoModal.customerName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPhotoModal(null)}
                aria-label="Fechar visualização de fotos"
                className="p-1.5 text-[#525866] hover:text-[#111318] rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-4">
              {photoModal.photos.map((photo, idx) => (
                <div
                  key={`${photo.name}-${idx}`}
                  className="border border-[#E4E6EB] rounded-xl overflow-hidden bg-[#F8F9FA] flex flex-col"
                >
                  <div className="aspect-square bg-[#111318] flex items-center justify-center overflow-hidden">
                    <img
                      src={photo.url}
                      alt={`Foto ${idx + 1} de ${photoModal.petName}`}
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <div className="p-3 bg-white flex items-center justify-between gap-2">
                    <span className="text-xs text-[#525866] truncate">
                      {photo.name || `Foto ${idx + 1}`}
                    </span>
                    <button
                      type="button"
                      onClick={() => void triggerPhotoDownload(photo, photoModal.petName, idx)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg transition-colors shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Baixar
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
