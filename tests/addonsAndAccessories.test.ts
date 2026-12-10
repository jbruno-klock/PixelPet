import assert from 'node:assert/strict';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  DEFAULT_ACCESSORIES_CONFIG,
  DEFAULT_ADDONS_CONFIG,
  STRICT_NO_ACCESSORIES_RULE,
  resolveSelectedAccessoryAndPrice,
  resolveSelectedAddonsAndPrice,
} from '../api/_lib/storeCatalog.js';
import { processCreatePayment } from '../api/_lib/handlers/paymentsCreate.js';
import { processValidateCoupon } from '../api/_lib/handlers/couponsValidate.js';
import { buildWindowsEnginePs1 } from '../api/_lib/windowsEngine.js';
import {
  SECONDARY_SHEET_GRID,
  buildPrimarySheetPrompt,
  buildSecondarySheetPrompt,
  buildTertiarySheetPrompt,
  getTertiarySheetGrid,
} from '../api/_lib/spritePrompts.js';
import {
  buildSinglePetPreviewPrompt,
  type NormalizedPreviewRequest,
} from '../api/_lib/previewPet.js';
import { DEFAULT_PALETTES, buildDefaultSpeciesProfile } from '../api/_lib/defaults.js';
import type { BackendOrderInput, BackendPetInput } from '../api/_lib/types.js';
import {
  addonsConfigToToyCatalog,
  accessoriesConfigToCatalog,
  resolveClientAccessoriesPricing,
  resolveClientAddonsPricing,
} from '../src/lib/storeCatalog.js';

function createMockSupabase(initial: {
  settings: Record<string, unknown>;
  coupons?: Array<Record<string, unknown>>;
}) {
  const insertedOrders: Array<Record<string, unknown>> = [];
  const updatedOrders: Array<{ id: string; patch: Record<string, unknown> }> = [];
  const coupons = new Map<string, Record<string, unknown>>();
  for (const c of initial.coupons || []) {
    coupons.set(String(c.code).toUpperCase(), { ...c });
  }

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
        if (!row || row.active === false) return { data: false, error: null };
        row.used_count = Number(row.used_count ?? 0) + 1;
        return { data: true, error: null };
      }
      return { data: null, error: { message: `Unknown RPC: ${fn}` } };
    },
    from(table: string) {
      if (table === 'store_settings') {
        return {
          select() {
            return {
              eq() {
                return {
                  async maybeSingle() {
                    return { data: initial.settings, error: null };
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
                    const found = coupons.get(String(val || '').toUpperCase()) || null;
                    return { data: found, error: null };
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
            const row = { id: `order-${insertedOrders.length + 1}`, ...payload };
            insertedOrders.push(row);
            return {
              select() {
                return {
                  async single() {
                    return { data: row, error: null };
                  },
                };
              },
            };
          },
          update(patch: Record<string, unknown>) {
            return {
              eq(_col: string, val: unknown) {
                updatedOrders.push({ id: String(val), patch });
                return Promise.resolve({ data: null, error: null });
              },
            };
          },
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    },
  };

  return {
    client: client as unknown as SupabaseClient,
    insertedOrders,
    updatedOrders,
  };
}

const SAMPLE_PET: BackendPetInput = {
  name: 'Milo',
  animalType: 'gato',
  size: 'medio',
  personality: 'eletrico',
  accessories: ['nenhum'],
  customDescription: 'Gato caramelo dócil com peito branco',
};

const SAMPLE_CHARACTER_SHEET =
  'Gato doméstico alaranjado com peito branco, listras suaves na cauda e olhos âmbar.';

function makeOrder(selectedAddons: string[]): BackendOrderInput {
  return {
    id: 'PP-2026-TEST',
    packageType: 'individual',
    selectedAddons,
    toys: selectedAddons,
    pets: [SAMPLE_PET],
  };
}

test('resolveSelectedAddonsAndPrice & client mirror enforce ball free, individual prices, bundle lock, and auto-combo upgrade', () => {
  const toysCatalog = addonsConfigToToyCatalog(DEFAULT_ADDONS_CONFIG);

  const onlyBall = resolveSelectedAddonsAndPrice(['ball'], DEFAULT_ADDONS_CONFIG);
  assert.deepEqual(onlyBall.selectedAddons, ['ball']);
  assert.equal(onlyBall.addonsTotal, 0);
  assert.equal(onlyBall.bundleApplied, false);

  const withMouse = resolveSelectedAddonsAndPrice(['ball', 'mouse'], DEFAULT_ADDONS_CONFIG);
  assert.deepEqual(withMouse.selectedAddons, ['ball', 'mouse']);
  assert.equal(withMouse.addonsTotal, 9.9);
  assert.equal(withMouse.bundleApplied, false);

  const withButterfly = resolveSelectedAddonsAndPrice(['butterfly'], DEFAULT_ADDONS_CONFIG);
  assert.deepEqual(withButterfly.selectedAddons, ['ball', 'butterfly']);
  assert.equal(withButterfly.addonsTotal, 9.9);

  // Bundle includes mouse + butterfly without double-charging
  const withBundle = resolveSelectedAddonsAndPrice(
    ['ball', 'mouse', 'butterfly', 'bundle'],
    DEFAULT_ADDONS_CONFIG
  );
  assert.equal(withBundle.addonsTotal, 14.9);
  assert.equal(withBundle.bundleApplied, true);
  assert.ok(withBundle.selectedAddons.includes('mouse'));
  assert.ok(withBundle.selectedAddons.includes('butterfly'));
  assert.ok(withBundle.selectedAddons.includes('bundle'));

  // Selecting mouse + butterfly individually when sum (19.80) > bundle (14.90) auto-applies bundle
  const autoUpgrade = resolveSelectedAddonsAndPrice(
    ['ball', 'mouse', 'butterfly'],
    DEFAULT_ADDONS_CONFIG
  );
  assert.equal(autoUpgrade.addonsTotal, 14.9);
  assert.equal(autoUpgrade.bundleApplied, true);
  assert.equal(autoUpgrade.bundleSavings, 4.9);
  assert.ok(autoUpgrade.selectedAddons.includes('bundle'));

  const clientMirror = resolveClientAddonsPricing(['ball', 'mouse', 'butterfly'], toysCatalog);
  assert.equal(clientMirror.addonsTotal, 14.9);
  assert.equal(clientMirror.bundleApplied, true);
  assert.equal(clientMirror.bundleSavings, 4.9);

  // Inactive addon is ignored and cannot be charged
  const customAddons = DEFAULT_ADDONS_CONFIG.map((item) =>
    item.id === 'mouse' ? { ...item, active: false } : item
  );
  const inactiveResult = resolveSelectedAddonsAndPrice(['ball', 'mouse'], customAddons);
  assert.deepEqual(inactiveResult.selectedAddons, ['ball']);
  assert.equal(inactiveResult.addonsTotal, 0);
});

test('resolveSelectedAccessoryAndPrice handles Nenhum, free accessories, and paid extra accessories', () => {
  const customAccessories = DEFAULT_ACCESSORIES_CONFIG.map((acc) =>
    acc.id === 'bandana' ? { ...acc, price: 4.5 } : acc
  );

  const noneRes = resolveSelectedAccessoryAndPrice({
    rawSelectedAccessory: 'Nenhum',
    pets: [{ ...SAMPLE_PET, accessories: ['nenhum'] }],
    rawAccessoriesConfig: customAccessories,
  });
  assert.equal(noneRes.selectedAccessory, 'Nenhum');
  assert.equal(noneRes.accessoryPrice, 0);

  const paidRes = resolveSelectedAccessoryAndPrice({
    pets: [{ ...SAMPLE_PET, accessories: ['bandana'] }],
    rawAccessoriesConfig: customAccessories,
  });
  assert.equal(paidRes.selectedAccessory, 'Bandana');
  assert.equal(paidRes.accessoryPrice, 4.5);

  const clientRes = resolveClientAccessoriesPricing(
    [{ accessories: ['bandana'] }],
    accessoriesConfigToCatalog(customAccessories)
  );
  assert.equal(clientRes.selectedAccessory, 'Bandana');
  assert.equal(clientRes.accessoryPrice, 4.5);
});

test('processCreatePayment recalculates addons + priced accessory server-side, applies coupon + Pix, and persists metadata', async () => {
  const customAddons = DEFAULT_ADDONS_CONFIG.map((item) => ({ ...item }));
  const customAccessories = DEFAULT_ACCESSORIES_CONFIG.map((item) =>
    item.id === 'oculos' ? { ...item, price: 5.0 } : item
  );

  const { client, insertedOrders } = createMockSupabase({
    settings: {
      id: 1,
      price_one_pet: 20.0,
      price_two_pets: 35.0,
      pix_discount_percent: 10,
      accepting_orders: true,
      addons_config: customAddons,
      accessories_config: customAccessories,
    },
    coupons: [
      {
        id: 'c1',
        code: 'DESC5',
        description: 'R$ 5 off',
        discount_type: 'fixed',
        discount_value: 5,
        applies_to: 'all',
        min_order_value: 0,
        max_uses: 10,
        used_count: 0,
        expires_at: null,
        active: true,
      },
    ],
  });

  let capturedMpAmount = 0;
  const mockFetch: typeof fetch = (async (_url, init) => {
    const sent = JSON.parse(String(init?.body || '{}'));
    capturedMpAmount = Number(sent.transaction_amount || 0);
    return new Response(
      JSON.stringify({
        id: 998877,
        status: 'pending',
        point_of_interaction: {
          transaction_data: {
            qr_code: '000201PIXCODE',
            qr_code_base64: 'AAAABBBB',
            ticket_url: 'https://mp.example/ticket',
          },
        },
      }),
      { status: 201, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  // Base 20.00 + mouse (9.90) + butterfly (9.90) -> auto bundle 14.90 + oculos (5.00) = Subtotal 39.90
  // Coupon DESC5 (-5.00) -> 34.90
  // Pix 10% (-3.49) -> Final 31.41
  const res = await processCreatePayment(
    {
      method: 'POST',
      body: {
        paymentMethod: 'pix',
        customerName: 'Maria Silva',
        customerEmail: 'maria@example.com',
        planType: '1_pet',
        selectedAddons: ['ball', 'mouse', 'butterfly'],
        selectedAccessory: 'Óculos',
        couponCode: 'DESC5',
        // Attempted client tampering should be ignored
        totalPrice: 1.0,
        pets: [{ ...SAMPLE_PET, accessories: ['oculos'] }],
      },
    },
    {
      supabaseClient: client,
      fetchFn: mockFetch,
      mpAccessToken: 'TEST-TOKEN',
      appUrl: 'https://pixelpetstudio.vercel.app',
    }
  );

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.basePrice, 20);
  assert.equal(res.body.addonsTotal, 14.9);
  assert.equal(res.body.accessoryPrice, 5);
  assert.equal(res.body.subtotalPrice, 39.9);
  assert.equal(res.body.couponDiscount, 5);
  assert.equal(res.body.pixDiscount, 3.49);
  assert.equal(res.body.totalPrice, 31.41);
  assert.equal(capturedMpAmount, 31.41);

  assert.equal(insertedOrders.length, 1);
  assert.deepEqual(insertedOrders[0].selected_addons, ['ball', 'mouse', 'butterfly', 'bundle']);
  assert.equal(insertedOrders[0].selected_accessory, 'Óculos');
  assert.equal(insertedOrders[0].addons_total, 19.9);
  assert.equal(insertedOrders[0].total_price, 31.41);
});

test('processValidateCoupon computes discount over full subtotal including toys and priced accessories', async () => {
  const { client } = createMockSupabase({
    settings: {
      id: 1,
      price_one_pet: 20.0,
      price_two_pets: 35.0,
      addons_config: DEFAULT_ADDONS_CONFIG,
      accessories_config: DEFAULT_ACCESSORIES_CONFIG.map((a) =>
        a.id === 'bandana' ? { ...a, price: 5.1 } : a
      ),
    },
    coupons: [
      {
        id: 'c2',
        code: 'DEZOFF',
        description: '10% off',
        discount_type: 'percentage',
        discount_value: 10,
        applies_to: 'all',
        min_order_value: 30,
        max_uses: null,
        used_count: 0,
        expires_at: null,
        active: true,
      },
    ],
  });

  // 20.00 + 14.90 (bundle) + 5.10 (bandana) = 40.00 -> meets min_order_value 30, 10% = 4.00 -> final 36.00
  const res = await processValidateCoupon(
    {
      method: 'POST',
      body: {
        code: 'DEZOFF',
        planType: '1_pet',
        selectedAddons: ['ball', 'bundle'],
        pets: [{ ...SAMPLE_PET, accessories: ['bandana'] }],
      },
    },
    { supabaseClient: client }
  );

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.valid, true);
  assert.equal(res.body.basePrice, 40);
  assert.equal(res.body.addonsTotal, 14.9);
  assert.equal(res.body.accessoryPrice, 5.1);
  assert.equal(res.body.discountAmount, 4);
  assert.equal(res.body.finalPrice, 36);
});

test('buildWindowsEnginePs1 injects exact C# 5.0 UNLOCK_* flags matching purchased addons', () => {
  const onlyBall = buildWindowsEnginePs1(makeOrder(['ball']));
  assert.ok(onlyBall.includes('private const bool UNLOCK_MOUSE = false;'));
  assert.ok(onlyBall.includes('private const bool UNLOCK_BUTTERFLY = false;'));
  assert.ok(onlyBall.includes('private const bool UNLOCK_AUTO_HUNT = false;'));

  const onlyMouse = buildWindowsEnginePs1(makeOrder(['ball', 'mouse']));
  assert.ok(onlyMouse.includes('private const bool UNLOCK_MOUSE = true;'));
  assert.ok(onlyMouse.includes('private const bool UNLOCK_BUTTERFLY = false;'));
  assert.ok(onlyMouse.includes('private const bool UNLOCK_AUTO_HUNT = false;'));

  const onlyButterfly = buildWindowsEnginePs1(makeOrder(['ball', 'butterfly']));
  assert.ok(onlyButterfly.includes('private const bool UNLOCK_MOUSE = false;'));
  assert.ok(onlyButterfly.includes('private const bool UNLOCK_BUTTERFLY = true;'));
  assert.ok(onlyButterfly.includes('private const bool UNLOCK_AUTO_HUNT = false;'));

  const bundle = buildWindowsEnginePs1(makeOrder(['ball', 'bundle']));
  assert.ok(bundle.includes('private const bool UNLOCK_MOUSE = true;'));
  assert.ok(bundle.includes('private const bool UNLOCK_BUTTERFLY = true;'));
  assert.ok(bundle.includes('private const bool UNLOCK_AUTO_HUNT = true;'));

  const legacyBundle = buildWindowsEnginePs1(makeOrder(['pacote_completo']));
  assert.ok(legacyBundle.includes('private const bool UNLOCK_MOUSE = true;'));
  assert.ok(legacyBundle.includes('private const bool UNLOCK_BUTTERFLY = true;'));
  assert.ok(legacyBundle.includes('private const bool UNLOCK_AUTO_HUNT = true;'));

  // C# 5.0 strict check: no null-conditional, no string interpolation, no out var, no nameof
  for (const script of [onlyBall, onlyMouse, onlyButterfly, bundle]) {
    assert.ok(!/\?\.|\$"|\bout\s+var\b|\bnameof\(/.test(script));
  }
});

test('All 3 sprite sheet prompts and live preview strictly enforce NO ACCESSORIES ALLOWED when Nenhum is selected', () => {
  const palette = DEFAULT_PALETTES.gato;
  const grid3 = getTertiarySheetGrid('eletrico');

  const p1 = buildPrimarySheetPrompt({
    pet: SAMPLE_PET,
    characterSheet: SAMPLE_CHARACTER_SHEET,
    palette,
    selectedAccessory: 'Nenhum',
  });
  const p2 = buildSecondarySheetPrompt({
    pet: SAMPLE_PET,
    characterSheet: SAMPLE_CHARACTER_SHEET,
    palette,
    grid: SECONDARY_SHEET_GRID,
    selectedAccessory: 'Nenhum',
  });
  const p3 = buildTertiarySheetPrompt({
    pet: SAMPLE_PET,
    characterSheet: SAMPLE_CHARACTER_SHEET,
    palette,
    grid: grid3,
    selectedAccessory: 'Nenhum',
  });

  const basePreviewReq: NormalizedPreviewRequest = {
    sessionId: 'test-session',
    petName: 'Milo',
    animalType: 'gato',
    customAnimalLabel: '',
    speciesDescription: 'gato laranja',
    personality: 'eletrico',
    accessories: [],
    visualDetails: '',
    visualTraits: [],
    speciesProfile: buildDefaultSpeciesProfile('gato', ''),
    photos: [],
    photoUrls: [],
  };
  const preview = buildSinglePetPreviewPrompt(basePreviewReq);

  for (const prompt of [p1, p2, p3, preview]) {
    assert.ok(
      prompt.includes(STRICT_NO_ACCESSORIES_RULE),
      'Prompt must include exact verbatim NO ACCESSORIES ALLOWED rule when Nenhum is selected'
    );
  }

  // When a specific accessory IS chosen, enforce exclusively that accessory and NOT the no-accessories rule
  const petWithBandana: BackendPetInput = {
    ...SAMPLE_PET,
    accessories: ['Bandana'],
  };
  const p1Acc = buildPrimarySheetPrompt({
    pet: petWithBandana,
    characterSheet: SAMPLE_CHARACTER_SHEET,
    palette,
    selectedAccessory: 'Bandana',
  });
  const p2Acc = buildSecondarySheetPrompt({
    pet: petWithBandana,
    characterSheet: SAMPLE_CHARACTER_SHEET,
    palette,
    grid: SECONDARY_SHEET_GRID,
    selectedAccessory: 'Bandana',
  });
  const p3Acc = buildTertiarySheetPrompt({
    pet: petWithBandana,
    characterSheet: SAMPLE_CHARACTER_SHEET,
    palette,
    grid: grid3,
    selectedAccessory: 'Bandana',
  });

  const previewAcc = buildSinglePetPreviewPrompt({
    ...basePreviewReq,
    accessories: ['Bandana'],
  });

  for (const prompt of [p1Acc, p2Acc, p3Acc, previewAcc]) {
    assert.ok(!prompt.includes(STRICT_NO_ACCESSORIES_RULE));
    assert.ok(prompt.includes('Bandana'));
    assert.ok(prompt.includes('EXCLUSIVELY'));
  }
});
