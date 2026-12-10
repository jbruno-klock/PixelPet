import type { SupabaseClient } from '@supabase/supabase-js';
import {
  DEMO_PWA_DUO_TOKEN,
  DEMO_PWA_FLYER_TOKEN,
  buildDynamicPwaManifest,
  isValidPwaToken,
  type PwaManifestJson,
} from '../_lib/pwaData.js';
import { getSupabaseAdmin } from '../_lib/supabaseAdmin.js';
import type { ApiRequest, ApiResponse } from '../_lib/types.js';

export const maxDuration = 60;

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

export async function processGetPwaManifest(
  req: ApiRequest,
  deps: { supabaseClient?: SupabaseClient } = {}
): Promise<{ statusCode: number; body: PwaManifestJson | { error: string } }> {
  const token = getQueryParam(req, 'token');
  if (!isValidPwaToken(token)) {
    return {
      statusCode: 400,
      body: { error: 'Token inválido para gerar o manifest do PixelPet.' },
    };
  }

  if (token === DEMO_PWA_FLYER_TOKEN) {
    return {
      statusCode: 200,
      body: buildDynamicPwaManifest({ token, petNames: ['Bento'] }),
    };
  }
  if (token === DEMO_PWA_DUO_TOKEN) {
    return {
      statusCode: 200,
      body: buildDynamicPwaManifest({ token, petNames: ['Mostarda', 'Pipoca'] }),
    };
  }

  let petNames: string[] = [];
  try {
    const supabase = deps.supabaseClient || getSupabaseAdmin();
    // STRICT PRIVACY: only read pet_name, second_pet_name, plan_type
    const { data } = await supabase
      .from('orders')
      .select('pet_name, second_pet_name, plan_type')
      .eq('pwa_token', token)
      .maybeSingle();

    if (data) {
      const row = data as {
        pet_name?: unknown;
        second_pet_name?: unknown;
        plan_type?: unknown;
      };
      if (typeof row.pet_name === 'string' && row.pet_name.trim()) {
        petNames.push(row.pet_name.trim());
      }
      const isDuo =
        String(row.plan_type || '').toLowerCase() === '2_pets' || Boolean(row.second_pet_name);
      if (isDuo && typeof row.second_pet_name === 'string' && row.second_pet_name.trim()) {
        petNames.push(row.second_pet_name.trim());
      }
    }
  } catch (err) {
    console.warn('api/pwa/manifest lookup warning:', err);
  }

  return {
    statusCode: 200,
    body: buildDynamicPwaManifest({ token, petNames }),
  };
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method === 'OPTIONS') {
    res.status(204);
    res.end?.();
    return;
  }

  if (req.method !== 'GET') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.status(405).json({ error: 'Método não permitido. Use GET.' });
    return;
  }

  try {
    const result = await processGetPwaManifest(req);
    if (result.statusCode !== 200) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.status(result.statusCode).json(result.body);
      return;
    }

    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.status(200).json(result.body);
  } catch (error) {
    console.error('api/pwa/manifest unexpected error:', error);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.status(500).json({ error: 'Erro interno ao gerar manifest.' });
  }
}
