import { isSupabaseConfigured, supabase, supabaseConfigError } from './supabaseClient';
import {
  buildSupabaseOrderInsertPayload,
  derivePaymentSyncForAdminStatus,
  isSafeImageUrl,
  normalizeSupabaseCouponRow,
  normalizeSupabaseOrderRow,
} from './adminOrders';
import { extractApiErrorMessage } from './httpResponse';
import { normalizeCouponCode, roundCurrency } from './pricing';
import { normalizeAccessoriesConfig, normalizeAddonsConfig } from './storeCatalog';
import type {
  HiddenAdminOrder,
  HiddenAdminOrderStatus,
  HiddenAdminQuickSettings,
  PackageType,
  PetConfigInput,
  SupabaseCouponFormInput,
  SupabaseDiscountCoupon,
} from '../types';

export const PET_PHOTOS_BUCKET = 'pet-photos';
export const STORE_SETTINGS_ROW_ID = 1;

export interface SupabaseResult<T> {
  data: T;
  error?: string;
  notConfigured?: boolean;
}

export interface SignedPetPhoto {
  path: string;
  signedUrl: string;
}

function getMissingEnvMessage(): string {
  return (
    supabaseConfigError ||
    'Variáveis VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY não configuradas no ambiente.'
  );
}

async function requireActiveSupabaseSession() {
  if (!supabase || !isSupabaseConfigured) {
    throw new Error(getMissingEnvMessage());
  }
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session) {
    throw new Error('Sessão administrativa inválida ou expirada. Faça login novamente.');
  }
  return data.session;
}

function dataUrlToJpegBlob(dataUrl: string, mimeType = 'image/jpeg'): Blob {
  const parts = dataUrl.split(',');
  const base64 = parts.length > 1 ? parts[1] : parts[0];
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType || 'image/jpeg' });
}

function generateUniqueFolderId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `ord-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * 1. Public Store Settings (table "store_settings", single row id = 1)
 */
export async function fetchPublicStoreSettingsFromSupabase(): Promise<
  SupabaseResult<HiddenAdminQuickSettings | null>
> {
  if (!supabase || !isSupabaseConfigured) {
    return {
      data: null,
      notConfigured: true,
      error: getMissingEnvMessage(),
    };
  }

  try {
    const { data, error } = await supabase
      .from('store_settings')
      .select('*')
      .eq('id', STORE_SETTINGS_ROW_ID)
      .maybeSingle();

    if (error) {
      return { data: null, error: error.message };
    }
    if (!data) {
      return { data: null };
    }

    const row = data as Record<string, unknown>;
    const rawPixPct = row.pix_discount_percent;
    const pixDiscountPercent =
      rawPixPct === undefined || rawPixPct === null || rawPixPct === ''
        ? 5
        : roundCurrency(Math.min(90, Math.max(0, Number(rawPixPct) || 0)));

    return {
      data: {
        priceOnePet: roundCurrency(Number(row.price_one_pet) || 0),
        priceTwoPets: roundCurrency(Number(row.price_two_pets) || 0),
        pixDiscountPercent,
        acceptingOrders: row.accepting_orders !== false,
        addonsConfig: normalizeAddonsConfig(row.addons_config),
        accessoriesConfig: normalizeAccessoriesConfig(row.accessories_config),
      },
    };
  } catch (err) {
    return {
      data: null,
      error: err instanceof Error ? err.message : 'Erro ao carregar configurações da loja.',
    };
  }
}

/**
 * Return current Supabase Auth JWT if an admin is logged in (otherwise null).
 */
export async function getSupabaseSessionAccessToken(): Promise<string | null> {
  if (!supabase || !isSupabaseConfigured) return null;
  try {
    const { data, error } = await supabase.auth.getSession();
    if (error || !data.session?.access_token) return null;
    return data.session.access_token;
  } catch {
    return null;
  }
}

/**
 * 2A. Checkout: Upload pet photos ONLY to private bucket "pet-photos".
 *     Order creation & pricing happen exclusively on the server via POST /api/payments/create.
 */
export async function uploadPetPhotosToSupabase(
  photos: Array<{ dataUrl: string; mimeType: string }>
): Promise<{ ok: boolean; photoPaths: string[]; error?: string; notConfigured?: boolean }> {
  if (!supabase || !isSupabaseConfigured) {
    return {
      ok: false,
      photoPaths: [],
      notConfigured: true,
      error: getMissingEnvMessage(),
    };
  }

  try {
    const folderId = generateUniqueFolderId();
    const uploadedPaths: string[] = [];

    for (let index = 0; index < photos.length; index++) {
      const photo = photos[index];
      const blob = dataUrlToJpegBlob(photo.dataUrl, 'image/jpeg');
      const uniquePath = `${folderId}/${Date.now()}-${index}.jpg`;

      const { data: uploadData, error: uploadError } = await supabase.storage
        .from(PET_PHOTOS_BUCKET)
        .upload(uniquePath, blob, {
          contentType: 'image/jpeg',
          upsert: false,
        });

      if (uploadError || !uploadData?.path) {
        throw new Error(
          uploadError?.message || `Falha ao enviar a foto ${index + 1} para o armazenamento.`
        );
      }

      uploadedPaths.push(uploadData.path);
    }

    return { ok: true, photoPaths: uploadedPaths };
  } catch (err) {
    return {
      ok: false,
      photoPaths: [],
      error: err instanceof Error ? err.message : 'Erro inesperado ao enviar fotos do pet.',
    };
  }
}

/**
 * 2B. Legacy helper kept for compatibility (checkout now uses uploadPetPhotosToSupabase + POST /api/payments/create)
 */
export async function submitPublicOrderToSupabase(input: {
  customerName: string;
  customerEmail: string;
  customerWhatsapp: string;
  packageType: PackageType;
  totalPrice: number;
  pets: PetConfigInput[];
  photos: Array<{ dataUrl: string; mimeType: string }>;
}): Promise<{ ok: boolean; photoPaths: string[]; error?: string; notConfigured?: boolean }> {
  const uploadRes = await uploadPetPhotosToSupabase(input.photos);
  if (!uploadRes.ok) {
    return uploadRes;
  }

  try {
    if (!supabase) {
      return { ok: false, photoPaths: [], notConfigured: true, error: getMissingEnvMessage() };
    }
    const insertPayload = buildSupabaseOrderInsertPayload({
      customerName: input.customerName,
      customerEmail: input.customerEmail,
      customerWhatsapp: input.customerWhatsapp,
      packageType: input.packageType,
      totalPrice: input.totalPrice,
      pets: input.pets,
      photoPaths: uploadRes.photoPaths,
    });

    const { error: insertError } = await supabase.from('orders').insert(insertPayload);

    if (insertError) {
      throw new Error(insertError.message || 'Erro ao registrar pedido no banco de dados.');
    }

    return { ok: true, photoPaths: uploadRes.photoPaths };
  } catch (err) {
    return {
      ok: false,
      photoPaths: [],
      error: err instanceof Error ? err.message : 'Erro inesperado ao enviar pedido.',
    };
  }
}

/**
 * 3A. Hidden Admin: List all orders ordered by created_at DESC (requires authenticated session)
 */
export async function fetchAdminOrdersFromSupabase(): Promise<
  SupabaseResult<HiddenAdminOrder[]>
> {
  await requireActiveSupabaseSession();
  if (!supabase) return { data: [], notConfigured: true, error: getMissingEnvMessage() };

  const { data, error } = await supabase
    .from('orders')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    return { data: [], error: error.message };
  }

  const normalized = (data || []).map((row) =>
    normalizeSupabaseOrderRow(row as Record<string, unknown>)
  );
  return { data: normalized };
}

/**
 * 3B. Hidden Admin: Generate 1-hour temporary signed URLs for private "pet-photos" bucket
 */
export async function createSignedPetPhotoUrls(
  photoPaths: string[]
): Promise<{ photos: SignedPetPhoto[]; error?: string }> {
  await requireActiveSupabaseSession();
  if (!supabase) {
    return { photos: [], error: getMissingEnvMessage() };
  }

  const validPaths = photoPaths.filter(
    (p) => typeof p === 'string' && p.trim().length > 0 && !p.includes('..') && !p.startsWith('/')
  );

  if (validPaths.length === 0) {
    return { photos: [] };
  }

  const results: SignedPetPhoto[] = [];
  let firstError: string | undefined;

  for (const path of validPaths) {
    const { data, error } = await supabase.storage
      .from(PET_PHOTOS_BUCKET)
      .createSignedUrl(path, 3600);

    if (error || !data?.signedUrl) {
      if (!firstError) {
        firstError = error?.message || `Não foi possível gerar link temporário para ${path}.`;
      }
      continue;
    }

    if (isSafeImageUrl(data.signedUrl)) {
      results.push({ path, signedUrl: data.signedUrl });
    }
  }

  return { photos: results, error: results.length === 0 ? firstError : undefined };
}

/**
 * 3C. Hidden Admin: Update "status", synchronized "payment_status"/"paid_at", and "admin_notes" on "orders"
 */
export async function updateAdminOrderInSupabase(
  orderId: string,
  updates: {
    status: HiddenAdminOrderStatus;
    adminNotes: string;
    currentPaidAt?: string | null;
  }
): Promise<{
  ok: boolean;
  paymentStatus?: 'approved' | 'cancelled' | 'pending';
  paidAt?: string | null;
  error?: string;
}> {
  await requireActiveSupabaseSession();
  if (!supabase) return { ok: false, error: getMissingEnvMessage() };

  const paymentSync = derivePaymentSyncForAdminStatus(updates.status, updates.currentPaidAt);
  const payload: Record<string, unknown> = {
    status: updates.status,
    payment_status: paymentSync.payment_status,
    admin_notes: updates.adminNotes.trim().slice(0, 2000),
  };
  if (paymentSync.paid_at) {
    payload.paid_at = paymentSync.paid_at;
  }

  const { error } = await supabase.from('orders').update(payload).eq('id', orderId);

  if (error) {
    return { ok: false, error: error.message };
  }
  return {
    ok: true,
    paymentStatus: paymentSync.payment_status,
    paidAt: paymentSync.paid_at || updates.currentPaidAt || null,
  };
}

/**
 * 3C-2. Hidden Admin: Cancel order in Supabase AND attempt best-effort Mercado Pago cancellation via /api/payments/cancel
 */
export async function cancelAdminOrderViaServer(
  orderId: string,
  adminNotes: string
): Promise<{ ok: boolean; mercadoPagoCancelled?: boolean; error?: string }> {
  const session = await requireActiveSupabaseSession();
  const jwt = session.access_token;

  try {
    const res = await fetch('/api/payments/cancel', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}),
      },
      body: JSON.stringify({ orderId }),
    });

    if (res.ok) {
      const body = (await res.json().catch(() => ({}))) as {
        mercadoPagoCancelled?: boolean;
      };
      // Also persist any edited admin_notes cleanly
      if (supabase && adminNotes.trim().length > 0) {
        await supabase
          .from('orders')
          .update({ admin_notes: adminNotes.trim().slice(0, 2000) })
          .eq('id', orderId);
      }
      return {
        ok: true,
        mercadoPagoCancelled: Boolean(body.mercadoPagoCancelled),
      };
    }

    // If backend service-role env isn't configured in preview, fall back to authenticated Supabase admin update
    if (res.status === 503 || res.status === 404) {
      const fallback = await updateAdminOrderInSupabase(orderId, {
        status: 'cancelado',
        adminNotes,
      });
      return { ok: fallback.ok, mercadoPagoCancelled: false, error: fallback.error };
    }

    const msg = await extractApiErrorMessage(res, 'Não foi possível cancelar o pedido.');
    return { ok: false, error: msg };
  } catch {
    const fallback = await updateAdminOrderInSupabase(orderId, {
      status: 'cancelado',
      adminNotes,
    });
    return { ok: fallback.ok, mercadoPagoCancelled: false, error: fallback.error };
  }
}

/**
 * 3D. Hidden Admin: Read and update "store_settings" where id = 1
 */
export async function fetchAdminSettingsFromSupabase(): Promise<
  SupabaseResult<HiddenAdminQuickSettings | null>
> {
  await requireActiveSupabaseSession();
  if (!supabase) return { data: null, notConfigured: true, error: getMissingEnvMessage() };

  const { data, error } = await supabase
    .from('store_settings')
    .select('*')
    .eq('id', STORE_SETTINGS_ROW_ID)
    .maybeSingle();

  if (error) {
    return { data: null, error: error.message };
  }
  if (!data) {
    return { data: null };
  }

  const row = data as Record<string, unknown>;
  const rawPixPct = row.pix_discount_percent;
  const pixDiscountPercent =
    rawPixPct === undefined || rawPixPct === null || rawPixPct === ''
      ? 5
      : roundCurrency(Math.min(90, Math.max(0, Number(rawPixPct) || 0)));

  return {
    data: {
      priceOnePet: roundCurrency(Number(row.price_one_pet) || 0),
      priceTwoPets: roundCurrency(Number(row.price_two_pets) || 0),
      pixDiscountPercent,
      acceptingOrders: row.accepting_orders !== false,
      addonsConfig: normalizeAddonsConfig(row.addons_config),
      accessoriesConfig: normalizeAccessoriesConfig(row.accessories_config),
    },
  };
}

export async function saveAdminSettingsToSupabase(
  settings: HiddenAdminQuickSettings
): Promise<{ ok: boolean; error?: string }> {
  await requireActiveSupabaseSession();
  if (!supabase) return { ok: false, error: getMissingEnvMessage() };

  const pixPct = roundCurrency(
    Math.min(90, Math.max(0, Number(settings.pixDiscountPercent ?? 5) || 0))
  );

  const payload: Record<string, unknown> = {
    price_one_pet: roundCurrency(Math.max(0, Math.min(100000, Number(settings.priceOnePet) || 0))),
    price_two_pets: roundCurrency(Math.max(0, Math.min(100000, Number(settings.priceTwoPets) || 0))),
    pix_discount_percent: pixPct,
    accepting_orders: Boolean(settings.acceptingOrders),
  };

  if (settings.addonsConfig) {
    payload.addons_config = normalizeAddonsConfig(settings.addonsConfig);
  }
  if (settings.accessoriesConfig) {
    payload.accessories_config = normalizeAccessoriesConfig(settings.accessoriesConfig);
  }

  const { error } = await supabase
    .from('store_settings')
    .update(payload)
    .eq('id', STORE_SETTINGS_ROW_ID);

  if (error) {
    return { ok: false, error: error.message };
  }
  return { ok: true };
}

/**
 * 3E. Hidden Admin: Discount Coupons CRUD (table "discount_coupons", requires authenticated admin session)
 */
export async function fetchAdminCouponsFromSupabase(): Promise<
  SupabaseResult<SupabaseDiscountCoupon[]>
> {
  await requireActiveSupabaseSession();
  if (!supabase) return { data: [], notConfigured: true, error: getMissingEnvMessage() };

  const { data, error } = await supabase
    .from('discount_coupons')
    .select(
      'id, code, description, discount_type, discount_value, applies_to, min_order_value, max_uses, used_count, expires_at, active, created_at'
    )
    .order('created_at', { ascending: false });

  if (error) {
    return { data: [], error: error.message };
  }

  return {
    data: (data || []).map((row) => normalizeSupabaseCouponRow(row as Record<string, unknown>)),
  };
}

export async function saveAdminCouponInSupabase(
  input: SupabaseCouponFormInput,
  editingId?: string | null
): Promise<{ ok: boolean; coupon?: SupabaseDiscountCoupon; error?: string }> {
  await requireActiveSupabaseSession();
  if (!supabase) return { ok: false, error: getMissingEnvMessage() };

  const normalizedCode = normalizeCouponCode(input.code);
  if (normalizedCode.length < 2) {
    return { ok: false, error: 'Informe um código de cupom com pelo menos 2 caracteres.' };
  }

  const rawValue = Number(input.discountValue);
  if (!Number.isFinite(rawValue) || rawValue <= 0) {
    return { ok: false, error: 'O valor do desconto deve ser maior que zero.' };
  }
  if (input.discountType === 'percent' && (rawValue < 1 || rawValue > 100)) {
    return { ok: false, error: 'Descontos em porcentagem devem estar entre 1% e 100%.' };
  }

  const minOrderValue = roundCurrency(Math.max(0, Number(input.minOrderValue) || 0));
  const maxUses =
    input.maxUses !== null && Number.isFinite(input.maxUses) && input.maxUses > 0
      ? Math.floor(input.maxUses)
      : null;

  let expiresAtIso: string | null = null;
  if (input.expiresAt && input.expiresAt.trim().length > 0) {
    const trimmed = input.expiresAt.trim();
    const candidate = /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? `${trimmed}T23:59:59.000Z` : trimmed;
    const parsed = new Date(candidate);
    if (Number.isNaN(parsed.getTime())) {
      return { ok: false, error: 'Data de validade inválida.' };
    }
    expiresAtIso = parsed.toISOString();
  }

  const payload = {
    code: normalizedCode,
    description: (input.description || '').trim().slice(0, 240),
    discount_type: input.discountType,
    discount_value: roundCurrency(rawValue),
    applies_to: input.appliesTo,
    min_order_value: minOrderValue,
    max_uses: maxUses,
    expires_at: expiresAtIso,
    active: Boolean(input.active),
  };

  const query = editingId
    ? supabase
        .from('discount_coupons')
        .update(payload)
        .eq('id', editingId)
        .select(
          'id, code, description, discount_type, discount_value, applies_to, min_order_value, max_uses, used_count, expires_at, active, created_at'
        )
        .single()
    : supabase
        .from('discount_coupons')
        .insert(payload)
        .select(
          'id, code, description, discount_type, discount_value, applies_to, min_order_value, max_uses, used_count, expires_at, active, created_at'
        )
        .single();

  const { data, error } = await query;

  if (error || !data) {
    const msg = error?.message || 'Não foi possível salvar o cupom.';
    if (msg.toLowerCase().includes('duplicate') || msg.toLowerCase().includes('unique')) {
      return { ok: false, error: `Já existe um cupom cadastrado com o código "${normalizedCode}".` };
    }
    return { ok: false, error: msg };
  }

  return {
    ok: true,
    coupon: normalizeSupabaseCouponRow(data as Record<string, unknown>),
  };
}

export async function toggleAdminCouponActiveInSupabase(
  id: string,
  active: boolean
): Promise<{ ok: boolean; error?: string }> {
  await requireActiveSupabaseSession();
  if (!supabase) return { ok: false, error: getMissingEnvMessage() };

  const { error } = await supabase
    .from('discount_coupons')
    .update({ active: Boolean(active) })
    .eq('id', id);

  if (error) {
    return { ok: false, error: error.message };
  }
  return { ok: true };
}

export async function deleteAdminCouponFromSupabase(
  id: string
): Promise<{ ok: boolean; error?: string }> {
  await requireActiveSupabaseSession();
  if (!supabase) return { ok: false, error: getMissingEnvMessage() };

  const { error } = await supabase.from('discount_coupons').delete().eq('id', id);

  if (error) {
    return { ok: false, error: error.message };
  }
  return { ok: true };
}
