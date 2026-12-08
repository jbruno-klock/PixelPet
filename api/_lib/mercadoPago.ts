export interface MercadoPagoDebugInfo {
  vercelEnv: string;
  hasToken?: boolean;
  tokenLength?: number;
  tokenPrefix?: string;
  matchedEnvKeys: string[];
}

export interface MercadoPagoMissingTokenPayload {
  error: string;
  debug: {
    vercelEnv: string;
    matchedEnvKeys: string[];
  };
}

export class MercadoPagoConfigError extends Error {
  readonly statusCode = 500;
  readonly payload: MercadoPagoMissingTokenPayload;

  constructor(payload: MercadoPagoMissingTokenPayload) {
    super(payload.error);
    this.name = 'MercadoPagoConfigError';
    this.payload = payload;
  }
}

export function getMatchedMercadoPagoEnvKeys(): string[] {
  return Object.keys(process.env)
    .filter((k) => /mercado|mp_|pix/i.test(k))
    .sort();
}

export function resolveMercadoPagoToken(override?: string): string {
  const rawToken =
    override !== undefined
      ? override
      : process.env.MERCADOPAGO_ACCESS_TOKEN ||
        process.env.MERCADO_PAGO_ACCESS_TOKEN ||
        process.env.MP_ACCESS_TOKEN ||
        '';

  return String(rawToken)
    .replace(/[\r\n]+/g, '')
    .trim()
    .replace(/^["']+|["']+$/g, '')
    .replace(/^Bearer\s+/i, '')
    .trim();
}

export function buildMercadoPagoDebug(mpToken: string): MercadoPagoDebugInfo {
  return {
    vercelEnv: process.env.VERCEL_ENV || 'local',
    hasToken: Boolean(mpToken),
    tokenLength: mpToken.length,
    tokenPrefix: mpToken ? mpToken.slice(0, 7) : '',
    matchedEnvKeys: getMatchedMercadoPagoEnvKeys(),
  };
}

export function getMercadoPagoTokenOrThrow(override?: string): string {
  const mpToken = resolveMercadoPagoToken(override);
  if (!mpToken) {
    throw new MercadoPagoConfigError({
      error: 'Token do Mercado Pago ausente no servidor.',
      debug: {
        vercelEnv: process.env.VERCEL_ENV || 'local',
        matchedEnvKeys: getMatchedMercadoPagoEnvKeys(),
      },
    });
  }
  return mpToken;
}
