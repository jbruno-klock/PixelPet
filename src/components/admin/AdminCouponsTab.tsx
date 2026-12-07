import React, { useState } from 'react';
import { Plus, Sparkles, Trash2 } from 'lucide-react';
import { DEFAULT_DEMO_COUPONS } from '../../lib/defaults';
import { formatBRL, normalizeCouponCode } from '../../lib/pricing';
import type { Coupon, DiscountType } from '../../types';

interface AdminCouponsTabProps {
  coupons: Coupon[];
  onCreateCoupon: (
    data: Omit<Coupon, 'usedCount' | 'totalDiscountGiven' | 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
  onUpdateCoupon: (code: string, updates: Partial<Coupon>) => Promise<void>;
  onDeleteCoupon: (code: string) => Promise<void>;
}

export function AdminCouponsTab({
  coupons,
  onCreateCoupon,
  onUpdateCoupon,
  onDeleteCoupon,
}: AdminCouponsTabProps) {
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [discountType, setDiscountType] = useState<DiscountType>('percentage');
  const [discountValue, setDiscountValue] = useState('15');
  const [minOrderAmount, setMinOrderAmount] = useState('0');
  const [maxUses, setMaxUses] = useState('100');
  const [expiresAt, setExpiresAt] = useState('2027-12-31');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const cleanCode = normalizeCouponCode(code);
    if (cleanCode.length < 2) {
      setFeedback({ type: 'err', text: 'O código deve ter pelo menos 2 caracteres (letras, números, _ ou -).' });
      return;
    }
    const val = Number(discountValue);
    if (!Number.isFinite(val) || val <= 0) {
      setFeedback({ type: 'err', text: 'Informe um valor de desconto maior que zero.' });
      return;
    }
    if (discountType === 'percentage' && val > 100) {
      setFeedback({ type: 'err', text: 'Desconto percentual não pode ultrapassar 100%.' });
      return;
    }
    setSaving(true);
    try {
      await onCreateCoupon({
        code: cleanCode,
        description: description.trim() || `Cupom ${cleanCode}`,
        discountType,
        discountValue: val,
        minOrderAmount: Math.max(0, Number(minOrderAmount) || 0),
        maxUses: Math.max(0, Math.floor(Number(maxUses) || 0)),
        active: true,
        expiresAt: expiresAt.trim(),
      });
      setCode('');
      setDescription('');
      setFeedback({ type: 'ok', text: `Cupom ${cleanCode} criado e ativo para o checkout.` });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao criar cupom.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSeedStarterCoupons = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      for (const starter of DEFAULT_DEMO_COUPONS) {
        if (!coupons.some((c) => c.code === starter.code)) {
          await onCreateCoupon({
            code: starter.code,
            description: starter.description,
            discountType: starter.discountType,
            discountValue: starter.discountValue,
            minOrderAmount: starter.minOrderAmount,
            maxUses: starter.maxUses,
            active: starter.active,
            expiresAt: starter.expiresAt,
          });
        }
      }
      setFeedback({ type: 'ok', text: 'Cupons iniciais PIXEL15 e DUPLA10 adicionados ao Firestore.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao criar cupons iniciais.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-semibold text-[#111318]">
            Cupons de Desconto
          </h2>
          <p className="text-sm text-[#525866] mt-0.5">
            Crie campanhas promocionais em porcentagem ou valor fixo com limite de usos e validade.
          </p>
        </div>
        {coupons.length === 0 && (
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSeedStarterCoupons()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#111318] bg-white border border-[#E4E6EB] hover:border-[#111318] rounded-lg"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#2563EB]" />
            Criar cupons iniciais (PIXEL15 e DUPLA10)
          </button>
        )}
      </div>

      {/* Create Coupon Form */}
      <form
        onSubmit={handleSubmit}
        className="bg-white border border-[#E4E6EB] rounded-xl p-6 space-y-4"
      >
        <h3 className="text-sm font-semibold text-[#111318]">Novo Cupom</h3>

        {feedback && (
          <div
            role="status"
            className={`p-3 text-xs font-medium rounded-lg border ${
              feedback.type === 'ok'
                ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                : 'bg-red-50 text-red-900 border-red-200'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label htmlFor="new-coupon-code" className="block text-xs font-medium text-[#525866] mb-1">
              Código do Cupom
            </label>
            <input
              id="new-coupon-code"
              type="text"
              required
              maxLength={32}
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="Ex.: PROMO20"
              className="w-full px-3 py-2 text-sm font-mono uppercase border border-[#D0D5DD] rounded-lg focus:outline-none focus:border-[#2563EB]"
            />
          </div>

          <div>
            <label htmlFor="new-coupon-type" className="block text-xs font-medium text-[#525866] mb-1">
              Tipo de Desconto
            </label>
            <select
              id="new-coupon-type"
              value={discountType}
              onChange={(e) => setDiscountType(e.target.value as DiscountType)}
              className="w-full px-3 py-2 text-sm border border-[#D0D5DD] rounded-lg bg-white focus:outline-none focus:border-[#2563EB]"
            >
              <option value="percentage">Porcentagem (%)</option>
              <option value="fixed">Valor Fixo (R$)</option>
            </select>
          </div>

          <div>
            <label htmlFor="new-coupon-value" className="block text-xs font-medium text-[#525866] mb-1">
              Valor ({discountType === 'percentage' ? '%' : 'R$'})
            </label>
            <input
              id="new-coupon-value"
              type="number"
              step="0.01"
              min="0.1"
              max={discountType === 'percentage' ? 100 : 10000}
              required
              value={discountValue}
              onChange={(e) => setDiscountValue(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-[#D0D5DD] rounded-lg focus:outline-none focus:border-[#2563EB]"
            />
          </div>

          <div>
            <label htmlFor="new-coupon-min" className="block text-xs font-medium text-[#525866] mb-1">
              Pedido Mínimo (R$)
            </label>
            <input
              id="new-coupon-min"
              type="number"
              step="0.01"
              min="0"
              value={minOrderAmount}
              onChange={(e) => setMinOrderAmount(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-[#D0D5DD] rounded-lg focus:outline-none focus:border-[#2563EB]"
            />
          </div>

          <div>
            <label htmlFor="new-coupon-max" className="block text-xs font-medium text-[#525866] mb-1">
              Limite de Usos (0 = ilimitado)
            </label>
            <input
              id="new-coupon-max"
              type="number"
              min="0"
              value={maxUses}
              onChange={(e) => setMaxUses(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-[#D0D5DD] rounded-lg focus:outline-none focus:border-[#2563EB]"
            />
          </div>

          <div>
            <label htmlFor="new-coupon-expiry" className="block text-xs font-medium text-[#525866] mb-1">
              Validade (opcional)
            </label>
            <input
              id="new-coupon-expiry"
              type="date"
              value={expiresAt}
              onChange={(e) => setExpiresAt(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono border border-[#D0D5DD] rounded-lg focus:outline-none focus:border-[#2563EB]"
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="new-coupon-desc" className="block text-xs font-medium text-[#525866] mb-1">
              Descrição interna da campanha
            </label>
            <input
              id="new-coupon-desc"
              type="text"
              maxLength={200}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ex.: Cupom para influenciadores de Instagram"
              className="w-full px-3 py-2 text-sm border border-[#D0D5DD] rounded-lg focus:outline-none focus:border-[#2563EB]"
            />
          </div>
        </div>

        <div className="pt-2 flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 rounded-lg transition-colors"
          >
            <Plus className="w-4 h-4" />
            {saving ? 'Salvando...' : 'Criar Cupom'}
          </button>
        </div>
      </form>

      {/* Active & Past Coupons Table */}
      <div className="bg-white border border-[#E4E6EB] rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E4E6EB] text-[11px] font-medium text-[#525866] bg-[#F8F9FA]">
                <th className="py-3 px-4">Código</th>
                <th className="py-3 px-4">Benefício</th>
                <th className="py-3 px-4">Regras</th>
                <th className="py-3 px-4 text-right">Usos</th>
                <th className="py-3 px-4 text-right">Desconto Concedido</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E6EB] text-xs">
              {coupons.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 px-4 text-center text-[#525866]">
                    Nenhum cupom cadastrado no banco de dados ainda. Crie seu primeiro cupom acima.
                  </td>
                </tr>
              ) : (
                coupons.map((c) => (
                  <tr key={c.code} className="hover:bg-[#F8F9FA]">
                    <td className="py-3 px-4">
                      <span className="font-mono font-semibold text-[#111318]">{c.code}</span>
                      {c.description && (
                        <span className="block text-[#525866] mt-0.5">{c.description}</span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono font-medium text-[#111318] tabular-nums">
                      {c.discountType === 'percentage'
                        ? `${c.discountValue}% OFF`
                        : `${formatBRL(c.discountValue)} OFF`}
                    </td>
                    <td className="py-3 px-4 text-[#525866]">
                      Mín. {formatBRL(c.minOrderAmount)} ·{' '}
                      {c.expiresAt ? `Até ${c.expiresAt}` : 'Sem expiração'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#111318]">
                      {c.usedCount} / {c.maxUses === 0 ? '∞' : c.maxUses}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#525866]">
                      {formatBRL(c.totalDiscountGiven)}
                    </td>
                    <td className="py-3 px-4">
                      <span className={c.active ? 'text-[#16A34A] font-medium' : 'text-[#525866]'}>
                        {c.active ? 'Ativo' : 'Pausado'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void onUpdateCoupon(c.code, { active: !c.active })}
                          className="px-2.5 py-1.5 text-xs font-medium text-[#111318] bg-[#F1F3F5] hover:bg-[#E4E6EB] rounded-md"
                        >
                          {c.active ? 'Pausar' : 'Ativar'}
                        </button>
                        <button
                          type="button"
                          aria-label={`Excluir cupom ${c.code}`}
                          onClick={() => void onDeleteCoupon(c.code)}
                          className="p-1.5 text-red-700 hover:bg-red-50 rounded-md"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
