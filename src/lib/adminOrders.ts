import type {
  CouponAppliesTo,
  CouponDynamicStatus,
  HiddenAdminMetrics,
  HiddenAdminOrder,
  HiddenAdminOrderStatus,
  PackageType,
  PetConfigInput,
  SupabaseCouponDiscountType,
  SupabaseDiscountCoupon,
  SupabaseOrderInsertPayload,
  SupabasePlanType,
} from '../types';
import { formatBRL, normalizeCouponCode, roundCurrency } from './pricing';

export const SECRET_ADMIN_PATH = '/mostardafofinho';
export const SECRET_ADMIN_HASH = '#/mostardafofinho';

export const HIDDEN_ADMIN_STATUSES: Array<{
  value: HiddenAdminOrderStatus;
  label: string;
}> = [
  { value: 'aguardando_pagamento', label: 'Aguardando pagamento' },
  { value: 'pago', label: 'Pago' },
  { value: 'gerando_sprites', label: 'Gerando sprites' },
  { value: 'pronto', label: 'Pronto' },
  { value: 'enviado', label: 'Enviado' },
  { value: 'cancelado', label: 'Cancelado' },
];

export function isSecretAdminRoute(pathname: string, hash: string): boolean {
  const cleanPath = (pathname || '').trim().replace(/\/+$/, '').toLowerCase();
  const cleanHash = (hash || '').trim().replace(/\/+$/, '').toLowerCase();
  return cleanPath === SECRET_ADMIN_PATH || cleanHash === SECRET_ADMIN_HASH;
}

export function normalizeAdminOrderStatus(raw: unknown): HiddenAdminOrderStatus {
  const normalized = String(raw || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '_');

  switch (normalized) {
    case 'aguardando_pagamento':
    case 'pending':
    case 'awaiting_payment':
    case 'queued':
      return 'aguardando_pagamento';
    case 'pago':
    case 'paid':
    case 'approved':
      return 'pago';
    case 'gerando_sprites':
    case 'analyzing':
    case 'generating':
    case 'cleaning':
    case 'packaging':
    case 'processing':
      return 'gerando_sprites';
    case 'pronto':
    case 'ready':
    case 'done':
      return 'pronto';
    case 'enviado':
    case 'sent':
    case 'delivered':
    case 'shipped':
      return 'enviado';
    case 'cancelado':
    case 'canceled':
    case 'cancelled':
    case 'refunded':
      return 'cancelado';
    default:
      return 'aguardando_pagamento';
  }
}

export function getAdminStatusLabel(status: HiddenAdminOrderStatus): string {
  const found = HIDDEN_ADMIN_STATUSES.find((s) => s.value === status);
  return found ? found.label : 'Aguardando pagamento';
}

export interface AdminPaymentSyncUpdate {
  payment_status: 'approved' | 'cancelled' | 'pending';
  paid_at?: string;
}

/**
 * Keeps Supabase "payment_status" and "paid_at" strictly synchronized whenever
 * an admin changes the order "status" in the dashboard.
 */
export function derivePaymentSyncForAdminStatus(
  status: HiddenAdminOrderStatus,
  currentPaidAt?: string | null,
  nowIso: string = new Date().toISOString()
): AdminPaymentSyncUpdate {
  if (
    status === 'pago' ||
    status === 'gerando_sprites' ||
    status === 'pronto' ||
    status === 'enviado'
  ) {
    return currentPaidAt
      ? { payment_status: 'approved' }
      : { payment_status: 'approved', paid_at: nowIso };
  }
  if (status === 'cancelado') {
    return { payment_status: 'cancelled' };
  }
  return { payment_status: 'pending' };
}

const SAFE_DATA_IMAGE_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i;

export function isSafeImageUrl(url: string): boolean {
  const trimmed = (url || '').trim();
  if (!trimmed) return false;
  if (SAFE_DATA_IMAGE_RE.test(trimmed)) return true;
  if (trimmed.startsWith('blob:')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function sanitizeDownloadFilename(
  petName: string,
  index: number,
  urlOrPath?: string
): string {
  const safeBase =
    (petName || 'pet')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'pet';

  let ext = 'jpg';
  const hint = (urlOrPath || '').split('?')[0].toLowerCase();
  if (hint.includes('image/png') || hint.endsWith('.png')) ext = 'png';
  else if (hint.includes('image/webp') || hint.endsWith('.webp')) ext = 'webp';
  else if (hint.includes('image/gif') || hint.endsWith('.gif')) ext = 'gif';

  return `${safeBase}-foto-${index + 1}.${ext}`;
}

export function formatPetNotes(pet: PetConfigInput): string {
  const parts: string[] = [];
  const accs = (pet.accessories || []).filter((a) => a && a !== 'nenhum');
  if (accs.length > 0) {
    parts.push(`Acessórios: ${accs.join(', ')}`);
  }
  const desc = (pet.customDescription || '').trim();
  if (desc) {
    parts.push(desc);
  }
  return parts.join(' | ').slice(0, 1000);
}

export function buildSupabaseOrderInsertPayload(input: {
  customerName: string;
  customerEmail: string;
  customerWhatsapp: string;
  packageType: PackageType;
  totalPrice: number;
  pets: PetConfigInput[];
  photoPaths: string[];
}): SupabaseOrderInsertPayload {
  const pet1 = input.pets[0];
  const isTwoPets = input.packageType === 'duo';
  const pet2 = isTwoPets ? input.pets[1] : undefined;

  const planType: SupabasePlanType = isTwoPets ? '2_pets' : '1_pet';
  const species1 = (pet1?.customAnimalLabel || pet1?.animalType || 'gato').trim().slice(0, 80);
  const species2 = pet2
    ? (pet2.customAnimalLabel || pet2.animalType || 'gato').trim().slice(0, 80)
    : null;

  return {
    customer_name: input.customerName.trim().slice(0, 120),
    customer_email: input.customerEmail.trim().slice(0, 160),
    customer_whatsapp: input.customerWhatsapp.trim().slice(0, 40),
    plan_type: planType,
    total_price: roundCurrency(Math.max(0, Number(input.totalPrice) || 0)),
    pet_name: (pet1?.name || 'Pet').trim().slice(0, 80),
    pet_species: species1,
    pet_size: (pet1?.size || 'medio').trim().slice(0, 40),
    pet_personality: (pet1?.personality || 'carinhoso').trim().slice(0, 80),
    pet_notes: pet1 ? formatPetNotes(pet1) : '',
    second_pet_name: isTwoPets && pet2 ? pet2.name.trim().slice(0, 80) : null,
    second_pet_species: isTwoPets ? species2 : null,
    second_pet_personality: isTwoPets && pet2 ? pet2.personality.trim().slice(0, 80) : null,
    second_pet_notes: isTwoPets && pet2 ? formatPetNotes(pet2) : null,
    photo_paths: input.photoPaths.filter((p) => typeof p === 'string' && p.trim().length > 0),
    status: 'aguardando_pagamento',
  };
}

export function extractPhotoPaths(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter((item) => item.length > 0 && !item.includes('..') && !item.startsWith('/'));
}

export function normalizeSupabaseOrderRow(row: Record<string, unknown>): HiddenAdminOrder {
  const planRaw = String(row.plan_type || '').trim().toLowerCase();
  const planType: SupabasePlanType =
    planRaw === '2_pets' || planRaw === 'duo' || Boolean(row.second_pet_name)
      ? '2_pets'
      : '1_pet';

  const totalNum = Number(row.total_price ?? row.total_amount ?? 0);
  const subtotalRaw =
    row.subtotal_price !== undefined && row.subtotal_price !== null
      ? Number(row.subtotal_price)
      : null;
  const discountNum = Number(row.discount_amount ?? 0);
  const rawCouponCode =
    typeof row.coupon_code === 'string' && row.coupon_code.trim().length > 0
      ? row.coupon_code.trim().toUpperCase()
      : null;
  const createdRaw = String(row.created_at || '');
  const createdDate = createdRaw ? new Date(createdRaw) : new Date();
  const createdAtIso = Number.isNaN(createdDate.getTime())
    ? new Date().toISOString()
    : createdDate.toISOString();

  return {
    id: String(row.id ?? ''),
    customerName: String(row.customer_name || 'Cliente').trim(),
    customerEmail: String(row.customer_email || '').trim(),
    customerWhatsapp: String(row.customer_whatsapp || '').trim(),
    planType,
    subtotalPrice:
      subtotalRaw !== null && Number.isFinite(subtotalRaw) && subtotalRaw >= 0
        ? roundCurrency(subtotalRaw)
        : null,
    couponCode: rawCouponCode,
    discountAmount:
      Number.isFinite(discountNum) && discountNum > 0 ? roundCurrency(discountNum) : 0,
    totalPrice: Number.isFinite(totalNum) && totalNum >= 0 ? roundCurrency(totalNum) : 0,
    petName: String(row.pet_name || 'Pet').trim(),
    petSpecies: String(row.pet_species || 'Não informado').trim(),
    petSize: String(row.pet_size || 'medio').trim(),
    petPersonality: String(row.pet_personality || 'carinhoso').trim(),
    petNotes: String(row.pet_notes || '').trim(),
    secondPetName:
      planType === '2_pets' && row.second_pet_name ? String(row.second_pet_name).trim() : null,
    secondPetSpecies:
      planType === '2_pets' && row.second_pet_species
        ? String(row.second_pet_species).trim()
        : null,
    secondPetPersonality:
      planType === '2_pets' && row.second_pet_personality
        ? String(row.second_pet_personality).trim()
        : null,
    secondPetNotes:
      planType === '2_pets' && row.second_pet_notes ? String(row.second_pet_notes).trim() : null,
    photoPaths: extractPhotoPaths(row.photo_paths),
    status: normalizeAdminOrderStatus(row.status),
    adminNotes: String(row.admin_notes || '').trim(),
    createdAtIso,
    paymentStatus: row.payment_status ? String(row.payment_status).trim().toLowerCase() : undefined,
    paymentMethod: row.payment_method ? String(row.payment_method).trim().toLowerCase() : undefined,
    paymentId: row.payment_id ? String(row.payment_id).trim() : null,
    paidAt: row.paid_at ? String(row.paid_at) : null,
    generationAttempts:
      row.generation_attempts !== undefined && row.generation_attempts !== null
        ? Number(row.generation_attempts)
        : undefined,
    maxGenerationAttempts:
      row.max_generation_attempts !== undefined && row.max_generation_attempts !== null
        ? Number(row.max_generation_attempts)
        : undefined,
    pwaToken:
      typeof row.pwa_token === 'string' && row.pwa_token.trim().length > 0
        ? row.pwa_token.trim()
        : null,
  };
}

export function normalizeSupabaseCouponRow(row: Record<string, unknown>): SupabaseDiscountCoupon {
  const rawType = String(row.discount_type || '')
    .trim()
    .toLowerCase();
  const discountType: SupabaseCouponDiscountType = rawType === 'fixed' ? 'fixed' : 'percent';

  const rawApplies = String(row.applies_to || '')
    .trim()
    .toLowerCase();
  const appliesTo: CouponAppliesTo =
    rawApplies === '1_pet' ? '1_pet' : rawApplies === '2_pets' ? '2_pets' : 'all';

  const maxUsesRaw =
    row.max_uses === null || row.max_uses === undefined || row.max_uses === ''
      ? null
      : Number(row.max_uses);

  return {
    id: String(row.id ?? ''),
    code: normalizeCouponCode(String(row.code || '')),
    description: String(row.description || '').trim(),
    discountType,
    discountValue: roundCurrency(Math.max(0, Number(row.discount_value) || 0)),
    appliesTo,
    minOrderValue: roundCurrency(Math.max(0, Number(row.min_order_value) || 0)),
    maxUses:
      maxUsesRaw !== null && Number.isFinite(maxUsesRaw) && maxUsesRaw > 0
        ? Math.floor(maxUsesRaw)
        : null,
    usedCount: Math.max(0, Math.floor(Number(row.used_count) || 0)),
    expiresAt:
      typeof row.expires_at === 'string' && row.expires_at.trim().length > 0
        ? row.expires_at.trim()
        : null,
    active: row.active === true,
    createdAt: typeof row.created_at === 'string' ? row.created_at : null,
  };
}

export function getCouponDynamicStatus(
  coupon: Pick<SupabaseDiscountCoupon, 'active' | 'maxUses' | 'usedCount' | 'expiresAt'>,
  nowDate: Date = new Date()
): CouponDynamicStatus {
  if (coupon.expiresAt && coupon.expiresAt.trim().length > 0) {
    const trimmed = coupon.expiresAt.trim();
    const iso = /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? `${trimmed}T23:59:59.999Z` : trimmed;
    const expiry = new Date(iso);
    if (!Number.isNaN(expiry.getTime()) && nowDate.getTime() > expiry.getTime()) {
      return 'expired';
    }
  }
  if (coupon.maxUses !== null && coupon.maxUses > 0 && coupon.usedCount >= coupon.maxUses) {
    return 'exhausted';
  }
  if (!coupon.active) {
    return 'paused';
  }
  return 'active';
}

export function formatCouponDiscountSummary(
  coupon: Pick<SupabaseDiscountCoupon, 'discountType' | 'discountValue'>
): string {
  if (coupon.discountType === 'fixed') {
    return `${formatBRL(coupon.discountValue)} OFF`;
  }
  const formattedPct = Number.isInteger(coupon.discountValue)
    ? String(coupon.discountValue)
    : coupon.discountValue.toFixed(2).replace('.', ',');
  return `${formattedPct}% OFF`;
}

export function formatCouponAppliesToLabel(appliesTo: CouponAppliesTo): string {
  if (appliesTo === '1_pet') return 'Apenas 1 Pet';
  if (appliesTo === '2_pets') return 'Apenas 2 Pets';
  return 'Todos os planos';
}

export function computeHiddenAdminMetrics(
  orders: HiddenAdminOrder[],
  referenceDate: Date = new Date()
): HiddenAdminMetrics {
  const refYear = referenceDate.getFullYear();
  const refMonth = referenceDate.getMonth();

  let pendingOrders = 0;
  let totalRevenue = 0;
  let monthlyRevenue = 0;

  for (const order of orders) {
    if (
      order.status === 'aguardando_pagamento' ||
      order.status === 'pago' ||
      order.status === 'gerando_sprites'
    ) {
      pendingOrders += 1;
    }

    if (order.status !== 'cancelado') {
      const price = Number(order.totalPrice) || 0;
      totalRevenue += price;

      const dt = new Date(order.createdAtIso);
      if (
        !Number.isNaN(dt.getTime()) &&
        dt.getFullYear() === refYear &&
        dt.getMonth() === refMonth
      ) {
        monthlyRevenue += price;
      }
    }
  }

  return {
    totalOrders: orders.length,
    pendingOrders,
    totalRevenue: roundCurrency(totalRevenue),
    monthlyRevenue: roundCurrency(monthlyRevenue),
  };
}

export function createRapidClickDetector(requiredClicks = 5, windowMs = 2500) {
  let timestamps: number[] = [];

  return (nowMs: number = Date.now()): boolean => {
    timestamps = timestamps.filter((t) => nowMs - t <= windowMs);
    timestamps.push(nowMs);
    if (timestamps.length >= requiredClicks) {
      timestamps = [];
      return true;
    }
    return false;
  };
}
