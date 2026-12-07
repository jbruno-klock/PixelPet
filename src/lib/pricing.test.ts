import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateOrderPricing,
  calculateToysTotal,
  computeSalesSummary,
  normalizeCouponCode,
  validateCouponForSubtotal,
} from './pricing';
import { DEFAULT_STORE_CONFIG } from './defaults';
import type { Coupon, Order } from '../types';

const activePctCoupon: Coupon = {
  code: 'PIXEL15',
  description: '15% OFF',
  discountType: 'percentage',
  discountValue: 15,
  minOrderAmount: 30,
  maxUses: 100,
  usedCount: 10,
  totalDiscountGiven: 50,
  active: true,
  expiresAt: '2027-12-31',
};

const fixedCoupon: Coupon = {
  code: 'FIXO20',
  description: 'R$ 20 OFF',
  discountType: 'fixed',
  discountValue: 20,
  minOrderAmount: 50,
  maxUses: 2,
  usedCount: 1,
  totalDiscountGiven: 20,
  active: true,
  expiresAt: '2027-12-31',
};

test('normalizeCouponCode strips whitespace and invalid characters', () => {
  assert.equal(normalizeCouponCode('  pixel-15! '), 'PIXEL-15');
});

test('calculateToysTotal respects included toys and bundle override', () => {
  assert.equal(calculateToysTotal(['bolinha'], DEFAULT_STORE_CONFIG), 0);
  assert.equal(calculateToysTotal(['bolinha', 'ratinho', 'borboleta'], DEFAULT_STORE_CONFIG), 19.8);
  assert.equal(
    calculateToysTotal(['bolinha', 'ratinho', 'borboleta', 'pacote_completo'], DEFAULT_STORE_CONFIG),
    14.9
  );
});

test('validateCouponForSubtotal enforces active, expiry, maxUses, and minOrderAmount', () => {
  const now = new Date('2026-12-07T12:00:00Z');
  assert.equal(validateCouponForSubtotal({ ...activePctCoupon, active: false }, 50, now).valid, false);
  assert.equal(
    validateCouponForSubtotal({ ...activePctCoupon, expiresAt: '2026-01-01' }, 50, now).valid,
    false
  );
  assert.equal(
    validateCouponForSubtotal({ ...fixedCoupon, usedCount: 2 }, 60, now).valid,
    false
  );
  assert.equal(validateCouponForSubtotal(fixedCoupon, 40, now).valid, false);
  const ok = validateCouponForSubtotal(activePctCoupon, 100, now);
  assert.equal(ok.valid, true);
  assert.equal(ok.discountAmount, 15);
});

test('calculateOrderPricing applies coupon and Pix discount cleanly', () => {
  const now = new Date('2026-12-07T12:00:00Z');
  const result = calculateOrderPricing({
    packageType: 'duo',
    selectedToyIds: ['bolinha', 'ratinho'],
    paymentMethod: 'pix',
    coupon: activePctCoupon,
    config: DEFAULT_STORE_CONFIG,
    nowDate: now,
  });

  // Base 64.90 + ratinho 9.90 = 74.80
  assert.equal(result.basePrice, 64.9);
  assert.equal(result.toysTotal, 9.9);
  assert.equal(result.subtotal, 74.8);
  // 15% of 74.80 = 11.22 -> afterCoupon = 63.58
  assert.equal(result.couponDiscount, 11.22);
  // 5% Pix on 63.58 = 3.18 -> total = 60.40
  assert.equal(result.pixDiscount, 3.18);
  assert.equal(result.total, 60.4);
});

test('computeSalesSummary aggregates revenue, discounts, ticket, and excludes refunded orders', () => {
  const orders: Order[] = [
    {
      id: 'o1',
      orderNumber: 'PP-1001',
      userId: 'u1',
      customerName: 'Ana',
      customerEmail: 'ana@example.com',
      packageType: 'individual',
      pets: [{ name: 'Mostarda', animalType: 'gato', accessories: [], personality: 'brabo', customDescription: '', photoCount: 2 }],
      toys: ['bolinha'],
      paymentMethod: 'pix',
      paymentStatus: 'paid',
      status: 'ready',
      pipelineStep: 5,
      subtotal: 40,
      couponCode: 'PIXEL15',
      discountAmount: 6,
      pixDiscountAmount: 1.7,
      totalAmount: 32.3,
      createdAtIso: '2026-12-06T14:00:00Z',
    },
    {
      id: 'o2',
      orderNumber: 'PP-1002',
      userId: 'u2',
      customerName: 'Bruno',
      customerEmail: 'bruno@example.com',
      packageType: 'duo',
      pets: [
        { name: 'Lily', animalType: 'cachorro', accessories: [], personality: 'eletrico', customDescription: '', photoCount: 1 },
        { name: 'Bento', animalType: 'gato', accessories: [], personality: 'carinhoso', customDescription: '', photoCount: 1 },
      ],
      toys: ['bolinha', 'pacote_completo'],
      paymentMethod: 'card',
      paymentStatus: 'paid',
      status: 'ready',
      pipelineStep: 5,
      subtotal: 80,
      discountAmount: 0,
      pixDiscountAmount: 0,
      totalAmount: 80,
      createdAtIso: '2026-12-07T10:00:00Z',
    },
    {
      id: 'o3',
      orderNumber: 'PP-1003',
      userId: 'u3',
      customerName: 'Carlos',
      customerEmail: 'carlos@example.com',
      packageType: 'individual',
      pets: [{ name: 'Pipoca', animalType: 'coelho', accessories: [], personality: 'dorminhoco', customDescription: '', photoCount: 1 }],
      toys: ['bolinha'],
      paymentMethod: 'card',
      paymentStatus: 'refunded',
      status: 'refunded',
      pipelineStep: 5,
      subtotal: 40,
      discountAmount: 0,
      pixDiscountAmount: 0,
      totalAmount: 40,
      createdAtIso: '2026-12-07T11:00:00Z',
    },
  ];

  const summary = computeSalesSummary(orders);
  assert.equal(summary.totalOrders, 3);
  assert.equal(summary.paidOrders, 2);
  assert.equal(summary.grossRevenue, 120);
  assert.equal(summary.totalDiscounts, 7.7);
  assert.equal(summary.netRevenue, 112.3);
  assert.equal(summary.averageTicket, 56.15);
  assert.equal(summary.duoSharePercent, 50);
  assert.equal(summary.couponUsageRatePercent, 50);
  assert.equal(summary.dailyRevenue.length, 2);
});
