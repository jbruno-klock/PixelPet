export type PackageType = 'individual' | 'duo';

export type AnimalTypeId =
  | 'cachorro'
  | 'gato'
  | 'passaro'
  | 'peixe'
  | 'reptil'
  | 'coelho'
  | 'hamster'
  | 'outro';

export type LocomotionType = 'quadruped' | 'hopper' | 'flyer' | 'crawler' | 'aquatic';
export type ToyStyle = 'ball_yarn' | 'ball_tennis' | 'seed_treat' | 'bubble_orb' | 'insect_toy';
export type MoveParticleType = 'dust' | 'bubbles' | 'feathers_notes';

export interface SpeciesSounds {
  happy: string;
  angry: string;
  tap: string;
  action: string;
}

export interface SpeciesPoseOverrides {
  idle?: string;
  walk?: string;
  run?: string;
  sleep?: string;
  fall?: string;
  screenTap?: string;
  stretch?: string;
  happy?: string;
  hiss?: string;
  jump?: string;
}

export interface SpeciesProfile {
  speciesLabel: string;
  locomotionType: LocomotionType;
  anatomySummary: string;
  speedMultiplier: number;
  canJumpHigh: boolean;
  toyStyle: ToyStyle;
  toyLabelPt: string;
  moveParticle: MoveParticleType;
  sounds: SpeciesSounds;
  poseOverrides: SpeciesPoseOverrides;
}

export type PersonalityId =
  | 'carinhoso'
  | 'brabo'
  | 'eletrico'
  | 'dorminhoco'
  | 'personalizado';

export type PaymentMethod = 'pix' | 'card';
export type OrderPaymentMethod = PaymentMethod | 'coupon_free';
export type PaymentStatus =
  | 'pending'
  | 'approved'
  | 'paid'
  | 'rejected'
  | 'cancelled'
  | 'refunded';

export interface PixPaymentInfo {
  paymentId: string;
  qrCode: string;
  qrCodeBase64: string;
  ticketUrl?: string;
  expiresAt?: string | null;
}
export type OrderStatus =
  | 'queued'
  | 'analyzing'
  | 'generating'
  | 'cleaning'
  | 'packaging'
  | 'ready'
  | 'error'
  | 'cancelled'
  | 'refunded';

export type DiscountType = 'percentage' | 'fixed';

export interface PricingConfig {
  individualPrice: number;
  duoPrice: number;
  pixDiscountPercent: number;
  currency?: string;
}

export interface CatalogItem {
  id: string;
  label: string;
  description?: string;
  price?: number;
  isNone?: boolean;
  enabled: boolean;
}

export interface StoreAddonConfigItem {
  id: string;
  name: string;
  description: string;
  price: number;
  active: boolean;
  included?: boolean;
  isBundle?: boolean;
}

export interface StoreAccessoryConfigItem {
  id: string;
  name: string;
  price: number;
  active: boolean;
  isNone?: boolean;
}

export interface ToyCatalogItem extends CatalogItem {
  price: number;
  includedByDefault?: boolean;
  isBundle?: boolean;
}

export interface PersonalityCatalogItem extends CatalogItem {
  tagline: string;
  sprites: string[];
  speedMultiplier: number;
}

export interface StoreConfig {
  brandName: string;
  heroTitle: string;
  heroSubtitle: string;
  heroCtaText: string;
  announcementEnabled: boolean;
  announcementText: string;
  supportEmail: string;
  supportWhatsapp: string;
  footerNote: string;
  pricing: PricingConfig;
  animalTypes: CatalogItem[];
  accessories: CatalogItem[];
  personalities: PersonalityCatalogItem[];
  toys: ToyCatalogItem[];
  acceptingOrders?: boolean;
  updatedAt?: string | unknown;
  updatedBy?: string;
}

export interface PetPalette {
  primary: string;
  secondary: string;
  accent: string;
  belly: string;
  outline: string;
  eyes: string;
  nose: string;
  collar: string;
  pattern: 'solid' | 'tabby' | 'spotted' | 'tuxedo' | 'calico';
}

export type PetSizeId = 'pequeno' | 'medio' | 'grande';

export interface PetConfigInput {
  name: string;
  animalType: AnimalTypeId;
  customAnimalLabel?: string;
  size?: PetSizeId;
  accessories: string[];
  personality: PersonalityId;
  customDescription: string;
  photoCount: number;
}

export interface Coupon {
  code: string;
  description: string;
  discountType: DiscountType;
  discountValue: number;
  minOrderAmount: number;
  maxUses: number; // 0 = unlimited
  usedCount: number;
  totalDiscountGiven: number;
  active: boolean;
  expiresAt: string; // YYYY-MM-DD or ''
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type SpriteSheetKind =
  | 'primary'
  | 'walk'
  | 'gallop'
  | 'secondary'
  | 'tertiary'
  | 'base_core_a'
  | 'base_core_b'
  | 'base_tap'
  | 'base_walk'
  | 'base_walk_a'
  | 'base_walk_b'
  | 'base_run'
  | 'base_run_a'
  | 'base_run_b'
  | 'personality'
  | 'tumble';

export interface GeneratedSpriteAsset {
  name: string;
  width: number;
  height: number;
  bottomY: number;
  dataUrl: string;
  sheet: SpriteSheetKind;
}

export interface SpritePipelineMetrics {
  frameWidth: number;
  frameHeight: number;
  bottomY: number;
  appliedScale: number;
  spriteCount: number;
  detectedBgHex: string;
  detectedIslands?: number;
  splitCount?: number;
}

export interface RawSpriteSheetPreview {
  sheet: SpriteSheetKind;
  label: string;
  dataUrl: string;
  model?: string;
  detectedIslands?: number;
  expectedCount?: number;
  detectedBgHex?: string;
}

export type CustomActionMotionType =
  | 'stationary'
  | 'roll'
  | 'hop'
  | 'dart'
  | 'fly_loop'
  | 'float_spin'
  | 'tremble';

export interface CustomActionDef {
  id: 'custom1' | 'custom2' | 'custom3';
  label: string;
  frame1Prompt: string;
  frame2Prompt: string;
  motionType: CustomActionMotionType;
  reactionText: string;
  triggerOnPet: boolean;
}

export interface ApprovedPetPreview {
  previewId: string;
  spriteDataUrl: string;
  anchorBase64: string;
  anchorMimeType: string;
  width: number;
  height: number;
  generatedAtIso?: string;
}

export interface OrderApprovedPreviews {
  pet1?: ApprovedPetPreview;
  pet2?: ApprovedPetPreview;
}

export interface PipelineQueueProgress {
  currentIndex: number;
  totalSheets: number;
  currentSheetKey: string;
  currentSheetLabel: string;
  phase: 'generating' | 'cropping' | 'retrying' | 'done';
}

export interface Order {
  id: string;
  orderNumber: string;
  userId: string;
  customerName: string;
  customerEmail: string;
  packageType: PackageType;
  pets: PetConfigInput[];
  toys: string[];
  selectedAddons?: string[];
  selectedAccessory?: string;
  addonsTotal?: number;
  accessoryPrice?: number;
  paymentMethod: OrderPaymentMethod;
  paymentStatus: PaymentStatus;
  status: OrderStatus;
  pipelineStep: number; // 0..5
  pipelineStatusMessage?: string;
  pipelineQueueProgress?: PipelineQueueProgress;
  subtotal: number;
  couponCode?: string;
  discountAmount: number;
  pixDiscountAmount: number;
  totalAmount: number;
  characterSheet?: string;
  speciesProfile?: SpeciesProfile;
  secondarySpeciesProfile?: SpeciesProfile;
  visualTraits?: string[];
  customActions?: CustomActionDef[];
  secondaryVisualTraits?: string[];
  secondaryCustomActions?: CustomActionDef[];
  palette?: PetPalette;
  secondaryPalette?: PetPalette;
  approvedPreviews?: OrderApprovedPreviews;
  generatedSprites?: {
    pet1: GeneratedSpriteAsset[];
    pet2?: GeneratedSpriteAsset[];
    extras?: GeneratedSpriteAsset[];
  };
  rawSheets?: {
    pet1: RawSpriteSheetPreview[];
    pet2?: RawSpriteSheetPreview[];
  };
  spriteMetrics?: SpritePipelineMetrics;
  reprocessCount?: number;
  errorMessage?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdAtIso?: string;
  isLocalDemo?: boolean;
  photoUrls?: Array<{ name: string; url: string }>;
  accessToken?: string;
  paymentId?: string;
  paidAt?: string | null;
  pix?: PixPaymentInfo;
  checkoutUrl?: string;
  generationAttempts?: number;
  maxGenerationAttempts?: number;
  paymentReturnState?: 'success' | 'pending' | 'failure' | null;
  pwaToken?: string | null;
}

export type HiddenAdminOrderStatus =
  | 'aguardando_pagamento'
  | 'pago'
  | 'gerando_sprites'
  | 'pronto'
  | 'enviado'
  | 'cancelado';

export type SupabasePlanType = '1_pet' | '2_pets';

export interface HiddenAdminOrder {
  id: string;
  customerName: string;
  customerEmail: string;
  customerWhatsapp: string;
  planType: SupabasePlanType;
  subtotalPrice?: number | null;
  couponCode?: string | null;
  discountAmount?: number;
  totalPrice: number;
  petName: string;
  petSpecies: string;
  petSize: string;
  petPersonality: string;
  petNotes: string;
  secondPetName: string | null;
  secondPetSpecies: string | null;
  secondPetPersonality: string | null;
  secondPetNotes: string | null;
  photoPaths: string[];
  status: HiddenAdminOrderStatus;
  adminNotes: string;
  createdAtIso: string;
  paymentStatus?: string;
  paymentMethod?: string;
  paymentId?: string | null;
  paidAt?: string | null;
  generationAttempts?: number;
  maxGenerationAttempts?: number;
  pwaToken?: string | null;
}

export interface SupabaseOrderInsertPayload {
  customer_name: string;
  customer_email: string;
  customer_whatsapp: string;
  plan_type: SupabasePlanType;
  total_price: number;
  pet_name: string;
  pet_species: string;
  pet_size: string;
  pet_personality: string;
  pet_notes: string;
  second_pet_name: string | null;
  second_pet_species: string | null;
  second_pet_personality: string | null;
  second_pet_notes: string | null;
  photo_paths: string[];
  status: 'aguardando_pagamento';
}

export interface HiddenAdminQuickSettings {
  priceOnePet: number;
  priceTwoPets: number;
  pixDiscountPercent?: number;
  acceptingOrders: boolean;
  addonsConfig?: StoreAddonConfigItem[];
  accessoriesConfig?: StoreAccessoryConfigItem[];
}

export type SupabaseCouponDiscountType = 'percent' | 'fixed';
export type CouponAppliesTo = 'all' | '1_pet' | '2_pets';
export type CouponDynamicStatus = 'active' | 'paused' | 'exhausted' | 'expired';

export interface SupabaseDiscountCoupon {
  id: string;
  code: string;
  description: string;
  discountType: SupabaseCouponDiscountType;
  discountValue: number;
  appliesTo: CouponAppliesTo;
  minOrderValue: number;
  maxUses: number | null;
  usedCount: number;
  expiresAt: string | null;
  active: boolean;
  createdAt?: string | null;
}

export interface SupabaseCouponFormInput {
  code: string;
  description: string;
  discountType: SupabaseCouponDiscountType;
  discountValue: number;
  appliesTo: CouponAppliesTo;
  minOrderValue: number;
  maxUses: number | null;
  expiresAt: string | null;
  active: boolean;
}

export interface CouponValidateApiResponse {
  valid: boolean;
  code: string;
  discountType: SupabaseCouponDiscountType | null;
  discountValue: number;
  basePrice: number;
  discountAmount: number;
  finalPrice: number;
  message: string;
  error?: string;
}

export interface HiddenAdminMetrics {
  totalOrders: number;
  pendingOrders: number;
  totalRevenue: number;
  monthlyRevenue: number;
}

export interface AdminUserRecord {
  uid: string;
  email: string;
  displayName?: string;
  role: 'admin';
  createdAt?: unknown;
}

export interface PriceBreakdown {
  basePrice: number;
  toysTotal: number;
  accessoriesTotal?: number;
  subtotal: number;
  couponDiscount: number;
  pixDiscount: number;
  total: number;
}

export interface CouponValidationResult {
  valid: boolean;
  reason?: string;
  discountAmount: number;
}

export interface SalesSummary {
  totalOrders: number;
  paidOrders: number;
  grossRevenue: number;
  totalDiscounts: number;
  netRevenue: number;
  averageTicket: number;
  duoSharePercent: number;
  couponUsageRatePercent: number;
  byAnimal: Array<{ animal: string; count: number }>;
  byPersonality: Array<{ personality: string; count: number }>;
  dailyRevenue: Array<{ date: string; revenue: number; orders: number }>;
}
