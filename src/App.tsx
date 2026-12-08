import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { auth, signInWithGoogle } from './firebase';
import { ErrorBoundary } from './components/ErrorBoundary';
import { StorefrontHero } from './components/StorefrontHero';
import { PetConfigurator, type CheckoutSubmission } from './components/PetConfigurator';
import { OrdersTracker } from './components/OrdersTracker';
import { LiveDesktopPet } from './components/LiveDesktopPet';
import { HiddenAdminGate } from './components/admin/HiddenAdminGate';
import {
  SECRET_ADMIN_PATH,
  createRapidClickDetector,
  isSecretAdminRoute,
} from './lib/adminOrders';
import { DEFAULT_PALETTES, DEFAULT_STORE_CONFIG, SECONDARY_DUO_PALETTE } from './lib/defaults';
import {
  createCloudOrder,
  fetchStoreConfig,
  listUserOrders,
  updateCloudOrderPipeline,
} from './lib/firestoreService';
import { calculateOrderPricing } from './lib/pricing';
import { parseApiJsonResponse } from './lib/httpResponse';
import { isSupabaseConfigured, supabaseConfigError } from './lib/supabaseClient';
import {
  fetchPublicStoreSettingsFromSupabase,
  getSupabaseSessionAccessToken,
  uploadPetPhotosToSupabase,
} from './lib/supabaseAdminService';
import type {
  AnimalTypeId,
  CustomActionDef,
  GeneratedSpriteAsset,
  HiddenAdminQuickSettings,
  Order,
  PaymentStatus,
  PersonalityId,
  PetConfigInput,
  PetPalette,
  PetSizeId,
  PixPaymentInfo,
  RawSpriteSheetPreview,
  SpeciesProfile,
  SpritePipelineMetrics,
  SpriteSheetKind,
  StoreConfig,
} from './types';

type PublicView = 'home' | 'configurator' | 'orders';

const TRACKED_ORDERS_STORAGE_KEY = 'pixelpet_tracked_orders_v1';

interface PaymentStatusApiResponse {
  orderId?: string;
  status?: string;
  paymentStatus?: string;
  paymentMethod?: string;
  totalPrice?: number;
  paidAt?: string | null;
  generationAttempts?: number;
  maxGenerationAttempts?: number;
  orderSummary?: {
    customerName?: string;
    customerEmail?: string;
    planType?: string;
    petName?: string;
    petSpecies?: string;
    petSize?: string;
    petPersonality?: string;
    petNotes?: string;
    secondPetName?: string | null;
    secondPetSpecies?: string | null;
    secondPetPersonality?: string | null;
    secondPetNotes?: string | null;
    createdAt?: string | null;
  };
  error?: string;
}

function generateOrderNumber(): string {
  const num = Math.floor(1000 + Math.random() * 9000);
  return `PP-${new Date().getFullYear()}-${num}`;
}

function mapSpeciesToAnimalType(rawSpecies?: string | null): AnimalTypeId {
  const s = String(rawSpecies || '').trim().toLowerCase();
  if (s === 'dog' || s.includes('cachorro') || s.includes('cão') || s.includes('cao')) return 'cachorro';
  if (s === 'cat' || s.includes('gato')) return 'gato';
  if (s === 'bird' || s.includes('ave') || s.includes('pássaro') || s.includes('passaro')) return 'passaro';
  if (s === 'fish' || s.includes('peixe') || s.includes('aquát') || s.includes('aquat')) return 'peixe';
  if (s === 'reptile' || s.includes('réptil') || s.includes('reptil') || s.includes('cobra') || s.includes('tartaruga')) return 'reptil';
  if (s === 'rabbit' || s.includes('coelho')) return 'coelho';
  if (s.includes('hamster') || s.includes('roedor')) return 'hamster';
  return 'outro';
}

function normalizeClientPaymentStatus(raw?: string | null): PaymentStatus {
  const v = String(raw || '').trim().toLowerCase();
  if (v === 'approved' || v === 'paid') return 'approved';
  if (v === 'rejected') return 'rejected';
  if (v === 'cancelled') return 'cancelled';
  if (v === 'refunded') return 'refunded';
  return 'pending';
}

function normalizeClientPetSize(raw?: string | null): PetSizeId {
  const v = String(raw || '').trim().toLowerCase();
  if (v === 'small' || v === 'pequeno') return 'pequeno';
  if (v === 'large' || v === 'grande') return 'grande';
  return 'medio';
}

function normalizeClientPersonality(raw?: string | null): PersonalityId {
  const v = String(raw || '').trim().toLowerCase();
  if (v === 'brabo' || v === 'angry') return 'brabo';
  if (v === 'eletrico' || v === 'elétrico' || v === 'playful') return 'eletrico';
  if (v === 'dorminhoco' || v === 'lazy' || v === 'preguicoso') return 'dorminhoco';
  if (v === 'personalizado' || v === 'custom') return 'personalizado';
  return 'carinhoso';
}

function loadTrackedOrdersFromStorage(): Order[] {
  try {
    const raw = window.localStorage.getItem(TRACKED_ORDERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is Order =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as Order).id === 'string' &&
        Array.isArray((item as Order).pets) &&
        (item as Order).pets.length > 0
    );
  } catch {
    return [];
  }
}

function saveTrackedOrdersToStorage(orders: Order[]): void {
  try {
    const compact = orders.slice(0, 20).map((o) => ({
      ...o,
      generatedSprites: undefined,
      rawSheets: undefined,
      photoUrls: undefined,
    }));
    window.localStorage.setItem(TRACKED_ORDERS_STORAGE_KEY, JSON.stringify(compact));
  } catch {
    // Ignore localStorage quota or private browsing errors
  }
}

function buildOrderFromStatusResponse(
  orderId: string,
  accessToken: string,
  data: PaymentStatusApiResponse,
  paymentReturnState?: 'success' | 'pending' | 'failure' | null
): Order {
  const summary = data.orderSummary || {};
  const isDuo = summary.planType === '2_pets' || Boolean(summary.secondPetName);
  const animal1 = mapSpeciesToAnimalType(summary.petSpecies);
  const pets: PetConfigInput[] = [
    {
      name: summary.petName || 'Seu Pet',
      animalType: animal1,
      customAnimalLabel: animal1 === 'outro' ? summary.petSpecies || '' : undefined,
      size: normalizeClientPetSize(summary.petSize),
      personality: normalizeClientPersonality(summary.petPersonality),
      accessories: [],
      customDescription: summary.petNotes || '',
      photoCount: 1,
    },
  ];
  if (isDuo && summary.secondPetName) {
    const animal2 = mapSpeciesToAnimalType(summary.secondPetSpecies);
    pets.push({
      name: summary.secondPetName,
      animalType: animal2,
      customAnimalLabel: animal2 === 'outro' ? summary.secondPetSpecies || '' : undefined,
      size: 'medio',
      personality: normalizeClientPersonality(summary.secondPetPersonality),
      accessories: [],
      customDescription: summary.secondPetNotes || '',
      photoCount: 1,
    });
  }

  const totalPrice = Number(data.totalPrice ?? 0);
  const paymentStatus = normalizeClientPaymentStatus(data.paymentStatus);
  const shortCode = orderId.slice(-6).toUpperCase();

  return {
    id: orderId,
    orderNumber: `PP-${shortCode}`,
    accessToken,
    userId: 'guest_session',
    customerName: summary.customerName || 'Cliente',
    customerEmail: summary.customerEmail || '',
    packageType: isDuo ? 'duo' : 'individual',
    pets,
    toys: [],
    paymentMethod: data.paymentMethod === 'card' ? 'card' : 'pix',
    paymentStatus,
    paidAt: data.paidAt || null,
    generationAttempts: data.generationAttempts ?? 0,
    maxGenerationAttempts: data.maxGenerationAttempts ?? 3,
    paymentReturnState: paymentReturnState ?? undefined,
    status: 'queued',
    pipelineStep: 0,
    subtotal: totalPrice,
    discountAmount: 0,
    pixDiscountAmount: 0,
    totalAmount: totalPrice,
    palette: DEFAULT_PALETTES[animal1],
    secondaryPalette: isDuo ? SECONDARY_DUO_PALETTE : undefined,
    createdAtIso: summary.createdAt || new Date().toISOString(),
    isLocalDemo: true,
  };
}

function PixelPetApp() {
  const [isSecretRoute, setIsSecretRoute] = useState<boolean>(() =>
    isSecretAdminRoute(window.location.pathname, window.location.hash)
  );
  const [view, setView] = useState<PublicView>('home');
  const [bannerDismissed, setBannerDismissed] = useState(false);

  const [storeConfig, setStoreConfig] = useState<StoreConfig>(DEFAULT_STORE_CONFIG);
  const [user, setUser] = useState<User | null>(null);

  const [userOrders, setUserOrders] = useState<Order[]>(() => loadTrackedOrdersFromStorage());
  const [activeOrderId, setActiveOrderId] = useState<string | null>(
    () => loadTrackedOrdersFromStorage()[0]?.id || null
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [checkingPaymentOrderId, setCheckingPaymentOrderId] = useState<string | null>(null);
  const [cancellingOrderId, setCancellingOrderId] = useState<string | null>(null);
  const [cancelOrderError, setCancelOrderError] = useState<string | null>(null);

  // Discreet 5-click shortcut detector on the footer brand name (navigation only, still requires login)
  const footerShortcutRef = useRef(createRapidClickDetector(5, 2500));
  const orderPhotosRef = useRef<Map<string, Array<{ mimeType: string; base64: string }>>>(new Map());
  const ordersRef = useRef<Order[]>(userOrders);
  const startedPipelineOrderIdsRef = useRef<Set<string>>(new Set());
  const checkingPaymentRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    ordersRef.current = userOrders;
    saveTrackedOrdersToStorage(userOrders);
  }, [userOrders]);

  // Sync hidden route with browser pathname / hash navigation
  useEffect(() => {
    const syncRoute = () => {
      setIsSecretRoute(isSecretAdminRoute(window.location.pathname, window.location.hash));
    };
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hashchange', syncRoute);
    };
  }, []);

  // Support ?autostart=1 to jump directly to configurator on public store
  useEffect(() => {
    if (isSecretRoute) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      setView('configurator');
    }
  }, [isSecretRoute]);

  // Load store config + public row id = 1 from Supabase "store_settings"
  useEffect(() => {
    let active = true;
    void Promise.all([fetchStoreConfig(), fetchPublicStoreSettingsFromSupabase()]).then(
      ([cfg, supaRes]) => {
        if (!active) return;
        if (supaRes.data) {
          setStoreConfig({
            ...cfg,
            acceptingOrders: supaRes.data.acceptingOrders,
            pricing: {
              ...cfg.pricing,
              individualPrice: supaRes.data.priceOnePet,
              duoPrice: supaRes.data.priceTwoPets,
            },
          });
        } else {
          setStoreConfig(cfg);
        }
      }
    );
    return () => {
      active = false;
    };
  }, []);

  // Public customer auth listener (optional customer order history)
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        try {
          const cloudOrders = await listUserOrders(nextUser.uid);
          setUserOrders((prev) => {
            const seen = new Set(prev.map((o) => o.id));
            const uniqueCloud = cloudOrders.filter((o) => !seen.has(o.id));
            return [...prev, ...uniqueCloud];
          });
        } catch (err) {
          console.warn('Unable to load user orders:', err);
        }
      }
    });
    return unsub;
  }, []);

  const handleSyncQuickSettings = useCallback((settings: HiddenAdminQuickSettings) => {
    setStoreConfig((prev) => ({
      ...prev,
      acceptingOrders: settings.acceptingOrders,
      pricing: {
        ...prev.pricing,
        individualPrice: settings.priceOnePet,
        duoPrice: settings.priceTwoPets,
      },
    }));
  }, []);

  const handleFooterBrandClick = () => {
    if (footerShortcutRef.current(Date.now())) {
      window.history.pushState({}, '', SECRET_ADMIN_PATH);
      setIsSecretRoute(true);
      window.scrollTo({ top: 0 });
    }
  };

  const handleSignIn = async () => {
    try {
      await signInWithGoogle();
    } catch (err) {
      console.error('Google sign-in error:', err);
    }
  };

  const runAiGenerationPipeline = useCallback(
    async (
      order: Order,
      photos: Array<{ mimeType: string; base64: string }>,
      isCloud: boolean
    ) => {
      const patchLocal = (updates: Partial<Order>) => {
        setUserOrders((prev) => prev.map((o) => (o.id === order.id ? { ...o, ...updates } : o)));
      };

      const adminToken = await getSupabaseSessionAccessToken();
      const isApproved = order.paymentStatus === 'approved' || order.paymentStatus === 'paid';
      if (!adminToken && !isApproved) {
        patchLocal({
          errorMessage: 'Pagamento ainda não confirmado. Conclua o pagamento antes de gerar o seu PixelPet.',
        });
        return;
      }

      const authHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(adminToken ? { Authorization: `Bearer ${adminToken}` } : {}),
      };
      const orderAuthPayload = {
        orderId: order.id,
        accessToken: order.accessToken || '',
      };

      const effectivePhotos =
        photos.length > 0 ? photos : orderPhotosRef.current.get(order.id) || [];
      if (photos.length > 0) {
        orderPhotosRef.current.set(order.id, photos);
      }

      type SheetApiResponse = {
        sheet: SpriteSheetKind;
        model?: string;
        expectedCount?: number;
        anchorSheetBase64?: string;
        anchorSheetMimeType?: string;
        rawSheetDataUrl?: string;
        sprites?: GeneratedSpriteAsset[];
        metrics?: SpritePipelineMetrics;
        error?: string;
      };

      const sheetMetaLabel = (sheet: SpriteSheetKind): string => {
        if (sheet === 'primary') return 'Folha 1 — Base & Caminhada (Âncora)';
        if (sheet === 'secondary') return 'Folha 2 — Corrida, Sono & Física';
        return 'Folha 3 — Ações, Personalidade & Interação';
      };

      const makeRawPreview = (res: SheetApiResponse): RawSpriteSheetPreview | null => {
        if (!res.rawSheetDataUrl) return null;
        return {
          sheet: res.sheet,
          label: sheetMetaLabel(res.sheet),
          dataUrl: res.rawSheetDataUrl,
          model: res.model,
          detectedIslands: res.metrics?.detectedIslands,
          expectedCount: res.expectedCount,
          detectedBgHex: res.metrics?.detectedBgHex,
        };
      };

      try {
        // Etapa 1: Análise multimodal das fotos + paleta fiel
        patchLocal({
          status: 'analyzing',
          pipelineStep: 1,
          pipelineStatusMessage: 'Analisando fotos e extraindo paleta de cores fiel do pet...',
          errorMessage: undefined,
        });
        if (isCloud) {
          await updateCloudOrderPipeline(order.id, { status: 'analyzing', pipelineStep: 1 });
        }

        const analyzeRes = await fetch('/api/pipeline/analyze', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            ...orderAuthPayload,
            packageType: order.packageType,
            pets: order.pets,
            toys: order.toys,
            photos: effectivePhotos,
          }),
        });

      const analyzeBody = await parseApiJsonResponse<{
        characterSheet?: string;
        palette?: PetPalette;
        secondaryPalette?: PetPalette;
        visualTraits?: string[];
        customActions?: CustomActionDef[];
        secondaryVisualTraits?: string[];
        secondaryCustomActions?: CustomActionDef[];
        speciesProfile?: SpeciesProfile;
        secondarySpeciesProfile?: SpeciesProfile;
        error?: string;
      }>(analyzeRes, 'Falha na análise das fotos pela IA.');

      if (!analyzeBody.palette) {
        throw new Error(analyzeBody.error || 'Falha na análise das fotos pela IA.');
      }

      const characterSheet = analyzeBody.characterSheet || '';
      const palette1 = analyzeBody.palette;
      const palette2 = analyzeBody.secondaryPalette || SECONDARY_DUO_PALETTE;
      const visualTraits1 = Array.isArray(analyzeBody.visualTraits) ? analyzeBody.visualTraits : [];
      const customActions1 = Array.isArray(analyzeBody.customActions) ? analyzeBody.customActions : [];
      const visualTraits2 = Array.isArray(analyzeBody.secondaryVisualTraits)
        ? analyzeBody.secondaryVisualTraits
        : [];
      const customActions2 = Array.isArray(analyzeBody.secondaryCustomActions)
        ? analyzeBody.secondaryCustomActions
        : [];
      const speciesProfile1 = analyzeBody.speciesProfile;
      const speciesProfile2 = analyzeBody.secondarySpeciesProfile;

      const pet1RawSheets: RawSpriteSheetPreview[] = [];

      // Etapa 2: Folha 1 (Âncora Visual — 12 poses espaçadas 4x3)
      patchLocal({
        status: 'generating',
        pipelineStep: 2,
        pipelineStatusMessage: `Gerando Folha 1/3 HD de ${order.pets[0].name} (12 poses base + âncora visual)...`,
        characterSheet,
        palette: palette1,
        secondaryPalette: analyzeBody.secondaryPalette,
        visualTraits: visualTraits1,
        customActions: customActions1,
        secondaryVisualTraits: visualTraits2,
        secondaryCustomActions: customActions2,
        speciesProfile: speciesProfile1,
        secondarySpeciesProfile: speciesProfile2,
      });
      if (isCloud) {
        await updateCloudOrderPipeline(order.id, {
          status: 'generating',
          pipelineStep: 2,
          characterSheet,
          palette: palette1,
          secondaryPalette: analyzeBody.secondaryPalette,
          visualTraits: visualTraits1,
          customActions: customActions1,
          secondaryVisualTraits: visualTraits2,
          secondaryCustomActions: customActions2,
          speciesProfile: speciesProfile1,
          secondarySpeciesProfile: speciesProfile2,
        });
      }

      const primaryRes = await fetch('/api/pipeline/generate-sheet', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          ...orderAuthPayload,
          sheet: 'primary',
          pet: order.pets[0],
          characterSheet,
          palette: palette1,
          visualTraits: visualTraits1,
          speciesProfile: speciesProfile1,
          photos: effectivePhotos,
        }),
      });

      const primaryData = await parseApiJsonResponse<SheetApiResponse>(
        primaryRes,
        'Falha ao gerar a Folha 1 de sprites em alta definição.'
      );
      if (!primaryData.sprites || primaryData.sprites.length === 0 || !primaryData.anchorSheetBase64) {
        throw new Error(
          primaryData.error || 'A Folha 1 não retornou sprites válidos para detecção de ilhas.'
        );
      }

      const raw1 = makeRawPreview(primaryData);
      if (raw1) pet1RawSheets.push(raw1);

      // Etapa 3: Folha 2 (12 poses de movimento/sono ancoradas na Folha 1)
      patchLocal({
        status: 'cleaning',
        pipelineStep: 3,
        pipelineStatusMessage: `Gerando Folha 2/3 de ${order.pets[0].name} ancorada na Folha 1 (corrida, sono e física)...`,
        generatedSprites: {
          pet1: primaryData.sprites,
        },
        rawSheets: {
          pet1: [...pet1RawSheets],
        },
        spriteMetrics: primaryData.metrics,
      });
      if (isCloud) {
        await updateCloudOrderPipeline(order.id, { status: 'cleaning', pipelineStep: 3 });
      }

      const secondaryRes = await fetch('/api/pipeline/generate-sheet', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          ...orderAuthPayload,
          sheet: 'secondary',
          pet: order.pets[0],
          characterSheet,
          palette: palette1,
          visualTraits: visualTraits1,
          speciesProfile: speciesProfile1,
          photos: effectivePhotos.slice(0, 1),
          anchorSheetBase64: primaryData.anchorSheetBase64,
          anchorSheetMimeType: primaryData.anchorSheetMimeType || 'image/jpeg',
        }),
      });

      const secondaryData = await parseApiJsonResponse<SheetApiResponse>(
        secondaryRes,
        'Falha ao gerar a Folha 2 de animações com âncora visual.'
      );
      if (!secondaryData.sprites || secondaryData.sprites.length === 0) {
        throw new Error(
          secondaryData.error || 'A Folha 2 de sprites não retornou quadros válidos.'
        );
      }

      const raw2 = makeRawPreview(secondaryData);
      if (raw2) pet1RawSheets.push(raw2);

      // Etapa 4: Folha 3 (12 poses de ações/personalidade/truques exclusivos ancoradas na Folha 1)
      patchLocal({
        status: 'packaging',
        pipelineStep: 4,
        pipelineStatusMessage:
          customActions1.length > 0
            ? `Gerando Folha 3/3 de ${order.pets[0].name} com ${customActions1.length} truque(s) exclusivo(s) do pedido...`
            : `Gerando Folha 3/3 de ${order.pets[0].name} ancorada na Folha 1 (ações, personalidade e interação)...`,
        generatedSprites: {
          pet1: [...primaryData.sprites, ...secondaryData.sprites],
        },
        rawSheets: {
          pet1: [...pet1RawSheets],
        },
        spriteMetrics: primaryData.metrics
          ? {
              ...primaryData.metrics,
              spriteCount: primaryData.sprites.length + secondaryData.sprites.length,
            }
          : undefined,
      });
      if (isCloud) {
        await updateCloudOrderPipeline(order.id, { status: 'packaging', pipelineStep: 4 });
      }

      const isSinglePetFinal = order.packageType !== 'duo' || !order.pets[1];
      const tertiaryRes = await fetch('/api/pipeline/generate-sheet', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          ...orderAuthPayload,
          sheet: 'tertiary',
          isFinalSheet: isSinglePetFinal,
          pet: order.pets[0],
          characterSheet,
          palette: palette1,
          visualTraits: visualTraits1,
          customActions: customActions1,
          speciesProfile: speciesProfile1,
          photos: effectivePhotos.slice(0, 1),
          anchorSheetBase64: primaryData.anchorSheetBase64,
          anchorSheetMimeType: primaryData.anchorSheetMimeType || 'image/jpeg',
        }),
      });

      const tertiaryData = await parseApiJsonResponse<SheetApiResponse>(
        tertiaryRes,
        'Falha ao gerar a Folha 3 de ações e personalidade.'
      );
      if (!tertiaryData.sprites || tertiaryData.sprites.length === 0) {
        throw new Error(
          tertiaryData.error || 'A Folha 3 de sprites não retornou quadros válidos.'
        );
      }

      const raw3 = makeRawPreview(tertiaryData);
      if (raw3) pet1RawSheets.push(raw3);

      const pet1AllSprites = [
        ...primaryData.sprites,
        ...secondaryData.sprites,
        ...tertiaryData.sprites,
      ];
      let pet2AllSprites: GeneratedSpriteAsset[] | undefined;
      let pet2RawSheets: RawSpriteSheetPreview[] | undefined;

      // Se for pacote Dupla, gerar as 3 folhas do Pet 2 em chamadas separadas
      if (order.packageType === 'duo' && order.pets[1]) {
        const pet2Name = order.pets[1].name;
        const rawList2: RawSpriteSheetPreview[] = [];

        patchLocal({
          pipelineStatusMessage: `Gerando Folha 1/3 HD do segundo pet (${pet2Name})...`,
          generatedSprites: { pet1: pet1AllSprites },
          rawSheets: { pet1: [...pet1RawSheets] },
        });

        const pet2PrimaryRes = await fetch('/api/pipeline/generate-sheet', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            ...orderAuthPayload,
            sheet: 'primary',
            pet: order.pets[1],
            characterSheet,
            palette: palette2,
            visualTraits: visualTraits2,
            speciesProfile: speciesProfile2,
            photos: effectivePhotos,
          }),
        });
        const pet2Primary = await parseApiJsonResponse<SheetApiResponse>(
          pet2PrimaryRes,
          `Falha ao gerar a Folha 1 do segundo pet (${pet2Name}).`
        );

        if (pet2Primary.sprites?.length && pet2Primary.anchorSheetBase64) {
          const p2r1 = makeRawPreview(pet2Primary);
          if (p2r1) rawList2.push(p2r1);

          patchLocal({
            pipelineStatusMessage: `Gerando Folha 2/3 do segundo pet (${pet2Name}) com âncora visual...`,
            generatedSprites: { pet1: pet1AllSprites, pet2: pet2Primary.sprites },
            rawSheets: { pet1: [...pet1RawSheets], pet2: [...rawList2] },
          });

          const pet2SecondaryRes = await fetch('/api/pipeline/generate-sheet', {
            method: 'POST',
            headers: authHeaders,
            body: JSON.stringify({
              ...orderAuthPayload,
              sheet: 'secondary',
              pet: order.pets[1],
              characterSheet,
              palette: palette2,
              visualTraits: visualTraits2,
              speciesProfile: speciesProfile2,
              photos: effectivePhotos.slice(0, 1),
              anchorSheetBase64: pet2Primary.anchorSheetBase64,
              anchorSheetMimeType: pet2Primary.anchorSheetMimeType || 'image/jpeg',
            }),
          });
          const pet2Secondary = await parseApiJsonResponse<SheetApiResponse>(
            pet2SecondaryRes,
            `Falha ao gerar a Folha 2 do segundo pet (${pet2Name}).`
          );
          const p2r2 = makeRawPreview(pet2Secondary);
          if (p2r2) rawList2.push(p2r2);

          patchLocal({
            pipelineStatusMessage: `Gerando Folha 3/3 do segundo pet (${pet2Name}) com âncora visual...`,
            generatedSprites: {
              pet1: pet1AllSprites,
              pet2: [...pet2Primary.sprites, ...(pet2Secondary.sprites || [])],
            },
            rawSheets: { pet1: [...pet1RawSheets], pet2: [...rawList2] },
          });

          const pet2TertiaryRes = await fetch('/api/pipeline/generate-sheet', {
            method: 'POST',
            headers: authHeaders,
            body: JSON.stringify({
              ...orderAuthPayload,
              sheet: 'tertiary',
              isFinalSheet: true,
              pet: order.pets[1],
              characterSheet,
              palette: palette2,
              visualTraits: visualTraits2,
              customActions: customActions2,
              speciesProfile: speciesProfile2,
              photos: effectivePhotos.slice(0, 1),
              anchorSheetBase64: pet2Primary.anchorSheetBase64,
              anchorSheetMimeType: pet2Primary.anchorSheetMimeType || 'image/jpeg',
            }),
          });
          const pet2Tertiary = await parseApiJsonResponse<SheetApiResponse>(
            pet2TertiaryRes,
            `Falha ao gerar a Folha 3 do segundo pet (${pet2Name}).`
          );
          const p2r3 = makeRawPreview(pet2Tertiary);
          if (p2r3) rawList2.push(p2r3);

          pet2AllSprites = [
            ...pet2Primary.sprites,
            ...(pet2Secondary.sprites || []),
            ...(pet2Tertiary.sprites || []),
          ];
          pet2RawSheets = rawList2;
        }
      }

      // Etapa 5: Pronto para inspeção em fundo preto/claro, folhas originais (debug) e download ZIP
      patchLocal({
        status: 'ready',
        pipelineStep: 5,
        pipelineStatusMessage:
          'Sprites HD recortados por detecção de ilhas, alinhados pela base e prontos para download.',
        generatedSprites: {
          pet1: pet1AllSprites,
          ...(pet2AllSprites ? { pet2: pet2AllSprites } : {}),
        },
        rawSheets: {
          pet1: pet1RawSheets,
          ...(pet2RawSheets ? { pet2: pet2RawSheets } : {}),
        },
        spriteMetrics: primaryData.metrics
          ? {
              ...primaryData.metrics,
              spriteCount: pet1AllSprites.length + (pet2AllSprites?.length || 0),
            }
          : undefined,
      });
      if (isCloud) {
        await updateCloudOrderPipeline(order.id, { status: 'ready', pipelineStep: 5 });
      }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro inesperado no pipeline.';
        patchLocal({ status: 'error', errorMessage: msg, pipelineStatusMessage: undefined });
        if (isCloud) {
          await updateCloudOrderPipeline(order.id, {
            status: 'error',
            pipelineStep: 1,
            errorMessage: msg,
          });
        }
      }
    },
    []
  );

  const verifyOrderPaymentStatus = useCallback(
    async (
      orderId: string,
      accessToken: string,
      paymentReturnState?: 'success' | 'pending' | 'failure' | null
    ) => {
      if (!orderId || checkingPaymentRef.current.has(orderId)) return;
      checkingPaymentRef.current.add(orderId);
      setCheckingPaymentOrderId(orderId);

      try {
        const adminToken = await getSupabaseSessionAccessToken();
        const headers: Record<string, string> = adminToken
          ? { Authorization: `Bearer ${adminToken}` }
          : {};

        const query = `orderId=${encodeURIComponent(orderId)}&token=${encodeURIComponent(accessToken || '')}`;
        const res = await fetch(`/api/payments/status?${query}`, {
          method: 'GET',
          headers,
          cache: 'no-store',
        });
        const data = await parseApiJsonResponse<PaymentStatusApiResponse>(
          res,
          'Não foi possível verificar o status do pagamento.'
        );

        const serverOrderStatus = String(data.status || '')
          .trim()
          .toLowerCase();
        const isServerCancelled = serverOrderStatus === 'cancelado';
        const nextPaymentStatus: PaymentStatus = isServerCancelled
          ? 'cancelled'
          : normalizeClientPaymentStatus(data.paymentStatus);
        const isNegativeStatus =
          isServerCancelled ||
          nextPaymentStatus === 'cancelled' ||
          nextPaymentStatus === 'rejected' ||
          nextPaymentStatus === 'refunded';
        const existing = ordersRef.current.find((o) => o.id === orderId);

        let mergedOrder: Order;
        if (existing) {
          mergedOrder = {
            ...existing,
            accessToken: accessToken || existing.accessToken,
            paymentStatus: nextPaymentStatus,
            status: isNegativeStatus ? 'cancelled' : existing.status,
            paymentMethod:
              data.paymentMethod === 'card'
                ? 'card'
                : data.paymentMethod === 'pix'
                  ? 'pix'
                  : existing.paymentMethod,
            totalAmount:
              typeof data.totalPrice === 'number' && data.totalPrice > 0
                ? data.totalPrice
                : existing.totalAmount,
            paidAt: data.paidAt ?? existing.paidAt,
            generationAttempts:
              typeof data.generationAttempts === 'number'
                ? data.generationAttempts
                : existing.generationAttempts,
            maxGenerationAttempts:
              typeof data.maxGenerationAttempts === 'number'
                ? data.maxGenerationAttempts
                : existing.maxGenerationAttempts,
            paymentReturnState: paymentReturnState ?? existing.paymentReturnState,
            errorMessage:
              nextPaymentStatus === 'approved' || isNegativeStatus
                ? undefined
                : existing.errorMessage,
          };
          setUserOrders((prev) =>
            prev.map((o) => (o.id === orderId ? mergedOrder : o))
          );
        } else {
          mergedOrder = buildOrderFromStatusResponse(
            orderId,
            accessToken,
            { ...data, paymentStatus: nextPaymentStatus },
            paymentReturnState
          );
          if (isNegativeStatus) {
            mergedOrder.status = 'cancelled';
          }
          setUserOrders((prev) => [mergedOrder, ...prev.filter((o) => o.id !== orderId)]);
          setActiveOrderId(orderId);
        }

        const alreadyRunningOrDone =
          mergedOrder.status === 'analyzing' ||
          mergedOrder.status === 'generating' ||
          mergedOrder.status === 'cleaning' ||
          mergedOrder.status === 'packaging' ||
          mergedOrder.status === 'ready';

        if (
          nextPaymentStatus === 'approved' &&
          !isNegativeStatus &&
          !alreadyRunningOrDone &&
          !startedPipelineOrderIdsRef.current.has(orderId)
        ) {
          startedPipelineOrderIdsRef.current.add(orderId);
          void runAiGenerationPipeline(
            mergedOrder,
            orderPhotosRef.current.get(orderId) || [],
            !mergedOrder.isLocalDemo
          );
        }
      } catch (err) {
        console.warn('Payment status verification warning:', err);
      } finally {
        checkingPaymentRef.current.delete(orderId);
        setCheckingPaymentOrderId((curr) => (curr === orderId ? null : curr));
      }
    },
    [runAiGenerationPipeline]
  );

  const handleCheckPaymentStatus = useCallback(
    async (order: Order) => {
      await verifyOrderPaymentStatus(order.id, order.accessToken || '', order.paymentReturnState);
    },
    [verifyOrderPaymentStatus]
  );

  const handleCancelOrder = useCallback(async (order: Order) => {
    setCancellingOrderId(order.id);
    setCancelOrderError(null);
    try {
      const adminToken = await getSupabaseSessionAccessToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(adminToken ? { Authorization: `Bearer ${adminToken}` } : {}),
      };
      const res = await fetch('/api/payments/cancel', {
        method: 'POST',
        headers,
        cache: 'no-store',
        body: JSON.stringify({
          orderId: order.id,
          accessToken: order.accessToken || '',
        }),
      });
      await parseApiJsonResponse<{ ok?: boolean; error?: string }>(
        res,
        'Não foi possível cancelar o pedido.'
      );
      setUserOrders((prev) =>
        prev.map((o) =>
          o.id === order.id
            ? {
                ...o,
                paymentStatus: 'cancelled',
                status: 'cancelled',
                errorMessage: undefined,
              }
            : o
        )
      );
    } catch (err) {
      setCancelOrderError(
        err instanceof Error ? err.message : 'Não foi possível cancelar o pedido.'
      );
    } finally {
      setCancellingOrderId((curr) => (curr === order.id ? null : curr));
    }
  }, []);

  const handleRemoveOrderAndStartNew = useCallback((orderId: string) => {
    setCancelOrderError(null);
    orderPhotosRef.current.delete(orderId);
    startedPipelineOrderIdsRef.current.delete(orderId);
    setUserOrders((prev) => {
      const remaining = prev.filter((o) => o.id !== orderId);
      setActiveOrderId(remaining[0]?.id || null);
      return remaining;
    });
    setView('configurator');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // Restore ?orderId=...&token=...&payment_return=... when returning from Mercado Pago Checkout Pro
  useEffect(() => {
    if (isSecretRoute) return;
    const params = new URLSearchParams(window.location.search);
    const returnedOrderId = (params.get('orderId') || '').trim();
    const returnedToken = (params.get('token') || '').trim();
    const rawReturn = (params.get('payment_return') || '').trim().toLowerCase();
    const paymentReturnState: 'success' | 'pending' | 'failure' | undefined =
      rawReturn === 'success' || rawReturn === 'pending' || rawReturn === 'failure'
        ? rawReturn
        : undefined;

    if (!returnedOrderId || !returnedToken) return;

    setActiveOrderId(returnedOrderId);
    setView('orders');
    if (paymentReturnState) {
      setUserOrders((prev) =>
        prev.map((o) =>
          o.id === returnedOrderId
            ? { ...o, accessToken: returnedToken, paymentReturnState }
            : o
        )
      );
    }

    // Clean sensitive token from browser address bar after restoring
    window.history.replaceState({}, '', window.location.pathname || '/');
    void verifyOrderPaymentStatus(returnedOrderId, returnedToken, paymentReturnState);
  }, [isSecretRoute, verifyOrderPaymentStatus]);

  const handleSubmitOrder = async (submission: CheckoutSubmission) => {
    setCheckoutError(null);

    if (storeConfig.acceptingOrders === false) {
      setCheckoutError('Novos pedidos estão temporariamente pausados no momento.');
      return;
    }

    setIsSubmitting(true);
    try {
      // 1. Upload pet photos to private Supabase bucket "pet-photos" (NEVER insert orders from browser)
      const uploadRes = await uploadPetPhotosToSupabase(
        submission.photos.map((p) => ({ dataUrl: p.dataUrl, mimeType: p.mimeType }))
      );

      if (!uploadRes.ok) {
        setCheckoutError(
          uploadRes.error || 'Não foi possível enviar as fotos do pet. Tente novamente.'
        );
        return;
      }

      // 2. Create real order & Mercado Pago Pix / Checkout Pro on server (authoritative price from store_settings)
      const createRes = await fetch('/api/payments/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: submission.customerName,
          customerEmail: submission.customerEmail,
          customerWhatsapp: submission.customerWhatsapp,
          packageType: submission.packageType,
          pets: submission.pets,
          photoPaths: uploadRes.photoPaths,
          paymentMethod: submission.paymentMethod,
        }),
      });

      const createBody = await parseApiJsonResponse<{
        orderId?: string;
        accessToken?: string;
        totalPrice?: number;
        pix?: PixPaymentInfo;
        checkoutUrl?: string;
        error?: string;
      }>(createRes, 'Não foi possível iniciar o pagamento no Mercado Pago.');

      if (!createBody.orderId || !createBody.accessToken) {
        setCheckoutError(
          createBody.error || 'Resposta incompleta do servidor ao iniciar o pagamento.'
        );
        return;
      }

      const orderId = createBody.orderId;
      const authoritativeTotal = Number(
        createBody.totalPrice ??
          calculateOrderPricing({
            packageType: submission.packageType,
            selectedToyIds: [],
            paymentMethod: submission.paymentMethod,
            coupon: null,
            config: storeConfig,
          }).basePrice
      );
      const isCloud = Boolean(user && user.emailVerified);

      const newOrder: Order = {
        id: orderId,
        orderNumber: generateOrderNumber(),
        accessToken: createBody.accessToken,
        userId: user?.uid || 'guest_session',
        customerName: submission.customerName,
        customerEmail: submission.customerEmail,
        packageType: submission.packageType,
        pets: submission.pets,
        toys: submission.toys,
        paymentMethod: submission.paymentMethod,
        paymentStatus: 'pending',
        paymentId: createBody.pix?.paymentId,
        paidAt: null,
        pix: createBody.pix,
        checkoutUrl: createBody.checkoutUrl,
        generationAttempts: 0,
        maxGenerationAttempts: 3,
        status: 'queued',
        pipelineStep: 0,
        subtotal: authoritativeTotal,
        discountAmount: 0,
        pixDiscountAmount: 0,
        totalAmount: authoritativeTotal,
        palette: DEFAULT_PALETTES[submission.pets[0].animalType],
        secondaryPalette: submission.packageType === 'duo' ? SECONDARY_DUO_PALETTE : undefined,
        createdAtIso: new Date().toISOString(),
        isLocalDemo: !isCloud,
        photoUrls: submission.photos.map((p) => ({ name: p.name, url: p.dataUrl })),
      };

      // Cache base64 photos in memory so pipeline starts instantaneously once Pix is confirmed
      orderPhotosRef.current.set(
        orderId,
        submission.photos.map((p) => ({ mimeType: p.mimeType, base64: p.base64 }))
      );

      if (isCloud) {
        try {
          await createCloudOrder(newOrder, null);
        } catch (err) {
          console.warn('Optional secondary order sync skipped:', err);
        }
      }

      // IMPORTANT: NEVER run AI generation pipeline before Mercado Pago confirms payment!
      setUserOrders((prev) => [newOrder, ...prev.filter((o) => o.id !== orderId)]);
      setActiveOrderId(orderId);
      setView('orders');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setCheckoutError(
        err instanceof Error
          ? err.message
          : 'Não foi possível criar seu pedido. Tente novamente.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRetryOrder = async (order: Order) => {
    const adminToken = await getSupabaseSessionAccessToken();
    const isApproved = order.paymentStatus === 'approved' || order.paymentStatus === 'paid';
    if (!adminToken && !isApproved) {
      await verifyOrderPaymentStatus(order.id, order.accessToken || '', order.paymentReturnState);
      return;
    }
    startedPipelineOrderIdsRef.current.add(order.id);
    await runAiGenerationPipeline(order, [], !order.isLocalDemo);
  };

  const navigate = (next: PublicView) => {
    setCheckoutError(null);
    setView(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Exclusive hidden admin route (/mostardafofinho or #/mostardafofinho)
  if (isSecretRoute) {
    return (
      <HiddenAdminGate
        storeConfig={storeConfig}
        onSyncStoreSettings={handleSyncQuickSettings}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F8F9FA] text-[#111318]">
      {/* Slim Dismissible Promotional Banner */}
      {storeConfig.announcementEnabled &&
        storeConfig.announcementText.trim().length > 0 &&
        !bannerDismissed && (
          <div className="bg-[#111318] text-white text-xs px-4 py-2 flex items-center justify-center gap-4">
            <p className="truncate">{storeConfig.announcementText}</p>
            <button
              type="button"
              onClick={() => setBannerDismissed(true)}
              aria-label="Fechar aviso promocional"
              className="text-white/70 hover:text-white whitespace-nowrap shrink-0"
            >
              Fechar
            </button>
          </div>
        )}

      {/* Public 3-Zone Top Bar — strictly no links to admin or login */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-[#E4E6EB]">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => navigate('home')}
            className="font-display text-lg font-bold tracking-tight text-[#111318] whitespace-nowrap shrink-0 bg-transparent border-0 p-0 cursor-pointer"
          >
            {storeConfig.brandName}
          </button>

          <nav
            aria-label="Navegação principal"
            className="flex items-center gap-5 sm:gap-7 text-sm font-medium overflow-x-auto"
          >
            <button
              type="button"
              onClick={() => navigate('home')}
              className={`whitespace-nowrap shrink-0 py-1 transition-colors ${
                view === 'home'
                  ? 'text-[#111318] border-b-2 border-[#111318]'
                  : 'text-[#525866] hover:text-[#111318]'
              }`}
            >
              Início
            </button>
            <button
              type="button"
              onClick={() => navigate('configurator')}
              className={`whitespace-nowrap shrink-0 py-1 transition-colors ${
                view === 'configurator'
                  ? 'text-[#111318] border-b-2 border-[#111318]'
                  : 'text-[#525866] hover:text-[#111318]'
              }`}
            >
              Criar Pet
            </button>
            <button
              type="button"
              onClick={() => navigate('orders')}
              className={`whitespace-nowrap shrink-0 py-1 transition-colors ${
                view === 'orders'
                  ? 'text-[#111318] border-b-2 border-[#111318]'
                  : 'text-[#525866] hover:text-[#111318]'
              }`}
            >
              Meus Pedidos{userOrders.length > 0 ? ` (${userOrders.length})` : ''}
            </button>
          </nav>

          <div className="hidden md:flex items-center shrink-0">
            <button
              type="button"
              onClick={() => navigate('configurator')}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Personalizar Agora
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 pb-28">
        {view === 'home' && (
          <StorefrontHero
            config={storeConfig}
            onStartConfigurator={() => navigate('configurator')}
          />
        )}

        {view === 'configurator' && (
          <PetConfigurator
            config={storeConfig}
            user={user}
            onSignIn={handleSignIn}
            onSubmitOrder={handleSubmitOrder}
            isSubmitting={isSubmitting}
            submitError={checkoutError}
            supabaseMissingEnv={!isSupabaseConfigured}
            supabaseConfigError={supabaseConfigError}
          />
        )}

        {view === 'orders' && (
          <OrdersTracker
            orders={userOrders}
            activeOrderId={activeOrderId}
            onSelectOrder={setActiveOrderId}
            onStartNewOrder={() => navigate('configurator')}
            onRetryOrder={handleRetryOrder}
            onCheckPaymentStatus={handleCheckPaymentStatus}
            checkingPaymentOrderId={checkingPaymentOrderId}
            onCancelOrder={handleCancelOrder}
            cancellingOrderId={cancellingOrderId}
            cancelOrderError={cancelOrderError}
            onRemoveOrderAndStartNew={handleRemoveOrderAndStartNew}
          />
        )}
      </main>

      {/* Quiet Editorial Footer — zero public admin links; discreet 5-click shortcut on logo */}
      <footer className="border-t border-[#E4E6EB] bg-white">
        <div className="max-w-7xl mx-auto px-6 py-8 pb-20 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[#525866]">
          <div>
            <p
              onClick={handleFooterBrandClick}
              className="font-semibold text-[#111318] select-none"
            >
              {storeConfig.brandName}
            </p>
            <p className="mt-1">{storeConfig.footerNote}</p>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <span>{storeConfig.supportEmail}</span>
            {storeConfig.supportWhatsapp && (
              <>
                <span aria-hidden="true">·</span>
                <span>{storeConfig.supportWhatsapp}</span>
              </>
            )}
          </div>
        </div>
      </footer>

      {/* Live Interactive Desktop Pet */}
      <LiveDesktopPet />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <PixelPetApp />
    </ErrorBoundary>
  );
}
