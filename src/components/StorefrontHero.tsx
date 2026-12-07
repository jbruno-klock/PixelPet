import { useState } from 'react';
import { ArrowRight, Check } from 'lucide-react';
import { RealSpriteCutout } from './RealSpriteCutout';
import { formatBRL } from '../lib/pricing';
import type { StoreConfig } from '../types';

interface StorefrontHeroProps {
  config: StoreConfig;
  onStartConfigurator: () => void;
}

type DesktopBackdrop = 'oled' | 'slate' | 'light';

export function StorefrontHero({ config, onStartConfigurator }: StorefrontHeroProps) {
  const [backdrop, setBackdrop] = useState<DesktopBackdrop>('oled');
  const [previewMode, setPreviewMode] = useState<'duo' | 'individual'>('duo');
  const [leftBounce, setLeftBounce] = useState(false);
  const [rightBounce, setRightBounce] = useState(false);

  const triggerBounce = (side: 'left' | 'right') => {
    if (side === 'left') {
      setLeftBounce(true);
      window.setTimeout(() => setLeftBounce(false), 450);
    } else {
      setRightBounce(true);
      window.setTimeout(() => setRightBounce(false), 450);
    }
  };

  const backdropStyle: Record<DesktopBackdrop, string> = {
    oled: 'bg-[#07080B]',
    slate: 'bg-[#1D2330]',
    light: 'bg-[#E9EDF4]',
  };

  const taskbarStyle: Record<DesktopBackdrop, string> = {
    oled: 'bg-[#D6D8DD] text-[#111318] border-t border-white/40',
    slate: 'bg-[#262D3D] text-white/85 border-t border-white/10',
    light: 'bg-[#F3F5F8] text-[#111318] border-t border-[#D0D5DD]',
  };

  return (
    <div className="space-y-20">
      {/* Hero Split Section */}
      <section className="max-w-6xl mx-auto px-6 pt-10 lg:pt-14">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-between py-2">
            <div>
              <p className="text-xs font-medium text-[#525866] mb-4">
                Windows 10 e 11 · Execução nativa leve · Transparência real por pixel
              </p>
              <h1
                className="font-display font-semibold tracking-tight text-[#111318] leading-[1.08] mb-5"
                style={{ fontSize: 'clamp(2.25rem, 3.8vw, 3.35rem)', textWrap: 'balance' }}
              >
                {config.heroTitle}
              </h1>
              <p className="text-base text-[#525866] leading-relaxed max-w-xl mb-8">
                {config.heroSubtitle}
              </p>

              <div className="flex flex-wrap items-center gap-4 mb-6">
                <button
                  type="button"
                  onClick={onStartConfigurator}
                  className="inline-flex items-center gap-2 px-6 py-3.5 text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  {config.heroCtaText}
                  <ArrowRight className="w-4 h-4" />
                </button>
                <a
                  href="#como-funciona"
                  className="inline-flex items-center px-4 py-3.5 text-sm font-medium text-[#111318] hover:text-[#2563EB] transition-colors whitespace-nowrap shrink-0"
                >
                  Ver como funciona
                </a>
              </div>

              {config.acceptingOrders === false && (
                <p
                  role="status"
                  className="mb-6 text-xs font-medium text-[#92400E] bg-[#FEF3C7] border border-[#FDE68A] rounded-lg px-3.5 py-2.5 max-w-xl"
                >
                  Novos pedidos estão temporariamente pausados. Voltaremos em breve!
                </p>
              )}
            </div>

            <div className="pt-6 border-t border-[#E4E6EB] grid grid-cols-2 sm:grid-cols-3 gap-4">
              <div>
                <p className="text-xs text-[#525866]">Pacote Individual</p>
                <p className="font-mono text-lg font-semibold text-[#111318] tabular-nums mt-0.5">
                  {formatBRL(config.pricing.individualPrice)}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#525866]">Pacote Dupla (2 pets)</p>
                <p className="font-mono text-lg font-semibold text-[#111318] tabular-nums mt-0.5">
                  {formatBRL(config.pricing.duoPrice)}
                </p>
              </div>
              <div className="col-span-2 sm:col-span-1">
                <p className="text-xs text-[#525866]">Desconto no Pix</p>
                <p className="font-mono text-lg font-semibold text-[#16A34A] tabular-nums mt-0.5">
                  {config.pricing.pixDiscountPercent}% OFF
                </p>
              </div>
            </div>
          </div>

          {/* Faithful Real-Sprite Windows Desktop Preview */}
          <div className="lg:col-span-6 flex flex-col">
            <div className="h-full min-h-[380px] rounded-2xl overflow-hidden border border-[#E4E6EB] bg-white flex flex-col">
              {/* Preview controls bar */}
              <div className="px-4 py-3 border-b border-[#E4E6EB] bg-[#F8F9FA] flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#111318]">
                  Aparência real na barra de tarefas
                </span>
                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-0.5 p-0.5 bg-[#E4E6EB]/70 rounded-md">
                    {(
                      [
                        { id: 'oled', label: 'Fundo Preto' },
                        { id: 'slate', label: 'Escuro' },
                        { id: 'light', label: 'Claro' },
                      ] as const
                    ).map((bg) => (
                      <button
                        key={bg.id}
                        type="button"
                        onClick={() => setBackdrop(bg.id)}
                        className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                          backdrop === bg.id
                            ? 'bg-white text-[#111318] shadow-xs'
                            : 'text-[#525866] hover:text-[#111318]'
                        }`}
                      >
                        {bg.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-0.5 p-0.5 bg-[#E4E6EB]/70 rounded-md">
                    <button
                      type="button"
                      onClick={() => setPreviewMode('duo')}
                      className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                        previewMode === 'duo'
                          ? 'bg-white text-[#111318] shadow-xs'
                          : 'text-[#525866] hover:text-[#111318]'
                      }`}
                    >
                      Dupla
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewMode('individual')}
                      className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                        previewMode === 'individual'
                          ? 'bg-white text-[#111318] shadow-xs'
                          : 'text-[#525866] hover:text-[#111318]'
                      }`}
                    >
                      1 Pet
                    </button>
                  </div>
                </div>
              </div>

              {/* Simulated Windows Desktop Canvas */}
              <div
                className={`relative flex-1 flex flex-col transition-colors duration-200 ${backdropStyle[backdrop]}`}
              >
                <div className="px-5 pt-4 flex items-center justify-between">
                  <p
                    className={`text-xs ${
                      backdrop === 'light' ? 'text-[#525866]' : 'text-white/60'
                    }`}
                  >
                    Clique nos pets para testar carinho · Transparência real sem bordas brancas
                  </p>
                </div>

                {/* Real Pixel Art Pets sitting flush on top of the Windows Taskbar */}
                <div className="mt-auto px-8 pt-10 flex items-end justify-around">
                  {previewMode === 'duo' && (
                    <button
                      type="button"
                      onClick={() => triggerBounce('left')}
                      aria-label="Fazer carinho no gato escuro de demonstração"
                      className="relative group bg-transparent border-0 p-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#2563EB] rounded"
                    >
                      {leftBounce && (
                        <span className="absolute -top-6 left-1/2 -translate-x-1/2 font-mono text-sm font-bold text-[#EF4444]">
                          ♥
                        </span>
                      )}
                      <div
                        className={`transition-transform duration-200 ${
                          leftBounce ? '-translate-y-3' : 'group-hover:-translate-y-1'
                        }`}
                      >
                        <RealSpriteCutout
                          side="left"
                          height={152}
                          alt="Sprite final real de gato preto/cinza escuro em pixel art sentado sobre a barra de tarefas"
                        />
                      </div>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => triggerBounce('right')}
                    aria-label="Fazer carinho no gato branco e laranja de demonstração"
                    className="relative group bg-transparent border-0 p-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#2563EB] rounded"
                  >
                    {rightBounce && (
                      <span className="absolute -top-6 left-1/2 -translate-x-1/2 font-mono text-sm font-bold text-[#EF4444]">
                        ♥
                      </span>
                    )}
                    <div
                      className={`transition-transform duration-200 ${
                        rightBounce ? '-translate-y-3' : 'group-hover:-translate-y-1'
                      }`}
                    >
                      <RealSpriteCutout
                        side="right"
                        height={152}
                        alt="Sprite final real de gato branco com manchas laranja em pixel art sentado sobre a barra de tarefas"
                      />
                    </div>
                  </button>
                </div>

                {/* Windows Taskbar Strip */}
                <div
                  className={`h-9 px-4 flex items-center justify-between text-[11px] font-mono ${taskbarStyle[backdrop]}`}
                >
                  <div className="flex items-center gap-3">
                    <span className="grid grid-cols-2 gap-0.5 w-3.5 h-3.5">
                      <span className="bg-[#2563EB] rounded-[1px]" />
                      <span className="bg-[#2563EB] rounded-[1px]" />
                      <span className="bg-[#2563EB] rounded-[1px]" />
                      <span className="bg-[#2563EB] rounded-[1px]" />
                    </span>
                    <span className="opacity-70">Windows 11</span>
                  </div>
                  <div className="flex items-center gap-3 opacity-75 tabular-nums">
                    <span>PT-BR</span>
                    <span>14:30</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Authentic Real Sprite Style Showcase */}
      <section className="max-w-6xl mx-auto px-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
          <div>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#111318] tracking-tight">
              Visual real das animações entregues
            </h2>
            <p className="text-sm text-[#525866] mt-1.5 max-w-2xl">
              Mostramos exatamente o acabamento final que você recebe: pixel art detalhada com sombreamento suave, expressões fiéis, contorno escuro e recorte limpo para fundos pretos ou claros.
            </p>
          </div>
          <button
            type="button"
            onClick={onStartConfigurator}
            className="text-sm font-medium text-[#2563EB] hover:text-[#1D4ED8] whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            Personalizar meu bichinho →
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {/* Card 1: Original unmodified screenshot capture */}
          <article className="bg-white border border-[#E4E6EB] rounded-xl overflow-hidden flex flex-col transition-transform duration-200 hover:-translate-y-0.5">
            <div className="aspect-[4/3] bg-black flex items-end justify-center overflow-hidden p-4 pb-0">
              <img
                src="/assets/aistudio/image_880000e9.png"
                alt="Captura real dos Desktop Pets em pixel art rodando sobre papel de parede preto e barra de tarefas"
                className="pixel-art w-full h-auto object-contain"
              />
            </div>
            <div className="p-5 flex-1 flex flex-col justify-between">
              <h3 className="font-display text-base font-semibold text-[#111318] leading-snug">
                Captura real sobre fundo preto
              </h3>
              <p className="text-xs text-[#525866] mt-2 leading-relaxed">
                Limpeza anti-halo pixel a pixel · Zero pontinhos brancos em monitores escuros · Ancorado na barra de tarefas
              </p>
            </div>
          </article>

          {/* Card 2: Zoomed detail of cream-orange cat */}
          <article className="bg-white border border-[#E4E6EB] rounded-xl overflow-hidden flex flex-col transition-transform duration-200 hover:-translate-y-0.5">
            <div className="aspect-[4/3] bg-[linear-gradient(90deg,#111318_50%,#EEF1F6_50%)] flex items-end justify-center pb-5 overflow-hidden">
              <RealSpriteCutout
                side="right"
                height={156}
                alt="Detalhe ampliado do sprite de gato branco com manchas laranja em fundo dividido claro e escuro"
              />
            </div>
            <div className="p-5 flex-1 flex flex-col justify-between">
              <h3 className="font-display text-base font-semibold text-[#111318] leading-snug">
                Manchas, expressão e cores fiéis à foto
              </h3>
              <p className="text-xs text-[#525866] mt-2 leading-relaxed">
                Sombreamento em camadas · Cauda listrada, orelhas rosadas e olhos expressivos · 35+ sprites base
              </p>
            </div>
          </article>

          {/* Card 3: Zoomed detail of dark charcoal cat */}
          <article className="bg-white border border-[#E4E6EB] rounded-xl overflow-hidden flex flex-col transition-transform duration-200 hover:-translate-y-0.5">
            <div className="aspect-[4/3] bg-[#0E1117] flex items-end justify-center pb-5 overflow-hidden">
              <RealSpriteCutout
                side="left"
                height={156}
                alt="Detalhe ampliado do sprite de gato preto e cinza-escuro mantendo nitidez em papel de parede escuro"
              />
            </div>
            <div className="p-5 flex-1 flex flex-col justify-between">
              <h3 className="font-display text-base font-semibold text-[#111318] leading-snug">
                Nitidez até em pets pretos e escuros
              </h3>
              <p className="text-xs text-[#525866] mt-2 leading-relaxed">
                Contraste calibrado na pelagem escura · Brilho sutil nas bordas · Compatível com Modo Dupla
              </p>
            </div>
          </article>
        </div>
      </section>

      {/* How It Works + Windows Native Architecture */}
      <section id="como-funciona" className="max-w-6xl mx-auto px-6">
        <div className="bg-white border border-[#E4E6EB] rounded-2xl p-8 lg:p-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
            <div className="lg:col-span-7 space-y-6">
              <div>
                <h2 className="font-display text-2xl font-semibold text-[#111318] tracking-tight">
                  Como seu Desktop Pet é criado
                </h2>
                <p className="text-sm text-[#525866] mt-1.5">
                  Todo o processo é automatizado: da análise multimodal das fotos até o pacote pronto para Windows.
                </p>
              </div>

              <ol className="space-y-5">
                <li className="flex gap-4">
                  <span className="font-mono text-sm font-semibold text-[#2563EB] tabular-nums pt-0.5">
                    01.
                  </span>
                  <div>
                    <h3 className="text-sm font-semibold text-[#111318]">
                      Envie 1 a 3 fotos e escolha o pacote
                    </h3>
                    <p className="text-sm text-[#525866] mt-1 leading-relaxed">
                      Escolha Individual (1 pet) ou Dupla (2 pets com pega-pega e soneca juntos) e defina nome, espécie, acessórios e manias.
                    </p>
                  </div>
                </li>
                <li className="flex gap-4">
                  <span className="font-mono text-sm font-semibold text-[#2563EB] tabular-nums pt-0.5">
                    02.
                  </span>
                  <div>
                    <h3 className="text-sm font-semibold text-[#111318]">
                      Geração em Pixel Art + Limpeza Anti-Halo
                    </h3>
                    <p className="text-sm text-[#525866] mt-1 leading-relaxed">
                      Extraímos cores reais e manchas das fotos, geramos 35+ sprites alinhados pela base e zeramos os canais RGBA transparentes para não deixar pontinhos brancos em temas escuros.
                    </p>
                  </div>
                </li>
                <li className="flex gap-4">
                  <span className="font-mono text-sm font-semibold text-[#2563EB] tabular-nums pt-0.5">
                    03.
                  </span>
                  <div>
                    <h3 className="text-sm font-semibold text-[#111318]">
                      Baixe o ZIP pronto para rodar no Windows
                    </h3>
                    <p className="text-sm text-[#525866] mt-1 leading-relaxed">
                      Clique duas vezes no lançador silencioso. Seu pet aparece sobre a barra de tarefas sem instalar Node.js, Electron ou depender de internet.
                    </p>
                  </div>
                </li>
              </ol>
            </div>

            <div className="lg:col-span-5 lg:border-l lg:border-[#E4E6EB] lg:pl-8 flex flex-col justify-between">
              <div>
                <h3 className="font-display text-lg font-semibold text-[#111318] mb-4">
                  Incluso em todo pacote
                </h3>
                <ul className="space-y-3 text-sm text-[#525866]">
                  {[
                    'Transparência real por pixel (UpdateLayeredWindow) — cliques passam direto fora do pet',
                    'Física de 50 FPS: carinho (♥), pulo, arrastar/soltar com gravidade e seguir mouse',
                    'Ícone personalizado 64×64 na bandeja do Windows com menu de contexto',
                    'Arquivo pet-config.json parametrizado + lançadores silenciosos (.vbs e .bat)',
                    'Script Python anti-halo incluso para customizações avançadas de sprites',
                  ].map((item) => (
                    <li key={item} className="flex items-start gap-2.5">
                      <Check className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <button
                type="button"
                onClick={onStartConfigurator}
                className="mt-8 w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#111318] hover:bg-[#272B36] rounded-lg transition-colors"
              >
                Montar meu pacote agora
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
