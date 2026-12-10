import assert from 'node:assert/strict';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  calculateFinalOrderTotals,
  normalizeCouponCode,
  validateAndCalculateCoupon,
  type DiscountCouponRow,
} from '../api/_lib/coupons.js';
import { processValidateCoupon } from '../api/_lib/handlers/couponsValidate.js';
import { processCreatePayment } from '../api/_lib/handlers/paymentsCreate.js';
import { processPaymentWebhook } from '../api/_lib/handlers/paymentsWebhook.js';
import { processPaymentStatus } from '../api/_lib/handlers/paymentsStatus.js';
import {
  formatCouponDiscountSummary,
  getCouponDynamicStatus,
  normalizeSupabaseOrderRow,
} from '../src/lib/adminOrders.js';

interface MockOrderRow {
  id: string;
  access_token: string;
  status: string;
  payment_status: string;
  payment_provider?: string | null;
  payment_method?: string | null;
  payment_id?: string | null;
  paid_at?: string | null;
  subtotal_price?: number | null;
  coupon_code?: string | null;
  discount_amount?: number | null;
  total_price: number;
}

function createCouponMockSupabase(initial: {
  settings?: {
    id: number;
    price_one_pet: number;
    price_two_pets: number;
    pix_discount_percent?: number | null;
    accepting_orders: boolean;
  };
  coupons?: DiscountCouponRow[];
  orders?: MockOrderRow[];
}) {
  const settings = initial.settings || {
    id: 1,
    price_one_pet: 30,
    price_two_pets: 50,
    pix_discount_percent: 5,
    accepting_orders: true,
  };
  const coupons = new Map<string, DiscountCouponRow>();
  for (const c of initial.coupons || []) {
    coupons.set(c.code.toUpperCase(), { ...c });
  }
  const orders = new Map<string, MockOrderRow>();
  for (const o of initial.orders || []) {
    orders.set(o.id, { ...o });
  }
  const rpcCalls: Array<{ fn: string; args: Record<string, unknown>; result: boolean }> = [];
  let seq = 1;

  const client = {
    auth: {
      async getUser() {
        return { data: { user: null }, error: { message: 'No JWT' } };
      },
    },
    async rpc(fn: string, args: Record<string, unknown>) {
      if (fn === 'consume_coupon_use') {
        const code = String(args.p_code || '').trim().toUpperCase();
        const row = coupons.get(code);
        if (!row || !row.active) {
          rpcCalls.push({ fn, args, result: false });
          return { data: false, error: null };
        }
        const maxUses =
          row.max_uses === null || row.max_uses === undefined || row.max_uses === ''
            ? null
            : Number(row.max_uses);
        const used = Number(row.used_count ?? 0);
        if (maxUses !== null && maxUses > 0 && used >= maxUses) {
          rpcCalls.push({ fn, args, result: false });
          return { data: false, error: null };
        }
        row.used_count = used + 1;
        coupons.set(code, row);
        rpcCalls.push({ fn, args, result: true });
        return { data: true, error: null };
      }
      return { data: null, error: { message: `Unknown RPC: ${fn}` } };
    },
    from(table: string) {
      if (table === 'store_settings') {
        return {
          select() {
            return {
              eq(_col: string, val: unknown) {
                return {
                  async maybeSingle() {
                    if (Number(val) === settings.id) {
                      return { data: { ...settings }, error: null };
                    }
                    return { data: null, error: null };
                  },
                };
              },
            };
          },
        };
      }

      if (table === 'discount_coupons') {
        return {
          select() {
            return {
              eq(_col: string, val: unknown) {
                return {
                  async maybeSingle() {
                    const found = coupons.get(String(val).toUpperCase());
                    return { data: found ? { ...found } : null, error: null };
                  },
                };
              },
            };
          },
        };
      }

      if (table === 'orders') {
        return {
          insert(payload: Record<string, unknown>) {
            const id = `ord-cpn-${seq++}`;
            const row: MockOrderRow = {
              id,
              access_token: String(payload.access_token || 'tok'),
              status: String(payload.status || 'aguardando_pagamento'),
              payment_status: String(payload.payment_status || 'pending'),
              payment_provider: payload.payment_provider ? String(payload.payment_provider) : null,
              payment_method: payload.payment_method ? String(payload.payment_method) : null,
              payment_id: null,
              paid_at: payload.paid_at ? String(payload.paid_at) : null,
              subtotal_price:
                payload.subtotal_price !== undefined ? Number(payload.subtotal_price) : null,
              coupon_code: payload.coupon_code ? String(payload.coupon_code) : null,
              discount_amount:
                payload.discount_amount !== undefined ? Number(payload.discount_amount) : 0,
              total_price: Number(payload.total_price ?? 0),
            };
            orders.set(id, row);
            return {
              select() {
                return {
                  async single() {
                    return { data: { id: row.id, access_token: row.access_token }, error: null };
                  },
                };
              },
            };
          },
          select() {
            return {
              eq(_col: string, val: unknown) {
                return {
                  async maybeSingle() {
                    const found = orders.get(String(val));
                    return { data: found ? { ...found } : null, error: null };
                  },
                };
              },
            };
          },
          update(updates: Record<string, unknown>) {
            const filters: Array<{ col: string; val: unknown }> = [];
            const apply = () => {
              const matched: MockOrderRow[] = [];
              for (const [id, row] of orders.entries()) {
                const ok = filters.every(
                  (f) => (row as unknown as Record<string, unknown>)[f.col] === f.val
                );
                if (ok) {
                  const next = { ...row, ...updates } as MockOrderRow;
                  orders.set(id, next);
                  matched.push(next);
                }
              }
              return matched;
            };
            const builder: Record<string, unknown> = {
              eq(col: string, val: unknown) {
                filters.push({ col, val });
                return builder;
              },
              select() {
                const matched = apply();
                return Promise.resolve({ data: matched, error: null });
              },
              then(
                resolve: (value: { data: MockOrderRow[]; error: null }) => unknown,
                reject?: (reason?: unknown) => unknown
              ) {
                const matched = apply();
                return Promise.resolve({ data: matched, error: null }).then(resolve, reject);
              },
            };
            return builder;
          },
        };
      }

      throw new Error(`Unexpected table: ${table}`);
    },
  };

  return {
    client: client as unknown as SupabaseClient,
    getOrder: (id: string) => orders.get(id),
    getCoupon: (code: string) => coupons.get(code.toUpperCase()),
    rpcCalls,
  };
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('validateAndCalculateCoupon enforces active, expiry, max_uses, applies_to, min_order_value, and cap at basePrice', async () => {
  const fixedNow = new Date('2026-06-15T12:00:00Z');
  const mock = createCouponMockSupabase({
    coupons: [
      {
        code: 'BEMVINDO20',
        discount_type: 'percent',
        discount_value: 20,
        applies_to: 'all',
        min_order_value: 0,
        max_uses: 10,
        used_count: 2,
        expires_at: '2026-12-31',
        active: true,
      },
      {
        code: 'DUOONLY',
        discount_type: 'fixed',
        discount_value: 15,
        applies_to: '2_pets',
        min_order_value: 40,
        max_uses: null,
        used_count: 0,
        expires_at: null,
        active: true,
      },
      {
        code: 'FIXEDBIG',
        discount_type: 'fixed',
        discount_value: 999,
        applies_to: 'all',
        min_order_value: 0,
        max_uses: null,
        used_count: 0,
        expires_at: null,
        active: true,
      },
      {
        code: 'EXPIRED',
        discount_type: 'percent',
        discount_value: 10,
        applies_to: 'all',
        min_order_value: 0,
        max_uses: null,
        used_count: 0,
        expires_at: '2026-06-01',
        active: true,
      },
      {
        code: 'ESGOTADO',
        discount_type: 'percent',
        discount_value: 10,
        applies_to: 'all',
        min_order_value: 0,
        max_uses: 5,
        used_count: 5,
        expires_at: null,
        active: true,
      },
      {
        code: 'PAUSADO',
        discount_type: 'percent',
        discount_value: 10,
        applies_to: 'all',
        min_order_value: 0,
        max_uses: null,
        used_count: 0,
        expires_at: null,
        active: false,
      },
    ],
  });

  // Lowercase + spaces normalized cleanly
  assert.equal(normalizeCouponCode('  bem vindo 20  '), 'BEMVINDO20');
  const okPct = await validateAndCalculateCoupon({
    supabase: mock.client,
    code: ' bemvindo20 ',
    planType: '1_pet',
    basePrice: 30,
    nowDate: fixedNow,
  });
  assert.equal(okPct.valid, true);
  assert.equal(okPct.discountAmount, 6);
  assert.equal(okPct.finalPrice, 24);

  // Plan restriction
  const wrongPlan = await validateAndCalculateCoupon({
    supabase: mock.client,
    code: 'DUOONLY',
    planType: '1_pet',
    basePrice: 50,
    nowDate: fixedNow,
  });
  assert.equal(wrongPlan.valid, false);
  assert.match(wrongPlan.message, /2 Pets/);

  // Min order value
  const belowMin = await validateAndCalculateCoupon({
    supabase: mock.client,
    code: 'DUOONLY',
    planType: '2_pets',
    basePrice: 35,
    nowDate: fixedNow,
  });
  assert.equal(belowMin.valid, false);
  assert.match(belowMin.message, /mínimo/);

  // Valid fixed on duo
  const okDuo = await validateAndCalculateCoupon({
    supabase: mock.client,
    code: 'DUOONLY',
    planType: '2_pets',
    basePrice: 50,
    nowDate: fixedNow,
  });
  assert.equal(okDuo.valid, true);
  assert.equal(okDuo.discountAmount, 15);
  assert.equal(okDuo.finalPrice, 35);

  // Fixed capped at basePrice
  const capped = await validateAndCalculateCoupon({
    supabase: mock.client,
    code: 'FIXEDBIG',
    planType: '1_pet',
    basePrice: 29.9,
    nowDate: fixedNow,
  });
  assert.equal(capped.valid, true);
  assert.equal(capped.discountAmount, 29.9);
  assert.equal(capped.finalPrice, 0);

  // Expired, exhausted, paused, not found
  for (const [code, pattern] of [
    ['EXPIRED', /expirou/i],
    ['ESGOTADO', /limite/i],
    ['PAUSADO', /pausado|inativo/i],
    ['NAOEXISTE', /não encontrado/i],
  ] as const) {
    const res = await validateAndCalculateCoupon({
      supabase: mock.client,
      code,
      planType: '1_pet',
      basePrice: 30,
      nowDate: fixedNow,
    });
    assert.equal(res.valid, false);
    assert.match(res.message, pattern);
  }
});

test('POST /api/coupons/validate uses server store_settings price (ignores client price) and never leaks coupon internals', async () => {
  const mock = createCouponMockSupabase({
    settings: {
      id: 1,
      price_one_pet: 40,
      price_two_pets: 70,
      pix_discount_percent: 5,
      accepting_orders: true,
    },
    coupons: [
      {
        id: 'secret-uuid',
        code: 'PIXEL10',
        description: 'Internal influencer campaign',
        discount_type: 'percent',
        discount_value: 10,
        applies_to: 'all',
        min_order_value: 0,
        max_uses: 50,
        used_count: 12,
        expires_at: null,
        active: true,
      },
    ],
  });

  const res = await processValidateCoupon(
    {
      body: {
        code: 'pixel10',
        planType: '2_pets',
        basePrice: 1, // tampered client value must be ignored
      },
    },
    { supabaseClient: mock.client }
  );

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.valid, true);
  assert.equal(res.body.code, 'PIXEL10');
  assert.equal(res.body.basePrice, 70);
  assert.equal(res.body.discountAmount, 7);
  assert.equal(res.body.finalPrice, 63);
  assert.equal('used_count' in res.body, false);
  assert.equal('max_uses' in res.body, false);
  assert.equal('description' in res.body, false);
});

test('payments/create applies coupon + Pix discount accurately and handles 100% free courtesy coupon without Mercado Pago', async () => {
  // 1) Pure math check: R$ 40 - 25% coupon (R$ 10) = R$ 30; Pix 5% off R$ 30 = R$ 1.50 => R$ 28.50
  const totals = calculateFinalOrderTotals({
    basePrice: 40,
    couponDiscount: 10,
    paymentMethod: 'pix',
    pixDiscountPercent: 5,
  });
  assert.equal(totals.subtotalPrice, 40);
  assert.equal(totals.couponDiscount, 10);
  assert.equal(totals.pixDiscount, 1.5);
  assert.equal(totals.totalPrice, 28.5);
  assert.equal(totals.totalDiscountAmount, 11.5);

  const mock = createCouponMockSupabase({
    settings: {
      id: 1,
      price_one_pet: 40,
      price_two_pets: 70,
      pix_discount_percent: 5,
      accepting_orders: true,
    },
    coupons: [
      {
        code: 'PROMO25',
        discount_type: 'percent',
        discount_value: 25,
        applies_to: 'all',
        min_order_value: 0,
        max_uses: 10,
        used_count: 0,
        expires_at: null,
        active: true,
      },
      {
        code: 'VIP100',
        discount_type: 'percent',
        discount_value: 100,
        applies_to: 'all',
        min_order_value: 0,
        max_uses: 1,
        used_count: 0,
        expires_at: null,
        active: true,
      },
    ],
  });

  // 2) Paid order with coupon + Pix discount sends exact discounted amount to Mercado Pago
  let mpAmount = 0;
  const paidRes = await processCreatePayment(
    {
      body: {
        customerName: 'Maria Souza',
        customerEmail: 'maria@example.com',
        packageType: 'individual',
        paymentMethod: 'pix',
        couponCode: 'promo25',
        pets: [{ name: 'Nino', animalType: 'gato' }],
      },
    },
    {
      supabaseClient: mock.client,
      mpAccessToken: 'APP_USR-TEST',
      fetchFn: (async (_url: string | URL | Request, init?: RequestInit) => {
        const parsed = JSON.parse(String(init?.body || '{}')) as { transaction_amount: number };
        mpAmount = parsed.transaction_amount;
        return jsonResponse({
          id: 554433,
          point_of_interaction: { transaction_data: { qr_code: 'qr', qr_code_base64: 'b64' } },
        });
      }) as typeof fetch,
    }
  );

  assert.equal(paidRes.statusCode, 200);
  assert.equal(paidRes.body.subtotalPrice, 40);
  assert.equal(paidRes.body.couponCode, 'PROMO25');
  assert.equal(paidRes.body.couponDiscount, 10);
  assert.equal(paidRes.body.pixDiscount, 1.5);
  assert.equal(paidRes.body.totalPrice, 28.5);
  assert.equal(mpAmount, 28.5);
  // Coupon is NOT yet consumed until payment is confirmed!
  assert.equal(mock.getCoupon('PROMO25')?.used_count, 0);

  // 3) 100% free courtesy coupon does NOT require MP token, does NOT call fetch, consumes atomically, and approves immediately
  let mpCalledForFree = false;
  const freeRes = await processCreatePayment(
    {
      body: {
        customerName: 'Lucas Lima',
        customerEmail: 'lucas@example.com',
        packageType: 'duo',
        paymentMethod: 'pix',
        couponCode: 'vip100',
        pets: [
          { name: 'Bento', animalType: 'passaro' },
          { name: 'Pipoca', animalType: 'cachorro' },
        ],
      },
    },
    {
      supabaseClient: mock.client,
      mpAccessToken: '', // missing MP token must NOT fail 100% courtesy order
      fetchFn: (async () => {
        mpCalledForFree = true;
        throw new Error('Mercado Pago must not be called for 100% courtesy orders');
      }) as typeof fetch,
    }
  );

  assert.equal(freeRes.statusCode, 200);
  assert.equal(mpCalledForFree, false);
  assert.equal(freeRes.body.freeOrder, true);
  assert.equal(freeRes.body.totalPrice, 0);
  assert.equal(freeRes.body.status, 'pago');
  assert.equal(freeRes.body.paymentStatus, 'approved');
  assert.equal(freeRes.body.paymentMethod, 'coupon_free');
  assert.equal(mock.getCoupon('VIP100')?.used_count, 1);

  const savedFree = mock.getOrder(String(freeRes.body.orderId));
  assert.equal(savedFree?.status, 'pago');
  assert.equal(savedFree?.payment_status, 'approved');
  assert.equal(savedFree?.payment_method, 'coupon_free');
  assert.equal(savedFree?.coupon_code, 'VIP100');
  assert.equal(savedFree?.subtotal_price, 70);
  assert.equal(savedFree?.discount_amount, 70);
  assert.equal(savedFree?.total_price, 0);

  // 4) Second attempt with exhausted single-use VIP100 is rejected with HTTP 400
  const secondFreeRes = await processCreatePayment(
    {
      body: {
        customerName: 'Outro Cliente',
        customerEmail: 'outro@example.com',
        packageType: 'individual',
        paymentMethod: 'pix',
        couponCode: 'VIP100',
      },
    },
    { supabaseClient: mock.client }
  );
  assert.equal(secondFreeRes.statusCode, 400);
  assert.match(String(secondFreeRes.body.error || ''), /limite/i);
});

test('webhook and status reconcile consume coupon strictly once even under repeated notifications and polling', async () => {
  const mock = createCouponMockSupabase({
    coupons: [
      {
        code: 'ONCE10',
        discount_type: 'percent',
        discount_value: 10,
        applies_to: 'all',
        min_order_value: 0,
        max_uses: 10,
        used_count: 0,
        expires_at: null,
        active: true,
      },
    ],
    orders: [
      {
        id: 'ord-once-1',
        access_token: 'tok-once-1',
        status: 'aguardando_pagamento',
        payment_status: 'pending',
        payment_method: 'pix',
        payment_id: '445566',
        subtotal_price: 30,
        coupon_code: 'ONCE10',
        discount_amount: 3,
        total_price: 27,
      },
    ],
  });

  const approvedMpFetch = (async () =>
    jsonResponse({
      id: 445566,
      status: 'approved',
      transaction_amount: 27,
      external_reference: 'ord-once-1',
      date_approved: '2026-12-09T10:00:00Z',
    })) as typeof fetch;

  // 1st webhook approves order and consumes coupon once
  await processPaymentWebhook(
    { body: { type: 'payment', data: { id: '445566' } } },
    { supabaseClient: mock.client, mpAccessToken: 'APP_USR-TEST', fetchFn: approvedMpFetch }
  );
  assert.equal(mock.getOrder('ord-once-1')?.payment_status, 'approved');
  assert.equal(mock.getCoupon('ONCE10')?.used_count, 1);

  // Duplicate webhook + subsequent status poll must NEVER double-consume!
  await processPaymentWebhook(
    { body: { type: 'payment', data: { id: '445566' } } },
    { supabaseClient: mock.client, mpAccessToken: 'APP_USR-TEST', fetchFn: approvedMpFetch }
  );
  await processPaymentStatus(
    { query: { orderId: 'ord-once-1', token: 'tok-once-1' } },
    { supabaseClient: mock.client, mpAccessToken: 'APP_USR-TEST', fetchFn: approvedMpFetch }
  );

  assert.equal(mock.getCoupon('ONCE10')?.used_count, 1);
  assert.equal(mock.rpcCalls.length, 1);
});

test('getCouponDynamicStatus, formatCouponDiscountSummary, and normalizeSupabaseOrderRow handle coupon metadata', () => {
  const now = new Date('2026-06-15T12:00:00Z');
  assert.equal(
    getCouponDynamicStatus({ active: true, maxUses: 10, usedCount: 3, expiresAt: '2026-12-31' }, now),
    'active'
  );
  assert.equal(
    getCouponDynamicStatus({ active: false, maxUses: null, usedCount: 0, expiresAt: null }, now),
    'paused'
  );
  assert.equal(
    getCouponDynamicStatus({ active: true, maxUses: 5, usedCount: 5, expiresAt: null }, now),
    'exhausted'
  );
  assert.equal(
    getCouponDynamicStatus({ active: true, maxUses: null, usedCount: 0, expiresAt: '2026-06-01' }, now),
    'expired'
  );

  assert.equal(formatCouponDiscountSummary({ discountType: 'percent', discountValue: 15 }), '15% OFF');
  assert.match(formatCouponDiscountSummary({ discountType: 'fixed', discountValue: 10 }), /10,00 OFF/);

  const ord = normalizeSupabaseOrderRow({
    id: 'ord-1',
    customer_name: 'Ana',
    plan_type: '1_pet',
    subtotal_price: 29.9,
    coupon_code: 'vip20',
    discount_amount: 5.98,
    total_price: 23.92,
    status: 'pago',
    payment_status: 'approved',
    payment_method: 'pix',
  });
  assert.equal(ord.couponCode, 'VIP20');
  assert.equal(ord.subtotalPrice, 29.9);
  assert.equal(ord.discountAmount, 5.98);
  assert.equal(ord.totalPrice, 23.92);
});
