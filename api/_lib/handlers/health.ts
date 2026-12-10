import type { ApiRequest, ApiResponse } from '../types.js';

export default async function healthHandler(req: ApiRequest, res: ApiResponse) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method === 'OPTIONS') {
    res.status(204);
    res.end?.();
    return;
  }

  if (req.method && req.method !== 'GET') {
    res.status(405).json({ error: 'Método não permitido. Use GET.' });
    return;
  }

  res.status(200).json({
    ok: true,
    service: 'pixelpet-studio',
    geminiConfigured: Boolean(
      process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
    ),
  });
}
