import couponsValidateHandler from '../_lib/handlers/couponsValidate.js';
import paymentsCancelHandler from '../_lib/handlers/paymentsCancel.js';
import paymentsCreateHandler from '../_lib/handlers/paymentsCreate.js';
import paymentsStatusHandler from '../_lib/handlers/paymentsStatus.js';
import paymentsWebhookHandler from '../_lib/handlers/paymentsWebhook.js';
import { resolveRouteAction } from '../_lib/routeAction.js';
import type { ApiRequest, ApiResponse } from '../_lib/types.js';

export const maxDuration = 60;

export default async function handler(req: ApiRequest, res: ApiResponse) {
  const action = resolveRouteAction(req, 'action');

  switch (action) {
    case 'create':
      return paymentsCreateHandler(req, res);
    case 'webhook':
      return paymentsWebhookHandler(req, res);
    case 'status':
      return paymentsStatusHandler(req, res);
    case 'cancel':
      return paymentsCancelHandler(req, res);
    case 'validate-coupon':
    case 'validate':
      return couponsValidateHandler(req, res);
    default:
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.status(404).json({ error: 'Ação de pagamento não encontrada.' });
  }
}
