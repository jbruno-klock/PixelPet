export interface GeminiModelCandidate<T> {
  model: string;
  execute: (model: string) => Promise<T>;
}

export interface GeminiRetryOptions {
  stage: string;
  maxAttemptsPerModel?: number;
  backoffMs?: number[];
  sleepFn?: (ms: number) => Promise<void>;
  logger?: (message: string) => void;
}

export interface GeminiRetryResult<T> {
  result: T;
  modelUsed: string;
  attempts: number;
  usedFallback: boolean;
}

export interface PipelineErrorResponse {
  statusCode: 503 | 500;
  payload: {
    error: string;
    code: 'GEMINI_TEMPORARY_OVERLOAD' | 'PIPELINE_INTERNAL_ERROR';
    stage: string;
    model: string;
    retryable: boolean;
    details?: string;
  };
}

const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_BACKOFF_MS = [2000, 4000];

const TRANSIENT_STATUS_CODES = new Set([429, 503, 504]);
const TRANSIENT_PATTERNS = [
  /\b503\b/,
  /\b429\b/,
  /\bUNAVAILABLE\b/i,
  /\bOVERLOADED\b/i,
  /\bRESOURCE_EXHAUSTED\b/i,
  /high demand/i,
  /temporarily unavailable/i,
  /model is overloaded/i,
  /rate limit/i,
  /quota exceeded/i,
  /try again later/i,
];

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function extractRawErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message || error.name || 'Erro desconhecido';
  }
  if (typeof error === 'string') {
    return error;
  }
  if (error && typeof error === 'object') {
    const record = error as Record<string, unknown>;
    if (typeof record.message === 'string') return record.message;
    if (record.error && typeof record.error === 'object') {
      const nested = record.error as Record<string, unknown>;
      if (typeof nested.message === 'string') return nested.message;
    }
    try {
      return JSON.stringify(error);
    } catch {
      return 'Erro desconhecido';
    }
  }
  return 'Erro desconhecido';
}

function extractNumericStatus(error: unknown): number | null {
  if (!error || typeof error !== 'object') return null;
  const record = error as Record<string, unknown>;
  for (const key of ['status', 'statusCode', 'code']) {
    const val = record[key];
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    if (typeof val === 'string' && /^\d{3}$/.test(val)) return Number(val);
  }
  if (record.error && typeof record.error === 'object') {
    const nested = record.error as Record<string, unknown>;
    for (const key of ['code', 'status', 'statusCode']) {
      const val = nested[key];
      if (typeof val === 'number' && Number.isFinite(val)) return val;
      if (typeof val === 'string' && /^\d{3}$/.test(val)) return Number(val);
    }
  }
  return null;
}

/**
 * Returns true when an error from @google/genai represents temporary overload / rate-limiting
 * (HTTP 503, 429, UNAVAILABLE, OVERLOADED, RESOURCE_EXHAUSTED).
 */
export function isTransientGeminiError(error: unknown): boolean {
  if (error instanceof GeminiPipelineError) {
    return error.isTransient;
  }

  const numericStatus = extractNumericStatus(error);
  if (numericStatus !== null && TRANSIENT_STATUS_CODES.has(numericStatus)) {
    return true;
  }

  const textParts: string[] = [extractRawErrorMessage(error)];
  if (error && typeof error === 'object') {
    const record = error as Record<string, unknown>;
    if (typeof record.status === 'string') textParts.push(record.status);
    if (typeof record.code === 'string') textParts.push(record.code);
    if (record.error && typeof record.error === 'object') {
      const nested = record.error as Record<string, unknown>;
      if (typeof nested.status === 'string') textParts.push(nested.status);
      if (typeof nested.code === 'string') textParts.push(nested.code);
    }
  }

  const combined = textParts.join(' ');
  return TRANSIENT_PATTERNS.some((pattern) => pattern.test(combined));
}

export class GeminiPipelineError extends Error {
  readonly stage: string;
  readonly failedModel: string;
  readonly attemptedModels: string[];
  readonly attempts: number;
  readonly isTransient: boolean;
  readonly causeMessage: string;

  constructor(params: {
    stage: string;
    failedModel: string;
    attemptedModels: string[];
    attempts: number;
    isTransient: boolean;
    causeMessage: string;
  }) {
    super(params.causeMessage);
    this.name = 'GeminiPipelineError';
    this.stage = params.stage;
    this.failedModel = params.failedModel;
    this.attemptedModels = params.attemptedModels;
    this.attempts = params.attempts;
    this.isTransient = params.isTransient;
    this.causeMessage = params.causeMessage;
  }
}

/**
 * Executes a Gemini API call with automatic retry + short exponential backoff (2s, 4s)
 * on transient overload errors (503, 429, UNAVAILABLE, OVERLOADED, RESOURCE_EXHAUSTED),
 * and automatically switches to fallback model(s) before failing.
 */
export async function callGeminiWithRetryAndFallback<T>(
  candidates: Array<GeminiModelCandidate<T>>,
  options: GeminiRetryOptions
): Promise<GeminiRetryResult<T>> {
  if (!Array.isArray(candidates) || candidates.length === 0) {
    throw new GeminiPipelineError({
      stage: options.stage,
      failedModel: 'nenhum-modelo',
      attemptedModels: [],
      attempts: 0,
      isTransient: false,
      causeMessage: 'Nenhum modelo Gemini foi configurado para esta etapa.',
    });
  }

  const maxAttempts = Math.max(1, options.maxAttemptsPerModel ?? DEFAULT_MAX_ATTEMPTS);
  const backoffMs =
    options.backoffMs && options.backoffMs.length > 0 ? options.backoffMs : DEFAULT_BACKOFF_MS;
  const sleep = options.sleepFn ?? defaultSleep;
  const log = options.logger ?? ((msg: string) => console.warn(msg));

  const attemptedModels: string[] = [];
  let totalAttempts = 0;
  let lastError: unknown = null;
  let lastModel = candidates[0].model;
  let allFailuresTransient = true;

  for (let candidateIdx = 0; candidateIdx < candidates.length; candidateIdx++) {
    const candidate = candidates[candidateIdx];
    attemptedModels.push(candidate.model);
    lastModel = candidate.model;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      totalAttempts++;
      try {
        const result = await candidate.execute(candidate.model);
        return {
          result,
          modelUsed: candidate.model,
          attempts: totalAttempts,
          usedFallback: candidateIdx > 0,
        };
      } catch (error) {
        lastError = error;
        const transient = isTransientGeminiError(error);
        const rawMsg = extractRawErrorMessage(error);

        if (!transient) {
          allFailuresTransient = false;
          throw new GeminiPipelineError({
            stage: options.stage,
            failedModel: candidate.model,
            attemptedModels,
            attempts: totalAttempts,
            isTransient: false,
            causeMessage: rawMsg,
          });
        }

        if (attempt < maxAttempts) {
          const waitMs = backoffMs[Math.min(attempt - 1, backoffMs.length - 1)];
          log(
            `[GeminiRetry] Etapa "${options.stage}" | modelo "${candidate.model}" retornou erro temporário (tentativa ${attempt}/${maxAttempts}). Aguardando ${waitMs}ms... (${rawMsg.slice(0, 140)})`
          );
          await sleep(waitMs);
        } else if (candidateIdx < candidates.length - 1) {
          const nextModel = candidates[candidateIdx + 1].model;
          log(
            `[GeminiRetry] Etapa "${options.stage}" | modelo "${candidate.model}" esgotou ${maxAttempts} tentativas com sobrecarga. Alternando para fallback "${nextModel}".`
          );
        }
      }
    }
  }

  const modelSummary =
    attemptedModels.length > 1 ? attemptedModels.join(' -> ') : lastModel;

  throw new GeminiPipelineError({
    stage: options.stage,
    failedModel: modelSummary,
    attemptedModels,
    attempts: totalAttempts,
    isTransient: allFailuresTransient,
    causeMessage: extractRawErrorMessage(lastError),
  });
}

/**
 * Maps pipeline errors to clean HTTP status codes & user-facing Portuguese error payloads:
 * - HTTP 503 when Gemini is temporarily overloaded (503/429/UNAVAILABLE/OVERLOADED/RESOURCE_EXHAUSTED)
 * - HTTP 500 for real code or unexpected internal errors
 * Always includes the failing stage name and model name(s).
 */
export function formatPipelineErrorResponse(
  error: unknown,
  fallbackStage: string,
  fallbackModel: string
): PipelineErrorResponse {
  if (error instanceof GeminiPipelineError) {
    if (error.isTransient) {
      return {
        statusCode: 503,
        payload: {
          error: `Sobrecarga temporária na IA durante "${error.stage}" (modelo: ${error.failedModel}, após ${error.attempts} tentativas). A API do Gemini está com alta demanda no momento — aguarde alguns segundos e tente novamente.`,
          code: 'GEMINI_TEMPORARY_OVERLOAD',
          stage: error.stage,
          model: error.failedModel,
          retryable: true,
          details: error.causeMessage.slice(0, 260),
        },
      };
    }

    return {
      statusCode: 500,
      payload: {
        error: `Erro na etapa "${error.stage}" (modelo: ${error.failedModel}): ${error.causeMessage.slice(0, 260)}`,
        code: 'PIPELINE_INTERNAL_ERROR',
        stage: error.stage,
        model: error.failedModel,
        retryable: false,
      },
    };
  }

  const rawMsg = extractRawErrorMessage(error);
  const transient = isTransientGeminiError(error);

  if (transient) {
    return {
      statusCode: 503,
      payload: {
        error: `Sobrecarga temporária na IA durante "${fallbackStage}" (modelo: ${fallbackModel}). A API do Gemini está com alta demanda no momento — aguarde alguns segundos e tente novamente.`,
        code: 'GEMINI_TEMPORARY_OVERLOAD',
        stage: fallbackStage,
        model: fallbackModel,
        retryable: true,
        details: rawMsg.slice(0, 260),
      },
    };
  }

  return {
    statusCode: 500,
    payload: {
      error: `Erro interno na etapa "${fallbackStage}" (modelo: ${fallbackModel}): ${rawMsg.slice(0, 260)}`,
      code: 'PIPELINE_INTERNAL_ERROR',
      stage: fallbackStage,
      model: fallbackModel,
      retryable: false,
    },
  };
}
