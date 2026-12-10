import type {
  Coupon,
  CouponValidationResult,
  Order,
  PackageType,
  PaymentMethod,
  PriceBreakdown,
  SalesSummary,
  StoreConfig,
} from '../types';

export function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatBRL(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(Number.isFinite(value) ? value : 0);
}

export function normalizeCouponCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
}

function normalizeLegacyToyAlias(rawId: string): string {
  const k = rawId.trim().toLowerCase();
  if (k === 'bolinha') return 'ball';
  if (k === 'ratinho') return 'mouse';
  if (k === 'borboleta') return 'butterfly';
  if (k === 'pacote_completo') return 'bundle';
  return k;
}

export function calculateToysTotal(selectedToyIds: string[], config: StoreConfig): number {
  if (!selectedToyIds.length) return 0;
  const normalizedSet = new Set(selectedToyIds.map((id) => normalizeLegacyToyAlias(id)));
  const bundle = config.toys.find(
    (t) => t.isBundle && t.enabled && normalizedSet.has(normalizeLegacyToyAlias(t.id))
  );
  if (bundle) {
    return roundCurrency(Math.max(0, bundle.price));
  }
  const sum = Array.from(normalizedSet).reduce((acc, normId) => {
    const toy = config.toys.find((t) => normalizeLegacyToyAlias(t.id) === normId && t.enabled);
    if (!toy || toy.includedByDefault) return acc;
    return acc + Math.max(0, toy.price);
  }, 0);
  return roundCurrency(sum);
}

export function validateCouponForSubtotal(
  coupon: Coupon | null | undefined,
  subtotal: number,
  nowDate: Date = new Date()
): CouponValidationResult {
  if (!coupon) {
    return { valid: false, reason: 'Cupom não encontrado.', discountAmount: 0 };
  }
  if (!coupon.active) {
    return { valid: false, reason: 'Este cupom está desativado.', discountAmount: 0 };
  }
  if (coupon.expiresAt && coupon.expiresAt.trim().length > 0) {
    const expiry = new Date(`${coupon.expiresAt.trim()}T23:59:59Z`);
    if (!Number.isNaN(expiry.getTime()) && nowDate.getTime() > expiry.getTime()) {
      return { valid: false, reason: 'Este cupom expirou.', discountAmount: 0 };
    }
  }
  if (coupon.maxUses > 0 && coupon.usedCount >= coupon.maxUses) {
    return { valid: false, reason: 'Limite de usos deste cupom atingido.', discountAmount: 0 };
  }
  if (subtotal < coupon.minOrderAmount) {
    return {
      valid: false,
      reason: `Pedido mínimo de ${formatBRL(coupon.minOrderAmount)} para usar este cupom.`,
      discountAmount: 0,
    };
  }
  let discount = 0;
  if (coupon.discountType === 'percentage') {
    const pct = Math.min(100, Math.max(0, coupon.discountValue));
    discount = roundCurrency((subtotal * pct) / 100);
  } else {
    discount = roundCurrency(Math.min(subtotal, Math.max(0, coupon.discountValue)));
  }
  return { valid: true, discountAmount: discount };
}

export function calculateOrderPricing(params: {
  packageType: PackageType;
  selectedToyIds: string[];
  paymentMethod: PaymentMethod;
  coupon?: Coupon | null;
  config: StoreConfig;
  nowDate?: Date;
}): PriceBreakdown {
  const { packageType, selectedToyIds, paymentMethod, coupon, config, nowDate } = params;
  const basePrice = roundCurrency(
    packageType === 'duo' ? config.pricing.duoPrice : config.pricing.individualPrice
  );
  const toysTotal = calculateToysTotal(selectedToyIds, config);
  const subtotal = roundCurrency(basePrice + toysTotal);

  const couponResult = coupon
    ? validateCouponForSubtotal(coupon, subtotal, nowDate)
    : { valid: false, discountAmount: 0 };
  const couponDiscount = couponResult.valid ? couponResult.discountAmount : 0;

  const afterCoupon = Math.max(0, roundCurrency(subtotal - couponDiscount));
  const pixPct =
    paymentMethod === 'pix' ? Math.min(90, Math.max(0, config.pricing.pixDiscountPercent)) : 0;
  const pixDiscount = roundCurrency((afterCoupon * pixPct) / 100);
  const total = Math.max(0, roundCurrency(afterCoupon - pixDiscount));

  return {
    basePrice,
    toysTotal,
    subtotal,
    couponDiscount,
    pixDiscount,
    total,
  };
}

export function extractOrderDateKey(order: Order): string {
  if (order.createdAtIso) {
    return order.createdAtIso.slice(0, 10);
  }
  const raw = order.createdAt as { toDate?: () => Date; seconds?: number } | string | undefined;
  if (raw && typeof raw === 'object' && typeof raw.toDate === 'function') {
    return raw.toDate().toISOString().slice(0, 10);
  }
  if (raw && typeof raw === 'object' && typeof raw.seconds === 'number') {
    return new Date(raw.seconds * 1000).toISOString().slice(0, 10);
  }
  if (typeof raw === 'string' && raw.length >= 10) {
    return raw.slice(0, 10);
  }
  return new Date().toISOString().slice(0, 10);
}

export function computeSalesSummary(orders: Order[]): SalesSummary {
  const validOrders = orders.filter((o) => o.status !== 'refunded' && o.paymentStatus !== 'refunded');
  const paidOrders = validOrders.filter((o) => o.paymentStatus === 'paid');

  const grossRevenue = roundCurrency(paidOrders.reduce((sum, o) => sum + (o.subtotal || 0), 0));
  const totalDiscounts = roundCurrency(
    paidOrders.reduce((sum, o) => sum + (o.discountAmount || 0) + (o.pixDiscountAmount || 0), 0)
  );
  const netRevenue = roundCurrency(paidOrders.reduce((sum, o) => sum + (o.totalAmount || 0), 0));
  const averageTicket = paidOrders.length > 0 ? roundCurrency(netRevenue / paidOrders.length) : 0;

  const duoCount = paidOrders.filter((o) => o.packageType === 'duo').length;
  const duoSharePercent =
    paidOrders.length > 0 ? Math.round((duoCount / paidOrders.length) * 100) : 0;

  const couponUsedCount = paidOrders.filter((o) => Boolean(o.couponCode && o.discountAmount > 0)).length;
  const couponUsageRatePercent =
    paidOrders.length > 0 ? Math.round((couponUsedCount / paidOrders.length) * 100) : 0;

  const animalMap = new Map<string, number>();
  const personalityMap = new Map<string, number>();
  const dailyMap = new Map<string, { revenue: number; orders: number }>();

  for (const order of paidOrders) {
    for (const pet of order.pets || []) {
      const animalKey = pet.animalType || 'outro';
      animalMap.set(animalKey, (animalMap.get(animalKey) || 0) + 1);
      const persKey = pet.personality || 'carinhoso';
      personalityMap.set(persKey, (personalityMap.get(persKey) || 0) + 1);
    }
    const dayKey = extractOrderDateKey(order);
    const prev = dailyMap.get(dayKey) || { revenue: 0, orders: 0 };
    dailyMap.set(dayKey, {
      revenue: roundCurrency(prev.revenue + (order.totalAmount || 0)),
      orders: prev.orders + 1,
    });
  }

  const byAnimal = Array.from(animalMap.entries())
    .map(([animal, count]) => ({ animal, count }))
    .sort((a, b) => b.count - a.count);

  const byPersonality = Array.from(personalityMap.entries())
    .map(([personality, count]) => ({ personality, count }))
    .sort((a, b) => b.count - a.count);

  const dailyRevenue = Array.from(dailyMap.entries())
    .map(([date, stats]) => ({ date, revenue: stats.revenue, orders: stats.orders }))
    .sort((a, b) => a.date.localeCompare(b.date));

  return {
    totalOrders: orders.length,
    paidOrders: paidOrders.length,
    grossRevenue,
    totalDiscounts,
    netRevenue,
    averageTicket,
    duoSharePercent,
    couponUsageRatePercent,
    byAnimal,
    byPersonality,
    dailyRevenue,
  };
}
