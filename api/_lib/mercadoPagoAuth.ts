export const MISSING_MP_TOKEN_ERROR = 'MERCADOPAGO_ACCESS_TOKEN não configurada na Vercel.';

export function resolveMercadoPagoToken(override?: string): string {
  const raw =
    override !== undefined
      ? String(override)
      : process.env.MERCADOPAGO_ACCESS_TOKEN ||
        process.env.MERCADO_PAGO_ACCESS_TOKEN ||
        process.env.MP_ACCESS_TOKEN ||
        '';

  let token = raw.trim();
  // Strip accidental surrounding quotes from env var pastes
  if (
    (token.startsWith('"') && token.endsWith('"')) ||
    (token.startsWith("'") && token.endsWith("'"))
  ) {
    token = token.slice(1, -1).trim();
  }
  // Prevent duplicate "Bearer Bearer ..." if the env var already includes "Bearer "
  token = token.replace(/^Bearer\s+/i, '').trim();
  return token;
}

export function buildMercadoPagoAuthHeader(mpToken: string): string {
  const clean = mpToken.replace(/^Bearer\s+/i, '').trim();
  return `Bearer ${clean}`;
}
