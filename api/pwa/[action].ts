import pwaManifestHandler from '../_lib/handlers/pwaManifest.js';
import pwaPetHandler from '../_lib/handlers/pwaPet.js';
import { resolveRouteAction } from '../_lib/routeAction.js';
import type { ApiRequest, ApiResponse } from '../_lib/types.js';

export const maxDuration = 60;

export default async function handler(req: ApiRequest, res: ApiResponse) {
  const action = resolveRouteAction(req, 'action');

  switch (action) {
    case 'pet':
      return pwaPetHandler(req, res);
    case 'manifest':
      return pwaManifestHandler(req, res);
    default:
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.status(404).json({ error: 'Rota de PWA não encontrada.' });
  }
}
