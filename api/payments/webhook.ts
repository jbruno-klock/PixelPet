import type { SupabaseClient } from '@supabase/supabase-js';
import { parseRequestBody } from '../_lib/defaults.js';
import {
  MISSING_MP_TOKEN_ERROR,
  buildMercadoPagoAuthHeader,
  resolveMercadoPagoToken,
} from '../_lib/mercadoPagoAuth.js';
import { getSupabaseAdmin } from '../_lib/supabaseAdmin.js';
import type { ApiRequest, ApiResponse } from '../_lib/types.js';

const NUMERIC_PAYMENT_ID_RE = /^\d{1,32}$/;
const NEGATIVE_STATUSES = new Set(['rejected', 'cancelled', 'refunded']);

export interface WebhookDeps {
  supabaseClient?: SupabaseClient;
  fetchFn?: typeof fetch;
  mpAccessToken?: string;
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

export async function processPaymentWebhook(
  req: ApiRequest,
  deps: WebhookDeps = {}
): Promise<{ statusCode: number; body: Record<string, unknown> }> {
  const body = parseRequestBody(req.body);
  const fetchFn = deps.fetchFn || fetch;
  const mpToken = resolveMercadoPagoToken(deps.mpAccessToken);

  const bodyData =
    body.data && typeof body.data === 'object' ? (body.data as Record<string, unknown>) : {};
  const rawPaymentId = String(
    bodyData.id ?? getQueryParam(req, 'data.id') ?? getQueryParam(req, 'id') ?? ''
  ).trim();

  const type = String(body.type ?? getQueryParam(req, 'type') ?? '')
    .trim()
    .toLowerCase();
  const topic = String(body.topic ?? getQueryParam(req, 'topic') ?? '')
    .trim()
    .toLowerCase();
  const action = String(body.action ?? '')
    .trim()
    .toLowerCase();

  const isPaymentEvent =
    type === 'payment' || topic === 'payment' || action.startsWith('payment.');

  if (!isPaymentEvent || !rawPaymentId || !NUMERIC_PAYMENT_ID_RE.test(rawPaymentId)) {
    return { statusCode: 200, body: { received: true } };
  }

  if (!mpToken) {
    console.error('payments/webhook: MERCADOPAGO_ACCESS_TOKEN not configured');
    return { statusCode: 500, body: { error: MISSING_MP_TOKEN_ERROR } };
  }
  const authorizationHeader = buildMercadoPagoAuthHeader(mpToken);

  try {
    // NEVER trust webhook payload alone — verify directly with Mercado Pago API
    const mpRes = await fetchFn(
      `https://api.mercadopago.com/v1/payments/${encodeURIComponent(rawPaymentId)}`,
      {
        method: 'GET',
        headers: {
          Authorization: authorizationHeader,
          'Content-Type': 'application/json',
        },
      }
    );

    if (!mpRes.ok) {
      console.error('payments/webhook MP lookup failed:', mpRes.status);
      return { statusCode: 200, body: { ok: true } };
    }

    const mpPayment = (await mpRes.json()) as {
      id?: string | number;
      status?: string;
      transaction_amount?: number | string;
      external_reference?: string;
      date_approved?: string | null;
    };

    const externalReference = String(mpPayment.external_reference || '').trim();
    if (!externalReference) {
      return { statusCode: 200, body: { ok: true } };
    }

    const supabaseAdmin = deps.supabaseClient || getSupabaseAdmin();
    const { data: order, error: orderError } = await supabaseAdmin
      .from('orders')
      .select('id, status, payment_status, total_price')
      .eq('id', externalReference)
      .maybeSingle();

    if (orderError || !order) {
      console.warn('payments/webhook: order not found for external_reference', externalReference);
      return { statusCode: 200, body: { ok: true } };
    }

    const mpStatus = String(mpPayment.status || '')
      .trim()
      .toLowerCase();
    const expectedAmount = Number(order.total_price ?? 0);
    const paidAmount = Number(mpPayment.transaction_amount ?? 0);
    const amountValid =
      Number.isFinite(paidAmount) &&
      Number.isFinite(expectedAmount) &&
      paidAmount >= expectedAmount - 0.05;

    if (mpStatus === 'approved' && amountValid) {
      const updates: Record<string, unknown> = {
        payment_status: 'approved',
        payment_id: String(mpPayment.id || rawPaymentId),
        paid_at: mpPayment.date_approved || new Date().toISOString(),
      };
      if (String(order.status || '').toLowerCase() === 'aguardando_pagamento') {
        updates.status = 'pago';
      }
      await supabaseAdmin.from('orders').update(updates).eq('id', order.id);
    } else if (NEGATIVE_STATUSES.has(mpStatus)) {
      await supabaseAdmin
        .from('orders')
        .update({
          payment_status: mpStatus,
          payment_id: String(mpPayment.id || rawPaymentId),
        })
        .eq('id', order.id);
    }
  } catch (err) {
    console.error('payments/webhook processing error:', err);
  }

  return { statusCode: 200, body: { ok: true } };
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method === 'OPTIONS') {
    res.status(204);
    res.end?.();
    return;
  }

  if (req.method !== 'POST') {
    res.status(200).json({ received: true });
    return;
  }

  const result = await processPaymentWebhook(req);
  res.status(result.statusCode).json(result.body);
}
