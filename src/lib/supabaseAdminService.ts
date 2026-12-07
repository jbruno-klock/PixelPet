import { supabase } from './supabaseClient';
import {
  normalizeAdminOrderStatus,
  normalizeSupabaseOrderRow,
} from './adminOrders';
import { roundCurrency } from './pricing';
import type {
  HiddenAdminOrder,
  HiddenAdminOrderPhoto,
  HiddenAdminOrderStatus,
  HiddenAdminQuickSettings,
  Order,
} from '../types';

export interface SupabaseFetchResult<T> {
  data: T;
  error?: string;
  missingTable?: boolean;
}

function isMissingTableError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('could not find the table') ||
    msg.includes('does not exist')
  );
}

async function requireActiveSupabaseSession() {
  if (!supabase) {
    throw new Error('Supabase não configurado no ambiente.');
  }
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session) {
    throw new Error('Sessão administrativa inválida ou expirada.');
  }
  return data.session;
}

/**
 * Public storefront sync: reads active pricing and pause state from Supabase
 * if configured and accessible. Fails silently so the public store stays intact.
 */
export async function fetchPublicStoreSettingsFromSupabase(): Promise<HiddenAdminQuickSettings | null> {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase
      .from('store_settings')
      .select('individual_price, duo_price, accepting_orders')
      .eq('id', 'main')
      .maybeSingle();

    if (error || !data) return null;

    return {
      individualPrice: roundCurrency(Number(data.individual_price) || 39.9),
      duoPrice: roundCurrency(Number(data.duo_price) || 64.9),
      acceptingOrders: data.accepting_orders !== false,
    };
  } catch {
    return null;
  }
}

/**
 * Best-effort persistence of public storefront orders to Supabase so orders
 * appear inside the authenticated hidden admin panel.
 */
export async function syncOrderToSupabase(
  order: Order,
  photos: HiddenAdminOrderPhoto[]
): Promise<void> {
  if (!supabase) return;
  try {
    const petName = order.pets.map((p) => p.name).filter(Boolean).join(' & ') || 'Pet';
    const species =
      order.pets
        .map((p) => p.customAnimalLabel || p.animalType)
        .filter(Boolean)
        .join(' / ') || 'gato';
    const personality =
      order.pets.map((p) => p.personality).filter(Boolean).join(' / ') || 'carinhoso';

    await supabase.from('orders').insert({
      id: order.id,
      order_number: order.orderNumber,
      customer_name: order.customerName.trim().slice(0, 120),
      customer_email: order.customerEmail.trim().slice(0, 160),
      pet_name: petName.slice(0, 120),
      species: species.slice(0, 80),
      personality: personality.slice(0, 80),
      package_type: order.packageType,
      photos: photos.slice(0, 6),
      status: normalizeAdminOrderStatus(
        order.paymentStatus === 'pending' ? 'aguardando_pagamento' : 'gerando_sprites'
      ),
      total_amount: roundCurrency(order.totalAmount),
      created_at: order.createdAtIso || new Date().toISOString(),
    });
  } catch {
    // Non-blocking for public storefront checkout
  }
}

export async function fetchAdminOrdersFromSupabase(): Promise<
  SupabaseFetchResult<HiddenAdminOrder[]>
> {
  await requireActiveSupabaseSession();
  if (!supabase) return { data: [], error: 'Supabase não configurado.' };

  const { data, error } = await supabase
    .from('orders')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(200);

  if (error) {
    return {
      data: [],
      error: error.message,
      missingTable: isMissingTableError(error),
    };
  }

  const normalized = (data || []).map((row) =>
    normalizeSupabaseOrderRow(row as Record<string, unknown>)
  );
  return { data: normalized };
}

export async function updateAdminOrderStatusInSupabase(
  orderId: string,
  status: HiddenAdminOrderStatus
): Promise<{ ok: boolean; error?: string }> {
  await requireActiveSupabaseSession();
  if (!supabase) return { ok: false, error: 'Supabase não configurado.' };

  const { error } = await supabase
    .from('orders')
    .update({ status })
    .eq('id', orderId);

  if (error) {
    return { ok: false, error: error.message };
  }
  return { ok: true };
}

export async function fetchAdminSettingsFromSupabase(): Promise<
  SupabaseFetchResult<HiddenAdminQuickSettings | null>
> {
  await requireActiveSupabaseSession();
  if (!supabase) return { data: null, error: 'Supabase não configurado.' };

  const { data, error } = await supabase
    .from('store_settings')
    .select('individual_price, duo_price, accepting_orders')
    .eq('id', 'main')
    .maybeSingle();

  if (error) {
    return {
      data: null,
      error: error.message,
      missingTable: isMissingTableError(error),
    };
  }

  if (!data) return { data: null };

  return {
    data: {
      individualPrice: roundCurrency(Number(data.individual_price) || 39.9),
      duoPrice: roundCurrency(Number(data.duo_price) || 64.9),
      acceptingOrders: data.accepting_orders !== false,
    },
  };
}

export async function saveAdminSettingsToSupabase(
  settings: HiddenAdminQuickSettings
): Promise<{ ok: boolean; error?: string }> {
  await requireActiveSupabaseSession();
  if (!supabase) return { ok: false, error: 'Supabase não configurado.' };

  const payload = {
    id: 'main',
    individual_price: roundCurrency(Math.max(0, Math.min(100000, Number(settings.individualPrice) || 0))),
    duo_price: roundCurrency(Math.max(0, Math.min(100000, Number(settings.duoPrice) || 0))),
    accepting_orders: Boolean(settings.acceptingOrders),
    updated_at: new Date().toISOString(),
  };

  const { error } = await supabase
    .from('store_settings')
    .upsert(payload, { onConflict: 'id' });

  if (error) {
    return { ok: false, error: error.message };
  }
  return { ok: true };
}
