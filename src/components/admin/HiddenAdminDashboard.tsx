import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  Check,
  Download,
  Eye,
  LogOut,
  RefreshCw,
  Search,
  Settings,
  ShoppingBag,
  Tag,
  X,
} from 'lucide-react';
import { AdminSettingsCouponsSection } from './AdminSettingsCouponsSection';
import {
  HIDDEN_ADMIN_STATUSES,
  computeHiddenAdminMetrics,
  getAdminStatusLabel,
  isSafeImageUrl,
  sanitizeDownloadFilename,
} from '../../lib/adminOrders';
import { formatBRL, roundCurrency } from '../../lib/pricing';
import {
  cancelAdminOrderViaServer,
  createSignedPetPhotoUrls,
  fetchAdminOrdersFromSupabase,
  fetchAdminSettingsFromSupabase,
  saveAdminSettingsToSupabase,
  updateAdminOrderInSupabase,
  type SignedPetPhoto,
} from '../../lib/supabaseAdminService';
import type {
  HiddenAdminOrder,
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

type AdminTab = 'orders' | 'settings';

const STATUS_BADGE_CLASSES: Record<HiddenAdminOrderStatus, string> = {
  aguardando_pagamento: 'bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]',
  pago: 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]',
  gerando_sprites: 'bg-[#DBEAFE] text-[#1E40AF] border-[#BFDBFE]',
  pronto: 'bg-[#DCFCE7] text-[#166534] border-[#BBF7D0]',
  enviado: 'bg-[#F3F4F6] text-[#1F2937] border-[#E5E7EB]',
  cancelado: 'bg-[#FEE2E2] text-[#991B1B] border-[#FECACA]',
};

async function triggerSignedPhotoDownload(
  photo: SignedPetPhoto,
  petName: string,
  index: number
) {
  if (!isSafeImageUrl(photo.signedUrl)) return;
  const filename = sanitizeDownloadFilename(petName, index, photo.path);

  try {
    const res = await fetch(photo.signedUrl);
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
    const a = document.createElement('a');
    a.href = photo.signedUrl;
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
  const [activeTab, setActiveTab] = useState<AdminTab>('orders');
  const [orders, setOrders] = useState<HiddenAdminOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<'all' | HiddenAdminOrderStatus>('all');
  const [searchTerm, setSearchTerm] = useState('');

  // Editable draft status & admin_notes per order row
  const [draftStatuses, setDraftStatuses] = useState<Record<string, HiddenAdminOrderStatus>>({});
  const [draftNotes, setDraftNotes] = useState<Record<string, string>>({});
  const [savingOrderId, setSavingOrderId] = useState<string | null>(null);
  const [orderFeedback, setOrderFeedback] = useState<{
    type: 'ok' | 'error';
    message: string;
  } | null>(null);

  // Settings tab state (store_settings id = 1)
  const [priceOnePet, setPriceOnePet] = useState<string>(
    String(storeConfig.pricing.individualPrice)
  );
  const [priceTwoPets, setPriceTwoPets] = useState<string>(String(storeConfig.pricing.duoPrice));
  const [pixDiscountPercent, setPixDiscountPercent] = useState<string>(
    String(storeConfig.pricing.pixDiscountPercent ?? 5)
  );
  const [acceptingOrders, setAcceptingOrders] = useState<boolean>(
    storeConfig.acceptingOrders !== false
  );
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsFeedback, setSettingsFeedback] = useState<{
    type: 'ok' | 'error';
    message: string;
  } | null>(null);

  // Signed photo modal state (via supabase.storage.from('pet-photos').createSignedUrl(path, 3600))
  const [photoModal, setPhotoModal] = useState<{
    petName: string;
    customerName: string;
    loading: boolean;
    error?: string;
    photos: SignedPetPhoto[];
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
        setLoadError(`Erro ao carregar pedidos: ${ordersRes.error}`);
      } else {
        setOrders(ordersRes.data);
        const nextStatuses: Record<string, HiddenAdminOrderStatus> = {};
        const nextNotes: Record<string, string> = {};
        for (const ord of ordersRes.data) {
          nextStatuses[ord.id] = ord.status;
          nextNotes[ord.id] = ord.adminNotes;
        }
        setDraftStatuses(nextStatuses);
        setDraftNotes(nextNotes);
      }

      if (settingsRes.error) {
        setSettingsFeedback({
          type: 'error',
          message: `Erro ao carregar store_settings: ${settingsRes.error}`,
        });
      } else if (settingsRes.data) {
        setPriceOnePet(String(settingsRes.data.priceOnePet));
        setPriceTwoPets(String(settingsRes.data.priceTwoPets));
        setPixDiscountPercent(String(settingsRes.data.pixDiscountPercent ?? 5));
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
        ord.customerEmail.toLowerCase().includes(q) ||
        ord.customerWhatsapp.toLowerCase().includes(q) ||
        ord.petName.toLowerCase().includes(q) ||
        (ord.secondPetName || '').toLowerCase().includes(q) ||
        ord.petSpecies.toLowerCase().includes(q) ||
        ord.petPersonality.toLowerCase().includes(q) ||
        (ord.couponCode || '').toLowerCase().includes(q) ||
        ord.adminNotes.toLowerCase().includes(q)
      );
    });
  }, [orders, statusFilter, searchTerm]);

  const handleOpenPhotos = async (order: HiddenAdminOrder) => {
    const petLabel = order.secondPetName
      ? `${order.petName} & ${order.secondPetName}`
      : order.petName;

    setPhotoModal({
      petName: petLabel,
      customerName: order.customerName,
      loading: true,
      photos: [],
    });

    try {
      const signed = await createSignedPetPhotoUrls(order.photoPaths);
      setPhotoModal({
        petName: petLabel,
        customerName: order.customerName,
        loading: false,
        error: signed.error,
        photos: signed.photos,
      });
    } catch (err) {
      setPhotoModal({
        petName: petLabel,
        customerName: order.customerName,
        loading: false,
        error:
          err instanceof Error
            ? err.message
            : 'Erro ao gerar links temporários das fotos.',
        photos: [],
      });
    }
  };

  const handleSaveOrderRow = async (order: HiddenAdminOrder) => {
    const nextStatus = draftStatuses[order.id] ?? order.status;
    const nextNotes = draftNotes[order.id] ?? order.adminNotes;

    setSavingOrderId(order.id);
    setOrderFeedback(null);
    try {
      const res = await updateAdminOrderInSupabase(order.id, {
        status: nextStatus,
        adminNotes: nextNotes,
        currentPaidAt: order.paidAt,
      });
      if (!res.ok) {
        setOrderFeedback({
          type: 'error',
          message: `Erro ao atualizar pedido: ${res.error || 'falha inesperada.'}`,
        });
        return;
      }

      setOrders((prev) =>
        prev.map((item) =>
          item.id === order.id
            ? {
                ...item,
                status: nextStatus,
                paymentStatus: res.paymentStatus ?? item.paymentStatus,
                paidAt: res.paidAt ?? item.paidAt,
                adminNotes: nextNotes.trim(),
              }
            : item
        )
      );
      setOrderFeedback({
        type: 'ok',
        message: `Pedido de ${order.customerName} atualizado (${getAdminStatusLabel(nextStatus)}).`,
      });
    } catch (err) {
      setOrderFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao atualizar pedido.',
      });
    } finally {
      setSavingOrderId(null);
    }
  };

  const handleManualApproveOrder = async (order: HiddenAdminOrder) => {
    const nextNotes = draftNotes[order.id] ?? order.adminNotes;
    setSavingOrderId(order.id);
    setOrderFeedback(null);
    try {
      const res = await updateAdminOrderInSupabase(order.id, {
        status: 'pago',
        adminNotes: nextNotes,
        currentPaidAt: order.paidAt,
      });
      if (!res.ok) {
        setOrderFeedback({
          type: 'error',
          message: `Erro ao aprovar pagamento: ${res.error || 'falha inesperada.'}`,
        });
        return;
      }

      setDraftStatuses((prev) => ({ ...prev, [order.id]: 'pago' }));
      setOrders((prev) =>
        prev.map((item) =>
          item.id === order.id
            ? {
                ...item,
                status: 'pago',
                paymentStatus: 'approved',
                paidAt: res.paidAt ?? item.paidAt ?? new Date().toISOString(),
                adminNotes: nextNotes.trim(),
              }
            : item
        )
      );
      setOrderFeedback({
        type: 'ok',
        message: `Pagamento de ${order.customerName} aprovado manualmente (fábrica liberada).`,
      });
    } catch (err) {
      setOrderFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao aprovar pagamento.',
      });
    } finally {
      setSavingOrderId(null);
    }
  };

  const handleCancelOrderAdmin = async (order: HiddenAdminOrder) => {
    const nextNotes = draftNotes[order.id] ?? order.adminNotes;
    setSavingOrderId(order.id);
    setOrderFeedback(null);
    try {
      const res = await cancelAdminOrderViaServer(order.id, nextNotes);
      if (!res.ok) {
        setOrderFeedback({
          type: 'error',
          message: `Erro ao cancelar pedido: ${res.error || 'falha inesperada.'}`,
        });
        return;
      }

      setDraftStatuses((prev) => ({ ...prev, [order.id]: 'cancelado' }));
      setOrders((prev) =>
        prev.map((item) =>
          item.id === order.id
            ? {
                ...item,
                status: 'cancelado',
                paymentStatus: 'cancelled',
                adminNotes: nextNotes.trim(),
              }
            : item
        )
      );
      setOrderFeedback({
        type: 'ok',
        message: res.mercadoPagoCancelled
          ? `Pedido de ${order.customerName} cancelado no Supabase e no Mercado Pago.`
          : `Pedido de ${order.customerName} cancelado no Supabase.`,
      });
    } catch (err) {
      setOrderFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao cancelar pedido.',
      });
    } finally {
      setSavingOrderId(null);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setSettingsFeedback(null);

    const parsedOne = roundCurrency(
      Math.max(0, Number(priceOnePet.replace(',', '.')) || 0)
    );
    const parsedTwo = roundCurrency(
      Math.max(0, Number(priceTwoPets.replace(',', '.')) || 0)
    );
    const parsedPixPct = roundCurrency(
      Math.min(90, Math.max(0, Number(pixDiscountPercent.replace(',', '.')) || 0))
    );

    const payload: HiddenAdminQuickSettings = {
      priceOnePet: parsedOne,
      priceTwoPets: parsedTwo,
      pixDiscountPercent: parsedPixPct,
      acceptingOrders,
    };

    try {
      const res = await saveAdminSettingsToSupabase(payload);
      if (!res.ok) {
        setSettingsFeedback({
          type: 'error',
          message: res.error || 'Não foi possível salvar as configurações em store_settings.',
        });
        return;
      }
      onSyncStoreSettings(payload);
      setPriceOnePet(String(parsedOne));
      setPriceTwoPets(String(parsedTwo));
      setPixDiscountPercent(String(parsedPixPct));
      setSettingsFeedback({
        type: 'ok',
        message: 'Configurações salvas em store_settings (id = 1) e aplicadas na loja.',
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
      {/* Minimal Authenticated Admin Header */}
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

      <main className="max-w-7xl mx-auto px-6 py-8 space-y-6">
        {/* Summary KPI Cards */}
        <section aria-label="Resumo rápido">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white border border-[#E4E6EB] rounded-xl p-5">
              <p className="text-xs font-medium text-[#525866]">Total de pedidos</p>
              <p className="font-mono text-2xl font-semibold text-[#111318] tabular-nums mt-1.5">
                {loading ? '—' : metrics.totalOrders}
              </p>
            </div>
            <div className="bg-white border border-[#E4E6EB] rounded-xl p-5">
              <p className="text-xs font-medium text-[#525866]">Pedidos pendentes</p>
              <p className="font-mono text-2xl font-semibold text-[#D97706] tabular-nums mt-1.5">
                {loading ? '—' : metrics.pendingOrders}
              </p>
              <p className="text-[11px] text-[#667085] mt-1">
                Aguardando pagamento ou gerando sprites
              </p>
            </div>
            <div className="bg-white border border-[#E4E6EB] rounded-xl p-5">
              <p className="text-xs font-medium text-[#525866]">Faturamento (exceto cancelados)</p>
              <p className="font-mono text-2xl font-semibold text-[#16A34A] tabular-nums mt-1.5">
                {loading ? '—' : formatBRL(metrics.totalRevenue)}
              </p>
              <p className="text-[11px] font-mono text-[#667085] tabular-nums mt-1">
                Neste mês: {loading ? '—' : formatBRL(metrics.monthlyRevenue)}
              </p>
            </div>
          </div>
        </section>

        {/* Tab Bar: Pedidos | Configurações */}
        <div
          role="tablist"
          aria-label="Seções do painel administrativo"
          className="flex items-center gap-2 border-b border-[#E4E6EB]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'orders'}
            onClick={() => setActiveTab('orders')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
              activeTab === 'orders'
                ? 'border-[#111318] text-[#111318]'
                : 'border-transparent text-[#525866] hover:text-[#111318]'
            }`}
          >
            <ShoppingBag className="w-4 h-4" />
            Pedidos ({orders.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'settings'}
            onClick={() => setActiveTab('settings')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
              activeTab === 'settings'
                ? 'border-[#111318] text-[#111318]'
                : 'border-transparent text-[#525866] hover:text-[#111318]'
            }`}
          >
            <Settings className="w-4 h-4" />
            Configurações
          </button>
        </div>

        {/* TAB 1: PEDIDOS */}
        {activeTab === 'orders' && (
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
                  Ordenados do mais recente para o mais antigo. Fotos protegidas com links temporários de 1 hora.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#667085] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Buscar cliente, WhatsApp ou pet..."
                    aria-label="Buscar cliente, WhatsApp ou pet"
                    className="pl-8 pr-3 py-1.5 text-xs border border-[#D0D5DD] rounded-lg focus:outline-none focus:border-[#2563EB] w-60"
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
              <div
                className={`px-5 py-3 border-b text-xs ${
                  orderFeedback.type === 'ok'
                    ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
                    : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
                }`}
              >
                {orderFeedback.message}
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F8F9FA] border-b border-[#E4E6EB] text-[11px] font-semibold uppercase tracking-wider text-[#525866]">
                    <th className="py-3 px-4">Cliente</th>
                    <th className="py-3 px-4">Pet(s) & Detalhes</th>
                    <th className="py-3 px-4">Fotos</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Notas do Admin</th>
                    <th className="py-3 px-4 text-right">Ação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E6EB] text-sm">
                  {loading ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-xs text-[#525866]">
                        Carregando pedidos...
                      </td>
                    </tr>
                  ) : filteredOrders.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-xs text-[#525866]">
                        Nenhum pedido encontrado.
                      </td>
                    </tr>
                  ) : (
                    filteredOrders.map((order) => {
                      const draftStatus = draftStatuses[order.id] ?? order.status;
                      const draftNote = draftNotes[order.id] ?? order.adminNotes;
                      const hasChanges =
                        draftStatus !== order.status || draftNote.trim() !== order.adminNotes;

                      return (
                        <tr key={order.id} className="hover:bg-[#F8F9FA]/70 align-top">
                          <td className="py-3.5 px-4 min-w-[190px]">
                            <p className="font-medium text-[#111318]">{order.customerName}</p>
                            {order.customerEmail && (
                              <p className="text-xs text-[#525866] break-all">
                                {order.customerEmail}
                              </p>
                            )}
                            {order.customerWhatsapp && (
                              <p className="text-xs font-mono text-[#525866] mt-0.5">
                                {order.customerWhatsapp}
                              </p>
                            )}
                            <div className="flex flex-wrap items-center gap-1.5 mt-1">
                              <p className="text-[11px] font-mono text-[#667085] tabular-nums">
                                {formatBRL(order.totalPrice)} ·{' '}
                                {order.planType === '2_pets' ? '2 Pets' : '1 Pet'} ·{' '}
                                {new Date(order.createdAtIso).toLocaleDateString('pt-BR')}
                              </p>
                              {order.couponCode && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#ECFDF5] border border-[#A7F3D0] text-[10px] font-mono font-semibold text-[#047857]">
                                  <Tag className="w-2.5 h-2.5" />
                                  {order.couponCode}
                                  {typeof order.discountAmount === 'number' &&
                                  order.discountAmount > 0
                                    ? ` (-${formatBRL(order.discountAmount)})`
                                    : ''}
                                </span>
                              )}
                            </div>
                            {(order.paymentMethod || order.paymentStatus) && (
                              <p className="text-[11px] text-[#525866] mt-0.5">
                                {order.paymentMethod === 'coupon_free'
                                  ? 'Cortesia (Cupom)'
                                  : order.paymentMethod === 'card'
                                    ? 'Cartão'
                                    : 'Pix'}{' '}
                                ·{' '}
                                <span
                                  className={
                                    order.paymentStatus === 'approved'
                                      ? 'font-semibold text-[#166534]'
                                      : 'text-[#92400E]'
                                  }
                                >
                                  {order.paymentStatus === 'approved'
                                    ? 'Pago'
                                    : order.paymentStatus || 'pending'}
                                </span>
                                {typeof order.generationAttempts === 'number' &&
                                  order.generationAttempts > 0 && (
                                    <span className="text-[#667085]">
                                      {' '}
                                      · IA {order.generationAttempts}/{order.maxGenerationAttempts ?? 3}
                                    </span>
                                  )}
                              </p>
                            )}
                          </td>

                          <td className="py-3.5 px-4 min-w-[220px]">
                            <p className="font-medium text-[#111318]">
                              {order.petName}{' '}
                              <span className="text-xs font-normal text-[#525866] capitalize">
                                ({order.petSpecies} · porte {order.petSize})
                              </span>
                            </p>
                            <p className="text-xs text-[#525866] capitalize mt-0.5">
                              Personalidade: {order.petPersonality}
                            </p>
                            {order.petNotes && (
                              <p className="text-xs text-[#667085] mt-1 leading-snug">
                                {order.petNotes}
                              </p>
                            )}

                            {order.planType === '2_pets' && order.secondPetName && (
                              <div className="mt-2 pt-2 border-t border-[#E4E6EB]">
                                <p className="font-medium text-[#111318] text-xs">
                                  2º Pet: {order.secondPetName}{' '}
                                  <span className="font-normal text-[#525866] capitalize">
                                    ({order.secondPetSpecies || 'não informado'})
                                  </span>
                                </p>
                                {order.secondPetPersonality && (
                                  <p className="text-xs text-[#525866] capitalize">
                                    Personalidade: {order.secondPetPersonality}
                                  </p>
                                )}
                                {order.secondPetNotes && (
                                  <p className="text-xs text-[#667085] mt-0.5 leading-snug">
                                    {order.secondPetNotes}
                                  </p>
                                )}
                              </div>
                            )}
                          </td>

                          <td className="py-3.5 px-4 whitespace-nowrap">
                            {order.photoPaths.length === 0 ? (
                              <span className="text-xs text-[#667085]">Sem fotos</span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => void handleOpenPhotos(order)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#2563EB] hover:text-[#1D4ED8] bg-[#EFF6FF] hover:bg-[#DBEAFE] rounded-lg transition-colors"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                Ver / Baixar ({order.photoPaths.length})
                              </button>
                            )}
                          </td>

                          <td className="py-3.5 px-4 min-w-[180px]">
                            <span
                              className={`inline-block px-2.5 py-1 text-xs font-medium rounded-md border whitespace-nowrap mb-2 ${STATUS_BADGE_CLASSES[order.status]}`}
                            >
                              {getAdminStatusLabel(order.status)}
                            </span>
                            <select
                              aria-label={`Status do pedido de ${order.customerName}`}
                              value={draftStatus}
                              onChange={(e) =>
                                setDraftStatuses((prev) => ({
                                  ...prev,
                                  [order.id]: e.target.value as HiddenAdminOrderStatus,
                                }))
                              }
                              className="block w-full px-2.5 py-1.5 text-xs border border-[#D0D5DD] rounded-lg bg-white focus:outline-none focus:border-[#2563EB]"
                            >
                              {HIDDEN_ADMIN_STATUSES.map((st) => (
                                <option key={st.value} value={st.value}>
                                  {st.label}
                                </option>
                              ))}
                            </select>
                          </td>

                          <td className="py-3.5 px-4 min-w-[200px]">
                            <textarea
                              rows={2}
                              aria-label={`Notas internas para ${order.customerName}`}
                              value={draftNote}
                              onChange={(e) =>
                                setDraftNotes((prev) => ({
                                  ...prev,
                                  [order.id]: e.target.value,
                                }))
                              }
                              placeholder="Observações internas..."
                              className="w-full px-2.5 py-1.5 text-xs border border-[#D0D5DD] rounded-lg bg-white focus:outline-none focus:border-[#2563EB] resize-y"
                            />
                          </td>

                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            <div className="flex flex-col items-end gap-1.5">
                              <button
                                type="button"
                                disabled={savingOrderId === order.id || !hasChanges}
                                onClick={() => void handleSaveOrderRow(order)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#111318] hover:bg-[#272B36] disabled:opacity-40 rounded-lg transition-colors"
                              >
                                <Check className="w-3.5 h-3.5" />
                                {savingOrderId === order.id ? 'Salvando...' : 'Salvar'}
                              </button>

                              <div className="flex flex-wrap justify-end gap-1.5">
                                {order.paymentStatus !== 'approved' && order.status !== 'cancelado' && (
                                  <button
                                    type="button"
                                    disabled={savingOrderId === order.id}
                                    onClick={() => void handleManualApproveOrder(order)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#166534] bg-[#DCFCE7] hover:bg-[#BBF7D0] border border-[#86EFAC] rounded-md transition-colors disabled:opacity-40"
                                  >
                                    Aprovar pagamento manualmente
                                  </button>
                                )}

                                {order.status !== 'cancelado' && (
                                  <button
                                    type="button"
                                    disabled={savingOrderId === order.id}
                                    onClick={() => void handleCancelOrderAdmin(order)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#991B1B] bg-[#FEE2E2] hover:bg-[#FECACA] border border-[#FCA5A5] rounded-md transition-colors disabled:opacity-40"
                                  >
                                    Cancelar pedido
                                  </button>
                                )}
                              </div>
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
        )}

        {/* TAB 2: CONFIGURAÇÕES (2 Seções: Loja + Cupons de Desconto) */}
        {activeTab === 'settings' && (
          <div className="space-y-6">
            {/* A) Configurações Gerais da Loja (store_settings id = 1) */}
            <section
              aria-label="Configurações Gerais da Loja"
              className="bg-white border border-[#E4E6EB] rounded-xl p-6"
            >
              <div className="mb-6">
                <h2 className="font-display text-base font-semibold text-[#111318]">
                  A) Configurações Gerais da Loja
                </h2>
                <p className="text-xs text-[#525866] mt-1">
                  Defina os valores oficiais dos pacotes, o desconto no Pix e controle se a loja aceita novos pedidos.
                </p>
              </div>

              <form onSubmit={handleSaveSettings} className="space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label
                      htmlFor="settings-price-one-pet"
                      className="block text-xs font-medium text-[#111318] mb-1.5"
                    >
                      Preço Pacote Individual (R$)
                    </label>
                    <input
                      id="settings-price-one-pet"
                      type="number"
                      step="0.01"
                      min="0"
                      max="100000"
                      required
                      value={priceOnePet}
                      onChange={(e) => setPriceOnePet(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-[#D0D5DD] rounded-lg focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="settings-price-two-pets"
                      className="block text-xs font-medium text-[#111318] mb-1.5"
                    >
                      Preço Pacote Dupla — 2 pets (R$)
                    </label>
                    <input
                      id="settings-price-two-pets"
                      type="number"
                      step="0.01"
                      min="0"
                      max="100000"
                      required
                      value={priceTwoPets}
                      onChange={(e) => setPriceTwoPets(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-[#D0D5DD] rounded-lg focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="settings-pix-discount"
                      className="block text-xs font-medium text-[#111318] mb-1.5"
                    >
                      Desconto no Pix (%)
                    </label>
                    <input
                      id="settings-pix-discount"
                      type="number"
                      step="0.5"
                      min="0"
                      max="90"
                      required
                      value={pixDiscountPercent}
                      onChange={(e) => setPixDiscountPercent(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-[#D0D5DD] rounded-lg focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                </div>

                <div className="p-4 rounded-xl border border-[#E4E6EB] bg-[#F8F9FA] flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-[#111318]">
                      Aceitar novos pedidos
                    </p>
                    <p className="text-xs text-[#525866] mt-0.5">
                      {acceptingOrders
                        ? 'Loja aberta para novos pedidos e checkout habilitado.'
                        : 'Loja pausada: visitantes veem aviso amigável e o checkout fica desabilitado.'}
                    </p>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={acceptingOrders}
                    aria-label="Aceitar novos pedidos"
                    onClick={() => setAcceptingOrders((prev) => !prev)}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                      acceptingOrders ? 'bg-[#16A34A]' : 'bg-[#D0D5DD]'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                        acceptingOrders ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {settingsFeedback && (
                  <p
                    className={`text-xs font-medium ${
                      settingsFeedback.type === 'ok' ? 'text-[#16A34A]' : 'text-[#DC2626]'
                    }`}
                  >
                    {settingsFeedback.message}
                  </p>
                )}

                <div className="pt-1">
                  <button
                    type="submit"
                    disabled={savingSettings || loading}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 rounded-lg transition-colors"
                  >
                    <Check className="w-4 h-4" />
                    {savingSettings ? 'Salvando...' : 'Salvar configurações'}
                  </button>
                </div>
              </form>
            </section>

            {/* B) Gerenciador de Códigos de Desconto (discount_coupons) */}
            <AdminSettingsCouponsSection />
          </div>
        )}
      </main>

      {/* Signed URL Photo Viewer & Download Modal */}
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
                  Enviadas por {photoModal.customerName} · Links temporários válidos por 1 hora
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

            <div className="p-5 overflow-y-auto">
              {photoModal.loading ? (
                <p className="py-10 text-center text-xs text-[#525866]">
                  Gerando links temporários seguros...
                </p>
              ) : photoModal.error ? (
                <div className="p-4 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B]">
                  {photoModal.error}
                </div>
              ) : photoModal.photos.length === 0 ? (
                <p className="py-8 text-center text-xs text-[#525866]">
                  Nenhuma foto disponível para visualização.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {photoModal.photos.map((photo, idx) => (
                    <div
                      key={`${photo.path}-${idx}`}
                      className="border border-[#E4E6EB] rounded-xl overflow-hidden bg-[#F8F9FA] flex flex-col"
                    >
                      <div className="aspect-square bg-[#111318] flex items-center justify-center overflow-hidden">
                        <img
                          src={photo.signedUrl}
                          alt={`Foto ${idx + 1} de ${photoModal.petName}`}
                          className="w-full h-full object-contain"
                        />
                      </div>
                      <div className="p-3 bg-white flex items-center justify-between gap-2">
                        <span className="text-xs font-mono text-[#525866] truncate">
                          {photo.path.split('/').pop() || `Foto ${idx + 1}`}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void triggerSignedPhotoDownload(photo, photoModal.petName, idx)
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg transition-colors shrink-0"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Baixar
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
