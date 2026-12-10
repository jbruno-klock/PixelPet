import type { SupabaseClient } from '@supabase/supabase-js';
import { consumeCouponUse } from '../_lib/coupons.js';
import {
  MercadoPagoConfigError,
  buildMercadoPagoDebug,
  getMercadoPagoTokenOrThrow,
} from '../_lib/mercadoPago.js';
import { timingSafeTokenEqual, verifyAdmin } from '../_lib/orderGuard.js';
import { ensureOrderPwaToken, isValidPwaToken } from '../_lib/pwaData.js';
import { getSupabaseAdmin } from '../_lib/supabaseAdmin.js';
import type { ApiRequest, ApiResponse } from '../_lib/types.js';

const NUMERIC_PAYMENT_ID_RE = /^\d{1,32}$/;
const NEGATIVE_STATUSES = new Set(['rejected', 'cancelled', 'refunded']);
const APPROVED_ORDER_STATUSES = new Set(['pago', 'gerando_sprites', 'pronto', 'enviado']);

export interface PaymentStatusDeps {
  supabaseClient?: SupabaseClient;
  fetchFn?: typeof fetch;
  mpAccessToken?: string;
}

interface MpPaymentEntry {
  id?: string | number;
  status?: string;
  transaction_amount?: number | string;
  external_reference?: string;
  date_approved?: string | null;
}

function getQueryParam(req: ApiRequest, key: string): string {
  const fromObj = req.query?.[key];
  if (typeof fromObj === 'string' && fromObj.trim()) {
    return fromObj.trim();
  }
  if (Array.isArray(fromObj) && typeof fromObj[0] === 'string' && fromObj[0].trim()) {
    return fromObj[0].trim();
  }
  if (typeof req.url === 'string' && req.url.includes('?')) {
    try {
      const parsed = new URL(req.url, 'http://localhost');
      return (parsed.searchParams.get(key) || '').trim();
    } catch {
      return '';
    }
  }
  return '';
}

export async function processPaymentStatus(
  req: ApiRequest,
  deps: PaymentStatusDeps = {}
): Promise<{ statusCode: number; body: Record<string, unknown> }> {
  const orderId = getQueryParam(req, 'orderId');
  const token = getQueryParam(req, 'token');
  const fetchFn = deps.fetchFn || fetch;

  if (!orderId) {
    return {
      statusCode: 400,
      body: { error: 'Parâmetro orderId obrigatório.' },
    };
  }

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

  const { data: order, error: fetchError } = await supabaseAdmin
    .from('orders')
    .select(
      'id, access_token, status, payment_status, payment_method, payment_id, total_price, coupon_code, paid_at, generation_attempts, max_generation_attempts, customer_name, customer_email, plan_type, selected_addons, selected_accessory, addons_total, pet_name, pet_species, pet_size, pet_personality, pet_notes, second_pet_name, second_pet_species, second_pet_personality, second_pet_notes, created_at'
    )
    .eq('id', orderId)
    .maybeSingle();

  if (fetchError) {
    console.error('payments/status DB error:', fetchError);
    return {
      statusCode: 500,
      body: { error: 'Erro ao consultar status do pedido.' },
    };
  }

  if (!order) {
    return {
      statusCode: 404,
      body: { error: 'Pedido não encontrado.' },
    };
  }

  const isAdmin = await verifyAdmin(req, supabaseAdmin);
  if (!isAdmin && !timingSafeTokenEqual(order.access_token, token)) {
    return {
      statusCode: 403,
      body: { error: 'Token de acesso inválido para consultar este pedido.' },
    };
  }

  let currentStatus = String(order.status || 'aguardando_pagamento')
    .trim()
    .toLowerCase();
  let currentPaymentStatus = String(order.payment_status || 'pending')
    .trim()
    .toLowerCase();
  let currentPaymentId = order.payment_id ? String(order.payment_id).trim() : null;
  let currentPaidAt: string | null = order.paid_at ? String(order.paid_at) : null;
  const totalPrice = Number(order.total_price ?? 0);

  // 1. If cancelled in Supabase (either status='cancelado' or payment_status='cancelled'),
  //    NEVER query Mercado Pago — sync both fields if needed and return immediately.
  if (currentStatus === 'cancelado' || currentPaymentStatus === 'cancelled') {
    if (currentStatus !== 'cancelado' || currentPaymentStatus !== 'cancelled') {
      try {
        await supabaseAdmin
          .from('orders')
          .update({ status: 'cancelado', payment_status: 'cancelled' })
          .eq('id', order.id);
      } catch (err) {
        console.warn('payments/status cancel sync warning:', err);
      }
    }
    currentStatus = 'cancelado';
    currentPaymentStatus = 'cancelled';
  }
  // 2. If admin moved status to pago/gerando_sprites/pronto/enviado while payment_status is still pending,
  //    sync payment_status='approved' in Supabase and skip Mercado Pago lookup.
  else if (APPROVED_ORDER_STATUSES.has(currentStatus)) {
    if (currentPaymentStatus !== 'approved') {
      const paidAtIso = currentPaidAt || new Date().toISOString();
      const orderCouponCode =
        typeof (order as { coupon_code?: unknown }).coupon_code === 'string'
          ? String((order as { coupon_code?: unknown }).coupon_code).trim()
          : '';
      try {
        if (currentPaymentStatus === 'pending') {
          const { data: transitioned } = await supabaseAdmin
            .from('orders')
            .update({
              payment_status: 'approved',
              ...(currentPaidAt ? {} : { paid_at: paidAtIso }),
            })
            .eq('id', order.id)
            .eq('payment_status', 'pending')
            .select('id');
          if (Array.isArray(transitioned) && transitioned.length > 0 && orderCouponCode) {
            await consumeCouponUse(supabaseAdmin, orderCouponCode);
          }
        } else {
          await supabaseAdmin
            .from('orders')
            .update({
              payment_status: 'approved',
              ...(currentPaidAt ? {} : { paid_at: paidAtIso }),
            })
            .eq('id', order.id);
        }
      } catch (err) {
        console.warn('payments/status approved sync warning:', err);
      }
      currentPaymentStatus = 'approved';
      currentPaidAt = paidAtIso;
    }
  }
  // 3. Otherwise, actively reconcile with Mercado Pago if still pending
  else if (currentPaymentStatus === 'pending') {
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

    try {
      let mpPayment: MpPaymentEntry | null = null;

      if (currentPaymentId && NUMERIC_PAYMENT_ID_RE.test(currentPaymentId)) {
        const mpRes = await fetchFn(
          `https://api.mercadopago.com/v1/payments/${encodeURIComponent(currentPaymentId)}`,
          {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${mpToken}`,
              'Content-Type': 'application/json',
            },
          }
        );
        if (mpRes.ok) {
          mpPayment = (await mpRes.json()) as MpPaymentEntry;
        } else {
          const mpErr = (await mpRes.json().catch(() => ({}))) as { message?: string };
          const debug = buildMercadoPagoDebug(mpToken);
          console.error('payments/status MP lookup error:', mpRes.status, mpErr?.message, debug);
          if (mpRes.status === 401 || mpRes.status === 403) {
            return {
              statusCode: 502,
              body: {
                error: `Erro ao consultar pagamento no Mercado Pago: ${mpErr?.message || `HTTP ${mpRes.status}`}`,
                debug,
              },
            };
          }
        }
      } else {
        const searchUrl = `https://api.mercadopago.com/v1/payments/search?external_reference=${encodeURIComponent(order.id)}&sort=date_created&criteria=desc`;
        const searchRes = await fetchFn(searchUrl, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${mpToken}`,
            'Content-Type': 'application/json',
          },
        });
        if (searchRes.ok) {
          const searchJson = (await searchRes.json()) as { results?: MpPaymentEntry[] };
          const results = Array.isArray(searchJson.results) ? searchJson.results : [];
          // Prefer an approved payment if present, otherwise inspect the most recent attempt
          mpPayment =
            results.find((r) => String(r.status || '').toLowerCase() === 'approved') ||
            results[0] ||
            null;
        } else {
          const mpErr = (await searchRes.json().catch(() => ({}))) as { message?: string };
          const debug = buildMercadoPagoDebug(mpToken);
          console.error('payments/status MP search error:', searchRes.status, mpErr?.message, debug);
          if (searchRes.status === 401 || searchRes.status === 403) {
            return {
              statusCode: 502,
              body: {
                error: `Erro ao buscar pagamento no Mercado Pago: ${mpErr?.message || `HTTP ${searchRes.status}`}`,
                debug,
              },
            };
          }
        }
      }

      if (mpPayment) {
        const mpStatus = String(mpPayment.status || '')
          .trim()
          .toLowerCase();
        const paidAmount = Number(mpPayment.transaction_amount ?? 0);
        const amountValid =
          Number.isFinite(paidAmount) &&
          Number.isFinite(totalPrice) &&
          paidAmount >= totalPrice - 0.05;

        if (mpStatus === 'approved' && amountValid) {
          const paidAtIso = mpPayment.date_approved || new Date().toISOString();
          const paymentIdStr = String(mpPayment.id || currentPaymentId || '');
          const updates: Record<string, unknown> = {
            payment_status: 'approved',
            payment_id: paymentIdStr || null,
            paid_at: paidAtIso,
          };
          if (currentStatus.toLowerCase() === 'aguardando_pagamento') {
            updates.status = 'pago';
            currentStatus = 'pago';
          }
          const { data: transitioned } = await supabaseAdmin
            .from('orders')
            .update(updates)
            .eq('id', order.id)
            .eq('payment_status', 'pending')
            .select('id');
          const orderCouponCode =
            typeof (order as { coupon_code?: unknown }).coupon_code === 'string'
              ? String((order as { coupon_code?: unknown }).coupon_code).trim()
              : '';
          if (Array.isArray(transitioned) && transitioned.length > 0 && orderCouponCode) {
            try {
              await consumeCouponUse(supabaseAdmin, orderCouponCode);
            } catch (couponErr) {
              console.warn('payments/status consume_coupon_use warning:', couponErr);
            }
          }
          currentPaymentStatus = 'approved';
          currentPaymentId = paymentIdStr || currentPaymentId;
          currentPaidAt = paidAtIso;
        } else if (NEGATIVE_STATUSES.has(mpStatus)) {
          const paymentIdStr = String(mpPayment.id || currentPaymentId || '');
          await supabaseAdmin
            .from('orders')
            .update({
              payment_status: mpStatus,
              ...(paymentIdStr ? { payment_id: paymentIdStr } : {}),
            })
            .eq('id', order.id);
          currentPaymentStatus = mpStatus;
        }
      }
    } catch (err) {
      console.warn('payments/status Mercado Pago reconcile warning:', err);
    }
  }

  let resolvedPwaToken: string | null = null;
  const rawOrderPwaToken = (order as { pwa_token?: unknown }).pwa_token;
  if (isValidPwaToken(rawOrderPwaToken)) {
    resolvedPwaToken = rawOrderPwaToken.trim();
  } else if (
    !deps.supabaseClient &&
    (currentPaymentStatus === 'approved' || APPROVED_ORDER_STATUSES.has(currentStatus))
  ) {
    resolvedPwaToken = await ensureOrderPwaToken(String(order.id), supabaseAdmin);
  }

  return {
    statusCode: 200,
    body: {
      orderId: String(order.id),
      status: currentStatus,
      paymentStatus: currentPaymentStatus,
      paymentMethod: String(order.payment_method || 'pix'),
      totalPrice,
      paidAt: currentPaidAt,
      pwaToken: resolvedPwaToken,
      generationAttempts: Math.max(0, Number(order.generation_attempts ?? 0)),
      maxGenerationAttempts: Math.max(1, Number(order.max_generation_attempts ?? 3)),
      orderSummary: {
        customerName: String(order.customer_name || 'Cliente'),
        customerEmail: String(order.customer_email || ''),
        planType: String(order.plan_type || '1_pet'),
        selectedAddons: Array.isArray((order as { selected_addons?: unknown }).selected_addons)
          ? ((order as { selected_addons?: unknown[] }).selected_addons || []).map((v) => String(v))
          : ['ball'],
        selectedAccessory:
          typeof (order as { selected_accessory?: unknown }).selected_accessory === 'string' &&
          String((order as { selected_accessory?: unknown }).selected_accessory).trim()
            ? String((order as { selected_accessory?: unknown }).selected_accessory).trim()
            : 'Nenhum',
        addonsTotal: Number((order as { addons_total?: unknown }).addons_total ?? 0),
        petName: String(order.pet_name || 'Pet'),
        petSpecies: String(order.pet_species || 'gato'),
        petSize: String(order.pet_size || 'medio'),
        petPersonality: String(order.pet_personality || 'carinhoso'),
        petNotes: String(order.pet_notes || ''),
        secondPetName: order.second_pet_name ? String(order.second_pet_name) : null,
        secondPetSpecies: order.second_pet_species ? String(order.second_pet_species) : null,
        secondPetPersonality: order.second_pet_personality
          ? String(order.second_pet_personality)
          : null,
        secondPetNotes: order.second_pet_notes ? String(order.second_pet_notes) : null,
        createdAt: order.created_at ? String(order.created_at) : null,
      },
    },
  };
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    res.status(204);
    res.end?.();
    return;
  }

  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Método não permitido. Use GET.' });
    return;
  }

  try {
    const result = await processPaymentStatus(req);
    res.status(result.statusCode).json(result.body);
  } catch (error) {
    console.error('payments/status unexpected error:', error);
    res.status(500).json({ error: 'Erro interno ao verificar pagamento.' });
  }
}
