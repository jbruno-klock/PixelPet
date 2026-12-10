import assert from 'node:assert/strict';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  assertOrderAuthorizedForPipeline,
  commitOrderGenerationAttempt,
  timingSafeTokenEqual,
  verifyAdmin,
} from '../api/_lib/orderGuard.js';
import {
  buildMercadoPagoDebug,
  getMercadoPagoTokenOrThrow,
  MercadoPagoConfigError,
  resolveMercadoPagoToken,
} from '../api/_lib/mercadoPago.js';
import { processCreatePayment } from '../api/_lib/handlers/paymentsCreate.js';
import { processPaymentWebhook } from '../api/_lib/handlers/paymentsWebhook.js';
import statusHandler, { processPaymentStatus } from '../api/_lib/handlers/paymentsStatus.js';
import { processCancelPayment } from '../api/_lib/handlers/paymentsCancel.js';
import { derivePaymentSyncForAdminStatus } from '../src/lib/adminOrders.js';
import { extractApiErrorMessage } from '../src/lib/httpResponse.js';

interface MockOrderRow {
  id: string;
  access_token: string | null;
  status: string;
  payment_status: string;
  payment_provider?: string | null;
  payment_method?: string | null;
  payment_id?: string | null;
  paid_at?: string | null;
  total_price: number;
  generation_attempts?: number | null;
  max_generation_attempts?: number | null;
  customer_name?: string;
  customer_email?: string;
  plan_type?: string;
  pet_name?: string;
  pet_species?: string;
  pet_size?: string;
  pet_personality?: string;
  pet_notes?: string;
  second_pet_name?: string | null;
  second_pet_species?: string | null;
  second_pet_personality?: string | null;
  second_pet_notes?: string | null;
  created_at?: string;
}

interface MockStoreSettingsRow {
  id: number;
  price_one_pet: number;
  price_two_pets: number;
  pix_discount_percent?: number;
  accepting_orders: boolean;
}

function createMockSupabase(initial: {
  settings?: MockStoreSettingsRow;
  orders?: MockOrderRow[];
  adminJwtMap?: Record<string, string>;
}) {
  const settings: MockStoreSettingsRow = initial.settings || {
    id: 1,
    price_one_pet: 29.9,
    price_two_pets: 49.9,
    accepting_orders: true,
  };
  const orders = new Map<string, MockOrderRow>();
  for (const row of initial.orders || []) {
    orders.set(row.id, { ...row });
  }
  const adminJwtMap = initial.adminJwtMap || {};
  let insertSeq = 1;

  const client = {
    auth: {
      async getUser(jwt: string) {
        const email = adminJwtMap[jwt];
        if (!email) {
          return { data: { user: null }, error: { message: 'Invalid JWT' } };
        }
        return { data: { user: { id: 'admin-uid', email } }, error: null };
      },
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

      if (table === 'orders') {
        return {
          insert(payload: Record<string, unknown>) {
            const newId = `ord-db-${insertSeq++}`;
            const row: MockOrderRow = {
              id: newId,
              access_token: String(payload.access_token || ''),
              status: String(payload.status || 'aguardando_pagamento'),
              payment_status: String(payload.payment_status || 'pending'),
              payment_provider: String(payload.payment_provider || 'mercadopago'),
              payment_method: String(payload.payment_method || 'pix'),
              payment_id: null,
              paid_at: null,
              total_price: Number(payload.total_price ?? 0),
              generation_attempts: 0,
              max_generation_attempts: 3,
              customer_name: String(payload.customer_name || ''),
              customer_email: String(payload.customer_email || ''),
              plan_type: String(payload.plan_type || '1_pet'),
              pet_name: String(payload.pet_name || 'Pet'),
              pet_species: String(payload.pet_species || 'gato'),
              pet_size: String(payload.pet_size || 'medio'),
              pet_personality: String(payload.pet_personality || 'carinhoso'),
              pet_notes: String(payload.pet_notes || ''),
              created_at: new Date().toISOString(),
            };
            orders.set(newId, row);
            return {
              select() {
                return {
                  async single() {
                    return {
                      data: { id: row.id, access_token: row.access_token },
                      error: null,
                    };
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
            const filters: Array<{ col: string; val: unknown; isNull?: boolean }> = [];
            const apply = () => {
              const matched: MockOrderRow[] = [];
              for (const [id, row] of orders.entries()) {
                const ok = filters.every((f) => {
                  const rec = row as unknown as Record<string, unknown>;
                  if (f.isNull) return rec[f.col] === null || rec[f.col] === undefined;
                  return rec[f.col] === f.val;
                });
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
              is(col: string, val: unknown) {
                filters.push({ col, val, isNull: val === null });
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
    getOrder(id: string) {
      return orders.get(id);
    },
  };
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('timingSafeTokenEqual compares secrets safely', () => {
  assert.equal(timingSafeTokenEqual('abc-123', 'abc-123'), true);
  assert.equal(timingSafeTokenEqual('abc-123', 'abc-124'), false);
  assert.equal(timingSafeTokenEqual('abc-123', 'abc-12'), false);
  assert.equal(timingSafeTokenEqual('', ''), false);
  assert.equal(timingSafeTokenEqual(null, 'abc'), false);
});

test('orderGuard enforces 404, 403 invalid token, 402 unpaid, 429 quota, and admin bypass', async () => {
  const prevAdminEmail = process.env.ADMIN_EMAIL;
  process.env.ADMIN_EMAIL = 'admin@pixelpet.test';
  try {
    const mock = createMockSupabase({
      adminJwtMap: { 'valid-admin-jwt': 'ADMIN@pixelpet.test' },
      orders: [
        {
          id: 'ord-pending',
          access_token: 'tok-pending',
          status: 'aguardando_pagamento',
          payment_status: 'pending',
          total_price: 29.9,
          generation_attempts: 0,
          max_generation_attempts: 3,
        },
        {
          id: 'ord-paid',
          access_token: 'tok-paid',
          status: 'pago',
          payment_status: 'approved',
          total_price: 29.9,
          generation_attempts: 0,
          max_generation_attempts: 2,
        },
      ],
    });

    // 404 missing order
    const r404 = await assertOrderAuthorizedForPipeline(
      { headers: {} },
      'ord-nonexistent',
      'tok',
      { isNewRun: true, supabaseClient: mock.client }
    );
    assert.equal(r404.authorized, false);
    assert.equal(r404.statusCode, 404);

    // 403 wrong token
    const r403 = await assertOrderAuthorizedForPipeline(
      { headers: {} },
      'ord-paid',
      'wrong-token',
      { isNewRun: true, supabaseClient: mock.client }
    );
    assert.equal(r403.authorized, false);
    assert.equal(r403.statusCode, 403);

    // 402 unpaid order
    const r402 = await assertOrderAuthorizedForPipeline(
      { headers: {} },
      'ord-pending',
      'tok-pending',
      { isNewRun: true, supabaseClient: mock.client }
    );
    assert.equal(r402.authorized, false);
    assert.equal(r402.statusCode, 402);
    assert.match(r402.error || '', /Pagamento ainda não confirmado/);

    // 200 paid order + isNewRun increments generation_attempts and sets gerando_sprites
    const rOk1 = await assertOrderAuthorizedForPipeline(
      { headers: {} },
      'ord-paid',
      'tok-paid',
      { isNewRun: true, supabaseClient: mock.client }
    );
    assert.equal(rOk1.authorized, true);
    assert.equal(mock.getOrder('ord-paid')?.generation_attempts, 1);
    assert.equal(mock.getOrder('ord-paid')?.status, 'gerando_sprites');

    // isNewRun: false does NOT increment attempts
    const rFollowUp = await assertOrderAuthorizedForPipeline(
      { headers: {} },
      'ord-paid',
      'tok-paid',
      { isNewRun: false, supabaseClient: mock.client }
    );
    assert.equal(rFollowUp.authorized, true);
    assert.equal(mock.getOrder('ord-paid')?.generation_attempts, 1);

    // Second run succeeds (2/2), third run returns 429
    const rOk2 = await assertOrderAuthorizedForPipeline(
      { headers: {} },
      'ord-paid',
      'tok-paid',
      { isNewRun: true, supabaseClient: mock.client }
    );
    assert.equal(rOk2.authorized, true);
    assert.equal(mock.getOrder('ord-paid')?.generation_attempts, 2);

    const r429 = await assertOrderAuthorizedForPipeline(
      { headers: {} },
      'ord-paid',
      'tok-paid',
      { isNewRun: true, supabaseClient: mock.client }
    );
    assert.equal(r429.authorized, false);
    assert.equal(r429.statusCode, 429);
    assert.match(r429.error || '', /Limite de gerações atingido/);

    // Admin bypasses payment_status & quota check
    const isAdmin = await verifyAdmin(
      { headers: { authorization: 'Bearer valid-admin-jwt' } },
      mock.client
    );
    assert.equal(isAdmin, true);

    const rAdmin = await assertOrderAuthorizedForPipeline(
      { headers: { authorization: 'Bearer valid-admin-jwt' } },
      'ord-pending',
      '',
      { isNewRun: true, supabaseClient: mock.client }
    );
    assert.equal(rAdmin.authorized, true);
    assert.equal(rAdmin.isAdmin, true);
  } finally {
    if (prevAdminEmail === undefined) delete process.env.ADMIN_EMAIL;
    else process.env.ADMIN_EMAIL = prevAdminEmail;
  }
});

test('payments/create blocks paused store, enforces server-side price, and creates Pix & Card Checkout Pro', async () => {
  // Paused store -> 403
  const pausedMock = createMockSupabase({
    settings: { id: 1, price_one_pet: 29.9, price_two_pets: 49.9, accepting_orders: false },
  });
  const pausedRes = await processCreatePayment(
    {
      body: {
        customerName: 'Ana Silva',
        customerEmail: 'ana@example.com',
        packageType: 'individual',
        paymentMethod: 'pix',
      },
    },
    { supabaseClient: pausedMock.client, mpAccessToken: 'TEST-MP-TOKEN' }
  );
  assert.equal(pausedRes.statusCode, 403);

  // Active store -> Pix creation ignores tampered client total_price
  const activeMock = createMockSupabase({
    settings: {
      id: 1,
      price_one_pet: 34.9,
      price_two_pets: 59.9,
      pix_discount_percent: 0,
      accepting_orders: true,
    },
  });
  let capturedPixBody: Record<string, unknown> = {};
  let capturedIdempotency = '';

  const pixRes = await processCreatePayment(
    {
      body: {
        customerName: 'Ana Silva',
        customerEmail: 'ana@example.com',
        customerWhatsapp: '11999999999',
        packageType: 'individual',
        totalPrice: 0.01, // tampered client value MUST be ignored!
        paymentMethod: 'pix',
        pets: [{ name: 'Pipoca', animalType: 'dog', size: 'medium', personality: 'playful' }],
        photoPaths: ['2026/photo1.jpg'],
      },
    },
    {
      supabaseClient: activeMock.client,
      mpAccessToken: 'TEST-MP-TOKEN',
      appUrl: 'https://pixelpetstudio.vercel.app',
      fetchFn: (async (_url: string | URL | Request, init?: RequestInit) => {
        const hdrs = (init?.headers || {}) as Record<string, string>;
        capturedIdempotency = hdrs['X-Idempotency-Key'] || '';
        capturedPixBody = JSON.parse(String(init?.body || '{}'));
        return jsonResponse({
          id: 987654321,
          date_of_expiration: '2026-12-31T23:59:59Z',
          point_of_interaction: {
            transaction_data: {
              qr_code: '00020126580014BR.GOV.BCB.PIX...',
              qr_code_base64: 'iVBORw0KGgoAAAANSUhEUg==',
              ticket_url: 'https://www.mercadopago.com.br/payments/987654321/ticket',
            },
          },
        });
      }) as typeof fetch,
    }
  );

  assert.equal(pixRes.statusCode, 200);
  assert.equal(pixRes.body.totalPrice, 34.9);
  assert.equal(capturedPixBody.transaction_amount, 34.9);
  assert.equal(capturedPixBody.payment_method_id, 'pix');
  assert.match(capturedIdempotency, /^[0-9a-f-]{36}$/i);
  const savedPixOrder = activeMock.getOrder(String(pixRes.body.orderId));
  assert.equal(savedPixOrder?.payment_id, '987654321');
  assert.equal(savedPixOrder?.payment_status, 'pending');
  assert.equal(savedPixOrder?.status, 'aguardando_pagamento');

  // Card Checkout Pro for 2 pets uses authoritative price_two_pets (59.9)
  let capturedCardBody: Record<string, unknown> = {};
  const cardRes = await processCreatePayment(
    {
      body: {
        customerName: 'Bruno Costa',
        customerEmail: 'bruno@example.com',
        packageType: 'duo',
        paymentMethod: 'card',
        pets: [
          { name: 'Milo', animalType: 'cat', size: 'small', personality: 'calm' },
          { name: 'Luna', animalType: 'bird', size: 'small', personality: 'curious' },
        ],
      },
    },
    {
      supabaseClient: activeMock.client,
      mpAccessToken: 'TEST-MP-TOKEN',
      appUrl: 'https://pixelpetstudio.vercel.app',
      fetchFn: (async (_url: string | URL | Request, init?: RequestInit) => {
        capturedCardBody = JSON.parse(String(init?.body || '{}'));
        return jsonResponse({
          id: 'pref-123',
          init_point: 'https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=pref-123',
        });
      }) as typeof fetch,
    }
  );

  assert.equal(cardRes.statusCode, 200);
  assert.equal(cardRes.body.totalPrice, 59.9);
  assert.equal(
    cardRes.body.checkoutUrl,
    'https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=pref-123'
  );
  assert.equal(capturedCardBody.auto_return, 'approved');
  const items = capturedCardBody.items as Array<{ unit_price: number }>;
  assert.equal(items[0].unit_price, 59.9);
  const backUrls = capturedCardBody.back_urls as Record<string, string>;
  assert.ok(backUrls.success.includes('payment_return=success'));
  assert.ok(backUrls.success.includes(String(cardRes.body.orderId)));
});

test('payments/webhook validates Mercado Pago API + amount and updates Supabase safely', async () => {
  const mock = createMockSupabase({
    orders: [
      {
        id: 'ord-wh-1',
        access_token: 'tok-wh-1',
        status: 'aguardando_pagamento',
        payment_status: 'pending',
        total_price: 29.9,
      },
      {
        id: 'ord-wh-underpaid',
        access_token: 'tok-wh-2',
        status: 'aguardando_pagamento',
        payment_status: 'pending',
        total_price: 49.9,
      },
    ],
  });

  // Non-payment event ignored with HTTP 200
  const ping = await processPaymentWebhook(
    { body: { type: 'merchant_order', data: { id: '123' } } },
    { supabaseClient: mock.client, mpAccessToken: 'TEST-MP-TOKEN' }
  );
  assert.equal(ping.statusCode, 200);
  assert.deepEqual(ping.body, { received: true });

  // Underpaid payment must NOT approve
  const underpaid = await processPaymentWebhook(
    { body: { type: 'payment', data: { id: '555001' } } },
    {
      supabaseClient: mock.client,
      mpAccessToken: 'TEST-MP-TOKEN',
      fetchFn: (async () =>
        jsonResponse({
          id: 555001,
          status: 'approved',
          transaction_amount: 10.0,
          external_reference: 'ord-wh-underpaid',
        })) as typeof fetch,
    }
  );
  assert.equal(underpaid.statusCode, 200);
  assert.equal(mock.getOrder('ord-wh-underpaid')?.payment_status, 'pending');

  // Valid approved payment updates payment_status='approved' and status='pago'
  const valid = await processPaymentWebhook(
    { body: { action: 'payment.updated', data: { id: '555002' } } },
    {
      supabaseClient: mock.client,
      mpAccessToken: 'TEST-MP-TOKEN',
      fetchFn: (async () =>
        jsonResponse({
          id: 555002,
          status: 'approved',
          transaction_amount: 29.9,
          external_reference: 'ord-wh-1',
          date_approved: '2026-12-08T12:00:00Z',
        })) as typeof fetch,
    }
  );
  assert.equal(valid.statusCode, 200);
  assert.equal(mock.getOrder('ord-wh-1')?.payment_status, 'approved');
  assert.equal(mock.getOrder('ord-wh-1')?.status, 'pago');
  assert.equal(mock.getOrder('ord-wh-1')?.payment_id, '555002');
});

test('payments/status validates token and reconciles pending Card payment via external_reference search', async () => {
  const mock = createMockSupabase({
    orders: [
      {
        id: 'ord-card-1',
        access_token: 'tok-card-secret',
        status: 'aguardando_pagamento',
        payment_status: 'pending',
        payment_method: 'card',
        payment_id: null,
        total_price: 49.9,
        customer_name: 'Carla Mendes',
        customer_email: 'carla@example.com',
        plan_type: '2_pets',
        pet_name: 'Thor',
        pet_species: 'dog',
        pet_size: 'large',
        pet_personality: 'playful',
      },
    ],
  });

  // Invalid token -> 403
  const badRes = await processPaymentStatus(
    { query: { orderId: 'ord-card-1', token: 'bad-token' } },
    { supabaseClient: mock.client, mpAccessToken: 'TEST-MP-TOKEN' }
  );
  assert.equal(badRes.statusCode, 403);

  // Valid token -> reconciles via /v1/payments/search?external_reference=ord-card-1
  let requestedUrl = '';
  const okRes = await processPaymentStatus(
    { query: { orderId: 'ord-card-1', token: 'tok-card-secret' } },
    {
      supabaseClient: mock.client,
      mpAccessToken: 'TEST-MP-TOKEN',
      fetchFn: (async (url: string | URL | Request) => {
        requestedUrl = String(url);
        return jsonResponse({
          results: [
            {
              id: 777888,
              status: 'approved',
              transaction_amount: 49.9,
              external_reference: 'ord-card-1',
              date_approved: '2026-12-08T12:15:00Z',
            },
          ],
        });
      }) as typeof fetch,
    }
  );

  assert.equal(okRes.statusCode, 200);
  assert.ok(requestedUrl.includes('/v1/payments/search?external_reference=ord-card-1'));
  assert.equal(okRes.body.paymentStatus, 'approved');
  assert.equal(okRes.body.status, 'pago');
  assert.equal(mock.getOrder('ord-card-1')?.payment_status, 'approved');
  assert.equal(mock.getOrder('ord-card-1')?.payment_id, '777888');
});

test('mercadoPago helper handles env fallbacks, sanitization, HTTP 500/502 safe diagnostics, and checkout alert formatting', async () => {
  const prev1 = process.env.MERCADOPAGO_ACCESS_TOKEN;
  const prev2 = process.env.MERCADO_PAGO_ACCESS_TOKEN;
  const prev3 = process.env.MP_ACCESS_TOKEN;

  try {
    delete process.env.MERCADOPAGO_ACCESS_TOKEN;
    delete process.env.MERCADO_PAGO_ACCESS_TOKEN;
    delete process.env.MP_ACCESS_TOKEN;

    assert.equal(resolveMercadoPagoToken(), '');
    assert.throws(() => getMercadoPagoTokenOrThrow(), (err) => {
      assert.ok(err instanceof MercadoPagoConfigError);
      assert.equal(err.statusCode, 500);
      assert.equal(err.payload.error, 'Token do Mercado Pago ausente no servidor.');
      assert.equal(typeof err.payload.debug.vercelEnv, 'string');
      assert.ok(Array.isArray(err.payload.debug.matchedEnvKeys));
      return true;
    });

    // Fallback 1: MERCADO_PAGO_ACCESS_TOKEN with spaces, newline, and Bearer prefix
    process.env.MERCADO_PAGO_ACCESS_TOKEN = '  Bearer APP_USR-111\n ';
    assert.equal(resolveMercadoPagoToken(), 'APP_USR-111');
    const dbg1 = buildMercadoPagoDebug(resolveMercadoPagoToken());
    assert.equal(dbg1.hasToken, true);
    assert.equal(dbg1.tokenLength, 11);
    assert.equal(dbg1.tokenPrefix, 'APP_USR');
    assert.ok(dbg1.matchedEnvKeys.includes('MERCADO_PAGO_ACCESS_TOKEN'));

    // Fallback 2: MP_ACCESS_TOKEN with surrounding quotes and lowercase bearer
    delete process.env.MERCADO_PAGO_ACCESS_TOKEN;
    process.env.MP_ACCESS_TOKEN = '"bearer  APP_USR-222"';
    assert.equal(resolveMercadoPagoToken(), 'APP_USR-222');

    // Missing token -> HTTP 500 + safe debug BEFORE calling Mercado Pago API in create, webhook, status
    delete process.env.MP_ACCESS_TOKEN;
    let fetchCalled = false;
    const guardFetch = (async () => {
      fetchCalled = true;
      return jsonResponse({});
    }) as typeof fetch;

    const mock = createMockSupabase({
      orders: [
        {
          id: 'ord-no-token',
          access_token: 'tok-ok',
          status: 'aguardando_pagamento',
          payment_status: 'pending',
          total_price: 29.9,
        },
      ],
    });

    const createMissing = await processCreatePayment(
      {
        body: {
          customerName: 'Ana',
          customerEmail: 'ana@example.com',
          packageType: 'individual',
          paymentMethod: 'pix',
        },
      },
      { supabaseClient: mock.client, fetchFn: guardFetch }
    );
    assert.equal(createMissing.statusCode, 500);
    assert.equal(createMissing.body.error, 'Token do Mercado Pago ausente no servidor.');
    assert.ok(createMissing.body.debug && typeof createMissing.body.debug === 'object');

    const webhookMissing = await processPaymentWebhook(
      { body: { type: 'payment', data: { id: '123456' } } },
      { supabaseClient: mock.client, fetchFn: guardFetch }
    );
    assert.equal(webhookMissing.statusCode, 500);
    assert.equal(webhookMissing.body.error, 'Token do Mercado Pago ausente no servidor.');

    const statusMissing = await processPaymentStatus(
      { query: { orderId: 'ord-no-token', token: 'tok-ok' } },
      { supabaseClient: mock.client, fetchFn: guardFetch }
    );
    assert.equal(statusMissing.statusCode, 500);
    assert.equal(statusMissing.body.error, 'Token do Mercado Pago ausente no servidor.');
    assert.equal(fetchCalled, false);

    // Ensure duplicate "Bearer " sends clean single "Bearer <token>" over HTTPS
    let sentUrl = '';
    let sentAuthHeader = '';
    const authCaptureFetch = (async (url: string | URL | Request, init?: RequestInit) => {
      sentUrl = String(url);
      const hdrs = (init?.headers || {}) as Record<string, string>;
      sentAuthHeader = hdrs.Authorization || '';
      return jsonResponse({
        id: 112233,
        point_of_interaction: { transaction_data: { qr_code: 'qr', qr_code_base64: 'b64' } },
      });
    }) as typeof fetch;

    const createWithBearerPrefix = await processCreatePayment(
      {
        body: {
          customerName: 'Ana',
          customerEmail: 'ana@example.com',
          packageType: 'individual',
          paymentMethod: 'pix',
          pets: [{ name: 'Pipoca', animalType: 'gato' }],
        },
      },
      {
        supabaseClient: mock.client,
        fetchFn: authCaptureFetch,
        mpAccessToken: '  "Bearer APP_USR-CLEAN-TOKEN"\n ',
      }
    );
    assert.equal(createWithBearerPrefix.statusCode, 200);
    assert.equal(sentUrl, 'https://api.mercadopago.com/v1/payments');
    assert.equal(sentAuthHeader, 'Bearer APP_USR-CLEAN-TOKEN');

    // Mercado Pago API failure -> HTTP 502 with safe debug (no full token leaked) + formatted checkout alert
    const mpFailRes = await processCreatePayment(
      {
        body: {
          customerName: 'Ana',
          customerEmail: 'ana@example.com',
          packageType: 'individual',
          paymentMethod: 'pix',
          pets: [{ name: 'Pipoca', animalType: 'gato' }],
        },
      },
      {
        supabaseClient: mock.client,
        mpAccessToken: 'APP_USR-99999999-SECRET-TAIL',
        fetchFn: (async () =>
          jsonResponse({ message: 'authorization value not present' }, 401)) as typeof fetch,
      }
    );
    assert.equal(mpFailRes.statusCode, 502);
    const failDebug = mpFailRes.body.debug as Record<string, unknown>;
    assert.equal(failDebug.hasToken, true);
    assert.equal(failDebug.tokenLength, 28);
    assert.equal(failDebug.tokenPrefix, 'APP_USR');
    assert.equal(JSON.stringify(mpFailRes.body).includes('SECRET-TAIL'), false);

    const formattedAlert = await extractApiErrorMessage(jsonResponse(mpFailRes.body, 502));
    assert.match(formattedAlert, /authorization value not present/);
    assert.match(formattedAlert, /Diagnóstico:.*token=sim, len=28, prefix=APP_USR/);
    assert.equal(formattedAlert.includes('SECRET-TAIL'), false);
  } finally {
    if (prev1 === undefined) delete process.env.MERCADOPAGO_ACCESS_TOKEN;
    else process.env.MERCADOPAGO_ACCESS_TOKEN = prev1;
    if (prev2 === undefined) delete process.env.MERCADO_PAGO_ACCESS_TOKEN;
    else process.env.MERCADO_PAGO_ACCESS_TOKEN = prev2;
    if (prev3 === undefined) delete process.env.MP_ACCESS_TOKEN;
    else process.env.MP_ACCESS_TOKEN = prev3;
  }
});

test('derivePaymentSyncForAdminStatus maps admin status changes cleanly to payment_status and paid_at', () => {
  const fixedNow = '2026-12-08T15:00:00.000Z';

  assert.deepEqual(derivePaymentSyncForAdminStatus('pago', null, fixedNow), {
    payment_status: 'approved',
    paid_at: fixedNow,
  });
  assert.deepEqual(derivePaymentSyncForAdminStatus('pronto', '2026-12-01T10:00:00Z', fixedNow), {
    payment_status: 'approved',
  });
  assert.deepEqual(derivePaymentSyncForAdminStatus('gerando_sprites', undefined, fixedNow), {
    payment_status: 'approved',
    paid_at: fixedNow,
  });
  assert.deepEqual(derivePaymentSyncForAdminStatus('enviado', null, fixedNow), {
    payment_status: 'approved',
    paid_at: fixedNow,
  });
  assert.deepEqual(derivePaymentSyncForAdminStatus('cancelado', null, fixedNow), {
    payment_status: 'cancelled',
  });
  assert.deepEqual(derivePaymentSyncForAdminStatus('aguardando_pagamento', null, fixedNow), {
    payment_status: 'pending',
  });
});

test('payments/status syncs admin cancelado and pago statuses immediately without querying Mercado Pago and sets Cache-Control: no-store', async () => {
  let mpCalled = false;
  const failIfCalledFetch = (async () => {
    mpCalled = true;
    throw new Error('Should not query Mercado Pago');
  }) as typeof fetch;

  const mock = createMockSupabase({
    orders: [
      {
        id: 'ord-admin-cancelled',
        access_token: 'tok-c',
        status: 'cancelado',
        payment_status: 'pending',
        total_price: 29.9,
      },
      {
        id: 'ord-admin-paid',
        access_token: 'tok-p',
        status: 'pago',
        payment_status: 'pending',
        paid_at: null,
        total_price: 39.9,
      },
    ],
  });

  const cancelRes = await processPaymentStatus(
    { query: { orderId: 'ord-admin-cancelled', token: 'tok-c' } },
    { supabaseClient: mock.client, fetchFn: failIfCalledFetch, mpAccessToken: '' }
  );
  assert.equal(cancelRes.statusCode, 200);
  assert.equal(cancelRes.body.status, 'cancelado');
  assert.equal(cancelRes.body.paymentStatus, 'cancelled');
  assert.equal(mock.getOrder('ord-admin-cancelled')?.payment_status, 'cancelled');

  const paidRes = await processPaymentStatus(
    { query: { orderId: 'ord-admin-paid', token: 'tok-p' } },
    { supabaseClient: mock.client, fetchFn: failIfCalledFetch, mpAccessToken: '' }
  );
  assert.equal(paidRes.statusCode, 200);
  assert.equal(paidRes.body.status, 'pago');
  assert.equal(paidRes.body.paymentStatus, 'approved');
  assert.equal(mock.getOrder('ord-admin-paid')?.payment_status, 'approved');
  assert.ok(mock.getOrder('ord-admin-paid')?.paid_at);
  assert.equal(mpCalled, false);

  // Verify HTTP handler emits Cache-Control: no-store
  const headers: Record<string, string> = {};
  let capturedCode = 0;
  await statusHandler(
    { method: 'GET', query: {} },
    {
      setHeader(name: string, value: string) {
        headers[name] = value;
      },
      status(code: number) {
        capturedCode = code;
        return this;
      },
      json() {
        return this;
      },
      send() {
        return this;
      },
    }
  );
  assert.equal(headers['Cache-Control'], 'no-store');
  assert.equal(capturedCode, 400);
});

test('payments/cancel validates token, blocks customer cancel on approved orders, and cancels pending Pix in Supabase + Mercado Pago', async () => {
  const prevAdminEmail = process.env.ADMIN_EMAIL;
  process.env.ADMIN_EMAIL = 'admin@pixelpet.test';
  try {
    const mock = createMockSupabase({
      adminJwtMap: { 'adm-jwt': 'admin@pixelpet.test' },
      orders: [
        {
          id: 'ord-pending-pix',
          access_token: 'tok-pix-1',
          status: 'aguardando_pagamento',
          payment_status: 'pending',
          payment_id: '888999111',
          total_price: 29.9,
        },
        {
          id: 'ord-already-paid',
          access_token: 'tok-paid-1',
          status: 'pago',
          payment_status: 'approved',
          payment_id: '777111222',
          total_price: 29.9,
        },
      ],
    });

    // Wrong token -> 403
    const badTok = await processCancelPayment(
      { body: { orderId: 'ord-pending-pix', accessToken: 'wrong' } },
      { supabaseClient: mock.client }
    );
    assert.equal(badTok.statusCode, 403);

    // Customer cannot cancel approved order -> 409
    const paidBlock = await processCancelPayment(
      { body: { orderId: 'ord-already-paid', accessToken: 'tok-paid-1' } },
      { supabaseClient: mock.client }
    );
    assert.equal(paidBlock.statusCode, 409);

    // Customer cancels pending order -> Supabase updated + Mercado Pago PUT cancelled
    let mpMethod = '';
    let mpUrl = '';
    let mpBody = '';
    const okCustomer = await processCancelPayment(
      { body: { orderId: 'ord-pending-pix', accessToken: 'tok-pix-1' } },
      {
        supabaseClient: mock.client,
        mpAccessToken: 'APP_USR-CANCEL-TEST',
        fetchFn: (async (url: string | URL | Request, init?: RequestInit) => {
          mpUrl = String(url);
          mpMethod = String(init?.method || '');
          mpBody = String(init?.body || '');
          return jsonResponse({ id: 888999111, status: 'cancelled' }, 200);
        }) as typeof fetch,
      }
    );
    assert.equal(okCustomer.statusCode, 200);
    assert.equal(okCustomer.body.status, 'cancelado');
    assert.equal(okCustomer.body.paymentStatus, 'cancelled');
    assert.equal(okCustomer.body.mercadoPagoCancelled, true);
    assert.equal(mpMethod, 'PUT');
    assert.equal(mpUrl, 'https://api.mercadopago.com/v1/payments/888999111');
    assert.deepEqual(JSON.parse(mpBody), { status: 'cancelled' });
    assert.equal(mock.getOrder('ord-pending-pix')?.status, 'cancelado');
    assert.equal(mock.getOrder('ord-pending-pix')?.payment_status, 'cancelled');

    // Admin can cancel even if Mercado Pago throws (best-effort never blocks)
    const okAdmin = await processCancelPayment(
      {
        headers: { authorization: 'Bearer adm-jwt' },
        body: { orderId: 'ord-already-paid' },
      },
      {
        supabaseClient: mock.client,
        mpAccessToken: 'APP_USR-CANCEL-TEST',
        fetchFn: (async () => {
          throw new Error('MP network error');
        }) as typeof fetch,
      }
    );
    assert.equal(okAdmin.statusCode, 200);
    assert.equal(mock.getOrder('ord-already-paid')?.status, 'cancelado');
    assert.equal(mock.getOrder('ord-already-paid')?.payment_status, 'cancelled');
  } finally {
    if (prevAdminEmail === undefined) delete process.env.ADMIN_EMAIL;
    else process.env.ADMIN_EMAIL = prevAdminEmail;
  }
});

test('orderGuard enforceQuotaOnly checks quota without consuming attempts on 404 and commitOrderGenerationAttempt records on success', async () => {
  const mock = createMockSupabase({
    orders: [
      {
        id: 'ord-deferred',
        access_token: 'tok-def',
        status: 'pago',
        payment_status: 'approved',
        total_price: 29.9,
        generation_attempts: 0,
        max_generation_attempts: 2,
      },
      {
        id: 'ord-exhausted',
        access_token: 'tok-exh',
        status: 'pago',
        payment_status: 'approved',
        total_price: 29.9,
        generation_attempts: 2,
        max_generation_attempts: 2,
      },
    ],
  });

  // Quota check passes WITHOUT incrementing attempts or mutating status (so a 404 model error never burns a try)
  const preCheck = await assertOrderAuthorizedForPipeline(
    { headers: {} },
    'ord-deferred',
    'tok-def',
    { isNewRun: false, enforceQuotaOnly: true, supabaseClient: mock.client }
  );
  assert.equal(preCheck.authorized, true);
  assert.equal(mock.getOrder('ord-deferred')?.generation_attempts, 0);
  assert.equal(mock.getOrder('ord-deferred')?.status, 'pago');

  // Exhausted order is still blocked BEFORE calling Gemini
  const blocked = await assertOrderAuthorizedForPipeline(
    { headers: {} },
    'ord-exhausted',
    'tok-exh',
    { isNewRun: false, enforceQuotaOnly: true, supabaseClient: mock.client }
  );
  assert.equal(blocked.authorized, false);
  assert.equal(blocked.statusCode, 429);

  // Committing after successful analysis increments generation_attempts and sets gerando_sprites
  await commitOrderGenerationAttempt(preCheck.order, preCheck.isAdmin, mock.client);
  assert.equal(mock.getOrder('ord-deferred')?.generation_attempts, 1);
  assert.equal(mock.getOrder('ord-deferred')?.status, 'gerando_sprites');
});



