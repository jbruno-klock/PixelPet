import React, { useEffect, useState } from 'react';
import { Plus, RotateCcw, Save, Trash2, UserPlus } from 'lucide-react';
import { BOOTSTRAPPED_ADMIN_EMAIL, DEFAULT_STORE_CONFIG } from '../../lib/defaults';
import type { AdminUserRecord, StoreConfig } from '../../types';

interface AdminStoreCustomizerTabProps {
  config: StoreConfig;
  admins: AdminUserRecord[];
  onSaveConfig: (nextConfig: StoreConfig) => Promise<void>;
  onAddAdmin: (uid: string, email: string, displayName: string) => Promise<void>;
  onRemoveAdmin: (uid: string) => Promise<void>;
}

export function AdminStoreCustomizerTab({
  config,
  admins,
  onSaveConfig,
  onAddAdmin,
  onRemoveAdmin,
}: AdminStoreCustomizerTabProps) {
  const [draft, setDraft] = useState<StoreConfig>(config);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [newAccessoryLabel, setNewAccessoryLabel] = useState('');
  const [newToyLabel, setNewToyLabel] = useState('');
  const [newToyPrice, setNewToyPrice] = useState('9.90');

  // Admin invite inputs
  const [adminUid, setAdminUid] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminName, setAdminName] = useState('');

  useEffect(() => {
    setDraft(config);
  }, [config]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      await onSaveConfig(draft);
      setFeedback({
        type: 'ok',
        text: 'Todas as personalizações foram salvas e já estão ativas na loja.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao salvar configurações.',
      });
    } finally {
      setSaving(false);
    }
  };

  const addAccessory = () => {
    const label = newAccessoryLabel.trim();
    if (!label) return;
    const id = label.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    if (draft.accessories.some((a) => a.id === id)) return;
    setDraft((prev) => ({
      ...prev,
      accessories: [...prev.accessories, { id, label, enabled: true }],
    }));
    setNewAccessoryLabel('');
  };

  const addToy = () => {
    const label = newToyLabel.trim();
    if (!label) return;
    const id = label.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    setDraft((prev) => ({
      ...prev,
      toys: [
        ...prev.toys,
        {
          id,
          label,
          description: 'Brinquedo interativo personalizado para o motor Windows.',
          price: Math.max(0, Number(newToyPrice) || 0),
          enabled: true,
        },
      ],
    }));
    setNewToyLabel('');
  };

  const handleAddAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminUid.trim() || !adminEmail.trim()) return;
    await onAddAdmin(adminUid.trim(), adminEmail.trim(), adminName.trim() || adminEmail.trim());
    setAdminUid('');
    setAdminEmail('');
    setAdminName('');
  };

  return (
    <div className="space-y-8">
      <form onSubmit={handleSave} className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#111318]">
              Personalizar Loja e Dados
            </h2>
            <p className="text-sm text-[#525866] mt-0.5">
              Edite marca, textos da página de venda, preços, animais, acessórios, personalidades e brinquedos.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setDraft(DEFAULT_STORE_CONFIG)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#525866] bg-white border border-[#E4E6EB] hover:text-[#111318] rounded-lg"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restaurar padrões
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 rounded-lg"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Salvando...' : 'Salvar alterações'}
            </button>
          </div>
        </div>

        {feedback && (
          <div
            role="status"
            className={`p-3.5 text-sm font-medium rounded-xl border ${
              feedback.type === 'ok'
                ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                : 'bg-red-50 text-red-900 border-red-200'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Section 1: Brand & Hero Copy */}
        <div className="bg-white border border-[#E4E6EB] rounded-xl p-6 space-y-4">
          <h3 className="text-sm font-semibold text-[#111318]">Identidade e Textos da Página</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="cfg-brand" className="block text-xs font-medium text-[#525866] mb-1">
                Nome da Marca
              </label>
              <input
                id="cfg-brand"
                type="text"
                maxLength={80}
                value={draft.brandName}
                onChange={(e) => setDraft({ ...draft, brandName: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#D0D5DD] rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="cfg-cta" className="block text-xs font-medium text-[#525866] mb-1">
                Texto do Botão Principal (CTA)
              </label>
              <input
                id="cfg-cta"
                type="text"
                maxLength={60}
                value={draft.heroCtaText}
                onChange={(e) => setDraft({ ...draft, heroCtaText: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#D0D5DD] rounded-lg"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="cfg-hero-title" className="block text-xs font-medium text-[#525866] mb-1">
                Título Principal do Hero
              </label>
              <input
                id="cfg-hero-title"
                type="text"
                maxLength={220}
                value={draft.heroTitle}
                onChange={(e) => setDraft({ ...draft, heroTitle: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#D0D5DD] rounded-lg"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="cfg-hero-sub" className="block text-xs font-medium text-[#525866] mb-1">
                Subtítulo do Hero
              </label>
              <textarea
                id="cfg-hero-sub"
                rows={2}
                maxLength={500}
                value={draft.heroSubtitle}
                onChange={(e) => setDraft({ ...draft, heroSubtitle: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#D0D5DD] rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="cfg-email" className="block text-xs font-medium text-[#525866] mb-1">
                E-mail de Suporte
              </label>
              <input
                id="cfg-email"
                type="email"
                value={draft.supportEmail}
                onChange={(e) => setDraft({ ...draft, supportEmail: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#D0D5DD] rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="cfg-whatsapp" className="block text-xs font-medium text-[#525866] mb-1">
                WhatsApp / Contato
              </label>
              <input
                id="cfg-whatsapp"
                type="text"
                value={draft.supportWhatsapp}
                onChange={(e) => setDraft({ ...draft, supportWhatsapp: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#D0D5DD] rounded-lg"
              />
            </div>
            <div className="sm:col-span-2">
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="cfg-banner" className="text-xs font-medium text-[#525866]">
                  Faixa Promocional no Topo
                </label>
                <label className="inline-flex items-center gap-2 text-xs text-[#111318]">
                  <input
                    type="checkbox"
                    checked={draft.announcementEnabled}
                    onChange={(e) => setDraft({ ...draft, announcementEnabled: e.target.checked })}
                  />
                  Exibir faixa
                </label>
              </div>
              <input
                id="cfg-banner"
                type="text"
                maxLength={180}
                value={draft.announcementText}
                onChange={(e) => setDraft({ ...draft, announcementText: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#D0D5DD] rounded-lg"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="cfg-footer" className="block text-xs font-medium text-[#525866] mb-1">
                Nota de Rodapé / Garantia
              </label>
              <input
                id="cfg-footer"
                type="text"
                maxLength={240}
                value={draft.footerNote}
                onChange={(e) => setDraft({ ...draft, footerNote: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#D0D5DD] rounded-lg"
              />
            </div>
          </div>
        </div>

        {/* Section 2: Pricing */}
        <div className="bg-white border border-[#E4E6EB] rounded-xl p-6 space-y-4">
          <h3 className="text-sm font-semibold text-[#111318]">Preços dos Pacotes e Pix</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="cfg-price-ind" className="block text-xs font-medium text-[#525866] mb-1">
                Pacote Individual (R$)
              </label>
              <input
                id="cfg-price-ind"
                type="number"
                step="0.10"
                min="0"
                value={draft.pricing.individualPrice}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    pricing: { ...draft.pricing, individualPrice: Number(e.target.value) },
                  })
                }
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-[#D0D5DD] rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="cfg-price-duo" className="block text-xs font-medium text-[#525866] mb-1">
                Pacote Dupla — 2 Pets (R$)
              </label>
              <input
                id="cfg-price-duo"
                type="number"
                step="0.10"
                min="0"
                value={draft.pricing.duoPrice}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    pricing: { ...draft.pricing, duoPrice: Number(e.target.value) },
                  })
                }
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-[#D0D5DD] rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="cfg-pix-disc" className="block text-xs font-medium text-[#525866] mb-1">
                Desconto no Pix (%)
              </label>
              <input
                id="cfg-pix-disc"
                type="number"
                step="1"
                min="0"
                max="90"
                value={draft.pricing.pixDiscountPercent}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    pricing: { ...draft.pricing, pixDiscountPercent: Number(e.target.value) },
                  })
                }
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-[#D0D5DD] rounded-lg"
              />
            </div>
          </div>
        </div>

        {/* Section 3: Toys & Upsells */}
        <div className="bg-white border border-[#E4E6EB] rounded-xl p-6 space-y-4">
          <h3 className="text-sm font-semibold text-[#111318]">Brinquedos e Upsells</h3>
          <div className="space-y-2.5">
            {draft.toys.map((toy, idx) => (
              <div
                key={toy.id}
                className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center p-3 rounded-lg bg-[#F8F9FA] border border-[#E4E6EB]"
              >
                <div className="sm:col-span-4">
                  <input
                    type="text"
                    aria-label={`Nome do brinquedo ${toy.label}`}
                    value={toy.label}
                    onChange={(e) => {
                      const next = [...draft.toys];
                      next[idx] = { ...toy, label: e.target.value };
                      setDraft({ ...draft, toys: next });
                    }}
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#D0D5DD] rounded-md"
                  />
                </div>
                <div className="sm:col-span-4">
                  <input
                    type="text"
                    aria-label={`Descrição do brinquedo ${toy.label}`}
                    value={toy.description || ''}
                    onChange={(e) => {
                      const next = [...draft.toys];
                      next[idx] = { ...toy, description: e.target.value };
                      setDraft({ ...draft, toys: next });
                    }}
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#D0D5DD] rounded-md"
                  />
                </div>
                <div className="sm:col-span-2">
                  <input
                    type="number"
                    step="0.10"
                    min="0"
                    aria-label={`Preço do brinquedo ${toy.label}`}
                    value={toy.price}
                    onChange={(e) => {
                      const next = [...draft.toys];
                      next[idx] = { ...toy, price: Number(e.target.value) };
                      setDraft({ ...draft, toys: next });
                    }}
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-[#D0D5DD] rounded-md"
                  />
                </div>
                <div className="sm:col-span-2 flex items-center justify-end gap-2">
                  <label className="inline-flex items-center gap-1.5 text-xs text-[#111318]">
                    <input
                      type="checkbox"
                      checked={toy.enabled}
                      onChange={(e) => {
                        const next = [...draft.toys];
                        next[idx] = { ...toy, enabled: e.target.checked };
                        setDraft({ ...draft, toys: next });
                      }}
                    />
                    Ativo
                  </label>
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2">
            <input
              type="text"
              value={newToyLabel}
              onChange={(e) => setNewToyLabel(e.target.value)}
              placeholder="Novo brinquedo (ex.: Laser Vermelho)"
              className="flex-1 min-w-[200px] px-3 py-2 text-xs border border-[#D0D5DD] rounded-lg"
            />
            <input
              type="number"
              step="0.10"
              value={newToyPrice}
              onChange={(e) => setNewToyPrice(e.target.value)}
              className="w-24 px-3 py-2 text-xs font-mono border border-[#D0D5DD] rounded-lg"
            />
            <button
              type="button"
              onClick={addToy}
              className="inline-flex items-center gap-1 px-3.5 py-2 text-xs font-medium text-[#111318] bg-[#F1F3F5] hover:bg-[#E4E6EB] rounded-lg"
            >
              <Plus className="w-3.5 h-3.5" />
              Adicionar
            </button>
          </div>
        </div>

        {/* Section 4: Personalities, Animals & Accessories */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-[#E4E6EB] rounded-xl p-6 space-y-3">
            <h3 className="text-sm font-semibold text-[#111318]">Personalidades</h3>
            {draft.personalities.map((p, idx) => (
              <div key={p.id} className="p-3 rounded-lg bg-[#F8F9FA] border border-[#E4E6EB] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <input
                    type="text"
                    aria-label={`Título da personalidade ${p.id}`}
                    value={p.label}
                    onChange={(e) => {
                      const next = [...draft.personalities];
                      next[idx] = { ...p, label: e.target.value };
                      setDraft({ ...draft, personalities: next });
                    }}
                    className="flex-1 px-2.5 py-1.5 text-xs font-medium bg-white border border-[#D0D5DD] rounded-md"
                  />
                  <label className="inline-flex items-center gap-1.5 text-xs">
                    <input
                      type="checkbox"
                      checked={p.enabled}
                      onChange={(e) => {
                        const next = [...draft.personalities];
                        next[idx] = { ...p, enabled: e.target.checked };
                        setDraft({ ...draft, personalities: next });
                      }}
                    />
                    Ativo
                  </label>
                </div>
                <input
                  type="text"
                  aria-label={`Subtítulo da personalidade ${p.id}`}
                  value={p.tagline}
                  onChange={(e) => {
                    const next = [...draft.personalities];
                    next[idx] = { ...p, tagline: e.target.value };
                    setDraft({ ...draft, personalities: next });
                  }}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#D0D5DD] rounded-md"
                />
              </div>
            ))}
          </div>

          <div className="bg-white border border-[#E4E6EB] rounded-xl p-6 space-y-5">
            <div>
              <h3 className="text-sm font-semibold text-[#111318] mb-3">Tipos de Animais</h3>
              <div className="grid grid-cols-2 gap-2">
                {draft.animalTypes.map((a, idx) => (
                  <label
                    key={a.id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[#F8F9FA] border border-[#E4E6EB] text-xs"
                  >
                    <span className="font-medium text-[#111318]">{a.label}</span>
                    <input
                      type="checkbox"
                      checked={a.enabled}
                      onChange={(e) => {
                        const next = [...draft.animalTypes];
                        next[idx] = { ...a, enabled: e.target.checked };
                        setDraft({ ...draft, animalTypes: next });
                      }}
                    />
                  </label>
                ))}
              </div>
            </div>

            <div className="pt-4 border-t border-[#E4E6EB]">
              <h3 className="text-sm font-semibold text-[#111318] mb-3">Acessórios Disponíveis</h3>
              <div className="flex flex-wrap gap-2 mb-3">
                {draft.accessories.map((acc, idx) => (
                  <label
                    key={acc.id}
                    className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#F8F9FA] border border-[#E4E6EB] text-xs"
                  >
                    <input
                      type="checkbox"
                      checked={acc.enabled}
                      onChange={(e) => {
                        const next = [...draft.accessories];
                        next[idx] = { ...acc, enabled: e.target.checked };
                        setDraft({ ...draft, accessories: next });
                      }}
                    />
                    <span>{acc.label}</span>
                  </label>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newAccessoryLabel}
                  onChange={(e) => setNewAccessoryLabel(e.target.value)}
                  placeholder="Novo acessório (ex.: Cachecol)"
                  className="flex-1 px-3 py-2 text-xs border border-[#D0D5DD] rounded-lg"
                />
                <button
                  type="button"
                  onClick={addAccessory}
                  className="px-3 py-2 text-xs font-medium text-[#111318] bg-[#F1F3F5] hover:bg-[#E4E6EB] rounded-lg"
                >
                  Adicionar
                </button>
              </div>
            </div>
          </div>
        </div>
      </form>

      {/* Section 5: Authorized Administrators */}
      <div className="bg-white border border-[#E4E6EB] rounded-xl p-6 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-[#111318]">Administradores Autorizados</h3>
          <p className="text-xs text-[#525866] mt-0.5">
            Conta principal protegida: <span className="font-mono text-[#111318]">{BOOTSTRAPPED_ADMIN_EMAIL}</span>. Você pode autorizar outros UIDs do Firebase Auth abaixo.
          </p>
        </div>

        <form onSubmit={handleAddAdminSubmit} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <input
            type="text"
            required
            value={adminUid}
            onChange={(e) => setAdminUid(e.target.value)}
            placeholder="UID do usuário"
            className="px-3 py-2 text-xs font-mono border border-[#D0D5DD] rounded-lg"
          />
          <input
            type="email"
            required
            value={adminEmail}
            onChange={(e) => setAdminEmail(e.target.value)}
            placeholder="E-mail Google"
            className="px-3 py-2 text-xs border border-[#D0D5DD] rounded-lg"
          />
          <input
            type="text"
            value={adminName}
            onChange={(e) => setAdminName(e.target.value)}
            placeholder="Nome (opcional)"
            className="px-3 py-2 text-xs border border-[#D0D5DD] rounded-lg"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#111318] hover:bg-[#272B36] rounded-lg"
          >
            <UserPlus className="w-3.5 h-3.5" />
            Adicionar Admin
          </button>
        </form>

        {admins.length > 0 && (
          <div className="divide-y divide-[#E4E6EB] border-t border-[#E4E6EB]">
            {admins.map((adm) => (
              <div key={adm.uid} className="py-2.5 flex items-center justify-between text-xs">
                <div>
                  <span className="font-medium text-[#111318]">{adm.displayName || adm.email}</span>
                  <span className="text-[#525866] ml-2 font-mono">{adm.uid}</span>
                </div>
                <button
                  type="button"
                  aria-label={`Remover admin ${adm.email}`}
                  onClick={() => void onRemoveAdmin(adm.uid)}
                  className="p-1.5 text-red-700 hover:bg-red-50 rounded-md"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
