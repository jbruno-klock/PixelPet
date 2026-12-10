import type { ApiRequest } from './types.js';

/**
 * Resolves a dynamic route segment (e.g. `step` or `action`) cleanly across
 * both Vercel Serverless dynamic routes (`req.query[paramName]`), Express
 * dynamic routes (`req.params[paramName]`), and Vercel rewritten URLs
 * (fallback to the last non-empty pathname segment of `req.url`).
 */
export function resolveRouteAction(req: ApiRequest, paramName: string): string {
  const fromQuery = req.query?.[paramName];
  if (typeof fromQuery === 'string' && fromQuery.trim()) {
    return fromQuery.trim().toLowerCase();
  }
  if (Array.isArray(fromQuery) && typeof fromQuery[0] === 'string' && fromQuery[0].trim()) {
    return fromQuery[0].trim().toLowerCase();
  }

  const fromParams = req.params?.[paramName];
  if (typeof fromParams === 'string' && fromParams.trim()) {
    return fromParams.trim().toLowerCase();
  }

  if (typeof req.url === 'string' && req.url.trim()) {
    try {
      const parsed = new URL(req.url, 'http://localhost');
      const segments = parsed.pathname.split('/').filter(Boolean);
      const last = segments[segments.length - 1];
      if (last) {
        return last.trim().toLowerCase();
      }
    } catch {
      return '';
    }
  }

  return '';
}
