import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let cachedAdminClient: SupabaseClient | null = null;
let cachedConfigKey = '';

function normalizeSupabaseUrl(raw: string | undefined): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .trim();
  if (!cleaned) return '';
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return '';
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    if (cleanPath === '' || cleanPath === '/rest/v1') {
      return parsed.origin;
    }
    return `${parsed.origin}${cleanPath}`;
  } catch {
    return '';
  }
}

export function getSupabaseAdmin(): SupabaseClient {
  const supabaseUrl = normalizeSupabaseUrl(
    process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  );
  const serviceRoleKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .trim();

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error(
      'Configuração do servidor incompleta: defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY nas variáveis de ambiente.'
    );
  }

  const key = `${supabaseUrl}::${serviceRoleKey.slice(0, 12)}`;
  if (!cachedAdminClient || cachedConfigKey !== key) {
    cachedAdminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false },
    });
    cachedConfigKey = key;
  }

  return cachedAdminClient;
}

export function isSupabaseAdminConfigured(): boolean {
  const supabaseUrl = normalizeSupabaseUrl(
    process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  );
  const serviceRoleKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  return Boolean(supabaseUrl && serviceRoleKey);
}
