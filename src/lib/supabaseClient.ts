import { createClient, type SupabaseClient } from '@supabase/supabase-js';

function normalizeEnvValue(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .trim();
}

function isValidHttpUrl(value: string): boolean {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

const supabaseUrl = normalizeEnvValue(import.meta.env.VITE_SUPABASE_URL);
const supabaseAnonKey = normalizeEnvValue(import.meta.env.VITE_SUPABASE_ANON_KEY);

let client: SupabaseClient | null = null;
let configError: string | null = null;

if (!supabaseUrl || !supabaseAnonKey) {
  configError =
    'Variáveis VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY não configuradas no ambiente.';
} else if (!isValidHttpUrl(supabaseUrl)) {
  configError =
    'VITE_SUPABASE_URL inválida: informe uma URL completa iniciando com https:// (ex.: https://seu-projeto.supabase.co).';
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
