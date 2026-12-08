import type { SupabaseClient } from '@supabase/supabase-js';
import { parseRequestBody } from '../_lib/defaults.js';
import { resolveMercadoPagoToken } from '../_lib/mercadoPago.js';
import { timingSafeTokenEqual, verifyAdmin } from '../_lib/orderGuard.js';
import { getSupabaseAdmin } from '../_lib/supabaseAdmin.js';
import type { ApiRequest, ApiResponse } from '../_lib/types.js';

const NUMERIC_PAYMENT_ID_RE = /^\d{1,32}$/;

export interface CancelPaymentDeps {
  supabaseClient?: SupabaseClient;
  fetchFn?: typeof fetch;
  mpAccessToken?: string;
}

export async function processCancelPayment(
  req: ApiRequest,
  deps: CancelPaymentDeps = {}
): Promise<{ statusCode: number; body: Record<string, unknown> }> {
  const body = parseRequestBody(req.body);
  const orderId = typeof body.orderId === 'string' ? body.orderId.trim() : '';
  const accessToken = typeof body.accessToken === 'string' ? body.accessToken.trim() : '';
  const fetchFn = deps.fetchFn || fetch;

  if (!orderId) {
    return {
      statusCode: 400,
      body: { error: 'Parâmetro orderId obrigatório para cancelar o pedido.' },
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
    .select('id, access_token, status, payment_status, payment_id')
    .eq('id', orderId)
    .maybeSingle();

  if (fetchError) {
    console.error('payments/cancel DB fetch error:', fetchError);
    return {
      statusCode: 500,
      body: { error: 'Erro ao consultar o pedido no banco de dados.' },
    };
  }

  if (!order) {
    return {
      statusCode: 404,
      body: { error: 'Pedido não encontrado.' },
    };
  }

  const isAdmin = await verifyAdmin(req, supabaseAdmin);
  if (!isAdmin && !timingSafeTokenEqual(order.access_token, accessToken)) {
    return {
      statusCode: 403,
      body: { error: 'Token de acesso inválido para cancelar este pedido.' },
    };
  }

  const currentStatus = String(order.status || 'aguardando_pagamento')
    .trim()
    .toLowerCase();
  const currentPaymentStatus = String(order.payment_status || 'pending')
    .trim()
    .toLowerCase();

  // Already cancelled -> idempotent success
  if (currentStatus === 'cancelado' && currentPaymentStatus === 'cancelled') {
    return {
      statusCode: 200,
      body: {
        ok: true,
        orderId: String(order.id),
        status: 'cancelado',
        paymentStatus: 'cancelled',
        mercadoPagoCancelled: false,
      },
    };
  }

  // Customers can ONLY cancel orders that are still pending payment
  if (!isAdmin && currentPaymentStatus !== 'pending') {
    return {
      statusCode: 409,
      body: {
        error:
          'Apenas pedidos com pagamento pendente podem ser cancelados pelo cliente. Caso precise de ajuda, fale com o suporte.',
      },
    };
  }

  // 1. Update order in Supabase immediately
  const { error: updateError } = await supabaseAdmin
    .from('orders')
    .update({
      status: 'cancelado',
      payment_status: 'cancelled',
    })
    .eq('id', order.id);

  if (updateError) {
    console.error('payments/cancel DB update error:', updateError);
    return {
      statusCode: 500,
      body: { error: 'Não foi possível cancelar o pedido no banco de dados.' },
    };
  }

  // 2. Best-effort cancellation of pending payment on Mercado Pago (never fails if expired)
  let mercadoPagoCancelled = false;
  const paymentId = order.payment_id ? String(order.payment_id).trim() : '';
  const mpToken = resolveMercadoPagoToken(deps.mpAccessToken);

  if (
    currentPaymentStatus === 'pending' &&
    paymentId &&
    NUMERIC_PAYMENT_ID_RE.test(paymentId) &&
    mpToken
  ) {
    try {
      const mpRes = await fetchFn(
        `https://api.mercadopago.com/v1/payments/${encodeURIComponent(paymentId)}`,
        {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${mpToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ status: 'cancelled' }),
        }
      );
      mercadoPagoCancelled = mpRes.ok;
    } catch (err) {
      console.warn('payments/cancel Mercado Pago best-effort cancel warning:', err);
    }
  }

  return {
    statusCode: 200,
    body: {
      ok: true,
      orderId: String(order.id),
      status: 'cancelado',
      paymentStatus: 'cancelled',
      mercadoPagoCancelled,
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

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Método não permitido. Use POST.' });
    return;
  }

  try {
    const result = await processCancelPayment(req);
    res.status(result.statusCode).json(result.body);
  } catch (error) {
    console.error('payments/cancel unexpected error:', error);
    res.status(500).json({ error: 'Erro interno ao cancelar o pedido.' });
  }
}
