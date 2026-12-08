import { isSupabaseConfigured, supabase, supabaseConfigError } from './supabaseClient';
import {
  buildSupabaseOrderInsertPayload,
  derivePaymentSyncForAdminStatus,
  isSafeImageUrl,
  normalizeSupabaseOrderRow,
} from './adminOrders';
import { extractApiErrorMessage } from './httpResponse';
import { roundCurrency } from './pricing';
import type {
  HiddenAdminOrder,
  HiddenAdminOrderStatus,
  HiddenAdminQuickSettings,
  PackageType,
  PetConfigInput,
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
      .select('id, price_one_pet, price_two_pets, accepting_orders')
      .eq('id', STORE_SETTINGS_ROW_ID)
      .maybeSingle();

    if (error) {
      return { data: null, error: error.message };
    }
    if (!data) {
      return { data: null };
    }

    return {
      data: {
        priceOnePet: roundCurrency(Number(data.price_one_pet) || 0),
        priceTwoPets: roundCurrency(Number(data.price_two_pets) || 0),
        acceptingOrders: data.accepting_orders !== false,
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
    .select('id, price_one_pet, price_two_pets, accepting_orders')
    .eq('id', STORE_SETTINGS_ROW_ID)
    .maybeSingle();

  if (error) {
    return { data: null, error: error.message };
  }
  if (!data) {
    return { data: null };
  }

  return {
    data: {
      priceOnePet: roundCurrency(Number(data.price_one_pet) || 0),
      priceTwoPets: roundCurrency(Number(data.price_two_pets) || 0),
      acceptingOrders: data.accepting_orders !== false,
    },
  };
}

export async function saveAdminSettingsToSupabase(
  settings: HiddenAdminQuickSettings
): Promise<{ ok: boolean; error?: string }> {
  await requireActiveSupabaseSession();
  if (!supabase) return { ok: false, error: getMissingEnvMessage() };

  const payload = {
    price_one_pet: roundCurrency(Math.max(0, Math.min(100000, Number(settings.priceOnePet) || 0))),
    price_two_pets: roundCurrency(Math.max(0, Math.min(100000, Number(settings.priceTwoPets) || 0))),
    accepting_orders: Boolean(settings.acceptingOrders),
  };

  const { error } = await supabase
    .from('store_settings')
    .update(payload)
    .eq('id', STORE_SETTINGS_ROW_ID);

  if (error) {
    return { ok: false, error: error.message };
  }
  return { ok: true };
}
