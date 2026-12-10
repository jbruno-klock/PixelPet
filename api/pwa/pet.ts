import type { SupabaseClient } from '@supabase/supabase-js';
import { loadOrderPwaPayload } from '../_lib/pwaData.js';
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

export async function processGetPwaPet(
  req: ApiRequest,
  deps: { supabaseClient?: SupabaseClient } = {}
) {
  const token = getQueryParam(req, 'token');
  return loadOrderPwaPayload(token, deps);
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method === 'OPTIONS') {
    res.status(204);
    res.end?.();
    return;
  }

  if (req.method !== 'GET') {
    res.setHeader('Cache-Control', 'no-store');
    res.status(405).json({ status: 'not_found', error: 'Método não permitido. Use GET.' });
    return;
  }

  try {
    const result = await processGetPwaPet(req);
    if (result.statusCode === 200 && result.body.status === 'ready') {
      res.setHeader('Cache-Control', 'private, max-age=60');
    } else {
      res.setHeader('Cache-Control', 'no-store');
    }
    res.status(result.statusCode).json(result.body);
  } catch (error) {
    console.error('api/pwa/pet unexpected error:', error);
    res.setHeader('Cache-Control', 'no-store');
    res.status(500).json({
      status: 'not_found',
      error: 'Erro interno ao carregar seu PixelPet.',
    });
  }
}
