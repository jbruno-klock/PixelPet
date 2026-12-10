import { useState } from 'react';
import { MoreVertical, PlusSquare, Share, Smartphone, X } from 'lucide-react';

interface PwaInstallGuideModalProps {
  open: boolean;
  onClose: () => void;
  petName?: string;
  defaultTab?: 'ios' | 'android';
}

export function PwaInstallGuideModal({
  open,
  onClose,
  petName,
  defaultTab = 'ios',
}: PwaInstallGuideModalProps) {
  const [tab, setTab] = useState<'ios' | 'android'>(defaultTab);

  if (!open) return null;

  const displayPet = petName?.trim() || 'seu PixelPet';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Como adicionar à Tela de Início"
      data-testid="pwa-install-guide-modal"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#2A211C]/60 backdrop-blur-xs p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-3xl bg-[#FFFDF9] border border-[#E6D6BE] shadow-2xl overflow-hidden text-[#2A211C]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 pt-5 pb-4 border-b border-[#EFE3CE] flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-2xl bg-[#FBEAE3] text-[#E06D4D] flex items-center justify-center shrink-0">
              <Smartphone className="w-5 h-5" />
            </span>
            <div>
              <h2 className="font-display text-base font-extrabold leading-tight text-[#2A211C]">
                Instalar {displayPet} na Tela de Início
              </h2>
              <p className="text-xs text-[#63564D] mt-0.5">
                Abre em tela cheia como um app nativo, até sem internet.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar guia de instalação"
            className="w-8 h-8 rounded-full bg-[#F5ECDC] hover:bg-[#EBDDCA] text-[#5A4636] flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* OS Switcher */}
        <div className="px-5 pt-4">
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[#F4EAD8]">
            <button
              type="button"
              onClick={() => setTab('ios')}
              className={`py-2 px-3 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                tab === 'ios'
                  ? 'bg-[#FFFDF9] text-[#2A211C] shadow-xs'
                  : 'text-[#63564D] hover:text-[#2A211C]'
              }`}
            >
              iPhone e iPad (Safari)
            </button>
            <button
              type="button"
              onClick={() => setTab('android')}
              className={`py-2 px-3 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                tab === 'android'
                  ? 'bg-[#FFFDF9] text-[#2A211C] shadow-xs'
                  : 'text-[#63564D] hover:text-[#2A211C]'
              }`}
            >
              Android (Chrome)
            </button>
          </div>
        </div>

        {/* Steps */}
        <div className="p-5 space-y-3">
          {tab === 'ios' ? (
            <>
              <div className="flex items-start gap-3 p-3 rounded-2xl bg-[#FAF5EB] border border-[#EFE3CE]">
                <span className="w-7 h-7 rounded-xl bg-[#E06D4D] text-white font-bold text-xs flex items-center justify-center shrink-0">
                  1
                </span>
                <div className="text-xs leading-relaxed">
                  <p className="font-bold text-[#2A211C]">Abra este link no Safari</p>
                  <p className="text-[#63564D] mt-0.5">
                    No iPhone e iPad, a opção de instalar na tela inicial fica disponível pelo navegador Safari.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 p-3 rounded-2xl bg-[#FAF5EB] border border-[#EFE3CE]">
                <span className="w-7 h-7 rounded-xl bg-[#E06D4D] text-white font-bold text-xs flex items-center justify-center shrink-0">
                  2
                </span>
                <div className="text-xs leading-relaxed">
                  <p className="font-bold text-[#2A211C]">
                    Toque em Compartilhar{' '}
                    <Share className="inline-block w-3.5 h-3.5 text-[#E06D4D] align-text-bottom" />
                  </p>
                  <p className="text-[#63564D] mt-0.5">
                    É o ícone de quadrado com seta para cima na barra inferior (iPhone) ou superior (iPad).
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 p-3 rounded-2xl bg-[#FAF5EB] border border-[#EFE3CE]">
                <span className="w-7 h-7 rounded-xl bg-[#E06D4D] text-white font-bold text-xs flex items-center justify-center shrink-0">
                  3
                </span>
                <div className="text-xs leading-relaxed">
                  <p className="font-bold text-[#2A211C]">
                    Escolha &ldquo;Adicionar à Tela de Início&rdquo;{' '}
                    <PlusSquare className="inline-block w-3.5 h-3.5 text-[#E06D4D] align-text-bottom" />
                  </p>
                  <p className="text-[#63564D] mt-0.5">
                    Role o menu para baixo, toque na opção e confirme em <strong>Adicionar</strong>. O ícone do pet aparecerá junto aos seus apps!
                  </p>
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-start gap-3 p-3 rounded-2xl bg-[#FAF5EB] border border-[#EFE3CE]">
                <span className="w-7 h-7 rounded-xl bg-[#E06D4D] text-white font-bold text-xs flex items-center justify-center shrink-0">
                  1
                </span>
                <div className="text-xs leading-relaxed">
                  <p className="font-bold text-[#2A211C]">Abra no Google Chrome ou Edge</p>
                  <p className="text-[#63564D] mt-0.5">
                    Se o botão <strong>Instalar</strong> aparecer no topo, basta tocar nele para instalar em 1 clique.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 p-3 rounded-2xl bg-[#FAF5EB] border border-[#EFE3CE]">
                <span className="w-7 h-7 rounded-xl bg-[#E06D4D] text-white font-bold text-xs flex items-center justify-center shrink-0">
                  2
                </span>
                <div className="text-xs leading-relaxed">
                  <p className="font-bold text-[#2A211C]">
                    Ou toque no menu{' '}
                    <MoreVertical className="inline-block w-3.5 h-3.5 text-[#E06D4D] align-text-bottom" />{' '}
                    no canto superior direito
                  </p>
                  <p className="text-[#63564D] mt-0.5">
                    Toque em <strong>Instalar aplicativo</strong> ou <strong>Adicionar à tela inicial</strong>.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 p-3 rounded-2xl bg-[#FAF5EB] border border-[#EFE3CE]">
                <span className="w-7 h-7 rounded-xl bg-[#E06D4D] text-white font-bold text-xs flex items-center justify-center shrink-0">
                  3
                </span>
                <div className="text-xs leading-relaxed">
                  <p className="font-bold text-[#2A211C]">Confirme em Instalar</p>
                  <p className="text-[#63564D] mt-0.5">
                    Pronto! {displayPet} terá um ícone exclusivo na sua tela inicial e funcionará em tela cheia.
                  </p>
                </div>
              </div>
            </>
          )}

          <button
            type="button"
            onClick={onClose}
            className="w-full mt-2 py-2.5 px-4 rounded-2xl bg-[#2A211C] hover:bg-[#3F322B] text-[#FAF5EB] text-xs font-bold transition-colors cursor-pointer"
          >
            Entendi
          </button>
        </div>
      </div>
    </div>
  );
}
