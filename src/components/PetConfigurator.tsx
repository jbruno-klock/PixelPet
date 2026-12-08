import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CreditCard,
  ImagePlus,
  QrCode,
  Tag,
  Trash2,
  Upload,
} from 'lucide-react';
import { RealSpriteCutout } from './RealSpriteCutout';
import { DEFAULT_DEMO_COUPONS } from '../lib/defaults';
import { fetchCouponByCode } from '../lib/firestoreService';
import {
  calculateOrderPricing,
  formatBRL,
  normalizeCouponCode,
  validateCouponForSubtotal,
} from '../lib/pricing';
import type {
  AnimalTypeId,
  Coupon,
  PackageType,
  PaymentMethod,
  PersonalityId,
  PetConfigInput,
  StoreConfig,
} from '../types';

export interface UploadedPhotoItem {
  id: string;
  name: string;
  mimeType: string;
  dataUrl: string;
  base64: string;
}

export interface CheckoutSubmission {
  packageType: PackageType;
  pets: PetConfigInput[];
  toys: string[];
  paymentMethod: PaymentMethod;
  customerName: string;
  customerEmail: string;
  customerWhatsapp: string;
  appliedCoupon: Coupon | null;
  photos: UploadedPhotoItem[];
}

interface PetConfiguratorProps {
  config: StoreConfig;
  user: User | null;
  onSignIn: () => Promise<void>;
  onSubmitOrder: (submission: CheckoutSubmission) => Promise<void>;
  isSubmitting: boolean;
  submitError?: string | null;
  supabaseMissingEnv?: boolean;
  supabaseConfigError?: string | null;
}

const STEPS = [
  { id: 1, title: 'Pacote e Fotos' },
  { id: 2, title: 'Identidade' },
  { id: 3, title: 'Personalidade' },
  { id: 4, title: 'Brinquedos' },
  { id: 5, title: 'Resumo e Pagamento' },
];

async function compressFileToJpeg(file: File): Promise<UploadedPhotoItem> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Falha ao ler arquivo de imagem.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Arquivo não é uma imagem válida.'));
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

export function PetConfigurator({
  config,
  user,
  onSignIn,
  onSubmitOrder,
  isSubmitting,
  submitError,
  supabaseMissingEnv = false,
  supabaseConfigError = null,
}: PetConfiguratorProps) {
  const [step, setStep] = useState(1);
  const [packageType, setPackageType] = useState<PackageType>('individual');
  const [activePetIdx, setActivePetIdx] = useState(0);

  const [photosPet1, setPhotosPet1] = useState<UploadedPhotoItem[]>([]);
  const [photosPet2, setPhotosPet2] = useState<UploadedPhotoItem[]>([]);

  const [pet1, setPet1] = useState<PetConfigInput>({
    name: '',
    animalType: 'gato',
    customAnimalLabel: '',
    size: 'medio',
    accessories: ['coleira'],
    personality: 'carinhoso',
    customDescription: '',
    photoCount: 0,
  });

  const [pet2, setPet2] = useState<PetConfigInput>({
    name: '',
    animalType: 'cachorro',
    customAnimalLabel: '',
    size: 'medio',
    accessories: ['bandana'],
    personality: 'eletrico',
    customDescription: '',
    photoCount: 0,
  });

  const [selectedToys, setSelectedToys] = useState<string[]>(['bolinha']);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('pix');
  const [customerName, setCustomerName] = useState(user?.displayName || '');
  const [customerEmail, setCustomerEmail] = useState(user?.email || '');
  const [customerWhatsapp, setCustomerWhatsapp] = useState('');

  // Card inputs (client-side validation)
  const [cardNumber, setCardNumber] = useState('');
  const [cardExpiry, setCardExpiry] = useState('');
  const [cardCvv, setCardCvv] = useState('');

  // Coupon state
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<Coupon | null>(null);
  const [couponFeedback, setCouponFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [checkingCoupon, setCheckingCoupon] = useState(false);

  const [stepError, setStepError] = useState<string | null>(null);

  const fileInput1Ref = useRef<HTMLInputElement | null>(null);
  const fileInput2Ref = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (user) {
      if (!customerName && user.displayName) setCustomerName(user.displayName);
      if (!customerEmail && user.email) setCustomerEmail(user.email);
    }
  }, [user, customerName, customerEmail]);

  const enabledAnimals = useMemo(() => config.animalTypes.filter((a) => a.enabled), [config.animalTypes]);
  const enabledAccessories = useMemo(() => config.accessories.filter((a) => a.enabled), [config.accessories]);
  const enabledPersonalities = useMemo(() => config.personalities.filter((p) => p.enabled), [config.personalities]);
  const enabledToys = useMemo(() => config.toys.filter((t) => t.enabled), [config.toys]);

  const pricing = useMemo(
    () =>
      calculateOrderPricing({
        packageType,
        selectedToyIds: selectedToys,
        paymentMethod,
        coupon: appliedCoupon,
        config,
      }),
    [packageType, selectedToys, paymentMethod, appliedCoupon, config]
  );

  const currentPet = activePetIdx === 0 ? pet1 : pet2;
  const setCurrentPet = (updater: (prev: PetConfigInput) => PetConfigInput) => {
    if (activePetIdx === 0) setPet1(updater);
    else setPet2(updater);
  };

  const handleFilesSelected = async (files: FileList | null, targetPet: 1 | 2) => {
    if (!files || files.length === 0) return;
    setStepError(null);
    const existing = targetPet === 1 ? photosPet1 : photosPet2;
    const remainingSlots = Math.max(0, 3 - existing.length);
    const toProcess = Array.from(files)
      .filter((f) => ['image/jpeg', 'image/png', 'image/webp'].includes(f.type))
      .slice(0, remainingSlots);

    if (toProcess.length === 0) {
      setStepError('Envie imagens JPG, PNG ou WEBP (máximo 3 fotos por pet).');
      return;
    }

    try {
      const processed = await Promise.all(toProcess.map(compressFileToJpeg));
      if (targetPet === 1) {
        setPhotosPet1((prev) => [...prev, ...processed].slice(0, 3));
      } else {
        setPhotosPet2((prev) => [...prev, ...processed].slice(0, 3));
      }
    } catch (err) {
      setStepError(err instanceof Error ? err.message : 'Erro ao processar foto.');
    }
  };

  const toggleAccessory = (accId: string) => {
    setCurrentPet((prev) => {
      if (accId === 'nenhum') {
        return { ...prev, accessories: ['nenhum'] };
      }
      const withoutNone = prev.accessories.filter((a) => a !== 'nenhum');
      const exists = withoutNone.includes(accId);
      const next = exists ? withoutNone.filter((a) => a !== accId) : [...withoutNone, accId];
      return { ...prev, accessories: next.length ? next : ['nenhum'] };
    });
  };

  const toggleToy = (toyId: string) => {
    const toy = enabledToys.find((t) => t.id === toyId);
    if (!toy || toy.includedByDefault) return;

    setSelectedToys((prev) => {
      if (toy.isBundle) {
        return prev.includes(toyId) ? ['bolinha'] : ['bolinha', toyId];
      }
      const withoutBundle = prev.filter((id) => !enabledToys.find((t) => t.id === id)?.isBundle);
      return withoutBundle.includes(toyId)
        ? withoutBundle.filter((id) => id !== toyId)
        : [...withoutBundle, toyId];
    });
  };

  const handleApplyCoupon = async () => {
    const code = normalizeCouponCode(couponInput);
    if (code.length < 2) {
      setCouponFeedback({ type: 'err', text: 'Digite um código de cupom válido.' });
      return;
    }
    setCheckingCoupon(true);
    setCouponFeedback(null);
    try {
      let found: Coupon | null = null;
      try {
        found = await fetchCouponByCode(code);
      } catch {
        found = null;
      }
      if (!found) {
        found = DEFAULT_DEMO_COUPONS.find((c) => c.code === code) || null;
      }

      const check = validateCouponForSubtotal(found, pricing.subtotal);
      if (!check.valid || !found) {
        setAppliedCoupon(null);
        setCouponFeedback({ type: 'err', text: check.reason || 'Cupom inválido.' });
      } else {
        setAppliedCoupon(found);
        setCouponFeedback({
          type: 'ok',
          text: `Cupom ${found.code} aplicado: -${formatBRL(check.discountAmount)}`,
        });
      }
    } finally {
      setCheckingCoupon(false);
    }
  };

  const validateStep = (targetStep: number): boolean => {
    setStepError(null);
    if (targetStep === 1) {
      if (photosPet1.length === 0) {
        setStepError('Envie pelo menos 1 foto do seu pet para continuar.');
        return false;
      }
      if (packageType === 'duo' && photosPet2.length === 0) {
        setStepError('No Pacote Dupla, envie pelo menos 1 foto para o segundo pet.');
        return false;
      }
    }
    if (targetStep === 2) {
      if (!pet1.name.trim()) {
        setStepError('Informe o nome do seu pet para exibir na bandeja do Windows.');
        return false;
      }
      if (packageType === 'duo' && !pet2.name.trim()) {
        setActivePetIdx(1);
        setStepError('Informe também o nome do segundo pet.');
        return false;
      }
    }
    if (targetStep === 5) {
      if (config.acceptingOrders === false) {
        setStepError('Novos pedidos estão temporariamente pausados no momento.');
        return false;
      }
      if (!customerName.trim()) {
        setStepError('Informe seu nome completo.');
        return false;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail.trim())) {
        setStepError('Informe um e-mail válido para receber o link de download.');
        return false;
      }
      if (customerWhatsapp.replace(/\D/g, '').length < 8) {
        setStepError('Informe seu WhatsApp com DDD para acompanhamento do pedido.');
        return false;
      }
      if (paymentMethod === 'card') {
        const digits = cardNumber.replace(/\D/g, '');
        if (digits.length < 13 || !/^\d{2}\/\d{2}$/.test(cardExpiry.trim()) || cardCvv.trim().length < 3) {
          setStepError('Preencha os dados do cartão (número, validade MM/AA e CVV).');
          return false;
        }
      }
    }
    return true;
  };

  const handleNext = () => {
    if (!validateStep(step)) return;
    setStep((s) => Math.min(5, s + 1));
  };

  const handleFinish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateStep(1) || !validateStep(2) || !validateStep(5)) return;

    const petsPayload: PetConfigInput[] =
      packageType === 'duo'
        ? [
            { ...pet1, name: pet1.name.trim(), photoCount: photosPet1.length },
            { ...pet2, name: pet2.name.trim(), photoCount: photosPet2.length },
          ]
        : [{ ...pet1, name: pet1.name.trim(), photoCount: photosPet1.length }];

    await onSubmitOrder({
      packageType,
      pets: petsPayload,
      toys: selectedToys,
      paymentMethod,
      customerName: customerName.trim(),
      customerEmail: customerEmail.trim(),
      customerWhatsapp: customerWhatsapp.trim(),
      appliedCoupon,
      photos: packageType === 'duo' ? [...photosPet1, ...photosPet2] : photosPet1,
    });
  };

  return (
    <section className="max-w-6xl mx-auto px-6 py-10">
      <div className="mb-8">
        <h1 className="font-display text-3xl font-semibold text-[#111318] tracking-tight">
          Configurador do seu Desktop Pet
        </h1>
        <p className="text-sm text-[#525866] mt-1.5">
          Personalize cada detalhe em 5 passos rápidos. Seu pacote Windows é gerado automaticamente após a confirmação.
        </p>
        {config.acceptingOrders === false && (
          <div
            role="status"
            className="mt-4 p-4 rounded-xl bg-[#FEF3C7] border border-[#FDE68A] text-sm text-[#92400E]"
          >
            <p className="font-semibold">Novos pedidos temporariamente pausados</p>
            <p className="text-xs mt-1">
              Estamos finalizando a fila atual de artes personalizadas. Você pode montar a prévia do seu pet, mas a finalização de compra está temporariamente desativada.
            </p>
          </div>
        )}
      </div>

      {/* Step Navigation Bar */}
      <nav aria-label="Etapas do configurador" className="mb-8 overflow-x-auto pb-1">
        <ol className="flex items-center gap-2 min-w-max">
          {STEPS.map((s) => {
            const active = step === s.id;
            const done = step > s.id;
            return (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => {
                    if (s.id < step || validateStep(step)) setStep(s.id);
                  }}
                  className={`flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#111318] text-white border-[#111318]'
                      : done
                        ? 'bg-white text-[#111318] border-[#D0D5DD] hover:border-[#111318]'
                        : 'bg-[#F8F9FA] text-[#525866] border-[#E4E6EB] hover:text-[#111318]'
                  }`}
                >
                  <span className="font-mono tabular-nums">{done ? '✓' : `0${s.id}`}</span>
                  <span>{s.title}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Main Step Card */}
        <form
          onSubmit={handleFinish}
          className="lg:col-span-8 bg-white border border-[#E4E6EB] rounded-2xl p-6 sm:p-8"
        >
          {stepError && (
            <div
              role="alert"
              className="mb-6 p-3.5 text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg"
            >
              {stepError}
            </div>
          )}

          {/* STEP 1: PACKAGE & PHOTOS */}
          {step === 1 && (
            <div className="space-y-7">
              <div>
                <h2 className="font-display text-xl font-semibold text-[#111318]">
                  1. Escolha o pacote e envie de 1 a 3 fotos
                </h2>
                <p className="text-sm text-[#525866] mt-1">
                  Envie de 1 a 3 fotos com boa iluminação mostrando o rosto, cores e manchas do seu bichinho.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <button
                  type="button"
                  onClick={() => {
                    setPackageType('individual');
                    setActivePetIdx(0);
                  }}
                  className={`p-4 rounded-xl border text-left transition-colors ${
                    packageType === 'individual'
                      ? 'border-[#2563EB] bg-[#2563EB]/[0.04]'
                      : 'border-[#E4E6EB] hover:border-[#98A2B3]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sm text-[#111318]">Pacote Individual</span>
                    <span className="font-mono text-sm font-semibold text-[#111318] tabular-nums">
                      {formatBRL(config.pricing.individualPrice)}
                    </span>
                  </div>
                  <p className="text-xs text-[#525866] mt-1.5">
                    1 Desktop Pet completo com 35+ sprites base, personalidade e bolinha inclusa.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setPackageType('duo')}
                  className={`p-4 rounded-xl border text-left transition-colors ${
                    packageType === 'duo'
                      ? 'border-[#2563EB] bg-[#2563EB]/[0.04]'
                      : 'border-[#E4E6EB] hover:border-[#98A2B3]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sm text-[#111318]">Pacote Dupla (2 Pets)</span>
                    <span className="font-mono text-sm font-semibold text-[#2563EB] tabular-nums">
                      {formatBRL(config.pricing.duoPrice)}
                    </span>
                  </div>
                  <p className="text-xs text-[#525866] mt-1.5">
                    2 pets que interagem entre si com Pega-pega e Soneca Juntos (cuddle1–2).
                  </p>
                </button>
              </div>

              {/* Upload Pet 1 */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-sm font-medium text-[#111318]">
                    Fotos do {packageType === 'duo' ? 'Pet 1' : 'seu Pet'} ({photosPet1.length}/3)
                  </label>
                  <span className="text-xs text-[#525866]">JPG, PNG ou WEBP</span>
                </div>

                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    void handleFilesSelected(e.dataTransfer.files, 1);
                  }}
                  className="border border-dashed border-[#CBD2D9] rounded-xl p-6 text-center bg-[#F8F9FA] hover:border-[#2563EB] transition-colors"
                >
                  <Upload className="w-6 h-6 text-[#525866] mx-auto mb-2" />
                  <p className="text-sm font-medium text-[#111318]">
                    Arraste as fotos aqui ou clique para selecionar
                  </p>
                  <p className="text-xs text-[#525866] mt-1">
                    Rosto nítido e boa luz ajudam a IA a capturar manchas e cor dos olhos.
                  </p>
                  <input
                    ref={fileInput1Ref}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    multiple
                    aria-label="Selecionar fotos do primeiro pet"
                    onChange={(e) => void handleFilesSelected(e.target.files, 1)}
                    className="hidden"
                  />
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => fileInput1Ref.current?.click()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#111318] rounded-lg hover:bg-[#272B36] transition-colors"
                    >
                      <ImagePlus className="w-3.5 h-3.5" />
                      Escolher arquivos
                    </button>
                  </div>
                </div>

                {photosPet1.length > 0 && (
                  <div className="grid grid-cols-3 gap-3 mt-3">
                    {photosPet1.map((photo) => (
                      <div key={photo.id} className="relative aspect-square rounded-lg overflow-hidden border border-[#E4E6EB] bg-[#F1F3F5]">
                        <img src={photo.dataUrl} alt={photo.name} className="w-full h-full object-cover" />
                        <button
                          type="button"
                          aria-label={`Remover foto ${photo.name}`}
                          onClick={() => setPhotosPet1((prev) => prev.filter((p) => p.id !== photo.id))}
                          className="absolute top-1.5 right-1.5 p-1.5 bg-black/70 text-white rounded-md hover:bg-red-600 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Upload Pet 2 if Duo */}
              {packageType === 'duo' && (
                <div className="pt-4 border-t border-[#E4E6EB]">
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-sm font-medium text-[#111318]">
                      Fotos do Pet 2 ({photosPet2.length}/3)
                    </label>
                    <span className="text-xs text-[#525866]">JPG, PNG ou WEBP</span>
                  </div>
                  <div
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      void handleFilesSelected(e.dataTransfer.files, 2);
                    }}
                    className="border border-dashed border-[#CBD2D9] rounded-xl p-5 text-center bg-[#F8F9FA]"
                  >
                    <input
                      ref={fileInput2Ref}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      multiple
                      aria-label="Selecionar fotos do segundo pet"
                      onChange={(e) => void handleFilesSelected(e.target.files, 2)}
                      className="hidden"
                    />
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => fileInput2Ref.current?.click()}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#111318] rounded-lg hover:bg-[#272B36]"
                      >
                        <ImagePlus className="w-3.5 h-3.5" />
                        Enviar fotos do Pet 2
                      </button>
                    </div>
                  </div>
                  {photosPet2.length > 0 && (
                    <div className="grid grid-cols-3 gap-3 mt-3">
                      {photosPet2.map((photo) => (
                        <div key={photo.id} className="relative aspect-square rounded-lg overflow-hidden border border-[#E4E6EB]">
                          <img src={photo.dataUrl} alt={photo.name} className="w-full h-full object-cover" />
                          <button
                            type="button"
                            aria-label={`Remover foto ${photo.name}`}
                            onClick={() => setPhotosPet2((prev) => prev.filter((p) => p.id !== photo.id))}
                            className="absolute top-1.5 right-1.5 p-1.5 bg-black/70 text-white rounded-md hover:bg-red-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* STEP 2: IDENTITY */}
          {step === 2 && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-xl font-semibold text-[#111318]">
                    2. Identidade do Pet
                  </h2>
                  <p className="text-sm text-[#525866] mt-1">
                    O nome escolhido aparece no menu de contexto e na bandeja do Windows.
                  </p>
                </div>
                {packageType === 'duo' && (
                  <div className="flex items-center gap-1 p-1 bg-[#F1F3F5] rounded-lg">
                    {[0, 1].map((idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setActivePetIdx(idx)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                          activePetIdx === idx
                            ? 'bg-white text-[#111318] shadow-sm'
                            : 'text-[#525866] hover:text-[#111318]'
                        }`}
                      >
                        {idx === 0 ? `Pet 1${pet1.name ? ` (${pet1.name})` : ''}` : `Pet 2${pet2.name ? ` (${pet2.name})` : ''}`}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="pet-name-input" className="block text-sm font-medium text-[#111318] mb-1.5">
                  Nome do Pet {packageType === 'duo' ? `#${activePetIdx + 1}` : ''}
                </label>
                <input
                  id="pet-name-input"
                  type="text"
                  maxLength={40}
                  value={currentPet.name}
                  onChange={(e) => setCurrentPet((prev) => ({ ...prev, name: e.target.value }))}
                  placeholder="Ex.: Mostarda, Lily, Bento..."
                  className="w-full px-3.5 py-2.5 text-sm border border-[#D0D5DD] rounded-lg focus:outline-none focus:border-[#2563EB]"
                />
              </div>

              <div>
                <p className="text-sm font-medium text-[#111318] mb-2">Porte do Pet</p>
                <div className="grid grid-cols-3 gap-2.5">
                  {(
                    [
                      { id: 'pequeno', label: 'Pequeno' },
                      { id: 'medio', label: 'Médio' },
                      { id: 'grande', label: 'Grande' },
                    ] as const
                  ).map((sz) => {
                    const selected = (currentPet.size || 'medio') === sz.id;
                    return (
                      <button
                        key={sz.id}
                        type="button"
                        onClick={() => setCurrentPet((prev) => ({ ...prev, size: sz.id }))}
                        className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors ${
                          selected
                            ? 'bg-[#111318] text-white border-[#111318]'
                            : 'bg-white text-[#525866] border-[#E4E6EB] hover:border-[#111318] hover:text-[#111318]'
                        }`}
                      >
                        {sz.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <p className="text-sm font-medium text-[#111318] mb-2">Tipo de Animal</p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {enabledAnimals.map((animal) => {
                    const selected = currentPet.animalType === animal.id;
                    return (
                      <button
                        key={animal.id}
                        type="button"
                        onClick={() =>
                          setCurrentPet((prev) => ({ ...prev, animalType: animal.id as AnimalTypeId }))
                        }
                        className={`p-3.5 rounded-xl border text-left transition-colors ${
                          selected
                            ? 'border-[#2563EB] bg-[#2563EB]/[0.04]'
                            : 'border-[#E4E6EB] hover:border-[#98A2B3]'
                        }`}
                      >
                        <span className="block text-sm font-semibold text-[#111318]">{animal.label}</span>
                        {animal.description && (
                          <span className="block text-xs text-[#525866] mt-1 leading-snug">
                            {animal.description}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                {currentPet.animalType === 'outro' && (
                  <div className="mt-3">
                    <label
                      htmlFor="pet-custom-species"
                      className="block text-xs font-medium text-[#525866] mb-1"
                    >
                      Descreva a espécie (opcional — deixe em branco para a IA detectar automaticamente pela foto)
                    </label>
                    <input
                      id="pet-custom-species"
                      type="text"
                      maxLength={60}
                      value={currentPet.customAnimalLabel || ''}
                      onChange={(e) =>
                        setCurrentPet((prev) => ({ ...prev, customAnimalLabel: e.target.value }))
                      }
                      placeholder="Ex.: Calopsita, Peixe Betta, Axolote, Cobra, Tartaruga, Sapo, Pelúcia..."
                      className="w-full px-3.5 py-2.5 text-sm border border-[#D0D5DD] rounded-lg focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                )}
              </div>

              <div>
                <p className="text-sm font-medium text-[#111318] mb-2">Acessórios Opcionais</p>
                <div className="flex flex-wrap gap-2">
                  {enabledAccessories.map((acc) => {
                    const active = currentPet.accessories.includes(acc.id);
                    return (
                      <button
                        key={acc.id}
                        type="button"
                        onClick={() => toggleAccessory(acc.id)}
                        className={`px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors ${
                          active
                            ? 'bg-[#111318] text-white border-[#111318]'
                            : 'bg-white text-[#525866] border-[#E4E6EB] hover:border-[#111318] hover:text-[#111318]'
                        }`}
                      >
                        {acc.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: PERSONALITY */}
          {step === 3 && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-xl font-semibold text-[#111318]">
                    3. Personalidade e Comportamento
                  </h2>
                  <p className="text-sm text-[#525866] mt-1">
                    Define os sprites extras e as probabilidades de ação no arquivo pet-config.json.
                  </p>
                </div>
                {packageType === 'duo' && (
                  <div className="flex items-center gap-1 p-1 bg-[#F1F3F5] rounded-lg">
                    {[0, 1].map((idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setActivePetIdx(idx)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md ${
                          activePetIdx === idx ? 'bg-white text-[#111318] shadow-sm' : 'text-[#525866]'
                        }`}
                      >
                        {idx === 0 ? pet1.name || 'Pet 1' : pet2.name || 'Pet 2'}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {enabledPersonalities.map((p) => {
                  const selected = currentPet.personality === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() =>
                        setCurrentPet((prev) => ({ ...prev, personality: p.id as PersonalityId }))
                      }
                      className={`p-4 rounded-xl border text-left transition-colors ${
                        selected
                          ? 'border-[#2563EB] bg-[#2563EB]/[0.04]'
                          : 'border-[#E4E6EB] hover:border-[#98A2B3]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[#111318]">{p.label}</span>
                        {selected && <Check className="w-4 h-4 text-[#2563EB] shrink-0" />}
                      </div>
                      <p className="text-xs font-medium text-[#2563EB] mt-1">{p.tagline}</p>
                      <p className="text-xs text-[#525866] mt-1.5 leading-relaxed">{p.description}</p>
                    </button>
                  );
                })}
              </div>

              <div>
                <label
                  htmlFor="pet-custom-desc"
                  className="block text-sm font-medium text-[#111318] mb-1.5"
                >
                  Comportamentos exclusivos, manias ou marcas especiais (opcional)
                </label>
                <textarea
                  id="pet-custom-desc"
                  rows={3}
                  maxLength={500}
                  value={currentPet.customDescription}
                  onChange={(e) =>
                    setCurrentPet((prev) => ({ ...prev, customDescription: e.target.value }))
                  }
                  placeholder="Ex.: cantar levantando a crista, dar um rasante voando, soltar bolhas girando, entrar no casco, rolar no chão, deitar de barriga para cima, chacoalhar penas/cauda ou mancha especial..."
                  className="w-full px-3.5 py-2.5 text-sm border border-[#D0D5DD] rounded-lg focus:outline-none focus:border-[#2563EB]"
                />
                <p className="text-xs text-[#525866] mt-1.5">
                  A IA detecta automaticamente a espécie, a anatomia real e até 3 truques exclusivos descritos acima para gerar sprites e animações sob medida.
                </p>
              </div>
            </div>
          )}

          {/* STEP 4: TOYS & EXTRAS */}
          {step === 4 && (
            <div className="space-y-6">
              <div>
                <h2 className="font-display text-xl font-semibold text-[#111318]">
                  4. Brinquedos e Extras Interativos
                </h2>
                <p className="text-sm text-[#525866] mt-1">
                  Brinquedos com física real que você ativa pelo menu da bandeja do Windows.
                </p>
              </div>

              <div className="space-y-3">
                {enabledToys.map((toy) => {
                  const bundleSelected = selectedToys.some(
                    (id) => enabledToys.find((t) => t.id === id)?.isBundle
                  );
                  const active =
                    toy.includedByDefault ||
                    selectedToys.includes(toy.id) ||
                    (bundleSelected && !toy.isBundle);
                  return (
                    <button
                      key={toy.id}
                      type="button"
                      disabled={toy.includedByDefault}
                      onClick={() => toggleToy(toy.id)}
                      className={`w-full p-4 rounded-xl border text-left flex items-center justify-between gap-4 transition-colors ${
                        active
                          ? 'border-[#2563EB] bg-[#2563EB]/[0.04]'
                          : 'border-[#E4E6EB] hover:border-[#98A2B3]'
                      } ${toy.includedByDefault ? 'cursor-default' : ''}`}
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-[#111318]">{toy.label}</span>
                          {toy.includedByDefault && (
                            <span className="text-xs font-medium text-[#16A34A]">· Incluso</span>
                          )}
                        </div>
                        <p className="text-xs text-[#525866] mt-1">{toy.description}</p>
                      </div>
                      <span className="font-mono text-sm font-semibold text-[#111318] tabular-nums shrink-0">
                        {toy.includedByDefault ? 'Grátis' : `+ ${formatBRL(toy.price)}`}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* STEP 5: CHECKOUT & COUPON */}
          {step === 5 && (
            <div className="space-y-6">
              <div>
                <h2 className="font-display text-xl font-semibold text-[#111318]">
                  5. Resumo, Cupom e Pagamento
                </h2>
                <p className="text-sm text-[#525866] mt-1">
                  Após confirmar o pedido, nossa IA inicia imediatamente a geração do seu Desktop Pet.
                </p>
              </div>

              {!user && (
                <div className="p-4 rounded-xl bg-[#F8F9FA] border border-[#E4E6EB] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-[#111318]">
                      Salve seu pedido na nuvem com sua conta Google
                    </p>
                    <p className="text-xs text-[#525866] mt-0.5">
                      Recomendado para acessar seus downloads depois e sincronizar com o painel de vendas.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void onSignIn()}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#111318] rounded-lg hover:bg-[#272B36] whitespace-nowrap shrink-0"
                  >
                    Entrar com Google
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="checkout-name" className="block text-sm font-medium text-[#111318] mb-1.5">
                    Seu Nome
                  </label>
                  <input
                    id="checkout-name"
                    type="text"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Nome completo"
                    className="w-full px-3.5 py-2.5 text-sm border border-[#D0D5DD] rounded-lg focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
                <div>
                  <label htmlFor="checkout-email" className="block text-sm font-medium text-[#111318] mb-1.5">
                    E-mail para envio do download
                  </label>
                  <input
                    id="checkout-email"
                    type="email"
                    required
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    placeholder="voce@email.com"
                    className="w-full px-3.5 py-2.5 text-sm border border-[#D0D5DD] rounded-lg focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="checkout-whatsapp" className="block text-sm font-medium text-[#111318] mb-1.5">
                    WhatsApp (com DDD)
                  </label>
                  <input
                    id="checkout-whatsapp"
                    type="tel"
                    required
                    maxLength={25}
                    value={customerWhatsapp}
                    onChange={(e) => setCustomerWhatsapp(e.target.value)}
                    placeholder="(11) 99999-9999"
                    className="w-full px-3.5 py-2.5 text-sm border border-[#D0D5DD] rounded-lg focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
              </div>

              {supabaseMissingEnv && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-[#FEF3C7] border border-[#FDE68A] text-xs text-[#92400E]"
                >
                  {supabaseConfigError ||
                    'Atenção: configure VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY no ambiente para enviar pedidos e fotos.'}
                </div>
              )}

              {submitError && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B]"
                >
                  {submitError}
                </div>
              )}

              {/* Discount Coupon Box */}
              <div className="pt-2">
                <label htmlFor="coupon-code-input" className="block text-sm font-medium text-[#111318] mb-1.5">
                  Cupom de desconto
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Tag className="w-4 h-4 text-[#525866] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="coupon-code-input"
                      type="text"
                      value={couponInput}
                      onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                      placeholder="Ex.: PIXEL15"
                      className="w-full pl-9 pr-3.5 py-2.5 text-sm font-mono uppercase border border-[#D0D5DD] rounded-lg focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={checkingCoupon}
                    onClick={() => void handleApplyCoupon()}
                    className="px-4 py-2.5 text-sm font-medium text-[#111318] bg-[#F1F3F5] hover:bg-[#E4E6EB] rounded-lg transition-colors whitespace-nowrap"
                  >
                    {checkingCoupon ? 'Validando...' : 'Aplicar'}
                  </button>
                  {appliedCoupon && (
                    <button
                      type="button"
                      onClick={() => {
                        setAppliedCoupon(null);
                        setCouponInput('');
                        setCouponFeedback(null);
                      }}
                      className="px-3 py-2.5 text-xs font-medium text-red-700 hover:bg-red-50 rounded-lg"
                    >
                      Remover
                    </button>
                  )}
                </div>
                {couponFeedback && (
                  <p
                    className={`mt-1.5 text-xs font-medium ${
                      couponFeedback.type === 'ok' ? 'text-[#16A34A]' : 'text-red-700'
                    }`}
                  >
                    {couponFeedback.text}
                  </p>
                )}
              </div>

              {/* Payment Method */}
              <div>
                <p className="text-sm font-medium text-[#111318] mb-2">Forma de Pagamento</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('pix')}
                    className={`p-4 rounded-xl border text-left flex items-center gap-3 transition-colors ${
                      paymentMethod === 'pix'
                        ? 'border-[#2563EB] bg-[#2563EB]/[0.04]'
                        : 'border-[#E4E6EB] hover:border-[#98A2B3]'
                    }`}
                  >
                    <QrCode className="w-5 h-5 text-[#16A34A] shrink-0" />
                    <div>
                      <span className="block text-sm font-semibold text-[#111318]">
                        Pix Instantâneo
                      </span>
                      <span className="block text-xs text-[#16A34A] font-medium">
                        {config.pricing.pixDiscountPercent}% de desconto · Liberação imediata
                      </span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPaymentMethod('card')}
                    className={`p-4 rounded-xl border text-left flex items-center gap-3 transition-colors ${
                      paymentMethod === 'card'
                        ? 'border-[#2563EB] bg-[#2563EB]/[0.04]'
                        : 'border-[#E4E6EB] hover:border-[#98A2B3]'
                    }`}
                  >
                    <CreditCard className="w-5 h-5 text-[#111318] shrink-0" />
                    <div>
                      <span className="block text-sm font-semibold text-[#111318]">
                        Cartão de Crédito
                      </span>
                      <span className="block text-xs text-[#525866]">
                        Aprovação online segura
                      </span>
                    </div>
                  </button>
                </div>

                {paymentMethod === 'pix' && (
                  <div className="mt-4 p-4 rounded-xl bg-[#F8F9FA] border border-[#E4E6EB] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold text-[#111318]">
                        Pagamento via Pix com {config.pricing.pixDiscountPercent}% de desconto aplicado
                      </p>
                      <p className="text-xs text-[#525866] mt-0.5">
                        Ao clicar em Finalizar Pedido, o pagamento é validado e a fábrica de sprites inicia automaticamente.
                      </p>
                    </div>
                    <span className="font-mono text-xs font-semibold text-[#16A34A] tabular-nums whitespace-nowrap shrink-0">
                      Total: {formatBRL(pricing.total)}
                    </span>
                  </div>
                )}

                {paymentMethod === 'card' && (
                  <div className="mt-4 grid grid-cols-1 sm:grid-cols-6 gap-3 p-4 rounded-xl bg-[#F8F9FA] border border-[#E4E6EB]">
                    <div className="sm:col-span-3">
                      <label htmlFor="card-number" className="block text-xs font-medium text-[#525866] mb-1">
                        Número do Cartão
                      </label>
                      <input
                        id="card-number"
                        type="text"
                        inputMode="numeric"
                        maxLength={19}
                        value={cardNumber}
                        onChange={(e) => setCardNumber(e.target.value)}
                        placeholder="0000 0000 0000 0000"
                        className="w-full px-3 py-2 text-sm font-mono bg-white border border-[#D0D5DD] rounded-lg"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label htmlFor="card-expiry" className="block text-xs font-medium text-[#525866] mb-1">
                        Validade
                      </label>
                      <input
                        id="card-expiry"
                        type="text"
                        maxLength={5}
                        value={cardExpiry}
                        onChange={(e) => setCardExpiry(e.target.value)}
                        placeholder="MM/AA"
                        className="w-full px-3 py-2 text-sm font-mono bg-white border border-[#D0D5DD] rounded-lg"
                      />
                    </div>
                    <div className="sm:col-span-1">
                      <label htmlFor="card-cvv" className="block text-xs font-medium text-[#525866] mb-1">
                        CVV
                      </label>
                      <input
                        id="card-cvv"
                        type="text"
                        maxLength={4}
                        value={cardCvv}
                        onChange={(e) => setCardCvv(e.target.value)}
                        placeholder="123"
                        className="w-full px-3 py-2 text-sm font-mono bg-white border border-[#D0D5DD] rounded-lg"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Footer Navigation Controls */}
          <div className="mt-8 pt-6 border-t border-[#E4E6EB] flex items-center justify-between gap-4">
            {step > 1 ? (
              <button
                type="button"
                onClick={() => {
                  setStepError(null);
                  setStep((s) => Math.max(1, s - 1));
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium text-[#525866] hover:text-[#111318] transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
                Voltar
              </button>
            ) : (
              <div />
            )}

            {step < 5 ? (
              <button
                type="button"
                onClick={handleNext}
                className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg transition-colors"
              >
                Continuar
                <ArrowRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={isSubmitting || config.acceptingOrders === false}
                className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-60 rounded-lg transition-colors"
              >
                {config.acceptingOrders === false
                  ? 'Novos pedidos pausados temporariamente'
                  : isSubmitting
                    ? 'Enviando fotos e registrando pedido...'
                    : `Finalizar Pedido · ${formatBRL(pricing.total)}`}
              </button>
            )}
          </div>
        </form>

        {/* Sticky Live Preview & Pricing Summary */}
        <aside className="lg:col-span-4 lg:sticky lg:top-24 bg-white border border-[#E4E6EB] rounded-2xl p-6 space-y-5">
          <div>
            <p className="text-xs font-medium text-[#525866] mb-3">Estilo final dos sprites</p>
            <div className="rounded-xl bg-[#0B0D12] p-5 flex flex-col items-center justify-center min-h-[168px]">
              <div className="flex items-end gap-5">
                <RealSpriteCutout
                  side="right"
                  height={98}
                  alt="Referência de estilo final do Pet 1"
                />
                {packageType === 'duo' && (
                  <RealSpriteCutout
                    side="left"
                    height={98}
                    alt="Referência de estilo final do Pet 2"
                  />
                )}
              </div>
              <p className="mt-3 text-xs text-white/75 font-mono">
                {pet1.name || 'Seu Pet'}
                {packageType === 'duo' ? ` & ${pet2.name || 'Pet 2'}` : ''} · {currentPet.personality}
              </p>
            </div>
          </div>

          <div className="space-y-2.5 text-sm pt-1 border-t border-[#E4E6EB]">
            <div className="flex justify-between text-[#525866]">
              <span>{packageType === 'duo' ? 'Pacote Dupla (2 pets)' : 'Pacote Individual'}</span>
              <span className="font-mono tabular-nums text-[#111318]">{formatBRL(pricing.basePrice)}</span>
            </div>
            <div className="flex justify-between text-[#525866]">
              <span>Brinquedos extras</span>
              <span className="font-mono tabular-nums text-[#111318]">
                {pricing.toysTotal > 0 ? formatBRL(pricing.toysTotal) : 'Incluso'}
              </span>
            </div>
            {pricing.couponDiscount > 0 && appliedCoupon && (
              <div className="flex justify-between text-[#16A34A]">
                <span>Cupom ({appliedCoupon.code})</span>
                <span className="font-mono tabular-nums">- {formatBRL(pricing.couponDiscount)}</span>
              </div>
            )}
            {pricing.pixDiscount > 0 && (
              <div className="flex justify-between text-[#16A34A]">
                <span>Desconto Pix ({config.pricing.pixDiscountPercent}%)</span>
                <span className="font-mono tabular-nums">- {formatBRL(pricing.pixDiscount)}</span>
              </div>
            )}
            <div className="pt-3 border-t border-[#E4E6EB] flex justify-between items-baseline">
              <span className="font-semibold text-[#111318]">Total</span>
              <span className="font-mono text-xl font-semibold text-[#111318] tabular-nums">
                {formatBRL(pricing.total)}
              </span>
            </div>
          </div>

          <p className="text-xs text-[#525866] leading-relaxed">
            Entrega imediata na tela de acompanhamento com pacote ZIP pronto para Windows e todos os sprites PNG limpos.
          </p>
        </aside>
      </div>
    </section>
  );
}
