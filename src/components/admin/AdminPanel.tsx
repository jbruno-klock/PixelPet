import { useState } from 'react';
import type { User } from 'firebase/auth';
import {
  BarChart3,
  Check,
  Code2,
  Copy,
  LogOut,
  Settings,
  ShieldCheck,
  Tag,
} from 'lucide-react';
import { AdminSalesTab } from './AdminSalesTab';
import { AdminCouponsTab } from './AdminCouponsTab';
import { AdminStoreCustomizerTab } from './AdminStoreCustomizerTab';
import { BOOTSTRAPPED_ADMIN_EMAIL } from '../../lib/defaults';
import {
  buildPetRuntimeConfig,
  buildPythonSpriteCleanerScript,
  buildWindowsEnginePs1,
} from '../../lib/windowsEngine';
import type { AdminUserRecord, Coupon, Order, OrderStatus, StoreConfig } from '../../types';

interface AdminPanelProps {
  user: User | null;
  isAdmin: boolean;
  authReady: boolean;
  config: StoreConfig;
  orders: Order[];
  coupons: Coupon[];
  admins: AdminUserRecord[];
  loadingData: boolean;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onRefresh: () => Promise<void>;
  onSaveConfig: (nextConfig: StoreConfig) => Promise<void>;
  onCreateCoupon: (
    data: Omit<Coupon, 'usedCount' | 'totalDiscountGiven' | 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
  onUpdateCoupon: (code: string, updates: Partial<Coupon>) => Promise<void>;
  onDeleteCoupon: (code: string) => Promise<void>;
  onReprocessOrder: (order: Order) => Promise<void>;
  onChangeOrderStatus: (order: Order, status: OrderStatus) => Promise<void>;
  onAddAdmin: (uid: string, email: string, displayName: string) => Promise<void>;
  onRemoveAdmin: (uid: string) => Promise<void>;
}

type AdminTab = 'sales' | 'coupons' | 'customize' | 'engine';

export function AdminPanel({
  user,
  isAdmin,
  authReady,
  config,
  orders,
  coupons,
  admins,
  loadingData,
  onSignIn,
  onSignOut,
  onRefresh,
  onSaveConfig,
  onCreateCoupon,
  onUpdateCoupon,
  onDeleteCoupon,
  onReprocessOrder,
  onChangeOrderStatus,
  onAddAdmin,
  onRemoveAdmin,
}: AdminPanelProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('sales');
  const [engineFile, setEngineFile] = useState<'config' | 'ps1' | 'python'>('config');
  const [copied, setCopied] = useState(false);

  if (!authReady) {
    return (
      <section className="max-w-xl mx-auto px-6 py-20 text-center text-sm text-[#525866]">
        Verificando credenciais de administrador...
      </section>
    );
  }

  if (!user) {
    return (
      <section className="max-w-lg mx-auto px-6 py-16">
        <div className="bg-white border border-[#E4E6EB] rounded-2xl p-8 space-y-5">
          <div className="w-10 h-10 rounded-xl bg-[#111318] text-white flex items-center justify-center">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-display text-2xl font-semibold text-[#111318]">
              Acesso de Administrador
            </h1>
            <p className="text-sm text-[#525866] mt-1.5 leading-relaxed">
              Entre com sua conta Google autorizada para personalizar todos os dados da loja, criar cupons de desconto e acompanhar vendas em tempo real.
            </p>
          </div>
          <div className="p-3.5 rounded-lg bg-[#F8F9FA] border border-[#E4E6EB] text-xs text-[#525866]">
            Administrador padrão configurado:{' '}
            <span className="font-mono font-medium text-[#111318]">{BOOTSTRAPPED_ADMIN_EMAIL}</span>
          </div>
          <button
            type="button"
            onClick={() => void onSignIn()}
            className="w-full py-3 px-4 text-sm font-semibold text-white bg-[#111318] hover:bg-[#272B36] rounded-lg transition-colors"
          >
            Entrar com Google
          </button>
        </div>
      </section>
    );
  }

  if (!isAdmin) {
    return (
      <section className="max-w-lg mx-auto px-6 py-16">
        <div className="bg-white border border-[#E4E6EB] rounded-2xl p-8 space-y-5">
          <h1 className="font-display text-2xl font-semibold text-[#111318]">
            Acesso restrito a administradores
          </h1>
          <p className="text-sm text-[#525866] leading-relaxed">
            A conta <span className="font-medium text-[#111318]">{user.email}</span> não possui permissão administrativa. Entre com a conta principal ({BOOTSTRAPPED_ADMIN_EMAIL}) ou peça ao administrador para autorizar seu UID abaixo.
          </p>
          <div className="p-3 rounded-lg bg-[#F8F9FA] border border-[#E4E6EB] text-xs font-mono text-[#111318] break-all">
            UID: {user.uid}
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="px-4 py-2.5 text-sm font-medium text-white bg-[#111318] hover:bg-[#272B36] rounded-lg"
            >
              Trocar de conta
            </button>
          </div>
        </div>
      </section>
    );
  }

  const sampleOrder: Order = orders[0] || {
    id: 'sample',
    orderNumber: 'PP-2026-001',
    userId: user.uid,
    customerName: 'Exemplo',
    customerEmail: user.email || '',
    packageType: 'duo',
    pets: [
      {
        name: 'Mostarda',
        animalType: 'gato',
        accessories: ['coleira'],
        personality: 'brabo',
        customDescription: 'Gato laranja listrado marrento',
        photoCount: 2,
      },
      {
        name: 'Lily',
        animalType: 'cachorro',
        accessories: ['bandana'],
        personality: 'eletrico',
        customDescription: 'Corgi energético',
        photoCount: 1,
      },
    ],
    toys: ['bolinha', 'ratinho', 'borboleta'],
    paymentMethod: 'pix',
    paymentStatus: 'paid',
    status: 'ready',
    pipelineStep: 5,
    subtotal: 79.8,
    discountAmount: 0,
    pixDiscountAmount: 3.99,
    totalAmount: 75.81,
  };

  const engineSourceText =
    engineFile === 'config'
      ? JSON.stringify(buildPetRuntimeConfig(sampleOrder), null, 2)
      : engineFile === 'ps1'
        ? buildWindowsEnginePs1()
        : buildPythonSpriteCleanerScript();

  const handleCopyCode = async () => {
    await navigator.clipboard.writeText(engineSourceText);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const navItems: Array<{ id: AdminTab; label: string; icon: typeof BarChart3 }> = [
    { id: 'sales', label: 'Vendas e Pedidos', icon: BarChart3 },
    { id: 'coupons', label: 'Cupons de Desconto', icon: Tag },
    { id: 'customize', label: 'Personalizar Loja', icon: Settings },
    { id: 'engine', label: 'Motor Windows e Worker', icon: Code2 },
  ];

  return (
    <section className="max-w-7xl mx-auto px-6 py-8">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Sidebar Navigation (SaaS Dashboard spec) */}
        <aside className="lg:col-span-3 bg-white border border-[#E4E6EB] rounded-2xl p-4 space-y-4 lg:sticky lg:top-24">
          <div className="px-2 pb-3 border-b border-[#E4E6EB]">
            <p className="text-xs text-[#525866]">Painel Administrativo</p>
            <p className="text-sm font-semibold text-[#111318] truncate mt-0.5">
              {user.displayName || user.email}
            </p>
          </div>

          <nav aria-label="Menu administrativo" className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#111318] text-white'
                      : 'text-[#525866] hover:bg-[#F8F9FA] hover:text-[#111318]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="pt-3 border-t border-[#E4E6EB]">
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-[#525866] hover:text-red-700 rounded-lg transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sair da conta
            </button>
          </div>
        </aside>

        {/* Main Workspace Viewport */}
        <div className="lg:col-span-9 min-w-0">
          {activeTab === 'sales' && (
            <AdminSalesTab
              orders={orders}
              loading={loadingData}
              onRefresh={onRefresh}
              onReprocessOrder={onReprocessOrder}
              onChangeOrderStatus={onChangeOrderStatus}
            />
          )}

          {activeTab === 'coupons' && (
            <AdminCouponsTab
              coupons={coupons}
              onCreateCoupon={onCreateCoupon}
              onUpdateCoupon={onUpdateCoupon}
              onDeleteCoupon={onDeleteCoupon}
            />
          )}

          {activeTab === 'customize' && (
            <AdminStoreCustomizerTab
              config={config}
              admins={admins}
              onSaveConfig={onSaveConfig}
              onAddAdmin={onAddAdmin}
              onRemoveAdmin={onRemoveAdmin}
            />
          )}

          {activeTab === 'engine' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-2xl font-semibold text-[#111318]">
                    Motor Windows C#/.NET e Worker Python
                  </h2>
                  <p className="text-sm text-[#525866] mt-0.5">
                    Código parametrizado incluído automaticamente em todo pacote ZIP entregue ao cliente.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyCode()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#111318] bg-white border border-[#E4E6EB] hover:border-[#111318] rounded-lg"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-[#16A34A]" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Copiado' : 'Copiar código'}
                </button>
              </div>

              <div className="flex items-center gap-1 p-1 bg-[#F1F3F5] rounded-lg w-fit">
                {(
                  [
                    { id: 'config', label: 'pet-config.json' },
                    { id: 'ps1', label: 'PixelPetEngine.ps1 (C#/.NET)' },
                    { id: 'python', label: 'process_sprites.py (Anti-Halo)' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setEngineFile(tab.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      engineFile === tab.id
                        ? 'bg-white text-[#111318] shadow-sm'
                        : 'text-[#525866] hover:text-[#111318]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <pre className="bg-[#14171F] text-[#E5E7EB] p-5 rounded-xl text-xs font-mono overflow-x-auto max-h-[540px] leading-relaxed">
                <code>{engineSourceText}</code>
              </pre>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
