import type { SupabaseClient } from '@supabase/supabase-js';
import {
  normalizeCouponCode,
  normalizePlanType,
  roundCurrency,
  validateAndCalculateCoupon,
} from '../_lib/coupons.js';
import { parseRequestBody } from '../_lib/defaults.js';
import {
  resolveSelectedAccessoryAndPrice,
  resolveSelectedAddonsAndPrice,
} from '../_lib/storeCatalog.js';
import { getSupabaseAdmin } from '../_lib/supabaseAdmin.js';
import type { ApiRequest, ApiResponse, BackendPetInput } from '../_lib/types.js';

const STORE_SETTINGS_ROW_ID = 1;

export interface ValidateCouponDeps {
  supabaseClient?: SupabaseClient;
  nowDate?: Date;
}

export async function processValidateCoupon(
  req: ApiRequest,
  deps: ValidateCouponDeps = {}
): Promise<{ statusCode: number; body: Record<string, unknown> }> {
  const body = parseRequestBody(req.body);
  const rawCode = body.code ?? body.couponCode ?? body.coupon_code ?? '';
  const normalizedCode = normalizeCouponCode(rawCode);
  const planType = normalizePlanType(body.planType ?? body.plan_type ?? body.packageType);

  if (!normalizedCode) {
    return {
      statusCode: 200,
      body: {
        valid: false,
        code: '',
        discountType: null,
        discountValue: 0,
        basePrice: 0,
        discountAmount: 0,
        finalPrice: 0,
        message: 'Digite um código de cupom válido.',
      },
    };
  }

  let supabaseAdmin: SupabaseClient;
  try {
    supabaseAdmin = deps.supabaseClient || getSupabaseAdmin();
  } catch (err) {
    return {
      statusCode: 503,
      body: {
        valid: false,
        message:
          err instanceof Error ? err.message : 'Servidor Supabase não configurado corretamente.',
        error:
          err instanceof Error ? err.message : 'Servidor Supabase não configurado corretamente.',
      },
    };
  }

  // Always read authoritative plan price & addon/accessory catalog from store_settings (id = 1) on the server
  const { data: settingsData, error: settingsError } = await supabaseAdmin
    .from('store_settings')
    .select('*')
    .eq('id', STORE_SETTINGS_ROW_ID)
    .maybeSingle();

  const settings = settingsData as {
    id?: number;
    price_one_pet?: number | string;
    price_two_pets?: number | string;
    addons_config?: unknown;
    accessories_config?: unknown;
  } | null;

  if (settingsError || !settings) {
    console.error('coupons/validate store_settings error:', settingsError);
    return {
      statusCode: 500,
      body: {
        valid: false,
        message: 'Não foi possível consultar os preços oficiais da loja.',
        error: 'Não foi possível consultar os preços oficiais da loja.',
      },
    };
  }

  const basePrice = roundCurrency(
    planType === '2_pets' ? Number(settings.price_two_pets) : Number(settings.price_one_pet)
  );

  if (!Number.isFinite(basePrice) || basePrice <= 0) {
    return {
      statusCode: 500,
      body: {
        valid: false,
        message: 'Preço oficial da loja inválido.',
        error: 'Preço oficial da loja inválido.',
      },
    };
  }

  const addonsResolved = resolveSelectedAddonsAndPrice(
    body.selectedAddons ?? body.selected_addons ?? body.toys,
    settings.addons_config
  );
  const petsArr = Array.isArray(body.pets) ? (body.pets as BackendPetInput[]) : undefined;
  const accessoryResolved = resolveSelectedAccessoryAndPrice({
    rawSelectedAccessory: body.selectedAccessory ?? body.selected_accessory,
    pets: petsArr,
    rawAccessoriesConfig: settings.accessories_config,
  });
  const effectiveSubtotal = roundCurrency(
    basePrice + addonsResolved.addonsTotal + accessoryResolved.accessoryPrice
  );

  const result = await validateAndCalculateCoupon({
    supabase: supabaseAdmin,
    code: normalizedCode,
    planType,
    basePrice: effectiveSubtotal,
    nowDate: deps.nowDate,
  });

  return {
    statusCode: 200,
    body: {
      valid: result.valid,
      code: result.code,
      discountType: result.discountType,
      discountValue: result.discountValue,
      basePrice: result.basePrice,
      addonsTotal: addonsResolved.addonsTotal,
      accessoryPrice: accessoryResolved.accessoryPrice,
      discountAmount: result.discountAmount,
      finalPrice: result.finalPrice,
      message: result.message,
    },
  };
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    res.status(204);
    res.end?.();
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ valid: false, error: 'Método não permitido. Use POST.' });
    return;
  }

  try {
    const result = await processValidateCoupon(req);
    res.status(result.statusCode).json(result.body);
  } catch (error) {
    console.error('coupons/validate unexpected error:', error);
    res.status(500).json({
      valid: false,
      message: 'Erro interno ao validar o cupom.',
      error: 'Erro interno ao validar o cupom.',
    });
  }
}
