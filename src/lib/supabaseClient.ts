import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// Public client-side fallback (publishable key protected by Supabase RLS) for preview environments
// where Vite env vars are empty. Trailing /rest/v1/ is normalized to the project base URL so Auth,
// Storage (pet-photos), and PostgREST endpoints all resolve properly.
const FALLBACK_SUPABASE_URL = 'https://dnhvrqlspjxptlplujuh.supabase.co/rest/v1/';
const FALLBACK_SUPABASE_ANON_KEY = 'sb_publishable_XUvjkOiuihILHAYy5IracQ_tFfqWouh';

function normalizeEnvValue(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .trim();
}

function normalizeSupabaseProjectUrl(raw: string): string | null {
  const cleaned = normalizeEnvValue(raw);
  if (!cleaned) return null;
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    if (cleanPath === '' || cleanPath === '/rest/v1') {
      return parsed.origin;
    }
    return `${parsed.origin}${cleanPath}`;
  } catch {
    return null;
  }
}

const envUrl = normalizeSupabaseProjectUrl(normalizeEnvValue(import.meta.env.VITE_SUPABASE_URL));
const envAnonKey = normalizeEnvValue(import.meta.env.VITE_SUPABASE_ANON_KEY);

const supabaseUrl = envUrl || normalizeSupabaseProjectUrl(FALLBACK_SUPABASE_URL);
const supabaseAnonKey = envAnonKey || FALLBACK_SUPABASE_ANON_KEY;

let client: SupabaseClient | null = null;
let configError: string | null = null;

if (!supabaseUrl || !supabaseAnonKey) {
  configError =
    'Variáveis VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY não configuradas no ambiente.';
} else {
  try {
    client = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    });
  } catch (err) {
    configError =
      err instanceof Error
        ? `Falha ao inicializar cliente Supabase: ${err.message}`
        : 'Falha ao inicializar cliente Supabase.';
    client = null;
  }
}

export const supabase: SupabaseClient | null = client;
export const isSupabaseConfigured: boolean = Boolean(client);
export const supabaseConfigError: string | null = configError;
