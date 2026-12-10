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
import { LiveSpritePreviewCanvas } from './LiveSpritePreviewCanvas';
import { formatBRL, normalizeCouponCode, roundCurrency } from '../lib/pricing';
import { parseApiJsonResponse } from '../lib/httpResponse';
import {
  normalizeAddonId,
  resolveClientAccessoriesPricing,
  resolveClientAddonsPricing,
} from '../lib/storeCatalog';
import {
  buildPreviewInputSignature,
  formatPreviewCaption,
  MAX_FREE_PREVIEWS_PER_VISITOR,
  readPreviewQuotaState,
  recordFreePreviewGeneration,
} from '../lib/previewQuota';
import type { QuickStartDraft } from '../data/demoPets';
import type {
  AnimalTypeId,
  ApprovedPetPreview,
  CouponValidateApiResponse,
  OrderApprovedPreviews,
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
  selectedAddons: string[];
  selectedAccessory: string;
  paymentMethod: PaymentMethod;
  customerName: string;
  customerEmail: string;
  customerWhatsapp: string;
  couponCode: string | null;
  photos: UploadedPhotoItem[];
  approvedPreviews?: OrderApprovedPreviews;
}

interface PetConfiguratorProps {
  config: StoreConfig;
  user: User | null;
  initialDraft?: QuickStartDraft | null;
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
        const maxDim = 768;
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
        const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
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
  initialDraft = null,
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

  const [photosPet1, setPhotosPet1] = useState<UploadedPhotoItem[]>(
    () => initialDraft?.photos || []
  );
  const [photosPet2, setPhotosPet2] = useState<UploadedPhotoItem[]>([]);

  const [pet1, setPet1] = useState<PetConfigInput>(() => ({
    name: '',
    animalType: initialDraft?.animalType || 'gato',
    customAnimalLabel: initialDraft?.customAnimalLabel || '',
    size: 'medio',
    accessories: ['nenhum'],
    personality: initialDraft?.personality || 'carinhoso',
    customDescription: '',
    photoCount: initialDraft?.photos?.length || 0,
  }));

  const [pet2, setPet2] = useState<PetConfigInput>({
    name: '',
    animalType: 'cachorro',
    customAnimalLabel: '',
    size: 'medio',
    accessories: ['nenhum'],
    personality: 'eletrico',
    customDescription: '',
    photoCount: 0,
  });

  const [selectedToys, setSelectedToys] = useState<string[]>(['ball']);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('pix');
  const [customerName, setCustomerName] = useState(user?.displayName || '');
  const [customerEmail, setCustomerEmail] = useState(user?.email || '');
  const [customerWhatsapp, setCustomerWhatsapp] = useState('');

  // Server-validated coupon state (validated via POST /api/coupons/validate)
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<CouponValidateApiResponse | null>(null);
  const [couponFeedback, setCouponFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [checkingCoupon, setCheckingCoupon] = useState(false);

  const [stepError, setStepError] = useState<string | null>(null);

  // Live 16-bit pixel art preview state (max 2 free previews per visitor in localStorage)
  const [previewQuota, setPreviewQuota] = useState(() => readPreviewQuotaState());
  const [previewPet1, setPreviewPet1] = useState<ApprovedPetPreview | null>(null);
  const [previewPet2, setPreviewPet2] = useState<ApprovedPetPreview | null>(null);
  const [loadingPreviewPet1, setLoadingPreviewPet1] = useState(false);
  const [loadingPreviewPet2, setLoadingPreviewPet2] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const lastSigPet1Ref = useRef<string>('');
  const lastSigPet2Ref = useRef<string>('');
  const lastPhotoIdsPet1Ref = useRef<string>('');
  const lastPhotoIdsPet2Ref = useRef<string>('');
  const abortPet1Ref = useRef<AbortController | null>(null);
  const abortPet2Ref = useRef<AbortController | null>(null);

  const fileInput1Ref = useRef<HTMLInputElement | null>(null);
  const fileInput2Ref = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!initialDraft) return;
    setPet1((prev) => ({
      ...prev,
      animalType: initialDraft.animalType,
      customAnimalLabel: initialDraft.customAnimalLabel || '',
      personality: initialDraft.personality,
      photoCount: initialDraft.photos.length || prev.photoCount,
    }));
    if (initialDraft.photos.length > 0) {
      setPhotosPet1(initialDraft.photos);
    }
  }, [initialDraft]);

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

  const activePetsForSummary = useMemo(
    () => (packageType === 'duo' ? [pet1, pet2] : [pet1]),
    [packageType, pet1, pet2]
  );

  const addonsPricing = useMemo(
    () => resolveClientAddonsPricing(selectedToys, enabledToys),
    [selectedToys, enabledToys]
  );

  const accessoriesPricing = useMemo(
    () => resolveClientAccessoriesPricing(activePetsForSummary, enabledAccessories),
    [activePetsForSummary, enabledAccessories]
  );

  const pricing = useMemo(() => {
    const basePrice = roundCurrency(
      packageType === 'duo' ? config.pricing.duoPrice : config.pricing.individualPrice
    );
    const addonsTotal = addonsPricing.addonsTotal;
    const accessoryPrice = accessoriesPricing.accessoryPrice;
    const subtotal = roundCurrency(basePrice + addonsTotal + accessoryPrice);
    const couponDiscount =
      appliedCoupon && appliedCoupon.valid
        ? roundCurrency(Math.min(subtotal, Math.max(0, Number(appliedCoupon.discountAmount) || 0)))
        : 0;
    const afterCoupon = Math.max(0, roundCurrency(subtotal - couponDiscount));
    const pixPct =
      paymentMethod === 'pix' && afterCoupon > 0
        ? Math.min(90, Math.max(0, Number(config.pricing.pixDiscountPercent ?? 5) || 0))
        : 0;
    const pixDiscount = roundCurrency((afterCoupon * pixPct) / 100);
    const total = Math.max(0, roundCurrency(afterCoupon - pixDiscount));

    return {
      basePrice,
      addonsTotal,
      accessoryPrice,
      subtotal,
      couponDiscount,
      afterCoupon,
      pixDiscountPercent: pixPct,
      pixDiscount,
      total,
      isFreeOrder: total <= 0 && Boolean(appliedCoupon?.valid),
    };
  }, [
    packageType,
    paymentMethod,
    appliedCoupon,
    config.pricing,
    addonsPricing.addonsTotal,
    accessoriesPricing.accessoryPrice,
  ]);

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
    const targetNorm = normalizeAddonId(toyId);
    const toy = enabledToys.find((t) => normalizeAddonId(t.id) === targetNorm);
    if (!toy || toy.includedByDefault || targetNorm === 'ball') return;

    const bundleToy = enabledToys.find((t) => t.isBundle || normalizeAddonId(t.id) === 'bundle');
    const mouseToy = enabledToys.find((t) => normalizeAddonId(t.id) === 'mouse');
    const butterflyToy = enabledToys.find((t) => normalizeAddonId(t.id) === 'butterfly');

    setSelectedToys((prev) => {
      const prevNorm = new Set(prev.map((id) => normalizeAddonId(id)));
      prevNorm.add('ball');

      if (toy.isBundle || targetNorm === 'bundle') {
        if (prevNorm.has('bundle')) {
          return ['ball'];
        }
        const next: string[] = ['ball'];
        if (mouseToy) next.push('mouse');
        if (butterflyToy) next.push('butterfly');
        next.push('bundle');
        return next;
      }

      // If bundle was active and user clicks mouse or butterfly, uncheck bundle & that item, keeping the other
      if (prevNorm.has('bundle')) {
        prevNorm.delete('bundle');
        prevNorm.delete(targetNorm);
        return Array.from(prevNorm);
      }

      if (prevNorm.has(targetNorm)) {
        prevNorm.delete(targetNorm);
      } else {
        prevNorm.add(targetNorm);
      }

      // Smart combo rule: if both mouse + butterfly are chosen and sum > bundle price, auto-upgrade to bundle
      if (
        bundleToy &&
        mouseToy &&
        butterflyToy &&
        prevNorm.has('mouse') &&
        prevNorm.has('butterfly') &&
        roundCurrency(mouseToy.price + butterflyToy.price) > roundCurrency(bundleToy.price)
      ) {
        prevNorm.add('bundle');
      }

      return Array.from(prevNorm);
    });
  };

  const validateCouponCodeOnServer = async (
    rawCode: string,
    targetPackage: PackageType,
    targetAddons: string[] = addonsPricing.selectedAddons,
    targetAccessory: string = accessoriesPricing.selectedAccessory,
    targetPets: PetConfigInput[] = activePetsForSummary
  ) => {
    const code = normalizeCouponCode(rawCode);
    if (code.length < 2) {
      setCouponFeedback({ type: 'err', text: 'Digite um código de cupom válido.' });
      return;
    }
    setCheckingCoupon(true);
    setCouponFeedback(null);
    try {
      const res = await fetch('/api/coupons/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({
          code,
          planType: targetPackage === 'duo' ? '2_pets' : '1_pet',
          selectedAddons: targetAddons,
          selectedAccessory: targetAccessory,
          pets: targetPets,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as Partial<CouponValidateApiResponse>;
      if (!res.ok) {
        setAppliedCoupon(null);
        setCouponFeedback({
          type: 'err',
          text: data.message || data.error || 'Não foi possível validar o cupom no momento.',
        });
        return;
      }

      if (!data.valid) {
        setAppliedCoupon(null);
        setCouponFeedback({
          type: 'err',
          text: data.message || 'Cupom inválido ou expirado.',
        });
        return;
      }

      const validated: CouponValidateApiResponse = {
        valid: true,
        code: data.code || code,
        discountType: data.discountType || 'percent',
        discountValue: Number(data.discountValue ?? 0),
        basePrice: Number(data.basePrice ?? pricing.basePrice),
        discountAmount: Number(data.discountAmount ?? 0),
        finalPrice: Number(data.finalPrice ?? 0),
        message:
          data.message ||
          `Cupom ${data.code || code} aplicado: -${formatBRL(Number(data.discountAmount ?? 0))}`,
      };
      setAppliedCoupon(validated);
      setCouponInput(validated.code);
      setCouponFeedback({
        type: 'ok',
        text: validated.message,
      });
    } catch {
      setAppliedCoupon(null);
      setCouponFeedback({
        type: 'err',
        text: 'Erro de conexão ao validar o cupom. Tente novamente.',
      });
    } finally {
      setCheckingCoupon(false);
    }
  };

  const handleApplyCoupon = async () => {
    await validateCouponCodeOnServer(
      couponInput,
      packageType,
      addonsPricing.selectedAddons,
      accessoriesPricing.selectedAccessory,
      activePetsForSummary
    );
  };

  const handleRemoveCoupon = () => {
    setAppliedCoupon(null);
    setCouponInput('');
    setCouponFeedback(null);
  };

  // Re-validate applied coupon whenever package, toys/extras, or accessories change
  const couponPricingSig = `${packageType}|${addonsPricing.selectedAddons.join(',')}|${accessoriesPricing.selectedAccessory}|${accessoriesPricing.accessoryPrice}`;
  const prevCouponPricingSigRef = useRef<string>(couponPricingSig);
  useEffect(() => {
    if (prevCouponPricingSigRef.current === couponPricingSig) return;
    prevCouponPricingSigRef.current = couponPricingSig;
    if (appliedCoupon?.code) {
      void validateCouponCodeOnServer(
        appliedCoupon.code,
        packageType,
        addonsPricing.selectedAddons,
        accessoriesPricing.selectedAccessory,
        activePetsForSummary
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [couponPricingSig]);

  const previewSigPet1 = useMemo(
    () =>
      photosPet1.length > 0
        ? buildPreviewInputSignature({
            photos: photosPet1,
            animalType: pet1.animalType,
            customAnimalLabel: pet1.customAnimalLabel,
            accessories: pet1.accessories,
            customDescription: pet1.customDescription,
          })
        : '',
    [photosPet1, pet1.animalType, pet1.customAnimalLabel, pet1.accessories, pet1.customDescription]
  );

  const previewSigPet2 = useMemo(
    () =>
      photosPet2.length > 0
        ? buildPreviewInputSignature({
            photos: photosPet2,
            animalType: pet2.animalType,
            customAnimalLabel: pet2.customAnimalLabel,
            accessories: pet2.accessories,
            customDescription: pet2.customDescription,
          })
        : '',
    [photosPet2, pet2.animalType, pet2.customAnimalLabel, pet2.accessories, pet2.customDescription]
  );

  const requestLivePreview = async (targetPet: 1 | 2) => {
    const photos = targetPet === 1 ? photosPet1 : photosPet2;
    const petData = targetPet === 1 ? pet1 : pet2;
    const signature = targetPet === 1 ? previewSigPet1 : previewSigPet2;

    if (photos.length === 0) return;

    const latestQuota = readPreviewQuotaState();
    setPreviewQuota(latestQuota);
    if (latestQuota.remainingCount <= 0) {
      return;
    }

    const controllerRef = targetPet === 1 ? abortPet1Ref : abortPet2Ref;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;

    setPreviewError(null);
    if (targetPet === 1) setLoadingPreviewPet1(true);
    else setLoadingPreviewPet2(true);

    try {
      const response = await fetch('/api/preview-pet', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'X-Preview-Session': latestQuota.sessionId,
        },
        body: JSON.stringify({
          sessionId: latestQuota.sessionId,
          petName: petData.name.trim() || (targetPet === 1 ? 'Seu Pet' : 'Pet 2'),
          animalType: petData.animalType,
          customAnimalLabel: petData.customAnimalLabel || '',
          personality: petData.personality,
          accessories: petData.accessories,
          visualDetails: petData.customDescription || '',
          photos: photos.slice(0, 3).map((p) => ({
            mimeType: p.mimeType,
            base64: p.base64,
          })),
        }),
      });

      const body = await parseApiJsonResponse<{
        previewId?: string;
        spriteDataUrl?: string;
        anchorBase64?: string;
        anchorMimeType?: string;
        width?: number;
        height?: number;
        error?: string;
        code?: string;
      }>(response, 'Não foi possível gerar a prévia agora. Você ainda pode finalizar seu pedido normalmente.');

      if (controller.signal.aborted) return;

      if (!response.ok || !body.spriteDataUrl || !body.previewId) {
        if (response.status === 429) {
          setPreviewError(
            body.error ||
              'Limite temporário de prévias atingido. Finalize seu pedido para gerar o pacote completo!'
          );
        } else {
          setPreviewError(
            body.error || 'Não foi possível gerar a prévia agora. Tente novamente em instantes.'
          );
        }
        return;
      }

      const approved: ApprovedPetPreview = {
        previewId: body.previewId,
        spriteDataUrl: body.spriteDataUrl,
        anchorBase64:
          body.anchorBase64 || body.spriteDataUrl.replace(/^data:image\/png;base64,/, ''),
        anchorMimeType: body.anchorMimeType || 'image/png',
        width: Number(body.width) || 220,
        height: Number(body.height) || 180,
        generatedAtIso: new Date().toISOString(),
      };

      if (targetPet === 1) {
        lastSigPet1Ref.current = signature;
        setPreviewPet1(approved);
      } else {
        lastSigPet2Ref.current = signature;
        setPreviewPet2(approved);
      }

      const updatedQuota = recordFreePreviewGeneration();
      setPreviewQuota(updatedQuota);
    } catch (err) {
      if (controller.signal.aborted) return;
      setPreviewError(
        err instanceof Error
          ? err.message
          : 'Erro de conexão ao gerar a prévia ao vivo. Tente novamente.'
      );
    } finally {
      if (!controller.signal.aborted) {
        if (targetPet === 1) setLoadingPreviewPet1(false);
        else setLoadingPreviewPet2(false);
      }
    }
  };

  // Automatic live preview for Pet 1 (immediate on photo upload/change, debounced on visual details)
  useEffect(() => {
    if (photosPet1.length === 0) {
      abortPet1Ref.current?.abort();
      setLoadingPreviewPet1(false);
      setPreviewPet1(null);
      lastSigPet1Ref.current = '';
      lastPhotoIdsPet1Ref.current = '';
      return;
    }

    if (!previewSigPet1 || previewSigPet1 === lastSigPet1Ref.current) {
      return;
    }

    const currentPhotoIds = photosPet1.map((p) => p.id).join(',');
    const photoChanged = currentPhotoIds !== lastPhotoIdsPet1Ref.current;

    // In Duo mode before Pet 2 has its own preview, avoid spending the 2nd free preview on minor Pet 1 trait tweaks
    const reserveSlotForPet2 =
      packageType === 'duo' && !photoChanged && Boolean(previewPet1) && !previewPet2;
    if (reserveSlotForPet2) {
      return;
    }

    const delayMs = photoChanged ? 150 : 1500;
    const timer = window.setTimeout(() => {
      lastPhotoIdsPet1Ref.current = currentPhotoIds;
      void requestLivePreview(1);
    }, delayMs);

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewSigPet1, photosPet1.length, packageType]);

  // Automatic live preview for Pet 2 when Pacote Dupla is selected
  useEffect(() => {
    if (packageType !== 'duo') return;
    if (photosPet2.length === 0) {
      abortPet2Ref.current?.abort();
      setLoadingPreviewPet2(false);
      setPreviewPet2(null);
      lastSigPet2Ref.current = '';
      lastPhotoIdsPet2Ref.current = '';
      return;
    }

    if (!previewSigPet2 || previewSigPet2 === lastSigPet2Ref.current) {
      return;
    }

    const currentPhotoIds = photosPet2.map((p) => p.id).join(',');
    const photoChanged = currentPhotoIds !== lastPhotoIdsPet2Ref.current;
    const delayMs = photoChanged ? 150 : 1500;

    const timer = window.setTimeout(() => {
      lastPhotoIdsPet2Ref.current = currentPhotoIds;
      void requestLivePreview(2);
    }, delayMs);

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewSigPet2, photosPet2.length, packageType]);

  // Cleanup active preview requests on unmount
  useEffect(() => {
    return () => {
      abortPet1Ref.current?.abort();
      abortPet2Ref.current?.abort();
    };
  }, []);

  const previewCaption = useMemo(
    () =>
      formatPreviewCaption({
        packageType,
        pet1,
        pet2: packageType === 'duo' ? pet2 : undefined,
      }),
    [packageType, pet1, pet2]
  );

  const hasDirtyPreview =
    (photosPet1.length > 0 && previewSigPet1 !== lastSigPet1Ref.current) ||
    (packageType === 'duo' && photosPet2.length > 0 && previewSigPet2 !== lastSigPet2Ref.current) ||
    Boolean(previewError && (photosPet1.length > 0 || photosPet2.length > 0));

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

    const approvedPreviews: OrderApprovedPreviews | undefined =
      previewPet1 || (packageType === 'duo' && previewPet2)
        ? {
            ...(previewPet1 ? { pet1: previewPet1 } : {}),
            ...(packageType === 'duo' && previewPet2 ? { pet2: previewPet2 } : {}),
          }
        : undefined;

    await onSubmitOrder({
      packageType,
      pets: petsPayload,
      toys: addonsPricing.selectedAddons,
      selectedAddons: addonsPricing.selectedAddons,
      selectedAccessory: accessoriesPricing.selectedAccessory,
      paymentMethod,
      customerName: customerName.trim(),
      customerEmail: customerEmail.trim(),
      customerWhatsapp: customerWhatsapp.trim(),
      couponCode: appliedCoupon?.valid ? appliedCoupon.code : null,
      photos: packageType === 'duo' ? [...photosPet1, ...photosPet2] : photosPet1,
      approvedPreviews,
    });
  };

  return (
    <section className="max-w-6xl mx-auto px-6 py-10">
      <div className="mb-8">
        <h1 className="font-display text-3xl font-semibold text-[#2A211C] tracking-tight">
          Configurador do seu Desktop Pet
        </h1>
        <p className="text-sm text-[#63564D] mt-1.5">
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
                      ? 'bg-[#2A211C] text-white border-[#2A211C]'
                      : done
                        ? 'bg-[#FFFDF9] text-[#2A211C] border-[#D0D5DD] hover:border-[#2A211C]'
                        : 'bg-[#FAF5EB] text-[#63564D] border-[#ECE2D0] hover:text-[#2A211C]'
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
          className="lg:col-span-8 bg-[#FFFDF9] border border-[#ECE2D0] rounded-2xl p-6 sm:p-8"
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
                <h2 className="font-display text-xl font-semibold text-[#2A211C]">
                  1. Escolha o pacote e envie de 1 a 3 fotos
                </h2>
                <p className="text-sm text-[#63564D] mt-1">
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
                      ? 'border-[#E06D4D] bg-[#E06D4D]/[0.04]'
                      : 'border-[#ECE2D0] hover:border-[#98A2B3]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sm text-[#2A211C]">Pacote Individual</span>
                    <span className="font-mono text-sm font-semibold text-[#2A211C] tabular-nums">
                      {formatBRL(config.pricing.individualPrice)}
                    </span>
                  </div>
                  <p className="text-xs text-[#63564D] mt-1.5">
                    1 Desktop Pet completo com 35+ sprites base, personalidade e bolinha inclusa.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setPackageType('duo')}
                  className={`p-4 rounded-xl border text-left transition-colors ${
                    packageType === 'duo'
                      ? 'border-[#E06D4D] bg-[#E06D4D]/[0.04]'
                      : 'border-[#ECE2D0] hover:border-[#98A2B3]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sm text-[#2A211C]">Pacote Dupla (2 Pets)</span>
                    <span className="font-mono text-sm font-semibold text-[#E06D4D] tabular-nums">
                      {formatBRL(config.pricing.duoPrice)}
                    </span>
                  </div>
                  <p className="text-xs text-[#63564D] mt-1.5">
                    2 pets que interagem entre si com Pega-pega e Soneca Juntos (cuddle1–2).
                  </p>
                </button>
              </div>

              {/* Upload Pet 1 */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-sm font-medium text-[#2A211C]">
                    Fotos do {packageType === 'duo' ? 'Pet 1' : 'seu Pet'} ({photosPet1.length}/3)
                  </label>
                  <span className="text-xs text-[#63564D]">JPG, PNG ou WEBP</span>
                </div>

                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    void handleFilesSelected(e.dataTransfer.files, 1);
                  }}
                  className="border border-dashed border-[#CBD2D9] rounded-xl p-6 text-center bg-[#FAF5EB] hover:border-[#E06D4D] transition-colors"
                >
                  <Upload className="w-6 h-6 text-[#63564D] mx-auto mb-2" />
                  <p className="text-sm font-medium text-[#2A211C]">
                    Arraste as fotos aqui ou clique para selecionar
                  </p>
                  <p className="text-xs text-[#63564D] mt-1">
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
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#2A211C] rounded-lg hover:bg-[#272B36] transition-colors"
                    >
                      <ImagePlus className="w-3.5 h-3.5" />
                      Escolher arquivos
                    </button>
                  </div>
                </div>

                {photosPet1.length > 0 && (
                  <div className="grid grid-cols-3 gap-3 mt-3">
                    {photosPet1.map((photo) => (
                      <div key={photo.id} className="relative aspect-square rounded-lg overflow-hidden border border-[#ECE2D0] bg-[#F1F3F5]">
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
                <div className="pt-4 border-t border-[#ECE2D0]">
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-sm font-medium text-[#2A211C]">
                      Fotos do Pet 2 ({photosPet2.length}/3)
                    </label>
                    <span className="text-xs text-[#63564D]">JPG, PNG ou WEBP</span>
                  </div>
                  <div
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      void handleFilesSelected(e.dataTransfer.files, 2);
                    }}
                    className="border border-dashed border-[#CBD2D9] rounded-xl p-5 text-center bg-[#FAF5EB]"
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
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#2A211C] rounded-lg hover:bg-[#272B36]"
                      >
                        <ImagePlus className="w-3.5 h-3.5" />
                        Enviar fotos do Pet 2
                      </button>
                    </div>
                  </div>
                  {photosPet2.length > 0 && (
                    <div className="grid grid-cols-3 gap-3 mt-3">
                      {photosPet2.map((photo) => (
                        <div key={photo.id} className="relative aspect-square rounded-lg overflow-hidden border border-[#ECE2D0]">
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
                  <h2 className="font-display text-xl font-semibold text-[#2A211C]">
                    2. Identidade do Pet
                  </h2>
                  <p className="text-sm text-[#63564D] mt-1">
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
                            ? 'bg-[#FFFDF9] text-[#2A211C] shadow-sm'
                            : 'text-[#63564D] hover:text-[#2A211C]'
                        }`}
                      >
                        {idx === 0 ? `Pet 1${pet1.name ? ` (${pet1.name})` : ''}` : `Pet 2${pet2.name ? ` (${pet2.name})` : ''}`}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="pet-name-input" className="block text-sm font-medium text-[#2A211C] mb-1.5">
                  Nome do Pet {packageType === 'duo' ? `#${activePetIdx + 1}` : ''}
                </label>
                <input
                  id="pet-name-input"
                  type="text"
                  maxLength={40}
                  value={currentPet.name}
                  onChange={(e) => setCurrentPet((prev) => ({ ...prev, name: e.target.value }))}
                  placeholder="Ex.: Mostarda, Lily, Bento..."
                  className="w-full px-3.5 py-2.5 text-sm border border-[#D0D5DD] rounded-lg focus:outline-none focus:border-[#E06D4D]"
                />
              </div>

              <div>
                <p className="text-sm font-medium text-[#2A211C] mb-2">Porte do Pet</p>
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
                            ? 'bg-[#2A211C] text-white border-[#2A211C]'
                            : 'bg-[#FFFDF9] text-[#63564D] border-[#ECE2D0] hover:border-[#2A211C] hover:text-[#2A211C]'
                        }`}
                      >
                        {sz.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <p className="text-sm font-medium text-[#2A211C] mb-2">Tipo de Animal</p>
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
                            ? 'border-[#E06D4D] bg-[#E06D4D]/[0.04]'
                            : 'border-[#ECE2D0] hover:border-[#98A2B3]'
                        }`}
                      >
                        <span className="block text-sm font-semibold text-[#2A211C]">{animal.label}</span>
                        {animal.description && (
                          <span className="block text-xs text-[#63564D] mt-1 leading-snug">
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
                      className="block text-xs font-medium text-[#63564D] mb-1"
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
                      className="w-full px-3.5 py-2.5 text-sm border border-[#D0D5DD] rounded-lg focus:outline-none focus:border-[#E06D4D]"
                    />
                  </div>
                )}
              </div>

              <div>
                <p className="text-sm font-medium text-[#2A211C] mb-2">Acessórios Opcionais</p>
                <div className="flex flex-wrap gap-2">
                  {enabledAccessories.map((acc) => {
                    const active = currentPet.accessories.includes(acc.id);
                    const accPrice = Number(acc.price ?? 0);
                    return (
                      <button
                        key={acc.id}
                        type="button"
                        onClick={() => toggleAccessory(acc.id)}
                        className={`px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors inline-flex items-center gap-1.5 ${
                          active
                            ? 'bg-[#2A211C] text-white border-[#2A211C]'
                            : 'bg-[#FFFDF9] text-[#63564D] border-[#ECE2D0] hover:border-[#2A211C] hover:text-[#2A211C]'
                        }`}
                      >
                        <span>{acc.label}</span>
                        {accPrice > 0 && !acc.isNone && acc.id !== 'nenhum' && (
                          <span
                            className={`font-mono text-[11px] tabular-nums ${
                              active ? 'text-[#FDE68A]' : 'text-[#E06D4D]'
                            }`}
                          >
                            + {formatBRL(accPrice)}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                <p className="text-xs text-[#63564D] mt-2">
                  Com &quot;Nenhum&quot; selecionado, a IA gera seu pet com pelagem natural pura (sem coleiras, laços ou roupinhas).
                </p>
              </div>
            </div>
          )}

          {/* STEP 3: PERSONALITY */}
          {step === 3 && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-xl font-semibold text-[#2A211C]">
                    3. Personalidade e Comportamento
                  </h2>
                  <p className="text-sm text-[#63564D] mt-1">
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
                          activePetIdx === idx ? 'bg-[#FFFDF9] text-[#2A211C] shadow-sm' : 'text-[#63564D]'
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
                          ? 'border-[#E06D4D] bg-[#E06D4D]/[0.04]'
                          : 'border-[#ECE2D0] hover:border-[#98A2B3]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[#2A211C]">{p.label}</span>
                        {selected && <Check className="w-4 h-4 text-[#E06D4D] shrink-0" />}
                      </div>
                      <p className="text-xs font-medium text-[#E06D4D] mt-1">{p.tagline}</p>
                      <p className="text-xs text-[#63564D] mt-1.5 leading-relaxed">{p.description}</p>
                    </button>
                  );
                })}
              </div>

              <div>
                <label
                  htmlFor="pet-custom-desc"
                  className="block text-sm font-medium text-[#2A211C] mb-1.5"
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
                  className="w-full px-3.5 py-2.5 text-sm border border-[#D0D5DD] rounded-lg focus:outline-none focus:border-[#E06D4D]"
                />
                <p className="text-xs text-[#63564D] mt-1.5">
                  A IA detecta automaticamente a espécie, a anatomia real e até 3 truques exclusivos descritos acima para gerar sprites e animações sob medida.
                </p>
              </div>
            </div>
          )}

          {/* STEP 4: TOYS & EXTRAS */}
          {step === 4 && (
            <div className="space-y-6">
              <div>
                <h2 className="font-display text-xl font-semibold text-[#2A211C]">
                  4. Brinquedos e Extras Interativos
                </h2>
                <p className="text-sm text-[#63564D] mt-1">
                  Brinquedos com física real que você ativa pelo menu da bandeja do Windows.
                </p>
              </div>

              <div className="space-y-3">
                {enabledToys.map((toy) => {
                  const normId = normalizeAddonId(toy.id);
                  const isIncludedBall = Boolean(toy.includedByDefault || normId === 'ball');
                  const isBundleCard = Boolean(toy.isBundle || normId === 'bundle');
                  const includedInBundle =
                    addonsPricing.bundleApplied &&
                    !isBundleCard &&
                    !isIncludedBall &&
                    (normId === 'mouse' || normId === 'butterfly');
                  const active =
                    isIncludedBall ||
                    addonsPricing.selectedAddons.includes(normId) ||
                    includedInBundle;

                  return (
                    <button
                      key={toy.id}
                      type="button"
                      disabled={isIncludedBall}
                      onClick={() => toggleToy(toy.id)}
                      data-testid={`addon-card-${normId}`}
                      aria-pressed={active}
                      className={`w-full p-4 rounded-xl border text-left flex items-center justify-between gap-4 transition-colors ${
                        active
                          ? 'border-[#E06D4D] bg-[#E06D4D]/[0.05]'
                          : 'border-[#ECE2D0] hover:border-[#98A2B3]'
                      } ${isIncludedBall ? 'cursor-default' : ''}`}
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <span
                          aria-hidden="true"
                          className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                            active
                              ? 'bg-[#E06D4D] border-[#E06D4D] text-white'
                              : 'border-[#D0D5DD] bg-white'
                          }`}
                        >
                          {active && <Check className="w-3.5 h-3.5" />}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-semibold text-[#2A211C]">{toy.label}</span>
                            {isIncludedBall && (
                              <span className="text-xs font-medium text-[#16A34A]">· Incluso / Grátis</span>
                            )}
                            {includedInBundle && (
                              <span className="text-xs font-medium text-[#16A34A]">
                                · Incluso no Pacote Completo
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[#63564D] mt-1">{toy.description}</p>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        {isIncludedBall ? (
                          <span className="font-mono text-sm font-semibold text-[#16A34A] tabular-nums">
                            Grátis
                          </span>
                        ) : includedInBundle ? (
                          <div className="flex flex-col items-end">
                            <span className="font-mono text-[11px] text-[#98A2B3] line-through tabular-nums">
                              + {formatBRL(toy.price)}
                            </span>
                            <span className="font-mono text-xs font-semibold text-[#16A34A]">
                              Incluso
                            </span>
                          </div>
                        ) : (
                          <span className="font-mono text-sm font-semibold text-[#2A211C] tabular-nums">
                            + {formatBRL(toy.price)}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              {addonsPricing.bundleApplied && addonsPricing.bundleSavings > 0 && (
                <div
                  role="status"
                  className="p-3.5 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] text-xs text-[#065F46] flex items-center justify-between gap-3"
                >
                  <span>
                    <strong>Combo aplicado automaticamente:</strong> Ratinho + Borboleta + Modo Caça Automático sem cobrança duplicada.
                  </span>
                  <span className="font-mono font-semibold whitespace-nowrap shrink-0">
                    Economia de {formatBRL(addonsPricing.bundleSavings)}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* STEP 5: CHECKOUT & COUPON */}
          {step === 5 && (
            <div className="space-y-6">
              <div>
                <h2 className="font-display text-xl font-semibold text-[#2A211C]">
                  5. Resumo, Cupom e Pagamento
                </h2>
                <p className="text-sm text-[#63564D] mt-1">
                  Pague com Pix na tela ou Cartão pelo Mercado Pago. A fábrica de sprites inicia automaticamente assim que o pagamento for confirmado.
                </p>
              </div>

              {!user && (
                <div className="p-4 rounded-xl bg-[#FAF5EB] border border-[#ECE2D0] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-[#2A211C]">
                      Salve seu pedido na nuvem com sua conta Google
                    </p>
                    <p className="text-xs text-[#63564D] mt-0.5">
                      Recomendado para acessar seus downloads depois e sincronizar com o painel de vendas.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void onSignIn()}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#2A211C] rounded-lg hover:bg-[#272B36] whitespace-nowrap shrink-0"
                  >
                    Entrar com Google
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="checkout-name" className="block text-sm font-medium text-[#2A211C] mb-1.5">
                    Seu Nome
                  </label>
                  <input
                    id="checkout-name"
                    type="text"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Nome completo"
                    className="w-full px-3.5 py-2.5 text-sm border border-[#D0D5DD] rounded-lg focus:outline-none focus:border-[#E06D4D]"
                  />
                </div>
                <div>
                  <label htmlFor="checkout-email" className="block text-sm font-medium text-[#2A211C] mb-1.5">
                    E-mail para envio do download
                  </label>
                  <input
                    id="checkout-email"
                    type="email"
                    required
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    placeholder="voce@email.com"
                    className="w-full px-3.5 py-2.5 text-sm border border-[#D0D5DD] rounded-lg focus:outline-none focus:border-[#E06D4D]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="checkout-whatsapp" className="block text-sm font-medium text-[#2A211C] mb-1.5">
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
                    className="w-full px-3.5 py-2.5 text-sm border border-[#D0D5DD] rounded-lg focus:outline-none focus:border-[#E06D4D]"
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
                <label htmlFor="coupon-code-input" className="block text-sm font-medium text-[#2A211C] mb-1.5">
                  Código de desconto
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Tag className="w-4 h-4 text-[#63564D] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="coupon-code-input"
                      type="text"
                      value={couponInput}
                      onChange={(e) => setCouponInput(normalizeCouponCode(e.target.value))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleApplyCoupon();
                        }
                      }}
                      placeholder="Ex.: BEMVINDO10"
                      className="w-full pl-9 pr-3.5 py-2.5 text-sm font-mono uppercase border border-[#D0D5DD] rounded-lg focus:outline-none focus:border-[#E06D4D]"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={checkingCoupon}
                    onClick={() => void handleApplyCoupon()}
                    className="px-4 py-2.5 text-sm font-medium text-[#2A211C] bg-[#F1F3F5] hover:bg-[#ECE2D0] rounded-lg transition-colors whitespace-nowrap disabled:opacity-60"
                  >
                    {checkingCoupon ? 'Validando...' : 'Aplicar'}
                  </button>
                  {appliedCoupon && (
                    <button
                      type="button"
                      onClick={handleRemoveCoupon}
                      className="px-3 py-2.5 text-xs font-medium text-red-700 hover:bg-red-50 rounded-lg whitespace-nowrap"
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

              {/* Payment Method or 100% Free Courtesy Notice */}
              {pricing.isFreeOrder && appliedCoupon ? (
                <div className="p-4 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-[#065F46]">
                      Cupom de cortesia {appliedCoupon.code} aplicado (100% OFF)
                    </p>
                    <p className="text-xs text-[#047857] mt-0.5">
                      Seu pedido será confirmado gratuitamente sem precisar pagar no Mercado Pago e a produção dos sprites começará imediatamente.
                    </p>
                  </div>
                  <span className="font-mono text-sm font-bold text-[#065F46] tabular-nums whitespace-nowrap shrink-0">
                    Total: {formatBRL(0)}
                  </span>
                </div>
              ) : (
                <div>
                  <p className="text-sm font-medium text-[#2A211C] mb-2">
                    Forma de Pagamento (Mercado Pago)
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('pix')}
                      className={`p-4 rounded-xl border text-left flex items-center gap-3 transition-colors ${
                        paymentMethod === 'pix'
                          ? 'border-[#E06D4D] bg-[#E06D4D]/[0.04]'
                          : 'border-[#ECE2D0] hover:border-[#98A2B3]'
                      }`}
                    >
                      <QrCode className="w-5 h-5 text-[#16A34A] shrink-0" />
                      <div>
                        <span className="block text-sm font-semibold text-[#2A211C]">
                          Pix (aprovação imediata)
                        </span>
                        <span className="block text-xs text-[#16A34A] font-medium">
                          {Number(config.pricing.pixDiscountPercent ?? 5) > 0
                            ? `${config.pricing.pixDiscountPercent}% de desconto no Pix · QR Code na tela`
                            : 'QR Code e Copia e Cola direto na tela'}
                        </span>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setPaymentMethod('card')}
                      className={`p-4 rounded-xl border text-left flex items-center gap-3 transition-colors ${
                        paymentMethod === 'card'
                          ? 'border-[#E06D4D] bg-[#E06D4D]/[0.04]'
                          : 'border-[#ECE2D0] hover:border-[#98A2B3]'
                      }`}
                    >
                      <CreditCard className="w-5 h-5 text-[#E06D4D] shrink-0" />
                      <div>
                        <span className="block text-sm font-semibold text-[#2A211C]">
                          Cartão de Crédito/Débito (Mercado Pago)
                        </span>
                        <span className="block text-xs text-[#63564D]">
                          Ambiente seguro Checkout Pro
                        </span>
                      </div>
                    </button>
                  </div>

                  {paymentMethod === 'pix' && (
                    <div className="mt-4 p-4 rounded-xl bg-[#FAF5EB] border border-[#ECE2D0] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-semibold text-[#2A211C]">
                          Pix transparente na tela via Mercado Pago
                        </p>
                        <p className="text-xs text-[#63564D] mt-0.5">
                          Ao finalizar, exibiremos o QR Code e o código Copia e Cola. Assim que o pagamento cair, a produção dos sprites começa automaticamente.
                        </p>
                      </div>
                      <span className="font-mono text-xs font-semibold text-[#16A34A] tabular-nums whitespace-nowrap shrink-0">
                        Total no Pix: {formatBRL(pricing.total)}
                      </span>
                    </div>
                  )}

                  {paymentMethod === 'card' && (
                    <div className="mt-4 p-4 rounded-xl bg-[#FAF5EB] border border-[#ECE2D0] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-semibold text-[#2A211C]">
                          Checkout Pro oficial do Mercado Pago
                        </p>
                        <p className="text-xs text-[#63564D] mt-0.5">
                          Seus dados de cartão são inseridos somente no ambiente criptografado do Mercado Pago. Após aprovar, você retorna automaticamente para acompanhar a geração.
                        </p>
                      </div>
                      <span className="font-mono text-xs font-semibold text-[#2A211C] tabular-nums whitespace-nowrap shrink-0">
                        Total no Cartão: {formatBRL(pricing.total)}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Footer Navigation Controls */}
          <div className="mt-8 pt-6 border-t border-[#ECE2D0] flex items-center justify-between gap-4">
            {step > 1 ? (
              <button
                type="button"
                onClick={() => {
                  setStepError(null);
                  setStep((s) => Math.max(1, s - 1));
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium text-[#63564D] hover:text-[#2A211C] transition-colors"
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
                className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold text-white bg-[#E06D4D] hover:bg-[#CC5B3C] rounded-lg transition-colors"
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
                    ? pricing.isFreeOrder
                      ? 'Enviando fotos e liberando pedido...'
                      : 'Enviando fotos e gerando pagamento...'
                    : pricing.isFreeOrder
                      ? `Confirmar Pedido Gratuito · ${formatBRL(0)}`
                      : paymentMethod === 'pix'
                        ? `Gerar Pix · ${formatBRL(pricing.total)}`
                        : `Pagar no Mercado Pago · ${formatBRL(pricing.total)}`}
              </button>
            )}
          </div>
        </form>

        {/* Sticky Live Preview & Pricing Summary */}
        <aside className="lg:col-span-4 lg:sticky lg:top-24 bg-[#FFFDF9] border border-[#ECE2D0] rounded-2xl p-6 space-y-5">
          <LiveSpritePreviewCanvas
            packageType={packageType}
            pet1Preview={previewPet1}
            pet2Preview={previewPet2}
            isLoadingPet1={loadingPreviewPet1}
            isLoadingPet2={loadingPreviewPet2}
            hasPhotoPet1={photosPet1.length > 0}
            hasPhotoPet2={photosPet2.length > 0}
            pet1Name={pet1.name.trim() || 'Pet 1'}
            pet2Name={pet2.name.trim() || 'Pet 2'}
            caption={previewCaption}
            usedFreePreviews={previewQuota.usedCount}
            maxFreePreviews={MAX_FREE_PREVIEWS_PER_VISITOR}
            errorMessage={previewError}
            canManualRefresh={hasDirtyPreview}
            onManualRefresh={() => {
              const target: 1 | 2 =
                packageType === 'duo' &&
                photosPet2.length > 0 &&
                (activePetIdx === 1 || previewSigPet2 !== lastSigPet2Ref.current)
                  ? 2
                  : 1;
              void requestLivePreview(target);
            }}
            showWatermark={true}
          />

          <div className="space-y-2.5 text-sm pt-1 border-t border-[#ECE2D0]">
            <div className="flex justify-between gap-3 text-[#63564D]">
              <span>
                {packageType === 'duo' ? 'Pacote Dupla — 2 pets' : 'Pacote Individual'}
              </span>
              <span className="font-mono tabular-nums text-[#2A211C] whitespace-nowrap shrink-0">
                {formatBRL(pricing.basePrice)}
              </span>
            </div>

            {pricing.addonsTotal > 0 && (
              <div
                data-testid="summary-addons-row"
                className="flex justify-between gap-3 text-[#63564D]"
              >
                <span>
                  Brinquedos e Extras
                  {addonsPricing.bundleApplied ? ' (Pacote Completo)' : ''}
                </span>
                <span className="font-mono tabular-nums text-[#2A211C] whitespace-nowrap shrink-0">
                  + {formatBRL(pricing.addonsTotal)}
                </span>
              </div>
            )}

            {pricing.accessoryPrice > 0 && (
              <div
                data-testid="summary-accessories-row"
                className="flex justify-between gap-3 text-[#63564D]"
              >
                <span>Acessórios ({accessoriesPricing.selectedAccessory})</span>
                <span className="font-mono tabular-nums text-[#2A211C] whitespace-nowrap shrink-0">
                  + {formatBRL(pricing.accessoryPrice)}
                </span>
              </div>
            )}

            <div className="flex justify-between gap-3 text-[#63564D] pt-1 border-t border-dashed border-[#ECE2D0]">
              <span className="font-medium text-[#2A211C]">Subtotal</span>
              <span
                data-testid="summary-subtotal-value"
                className="font-mono font-medium tabular-nums text-[#2A211C] whitespace-nowrap shrink-0"
              >
                {formatBRL(pricing.subtotal)}
              </span>
            </div>

            {pricing.couponDiscount > 0 && appliedCoupon && (
              <div className="flex items-center justify-between gap-3 text-[#16A34A]">
                <span className="inline-flex items-center gap-1.5 flex-wrap">
                  <span>Desconto do Cupom</span>
                  <span className="px-1.5 py-0.5 text-[10px] font-mono font-semibold bg-[#ECFDF5] border border-[#A7F3D0] text-[#047857] rounded">
                    {appliedCoupon.code}
                  </span>
                  <button
                    type="button"
                    onClick={handleRemoveCoupon}
                    className="text-[11px] underline text-[#63564D] hover:text-red-700"
                  >
                    Remover
                  </button>
                </span>
                <span className="font-mono tabular-nums whitespace-nowrap shrink-0">
                  - {formatBRL(pricing.couponDiscount)}
                </span>
              </div>
            )}

            {pricing.pixDiscount > 0 && (
              <div className="flex justify-between gap-3 text-[#16A34A]">
                <span>Desconto no Pix ({pricing.pixDiscountPercent}%)</span>
                <span className="font-mono tabular-nums whitespace-nowrap shrink-0">
                  - {formatBRL(pricing.pixDiscount)}
                </span>
              </div>
            )}

            <div className="pt-3 border-t border-[#ECE2D0] flex justify-between items-baseline gap-3">
              <span className="font-semibold text-[#2A211C]">Total Final</span>
              <span
                data-testid="summary-total-value"
                className="font-mono text-xl font-semibold text-[#2A211C] tabular-nums whitespace-nowrap shrink-0"
              >
                {formatBRL(pricing.total)}
              </span>
            </div>
          </div>

          <p className="text-xs text-[#63564D] leading-relaxed">
            Entrega imediata na tela de acompanhamento com pacote ZIP pronto para Windows e todos os sprites PNG limpos.
          </p>
        </aside>
      </div>
    </section>
  );
}
