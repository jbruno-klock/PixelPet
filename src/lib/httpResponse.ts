function isJsonContentType(contentType: string): boolean {
  const lower = contentType.toLowerCase();
  return lower.includes('application/json') || lower.includes('+json');
}

function summarizeBodyText(rawText: string, maxLen = 220): string {
  const withoutScripts = rawText
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!withoutScripts) return '';
  return withoutScripts.length > maxLen
    ? `${withoutScripts.slice(0, maxLen).trim()}...`
    : withoutScripts;
}

export async function extractApiErrorMessage(
  response: Response,
  fallbackMessage = 'Falha na comunicação com o servidor.'
): Promise<string> {
  const statusLabel = response.statusText
    ? `HTTP ${response.status} (${response.statusText})`
    : `HTTP ${response.status}`;

  const contentType = response.headers.get('content-type') || '';

  if (isJsonContentType(contentType)) {
    try {
      const data = (await response.json()) as {
        error?: unknown;
        message?: unknown;
        debug?: {
          vercelEnv?: unknown;
          hasToken?: unknown;
          tokenLength?: unknown;
          tokenPrefix?: unknown;
          matchedEnvKeys?: unknown;
        };
      };
      const detail =
        typeof data?.error === 'string' && data.error.trim()
          ? data.error.trim()
          : typeof data?.message === 'string' && data.message.trim()
            ? data.message.trim()
            : '';
      if (detail) {
        const dbg = data?.debug;
        if (dbg && typeof dbg === 'object') {
          const parts: string[] = [];
          if (typeof dbg.vercelEnv === 'string' && dbg.vercelEnv) {
            parts.push(`env=${dbg.vercelEnv}`);
          }
          if (typeof dbg.hasToken === 'boolean') {
            const lenPart = typeof dbg.tokenLength === 'number' ? `, len=${dbg.tokenLength}` : '';
            const prefixPart =
              typeof dbg.tokenPrefix === 'string' && dbg.tokenPrefix
                ? `, prefix=${dbg.tokenPrefix}`
                : '';
            parts.push(`token=${dbg.hasToken ? 'sim' : 'não'}${lenPart}${prefixPart}`);
          }
          if (Array.isArray(dbg.matchedEnvKeys)) {
            const keys = dbg.matchedEnvKeys.filter((k): k is string => typeof k === 'string');
            parts.push(`vars=${keys.length > 0 ? keys.join(', ') : 'nenhuma'}`);
          }
          if (parts.length > 0) {
            return `${statusLabel}: ${detail} [Diagnóstico: ${parts.join(' · ')}]`;
          }
        }
        return `${statusLabel}: ${detail}`;
      }
    } catch {
      // Fall through to text fallback below
    }
  }

  try {
    const rawText = await response.text();
    const snippet = summarizeBodyText(rawText);
    if (snippet) {
      return `${statusLabel}: ${snippet}`;
    }
  } catch {
    // Ignore read error
  }

  return `${statusLabel}: ${fallbackMessage}`;
}

export async function parseApiJsonResponse<T>(
  response: Response,
  fallbackError = 'Falha na resposta da API.'
): Promise<T> {
  if (!response.ok) {
    throw new Error(await extractApiErrorMessage(response, fallbackError));
  }

  const contentType = response.headers.get('content-type') || '';
  if (!isJsonContentType(contentType)) {
    const rawText = await response.text().catch(() => '');
    const snippet = summarizeBodyText(rawText, 140);
    const typeInfo = contentType ? contentType.split(';')[0].trim() : 'desconhecido';
    throw new Error(
      `HTTP ${response.status}: resposta inesperada do servidor (esperado JSON, recebido ${typeInfo})${
        snippet ? ` — ${snippet}` : '.'
      }`
    );
  }

  try {
    return (await response.json()) as T;
  } catch {
    throw new Error(`HTTP ${response.status}: corpo JSON inválido retornado pelo servidor.`);
  }
}
