import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  calculateFinalOrderTotals,
  consumeCouponUse,
  normalizeCouponCode,
  resolvePixDiscountPercent,
  roundCurrency,
  validateAndCalculateCoupon,
} from '../_lib/coupons.js';
import { parseRequestBody } from '../_lib/defaults.js';
import {
  MercadoPagoConfigError,
  buildMercadoPagoDebug,
  getMercadoPagoTokenOrThrow,
} from '../_lib/mercadoPago.js';
import {
  resolveSelectedAccessoryAndPrice,
  resolveSelectedAddonsAndPrice,
} from '../_lib/storeCatalog.js';
import { getSupabaseAdmin } from '../_lib/supabaseAdmin.js';
import type { ApiRequest, ApiResponse, BackendPetInput } from '../_lib/types.js';

const STORE_SETTINGS_ROW_ID = 1;
const DEFAULT_BASE_URL = 'https://pixelpetstudio.vercel.app';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface CreatePaymentDeps {
  supabaseClient?: SupabaseClient;
  fetchFn?: typeof fetch;
  mpAccessToken?: string;
  appUrl?: string;
  nowDate?: Date;
}

function resolveBaseUrl(override?: string): string {
  const raw = String(override || process.env.APP_URL || '').trim();
  if (!raw || raw === 'MY_APP_URL') return DEFAULT_BASE_URL;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return DEFAULT_BASE_URL;
    }
    return raw.replace(/\/+$/, '');
  } catch {
    return DEFAULT_BASE_URL;
  }
}

function sanitizePhotoPaths(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((p) => (typeof p === 'string' ? p.trim() : ''))
    .filter((p) => p.length > 0 && p.length <= 300 && !p.includes('..') && !p.startsWith('/'))
    .slice(0, 6);
}

function formatPetNotes(pet?: BackendPetInput): string {
  if (!pet) return '';
  const parts: string[] = [];
  const accs = (Array.isArray(pet.accessories) ? pet.accessories : []).filter(
    (a) => typeof a === 'string' && a.trim().length > 0 && a.trim().toLowerCase() !== 'nenhum'
  );
  if (accs.length > 0) {
    parts.push(`Acessórios: ${accs.join(', ')}`);
  }
  const desc = typeof pet.customDescription === 'string' ? pet.customDescription.trim() : '';
  if (desc) {
    parts.push(desc);
  }
  return parts.join(' | ').slice(0, 1000);
}

function getFirstName(fullName: string): string {
  const first = fullName.trim().split(/\s+/)[0] || 'Cliente';
  return first.slice(0, 60);
}

export async function processCreatePayment(
  req: ApiRequest,
  deps: CreatePaymentDeps = {}
): Promise<{ statusCode: number; body: Record<string, unknown> }> {
  const body = parseRequestBody(req.body);
  const fetchFn = deps.fetchFn || fetch;

  const paymentMethodRaw = String(body.paymentMethod ?? body.payment_method ?? '')
    .trim()
    .toLowerCase();
  if (paymentMethodRaw !== 'pix' && paymentMethodRaw !== 'card') {
    return {
      statusCode: 400,
      body: { error: 'Forma de pagamento inválida. Escolha "pix" ou "card".' },
    };
  }
  const paymentMethod: 'pix' | 'card' = paymentMethodRaw;

  const customerName = String(body.customerName ?? body.customer_name ?? '')
    .trim()
    .slice(0, 120);
  const customerEmail = String(body.customerEmail ?? body.customer_email ?? '')
    .trim()
    .toLowerCase()
    .slice(0, 160);
  const customerWhatsapp = String(body.customerWhatsapp ?? body.customer_whatsapp ?? '')
    .trim()
    .slice(0, 40);

  if (!customerName || !EMAIL_RE.test(customerEmail)) {
    return {
      statusCode: 400,
      body: { error: 'Informe nome completo e um e-mail válido para continuar com o pagamento.' },
    };
  }

  const petsArr = Array.isArray(body.pets) ? (body.pets as BackendPetInput[]) : [];
  const rawPlan = String(body.plan_type ?? body.planType ?? body.packageType ?? '')
    .trim()
    .toLowerCase();
  const isTwoPets = rawPlan === '2_pets' || rawPlan === 'duo';
  const planType: '1_pet' | '2_pets' = isTwoPets ? '2_pets' : '1_pet';
  const requestedCouponCode = normalizeCouponCode(body.couponCode ?? body.coupon_code ?? '');

  const pet1 = petsArr[0];
  const pet2 = isTwoPets ? petsArr[1] : undefined;

  const petName = String(body.pet_name ?? pet1?.name ?? 'Pet')
    .trim()
    .slice(0, 80);
  const petSpecies = String(
    body.pet_species ?? pet1?.customAnimalLabel ?? pet1?.animalType ?? 'gato'
  )
    .trim()
    .slice(0, 80);
  const petSize = String(body.pet_size ?? pet1?.size ?? 'medio')
    .trim()
    .slice(0, 40);
  const petPersonality = String(body.pet_personality ?? pet1?.personality ?? 'carinhoso')
    .trim()
    .slice(0, 80);
  const petNotes = String(body.pet_notes ?? formatPetNotes(pet1))
    .trim()
    .slice(0, 1000);

  const secondPetName = isTwoPets
    ? String(body.second_pet_name ?? pet2?.name ?? '')
        .trim()
        .slice(0, 80) || null
    : null;
  const secondPetSpecies = isTwoPets
    ? String(body.second_pet_species ?? pet2?.customAnimalLabel ?? pet2?.animalType ?? '')
        .trim()
        .slice(0, 80) || null
    : null;
  const secondPetPersonality = isTwoPets
    ? String(body.second_pet_personality ?? pet2?.personality ?? '')
        .trim()
        .slice(0, 80) || null
    : null;
  const secondPetNotes = isTwoPets
    ? String(body.second_pet_notes ?? formatPetNotes(pet2))
        .trim()
        .slice(0, 1000) || null
    : null;

  const photoPaths = sanitizePhotoPaths(body.photo_paths ?? body.photoPaths);

  let supabaseAdmin: SupabaseClient;
  try {
    supabaseAdmin = deps.supabaseClient || getSupabaseAdmin();
  } catch (err) {
    return {
      statusCode: 503,
      body: {
        error:
          err instanceof Error ? err.message : 'Servidor Supabase não configurado corretamente.',
      },
    };
  }

  // 1. NEVER trust client price: fetch authoritative pricing & availability from store_settings (id = 1)
  const { data: settingsData, error: settingsError } = await supabaseAdmin
    .from('store_settings')
    .select('*')
    .eq('id', STORE_SETTINGS_ROW_ID)
    .maybeSingle();

  const settings = settingsData as {
    id?: number;
    price_one_pet?: number | string;
    price_two_pets?: number | string;
    pix_discount_percent?: number | string | null;
    accepting_orders?: boolean;
    addons_config?: unknown;
    accessories_config?: unknown;
  } | null;

  if (settingsError || !settings) {
    console.error('payments/create store_settings error:', settingsError);
    return {
      statusCode: 500,
      body: { error: 'Não foi possível consultar os preços oficiais da loja.' },
    };
  }

  if (settings.accepting_orders === false) {
    return {
      statusCode: 403,
      body: { error: 'Novos pedidos estão temporariamente pausados no momento.' },
    };
  }

  const basePrice = roundCurrency(
    isTwoPets ? Number(settings.price_two_pets) : Number(settings.price_one_pet)
  );

  if (!Number.isFinite(basePrice) || basePrice <= 0) {
    return {
      statusCode: 500,
      body: { error: 'Preço configurado na loja inválido. Verifique store_settings.' },
    };
  }

  // 1B. Server-side recalculation of interactive toys (addons_config) and optional accessories (accessories_config)
  const addonsResolved = resolveSelectedAddonsAndPrice(
    body.selectedAddons ?? body.selected_addons ?? body.toys,
    settings.addons_config
  );
  const activePetsForPricing = isTwoPets
    ? [pet1, pet2].filter((p): p is BackendPetInput => Boolean(p))
    : [pet1].filter((p): p is BackendPetInput => Boolean(p));
  const accessoryResolved = resolveSelectedAccessoryAndPrice({
    rawSelectedAccessory: body.selectedAccessory ?? body.selected_accessory,
    pets: activePetsForPricing,
    rawAccessoriesConfig: settings.accessories_config,
  });
  const extrasTotal = roundCurrency(addonsResolved.addonsTotal + accessoryResolved.accessoryPrice);
  const subtotalBeforeDiscounts = roundCurrency(basePrice + extrasTotal);

  // 2. Revalidate optional coupon strictly on the server against full authoritative subtotal
  let appliedCouponCode: string | null = null;
  let couponDiscount = 0;

  if (requestedCouponCode) {
    const couponCheck = await validateAndCalculateCoupon({
      supabase: supabaseAdmin,
      code: requestedCouponCode,
      planType,
      basePrice: subtotalBeforeDiscounts,
      nowDate: deps.nowDate,
    });

    if (!couponCheck.valid) {
      return {
        statusCode: 400,
        body: { error: couponCheck.message || 'Cupom inválido ou expirado.' },
      };
    }

    appliedCouponCode = couponCheck.code;
    couponDiscount = couponCheck.discountAmount;
  }

  // 3. Calculate Pix discount on top of post-coupon value (using store_settings.pix_discount_percent)
  const pixDiscountPercent = resolvePixDiscountPercent(settings.pix_discount_percent, 5);
  const totals = calculateFinalOrderTotals({
    basePrice: subtotalBeforeDiscounts,
    couponDiscount,
    paymentMethod,
    pixDiscountPercent,
  });

  const generatedToken = crypto.randomUUID();
  const baseOrderFields = {
    customer_name: customerName,
    customer_email: customerEmail,
    customer_whatsapp: customerWhatsapp,
    plan_type: planType,
    subtotal_price: totals.subtotalPrice,
    coupon_code: appliedCouponCode,
    discount_amount: totals.totalDiscountAmount,
    total_price: totals.totalPrice,
    selected_addons: addonsResolved.selectedAddons,
    selected_accessory: accessoryResolved.selectedAccessory,
    addons_total: extrasTotal,
    pet_name: petName,
    pet_species: petSpecies,
    pet_size: petSize,
    pet_personality: petPersonality,
    pet_notes: petNotes,
    second_pet_name: secondPetName,
    second_pet_species: secondPetSpecies,
    second_pet_personality: secondPetPersonality,
    second_pet_notes: secondPetNotes,
    photo_paths: photoPaths,
    access_token: generatedToken,
  };

  // 4A. Special 100% courtesy coupon flow (totalPrice <= 0): consume coupon atomically & approve immediately without Mercado Pago
  if (totals.totalPrice <= 0 && appliedCouponCode) {
    const consumed = await consumeCouponUse(supabaseAdmin, appliedCouponCode);
    if (!consumed) {
      return {
        statusCode: 400,
        body: {
          error:
            'Não foi possível aplicar este cupom de cortesia (limite de usos atingido ou cupom expirado).',
        },
      };
    }

    const paidAtIso = (deps.nowDate || new Date()).toISOString();
    const { data: freeOrder, error: freeInsertError } = await supabaseAdmin
      .from('orders')
      .insert({
        ...baseOrderFields,
        total_price: 0,
        status: 'pago',
        payment_status: 'approved',
        payment_provider: 'coupon',
        payment_method: 'coupon_free',
        paid_at: paidAtIso,
      })
      .select('id, access_token')
      .single();

    if (freeInsertError || !freeOrder?.id) {
      console.error('payments/create insert free order error:', freeInsertError);
      return {
        statusCode: 500,
        body: { error: 'Não foi possível registrar o pedido gratuito no banco de dados.' },
      };
    }

    return {
      statusCode: 200,
      body: {
        orderId: String(freeOrder.id),
        accessToken: String(freeOrder.access_token || generatedToken),
        basePrice,
        addonsTotal: addonsResolved.addonsTotal,
        accessoryPrice: accessoryResolved.accessoryPrice,
        selectedAddons: addonsResolved.selectedAddons,
        selectedAccessory: accessoryResolved.selectedAccessory,
        subtotalPrice: totals.subtotalPrice,
        couponCode: appliedCouponCode,
        couponDiscount: totals.couponDiscount,
        pixDiscount: 0,
        discountAmount: totals.totalDiscountAmount,
        totalPrice: 0,
        status: 'pago',
        paymentStatus: 'approved',
        paymentMethod: 'coupon_free',
        paidAt: paidAtIso,
        freeOrder: true,
      },
    };
  }

  // 4B. Paid order flow: verify Mercado Pago token BEFORE inserting pending order
  let mpToken: string;
  try {
    mpToken = getMercadoPagoTokenOrThrow(deps.mpAccessToken);
  } catch (err) {
    if (err instanceof MercadoPagoConfigError) {
      return {
        statusCode: err.statusCode,
        body: err.payload as unknown as Record<string, unknown>,
      };
    }
    throw err;
  }

  const { data: insertedOrder, error: insertError } = await supabaseAdmin
    .from('orders')
    .insert({
      ...baseOrderFields,
      status: 'aguardando_pagamento',
      payment_status: 'pending',
      payment_provider: 'mercadopago',
      payment_method: paymentMethod,
    })
    .select('id, access_token')
    .single();

  if (insertError || !insertedOrder?.id) {
    console.error('payments/create insert order error:', insertError);
    return {
      statusCode: 500,
      body: { error: 'Não foi possível registrar o pedido no banco de dados.' },
    };
  }

  const orderId = String(insertedOrder.id);
  const accessToken = String(insertedOrder.access_token || generatedToken);
  const baseUrl = resolveBaseUrl(deps.appUrl);
  const notificationUrl = `${baseUrl}/api/payments/webhook`;
  const itemDescription = `PixelPet Studio - ${petName}`;

  // 5A. Pix transparente via Mercado Pago HTTPS /v1/payments (fetch nativo, sem SDK e sem redirect)
  if (paymentMethod === 'pix') {
    const mpResponse = await fetchFn('https://api.mercadopago.com/v1/payments', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${mpToken}`,
        'Content-Type': 'application/json',
        'X-Idempotency-Key': crypto.randomUUID(),
      },
      body: JSON.stringify({
        transaction_amount: Number(totals.totalPrice),
        description: itemDescription,
        payment_method_id: 'pix',
        external_reference: orderId,
        notification_url: notificationUrl,
        payer: {
          email: customerEmail,
          first_name: getFirstName(customerName),
        },
      }),
    });

    const mpData = (await mpResponse.json().catch(() => ({}))) as {
      id?: string | number;
      date_of_expiration?: string;
      message?: string;
      cause?: Array<{ description?: string }>;
      point_of_interaction?: {
        transaction_data?: {
          qr_code?: string;
          qr_code_base64?: string;
          ticket_url?: string;
        };
      };
    };

    if (!mpResponse.ok || !mpData?.id) {
      const detail =
        mpData?.cause?.[0]?.description ||
        mpData?.message ||
        `HTTP ${mpResponse.status} ao criar cobrança Pix no Mercado Pago.`;
      const debug = buildMercadoPagoDebug(mpToken);
      console.error('Mercado Pago Pix create error:', mpResponse.status, detail, debug);
      return {
        statusCode: 502,
        body: {
          error: `Erro ao gerar cobrança Pix no Mercado Pago: ${detail}`,
          debug,
        },
      };
    }

    const paymentId = String(mpData.id);
    await supabaseAdmin.from('orders').update({ payment_id: paymentId }).eq('id', orderId);

    const txData = mpData.point_of_interaction?.transaction_data || {};
    return {
      statusCode: 200,
      body: {
        orderId,
        accessToken,
        basePrice,
        addonsTotal: addonsResolved.addonsTotal,
        accessoryPrice: accessoryResolved.accessoryPrice,
        selectedAddons: addonsResolved.selectedAddons,
        selectedAccessory: accessoryResolved.selectedAccessory,
        subtotalPrice: totals.subtotalPrice,
        couponCode: appliedCouponCode,
        couponDiscount: totals.couponDiscount,
        pixDiscount: totals.pixDiscount,
        discountAmount: totals.totalDiscountAmount,
        totalPrice: totals.totalPrice,
        pix: {
          paymentId,
          qrCode: String(txData.qr_code || ''),
          qrCodeBase64: String(txData.qr_code_base64 || ''),
          ticketUrl: String(txData.ticket_url || ''),
          expiresAt: mpData.date_of_expiration || null,
        },
      },
    };
  }

  // 5B. Cartão via Mercado Pago Checkout Pro HTTPS (/checkout/preferences)
  const mpPrefResponse = await fetchFn('https://api.mercadopago.com/checkout/preferences', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${mpToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      items: [
        {
          title: itemDescription,
          quantity: 1,
          currency_id: 'BRL',
          unit_price: Number(totals.totalPrice),
        },
      ],
      payer: {
        email: customerEmail,
        name: customerName,
      },
      external_reference: orderId,
      notification_url: notificationUrl,
      back_urls: {
        success: `${baseUrl}/?orderId=${encodeURIComponent(orderId)}&token=${encodeURIComponent(accessToken)}&payment_return=success`,
        pending: `${baseUrl}/?orderId=${encodeURIComponent(orderId)}&token=${encodeURIComponent(accessToken)}&payment_return=pending`,
        failure: `${baseUrl}/?orderId=${encodeURIComponent(orderId)}&token=${encodeURIComponent(accessToken)}&payment_return=failure`,
      },
      auto_return: 'approved',
    }),
  });

  const mpPref = (await mpPrefResponse.json().catch(() => ({}))) as {
    id?: string;
    init_point?: string;
    message?: string;
    cause?: Array<{ description?: string }>;
  };

  if (!mpPrefResponse.ok || !mpPref?.init_point) {
    const detail =
      mpPref?.cause?.[0]?.description ||
      mpPref?.message ||
      `HTTP ${mpPrefResponse.status} ao criar Checkout Pro no Mercado Pago.`;
    const debug = buildMercadoPagoDebug(mpToken);
    console.error('Mercado Pago Checkout Pro error:', mpPrefResponse.status, detail, debug);
    return {
      statusCode: 502,
      body: {
        error: `Erro ao criar checkout de cartão no Mercado Pago: ${detail}`,
        debug,
      },
    };
  }

  return {
    statusCode: 200,
    body: {
      orderId,
      accessToken,
      basePrice,
      addonsTotal: addonsResolved.addonsTotal,
      accessoryPrice: accessoryResolved.accessoryPrice,
      selectedAddons: addonsResolved.selectedAddons,
      selectedAccessory: accessoryResolved.selectedAccessory,
      subtotalPrice: totals.subtotalPrice,
      couponCode: appliedCouponCode,
      couponDiscount: totals.couponDiscount,
      pixDiscount: 0,
      discountAmount: totals.totalDiscountAmount,
      totalPrice: totals.totalPrice,
      checkoutUrl: String(mpPref.init_point),
    },
  };
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method === 'OPTIONS') {
    res.status(204);
    res.end?.();
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Método não permitido. Use POST.' });
    return;
  }

  try {
    const result = await processCreatePayment(req);
    res.status(result.statusCode).json(result.body);
  } catch (error) {
    console.error('payments/create unexpected error:', error);
    res.status(500).json({ error: 'Erro interno ao criar pagamento.' });
  }
}
