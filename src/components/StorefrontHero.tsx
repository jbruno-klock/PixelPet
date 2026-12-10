import React, { useRef, useState } from 'react';
import {
  ArrowRight,
  Camera,
  Check,
  Clapperboard,
  Heart,
  Sparkles,
  Trash2,
  Zap,
  Moon,
  Flame,
} from 'lucide-react';
import { RealSpriteCutout } from './RealSpriteCutout';
import { Windows11HeroSimulator } from './Windows11HeroSimulator';
import {
  type DemoPetId,
  type QuickStartDraft,
} from '../config/demoPets';
import { formatBRL } from '../lib/pricing';
import type { AnimalTypeId, PersonalityId, StoreConfig } from '../types';

interface StorefrontHeroProps {
  config: StoreConfig;
  selectedDemoPetId: DemoPetId;
  onSelectDemoPet: (petId: DemoPetId) => void;
  onStartConfigurator: (draft?: QuickStartDraft) => void;
}

type QuickSpeciesOption = {
  id: 'gato' | 'cao' | 'ave' | 'coelho' | 'capivara' | 'outro';
  label: string;
  animalType: AnimalTypeId;
  customAnimalLabel?: string;
  demoPetId?: DemoPetId;
  iconSrc?: string;
};

const QUICK_SPECIES: readonly QuickSpeciesOption[] = [
  { id: 'gato', label: 'Gato', animalType: 'gato', demoPetId: 'mostarda', iconSrc: '/demo-pets/mostarda/idle1.png' },
  { id: 'cao', label: 'Cão', animalType: 'cachorro', demoPetId: 'cao', iconSrc: '/demo-pets/cao/idle1.png' },
  { id: 'ave', label: 'Ave', animalType: 'passaro', demoPetId: 'calopsita', iconSrc: '/demo-pets/calopsita/idle1.png' },
  { id: 'coelho', label: 'Coelho', animalType: 'coelho', demoPetId: 'coelho', iconSrc: '/demo-pets/coelho/idle1.png' },
  {
    id: 'capivara',
    label: 'Capivara',
    animalType: 'outro',
    customAnimalLabel: 'Capivara',
    demoPetId: 'capivara',
    iconSrc: '/demo-pets/capivara/idle1.png',
  },
  { id: 'outro', label: 'Outro', animalType: 'outro' },
] as const;

const QUICK_PERSONALITIES: ReadonlyArray<{
  id: PersonalityId;
  label: string;
  icon: 'zap' | 'moon' | 'flame' | 'heart';
}> = [
  { id: 'eletrico', label: 'Brincalhão', icon: 'zap' },
  { id: 'dorminhoco', label: 'Dorminhoco', icon: 'moon' },
  { id: 'brabo', label: 'Marrento', icon: 'flame' },
  { id: 'carinhoso', label: 'Carinhoso', icon: 'heart' },
];

async function compressQuickPhoto(file: File): Promise<QuickStartDraft['photos'][number]> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Falha ao ler imagem.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Arquivo de imagem inválido.'));
      img.onload = () => {
        const maxDim = 640;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas indisponível.'));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
        const base64 = dataUrl.split(',')[1] || '';
        resolve({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          name: file.name,
          mimeType: 'image/jpeg',
          dataUrl,
          base64,
        });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function PersonalityChipIcon({ kind, active }: { kind: 'zap' | 'moon' | 'flame' | 'heart'; active: boolean }) {
  const cls = 'w-3.5 h-3.5 shrink-0';
  if (kind === 'zap') return <Zap className={`${cls} ${active ? 'text-[#D97706]' : 'text-[#EAB308]'}`} />;
  if (kind === 'moon') return <Moon className={`${cls} ${active ? 'text-[#4F46E5]' : 'text-[#6366F1]'}`} />;
  if (kind === 'flame') return <Flame className={`${cls} ${active ? 'text-[#DC2626]' : 'text-[#EA580C]'}`} />;
  return <Heart className={`${cls} ${active ? 'text-[#E06D4D] fill-[#E06D4D]' : 'text-[#EC4899]'}`} />;
}

export function StorefrontHero({
  config,
  selectedDemoPetId,
  onSelectDemoPet,
  onStartConfigurator,
}: StorefrontHeroProps) {
  const [quickSpecies, setQuickSpecies] = useState<QuickSpeciesOption['id']>('gato');
  const [quickPersonality, setQuickPersonality] = useState<PersonalityId>('eletrico');
  const [quickPhotos, setQuickPhotos] = useState<QuickStartDraft['photos']>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleQuickFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setUploadError(null);
    const remaining = Math.max(0, 2 - quickPhotos.length);
    if (remaining === 0) {
      setUploadError('Máximo de 2 fotos no início rápido (você pode enviar até 3 na próxima etapa).');
      return;
    }
    const valid = Array.from(fileList)
      .filter((f) => ['image/jpeg', 'image/png', 'image/webp'].includes(f.type))
      .slice(0, remaining);

    if (valid.length === 0) {
      setUploadError('Envie imagens em JPEG, PNG ou WEBP.');
      return;
    }

    try {
      const processed = await Promise.all(valid.map(compressQuickPhoto));
      setQuickPhotos((prev) => [...prev, ...processed].slice(0, 2));
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Não foi possível ler a foto.');
    }
  };

  const handleSelectQuickSpecies = (option: QuickSpeciesOption) => {
    setQuickSpecies(option.id);
    if (option.demoPetId) {
      onSelectDemoPet(option.demoPetId);
    }
  };

  const handleContinueQuickStart = () => {
    const selectedOpt = QUICK_SPECIES.find((s) => s.id === quickSpecies) || QUICK_SPECIES[0];
    onStartConfigurator({
      animalType: selectedOpt.animalType,
      customAnimalLabel: selectedOpt.customAnimalLabel,
      personality: quickPersonality,
      photos: quickPhotos,
      createdAt: Date.now(),
    });
  };

  const activeSpeciesObj = QUICK_SPECIES.find((s) => s.id === quickSpecies) || QUICK_SPECIES[0];
  const previewSpriteSrc = activeSpeciesObj.iconSrc || '/demo-pets/mostarda/idle1.png';

  const pixDiscountPercent = Math.max(0, Number(config.pricing.pixDiscountPercent || 0));
  const pixMultiplier = Math.max(0, 1 - pixDiscountPercent / 100);
  const individualPixPrice = Math.round(config.pricing.individualPrice * pixMultiplier * 100) / 100;
  const duoPixPrice = Math.round(config.pricing.duoPrice * pixMultiplier * 100) / 100;
  const duoSavings = Math.max(
    0,
    Math.round((config.pricing.individualPrice * 2 - config.pricing.duoPrice) * 100) / 100
  );
  const enabledToys = (config.toys || []).filter((t) => t.enabled);
  const enabledPaidAccessories = (config.accessories || []).filter(
    (a) => a.enabled && !a.isNone
  );

  return (
    <div className="space-y-16 sm:space-y-20">
      {/* Warm Cozy 2-Column Hero */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 lg:pt-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
          {/* LEFT COLUMN: Headline, Prices & Quick Start Card */}
          <div className="lg:col-span-6 space-y-4">
            {/* Top Cozy Pill */}
            <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#F7EFE1] border border-[#E8DBC5] text-xs font-medium text-[#5A4636] shadow-[0_1px_3px_rgba(90,70,54,0.05)]">
              <Sparkles className="w-3.5 h-3.5 text-[#E06D4D]" />
              <span>Seu bichinho de verdade na barra de tarefas do Windows!</span>
            </div>

            {/* Display Headline */}
            <h1
              className="font-display font-extrabold tracking-tight text-[#2A211C] leading-[1.12]"
              style={{ fontSize: 'clamp(1.75rem, 2.65vw, 2.35rem)', textWrap: 'balance' }}
            >
              Transforme a foto do seu pet em um companheiro Pixel Art para o seu PC!
            </h1>

            {/* Subtitle */}
            <p className="text-sm sm:text-[15px] text-[#63564D] leading-relaxed max-w-xl">
              Seu pet andando, brincando, espreguiçando e dormindo na sua tela. 100% fiel às fotos dele — inclui{' '}
              <strong className="font-semibold text-[#2A211C]">Desktop Pet para Windows</strong> e{' '}
              <strong className="font-semibold text-[#2A211C]">versão interativa para Celular e Tablet (Android e iOS)</strong>!
            </p>

            {/* Dynamic Pricing + Pix Badges */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F6EAD7] border border-[#EAD9BE] text-[11px] sm:text-xs text-[#5A4636] font-medium whitespace-nowrap">
                <span>Pacote Individual:</span>
                <strong className="font-bold text-[#2A211C] tabular-nums">
                  {formatBRL(config.pricing.individualPrice)}
                </strong>
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F6EAD7] border border-[#EAD9BE] text-[11px] sm:text-xs text-[#5A4636] font-medium whitespace-nowrap">
                <span>Pacote Dupla (2 pets):</span>
                <strong className="font-bold text-[#2A211C] tabular-nums">
                  {formatBRL(config.pricing.duoPrice)}
                </strong>
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#E4F4EA] border border-[#C6E8D3] text-[11px] sm:text-xs font-semibold text-[#1E7E48] whitespace-nowrap">
                <span className="w-1.5 h-1.5 rounded-full bg-[#1E7E48]" aria-hidden="true" />
                {config.pricing.pixDiscountPercent}% de desconto no Pix
              </span>
            </div>

            {config.acceptingOrders === false && (
              <p
                role="status"
                className="text-xs font-medium text-[#92400E] bg-[#FEF3C7] border border-[#FDE68A] rounded-xl px-4 py-2.5"
              >
                Novos pedidos estão temporariamente pausados. Voltaremos em breve!
              </p>
            )}

            {/* Integrated Compact "Início Rápido" Card */}
            <div className="bg-[#FFFDF9] border border-[#ECE2D0] rounded-[22px] p-4 sm:p-5 shadow-[0_10px_30px_rgba(90,70,54,0.06)] space-y-3.5">
              {/* Step 1: Dropzone + Foto real -> Pixel Art visual */}
              <div>
                <p className="text-xs font-bold text-[#2A211C] mb-2">
                  1. Envie a foto do pet
                </p>
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDraggingFiles(true);
                    }}
                    onDragLeave={() => setIsDraggingFiles(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDraggingFiles(false);
                      void handleQuickFiles(e.dataTransfer.files);
                    }}
                    className={`flex-1 rounded-2xl border-2 border-dashed px-4 py-3.5 text-center transition-colors ${
                      isDraggingFiles
                        ? 'border-[#E06D4D] bg-[#FDECE6]/60'
                        : 'border-[#DFCEB2] bg-[#FBF4E7]/75 hover:border-[#D4B891]'
                    }`}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      multiple
                      className="hidden"
                      onChange={(e) => {
                        void handleQuickFiles(e.target.files);
                        e.target.value = '';
                      }}
                    />

                    {quickPhotos.length === 0 ? (
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="w-full flex flex-col items-center justify-center gap-1 bg-transparent border-0 p-0 cursor-pointer text-[#63564D]"
                      >
                        <span className="w-8 h-8 rounded-xl bg-[#FFFDF9] border border-[#E7D8BE] flex items-center justify-center text-[#5A4636] shadow-2xs">
                          <Camera className="w-4 h-4" />
                        </span>
                        <span className="text-xs font-medium text-[#5A4636]">
                          Arraste 1 ou 2 fotos aqui (JPEG, PNG)
                        </span>
                      </button>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          {quickPhotos.map((ph) => (
                            <div
                              key={ph.id}
                              className="relative w-12 h-12 rounded-xl overflow-hidden border border-[#E2D3BC] bg-white shrink-0"
                            >
                              <img
                                src={ph.dataUrl}
                                alt={ph.name}
                                className="w-full h-full object-cover"
                              />
                              <button
                                type="button"
                                aria-label={`Remover foto ${ph.name}`}
                                onClick={() =>
                                  setQuickPhotos((prev) => prev.filter((item) => item.id !== ph.id))
                                }
                                className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-[#2A211C]/80 text-white flex items-center justify-center hover:bg-[#DC2626] cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          ))}
                        </div>
                        {quickPhotos.length < 2 && (
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="px-2.5 py-1.5 text-[11px] font-semibold text-[#5A4636] bg-[#FFFDF9] border border-[#DFCEB2] rounded-lg hover:border-[#E06D4D] cursor-pointer whitespace-nowrap"
                          >
                            + Foto
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Mini "Foto real -> Pixel Art" visual */}
                  <div className="flex items-center justify-center gap-2 shrink-0 px-1">
                    <div className="flex flex-col items-center">
                      <div className="w-12 h-12 rounded-xl overflow-hidden border border-[#E6D8C2] bg-[#F4E8D4] flex items-center justify-center shadow-2xs">
                        {quickPhotos[0] ? (
                          <img
                            src={quickPhotos[0].dataUrl}
                            alt="Foto enviada do seu pet"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <svg viewBox="0 0 64 64" className="w-full h-full" aria-hidden="true">
                            <defs>
                              <linearGradient id="cozyPhotoBg" x1="0" y1="0" x2="1" y2="1">
                                <stop offset="0%" stopColor="#EAD6B8" />
                                <stop offset="100%" stopColor="#C9A882" />
                              </linearGradient>
                            </defs>
                            <rect width="64" height="64" fill="url(#cozyPhotoBg)" />
                            {/* Warm painterly tabby kitten portrait */}
                            <ellipse cx="32" cy="40" rx="18" ry="17" fill="#F8F1E7" />
                            <polygon points="15,28 19,11 29,23" fill="#B86B35" />
                            <polygon points="18,26 20,15 26,23" fill="#F2A9A0" />
                            <polygon points="49,28 45,11 35,23" fill="#B86B35" />
                            <polygon points="46,26 44,15 38,23" fill="#F2A9A0" />
                            <ellipse cx="32" cy="36" rx="17" ry="15" fill="#D58644" />
                            <path d="M21,37 Q32,26 43,37 Q44,50 32,51 Q20,50 21,37 Z" fill="#FFF8EF" />
                            <path d="M28,22 L30,27 M32,21 L32,27 M36,22 L34,27" stroke="#8C4B1F" strokeWidth="2" strokeLinecap="round" />
                            <circle cx="25" cy="36" r="3.1" fill="#2A211C" />
                            <circle cx="39" cy="36" r="3.1" fill="#2A211C" />
                            <circle cx="24" cy="35" r="1.1" fill="#FFFFFF" />
                            <circle cx="38" cy="35" r="1.1" fill="#FFFFFF" />
                            <polygon points="30,41 34,41 32,43.5" fill="#E68A8A" />
                            <path d="M29,45 Q32,47 35,45" fill="none" stroke="#6E4731" strokeWidth="1.4" strokeLinecap="round" />
                          </svg>
                        )}
                      </div>
                      <span className="text-[10px] font-medium text-[#7A6655] mt-1">Foto real</span>
                    </div>

                    <ArrowRight className="w-3.5 h-3.5 text-[#A18B76] -mt-3 shrink-0" />

                    <div className="flex flex-col items-center">
                      <div className="w-12 h-12 rounded-xl overflow-hidden border border-[#E6D8C2] bg-[#FAF5EB] flex items-center justify-center p-1 shadow-2xs">
                        <img
                          src={previewSpriteSrc}
                          alt="Exemplo em Pixel Art 16-bit"
                          className="pixel-art w-full h-full object-contain"
                        />
                      </div>
                      <span className="text-[10px] font-medium text-[#7A6655] mt-1">Pixel Art</span>
                    </div>
                  </div>
                </div>
                {uploadError && (
                  <p className="text-xs text-[#C2410C] mt-1.5 font-medium">{uploadError}</p>
                )}
              </div>

              {/* Step 2: Species Chips */}
              <div>
                <p className="text-xs font-bold text-[#2A211C] mb-2">
                  2. Escolha o tipo de animal
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_SPECIES.map((sp) => {
                    const active = quickSpecies === sp.id;
                    return (
                      <button
                        key={sp.id}
                        type="button"
                        onClick={() => handleSelectQuickSpecies(sp)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition-all cursor-pointer ${
                          active
                            ? 'bg-[#F8E7CF] border-[#E06D4D] text-[#2A211C] shadow-2xs'
                            : 'bg-[#FFFDF9] border-[#E7DCCA] text-[#5A4636] hover:bg-[#FAF1E2]'
                        }`}
                      >
                        {sp.iconSrc && (
                          <img
                            src={sp.iconSrc}
                            alt=""
                            aria-hidden="true"
                            className="pixel-art w-4 h-4 object-contain"
                          />
                        )}
                        {sp.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Step 3: Personality Chips */}
              <div>
                <p className="text-xs font-bold text-[#2A211C] mb-2">
                  3. Personalidade
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_PERSONALITIES.map((p) => {
                    const active = quickPersonality === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setQuickPersonality(p.id)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition-all cursor-pointer ${
                          active
                            ? 'bg-[#F8E7CF] border-[#E06D4D] text-[#2A211C] shadow-2xs'
                            : 'bg-[#FFFDF9] border-[#E7DCCA] text-[#5A4636] hover:bg-[#FAF1E2]'
                        }`}
                      >
                        <PersonalityChipIcon kind={p.icon} active={active} />
                        {p.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Primary CTA + How It Works Link */}
              <div className="flex flex-wrap items-center gap-4 pt-1">
                <button
                  type="button"
                  onClick={handleContinueQuickStart}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-xl text-sm font-bold text-white bg-[#E06D4D] hover:bg-[#CC5B3C] transition-colors shadow-[0_6px_18px_rgba(224,109,77,0.28)] cursor-pointer whitespace-nowrap"
                >
                  Criar meu Pixel Pet
                  <ArrowRight className="w-4 h-4" />
                </button>
                <a
                  href="#como-funciona"
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#5A4636] hover:text-[#E06D4D] transition-colors whitespace-nowrap"
                >
                  <span>Ver como funciona</span>
                  <Clapperboard className="w-4 h-4 text-[#7A6655]" />
                </a>
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN: Interactive Windows 11 Simulator + 5-Pet Switcher */}
          <div className="lg:col-span-6 lg:pt-2">
            <Windows11HeroSimulator
              selectedPetId={selectedDemoPetId}
              onSelectPet={onSelectDemoPet}
            />
          </div>
        </div>
      </section>

      {/* Authentic 16-bit Real Animation Showcase Section */}
      <section id="galeria" className="max-w-7xl mx-auto px-4 sm:px-6 scroll-mt-20">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-7">
          <div>
            <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#2A211C] tracking-tight">
              Visual real das animações entregues
            </h2>
            <p className="text-sm text-[#63564D] mt-1.5 max-w-2xl">
              Pixel art 16-bit detalhada com sombreamento suave, expressões fiéis e recorte perfeito para fundos escuros e claros
            </p>
          </div>
          <button
            type="button"
            onClick={() => onStartConfigurator()}
            className="text-sm font-bold text-[#E06D4D] hover:text-[#CC5B3C] whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
          >
            Personalizar meu bichinho →
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {/* Card 1: Duo interactions on dark Windows 11 desktop */}
          <article className="bg-[#FFFDF9] border border-[#ECE2D0] rounded-[20px] overflow-hidden shadow-[0_6px_22px_rgba(90,70,54,0.06)] flex flex-col transition-transform duration-200 hover:-translate-y-0.5">
            <div className="relative aspect-[16/10] bg-[#0B0D12] flex flex-col justify-end overflow-hidden">
              {/* Floating hearts */}
              <span className="absolute top-12 left-[32%] text-[#EF4444] text-base font-bold animate-gentle-bob" aria-hidden="true">
                ♥
              </span>
              <span className="absolute top-14 right-[26%] text-[#F87171] text-lg font-bold animate-gentle-bob" aria-hidden="true">
                ♥
              </span>

              {/* Two real 16-bit pets playing & napping together */}
              <div className="px-4 pb-0 flex items-end justify-center gap-2">
                <img
                  src="/demo-pets/mostarda/run1.png"
                  alt="Gato em pixel art correndo e brincando no modo dupla"
                  className="pixel-art w-32 h-32 object-contain object-bottom"
                />
                <img
                  src="/demo-pets/mostarda/sleep1.png"
                  alt="Segundo pet em pixel art tirando soneca no modo dupla"
                  style={{ transform: 'scaleX(-1)' }}
                  className="pixel-art w-28 h-28 object-contain object-bottom"
                />
              </div>

              {/* Dark Win11 Taskbar */}
              <div className="h-7 bg-[#1B1E26]/95 border-t border-white/10 px-3 flex items-center justify-between text-[9px] text-white/70 font-mono">
                <div className="w-8" />
                <div className="flex items-center gap-2">
                  <span className="grid grid-cols-2 gap-[1px] w-3 h-3">
                    <span className="bg-[#38BDF8]" />
                    <span className="bg-[#38BDF8]" />
                    <span className="bg-[#38BDF8]" />
                    <span className="bg-[#38BDF8]" />
                  </span>
                  <span className="w-3 h-2.5 rounded-[2px] bg-[#F59E0B]" />
                  <span className="w-3 h-3 rounded-full bg-[#3B82F6]" />
                </div>
                <span className="tabular-nums">14:30</span>
              </div>
            </div>
            <div className="p-5 flex-1 flex flex-col justify-between">
              <h3 className="font-display text-base font-bold text-[#2A211C] leading-snug">
                Interações em dupla (pega-pega e soneca)
              </h3>
              <p className="text-xs text-[#63564D] mt-1.5 leading-relaxed">
                No Pacote Dupla, seus 2 bichinhos interagem na tela, correm juntos, trocam corações e descansam lado a lado na barra de tarefas.
              </p>
            </div>
          </article>

          {/* Card 2: Faithful colors & 4-paw diagonal cycle on warm cream / cool light split */}
          <article className="bg-[#FFFDF9] border border-[#ECE2D0] rounded-[20px] overflow-hidden shadow-[0_6px_22px_rgba(90,70,54,0.06)] flex flex-col transition-transform duration-200 hover:-translate-y-0.5">
            <div className="relative aspect-[16/10] bg-[linear-gradient(90deg,#F5E6CD_50%,#EFF3F8_50%)] flex items-end justify-around px-2 pb-4 overflow-hidden">
              <img
                src="/demo-pets/mostarda/walk1.png"
                alt="Ciclo de caminhada 16-bit — passada diagonal das 4 patas (quadro 1)"
                className="pixel-art w-[108px] h-[108px] object-contain object-bottom"
              />
              <img
                src="/demo-pets/mostarda/walk3.png"
                alt="Ciclo de caminhada 16-bit — passada diagonal oposta das 4 patas (quadro 3)"
                className="pixel-art w-[108px] h-[108px] object-contain object-bottom"
              />
              <div className="relative">
                <span
                  aria-hidden="true"
                  className="absolute top-3 right-2 font-display text-sm font-extrabold text-[#6366F1]"
                >
                  z Z
                </span>
                <img
                  src="/demo-pets/mostarda/sleep1.png"
                  alt="Pose dormindo enroladinho em pixel art"
                  className="pixel-art w-[104px] h-[104px] object-contain object-bottom"
                />
              </div>
            </div>
            <div className="p-5 flex-1 flex flex-col justify-between">
              <h3 className="font-display text-base font-bold text-[#2A211C] leading-snug">
                Cores fiéis e movimento real das 4 patas
              </h3>
              <p className="text-xs text-[#63564D] mt-1.5 leading-relaxed">
                Sombreamento 16-bit HD, manchas, orelhas e cauda preservadas em 35+ sprites com ciclo completo de caminhada, corrida rente ao chão e voo suave.
              </p>
            </div>
          </article>

          {/* Card 3: Zero white halo sharpness on dark & light pets */}
          <article className="bg-[#FFFDF9] border border-[#ECE2D0] rounded-[20px] overflow-hidden shadow-[0_6px_22px_rgba(90,70,54,0.06)] flex flex-col transition-transform duration-200 hover:-translate-y-0.5">
            <div className="aspect-[16/10] bg-[linear-gradient(90deg,#20232A_50%,#F3F4F6_50%)] grid grid-cols-2 items-end pb-4 overflow-hidden">
              <div className="flex items-end justify-center">
                <RealSpriteCutout
                  side="left"
                  height={118}
                  alt="Sprite real de gato preto sem halo branco sobre fundo escuro"
                />
              </div>
              <div className="flex items-end justify-center">
                <img
                  src="/demo-pets/cao/idle1.png"
                  alt="Sprite 16-bit de cachorro caramelo nítido sobre fundo claro"
                  className="pixel-art w-[112px] h-[112px] object-contain object-bottom"
                />
              </div>
            </div>
            <div className="p-5 flex-1 flex flex-col justify-between">
              <h3 className="font-display text-base font-bold text-[#2A211C] leading-snug">
                Nitidez em pets claros e escuros
              </h3>
              <p className="text-xs text-[#63564D] mt-1.5 leading-relaxed">
                Limpeza anti-halo pixel a pixel sem pontinhos brancos em monitores OLED escuros nem recortes serrilhados em temas claros.
              </p>
            </div>
          </article>
        </div>
      </section>

      {/* Dynamic Store Settings Pricing Comparison (Individual vs. Dupla + Pix + Extras) */}
      <section id="planos" className="max-w-7xl mx-auto px-4 sm:px-6 scroll-mt-20">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-7">
          <div>
            <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#2A211C] tracking-tight">
              Pacotes e valores transparentes
            </h2>
            <p className="text-sm text-[#63564D] mt-1.5 max-w-2xl">
              Pagamento único com download vitalício para Windows e acesso imediato ao Web App para Celular e Tablet.
            </p>
          </div>
          {pixDiscountPercent > 0 && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#E4F4EA] border border-[#C6E8D3] text-xs font-semibold text-[#1E7E48] self-start sm:self-auto whitespace-nowrap">
              <span className="w-1.5 h-1.5 rounded-full bg-[#1E7E48]" aria-hidden="true" />
              {pixDiscountPercent}% de desconto pagando no Pix
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Individual Plan */}
          <div className="lg:col-span-4 bg-[#FFFDF9] border border-[#ECE2D0] rounded-[22px] p-6 shadow-[0_6px_22px_rgba(90,70,54,0.06)] flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="font-display text-lg font-extrabold text-[#2A211C]">
                  Pacote Individual
                </h3>
                <span className="text-[11px] font-semibold text-[#5A4636] bg-[#F6EAD7] px-2.5 py-1 rounded-lg">
                  1 pet
                </span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="font-display text-3xl font-extrabold text-[#2A211C] tabular-nums">
                  {formatBRL(config.pricing.individualPrice)}
                </span>
                <span className="text-xs text-[#7A6655]">pagamento único</span>
              </div>
              {pixDiscountPercent > 0 && (
                <p className="text-xs font-semibold text-[#1E7E48] mt-1.5 tabular-nums">
                  ou {formatBRL(individualPixPrice)} no Pix ({pixDiscountPercent}% OFF)
                </p>
              )}
              <ul className="mt-5 space-y-2.5 text-xs sm:text-sm text-[#63564D]">
                <li className="flex items-start gap-2">
                  <Check className="w-4 h-4 text-[#1E7E48] shrink-0 mt-0.5" />
                  <span>1 pet exclusivo em pixel art 16-bit HD fiel às fotos</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="w-4 h-4 text-[#1E7E48] shrink-0 mt-0.5" />
                  <span>35+ poses com ciclo completo das 4 patas, corrida e soneca</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="w-4 h-4 text-[#1E7E48] shrink-0 mt-0.5" />
                  <span>Pacote Windows nativo 60 FPS + Web App / PWA (Android e iOS)</span>
                </li>
              </ul>
            </div>
            <button
              type="button"
              onClick={() => onStartConfigurator()}
              className="mt-6 w-full inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-bold text-[#2A211C] bg-[#F6EAD7] hover:bg-[#EEDBC0] border border-[#E4CFAF] rounded-xl transition-colors cursor-pointer"
            >
              Escolher Individual
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          {/* Duo Plan (Highlighted) */}
          <div className="lg:col-span-4 bg-[#FFFDF9] border-2 border-[#E06D4D] rounded-[22px] p-6 shadow-[0_12px_30px_rgba(224,109,77,0.12)] flex flex-col justify-between relative">
            <div>
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="font-display text-lg font-extrabold text-[#2A211C]">
                  Pacote Dupla
                </h3>
                <span className="text-[11px] font-bold text-white bg-[#E06D4D] px-2.5 py-1 rounded-lg">
                  2 pets juntos
                </span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="font-display text-3xl font-extrabold text-[#2A211C] tabular-nums">
                  {formatBRL(config.pricing.duoPrice)}
                </span>
                <span className="text-xs text-[#7A6655]">pagamento único</span>
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1.5">
                {pixDiscountPercent > 0 && (
                  <span className="text-xs font-semibold text-[#1E7E48] tabular-nums">
                    ou {formatBRL(duoPixPrice)} no Pix ({pixDiscountPercent}% OFF)
                  </span>
                )}
                {duoSavings > 0 && (
                  <span className="text-[11px] font-semibold text-[#B45309] tabular-nums">
                    · Economia de {formatBRL(duoSavings)}
                  </span>
                )}
              </div>
              <ul className="mt-5 space-y-2.5 text-xs sm:text-sm text-[#63564D]">
                <li className="flex items-start gap-2">
                  <Check className="w-4 h-4 text-[#E06D4D] shrink-0 mt-0.5" />
                  <span>2 pets personalizados convivendo juntos na barra de tarefas</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="w-4 h-4 text-[#E06D4D] shrink-0 mt-0.5" />
                  <span>Interações exclusivas em dupla: pega-pega, corações e soneca lado a lado</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="w-4 h-4 text-[#E06D4D] shrink-0 mt-0.5" />
                  <span>70+ sprites 16-bit HD + pacote Windows e PWA com os 2 pets</span>
                </li>
              </ul>
            </div>
            <button
              type="button"
              onClick={() => onStartConfigurator()}
              className="mt-6 w-full inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-bold text-white bg-[#E06D4D] hover:bg-[#CC5B3C] rounded-xl transition-colors shadow-[0_6px_18px_rgba(224,109,77,0.24)] cursor-pointer"
            >
              Criar minha Dupla
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          {/* Dynamic Toys & Optional Accessories Extras */}
          <div className="lg:col-span-4 bg-[#FFFDF9] border border-[#ECE2D0] rounded-[22px] p-6 shadow-[0_6px_22px_rgba(90,70,54,0.06)] flex flex-col justify-between">
            <div>
              <h3 className="font-display text-lg font-extrabold text-[#2A211C] mb-1">
                Brinquedos e Extras
              </h3>
              <p className="text-xs text-[#63564D] mb-4">
                Personalize as brincadeiras e acessórios do seu pet diretamente no configurador.
              </p>

              <ul className="space-y-2.5">
                {enabledToys.map((toy) => (
                  <li
                    key={toy.id}
                    className="flex items-center justify-between gap-3 py-1.5 border-b border-[#F2E9DA] last:border-b-0 text-xs"
                  >
                    <span className="font-semibold text-[#2A211C] truncate">
                      {toy.label}
                    </span>
                    <span className="font-mono font-bold tabular-nums shrink-0 text-[#5A4636]">
                      {toy.includedByDefault || toy.price <= 0
                        ? 'Incluso'
                        : `+ ${formatBRL(toy.price)}`}
                    </span>
                  </li>
                ))}
              </ul>

              {enabledPaidAccessories.length > 0 && (
                <div className="mt-4 pt-3 border-t border-[#ECE2D0]">
                  <p className="text-[11px] font-bold text-[#7A6655] uppercase tracking-wider mb-1.5">
                    Acessórios opcionais
                  </p>
                  <p className="text-xs text-[#63564D] leading-relaxed">
                    {enabledPaidAccessories
                      .map((acc) => {
                        const accPrice = Number(acc.price ?? 0);
                        return accPrice > 0
                          ? `${acc.label} (+ ${formatBRL(accPrice)})`
                          : `${acc.label} (grátis)`;
                      })
                      .join(' · ')}
                  </p>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => onStartConfigurator()}
              className="mt-6 w-full inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-bold text-[#5A4636] bg-[#FAF5EB] hover:bg-[#F3E8D4] border border-[#E5D7C0] rounded-xl transition-colors cursor-pointer"
            >
              Montar pedido personalizado
            </button>
          </div>
        </div>
      </section>

      {/* Cozy "Como Funciona" Section */}
      <section id="como-funciona" className="max-w-7xl mx-auto px-4 sm:px-6 scroll-mt-20">
        <div className="bg-[#FFFDF9] border border-[#ECE2D0] rounded-[24px] p-7 sm:p-10 shadow-[0_10px_30px_rgba(90,70,54,0.05)]">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
            <div className="lg:col-span-7 space-y-6">
              <div>
                <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#2A211C] tracking-tight">
                  Como seu Desktop Pet é criado
                </h2>
                <p className="text-sm text-[#63564D] mt-1.5">
                  Todo o processo é sob medida: da análise das fotos do seu bichinho até o pacote pronto para abrir no Windows.
                </p>
              </div>

              <ol className="space-y-5">
                <li className="flex gap-4">
                  <span className="w-8 h-8 rounded-xl bg-[#F6EAD7] border border-[#E6D4B6] text-[#E06D4D] font-mono text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                    01
                  </span>
                  <div>
                    <h3 className="text-sm font-bold text-[#2A211C]">
                      Envie 1 a 3 fotos e escolha o pacote
                    </h3>
                    <p className="text-sm text-[#63564D] mt-1 leading-relaxed">
                      Escolha Individual (1 pet) ou Dupla (2 pets juntos) e defina nome, espécie (gato, cão, ave, coelho, capivara ou qualquer outro animal!), acessórios e manias.
                    </p>
                  </div>
                </li>
                <li className="flex gap-4">
                  <span className="w-8 h-8 rounded-xl bg-[#F6EAD7] border border-[#E6D4B6] text-[#E06D4D] font-mono text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                    02
                  </span>
                  <div>
                    <h3 className="text-sm font-bold text-[#2A211C]">
                      Pixel Art 16-bit fiel + Limpeza Anti-Halo
                    </h3>
                    <p className="text-sm text-[#63564D] mt-1 leading-relaxed">
                      Mapeamos as cores, manchas e proporções das fotos para gerar 35+ sprites animados e alinhados pela base, com recorte limpo para fundos claros e escuros.
                    </p>
                  </div>
                </li>
                <li className="flex gap-4">
                  <span className="w-8 h-8 rounded-xl bg-[#F6EAD7] border border-[#E6D4B6] text-[#E06D4D] font-mono text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                    03
                  </span>
                  <div>
                    <h3 className="text-sm font-bold text-[#2A211C]">
                      Baixe no Windows e abra no Celular ou Tablet
                    </h3>
                    <p className="text-sm text-[#63564D] mt-1 leading-relaxed">
                      No Windows, basta 2 cliques no pacote ZIP para o pet viver sobre a barra de tarefas 100% offline. No celular ou tablet (Android e iOS), escaneie o QR Code exclusivo do pedido e adicione à Tela de Início!
                    </p>
                  </div>
                </li>
              </ol>
            </div>

            <div className="lg:col-span-5 lg:border-l lg:border-[#ECE2D0] lg:pl-8 flex flex-col justify-between">
              <div>
                <h3 className="font-display text-lg font-bold text-[#2A211C] mb-4">
                  Incluso em todo pacote
                </h3>
                <ul className="space-y-3 text-sm text-[#63564D]">
                  {[
                    'Desktop Pet para Windows + Versão Interativa para Celular e Tablet (Android e iOS)',
                    'Transparência real por pixel — cliques passam direto fora do pet',
                    'Motor nativo 60 FPS leve com física por espécie (voo, pulo, caminhada e soneca)',
                    'Link exclusivo + QR Code instalável na Tela de Início (funciona até offline)',
                    'Download vitalício do pacote ZIP com todos os sprites PNG inclusos',
                  ].map((item) => (
                    <li key={item} className="flex items-start gap-2.5">
                      <span className="w-5 h-5 rounded-full bg-[#E4F4EA] text-[#1E7E48] flex items-center justify-center shrink-0 mt-0.5">
                        <Check className="w-3.5 h-3.5" />
                      </span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <button
                type="button"
                onClick={() => onStartConfigurator()}
                className="mt-8 w-full inline-flex items-center justify-center gap-2 px-5 py-3.5 text-sm font-bold text-white bg-[#E06D4D] hover:bg-[#CC5B3C] rounded-xl transition-colors shadow-[0_6px_18px_rgba(224,109,77,0.24)] cursor-pointer"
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
