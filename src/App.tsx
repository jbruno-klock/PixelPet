import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { Sparkles, User as UserIcon } from 'lucide-react';
import { auth, signInWithGoogle } from './firebase';
import { ErrorBoundary } from './components/ErrorBoundary';
import { StorefrontHero } from './components/StorefrontHero';
import { PetConfigurator, type CheckoutSubmission } from './components/PetConfigurator';
import { OrdersTracker } from './components/OrdersTracker';
import { LiveDesktopPet } from './components/LiveDesktopPet';
import { HiddenAdminGate } from './components/admin/HiddenAdminGate';
import { PetPwaPage } from './pwa/PetPwaPage';
import { extractPwaTokenFromLocation } from './pwa/usePwaInstall';
import type { DemoPetId, QuickStartDraft } from './data/demoPets';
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
import {
  ANALYSIS_PHOTO_JPEG_QUALITY,
  ANALYSIS_PHOTO_MAX_DIMENSION,
  ANCHOR_JPEG_QUALITY,
  ANCHOR_MAX_WIDTH,
  PIPELINE_AUTO_RETRY_MAX,
  PIPELINE_FETCH_TIMEOUT_MS,
  PIPELINE_RETRY_DELAYS_MS,
  compressAnchorSheetToJpeg,
  compressPhotosForAnalysis,
  createEmptyOrderCheckpoint,
  fetchPipelineJsonWithAutoRetry,
  prioritizeNextCleanAnchorSheet,
  resolveOrderPetsForPipeline,
  resolveTemplateSheetAnchorForChaining,
  selectSafeAnchorFromCroppedSheet,
  splitPhotosForDuoPets,
  type CroppedSheetApiResponse,
  type GeneratedRawSheetAsset,
  type PetPipelineSheetCache,
  type PipelineOrderCheckpoint,
  type PipelinePhotoInput,
  type SafeAnchorCandidate,
} from './lib/pipelineClient';
import { loadOrderPreviewAnchors, saveOrderPreviewAnchors } from './lib/previewQuota';
import {
  fetchTemplateImageWithFallback,
  getClientArchetypeTemplateSheets,
  getClientLegacyLocomotionFallbackSpec,
  resolveClientDuoPairKey,
  resolveClientTemplateArchetype,
  type DuoPairKey,
  type TemplateArchetypeId,
} from './lib/templateLoader';
import { isSupabaseConfigured, supabaseConfigError } from './lib/supabaseClient';
import {
  fetchPublicStoreSettingsFromSupabase,
  getSupabaseSessionAccessToken,
  uploadPetPhotosToSupabase,
} from './lib/supabaseAdminService';
import {
  accessoriesConfigToCatalog,
  addonsConfigToToyCatalog,
} from './lib/storeCatalog';
import type {
  AnimalTypeId,
  CustomActionDef,
  GeneratedSpriteAsset,
  HiddenAdminQuickSettings,
  OrderApprovedPreviews,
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
  pwaToken?: string | null;
  generationAttempts?: number;
  maxGenerationAttempts?: number;
  orderSummary?: {
    customerName?: string;
    customerEmail?: string;
    planType?: string;
    selectedAddons?: string[];
    selectedAccessory?: string;
    addonsTotal?: number;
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
      approvedPreviews: undefined,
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

  const normalizedPets = resolveOrderPetsForPipeline(isDuo ? 'duo' : 'individual', pets);

  const totalPrice = Number(data.totalPrice ?? 0);
  const paymentStatus = normalizeClientPaymentStatus(data.paymentStatus);
  const shortCode = orderId.slice(-6).toUpperCase();
  const restoredAddons =
    Array.isArray(summary.selectedAddons) && summary.selectedAddons.length > 0
      ? summary.selectedAddons
      : ['ball'];
  const restoredAccessory =
    typeof summary.selectedAccessory === 'string' && summary.selectedAccessory.trim()
      ? summary.selectedAccessory.trim()
      : 'Nenhum';

  return {
    id: orderId,
    orderNumber: `PP-${shortCode}`,
    accessToken,
    userId: 'guest_session',
    customerName: summary.customerName || 'Cliente',
    customerEmail: summary.customerEmail || '',
    packageType: isDuo ? 'duo' : 'individual',
    pets: normalizedPets,
    toys: restoredAddons,
    selectedAddons: restoredAddons,
    selectedAccessory: restoredAccessory,
    addonsTotal: Number(summary.addonsTotal ?? 0),
    paymentMethod:
      data.paymentMethod === 'coupon_free'
        ? 'coupon_free'
        : data.paymentMethod === 'card'
          ? 'card'
          : 'pix',
    paymentStatus,
    paidAt: data.paidAt || null,
    pwaToken: data.pwaToken || null,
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
  const [pwaRouteToken, setPwaRouteToken] = useState<string | null>(() =>
    extractPwaTokenFromLocation(window.location.pathname, window.location.hash)
  );
  const [view, setView] = useState<PublicView>('home');
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [selectedDemoPetId, setSelectedDemoPetId] = useState<DemoPetId>('mostarda');
  const [quickStartDraft, setQuickStartDraft] = useState<QuickStartDraft | null>(null);

  const [storeConfig, setStoreConfig] = useState<StoreConfig>(DEFAULT_STORE_CONFIG);
  const [user, setUser] = useState<User | null>(null);

  const [userOrders, setUserOrders] = useState<Order[]>(() => loadTrackedOrdersFromStorage());
  const [activeOrderId, setActiveOrderId] = useState<string | null>(
    () => loadTrackedOrdersFromStorage()[0]?.id || null
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [checkingPaymentOrderId, setCheckingPaymentOrderId] = useState<string | null>(null);
  const [generatingOrderId, setGeneratingOrderId] = useState<string | null>(null);
  const [cancellingOrderId, setCancellingOrderId] = useState<string | null>(null);
  const [cancelOrderError, setCancelOrderError] = useState<string | null>(null);

  // Discreet 5-click shortcut detector on the footer brand name (navigation only, still requires login)
  const footerShortcutRef = useRef(createRapidClickDetector(5, 2500));
  const orderPhotosRef = useRef<Map<string, Array<{ mimeType: string; base64: string }>>>(new Map());
  const orderPreviewAnchorsRef = useRef<Map<string, OrderApprovedPreviews>>(new Map());
  const pipelineCheckpointRef = useRef<Map<string, PipelineOrderCheckpoint>>(new Map());
  const ordersRef = useRef<Order[]>(userOrders);
  const startedPipelineOrderIdsRef = useRef<Set<string>>(new Set());
  const checkingPaymentRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    ordersRef.current = userOrders;
    saveTrackedOrdersToStorage(userOrders);
  }, [userOrders]);

  // Sync hidden admin & dedicated /pwa/:token routes with browser navigation
  useEffect(() => {
    const syncRoute = () => {
      setIsSecretRoute(isSecretAdminRoute(window.location.pathname, window.location.hash));
      setPwaRouteToken(extractPwaTokenFromLocation(window.location.pathname, window.location.hash));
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
    if (isSecretRoute || pwaRouteToken) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      setView('configurator');
    }
  }, [isSecretRoute, pwaRouteToken]);

  // Load store config + public row id = 1 from Supabase "store_settings"
  useEffect(() => {
    if (pwaRouteToken) return;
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
              pixDiscountPercent:
                supaRes.data.pixDiscountPercent ?? cfg.pricing.pixDiscountPercent,
            },
            toys: supaRes.data.addonsConfig
              ? addonsConfigToToyCatalog(supaRes.data.addonsConfig)
              : cfg.toys,
            accessories: supaRes.data.accessoriesConfig
              ? accessoriesConfigToCatalog(supaRes.data.accessoriesConfig)
              : cfg.accessories,
          });
        } else {
          setStoreConfig(cfg);
        }
      }
    );
    return () => {
      active = false;
    };
  }, [pwaRouteToken]);

  // Public customer auth listener (optional customer order history)
  useEffect(() => {
    if (pwaRouteToken) return;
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
  }, [pwaRouteToken]);

  const handleSyncQuickSettings = useCallback((settings: HiddenAdminQuickSettings) => {
    setStoreConfig((prev) => ({
      ...prev,
      acceptingOrders: settings.acceptingOrders,
      pricing: {
        ...prev.pricing,
        individualPrice: settings.priceOnePet,
        duoPrice: settings.priceTwoPets,
        pixDiscountPercent:
          settings.pixDiscountPercent ?? prev.pricing.pixDiscountPercent,
      },
      ...(settings.addonsConfig
        ? { toys: addonsConfigToToyCatalog(settings.addonsConfig) }
        : {}),
      ...(settings.accessoriesConfig
        ? { accessories: accessoriesConfigToCatalog(settings.accessoriesConfig) }
        : {}),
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

      const safeUpdateCloudPipeline = async (
        payload: Parameters<typeof updateCloudOrderPipeline>[1]
      ) => {
        if (!isCloud) return;
        try {
          await Promise.race([
            updateCloudOrderPipeline(order.id, payload),
            new Promise<void>((resolve) => {
              setTimeout(resolve, 6000);
            }),
          ]);
        } catch (cloudErr) {
          console.warn('Optional cloud pipeline status sync skipped:', cloudErr);
        }
      };

      const formatRetryStatusMessage = (
        stageLabel: string,
        attempt: number,
        maxRetries: number,
        statusCode: number,
        delayMs: number
      ): string => {
        const waitSec = Math.max(1, Math.round(delayMs / 1000));
        const reason =
          statusCode === 504
            ? 'HTTP 504 / timeout'
            : statusCode > 0
              ? `HTTP ${statusCode}`
              : 'falha de rede';
        return `Servidor de IA ocupado (${reason}) em ${stageLabel}. Nova tentativa ${attempt}/${maxRetries} em ${waitSec}s...`;
      };

      let currentStage = 'Validação inicial do pedido';
      let completedSuccessfully = false;
      setGeneratingOrderId(order.id);

      try {
        const adminToken = await getSupabaseSessionAccessToken();
        const isApproved = order.paymentStatus === 'approved' || order.paymentStatus === 'paid';
        if (!adminToken && !isApproved) {
          patchLocal({
            errorMessage:
              'Pagamento ainda não confirmado. Conclua o pagamento antes de gerar o seu PixelPet.',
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

        currentStage = 'Preparando fotos do pedido';
        const rawPhotos =
          photos.length > 0 ? photos : orderPhotosRef.current.get(order.id) || [];
        const resolvedPets = resolveOrderPetsForPipeline(order.packageType, order.pets);
        const isDuoOrder = order.packageType === 'duo' && resolvedPets.length >= 2;
        if (
          isDuoOrder &&
          (order.pets.length !== resolvedPets.length ||
            order.pets[0]?.name !== resolvedPets[0]?.name ||
            order.pets[1]?.name !== resolvedPets[1]?.name)
        ) {
          patchLocal({ pets: resolvedPets });
        }

        // Comprimir todas as fotos via HTML5 Canvas (máx. 768px no maior lado, JPEG 0.80)
        // antes da análise multimodal e geração das folhas para evitar HTTP 503 (especialmente na Dupla)
        const effectivePhotos: PipelinePhotoInput[] =
          rawPhotos.length > 0
            ? await compressPhotosForAnalysis(
                rawPhotos,
                ANALYSIS_PHOTO_MAX_DIMENSION,
                ANALYSIS_PHOTO_JPEG_QUALITY
              )
            : [];
        if (effectivePhotos.length > 0) {
          orderPhotosRef.current.set(order.id, effectivePhotos);
        }

        const { pet1Photos, pet2Photos } = splitPhotosForDuoPets(
          effectivePhotos,
          resolvedPets[0]?.photoCount,
          resolvedPets[1]?.photoCount,
          isDuoOrder
        );

      type GenerateSheetApiResponse = {
        sheet: SpriteSheetKind;
        model?: string;
        expectedCount?: number;
        rawSheetBase64?: string;
        rawSheetMimeType?: string;
        error?: string;
      };

      const sheetMetaLabel = (sheet: SpriteSheetKind): string => {
        if (sheet === 'primary') return 'Folha 1 — Base & Caminhada (Âncora)';
        if (sheet === 'walk') return 'Folha Caminhada 2x2 — walk1..walk4';
        if (sheet === 'gallop') return 'Folha Galope 2x2 — Corrida (run1..run4)';
        if (sheet === 'secondary') return 'Folha 2 — Física, Sono & Queda';
        if (sheet === 'base_core_a') return 'Molde Base A — 3x3 (idle, happy, sleep, stretch1)';
        if (sheet === 'base_core_b') return 'Molde Base B — 3x2 (stretch2, crouch, jump, grab, fall)';
        if (sheet === 'base_tap') return 'Molde Interação Tela — 2x2 (tap1..tap4)';
        if (sheet === 'base_walk_a') return 'Molde Caminhada A — 2x2 (walk1..walk4)';
        if (sheet === 'base_walk_b') return 'Molde Caminhada B — 2x2 (walk5..walk8)';
        if (sheet === 'base_walk') return 'Molde Caminhada — reskin fiel';
        if (sheet === 'base_run_a') return 'Molde Corrida A — 2x2 (run1..run4)';
        if (sheet === 'base_run_b') return 'Molde Corrida B — 2x2 (run5..run8)';
        if (sheet === 'base_run') return 'Molde Corrida — reskin fiel';
        if (sheet === 'personality') return 'Molde Personalidade — 2x2';
        if (sheet === 'tumble') return 'Molde Dupla Tumble — 2x2 (tumble1..tumble4)';
        return 'Folha 3 — Ações, Personalidade & Interação';
      };

      const sheetNumberLabel = (sheet: SpriteSheetKind): string => {
        if (sheet === 'primary') return 'Folha 1';
        if (sheet === 'walk') return 'Folha Caminhada 2x2';
        if (sheet === 'gallop') return 'Folha Galope 2x2';
        if (sheet === 'secondary') return 'Folha 2';
        if (sheet === 'base_core_a') return 'Molde Base A (3x3)';
        if (sheet === 'base_core_b') return 'Molde Base B (3x2)';
        if (sheet === 'base_tap') return 'Molde Interação (2x2)';
        if (sheet === 'base_walk_a') return 'Molde Caminhada A (2x2)';
        if (sheet === 'base_walk_b') return 'Molde Caminhada B (2x2)';
        if (sheet === 'base_walk') return 'Molde Caminhada';
        if (sheet === 'base_run_a') return 'Molde Corrida A (2x2)';
        if (sheet === 'base_run_b') return 'Molde Corrida B (2x2)';
        if (sheet === 'base_run') return 'Molde Corrida';
        if (sheet === 'personality') return 'Molde Personalidade (2x2)';
        if (sheet === 'tumble') return 'Molde Dupla Tumble (2x2)';
        return 'Folha 3';
      };

      // Reuse partial checkpoint if resuming after an error so completed analysis / earlier sheets are never redone
      let checkpoint =
        order.status === 'error' ? pipelineCheckpointRef.current.get(order.id) : undefined;
      if (!checkpoint) {
        checkpoint = createEmptyOrderCheckpoint();
        pipelineCheckpointRef.current.set(order.id, checkpoint);
      }

      const buildPreviewFromCrop = (
        sheet: SpriteSheetKind,
        model: string | undefined,
        cropRes: CroppedSheetApiResponse
      ): RawSpriteSheetPreview | null => {
        if (!cropRes.rawSheetDataUrl) return null;
        return {
          sheet,
          label: sheetMetaLabel(sheet),
          dataUrl: cropRes.rawSheetDataUrl,
          model,
          detectedIslands: cropRes.metrics?.detectedIslands,
          expectedCount: cropRes.expectedCount,
          detectedBgHex: cropRes.metrics?.detectedBgHex,
        };
      };

      const ORDERED_PET_SHEETS: readonly SpriteSheetKind[] = [
        'base_core_a',
        'base_core_b',
        'base_tap',
        'base_walk_a',
        'base_walk_b',
        'base_walk',
        'base_run_a',
        'base_run_b',
        'base_run',
        'personality',
        'primary',
        'walk',
        'gallop',
        'secondary',
        'tertiary',
      ];

      const collectOrderedSprites = (cache: PetPipelineSheetCache): GeneratedSpriteAsset[] => {
        const merged: GeneratedSpriteAsset[] = [];
        for (const s of ORDERED_PET_SHEETS) {
          const list = cache.croppedSprites[s];
          if (list && list.length > 0) merged.push(...list);
        }
        return merged;
      };

      const collectOrderedPreviews = (cache: PetPipelineSheetCache): RawSpriteSheetPreview[] =>
        ORDERED_PET_SHEETS.map((s) => cache.rawPreviews[s]).filter(
          (item): item is RawSpriteSheetPreview => Boolean(item)
        );

      const generateSingleSheet = async (params: {
        sheet: SpriteSheetKind;
        pet: PetConfigInput;
        petLabel: string;
        petPhotos: PipelinePhotoInput[];
        characterSheet: string;
        palette: PetPalette;
        visualTraits: string[];
        customActions?: CustomActionDef[];
        speciesProfile?: SpeciesProfile;
        anchorBase64?: string;
        anchorMimeType?: string;
        standingAnchorBase64?: string;
        standingAnchorMimeType?: string;
        previewAnchorBase64?: string;
        previewAnchorMimeType?: string;
        templateBase64?: string;
        templateMimeType?: 'image/png' | 'image/jpeg';
        templateArchetype?: TemplateArchetypeId;
        duoPairKey?: DuoPairKey;
        templateCols?: number;
        templateRows?: number;
        templatePoses?: string[];
        anchorPoseLabel?: string;
        recolorRetryPoses?: string[];
        fullSheetRecolorRetry?: boolean;
        brightnessMismatchRetry?: boolean;
        cloneRetry?: boolean;
        forceRegenerate?: boolean;
        skipCacheWrite?: boolean;
        sheetCache: PetPipelineSheetCache;
      }): Promise<GeneratedRawSheetAsset> => {
        if (!params.forceRegenerate) {
          const cached = params.sheetCache.rawSheets[params.sheet];
          if (cached?.rawSheetBase64) {
            return cached;
          }
        }

        const response = await fetchPipelineJsonWithAutoRetry<GenerateSheetApiResponse>({
          url: '/api/pipeline/generate-sheet',
          headers: authHeaders,
          body: {
            ...orderAuthPayload,
            sheet: params.sheet,
            pet: params.pet,
            selectedAccessory: order.selectedAccessory || 'Nenhum',
            characterSheet: params.characterSheet,
            palette: params.palette,
            visualTraits: params.visualTraits,
            ...(params.sheet === 'tertiary' && params.customActions
              ? { customActions: params.customActions }
              : {}),
            speciesProfile: params.speciesProfile,
            photos: params.sheet === 'primary' ? params.petPhotos : params.petPhotos.slice(0, 1),
            ...(params.anchorBase64
              ? {
                  anchorSheetBase64: params.anchorBase64,
                  anchorSheetMimeType: params.anchorMimeType || 'image/jpeg',
                }
              : {}),
            ...(params.standingAnchorBase64
              ? {
                  standingAnchorBase64: params.standingAnchorBase64,
                  standingAnchorMimeType: params.standingAnchorMimeType || 'image/png',
                }
              : {}),
            ...((params.sheet === 'primary' || params.sheet === 'base_core_a') &&
            params.previewAnchorBase64
              ? {
                  previewAnchorBase64: params.previewAnchorBase64,
                  previewAnchorMimeType: params.previewAnchorMimeType || 'image/png',
                }
              : {}),
            ...(params.templateBase64
              ? {
                  templateBase64: params.templateBase64,
                  templateMimeType: params.templateMimeType || 'image/png',
                  templateArchetype: params.templateArchetype,
                  duoPairKey: params.duoPairKey,
                  templateCols: params.templateCols,
                  templateRows: params.templateRows,
                  templatePoses: params.templatePoses,
                  ...(params.anchorPoseLabel ? { anchorPoseLabel: params.anchorPoseLabel } : {}),
                  ...(params.recolorRetryPoses && params.recolorRetryPoses.length > 0
                    ? { recolorRetryPoses: params.recolorRetryPoses }
                    : {}),
                  ...(params.fullSheetRecolorRetry ? { fullSheetRecolorRetry: true } : {}),
                  ...(params.brightnessMismatchRetry ? { brightnessMismatchRetry: true } : {}),
                  ...(params.cloneRetry ? { cloneRetry: true } : {}),
                }
              : {}),
          },
          fallbackError: `Falha ao gerar ${sheetNumberLabel(params.sheet)} de ${params.petLabel}.`,
          stageLabel: `Geração da folha ${params.sheet}`,
          timeoutMs: PIPELINE_FETCH_TIMEOUT_MS,
          maxAutoRetries: PIPELINE_AUTO_RETRY_MAX,
          retryDelaysMs: PIPELINE_RETRY_DELAYS_MS,
          onRetry: (attempt, statusCode, delayMs, maxRetries) => {
            patchLocal({
              pipelineStatusMessage: formatRetryStatusMessage(
                `${sheetNumberLabel(params.sheet)} (${params.sheet})`,
                attempt,
                maxRetries,
                statusCode,
                delayMs
              ),
            });
          },
        });

        if (!response.rawSheetBase64) {
          throw new Error(
            response.error ||
              `${sheetNumberLabel(params.sheet)} de ${params.petLabel} não retornou a imagem gerada.`
          );
        }

        const asset: GeneratedRawSheetAsset = {
          sheet: params.sheet,
          model: response.model,
          expectedCount: response.expectedCount,
          rawSheetBase64: response.rawSheetBase64,
          rawSheetMimeType: response.rawSheetMimeType || 'image/png',
        };
        if (!params.skipCacheWrite) {
          params.sheetCache.rawSheets[params.sheet] = asset;
        }
        return asset;
      };

      const cropSingleSheet = async (params: {
        sheet: SpriteSheetKind;
        petIndex: 1 | 2;
        pet: PetConfigInput;
        petLabel: string;
        palette?: PetPalette;
        characterSheet?: string;
        visualTraits?: string[];
        speciesProfile?: SpeciesProfile;
        customActions?: CustomActionDef[];
        rawAsset: GeneratedRawSheetAsset;
        referenceColorStats?: PetPipelineSheetCache['primaryColorStats'];
        referenceTorsoLuminance?: number;
        templateArchetype?: TemplateArchetypeId;
        duoPairKey?: DuoPairKey;
        templateCols?: number;
        templateRows?: number;
        templatePoses?: string[];
        anchorSaturation?: number;
        forceRecrop?: boolean;
        skipCacheWrite?: boolean;
        onColorValidation?: (info: {
          anchorSaturation?: number;
          mannequinRecolorFailed: boolean;
          sheetAverageFailed: boolean;
          idle1PassedMannequinCheck: boolean;
          validAnchorPoseName: string | null;
          sheetMeanTorsoLuminance?: number;
          torsoLuminanceByPose?: Record<string, number>;
          grayMannequinPoses: string[];
          halfCycleBrightnessMismatch: boolean;
          halfCycleLuminanceDelta?: number;
          clonedLocomotionDetected: boolean;
          locomotionSimilarity?: number;
          clippedPoses: string[];
          colorStats?: CroppedSheetApiResponse['colorStats'];
          rawPreview?: RawSpriteSheetPreview;
        }) => void;
        isFinalSheet?: boolean;
        sheetCache: PetPipelineSheetCache;
      }): Promise<GeneratedSpriteAsset[]> => {
        if (!params.forceRecrop) {
          const cachedSprites = params.sheetCache.croppedSprites[params.sheet];
          if (cachedSprites && cachedSprites.length > 0) {
            return cachedSprites;
          }
        }

        const isAnchorOrigin = params.sheet === 'primary' || params.sheet === 'base_core_a';
        const dominantColors = params.palette
          ? [params.palette.primary, params.palette.secondary, params.palette.accent].filter(
              (c): c is string => typeof c === 'string' && c.trim().length > 0
            )
          : undefined;
        const cropRes = await fetchPipelineJsonWithAutoRetry<CroppedSheetApiResponse>({
          url: '/api/pipeline/crop',
          headers: authHeaders,
          body: {
            ...orderAuthPayload,
            sheet: params.sheet,
            planType: isDuoOrder ? '2_pets' : '1_pet',
            petIndex: params.petIndex,
            isFinalSheet: Boolean(params.isFinalSheet),
            pet: params.pet,
            palette: params.palette,
            ...(params.characterSheet ? { characterSheet: params.characterSheet } : {}),
            ...(params.visualTraits && params.visualTraits.length > 0
              ? { visualTraits: params.visualTraits }
              : {}),
            ...(dominantColors && dominantColors.length > 0 ? { dominantColors } : {}),
            speciesProfile: params.speciesProfile,
            customActions: params.sheet === 'tertiary' ? params.customActions : undefined,
            imageBase64: params.rawAsset.rawSheetBase64,
            referenceColorStats: !isAnchorOrigin ? params.referenceColorStats : undefined,
            ...(typeof params.referenceTorsoLuminance === 'number' &&
            Number.isFinite(params.referenceTorsoLuminance)
              ? { referenceTorsoLuminance: params.referenceTorsoLuminance }
              : {}),
            ...(params.templateArchetype
              ? {
                  templateArchetype: params.templateArchetype,
                  duoPairKey: params.duoPairKey,
                  templateCols: params.templateCols,
                  templateRows: params.templateRows,
                  templatePoses: params.templatePoses,
                }
              : {}),
            ...(typeof params.anchorSaturation === 'number'
              ? { anchorSaturation: params.anchorSaturation }
              : {}),
          },
          fallbackError: `Falha ao recortar ${sheetNumberLabel(params.sheet)} de ${params.petLabel}.`,
          stageLabel: `Recorte da folha ${params.sheet}`,
          timeoutMs: PIPELINE_FETCH_TIMEOUT_MS,
          maxAutoRetries: PIPELINE_AUTO_RETRY_MAX,
          retryDelaysMs: PIPELINE_RETRY_DELAYS_MS,
          onRetry: (attempt, statusCode, delayMs, maxRetries) => {
            patchLocal({
              pipelineStatusMessage: formatRetryStatusMessage(
                `recorte de ${sheetNumberLabel(params.sheet)} (${params.sheet})`,
                attempt,
                maxRetries,
                statusCode,
                delayMs
              ),
            });
          },
        });

        if (!cropRes.sprites || cropRes.sprites.length === 0) {
          throw new Error(
            cropRes.error ||
              `O recorte por detecção de ilhas de ${sheetNumberLabel(params.sheet)} não retornou quadros válidos.`
          );
        }

        if (cropRes.pwaToken) {
          patchLocal({ pwaToken: cropRes.pwaToken });
        }

        const preview = buildPreviewFromCrop(params.sheet, params.rawAsset.model, cropRes);
        const anchorSheetIsUnpainted =
          isAnchorOrigin &&
          Boolean(cropRes.mannequinRecolorFailed) &&
          (cropRes.sheetAverageFailed || cropRes.validAnchorPoseName === null);

        if (!params.skipCacheWrite) {
          params.sheetCache.croppedSprites[params.sheet] = cropRes.sprites;
          if (isAnchorOrigin) {
            if (cropRes.metrics) {
              params.sheetCache.primaryMetrics = cropRes.metrics;
            }
            if (!anchorSheetIsUnpainted) {
              if (cropRes.colorStats) {
                params.sheetCache.primaryColorStats = cropRes.colorStats;
              }
              if (typeof cropRes.anchorSaturation === 'number') {
                params.sheetCache.anchorSaturation = cropRes.anchorSaturation;
              }
              if (cropRes.neutralAnchorBase64) {
                const neutralMime = cropRes.neutralAnchorMimeType || 'image/jpeg';
                params.sheetCache.compressedAnchor = {
                  base64: cropRes.neutralAnchorBase64,
                  mimeType: neutralMime,
                  dataUrl: `data:${neutralMime};base64,${cropRes.neutralAnchorBase64}`,
                  width: cropRes.neutralAnchorWidth || ANCHOR_MAX_WIDTH,
                  height: cropRes.neutralAnchorHeight || 0,
                };
              }
            }
          }
          if (preview) {
            params.sheetCache.rawPreviews[params.sheet] = preview;
          }
        }

        params.onColorValidation?.({
          anchorSaturation: cropRes.anchorSaturation,
          mannequinRecolorFailed: Boolean(cropRes.mannequinRecolorFailed),
          sheetAverageFailed: Boolean(cropRes.sheetAverageFailed),
          idle1PassedMannequinCheck: cropRes.idle1PassedMannequinCheck !== false,
          validAnchorPoseName:
            cropRes.validAnchorPoseName === undefined ? null : cropRes.validAnchorPoseName,
          sheetMeanTorsoLuminance: cropRes.sheetMeanTorsoLuminance,
          torsoLuminanceByPose: cropRes.torsoLuminanceByPose,
          grayMannequinPoses: Array.isArray(cropRes.grayMannequinPoses)
            ? cropRes.grayMannequinPoses
            : [],
          halfCycleBrightnessMismatch: Boolean(cropRes.halfCycleBrightnessMismatch),
          halfCycleLuminanceDelta: cropRes.halfCycleLuminanceDelta,
          clonedLocomotionDetected: Boolean(cropRes.clonedLocomotionDetected),
          locomotionSimilarity: cropRes.locomotionSimilarity,
          clippedPoses: Array.isArray(cropRes.clippedPoses) ? cropRes.clippedPoses : [],
          colorStats: cropRes.colorStats,
          rawPreview: preview || undefined,
        });

        return cropRes.sprites;
      };

      const runPetGenerationAndCrop = async (params: {
        petIndex: 1 | 2;
        pet: PetConfigInput;
        petPhotos: PipelinePhotoInput[];
        characterSheet: string;
        palette: PetPalette;
        visualTraits: string[];
        customActions: CustomActionDef[];
        speciesProfile?: SpeciesProfile;
        sheetCache: PetPipelineSheetCache;
        isLastPetInOrder: boolean;
      }) => {
        const petLabel = isDuoOrder
          ? `${params.pet.name} (Pet ${params.petIndex}/2)`
          : params.pet.name;

        const stepForPhase = (phase: 'sheet1' | 'crop1' | 'sheet2' | 'sheet3' | 'crop23'): number => {
          if (!isDuoOrder) {
            if (phase === 'sheet1' || phase === 'crop1') return 2;
            if (phase === 'sheet2') return 3;
            return 4;
          }
          // Pacote Dupla: distribui o progresso etapa por etapa entre Pet 1 (steps 1.5..3.0) e Pet 2 (steps 3.3..4.7)
          if (params.petIndex === 1) {
            if (phase === 'sheet1') return 1.5;
            if (phase === 'crop1') return 2;
            if (phase === 'sheet2') return 2.4;
            if (phase === 'sheet3') return 2.7;
            return 3;
          }
          if (phase === 'sheet1') return 3.3;
          if (phase === 'crop1') return 3.6;
          if (phase === 'sheet2') return 4;
          if (phase === 'sheet3') return 4.3;
          return 4.7;
        };

        const syncCroppedProgress = () => {
          const pet1SoFar = collectOrderedSprites(checkpoint.pet1);
          const pet2SoFar = collectOrderedSprites(checkpoint.pet2);
          patchLocal({
            generatedSprites: {
              pet1: pet1SoFar,
              ...(pet2SoFar.length > 0 ? { pet2: pet2SoFar } : {}),
            },
            rawSheets: {
              pet1: collectOrderedPreviews(checkpoint.pet1),
              ...(collectOrderedPreviews(checkpoint.pet2).length > 0
                ? { pet2: collectOrderedPreviews(checkpoint.pet2) }
                : {}),
            },
            spriteMetrics: checkpoint.pet1.primaryMetrics
              ? {
                  ...checkpoint.pet1.primaryMetrics,
                  spriteCount: pet1SoFar.length + pet2SoFar.length,
                }
              : undefined,
          });
        };

        // 2) Verificar se existem Folhas-Base Mestras em public/templates/<archetype>/ (.png -> .jpg -> .jpeg)
        // Se base_core_a existir, executa Template-Driven Reskinning; caso contrário, fallback textual seguro intacto!
        currentStage = `Carregando moldes de poses para ${petLabel}`;
        patchLocal({
          status: 'generating',
          pipelineStep: isDuoOrder ? (params.petIndex === 1 ? 1.15 : 3.1) : 1.15,
          pipelineStatusMessage: `Preparando fila de folhas de ${petLabel}...`,
          errorMessage: undefined,
        });

        const templateArchetype = resolveClientTemplateArchetype({
          animalType: params.pet.animalType,
          customAnimalLabel: params.pet.customAnimalLabel,
          speciesProfile: params.speciesProfile,
          description: params.pet.customDescription,
        });
        const archetypeSheets = getClientArchetypeTemplateSheets(
          templateArchetype,
          params.pet.personality
        );
        const baseCoreASpec = archetypeSheets[0];
        const baseCoreATemplate = baseCoreASpec
          ? await fetchTemplateImageWithFallback(baseCoreASpec.publicBasePath)
          : null;

        const savedPreviews =
          orderPreviewAnchorsRef.current.get(order.id) ||
          order.approvedPreviews ||
          loadOrderPreviewAnchors(order.id);
        const approvedPreviewForPet =
          params.petIndex === 1 ? savedPreviews?.pet1 : savedPreviews?.pet2;

        // Comprimir cópia de referência da prévia idle1 sobre fundo neutro #E6E6E6 (<= 768px JPEG 0.82) antes de enviar ao Gemini
        if (approvedPreviewForPet?.anchorBase64 && !params.sheetCache.compressedPreviewAnchor) {
          params.sheetCache.compressedPreviewAnchor = await compressAnchorSheetToJpeg(
            approvedPreviewForPet.anchorBase64,
            approvedPreviewForPet.anchorMimeType,
            ANCHOR_MAX_WIDTH,
            ANCHOR_JPEG_QUALITY
          );
        }
        const previewAnchorRef = params.sheetCache.compressedPreviewAnchor;

        if (baseCoreATemplate && baseCoreASpec) {
          // === MODO FOLHAS-BASE MESTRAS (TEMPLATE-DRIVEN RESKINNING) ===
          if (params.petIndex === 1) {
            await safeUpdateCloudPipeline({
              status: 'generating',
              pipelineStep: 2,
              characterSheet: params.characterSheet,
              palette: params.palette,
              secondaryPalette: checkpoint.analysis?.secondaryPalette,
              visualTraits: checkpoint.analysis?.visualTraits1,
              customActions: checkpoint.analysis?.customActions1,
              secondaryVisualTraits: checkpoint.analysis?.visualTraits2,
              secondaryCustomActions: checkpoint.analysis?.customActions2,
              speciesProfile: checkpoint.analysis?.speciesProfile1,
              secondarySpeciesProfile: checkpoint.analysis?.speciesProfile2,
            });
          }

          const availableTemplateQueue: Array<{
            spec: (typeof archetypeSheets)[number];
            asset: NonNullable<Awaited<ReturnType<typeof fetchTemplateImageWithFallback>>>;
          }> = [{ spec: baseCoreASpec, asset: baseCoreATemplate }];

          let loadedSplitWalk = false;
          let loadedSplitRun = false;
          const expectsSplitWalk = archetypeSheets.some((s) => s.sheetKey === 'base_walk_a');
          const expectsSplitRun = archetypeSheets.some((s) => s.sheetKey === 'base_run_a');

          for (let si = 1; si < archetypeSheets.length; si++) {
            const spec = archetypeSheets[si];
            const loaded = await fetchTemplateImageWithFallback(spec.publicBasePath);
            if (loaded) {
              availableTemplateQueue.push({ spec, asset: loaded });
              if (spec.sheetKey === 'base_walk_a' || spec.sheetKey === 'base_walk_b') {
                loadedSplitWalk = true;
              }
              if (spec.sheetKey === 'base_run_a' || spec.sheetKey === 'base_run_b') {
                loadedSplitRun = true;
              }
            }
          }

          // Fallback automático para arquivo único base_walk / base_run se os 2x2 divididos ainda não estiverem na pasta
          if (expectsSplitWalk && !loadedSplitWalk) {
            const legacyWalkSpec = getClientLegacyLocomotionFallbackSpec(
              templateArchetype,
              'base_walk'
            );
            const legacyWalkAsset = await fetchTemplateImageWithFallback(legacyWalkSpec.publicBasePath);
            if (legacyWalkAsset) {
              availableTemplateQueue.push({ spec: legacyWalkSpec, asset: legacyWalkAsset });
            }
          }
          if (expectsSplitRun && !loadedSplitRun) {
            const legacyRunSpec = getClientLegacyLocomotionFallbackSpec(
              templateArchetype,
              'base_run'
            );
            const legacyRunAsset = await fetchTemplateImageWithFallback(legacyRunSpec.publicBasePath);
            if (legacyRunAsset) {
              availableTemplateQueue.push({ spec: legacyRunSpec, asset: legacyRunAsset });
            }
          }

          const totalQueueSheets =
            availableTemplateQueue.length + (params.customActions.length > 0 ? 1 : 0);
          const queueStartStep = isDuoOrder ? (params.petIndex === 1 ? 1.2 : 3.15) : 1.2;
          const queueSpanStep = isDuoOrder ? 1.65 : 3.55;
          const stepForTemplateSlot = (slotIdx: number, subPhase: 0.4 | 0.9): number =>
            Number(
              Math.min(
                4.8,
                queueStartStep + ((slotIdx + subPhase) / Math.max(1, totalQueueSheets)) * queueSpanStep
              ).toFixed(2)
            );

          let cleanAnchor: SafeAnchorCandidate | null = null;
          let walk1Anchor: SafeAnchorCandidate | null = null;
          let walk1TorsoLuminance: number | undefined;
          let run1Anchor: SafeAnchorCandidate | null = null;
          let run1TorsoLuminance: number | undefined;
          let workingQueue = availableTemplateQueue;

          for (let ti = 0; ti < workingQueue.length; ti++) {
            const { spec, asset } = workingQueue[ti];
            const isFirstTemplateSheet = ti === 0;
            const isLastTemplateSheet =
              ti === workingQueue.length - 1 && params.customActions.length === 0;
            const sheetNum = ti + 1;

            const resolvedChainAnchor = resolveTemplateSheetAnchorForChaining({
              sheetKey: spec.sheetKey,
              isFirstTemplateSheet,
              cleanAnchor,
              walk1Anchor,
              walk1TorsoLuminance,
              run1Anchor,
              run1TorsoLuminance,
            });

            currentStage = `Gerando folha ${sheetNum} de ${totalQueueSheets} (${spec.sheetKey})`;
            patchLocal({
              status: isFirstTemplateSheet ? 'generating' : 'cleaning',
              pipelineStep: stepForTemplateSlot(ti, 0.4),
              pipelineStatusMessage: `Gerando folha ${sheetNum} de ${totalQueueSheets} (${spec.sheetKey}) — ${petLabel}...`,
              pipelineQueueProgress: {
                currentIndex: sheetNum,
                totalSheets: totalQueueSheets,
                currentSheetKey: spec.sheetKey,
                currentSheetLabel: spec.labelPt,
                phase: 'generating',
              },
              errorMessage: undefined,
            });

            const rawTpl = await generateSingleSheet({
              sheet: spec.sheet,
              pet: params.pet,
              petLabel,
              petPhotos: params.petPhotos,
              characterSheet: params.characterSheet,
              palette: params.palette,
              visualTraits: params.visualTraits,
              speciesProfile: params.speciesProfile,
              anchorBase64: resolvedChainAnchor.anchorBase64,
              anchorMimeType: resolvedChainAnchor.anchorMimeType,
              anchorPoseLabel: resolvedChainAnchor.anchorPoseLabel,
              previewAnchorBase64: isFirstTemplateSheet ? previewAnchorRef?.base64 : undefined,
              previewAnchorMimeType: isFirstTemplateSheet ? previewAnchorRef?.mimeType : undefined,
              templateBase64: asset.base64,
              templateMimeType: asset.mimeType,
              templateArchetype,
              templateCols: spec.cols,
              templateRows: spec.rows,
              templatePoses: spec.poses,
              sheetCache: params.sheetCache,
            });

            // Limpa imediatamente qualquer aviso/retry da geração antes de iniciar o recorte
            currentStage = `Recortando folha ${sheetNum} de ${totalQueueSheets} (${spec.sheetKey})`;
            patchLocal({
              status: 'packaging',
              pipelineStep: stepForTemplateSlot(ti, 0.9),
              pipelineStatusMessage: `Recortando folha ${sheetNum} de ${totalQueueSheets} (${spec.sheetKey}) — ${petLabel}...`,
              pipelineQueueProgress: {
                currentIndex: sheetNum,
                totalSheets: totalQueueSheets,
                currentSheetKey: spec.sheetKey,
                currentSheetLabel: spec.labelPt,
                phase: 'cropping',
              },
              errorMessage: undefined,
            });

            type SheetValidationSnapshot = {
              anchorSaturation?: number;
              mannequinRecolorFailed: boolean;
              sheetAverageFailed: boolean;
              idle1PassedMannequinCheck: boolean;
              validAnchorPoseName: string | null;
              sheetMeanTorsoLuminance?: number;
              torsoLuminanceByPose?: Record<string, number>;
              grayMannequinPoses: string[];
              halfCycleBrightnessMismatch: boolean;
              halfCycleLuminanceDelta?: number;
              clonedLocomotionDetected: boolean;
              locomotionSimilarity?: number;
              clippedPoses: string[];
              colorStats?: CroppedSheetApiResponse['colorStats'];
              rawPreview?: RawSpriteSheetPreview;
            };

            let bestValidation: SheetValidationSnapshot = {
              mannequinRecolorFailed: false,
              sheetAverageFailed: false,
              idle1PassedMannequinCheck: true,
              validAnchorPoseName: null,
              grayMannequinPoses: [],
              halfCycleBrightnessMismatch: false,
              clonedLocomotionDetected: false,
              clippedPoses: [],
            };

            let croppedSprites = await cropSingleSheet({
              sheet: spec.sheet,
              petIndex: params.petIndex,
              pet: params.pet,
              petLabel,
              palette: params.palette,
              characterSheet: params.characterSheet,
              visualTraits: params.visualTraits,
              speciesProfile: params.speciesProfile,
              rawAsset: rawTpl,
              referenceColorStats:
                isFirstTemplateSheet || !cleanAnchor
                  ? undefined
                  : params.sheetCache.primaryColorStats,
              referenceTorsoLuminance: resolvedChainAnchor.referenceTorsoLuminance,
              anchorSaturation:
                isFirstTemplateSheet || !cleanAnchor
                  ? undefined
                  : params.sheetCache.anchorSaturation,
              templateArchetype,
              templateCols: spec.cols,
              templateRows: spec.rows,
              templatePoses: spec.poses,
              isFinalSheet: params.isLastPetInOrder && isLastTemplateSheet && !isDuoOrder,
              onColorValidation: (info) => {
                bestValidation = info;
              },
              sheetCache: params.sheetCache,
            });
            syncCroppedProgress();

            // Trava pós-recorte baseada na paleta REAL do cliente:
            // 1) anti-manequim real (até 2 retries automáticos para pelagem preta/frajola/bicolor/colorida)
            // 2) divergência de brilho > 35 pts entre metade A e B (1 retry automático)
            // 3) anti-clone em walk/run com 3 quadros > 93% similares (1 retry automático)
            const initialHasMannequinIssue =
              bestValidation.mannequinRecolorFailed || bestValidation.grayMannequinPoses.length > 0;
            const maxValidationRetries = initialHasMannequinIssue
              ? 2
              : bestValidation.halfCycleBrightnessMismatch ||
                  bestValidation.clonedLocomotionDetected ||
                  bestValidation.clippedPoses.length > 0
                ? 1
                : 0;

            for (let retryIdx = 1; retryIdx <= maxValidationRetries; retryIdx++) {
              const hasMannequinIssue =
                bestValidation.mannequinRecolorFailed ||
                bestValidation.grayMannequinPoses.length > 0;
              const hasBrightnessIssue = bestValidation.halfCycleBrightnessMismatch;
              const hasCloneIssue = bestValidation.clonedLocomotionDetected;
              const hasClippedIssue = bestValidation.clippedPoses.length > 0;

              if (!hasMannequinIssue && !hasBrightnessIssue && !hasCloneIssue && !hasClippedIssue) {
                break;
              }
              if (retryIdx > 1 && !hasMannequinIssue) {
                break;
              }

              try {
                const retryReasonMsg = hasMannequinIssue
                  ? `Repintando pelagem fiel em ${spec.labelPt} de ${petLabel} (retry ${retryIdx}/${maxValidationRetries})...`
                  : hasClippedIssue
                    ? `Corrigindo enquadramento dos quadros em ${spec.labelPt} de ${petLabel} (retry 1/1)...`
                    : hasBrightnessIssue
                      ? `Equalizando tom da pelagem em ${spec.labelPt} contra ${resolvedChainAnchor.anchorPoseLabel || 'metade A'} (retry 1/1)...`
                      : `Refinando movimento das patas em ${spec.labelPt} de ${petLabel} (retry 1/1)...`;
                patchLocal({
                  status: 'cleaning',
                  pipelineStatusMessage: retryReasonMsg,
                });

                const isFullSheetRepaint =
                  bestValidation.sheetAverageFailed ||
                  bestValidation.grayMannequinPoses.length >= spec.poses.length;

                const retryRaw = await generateSingleSheet({
                  sheet: spec.sheet,
                  pet: params.pet,
                  petLabel,
                  petPhotos: params.petPhotos,
                  characterSheet: params.characterSheet,
                  palette: params.palette,
                  visualTraits: params.visualTraits,
                  speciesProfile: params.speciesProfile,
                  anchorBase64: resolvedChainAnchor.anchorBase64,
                  anchorMimeType: resolvedChainAnchor.anchorMimeType,
                  anchorPoseLabel: resolvedChainAnchor.anchorPoseLabel,
                  previewAnchorBase64: isFirstTemplateSheet ? previewAnchorRef?.base64 : undefined,
                  previewAnchorMimeType: isFirstTemplateSheet ? previewAnchorRef?.mimeType : undefined,
                  templateBase64: asset.base64,
                  templateMimeType: asset.mimeType,
                  templateArchetype,
                  templateCols: spec.cols,
                  templateRows: spec.rows,
                  templatePoses: spec.poses,
                  recolorRetryPoses:
                    bestValidation.grayMannequinPoses.length > 0
                      ? bestValidation.grayMannequinPoses
                      : undefined,
                  fullSheetRecolorRetry: isFullSheetRepaint,
                  brightnessMismatchRetry: hasBrightnessIssue,
                  cloneRetry: hasCloneIssue,
                  forceRegenerate: true,
                  skipCacheWrite: true,
                  sheetCache: params.sheetCache,
                });

                let retryValidation: SheetValidationSnapshot = {
                  mannequinRecolorFailed: false,
                  sheetAverageFailed: false,
                  idle1PassedMannequinCheck: true,
                  validAnchorPoseName: null,
                  grayMannequinPoses: [],
                  halfCycleBrightnessMismatch: false,
                  clonedLocomotionDetected: false,
                  clippedPoses: [],
                };

                const retrySprites = await cropSingleSheet({
                  sheet: spec.sheet,
                  petIndex: params.petIndex,
                  pet: params.pet,
                  petLabel,
                  palette: params.palette,
                  characterSheet: params.characterSheet,
                  visualTraits: params.visualTraits,
                  speciesProfile: params.speciesProfile,
                  rawAsset: retryRaw,
                  referenceColorStats:
                    isFirstTemplateSheet || !cleanAnchor
                      ? undefined
                      : params.sheetCache.primaryColorStats,
                  referenceTorsoLuminance: resolvedChainAnchor.referenceTorsoLuminance,
                  anchorSaturation:
                    isFirstTemplateSheet || !cleanAnchor
                      ? undefined
                      : params.sheetCache.anchorSaturation,
                  templateArchetype,
                  templateCols: spec.cols,
                  templateRows: spec.rows,
                  templatePoses: spec.poses,
                  isFinalSheet: params.isLastPetInOrder && isLastTemplateSheet && !isDuoOrder,
                  forceRecrop: true,
                  skipCacheWrite: true,
                  onColorValidation: (info) => {
                    retryValidation = info;
                  },
                  sheetCache: params.sheetCache,
                });

                const improvedMannequin =
                  hasMannequinIssue &&
                  (retryValidation.grayMannequinPoses.length <
                    bestValidation.grayMannequinPoses.length ||
                    (!retryValidation.mannequinRecolorFailed &&
                      bestValidation.mannequinRecolorFailed) ||
                    (!retryValidation.sheetAverageFailed && bestValidation.sheetAverageFailed) ||
                    (retryValidation.validAnchorPoseName !== null &&
                      bestValidation.validAnchorPoseName === null));
                const noMannequinRegression =
                  retryValidation.grayMannequinPoses.length <=
                    bestValidation.grayMannequinPoses.length &&
                  (!retryValidation.sheetAverageFailed || bestValidation.sheetAverageFailed);
                const improvedBrightness =
                  hasBrightnessIssue &&
                  noMannequinRegression &&
                  (!retryValidation.halfCycleBrightnessMismatch ||
                    (typeof retryValidation.halfCycleLuminanceDelta === 'number' &&
                      typeof bestValidation.halfCycleLuminanceDelta === 'number' &&
                      retryValidation.halfCycleLuminanceDelta <
                        bestValidation.halfCycleLuminanceDelta));
                const improvedClone =
                  hasCloneIssue &&
                  noMannequinRegression &&
                  (!retryValidation.clonedLocomotionDetected ||
                    (retryValidation.locomotionSimilarity ?? 1) <
                      (bestValidation.locomotionSimilarity ?? 1));
                const improvedClipped =
                  hasClippedIssue &&
                  noMannequinRegression &&
                  retryValidation.clippedPoses.length < bestValidation.clippedPoses.length;

                if (
                  retrySprites.length > 0 &&
                  (improvedMannequin || improvedBrightness || improvedClone || improvedClipped)
                ) {
                  params.sheetCache.rawSheets[spec.sheet] = retryRaw;
                  params.sheetCache.croppedSprites[spec.sheet] = retrySprites;
                  if (retryValidation.rawPreview) {
                    params.sheetCache.rawPreviews[spec.sheet] = retryValidation.rawPreview;
                  }
                  if (
                    isFirstTemplateSheet &&
                    !retryValidation.sheetAverageFailed &&
                    retryValidation.validAnchorPoseName
                  ) {
                    if (typeof retryValidation.anchorSaturation === 'number') {
                      params.sheetCache.anchorSaturation = retryValidation.anchorSaturation;
                    }
                    if (retryValidation.colorStats) {
                      params.sheetCache.primaryColorStats = retryValidation.colorStats;
                    }
                  }
                  croppedSprites = retrySprites;
                  bestValidation = retryValidation;
                  syncCroppedProgress();
                }
              } catch {
                // Fallback seguro: mantém o melhor resultado já obtido da folha se o retry falhar
                break;
              }
            }

            // Proteção final pós-retry: nunca propagar walk5..8/run5..8 partidos ao meio nem poses cinza-manequim na folha de personalidade
            if (
              (spec.sheet === 'base_walk_b' || spec.sheet === 'base_run_b') &&
              bestValidation.clippedPoses.length > 0
            ) {
              const clippedSet = new Set(bestValidation.clippedPoses);
              const unclipped = croppedSprites.filter((s) => !clippedSet.has(s.name));
              croppedSprites = unclipped;
              params.sheetCache.croppedSprites[spec.sheet] = unclipped;
              syncCroppedProgress();
            } else if (
              spec.sheet === 'personality' &&
              bestValidation.grayMannequinPoses.length > 0
            ) {
              const badSet = new Set(bestValidation.grayMannequinPoses);
              const painted = croppedSprites.filter((s) => !badSet.has(s.name));
              croppedSprites = painted;
              params.sheetCache.croppedSprites[spec.sheet] = painted;
              syncCroppedProgress();
            }

            // TRAVA DE ÂNCORA SEGURA: nunca propagar um idle1 por pintar como IMAGE 3!
            const safeCandidate = selectSafeAnchorFromCroppedSheet({
              sprites: croppedSprites,
              validAnchorPoseName: bestValidation.validAnchorPoseName,
              mannequinRecolorFailed: bestValidation.mannequinRecolorFailed,
              sheetAverageFailed: bestValidation.sheetAverageFailed,
            });
            if (!cleanAnchor) {
              if (safeCandidate) {
                cleanAnchor = safeCandidate;
                if (bestValidation.colorStats && !params.sheetCache.primaryColorStats) {
                  params.sheetCache.primaryColorStats = bestValidation.colorStats;
                }
                if (
                  typeof bestValidation.anchorSaturation === 'number' &&
                  typeof params.sheetCache.anchorSaturation !== 'number'
                ) {
                  params.sheetCache.anchorSaturation = bestValidation.anchorSaturation;
                }
              } else if (isFirstTemplateSheet) {
                // base_core_a falhou mesmo após retries: limpa stats brancos e prioriza base_tap / base_core_b como âncora limpa!
                params.sheetCache.primaryColorStats = undefined;
                params.sheetCache.compressedAnchor = undefined;
                workingQueue = prioritizeNextCleanAnchorSheet(workingQueue, ti + 1);
              }
            }

            // ENCADEAMENTO DIRETO: salva walk1 (base_walk_a) e run1 (base_run_a) em fundo neutro #E6E6E6
            // para encadear diretamente em base_walk_b (walk5..8) e base_run_b (run5..8)
            if (spec.sheetKey === 'base_walk_a') {
              const walk1Sprite =
                croppedSprites.find((s) => s.name === 'walk1') || croppedSprites[0];
              const walk1FailedMannequin =
                bestValidation.sheetAverageFailed ||
                bestValidation.grayMannequinPoses.includes(walk1Sprite?.name || 'walk1');
              if (walk1Sprite?.dataUrl && !walk1FailedMannequin) {
                const walk1Neutral = await compressAnchorSheetToJpeg(
                  walk1Sprite.dataUrl,
                  'image/png',
                  ANCHOR_MAX_WIDTH,
                  ANCHOR_JPEG_QUALITY
                );
                walk1Anchor = {
                  base64: walk1Neutral.base64,
                  mimeType: walk1Neutral.mimeType,
                  poseLabel: 'walk1',
                };
                walk1TorsoLuminance =
                  bestValidation.torsoLuminanceByPose?.[walk1Sprite.name] ??
                  bestValidation.sheetMeanTorsoLuminance;
              }
            } else if (spec.sheetKey === 'base_run_a') {
              const run1Sprite =
                croppedSprites.find((s) => s.name === 'run1') || croppedSprites[0];
              const run1FailedMannequin =
                bestValidation.sheetAverageFailed ||
                bestValidation.grayMannequinPoses.includes(run1Sprite?.name || 'run1');
              if (run1Sprite?.dataUrl && !run1FailedMannequin) {
                const run1Neutral = await compressAnchorSheetToJpeg(
                  run1Sprite.dataUrl,
                  'image/png',
                  ANCHOR_MAX_WIDTH,
                  ANCHOR_JPEG_QUALITY
                );
                run1Anchor = {
                  base64: run1Neutral.base64,
                  mimeType: run1Neutral.mimeType,
                  poseLabel: 'run1',
                };
                run1TorsoLuminance =
                  bestValidation.torsoLuminanceByPose?.[run1Sprite.name] ??
                  bestValidation.sheetMeanTorsoLuminance;
              }
            }
          }

          // Somente gera folha extra de truques customizados se o cliente preencheu truques explicitamente
          if (params.customActions.length > 0 && cleanAnchor?.base64) {
            patchLocal({
              status: 'packaging',
              pipelineStep: stepForPhase('sheet3'),
              pipelineStatusMessage: `Gerando ${params.customActions.length} truque(s) exclusivo(s) de ${petLabel}...`,
            });
            const rawCustom = await generateSingleSheet({
              sheet: 'tertiary',
              pet: params.pet,
              petLabel,
              petPhotos: params.petPhotos,
              characterSheet: params.characterSheet,
              palette: params.palette,
              visualTraits: params.visualTraits,
              customActions: params.customActions,
              speciesProfile: params.speciesProfile,
              anchorBase64: cleanAnchor.base64,
              anchorMimeType: cleanAnchor.mimeType || 'image/png',
              sheetCache: params.sheetCache,
            });
            await cropSingleSheet({
              sheet: 'tertiary',
              petIndex: params.petIndex,
              pet: params.pet,
              petLabel,
              palette: params.palette,
              characterSheet: params.characterSheet,
              visualTraits: params.visualTraits,
              speciesProfile: params.speciesProfile,
              customActions: params.customActions,
              rawAsset: rawCustom,
              referenceColorStats: params.sheetCache.primaryColorStats,
              isFinalSheet: params.isLastPetInOrder && !isDuoOrder,
              sheetCache: params.sheetCache,
            });
            syncCroppedProgress();
          }
          return;
        }

        // === FALLBACK TEXTUAL SEGURO (quando a pasta do arquétipo ainda não possui moldes) ===
        const fallbackLoco = params.speciesProfile?.locomotionType || 'quadruped';
        const fallbackTotalSheets = fallbackLoco === 'quadruped' ? 4 : 3;
        currentStage = `Gerando folha 1 de ${fallbackTotalSheets} (primary)`;
        patchLocal({
          status: 'generating',
          pipelineStep: stepForPhase('sheet1'),
          pipelineStatusMessage: `Gerando folha 1 de ${fallbackTotalSheets} (primary) — ${petLabel}...`,
          pipelineQueueProgress: {
            currentIndex: 1,
            totalSheets: fallbackTotalSheets,
            currentSheetKey: 'primary',
            currentSheetLabel: 'Folha Base (primary)',
            phase: 'generating',
          },
          errorMessage: undefined,
        });
        if (params.petIndex === 1) {
          await safeUpdateCloudPipeline({
            status: 'generating',
            pipelineStep: 2,
            characterSheet: params.characterSheet,
            palette: params.palette,
            secondaryPalette: checkpoint.analysis?.secondaryPalette,
            visualTraits: checkpoint.analysis?.visualTraits1,
            customActions: checkpoint.analysis?.customActions1,
            secondaryVisualTraits: checkpoint.analysis?.visualTraits2,
            secondaryCustomActions: checkpoint.analysis?.customActions2,
            speciesProfile: checkpoint.analysis?.speciesProfile1,
            secondarySpeciesProfile: checkpoint.analysis?.speciesProfile2,
          });
        }

        const rawPrimary = await generateSingleSheet({
          sheet: 'primary',
          pet: params.pet,
          petLabel,
          petPhotos: params.petPhotos,
          characterSheet: params.characterSheet,
          palette: params.palette,
          visualTraits: params.visualTraits,
          speciesProfile: params.speciesProfile,
          previewAnchorBase64: previewAnchorRef?.base64,
          previewAnchorMimeType: previewAnchorRef?.mimeType,
          sheetCache: params.sheetCache,
        });

        // 2b) Recortar a Folha 1 imediatamente (zero chamadas de IA) para obter:
        //     - âncora visual limpa sobre fundo neutro cinza-claro #EFEFEF (zero fundo verde #00FF00)
        //     - estatísticas RGB de referência (colorStats) para equalização das Folhas 2 e 3
        currentStage = `Recortando folha 1 de ${fallbackTotalSheets} (primary)`;
        patchLocal({
          status: 'cleaning',
          pipelineStep: stepForPhase('crop1'),
          pipelineStatusMessage: `Recortando folha 1 de ${fallbackTotalSheets} (primary) — ${petLabel}...`,
          pipelineQueueProgress: {
            currentIndex: 1,
            totalSheets: fallbackTotalSheets,
            currentSheetKey: 'primary',
            currentSheetLabel: 'Folha Base (primary)',
            phase: 'cropping',
          },
          errorMessage: undefined,
        });
        await cropSingleSheet({
          sheet: 'primary',
          petIndex: params.petIndex,
          pet: params.pet,
          petLabel,
          palette: params.palette,
          speciesProfile: params.speciesProfile,
          customActions: params.customActions,
          rawAsset: rawPrimary,
          isFinalSheet: false,
          sheetCache: params.sheetCache,
        });
        syncCroppedProgress();

        // Fallback seguro no navegador caso neutralAnchorBase64 não esteja em cache (também remove #00FF00 para #EFEFEF)
        if (!params.sheetCache.compressedAnchor) {
          params.sheetCache.compressedAnchor = await compressAnchorSheetToJpeg(
            rawPrimary.rawSheetBase64,
            rawPrimary.rawSheetMimeType,
            ANCHOR_MAX_WIDTH,
            ANCHOR_JPEG_QUALITY
          );
        }
        const anchorRef = params.sheetCache.compressedAnchor;
        const locoType = params.speciesProfile?.locomotionType || 'quadruped';
        const standingWalk1Sprite =
          locoType === 'quadruped' || locoType === 'hopper'
            ? params.sheetCache.croppedSprites.primary?.find((s) => s.name === 'walk1')
            : undefined;
        const standingAnchorBase64 = standingWalk1Sprite?.dataUrl
          ? standingWalk1Sprite.dataUrl.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '')
          : undefined;

        const isQuadrupedPet = locoType === 'quadruped';

        // 2c) Para quadrúpedes, gera a folha dedicada 2x2 exclusiva de galope (run1..run4) ancorada no walk1 limpo
        let rawGallop: GeneratedRawSheetAsset | undefined;
        if (isQuadrupedPet) {
          currentStage = `Gerando folha 2 de ${fallbackTotalSheets} (gallop)`;
          patchLocal({
            status: 'cleaning',
            pipelineStep: stepForPhase('sheet2'),
            pipelineStatusMessage: `Gerando folha 2 de ${fallbackTotalSheets} (gallop) — ${petLabel}...`,
            pipelineQueueProgress: {
              currentIndex: 2,
              totalSheets: fallbackTotalSheets,
              currentSheetKey: 'gallop',
              currentSheetLabel: 'Folha Galope (2x2)',
              phase: 'generating',
            },
            errorMessage: undefined,
          });
          rawGallop = await generateSingleSheet({
            sheet: 'gallop',
            pet: params.pet,
            petLabel,
            petPhotos: params.petPhotos,
            characterSheet: params.characterSheet,
            palette: params.palette,
            visualTraits: params.visualTraits,
            speciesProfile: params.speciesProfile,
            anchorBase64: anchorRef.base64,
            anchorMimeType: anchorRef.mimeType,
            standingAnchorBase64,
            standingAnchorMimeType: 'image/png',
            sheetCache: params.sheetCache,
          });
        }

        // 3) Gerar SOMENTE a Folha 2 usando a Folha 1 limpa sobre fundo neutro #EFEFEF como âncora (+ walk1 em pé para quadrúpedes)
        const secIdx = isQuadrupedPet ? 3 : 2;
        currentStage = `Gerando folha ${secIdx} de ${fallbackTotalSheets} (secondary)`;
        patchLocal({
          status: 'cleaning',
          pipelineStep: stepForPhase('sheet2'),
          pipelineStatusMessage: `Gerando folha ${secIdx} de ${fallbackTotalSheets} (secondary) — ${petLabel}...`,
          pipelineQueueProgress: {
            currentIndex: secIdx,
            totalSheets: fallbackTotalSheets,
            currentSheetKey: 'secondary',
            currentSheetLabel: 'Folha Física & Sono (secondary)',
            phase: 'generating',
          },
          errorMessage: undefined,
        });
        if (params.petIndex === 1) {
          await safeUpdateCloudPipeline({ status: 'cleaning', pipelineStep: 3 });
        }

        const rawSecondary = await generateSingleSheet({
          sheet: 'secondary',
          pet: params.pet,
          petLabel,
          petPhotos: params.petPhotos,
          characterSheet: params.characterSheet,
          palette: params.palette,
          visualTraits: params.visualTraits,
          speciesProfile: params.speciesProfile,
          anchorBase64: anchorRef.base64,
          anchorMimeType: anchorRef.mimeType,
          standingAnchorBase64,
          standingAnchorMimeType: 'image/png',
          sheetCache: params.sheetCache,
        });

        // 4) Gerar SOMENTE a Folha 3 usando a Folha 1 limpa sobre fundo neutro #EFEFEF como âncora (+ walk1 em pé para quadrúpedes)
        currentStage = `Gerando folha ${fallbackTotalSheets} de ${fallbackTotalSheets} (tertiary)`;
        patchLocal({
          status: 'packaging',
          pipelineStep: stepForPhase('sheet3'),
          pipelineStatusMessage: `Gerando folha ${fallbackTotalSheets} de ${fallbackTotalSheets} (tertiary) — ${petLabel}...`,
          pipelineQueueProgress: {
            currentIndex: fallbackTotalSheets,
            totalSheets: fallbackTotalSheets,
            currentSheetKey: 'tertiary',
            currentSheetLabel: 'Folha Ações & Personalidade (tertiary)',
            phase: 'generating',
          },
          errorMessage: undefined,
        });
        if (params.petIndex === 1) {
          await safeUpdateCloudPipeline({ status: 'packaging', pipelineStep: 4 });
        }

        const rawTertiary = await generateSingleSheet({
          sheet: 'tertiary',
          pet: params.pet,
          petLabel,
          petPhotos: params.petPhotos,
          characterSheet: params.characterSheet,
          palette: params.palette,
          visualTraits: params.visualTraits,
          customActions: params.customActions,
          speciesProfile: params.speciesProfile,
          anchorBase64: anchorRef.base64,
          anchorMimeType: anchorRef.mimeType,
          standingAnchorBase64,
          standingAnchorMimeType: 'image/png',
          sheetCache: params.sheetCache,
        });

        // 5) Recorte isolado por detecção de ilhas, despill anti-verde e equalização RGB com a Folha 1
        const sheetsToCrop: Array<{ sheet: SpriteSheetKind; raw: GeneratedRawSheetAsset }> = [
          ...(rawGallop ? [{ sheet: 'gallop' as const, raw: rawGallop }] : []),
          { sheet: 'secondary', raw: rawSecondary },
          { sheet: 'tertiary', raw: rawTertiary },
        ];

        for (let idx = 0; idx < sheetsToCrop.length; idx++) {
          const item = sheetsToCrop[idx];
          const isFinalOrderSheet = params.isLastPetInOrder && idx === sheetsToCrop.length - 1;
          patchLocal({
            status: 'packaging',
            pipelineStep: stepForPhase('crop23'),
            pipelineStatusMessage: `Recortando ${sheetNumberLabel(item.sheet)} de ${petLabel} com despill anti-verde e equalização de cor...`,
          });

          await cropSingleSheet({
            sheet: item.sheet,
            petIndex: params.petIndex,
            pet: params.pet,
            petLabel,
            palette: params.palette,
            speciesProfile: params.speciesProfile,
            customActions: params.customActions,
            rawAsset: item.raw,
            referenceColorStats: params.sheetCache.primaryColorStats,
            isFinalSheet: isFinalOrderSheet,
            sheetCache: params.sheetCache,
          });
          syncCroppedProgress();
        }
      };

        // Etapa 1: Análise multimodal das fotos comprimidas (<=768px JPEG 0.80) + paleta fiel
        if (!checkpoint.analysis) {
          currentStage = 'Análise multimodal das fotos';
          patchLocal({
            status: 'analyzing',
            pipelineStep: 0.6,
            pipelineStatusMessage: isDuoOrder
              ? `Analisando fotos otimizadas de ${resolvedPets[0].name} e ${resolvedPets[1].name} (Pacote Dupla)...`
              : 'Analisando fotos e extraindo paleta de cores fiel do pet...',
            pipelineQueueProgress: undefined,
            errorMessage: undefined,
          });
          await safeUpdateCloudPipeline({ status: 'analyzing', pipelineStep: 1 });

          const analyzeBody = await fetchPipelineJsonWithAutoRetry<{
            characterSheet?: string;
            secondaryCharacterSheet?: string;
            palette?: PetPalette;
            secondaryPalette?: PetPalette;
            visualTraits?: string[];
            customActions?: CustomActionDef[];
            secondaryVisualTraits?: string[];
            secondaryCustomActions?: CustomActionDef[];
            speciesProfile?: SpeciesProfile;
            secondarySpeciesProfile?: SpeciesProfile;
            error?: string;
          }>({
            url: '/api/pipeline/analyze',
            headers: authHeaders,
            body: {
              ...orderAuthPayload,
              packageType: order.packageType,
              pets: resolvedPets,
              toys: order.selectedAddons || order.toys,
              selectedAddons: order.selectedAddons || order.toys,
              selectedAccessory: order.selectedAccessory || 'Nenhum',
              photos: effectivePhotos,
            },
            fallbackError: 'Falha na análise das fotos pela IA.',
            stageLabel: 'Análise multimodal das fotos',
            timeoutMs: PIPELINE_FETCH_TIMEOUT_MS,
            maxAutoRetries: PIPELINE_AUTO_RETRY_MAX,
            retryDelaysMs: PIPELINE_RETRY_DELAYS_MS,
            onRetry: (attempt, statusCode, delayMs, maxRetries) => {
              patchLocal({
                pipelineStatusMessage: formatRetryStatusMessage(
                  'análise multimodal',
                  attempt,
                  maxRetries,
                  statusCode,
                  delayMs
                ),
              });
            },
          });

          if (!analyzeBody.palette) {
            throw new Error(analyzeBody.error || 'Falha na análise das fotos pela IA.');
          }

          checkpoint.analysis = {
            characterSheet: analyzeBody.characterSheet || '',
            secondaryCharacterSheet: analyzeBody.secondaryCharacterSheet || undefined,
            palette1: analyzeBody.palette,
            palette2: analyzeBody.secondaryPalette || SECONDARY_DUO_PALETTE,
            secondaryPalette: analyzeBody.secondaryPalette,
            visualTraits1: Array.isArray(analyzeBody.visualTraits) ? analyzeBody.visualTraits : [],
            customActions1: Array.isArray(analyzeBody.customActions) ? analyzeBody.customActions : [],
            visualTraits2: Array.isArray(analyzeBody.secondaryVisualTraits)
              ? analyzeBody.secondaryVisualTraits
              : [],
            customActions2: Array.isArray(analyzeBody.secondaryCustomActions)
              ? analyzeBody.secondaryCustomActions
              : [],
            speciesProfile1: analyzeBody.speciesProfile,
            speciesProfile2: analyzeBody.secondarySpeciesProfile,
          };
        }

        // Limpa imediatamente qualquer aviso de retry da análise antes de avançar para as folhas
        const analysis = checkpoint.analysis;
        patchLocal({
          pipelineStep: 1,
          pipelineStatusMessage: 'Análise multimodal concluída! Iniciando fila de folhas de sprites...',
          errorMessage: undefined,
          characterSheet: analysis.characterSheet,
          palette: analysis.palette1,
          secondaryPalette: analysis.secondaryPalette,
          visualTraits: analysis.visualTraits1,
          customActions: analysis.customActions1,
          secondaryVisualTraits: analysis.visualTraits2,
          secondaryCustomActions: analysis.customActions2,
          speciesProfile: analysis.speciesProfile1,
          secondarySpeciesProfile: analysis.speciesProfile2,
        });

        const hasSecondPet = isDuoOrder && Boolean(resolvedPets[1]);

        await runPetGenerationAndCrop({
          petIndex: 1,
          pet: resolvedPets[0],
          petPhotos: pet1Photos,
          characterSheet: analysis.characterSheet,
          palette: analysis.palette1,
          visualTraits: analysis.visualTraits1,
          customActions: analysis.customActions1,
          speciesProfile: analysis.speciesProfile1,
          sheetCache: checkpoint.pet1,
          isLastPetInOrder: !hasSecondPet,
        });

        if (hasSecondPet && resolvedPets[1]) {
          await runPetGenerationAndCrop({
            petIndex: 2,
            pet: resolvedPets[1],
            petPhotos: pet2Photos,
            characterSheet: analysis.secondaryCharacterSheet || analysis.characterSheet,
            palette: analysis.palette2,
            visualTraits: analysis.visualTraits2,
            customActions: analysis.customActions2,
            speciesProfile: analysis.speciesProfile2,
            sheetCache: checkpoint.pet2,
            isLastPetInOrder: true,
          });

          // Block 4: Exclusive Duo Tumble (2x2 -> tumble1..tumble4) — STRICTLY for Duo orders (2 pets)!
          // Single-pet orders NEVER fetch, generate, or package tumble sprites.
          const arch1 = resolveClientTemplateArchetype({
            animalType: resolvedPets[0].animalType,
            customAnimalLabel: resolvedPets[0].customAnimalLabel,
            speciesProfile: analysis.speciesProfile1,
            description: resolvedPets[0].customDescription,
          });
          const arch2 = resolveClientTemplateArchetype({
            animalType: resolvedPets[1].animalType,
            customAnimalLabel: resolvedPets[1].customAnimalLabel,
            speciesProfile: analysis.speciesProfile2,
            description: resolvedPets[1].customDescription,
          });
          const duoPairKey = resolveClientDuoPairKey(arch1, arch2);
          if (duoPairKey && (!checkpoint.extras || checkpoint.extras.length === 0)) {
            const tumbleTemplate = await fetchTemplateImageWithFallback(
              `/templates/duo/${duoPairKey}/tumble`
            );
            if (tumbleTemplate) {
              currentStage = 'Gerando animação da dupla (tumble)';
              patchLocal({
                status: 'packaging',
                pipelineStep: 4.85,
                pipelineStatusMessage: `Gerando animação exclusiva de pega-pega (tumble) para ${resolvedPets[0].name} & ${resolvedPets[1].name}...`,
                errorMessage: undefined,
              });
              const p1Sprites = collectOrderedSprites(checkpoint.pet1);
              const p2Sprites = collectOrderedSprites(checkpoint.pet2);
              const p1Anchor = p1Sprites.find((s) => s.name === 'idle1') || p1Sprites[0];
              const p2Anchor = p2Sprites.find((s) => s.name === 'idle1') || p2Sprites[0];
              const p1AnchorB64 = p1Anchor?.dataUrl
                ? p1Anchor.dataUrl.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '')
                : undefined;
              const p2AnchorB64 = p2Anchor?.dataUrl
                ? p2Anchor.dataUrl.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '')
                : undefined;

              const tumbleGenRes = await fetchPipelineJsonWithAutoRetry<GenerateSheetApiResponse>({
                url: '/api/pipeline/generate-sheet',
                headers: authHeaders,
                body: {
                  ...orderAuthPayload,
                  sheet: 'tumble',
                  pet: resolvedPets[0],
                  secondaryPet: resolvedPets[1],
                  selectedAccessory: order.selectedAccessory || 'Nenhum',
                  characterSheet: analysis.characterSheet,
                  secondaryCharacterSheet: analysis.secondaryCharacterSheet,
                  palette: analysis.palette1,
                  secondaryPalette: analysis.palette2,
                  speciesProfile: analysis.speciesProfile1,
                  duoPairKey,
                  templateBase64: tumbleTemplate.base64,
                  templateMimeType: tumbleTemplate.mimeType,
                  templateCols: 2,
                  templateRows: 2,
                  templatePoses: ['tumble1', 'tumble2', 'tumble3', 'tumble4'],
                  ...(p1AnchorB64
                    ? { anchorSheetBase64: p1AnchorB64, anchorSheetMimeType: 'image/png' }
                    : {}),
                  ...(p2AnchorB64
                    ? { secondaryAnchorBase64: p2AnchorB64, secondaryAnchorMimeType: 'image/png' }
                    : {}),
                  photos: pet1Photos.slice(0, 1),
                  secondaryPhotos: pet2Photos.slice(0, 1),
                },
                fallbackError: 'Falha ao gerar a folha de pega-pega (tumble) da dupla.',
                stageLabel: 'Geração da folha tumble',
                timeoutMs: PIPELINE_FETCH_TIMEOUT_MS,
                maxAutoRetries: PIPELINE_AUTO_RETRY_MAX,
                retryDelaysMs: PIPELINE_RETRY_DELAYS_MS,
                onRetry: (attempt, statusCode, delayMs, maxRetries) => {
                  patchLocal({
                    pipelineStatusMessage: formatRetryStatusMessage(
                      'folha tumble (dupla)',
                      attempt,
                      maxRetries,
                      statusCode,
                      delayMs
                    ),
                  });
                },
              });

              if (tumbleGenRes.rawSheetBase64) {
                currentStage = 'Recortando animação da dupla (tumble)';
                patchLocal({
                  pipelineStatusMessage: `Recortando animação de pega-pega (tumble) para ${resolvedPets[0].name} & ${resolvedPets[1].name}...`,
                });
                const tumbleCropRes = await fetchPipelineJsonWithAutoRetry<CroppedSheetApiResponse>({
                  url: '/api/pipeline/crop',
                  headers: authHeaders,
                  body: {
                    ...orderAuthPayload,
                    sheet: 'tumble',
                    planType: '2_pets',
                    petIndex: 1,
                    isFinalSheet: true,
                    pet: resolvedPets[0],
                    palette: analysis.palette1,
                    speciesProfile: analysis.speciesProfile1,
                    duoPairKey,
                    templateCols: 2,
                    templateRows: 2,
                    templatePoses: ['tumble1', 'tumble2', 'tumble3', 'tumble4'],
                    imageBase64: tumbleGenRes.rawSheetBase64,
                  },
                  fallbackError: 'Falha ao recortar os 4 quadros de pega-pega (tumble).',
                  stageLabel: 'Recorte da folha tumble',
                  timeoutMs: PIPELINE_FETCH_TIMEOUT_MS,
                  maxAutoRetries: PIPELINE_AUTO_RETRY_MAX,
                  retryDelaysMs: PIPELINE_RETRY_DELAYS_MS,
                  onRetry: (attempt, statusCode, delayMs, maxRetries) => {
                    patchLocal({
                      pipelineStatusMessage: formatRetryStatusMessage(
                        'recorte tumble (dupla)',
                        attempt,
                        maxRetries,
                        statusCode,
                        delayMs
                      ),
                    });
                  },
                });
                if (tumbleCropRes.sprites && tumbleCropRes.sprites.length > 0) {
                  checkpoint.extras = tumbleCropRes.sprites;
                }
              }
            }
          }
        }

        const pet1AllSprites = collectOrderedSprites(checkpoint.pet1);
        const pet1RawSheets = collectOrderedPreviews(checkpoint.pet1);
        const pet2AllSprites = hasSecondPet ? collectOrderedSprites(checkpoint.pet2) : undefined;
        const pet2RawSheets = hasSecondPet ? collectOrderedPreviews(checkpoint.pet2) : undefined;
        const duoExtraSprites =
          hasSecondPet && checkpoint.extras && checkpoint.extras.length > 0
            ? checkpoint.extras
            : undefined;

        // Clear checkpoint on full completion so future manual reprocessing generates fresh art
        pipelineCheckpointRef.current.delete(order.id);
        completedSuccessfully = true;

        // Etapa Final: Pronto para inspeção em fundo preto/claro, folhas originais (debug) e download ZIP
        patchLocal({
          status: 'ready',
          pipelineStep: 5,
          pipelineStatusMessage:
            'Sprites HD recortados, alinhados pela base e prontos para download.',
          pipelineQueueProgress: undefined,
          errorMessage: undefined,
          generatedSprites: {
            pet1: pet1AllSprites,
            ...(pet2AllSprites && pet2AllSprites.length > 0 ? { pet2: pet2AllSprites } : {}),
            ...(duoExtraSprites ? { extras: duoExtraSprites } : {}),
          },
          rawSheets: {
            pet1: pet1RawSheets,
            ...(pet2RawSheets && pet2RawSheets.length > 0 ? { pet2: pet2RawSheets } : {}),
          },
          spriteMetrics: checkpoint.pet1.primaryMetrics
            ? {
                ...checkpoint.pet1.primaryMetrics,
                spriteCount:
                  pet1AllSprites.length +
                  (pet2AllSprites?.length || 0) +
                  (duoExtraSprites?.length || 0),
              }
            : undefined,
        });
        await safeUpdateCloudPipeline({ status: 'ready', pipelineStep: 5 });
      } catch (err) {
        const rawMsg =
          err instanceof Error && err.message.trim()
            ? err.message.trim()
            : 'Erro inesperado durante a geração.';
        const fullMsg =
          currentStage && !rawMsg.toLowerCase().includes(currentStage.toLowerCase())
            ? `Etapa "${currentStage}": ${rawMsg}`
            : rawMsg;
        patchLocal({
          status: 'error',
          errorMessage: fullMsg,
          pipelineStatusMessage: undefined,
        });
        await safeUpdateCloudPipeline({
          status: 'error',
          pipelineStep: 1,
          errorMessage: fullMsg,
        });
      } finally {
        setGeneratingOrderId((curr) => (curr === order.id ? null : curr));
        if (!completedSuccessfully) {
          startedPipelineOrderIdsRef.current.delete(order.id);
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
              data.paymentMethod === 'coupon_free'
                ? 'coupon_free'
                : data.paymentMethod === 'card'
                  ? 'card'
                  : data.paymentMethod === 'pix'
                    ? 'pix'
                    : existing.paymentMethod,
            totalAmount:
              typeof data.totalPrice === 'number' && data.totalPrice >= 0
                ? data.totalPrice
                : existing.totalAmount,
            paidAt: data.paidAt ?? existing.paidAt,
            pwaToken: data.pwaToken ?? existing.pwaToken,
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
    if (isSecretRoute || pwaRouteToken) return;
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
  }, [isSecretRoute, pwaRouteToken, verifyOrderPaymentStatus]);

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

      // 2. Create real order & Mercado Pago Pix / Checkout Pro (or 100% free courtesy order) on server
      const createRes = await fetch('/api/payments/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: submission.customerName,
          customerEmail: submission.customerEmail,
          customerWhatsapp: submission.customerWhatsapp,
          packageType: submission.packageType,
          pets: submission.pets,
          toys: submission.selectedAddons,
          selectedAddons: submission.selectedAddons,
          selectedAccessory: submission.selectedAccessory,
          photoPaths: uploadRes.photoPaths,
          paymentMethod: submission.paymentMethod,
          ...(submission.couponCode ? { couponCode: submission.couponCode } : {}),
        }),
      });

      const createBody = await parseApiJsonResponse<{
        orderId?: string;
        accessToken?: string;
        basePrice?: number;
        addonsTotal?: number;
        accessoryPrice?: number;
        selectedAddons?: string[];
        selectedAccessory?: string;
        subtotalPrice?: number;
        couponCode?: string | null;
        couponDiscount?: number;
        pixDiscount?: number;
        discountAmount?: number;
        totalPrice?: number;
        paymentStatus?: string;
        paymentMethod?: string;
        paidAt?: string | null;
        freeOrder?: boolean;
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
      const isFreeApprovedOrder = Boolean(
        createBody.freeOrder ||
          createBody.paymentStatus === 'approved' ||
          createBody.paymentMethod === 'coupon_free'
      );
      const authoritativeTotal = Number(
        createBody.totalPrice ??
          calculateOrderPricing({
            packageType: submission.packageType,
            selectedToyIds: submission.selectedAddons,
            paymentMethod: submission.paymentMethod,
            coupon: null,
            config: storeConfig,
          }).total
      );
      const authoritativeSubtotal = Number(createBody.subtotalPrice ?? authoritativeTotal);
      const authoritativeAddons =
        Array.isArray(createBody.selectedAddons) && createBody.selectedAddons.length > 0
          ? createBody.selectedAddons
          : submission.selectedAddons;
      const authoritativeAccessory =
        typeof createBody.selectedAccessory === 'string' && createBody.selectedAccessory.trim()
          ? createBody.selectedAccessory.trim()
          : submission.selectedAccessory;
      const isCloud = Boolean(user && user.emailVerified);
      const paidAtIso = isFreeApprovedOrder
        ? createBody.paidAt || new Date().toISOString()
        : null;

      const newOrder: Order = {
        id: orderId,
        orderNumber: generateOrderNumber(),
        accessToken: createBody.accessToken,
        userId: user?.uid || 'guest_session',
        customerName: submission.customerName,
        customerEmail: submission.customerEmail,
        packageType: submission.packageType,
        pets: submission.pets,
        toys: authoritativeAddons,
        selectedAddons: authoritativeAddons,
        selectedAccessory: authoritativeAccessory,
        addonsTotal: Number(createBody.addonsTotal ?? 0),
        accessoryPrice: Number(createBody.accessoryPrice ?? 0),
        paymentMethod: isFreeApprovedOrder ? 'coupon_free' : submission.paymentMethod,
        paymentStatus: isFreeApprovedOrder ? 'approved' : 'pending',
        paymentId: createBody.pix?.paymentId,
        paidAt: paidAtIso,
        pix: createBody.pix,
        checkoutUrl: createBody.checkoutUrl,
        generationAttempts: 0,
        maxGenerationAttempts: 3,
        status: 'queued',
        pipelineStep: 0,
        subtotal: authoritativeSubtotal,
        couponCode: createBody.couponCode || submission.couponCode || undefined,
        discountAmount: Number(createBody.couponDiscount ?? 0),
        pixDiscountAmount: Number(createBody.pixDiscount ?? 0),
        totalAmount: authoritativeTotal,
        palette: DEFAULT_PALETTES[submission.pets[0].animalType],
        secondaryPalette: submission.packageType === 'duo' ? SECONDARY_DUO_PALETTE : undefined,
        approvedPreviews: submission.approvedPreviews,
        createdAtIso: new Date().toISOString(),
        isLocalDemo: !isCloud,
        photoUrls: submission.photos.map((p) => ({ name: p.name, url: p.dataUrl })),
      };

      const cachedPhotos = submission.photos.map((p) => ({
        mimeType: p.mimeType,
        base64: p.base64,
      }));
      // Cache base64 photos & approved preview visual anchors so Sheet 1 reuses the exact approved preview after payment
      orderPhotosRef.current.set(orderId, cachedPhotos);
      if (submission.approvedPreviews) {
        orderPreviewAnchorsRef.current.set(orderId, submission.approvedPreviews);
        saveOrderPreviewAnchors(orderId, submission.approvedPreviews);
      }

      if (isCloud) {
        try {
          await createCloudOrder(newOrder, null);
        } catch (err) {
          console.warn('Optional secondary order sync skipped:', err);
        }
      }

      setUserOrders((prev) => [newOrder, ...prev.filter((o) => o.id !== orderId)]);
      setActiveOrderId(orderId);
      setView('orders');
      window.scrollTo({ top: 0, behavior: 'smooth' });

      // For 100% free courtesy coupons approved directly on server, start sprite pipeline immediately.
      // For paid orders, NEVER run AI generation pipeline before Mercado Pago confirms payment!
      if (isFreeApprovedOrder && !startedPipelineOrderIdsRef.current.has(orderId)) {
        startedPipelineOrderIdsRef.current.add(orderId);
        void runAiGenerationPipeline(newOrder, cachedPhotos, isCloud);
      }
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
    if (generatingOrderId === order.id) return;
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

  const handleStartConfiguratorFromHero = (draft?: QuickStartDraft) => {
    if (draft) {
      setQuickStartDraft(draft);
    }
    navigate('configurator');
  };

  const scrollToHomeSection = (sectionId: 'como-funciona' | 'galeria') => {
    setCheckoutError(null);
    if (view !== 'home') {
      setView('home');
      window.setTimeout(() => {
        document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    } else {
      document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  // Dedicated full-screen Web App / PWA route (/pwa/:token) — hides all store chrome & demo pet
  if (pwaRouteToken) {
    return <PetPwaPage token={pwaRouteToken} />;
  }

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
    <div className="min-h-screen flex flex-col bg-[#FAF5EB] text-[#2A211C]">
      {/* Slim Dismissible Promotional Banner */}
      {storeConfig.announcementEnabled &&
        storeConfig.announcementText.trim().length > 0 &&
        !bannerDismissed && (
          <div className="bg-[#2A211C] text-[#FAF5EB] text-xs px-4 py-2 flex items-center justify-center gap-4">
            <p className="truncate">{storeConfig.announcementText}</p>
            <button
              type="button"
              onClick={() => setBannerDismissed(true)}
              aria-label="Fechar aviso promocional"
              className="text-[#E6D6BE] hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              Fechar
            </button>
          </div>
        )}

      {/* Cozy Editorial 3-Zone Top Header */}
      <header className="sticky top-0 z-30 bg-[#FCF8F0]/95 backdrop-blur-md border-b border-[#ECE2D0]">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-6">
          {/* Brand Emblem + Name */}
          <button
            type="button"
            onClick={() => navigate('home')}
            className="flex items-center gap-2 bg-transparent border-0 p-0 cursor-pointer whitespace-nowrap shrink-0"
          >
            <span className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-[#F6EAD7] border border-[#E7D8BE] flex items-center justify-center overflow-hidden shadow-2xs shrink-0">
              <img
                src="/demo-pets/cao/idle1.png"
                alt=""
                aria-hidden="true"
                className="pixel-art w-7 h-7 sm:w-8 sm:h-8 object-contain"
              />
            </span>
            <span className="font-display text-sm sm:text-lg font-extrabold tracking-tight text-[#2A211C]">
              {storeConfig.brandName}
            </span>
          </button>

          {/* Navigation Links */}
          <nav
            aria-label="Navegação principal"
            className="flex items-center gap-3 sm:gap-5 lg:gap-6 text-xs sm:text-sm font-medium"
          >
            <button
              type="button"
              onClick={() => navigate('home')}
              className={`whitespace-nowrap shrink-0 py-1.5 transition-colors cursor-pointer ${
                view === 'home'
                  ? 'text-[#2A211C] font-bold border-b-2 border-[#E06D4D]'
                  : 'text-[#63564D] hover:text-[#2A211C]'
              }`}
            >
              Início
            </button>
            <button
              type="button"
              onClick={() => navigate('configurator')}
              className={`whitespace-nowrap shrink-0 py-1.5 transition-colors cursor-pointer ${
                view === 'configurator'
                  ? 'text-[#2A211C] font-bold border-b-2 border-[#E06D4D]'
                  : 'text-[#63564D] hover:text-[#2A211C]'
              }`}
            >
              Criar<span className="hidden sm:inline"> Meu Pet</span>
            </button>
            <button
              type="button"
              onClick={() => scrollToHomeSection('como-funciona')}
              className="hidden md:inline-block whitespace-nowrap shrink-0 py-1.5 text-[#63564D] hover:text-[#2A211C] transition-colors cursor-pointer"
            >
              Como Funciona
            </button>
            <button
              type="button"
              onClick={() => scrollToHomeSection('galeria')}
              className="hidden lg:inline-block whitespace-nowrap shrink-0 py-1.5 text-[#63564D] hover:text-[#2A211C] transition-colors cursor-pointer"
            >
              Galeria de Bichinhos
            </button>
            <button
              type="button"
              onClick={() => navigate('orders')}
              className={`whitespace-nowrap shrink-0 py-1.5 transition-colors cursor-pointer ${
                view === 'orders'
                  ? 'text-[#2A211C] font-bold border-b-2 border-[#E06D4D]'
                  : 'text-[#63564D] hover:text-[#2A211C]'
              }`}
            >
              <span className="hidden sm:inline">Meus </span>Pedidos{userOrders.length > 0 ? ` (${userOrders.length})` : ''}
            </button>
          </nav>

          {/* Right CTA + Account Icon */}
          <div className="hidden sm:flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => navigate('configurator')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#E06D4D] hover:bg-[#CC5B3C] rounded-xl transition-colors shadow-[0_4px_14px_rgba(224,109,77,0.28)] whitespace-nowrap shrink-0 cursor-pointer"
            >
              Personalizar Agora
              <Sparkles className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                if (user) {
                  navigate('orders');
                } else {
                  void handleSignIn();
                }
              }}
              aria-label={user ? `Conta de ${user.displayName || user.email} — ver Meus Pedidos` : 'Entrar com Google'}
              title={user ? `${user.displayName || user.email} (Meus Pedidos)` : 'Entrar com Google'}
              className="w-9 h-9 rounded-full bg-[#F6EAD7] border border-[#E6D6BE] text-[#5A4636] hover:border-[#E06D4D] hover:text-[#2A211C] flex items-center justify-center overflow-hidden transition-colors cursor-pointer shrink-0"
            >
              {user?.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName || 'Perfil'}
                  className="w-full h-full object-cover"
                />
              ) : (
                <UserIcon className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 pb-28">
        {view === 'home' && (
          <StorefrontHero
            config={storeConfig}
            selectedDemoPetId={selectedDemoPetId}
            onSelectDemoPet={setSelectedDemoPetId}
            onStartConfigurator={handleStartConfiguratorFromHero}
          />
        )}

        {view === 'configurator' && (
          <PetConfigurator
            config={storeConfig}
            user={user}
            initialDraft={quickStartDraft}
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
            generatingOrderId={generatingOrderId}
            onCancelOrder={handleCancelOrder}
            cancellingOrderId={cancellingOrderId}
            cancelOrderError={cancelOrderError}
            onRemoveOrderAndStartNew={handleRemoveOrderAndStartNew}
          />
        )}
      </main>

      {/* Quiet Editorial Cozy Footer — zero public admin links; discreet 5-click shortcut on logo */}
      <footer className="border-t border-[#ECE2D0] bg-[#FFFDF9]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 pb-24 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[#63564D]">
          <div>
            <p
              onClick={handleFooterBrandClick}
              className="font-display font-bold text-sm text-[#2A211C] select-none"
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

      {/* Synced Live Interactive Floating Pet (hidden on Orders view so it never covers status/error/download UI) */}
      {view !== 'orders' && (
        <LiveDesktopPet
          selectedPetId={selectedDemoPetId}
          onSelectPet={setSelectedDemoPetId}
        />
      )}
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
