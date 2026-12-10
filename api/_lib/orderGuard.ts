import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseAdmin } from './supabaseAdmin.js';
import type { ApiRequest } from './types.js';

export interface GuardedOrderRecord {
  id: string;
  access_token: string | null;
  status: string | null;
  payment_status: string | null;
  payment_provider?: string | null;
  payment_method?: string | null;
  payment_id?: string | null;
  paid_at?: string | null;
  total_price?: number | string | null;
  generation_attempts?: number | null;
  max_generation_attempts?: number | null;
  photo_paths?: string[] | null;
  pet_name?: string | null;
  pet_species?: string | null;
  pet_size?: string | null;
  pet_personality?: string | null;
  pet_notes?: string | null;
  plan_type?: string | null;
  second_pet_name?: string | null;
  second_pet_species?: string | null;
  second_pet_personality?: string | null;
  second_pet_notes?: string | null;
  selected_addons?: string[] | null;
  selected_accessory?: string | null;
  addons_total?: number | string | null;
  customer_name?: string | null;
  customer_email?: string | null;
}

export interface OrderAuthorizationOptions {
  isNewRun?: boolean;
  enforceQuotaOnly?: boolean;
  supabaseClient?: SupabaseClient;
}

export interface OrderAuthorizationResult {
  authorized: boolean;
  statusCode: number;
  error?: string;
  isAdmin: boolean;
  order?: GuardedOrderRecord;
}

export function extractBearerToken(req: ApiRequest): string | null {
  const headers = req.headers || {};
  const rawAuth = headers.authorization ?? headers.Authorization;
  const authHeader = Array.isArray(rawAuth) ? rawAuth[0] : rawAuth;
  if (typeof authHeader !== 'string') return null;
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  if (!match) return null;
  const token = match[1].trim();
  return token.length > 0 ? token : null;
}

export function timingSafeTokenEqual(a: string | null | undefined, b: string | null | undefined): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const trimmedA = a.trim();
  const trimmedB = b.trim();
  if (!trimmedA || !trimmedB) return false;
  const bufA = Buffer.from(trimmedA, 'utf8');
  const bufB = Buffer.from(trimmedB, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export async function verifyAdmin(
  req: ApiRequest,
  supabaseClient?: SupabaseClient
): Promise<boolean> {
  const adminEmail = String(process.env.ADMIN_EMAIL || '')
    .trim()
    .toLowerCase();
  if (!adminEmail) {
    return false;
  }

  const jwt = extractBearerToken(req);
  if (!jwt) {
    return false;
  }

  try {
    const client = supabaseClient || getSupabaseAdmin();
    const { data, error } = await client.auth.getUser(jwt);
    if (error || !data?.user?.email) {
      return false;
    }
    return data.user.email.trim().toLowerCase() === adminEmail;
  } catch {
    return false;
  }
}

export async function assertOrderAuthorizedForPipeline(
  req: ApiRequest,
  orderId: string | undefined,
  accessToken: string | undefined,
  options: OrderAuthorizationOptions = {}
): Promise<OrderAuthorizationResult> {
  let client: SupabaseClient;
  try {
    client = options.supabaseClient || getSupabaseAdmin();
  } catch (err) {
    return {
      authorized: false,
      statusCode: 503,
      error:
        err instanceof Error
          ? err.message
          : 'Configuração do servidor incompleta: defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY.',
      isAdmin: false,
    };
  }
  const isAdmin = await verifyAdmin(req, client);
  const cleanOrderId = typeof orderId === 'string' ? orderId.trim() : '';

  if (!cleanOrderId) {
    if (isAdmin) {
      return { authorized: true, statusCode: 200, isAdmin: true };
    }
    return {
      authorized: false,
      statusCode: 403,
      error: 'Identificação do pedido (orderId e accessToken) obrigatória para executar a fábrica de sprites.',
      isAdmin: false,
    };
  }

  const { data: orderData, error: fetchError } = await client
    .from('orders')
    .select(
      'id, access_token, status, payment_status, payment_provider, payment_method, payment_id, paid_at, total_price, generation_attempts, max_generation_attempts, photo_paths, selected_addons, selected_accessory, addons_total, pet_name, pet_species, pet_size, pet_personality, pet_notes, plan_type, second_pet_name, second_pet_species, second_pet_personality, second_pet_notes'
    )
    .eq('id', cleanOrderId)
    .maybeSingle();

  if (fetchError) {
    console.error('orderGuard fetch error:', fetchError);
    return {
      authorized: false,
      statusCode: 500,
      error: 'Erro ao validar autorização do pedido no banco de dados.',
      isAdmin,
    };
  }

  if (!orderData) {
    return {
      authorized: false,
      statusCode: 404,
      error: 'Pedido não encontrado.',
      isAdmin,
    };
  }

  const order = orderData as GuardedOrderRecord;

  // Admin always has free internal testing & reprocessing access
  if (isAdmin) {
    if (options.isNewRun && !options.enforceQuotaOnly) {
      const nextAttempts = Math.max(0, Number(order.generation_attempts || 0)) + 1;
      await client
        .from('orders')
        .update({
          generation_attempts: nextAttempts,
          status: 'gerando_sprites',
        })
        .eq('id', order.id);
      order.generation_attempts = nextAttempts;
      order.status = 'gerando_sprites';
    }
    return {
      authorized: true,
      statusCode: 200,
      isAdmin: true,
      order,
    };
  }

  // 1) Verify per-order secret access_token
  if (!timingSafeTokenEqual(order.access_token, accessToken)) {
    return {
      authorized: false,
      statusCode: 403,
      error: 'Token de acesso inválido para este pedido.',
      isAdmin: false,
    };
  }

  // 2) Verify confirmed payment in Supabase
  if (String(order.payment_status || '').toLowerCase() !== 'approved') {
    return {
      authorized: false,
      statusCode: 402,
      error:
        'Pagamento ainda não confirmado. Conclua o pagamento para liberar a produção do seu pet.',
      isAdmin: false,
    };
  }

  // 3) Check generation quota (and increment immediately only when isNewRun && !enforceQuotaOnly)
  if (options.isNewRun || options.enforceQuotaOnly) {
    const currentAttempts = Math.max(0, Number(order.generation_attempts ?? 0));
    const maxAttempts = Math.max(1, Number(order.max_generation_attempts ?? 3));

    if (currentAttempts >= maxAttempts) {
      return {
        authorized: false,
        statusCode: 429,
        error: 'Limite de gerações atingido para este pedido. Fale com o suporte.',
        isAdmin: false,
      };
    }

    if (options.isNewRun && !options.enforceQuotaOnly) {
      const nextAttempts = currentAttempts + 1;
      const { data: updatedRows, error: updateError } = await client
        .from('orders')
        .update({
          generation_attempts: nextAttempts,
          status: 'gerando_sprites',
        })
        .eq('id', order.id)
        .eq('generation_attempts', currentAttempts)
        .select('id, generation_attempts, status');

      if (updateError) {
        console.error('orderGuard increment error:', updateError);
        return {
          authorized: false,
          statusCode: 500,
          error: 'Erro ao registrar tentativa de geração do pedido.',
          isAdmin: false,
        };
      }

      if (!Array.isArray(updatedRows) || updatedRows.length === 0) {
        // Fallback if generation_attempts was NULL in DB before first run
        if (order.generation_attempts === null || order.generation_attempts === undefined) {
          const { error: nullFixError } = await client
            .from('orders')
            .update({
              generation_attempts: nextAttempts,
              status: 'gerando_sprites',
            })
            .eq('id', order.id)
            .is('generation_attempts', null);
          if (nullFixError) {
            return {
              authorized: false,
              statusCode: 429,
              error: 'Limite de gerações atingido para este pedido. Fale com o suporte.',
              isAdmin: false,
            };
          }
        } else {
          return {
            authorized: false,
            statusCode: 429,
            error: 'Outra geração já está em andamento para este pedido. Aguarde alguns segundos.',
            isAdmin: false,
          };
        }
      }

      order.generation_attempts = nextAttempts;
      order.status = 'gerando_sprites';
    }
  }

  return {
    authorized: true,
    statusCode: 200,
    isAdmin: false,
    order,
  };
}

export async function commitOrderGenerationAttempt(
  order: GuardedOrderRecord | undefined,
  isAdmin: boolean,
  supabaseClient?: SupabaseClient
): Promise<void> {
  if (!order?.id) return;
  try {
    const client = supabaseClient || getSupabaseAdmin();
    const currentAttempts = Math.max(0, Number(order.generation_attempts ?? 0));
    const nextAttempts = currentAttempts + 1;

    if (isAdmin) {
      await client
        .from('orders')
        .update({
          generation_attempts: nextAttempts,
          status: 'gerando_sprites',
        })
        .eq('id', order.id);
      order.generation_attempts = nextAttempts;
      order.status = 'gerando_sprites';
      return;
    }

    const { data: updatedRows, error: updateError } = await client
      .from('orders')
      .update({
        generation_attempts: nextAttempts,
        status: 'gerando_sprites',
      })
      .eq('id', order.id)
      .eq('generation_attempts', currentAttempts)
      .select('id, generation_attempts, status');

    if (updateError) {
      console.warn('Unable to commit generation_attempts in Supabase:', updateError);
      return;
    }

    if (
      (!Array.isArray(updatedRows) || updatedRows.length === 0) &&
      (order.generation_attempts === null || order.generation_attempts === undefined)
    ) {
      await client
        .from('orders')
        .update({
          generation_attempts: nextAttempts,
          status: 'gerando_sprites',
        })
        .eq('id', order.id)
        .is('generation_attempts', null);
    }

    order.generation_attempts = nextAttempts;
    order.status = 'gerando_sprites';
  } catch (err) {
    console.warn('Unable to commit generation_attempts in Supabase:', err);
  }
}

export async function markOrderStatusReady(
  orderId: string | undefined,
  supabaseClient?: SupabaseClient
): Promise<void> {
  const cleanOrderId = typeof orderId === 'string' ? orderId.trim() : '';
  if (!cleanOrderId) return;
  try {
    const client = supabaseClient || getSupabaseAdmin();
    await client
      .from('orders')
      .update({ status: 'pronto' })
      .eq('id', cleanOrderId)
      .in('status', ['pago', 'gerando_sprites']);
  } catch (err) {
    console.warn('Unable to mark order ready in Supabase:', err);
  }
}

export async function downloadOrderPhotosFromStorage(
  photoPaths: string[] | null | undefined,
  limit = 6,
  supabaseClient?: SupabaseClient
): Promise<Array<{ mimeType: string; base64: string }>> {
  if (!Array.isArray(photoPaths) || photoPaths.length === 0) return [];
  const results: Array<{ mimeType: string; base64: string }> = [];
  const client = supabaseClient || getSupabaseAdmin();

  const safePaths = photoPaths
    .filter(
      (p): p is string =>
        typeof p === 'string' && p.trim().length > 0 && !p.includes('..') && !p.startsWith('/')
    )
    .slice(0, limit);

  for (const path of safePaths) {
    try {
      const { data, error } = await client.storage.from('pet-photos').download(path);
      if (error || !data) continue;
      const arrayBuf = await data.arrayBuffer();
      if (arrayBuf.byteLength < 32 || arrayBuf.byteLength > 5_000_000) continue;
      const lower = path.toLowerCase();
      const mimeType = lower.endsWith('.png')
        ? 'image/png'
        : lower.endsWith('.webp')
          ? 'image/webp'
          : 'image/jpeg';
      results.push({
        mimeType,
        base64: Buffer.from(arrayBuf).toString('base64'),
      });
    } catch {
      // Skip unreadable file without crashing the pipeline
    }
  }

  return results;
}
