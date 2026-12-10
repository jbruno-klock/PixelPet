import healthHandler from '../_lib/handlers/health.js';
import pipelineAnalyzeHandler from '../_lib/handlers/pipelineAnalyze.js';
import pipelineCropHandler from '../_lib/handlers/pipelineCrop.js';
import pipelineGenerateSheetHandler from '../_lib/handlers/pipelineGenerateSheet.js';
import pipelinePackageHandler from '../_lib/handlers/pipelinePackage.js';
import previewPetHandler from '../_lib/handlers/previewPet.js';
import { resolveRouteAction } from '../_lib/routeAction.js';
import type { ApiRequest, ApiResponse } from '../_lib/types.js';

export const maxDuration = 60;

export default async function handler(req: ApiRequest, res: ApiResponse) {
  const step = resolveRouteAction(req, 'step');

  switch (step) {
    case 'analyze':
      return pipelineAnalyzeHandler(req, res);
    case 'generate-sheet':
      return pipelineGenerateSheetHandler(req, res);
    case 'crop':
      return pipelineCropHandler(req, res);
    case 'package':
      return pipelinePackageHandler(req, res);
    case 'preview-pet':
      return previewPetHandler(req, res);
    case 'health':
      return healthHandler(req, res);
    default:
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.status(404).json({ error: 'Etapa de pipeline não encontrada.' });
  }
}
