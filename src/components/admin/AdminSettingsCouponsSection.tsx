import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, Pencil, Plus, Tag, Trash2, X } from 'lucide-react';
import {
  formatCouponAppliesToLabel,
  formatCouponDiscountSummary,
  getCouponDynamicStatus,
} from '../../lib/adminOrders';
import { formatBRL, normalizeCouponCode } from '../../lib/pricing';
import {
  deleteAdminCouponFromSupabase,
  fetchAdminCouponsFromSupabase,
  saveAdminCouponInSupabase,
  toggleAdminCouponActiveInSupabase,
} from '../../lib/supabaseAdminService';
import type {
  CouponAppliesTo,
  CouponDynamicStatus,
  SupabaseCouponDiscountType,
  SupabaseDiscountCoupon,
} from '../../types';

const STATUS_STYLE: Record<
  CouponDynamicStatus,
  { label: string; className: string }
> = {
  active: {
    label: 'Ativo',
    className: 'bg-[#DCFCE7] text-[#166534] border-[#BBF7D0]',
  },
  paused: {
    label: 'Pausado',
    className: 'bg-[#F3F4F6] text-[#4B5563] border-[#E5E7EB]',
  },
  exhausted: {
    label: 'Esgotado',
    className: 'bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]',
  },
  expired: {
    label: 'Expirado',
    className: 'bg-[#FEE2E2] text-[#991B1B] border-[#FECACA]',
  },
};

function toDateInputValue(iso: string | null): string {
  if (!iso) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(iso)) {
    return iso.slice(0, 10);
  }
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toISOString().slice(0, 10);
}

function formatExpirationPtBr(iso: string | null): string {
  if (!iso) return 'Sem validade';
  const datePart = toDateInputValue(iso);
  if (!datePart) return 'Sem validade';
  const [y, m, d] = datePart.split('-');
  if (!y || !m || !d) return 'Sem validade';
  return `${d}/${m}/${y}`;
}

export function AdminSettingsCouponsSection() {
  const [coupons, setCoupons] = useState<SupabaseDiscountCoupon[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Form state (create or edit)
  const [editingId, setEditingId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [discountType, setDiscountType] = useState<SupabaseCouponDiscountType>('percent');
  const [discountValue, setDiscountValue] = useState('10');
  const [appliesTo, setAppliesTo] = useState<CouponAppliesTo>('all');
  const [minOrderValue, setMinOrderValue] = useState('0');
  const [maxUses, setMaxUses] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [active, setActive] = useState(true);

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; message: string } | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const formCardRef = useRef<HTMLDivElement | null>(null);

  const loadCoupons = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetchAdminCouponsFromSupabase();
      if (res.error) {
        setLoadError(`Erro ao carregar cupons: ${res.error}`);
      } else {
        setCoupons(res.data);
      }
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Não foi possível carregar os códigos de desconto.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCoupons();
  }, [loadCoupons]);

  const resetForm = () => {
    setEditingId(null);
    setCode('');
    setDescription('');
    setDiscountType('percent');
    setDiscountValue('10');
    setAppliesTo('all');
    setMinOrderValue('0');
    setMaxUses('');
    setExpiresAt('');
    setActive(true);
  };

  const handleStartEdit = (coupon: SupabaseDiscountCoupon) => {
    setEditingId(coupon.id);
    setCode(coupon.code);
    setDescription(coupon.description);
    setDiscountType(coupon.discountType);
    setDiscountValue(String(coupon.discountValue));
    setAppliesTo(coupon.appliesTo);
    setMinOrderValue(String(coupon.minOrderValue || 0));
    setMaxUses(coupon.maxUses !== null ? String(coupon.maxUses) : '');
    setExpiresAt(toDateInputValue(coupon.expiresAt));
    setActive(coupon.active);
    setFeedback(null);
    setConfirmDeleteId(null);
    formCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const handleCopyCode = async (couponCode: string) => {
    try {
      await navigator.clipboard.writeText(couponCode);
      setCopiedCode(couponCode);
      window.setTimeout(() => {
        setCopiedCode((curr) => (curr === couponCode ? null : curr));
      }, 1800);
    } catch {
      // Clipboard API unavailable in restricted context
    }
  };

  const handleSubmitCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const cleanCode = normalizeCouponCode(code);
    if (cleanCode.length < 2) {
      setFeedback({ type: 'error', message: 'Digite um código com pelo menos 2 caracteres.' });
      return;
    }

    const parsedDiscount = Number(discountValue.replace(',', '.'));
    if (!Number.isFinite(parsedDiscount) || parsedDiscount <= 0) {
      setFeedback({ type: 'error', message: 'Informe um valor de desconto maior que zero.' });
      return;
    }
    if (discountType === 'percent' && (parsedDiscount < 1 || parsedDiscount > 100)) {
      setFeedback({
        type: 'error',
        message: 'Para porcentagem, o desconto deve ficar entre 1% e 100%.',
      });
      return;
    }

    const parsedMinOrder = Math.max(0, Number(minOrderValue.replace(',', '.')) || 0);
    const trimmedMaxUses = maxUses.trim();
    const parsedMaxUses =
      trimmedMaxUses.length > 0 ? Math.max(1, Math.floor(Number(trimmedMaxUses) || 0)) : null;

    setSaving(true);
    try {
      const res = await saveAdminCouponInSupabase(
        {
          code: cleanCode,
          description: description.trim(),
          discountType,
          discountValue: parsedDiscount,
          appliesTo,
          minOrderValue: parsedMinOrder,
          maxUses: parsedMaxUses,
          expiresAt: expiresAt.trim() || null,
          active,
        },
        editingId
      );

      if (!res.ok || !res.coupon) {
        setFeedback({
          type: 'error',
          message: res.error || 'Não foi possível salvar o código de desconto.',
        });
        return;
      }

      const savedCoupon = res.coupon;
      if (editingId) {
        setCoupons((prev) => prev.map((c) => (c.id === savedCoupon.id ? savedCoupon : c)));
        setFeedback({
          type: 'ok',
          message: `Cupom ${savedCoupon.code} atualizado com sucesso.`,
        });
      } else {
        setCoupons((prev) => [savedCoupon, ...prev.filter((c) => c.id !== savedCoupon.id)]);
        setFeedback({
          type: 'ok',
          message: `Cupom ${savedCoupon.code} criado e pronto para uso no checkout.`,
        });
      }
      resetForm();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro inesperado ao salvar cupom.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (coupon: SupabaseDiscountCoupon) => {
    setTogglingId(coupon.id);
    setFeedback(null);
    const nextActive = !coupon.active;
    try {
      const res = await toggleAdminCouponActiveInSupabase(coupon.id, nextActive);
      if (!res.ok) {
        setFeedback({
          type: 'error',
          message: res.error || 'Não foi possível alterar o status do cupom.',
        });
        return;
      }
      setCoupons((prev) =>
        prev.map((c) => (c.id === coupon.id ? { ...c, active: nextActive } : c))
      );
      setFeedback({
        type: 'ok',
        message: `Cupom ${coupon.code} ${nextActive ? 'ativado' : 'pausado'}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao atualizar cupom.',
      });
    } finally {
      setTogglingId(null);
    }
  };

  const handleConfirmDelete = async (coupon: SupabaseDiscountCoupon) => {
    setDeletingId(coupon.id);
    setFeedback(null);
    try {
      const res = await deleteAdminCouponFromSupabase(coupon.id);
      if (!res.ok) {
        setFeedback({
          type: 'error',
          message: res.error || 'Não foi possível excluir o cupom.',
        });
        return;
      }
      setCoupons((prev) => prev.filter((c) => c.id !== coupon.id));
      if (editingId === coupon.id) {
        resetForm();
      }
      setConfirmDeleteId(null);
      setFeedback({
        type: 'ok',
        message: `Cupom ${coupon.code} excluído.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao excluir cupom.',
      });
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <section
      aria-label="Gerenciador de Códigos de Desconto"
      className="bg-white border border-[#E4E6EB] rounded-xl overflow-hidden"
    >
      <div className="p-6 border-b border-[#E4E6EB]">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-[#111318] flex items-center gap-2">
              <Tag className="w-4 h-4 text-[#2563EB]" />
              B) Gerenciador de Códigos de Desconto (Cupons)
            </h2>
            <p className="text-xs text-[#525866] mt-1">
              Crie cupons percentuais (incluindo 100% cortesia) ou valor fixo em R$, com limite de usos, validade e restrição por plano.
            </p>
          </div>
          <span className="text-xs font-mono text-[#667085] shrink-0">
            {coupons.length} {coupons.length === 1 ? 'cupom' : 'cupons'}
          </span>
        </div>
      </div>

      {/* Create / Edit Form */}
      <div ref={formCardRef} className="p-6 border-b border-[#E4E6EB] bg-[#F8F9FA]/60">
        <div className="flex items-center justify-between gap-2 mb-4">
          <h3 className="text-sm font-semibold text-[#111318]">
            {editingId ? `Editando cupom ${code}` : 'Novo código de desconto'}
          </h3>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#525866] hover:text-[#111318] bg-white border border-[#D0D5DD] rounded-lg"
            >
              <X className="w-3.5 h-3.5" />
              Cancelar edição
            </button>
          )}
        </div>

        <form onSubmit={handleSubmitCoupon} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label
                htmlFor="coupon-form-code"
                className="block text-xs font-medium text-[#111318] mb-1.5"
              >
                Código do cupom *
              </label>
              <input
                id="coupon-form-code"
                type="text"
                required
                maxLength={40}
                value={code}
                onChange={(e) => setCode(normalizeCouponCode(e.target.value))}
                placeholder="Ex.: BEMVINDO10, VIP100"
                className="w-full px-3 py-2 text-sm font-mono uppercase border border-[#D0D5DD] rounded-lg bg-white focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            <div>
              <label
                htmlFor="coupon-form-type"
                className="block text-xs font-medium text-[#111318] mb-1.5"
              >
                Tipo de desconto *
              </label>
              <select
                id="coupon-form-type"
                value={discountType}
                onChange={(e) => setDiscountType(e.target.value as SupabaseCouponDiscountType)}
                className="w-full px-3 py-2 text-sm border border-[#D0D5DD] rounded-lg bg-white focus:outline-none focus:border-[#2563EB]"
              >
                <option value="percent">Porcentagem (%)</option>
                <option value="fixed">Valor fixo (R$)</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="coupon-form-value"
                className="block text-xs font-medium text-[#111318] mb-1.5"
              >
                {discountType === 'percent' ? 'Valor (% de 1 a 100) *' : 'Valor do desconto (R$) *'}
              </label>
              <input
                id="coupon-form-value"
                type="number"
                step={discountType === 'percent' ? '1' : '0.01'}
                min={discountType === 'percent' ? '1' : '0.01'}
                max={discountType === 'percent' ? '100' : '10000'}
                required
                value={discountValue}
                onChange={(e) => setDiscountValue(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-[#D0D5DD] rounded-lg bg-white focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            <div>
              <label
                htmlFor="coupon-form-applies"
                className="block text-xs font-medium text-[#111318] mb-1.5"
              >
                Plano aplicável
              </label>
              <select
                id="coupon-form-applies"
                value={appliesTo}
                onChange={(e) => setAppliesTo(e.target.value as CouponAppliesTo)}
                className="w-full px-3 py-2 text-sm border border-[#D0D5DD] rounded-lg bg-white focus:outline-none focus:border-[#2563EB]"
              >
                <option value="all">Todos os planos</option>
                <option value="1_pet">Apenas 1 Pet</option>
                <option value="2_pets">Apenas 2 Pets</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="sm:col-span-2 lg:col-span-1">
              <label
                htmlFor="coupon-form-desc"
                className="block text-xs font-medium text-[#111318] mb-1.5"
              >
                Descrição interna (opcional)
              </label>
              <input
                id="coupon-form-desc"
                type="text"
                maxLength={240}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Ex.: Parceria Instagram"
                className="w-full px-3 py-2 text-sm border border-[#D0D5DD] rounded-lg bg-white focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            <div>
              <label
                htmlFor="coupon-form-min"
                className="block text-xs font-medium text-[#111318] mb-1.5"
              >
                Pedido mínimo (R$)
              </label>
              <input
                id="coupon-form-min"
                type="number"
                step="0.01"
                min="0"
                max="100000"
                value={minOrderValue}
                onChange={(e) => setMinOrderValue(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-[#D0D5DD] rounded-lg bg-white focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            <div>
              <label
                htmlFor="coupon-form-max-uses"
                className="block text-xs font-medium text-[#111318] mb-1.5"
              >
                Limite de usos (vazio = ilimitado)
              </label>
              <input
                id="coupon-form-max-uses"
                type="number"
                step="1"
                min="1"
                max="1000000"
                value={maxUses}
                onChange={(e) => setMaxUses(e.target.value)}
                placeholder="Ilimitado"
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-[#D0D5DD] rounded-lg bg-white focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            <div>
              <label
                htmlFor="coupon-form-expires"
                className="block text-xs font-medium text-[#111318] mb-1.5"
              >
                Validade (opcional)
              </label>
              <input
                id="coupon-form-expires"
                type="date"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-[#D0D5DD] rounded-lg bg-white focus:outline-none focus:border-[#2563EB]"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
            <div className="flex items-center gap-3">
              <button
                type="button"
                role="switch"
                aria-checked={active}
                aria-label="Cupom ativo"
                onClick={() => setActive((prev) => !prev)}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                  active ? 'bg-[#16A34A]' : 'bg-[#D0D5DD]'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                    active ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
              <span className="text-xs font-medium text-[#111318]">
                {active ? 'Ativo imediatamente' : 'Salvar pausado (inativo)'}
              </span>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#111318] hover:bg-[#272B36] disabled:opacity-60 rounded-lg transition-colors"
            >
              {editingId ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
              {saving ? 'Salvando...' : editingId ? 'Salvar alterações do cupom' : 'Cadastrar cupom'}
            </button>
          </div>
        </form>

        {feedback && (
          <p
            className={`mt-3 text-xs font-medium ${
              feedback.type === 'ok' ? 'text-[#16A34A]' : 'text-[#DC2626]'
            }`}
          >
            {feedback.message}
          </p>
        )}
      </div>

      {/* Registered Coupons Table */}
      {loadError && (
        <div className="px-6 py-4 bg-[#FEF2F2] border-b border-[#FECACA] text-xs text-[#991B1B]">
          {loadError}
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-[#F8F9FA] border-b border-[#E4E6EB] text-[11px] font-semibold uppercase tracking-wider text-[#525866]">
              <th className="py-3 px-4">Código & Descrição</th>
              <th className="py-3 px-4">Desconto</th>
              <th className="py-3 px-4">Plano</th>
              <th className="py-3 px-4">Usos</th>
              <th className="py-3 px-4">Validade</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4 text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E4E6EB] text-sm">
            {loading ? (
              <tr>
                <td colSpan={7} className="py-8 text-center text-xs text-[#525866]">
                  Carregando cupons cadastrados...
                </td>
              </tr>
            ) : coupons.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-8 text-center text-xs text-[#525866]">
                  Nenhum código de desconto cadastrado ainda. Use o formulário acima para criar o primeiro.
                </td>
              </tr>
            ) : (
              coupons.map((coupon) => {
                const dynStatus = getCouponDynamicStatus(coupon);
                const badge = STATUS_STYLE[dynStatus];
                const isConfirmingDelete = confirmDeleteId === coupon.id;

                return (
                  <tr key={coupon.id} className="hover:bg-[#F8F9FA]/70 align-middle">
                    <td className="py-3.5 px-4 min-w-[180px]">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-[#111318] bg-[#F1F3F5] border border-[#E4E6EB] px-2 py-0.5 rounded">
                          {coupon.code}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopyCode(coupon.code)}
                          title={`Copiar código ${coupon.code}`}
                          aria-label={`Copiar código ${coupon.code}`}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] text-[#525866] hover:text-[#111318] hover:bg-[#F1F3F5] rounded transition-colors"
                        >
                          {copiedCode === coupon.code ? (
                            <>
                              <Check className="w-3 h-3 text-[#16A34A]" />
                              <span className="text-[#16A34A]">Copiado</span>
                            </>
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                      </div>
                      {coupon.description && (
                        <p className="text-xs text-[#525866] mt-1">{coupon.description}</p>
                      )}
                      {coupon.minOrderValue > 0 && (
                        <p className="text-[11px] text-[#667085] font-mono mt-0.5">
                          Mín.: {formatBRL(coupon.minOrderValue)}
                        </p>
                      )}
                    </td>

                    <td className="py-3.5 px-4 whitespace-nowrap font-mono text-xs font-semibold text-[#166534]">
                      {formatCouponDiscountSummary(coupon)}
                    </td>

                    <td className="py-3.5 px-4 whitespace-nowrap text-xs text-[#525866]">
                      {formatCouponAppliesToLabel(coupon.appliesTo)}
                    </td>

                    <td className="py-3.5 px-4 whitespace-nowrap font-mono text-xs text-[#111318] tabular-nums">
                      {coupon.usedCount} / {coupon.maxUses !== null ? coupon.maxUses : '∞'}
                    </td>

                    <td className="py-3.5 px-4 whitespace-nowrap font-mono text-xs text-[#525866]">
                      {formatExpirationPtBr(coupon.expiresAt)}
                    </td>

                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span
                        className={`inline-block px-2 py-0.5 text-[11px] font-medium rounded-md border ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                    </td>

                    <td className="py-3.5 px-4 whitespace-nowrap text-right">
                      <div className="inline-flex items-center justify-end gap-2">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={coupon.active}
                          aria-label={`${coupon.active ? 'Pausar' : 'Ativar'} cupom ${coupon.code}`}
                          disabled={togglingId === coupon.id}
                          onClick={() => void handleToggleActive(coupon)}
                          title={coupon.active ? 'Pausar cupom' : 'Ativar cupom'}
                          className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors disabled:opacity-50 ${
                            coupon.active ? 'bg-[#16A34A]' : 'bg-[#D0D5DD]'
                          }`}
                        >
                          <span
                            className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition ${
                              coupon.active ? 'translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleStartEdit(coupon)}
                          aria-label={`Editar cupom ${coupon.code}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#111318] bg-white hover:bg-[#F8F9FA] border border-[#D0D5DD] rounded-md transition-colors"
                        >
                          <Pencil className="w-3 h-3" />
                          Editar
                        </button>

                        {isConfirmingDelete ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={deletingId === coupon.id}
                              onClick={() => void handleConfirmDelete(coupon)}
                              className="px-2 py-1 text-[11px] font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-md disabled:opacity-50"
                            >
                              {deletingId === coupon.id ? '...' : 'Confirmar'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 text-[11px] font-medium text-[#525866] bg-[#F1F3F5] hover:bg-[#E4E6EB] rounded-md"
                            >
                              Cancelar
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(coupon.id)}
                            aria-label={`Excluir cupom ${coupon.code}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#991B1B] bg-[#FEE2E2] hover:bg-[#FECACA] border border-[#FCA5A5] rounded-md transition-colors"
                          >
                            <Trash2 className="w-3 h-3" />
                            Excluir
                          </button>
                        )}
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
  );
}
