import type { SupabaseClient } from '@supabase/supabase-js';

export type CouponPlanType = '1_pet' | '2_pets';
export type CouponAppliesTo = 'all' | '1_pet' | '2_pets';
export type CouponDiscountType = 'percent' | 'fixed';

export interface DiscountCouponRow {
  id?: string;
  code: string;
  description?: string | null;
  discount_type: string;
  discount_value: number | string;
  applies_to?: string | null;
  min_order_value?: number | string | null;
  max_uses?: number | string | null;
  used_count?: number | string | null;
  expires_at?: string | null;
  active: boolean;
}

export interface CouponValidationOutput {
  valid: boolean;
  code: string;
  discountType: CouponDiscountType | null;
  discountValue: number;
  basePrice: number;
  discountAmount: number;
  finalPrice: number;
  message: string;
}

export interface FinalOrderTotals {
  subtotalPrice: number;
  couponDiscount: number;
  afterCouponPrice: number;
  pixDiscountPercent: number;
  pixDiscount: number;
  totalDiscountAmount: number;
  totalPrice: number;
}

export function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function formatBRLSimple(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `R$ ${safe.toFixed(2).replace('.', ',')}`;
}

export function normalizeCouponCode(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '')
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 40);
}

export function normalizePlanType(raw: unknown): CouponPlanType {
  const val = String(raw ?? '')
    .trim()
    .toLowerCase();
  return val === '2_pets' || val === 'duo' ? '2_pets' : '1_pet';
}

export function normalizeAppliesTo(raw: unknown): CouponAppliesTo {
  const val = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (val === '1_pet' || val === 'individual') return '1_pet';
  if (val === '2_pets' || val === 'duo') return '2_pets';
  return 'all';
}

export function resolvePixDiscountPercent(raw: unknown, fallback = 5): number {
  if (raw === undefined || raw === null || raw === '') {
    return fallback;
  }
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return roundCurrency(Math.min(90, Math.max(0, num)));
}

function parseCouponExpiration(raw: string | null | undefined): Date | null {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return null;
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? `${trimmed}T23:59:59.999Z` : trimmed;
  const dt = new Date(iso);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

export function validateCouponRecord(
  coupon: DiscountCouponRow | null | undefined,
  params: {
    code: string;
    planType: CouponPlanType;
    basePrice: number;
    nowDate?: Date;
  }
): CouponValidationOutput {
  const basePrice = roundCurrency(Math.max(0, Number(params.basePrice) || 0));
  const normalizedCode = normalizeCouponCode(params.code);
  const nowDate = params.nowDate || new Date();

  const fail = (message: string, code = normalizedCode): CouponValidationOutput => ({
    valid: false,
    code,
    discountType: null,
    discountValue: 0,
    basePrice,
    discountAmount: 0,
    finalPrice: basePrice,
    message,
  });

  if (!normalizedCode) {
    return fail('Digite um código de cupom válido.', '');
  }

  if (!coupon) {
    return fail('Cupom não encontrado ou inválido.');
  }

  const canonicalCode = normalizeCouponCode(coupon.code) || normalizedCode;

  if (coupon.active !== true) {
    return fail('Este cupom está pausado ou inativo no momento.', canonicalCode);
  }

  const expiresAtDate = parseCouponExpiration(coupon.expires_at);
  if (expiresAtDate && nowDate.getTime() > expiresAtDate.getTime()) {
    return fail('Este cupom expirou e não pode mais ser utilizado.', canonicalCode);
  }

  const maxUses =
    coupon.max_uses === null || coupon.max_uses === undefined || coupon.max_uses === ''
      ? null
      : Number(coupon.max_uses);
  const usedCount = Math.max(0, Number(coupon.used_count ?? 0) || 0);
  if (maxUses !== null && Number.isFinite(maxUses) && maxUses > 0 && usedCount >= maxUses) {
    return fail('Este cupom atingiu o limite máximo de usos.', canonicalCode);
  }

  const appliesTo = normalizeAppliesTo(coupon.applies_to);
  if (appliesTo !== 'all' && appliesTo !== params.planType) {
    const planMsg =
      appliesTo === '2_pets'
        ? 'Este cupom é válido apenas para o Pacote Dupla (2 Pets).'
        : 'Este cupom é válido apenas para o Pacote Individual (1 Pet).';
    return fail(planMsg, canonicalCode);
  }

  const minOrderValue = roundCurrency(Math.max(0, Number(coupon.min_order_value ?? 0) || 0));
  if (minOrderValue > 0 && basePrice + 0.0001 < minOrderValue) {
    return fail(
      `Pedido mínimo de ${formatBRLSimple(minOrderValue)} para aplicar este cupom.`,
      canonicalCode
    );
  }

  const rawType = String(coupon.discount_type || '')
    .trim()
    .toLowerCase();
  const discountType: CouponDiscountType = rawType === 'fixed' ? 'fixed' : 'percent';
  const rawVal = Number(coupon.discount_value ?? 0);

  if (!Number.isFinite(rawVal) || rawVal <= 0) {
    return fail('Configuração de desconto deste cupom é inválida.', canonicalCode);
  }

  const discountValue =
    discountType === 'percent'
      ? roundCurrency(Math.min(100, Math.max(0, rawVal)))
      : roundCurrency(Math.max(0, rawVal));

  const rawDiscount =
    discountType === 'percent' ? (basePrice * discountValue) / 100 : discountValue;
  const discountAmount = roundCurrency(Math.min(basePrice, Math.max(0, rawDiscount)));
  const finalPrice = Math.max(0, roundCurrency(basePrice - discountAmount));

  const message =
    finalPrice <= 0
      ? `Cupom ${canonicalCode} aplicado! Desconto de 100% — pedido gratuito.`
      : discountType === 'percent'
        ? `Cupom ${canonicalCode} aplicado (${discountValue}% OFF · -${formatBRLSimple(discountAmount)}).`
        : `Cupom ${canonicalCode} aplicado (-${formatBRLSimple(discountAmount)}).`;

  return {
    valid: true,
    code: canonicalCode,
    discountType,
    discountValue,
    basePrice,
    discountAmount,
    finalPrice,
    message,
  };
}

export async function validateAndCalculateCoupon(params: {
  supabase: SupabaseClient;
  code: string;
  planType: CouponPlanType;
  basePrice: number;
  nowDate?: Date;
}): Promise<CouponValidationOutput> {
  const normalizedCode = normalizeCouponCode(params.code);
  const basePrice = roundCurrency(Math.max(0, Number(params.basePrice) || 0));

  if (!normalizedCode) {
    return {
      valid: false,
      code: '',
      discountType: null,
      discountValue: 0,
      basePrice,
      discountAmount: 0,
      finalPrice: basePrice,
      message: 'Digite um código de cupom válido.',
    };
  }

  const { data: coupon, error } = await params.supabase
    .from('discount_coupons')
    .select(
      'id, code, description, discount_type, discount_value, applies_to, min_order_value, max_uses, used_count, expires_at, active'
    )
    .eq('code', normalizedCode)
    .maybeSingle();

  if (error) {
    console.error('coupons.validateAndCalculateCoupon DB error:', error);
    return {
      valid: false,
      code: normalizedCode,
      discountType: null,
      discountValue: 0,
      basePrice,
      discountAmount: 0,
      finalPrice: basePrice,
      message: 'Não foi possível validar o cupom no momento. Tente novamente.',
    };
  }

  return validateCouponRecord(coupon as DiscountCouponRow | null, {
    code: normalizedCode,
    planType: params.planType,
    basePrice,
    nowDate: params.nowDate,
  });
}

export async function consumeCouponUse(
  supabase: SupabaseClient,
  code: string
): Promise<boolean> {
  const normalizedCode = normalizeCouponCode(code);
  if (!normalizedCode) return false;

  const { data, error } = await supabase.rpc('consume_coupon_use', {
    p_code: normalizedCode,
  });

  if (error) {
    console.error('consume_coupon_use RPC error:', error);
    return false;
  }

  return data === true;
}

export function calculateFinalOrderTotals(params: {
  basePrice: number;
  couponDiscount: number;
  paymentMethod: 'pix' | 'card';
  pixDiscountPercent: number;
}): FinalOrderTotals {
  const subtotalPrice = roundCurrency(Math.max(0, Number(params.basePrice) || 0));
  const couponDiscount = roundCurrency(
    Math.min(subtotalPrice, Math.max(0, Number(params.couponDiscount) || 0))
  );
  const afterCouponPrice = Math.max(0, roundCurrency(subtotalPrice - couponDiscount));
  const effectivePixPct =
    params.paymentMethod === 'pix' && afterCouponPrice > 0
      ? Math.min(90, Math.max(0, Number(params.pixDiscountPercent) || 0))
      : 0;
  const pixDiscount = roundCurrency((afterCouponPrice * effectivePixPct) / 100);
  const totalPrice = Math.max(0, roundCurrency(afterCouponPrice - pixDiscount));
  const totalDiscountAmount = roundCurrency(Math.max(0, subtotalPrice - totalPrice));

  return {
    subtotalPrice,
    couponDiscount,
    afterCouponPrice,
    pixDiscountPercent: effectivePixPct,
    pixDiscount,
    totalDiscountAmount,
    totalPrice,
  };
}
