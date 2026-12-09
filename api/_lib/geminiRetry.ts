export interface GeminiModelCandidate<T> {
  model: string;
  execute: (model: string, signal?: AbortSignal) => Promise<T>;
}

export interface GeminiRetryOptions {
  stage: string;
  maxAttemptsPerModel?: number;
  backoffMs?: number[];
  totalBudgetMs?: number;
  attemptTimeoutMs?: number;
  maxElapsedForRetryMs?: number;
  minRemainingForRetryMs?: number;
  startedAtMs?: number;
  timeoutErrorMessage?: string;
  nowFn?: () => number;
  sleepFn?: (ms: number) => Promise<void>;
  logger?: (message: string) => void;
}

export interface GeminiModelAttemptError {
  model: string;
  statusCode: number | null;
  errorCode: string;
  message: string;
  attempts: number;
  isTransient: boolean;
}

export interface GeminiRetryResult<T> {
  result: T;
  modelUsed: string;
  attempts: number;
  usedFallback: boolean;
  priorErrors: GeminiModelAttemptError[];
}

export interface PipelineErrorResponse {
  statusCode: number;
  payload: {
    error: string;
    code: string;
    stage: string;
    model: string;
    httpStatus: number;
    retryable: boolean;
    modelErrors: GeminiModelAttemptError[];
  };
}

const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_BACKOFF_MS = [2000, 4000];

const TRANSIENT_STATUS_CODES = new Set([429, 503]);
const FALLBACK_NO_RETRY_STATUS_CODES = new Set([400, 404]);

const TRANSIENT_PATTERNS = [
  /\b503\b/,
  /\b429\b/,
  /\bUNAVAILABLE\b/i,
  /\bOVERLOADED\b/i,
  /\bRESOURCE_EXHAUSTED\b/i,
  /high demand/i,
  /model is overloaded/i,
];

const FALLBACK_NO_RETRY_PATTERNS = [
  /\b404\b/,
  /\bNOT_FOUND\b/i,
  /is not found/i,
  /not supported for generateContent/i,
  /\b400\b/,
  /\bINVALID_ARGUMENT\b/i,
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
    if (typeof record.message === 'string' && record.message.trim()) return record.message;
    if (record.error && typeof record.error === 'object') {
      const nested = record.error as Record<string, unknown>;
      if (typeof nested.message === 'string' && nested.message.trim()) return nested.message;
    }
    try {
      return JSON.stringify(error);
    } catch {
      return 'Erro desconhecido';
    }
  }
  return 'Erro desconhecido';
}

export function extractErrorStatusCode(error: unknown): number | null {
  if (!error || typeof error !== 'object') {
    if (typeof error === 'string') {
      const m = /\b(400|401|403|404|429|500|502|503|504)\b/.exec(error);
      return m ? Number(m[1]) : null;
    }
    return null;
  }
  const record = error as Record<string, unknown>;
  for (const key of ['status', 'statusCode', 'code']) {
    const val = record[key];
    if (typeof val === 'number' && val >= 400 && val <= 599) return val;
    if (typeof val === 'string' && /^[45]\d{2}$/.test(val)) return Number(val);
  }
  if (record.error && typeof record.error === 'object') {
    const nested = record.error as Record<string, unknown>;
    for (const key of ['code', 'status', 'statusCode']) {
      const val = nested[key];
      if (typeof val === 'number' && val >= 400 && val <= 599) return val;
      if (typeof val === 'string' && /^[45]\d{2}$/.test(val)) return Number(val);
    }
  }

  // Fallback: inspect JSON or status string inside Error.message from @google/genai
  const msg = extractRawErrorMessage(error);
  const jsonCodeMatch = /"code"\s*:\s*(400|401|403|404|429|500|502|503|504)\b/.exec(msg);
  if (jsonCodeMatch) return Number(jsonCodeMatch[1]);
  const wordStatusMatch = /\b(400|401|403|404|429|500|502|503|504)\b/.exec(msg);
  if (wordStatusMatch) return Number(wordStatusMatch[1]);

  if (/\bNOT_FOUND\b/i.test(msg)) return 404;
  if (/\bINVALID_ARGUMENT\b/i.test(msg)) return 400;
  if (/\bPERMISSION_DENIED\b/i.test(msg)) return 403;
  if (/\bUNAUTHENTICATED\b/i.test(msg)) return 401;
  if (/\bRESOURCE_EXHAUSTED\b/i.test(msg)) return 429;
  if (/\bUNAVAILABLE\b|\bOVERLOADED\b/i.test(msg)) return 503;

  return null;
}

function extractErrorCodeString(error: unknown, statusCode: number | null): string {
  if (error && typeof error === 'object') {
    const record = error as Record<string, unknown>;
    if (typeof record.status === 'string' && record.status.trim()) return record.status.trim();
    if (typeof record.code === 'string' && record.code.trim()) return record.code.trim();
    if (record.error && typeof record.error === 'object') {
      const nested = record.error as Record<string, unknown>;
      if (typeof nested.status === 'string' && nested.status.trim()) return nested.status.trim();
      if (typeof nested.code === 'string' && nested.code.trim()) return nested.code.trim();
    }
  }
  const msg = extractRawErrorMessage(error);
  const statusMatch =
    /"status"\s*:\s*"([A-Z_]+)"/.exec(msg) ||
    /\b(NOT_FOUND|INVALID_ARGUMENT|PERMISSION_DENIED|UNAUTHENTICATED|RESOURCE_EXHAUSTED|UNAVAILABLE|OVERLOADED|INTERNAL)\b/i.exec(
      msg
    );
  if (statusMatch) return statusMatch[1].toUpperCase();
  if (statusCode === 404) return 'NOT_FOUND';
  if (statusCode === 400) return 'INVALID_ARGUMENT';
  if (statusCode === 403) return 'PERMISSION_DENIED';
  if (statusCode === 401) return 'UNAUTHENTICATED';
  if (statusCode === 429) return 'RESOURCE_EXHAUSTED';
  if (statusCode === 503) return 'UNAVAILABLE';
  return 'INTERNAL_ERROR';
}

/**
 * Returns true ONLY when the real API error is transient overload / rate-limiting:
 * HTTP 503, 429, UNAVAILABLE, OVERLOADED, or RESOURCE_EXHAUSTED.
 */
export function isTransientGeminiError(error: unknown): boolean {
  if (error instanceof GeminiPipelineError) {
    return error.isTransient;
  }

  const statusCode = extractErrorStatusCode(error);
  if (statusCode !== null) {
    if (TRANSIENT_STATUS_CODES.has(statusCode)) return true;
    // Explicitly never treat 400, 401, 403, 404 as transient overload
    if (statusCode >= 400 && statusCode < 500) return false;
  }

  const codeStr = extractErrorCodeString(error, statusCode);
  const combined = `${codeStr} ${extractRawErrorMessage(error)}`;
  return TRANSIENT_PATTERNS.some((pattern) => pattern.test(combined));
}

/**
 * Returns true when a model returns 404 (not found / unsupported) or 400 (invalid argument):
 * skip retrying the same model and immediately try the next fallback model.
 */
export function isImmediateFallbackError(error: unknown): boolean {
  const statusCode = extractErrorStatusCode(error);
  if (statusCode !== null && FALLBACK_NO_RETRY_STATUS_CODES.has(statusCode)) {
    return true;
  }
  const codeStr = extractErrorCodeString(error, statusCode);
  const combined = `${codeStr} ${extractRawErrorMessage(error)}`;
  return FALLBACK_NO_RETRY_PATTERNS.some((pattern) => pattern.test(combined));
}

export class GeminiPipelineError extends Error {
  readonly stage: string;
  readonly failedModel: string;
  readonly attemptedModels: string[];
  readonly attempts: number;
  readonly httpStatus: number;
  readonly errorCode: string;
  readonly isTransient: boolean;
  readonly causeMessage: string;
  readonly modelErrors: GeminiModelAttemptError[];

  constructor(params: {
    stage: string;
    failedModel: string;
    attemptedModels: string[];
    attempts: number;
    httpStatus: number;
    errorCode: string;
    isTransient: boolean;
    causeMessage: string;
    modelErrors: GeminiModelAttemptError[];
  }) {
    super(params.causeMessage);
    this.name = 'GeminiPipelineError';
    this.stage = params.stage;
    this.failedModel = params.failedModel;
    this.attemptedModels = params.attemptedModels;
    this.attempts = params.attempts;
    this.httpStatus = params.httpStatus;
    this.errorCode = params.errorCode;
    this.isTransient = params.isTransient;
    this.causeMessage = params.causeMessage;
    this.modelErrors = params.modelErrors;
  }
}

class BudgetTimeoutError extends Error {
  readonly status = 503;
  readonly code = 'TIMEOUT_BUDGET_EXCEEDED';

  constructor(message: string) {
    super(message);
    this.name = 'BudgetTimeoutError';
  }
}

async function executeWithTimeout<T>(
  fn: (signal?: AbortSignal) => Promise<T>,
  timeoutMs: number | undefined,
  timeoutMessage: string
): Promise<T> {
  if (timeoutMs === undefined) {
    return fn(undefined);
  }

  const safeTimeoutMs = Math.max(1, Math.floor(timeoutMs));
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new BudgetTimeoutError(timeoutMessage));
    }, safeTimeoutMs);
  });

  try {
    return await Promise.race([fn(controller.signal), timeoutPromise]);
  } catch (err) {
    if (controller.signal.aborted && !(err instanceof BudgetTimeoutError)) {
      throw new BudgetTimeoutError(timeoutMessage);
    }
    throw err;
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

/**
 * Executes a Gemini API call with:
 * - Up to N retries with short exponential backoff ONLY on transient overload errors
 *   (503, 429, UNAVAILABLE, OVERLOADED, RESOURCE_EXHAUSTED).
 * - Immediate fallback to the next model (zero retries/sleep on the same model) on 404 or 400.
 * - Optional strict time budget (totalBudgetMs + attemptTimeoutMs + minRemainingForRetryMs)
 *   so long-running image requests return a clean HTTP 503 BEFORE Vercel kills the function with 504.
 * - Full preservation of every attempted model's exact HTTP status code and Google error message.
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
      httpStatus: 500,
      errorCode: 'NO_MODELS_CONFIGURED',
      isTransient: false,
      causeMessage: 'Nenhum modelo Gemini foi configurado para esta etapa.',
      modelErrors: [],
    });
  }

  const maxAttempts = Math.max(1, options.maxAttemptsPerModel ?? DEFAULT_MAX_ATTEMPTS);
  const backoffMs =
    options.backoffMs && options.backoffMs.length > 0 ? options.backoffMs : DEFAULT_BACKOFF_MS;
  const sleep = options.sleepFn ?? defaultSleep;
  const log = options.logger ?? ((msg: string) => console.warn(msg));
  const now = options.nowFn ?? (() => Date.now());
  const startedAt =
    typeof options.startedAtMs === 'number' && Number.isFinite(options.startedAtMs)
      ? options.startedAtMs
      : now();
  const totalBudgetMs =
    typeof options.totalBudgetMs === 'number' && options.totalBudgetMs > 0
      ? options.totalBudgetMs
      : undefined;
  const attemptTimeoutMs =
    typeof options.attemptTimeoutMs === 'number' && options.attemptTimeoutMs > 0
      ? options.attemptTimeoutMs
      : undefined;
  const maxElapsedForRetryMs =
    typeof options.maxElapsedForRetryMs === 'number' && options.maxElapsedForRetryMs > 0
      ? options.maxElapsedForRetryMs
      : undefined;
  const minRemainingForRetryMs =
    typeof options.minRemainingForRetryMs === 'number' && options.minRemainingForRetryMs > 0
      ? options.minRemainingForRetryMs
      : 0;
  const timeoutMessage =
    options.timeoutErrorMessage ||
    'A IA demorou mais que o esperado nesta folha. Reprocessando...';

  const getElapsedMs = (): number => Math.max(0, now() - startedAt);
  const getRemainingMs = (): number | undefined =>
    totalBudgetMs === undefined ? undefined : totalBudgetMs - getElapsedMs();

  const attemptedModels: string[] = [];
  const modelErrors: GeminiModelAttemptError[] = [];
  let totalAttempts = 0;

  const throwBudgetExceeded = (failedModel: string): never => {
    throw new GeminiPipelineError({
      stage: options.stage,
      failedModel,
      attemptedModels: attemptedModels.length > 0 ? attemptedModels : [failedModel],
      attempts: totalAttempts,
      httpStatus: 503,
      errorCode: 'TIMEOUT_BUDGET_EXCEEDED',
      isTransient: true,
      causeMessage: timeoutMessage,
      modelErrors,
    });
  };

  for (let candidateIdx = 0; candidateIdx < candidates.length; candidateIdx++) {
    const candidate = candidates[candidateIdx];

    // Before trying a fallback model, ensure elapsed time <= 20s ceiling and remaining budget is sufficient
    if (candidateIdx > 0) {
      const elapsedBeforeCandidate = getElapsedMs();
      const remBeforeCandidate = getRemainingMs();
      if (
        (maxElapsedForRetryMs !== undefined && elapsedBeforeCandidate >= maxElapsedForRetryMs) ||
        (remBeforeCandidate !== undefined &&
          (remBeforeCandidate <= 0 || remBeforeCandidate < minRemainingForRetryMs))
      ) {
        log(
          `[GeminiRetry] Etapa "${options.stage}" | decorridos ${Math.round(elapsedBeforeCandidate)}ms (restante: ${Math.max(0, Math.round(remBeforeCandidate ?? 0))}ms) — abortando fallback "${candidate.model}" e retornando HTTP 503.`
        );
        throwBudgetExceeded(attemptedModels.join(' -> ') || candidate.model);
      }
    }

    attemptedModels.push(candidate.model);

    let attemptsForModel = 0;
    let lastModelError: unknown = null;
    let lastStatusCode: number | null = null;
    let lastErrorCode = 'INTERNAL_ERROR';
    let lastRawMessage = 'Erro desconhecido';
    let lastWasTransient = false;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const elapsedBeforeAttempt = getElapsedMs();
      const remBeforeAttempt = getRemainingMs();
      const retryElapsedBlocked =
        attempt > 1 &&
        maxElapsedForRetryMs !== undefined &&
        elapsedBeforeAttempt >= maxElapsedForRetryMs;
      if (
        retryElapsedBlocked ||
        (remBeforeAttempt !== undefined &&
          (remBeforeAttempt <= 0 || (attempt > 1 && remBeforeAttempt < minRemainingForRetryMs)))
      ) {
        log(
          `[GeminiRetry] Etapa "${options.stage}" | decorridos ${Math.round(elapsedBeforeAttempt)}ms (restante: ${Math.max(0, Math.round(remBeforeAttempt ?? 0))}ms). Abortando retry antes do timeout 504.`
        );
        if (lastModelError !== null) {
          modelErrors.push({
            model: candidate.model,
            statusCode: lastStatusCode ?? 503,
            errorCode: lastErrorCode || 'TIMEOUT_BUDGET_EXCEEDED',
            message: lastRawMessage,
            attempts: attemptsForModel,
            isTransient: true,
          });
        }
        throwBudgetExceeded(candidate.model);
      }

      const effectiveTimeoutMs =
        attemptTimeoutMs !== undefined && remBeforeAttempt !== undefined
          ? Math.min(attemptTimeoutMs, remBeforeAttempt)
          : (attemptTimeoutMs ?? remBeforeAttempt);

      totalAttempts++;
      attemptsForModel++;

      try {
        const result = await executeWithTimeout(
          (signal) => candidate.execute(candidate.model, signal),
          effectiveTimeoutMs,
          timeoutMessage
        );
        return {
          result,
          modelUsed: candidate.model,
          attempts: totalAttempts,
          usedFallback: candidateIdx > 0,
          priorErrors: modelErrors,
        };
      } catch (error) {
        const isBudgetTimeout = error instanceof BudgetTimeoutError;
        lastModelError = error;
        lastStatusCode = isBudgetTimeout ? 503 : extractErrorStatusCode(error);
        lastErrorCode = isBudgetTimeout
          ? 'TIMEOUT_BUDGET_EXCEEDED'
          : extractErrorCodeString(error, lastStatusCode);
        lastRawMessage = isBudgetTimeout ? timeoutMessage : extractRawErrorMessage(error);
        lastWasTransient = isBudgetTimeout ? true : isTransientGeminiError(error);

        // 404 (not found) or 400 (invalid argument): do NOT retry same model; jump to next fallback immediately
        if (!lastWasTransient && isImmediateFallbackError(error)) {
          log(
            `[GeminiRetry] Etapa "${options.stage}" | modelo "${candidate.model}" retornou ${lastStatusCode ?? lastErrorCode} (sem retry). Passando para próximo fallback...`
          );
          break;
        }

        // Non-transient, non-fallbackable error (e.g. 401/403 auth or real JS runtime bug): fail immediately with exact status
        if (!lastWasTransient) {
          const entry: GeminiModelAttemptError = {
            model: candidate.model,
            statusCode: lastStatusCode,
            errorCode: lastErrorCode,
            message: lastRawMessage,
            attempts: attemptsForModel,
            isTransient: false,
          };
          modelErrors.push(entry);

          throw new GeminiPipelineError({
            stage: options.stage,
            failedModel: candidate.model,
            attemptedModels,
            attempts: totalAttempts,
            httpStatus: lastStatusCode ?? 500,
            errorCode: lastErrorCode,
            isTransient: false,
            causeMessage: lastRawMessage,
            modelErrors,
          });
        }

        // Check elapsed time (> 20s) and remaining time budget BEFORE sleeping or retrying
        const elapsedAfterError = getElapsedMs();
        const remAfterError = getRemainingMs();
        if (isBudgetTimeout) {
          modelErrors.push({
            model: candidate.model,
            statusCode: 503,
            errorCode: 'TIMEOUT_BUDGET_EXCEEDED',
            message: timeoutMessage,
            attempts: attemptsForModel,
            isTransient: true,
          });
          if (
            (maxElapsedForRetryMs !== undefined && elapsedAfterError >= maxElapsedForRetryMs) ||
            remAfterError === undefined ||
            remAfterError < minRemainingForRetryMs ||
            attempt >= maxAttempts
          ) {
            log(
              `[GeminiRetry] Etapa "${options.stage}" | tentativa ${attempt} excedeu timeout (${Math.round(effectiveTimeoutMs ?? 0)}ms). Retornando HTTP 503 amigável antes do limite da Vercel.`
            );
            throwBudgetExceeded(candidate.model);
          }
        }

        // Transient error (503 / 429 / UNAVAILABLE / OVERLOADED / RESOURCE_EXHAUSTED): retry ONLY if elapsed < 20s and budget allows
        if (attempt < maxAttempts) {
          const waitMs = backoffMs[Math.min(attempt - 1, backoffMs.length - 1)];
          if (
            (maxElapsedForRetryMs !== undefined && elapsedAfterError >= maxElapsedForRetryMs) ||
            (remAfterError !== undefined && remAfterError - waitMs < minRemainingForRetryMs)
          ) {
            log(
              `[GeminiRetry] Etapa "${options.stage}" | decorridos ${Math.round(elapsedAfterError)}ms (restante: ${Math.max(0, Math.round(remAfterError ?? 0))}ms) — pulando retry longo e retornando HTTP 503 imediatamente.`
            );
            modelErrors.push({
              model: candidate.model,
              statusCode: lastStatusCode ?? 503,
              errorCode: lastErrorCode,
              message: lastRawMessage,
              attempts: attemptsForModel,
              isTransient: true,
            });
            throwBudgetExceeded(candidate.model);
          }
          log(
            `[GeminiRetry] Etapa "${options.stage}" | modelo "${candidate.model}" retornou ${lastStatusCode ?? lastErrorCode} (tentativa ${attempt}/${maxAttempts}). Aguardando ${waitMs}ms...`
          );
          await sleep(waitMs);
        } else if (candidateIdx < candidates.length - 1) {
          const nextModel = candidates[candidateIdx + 1].model;
          log(
            `[GeminiRetry] Etapa "${options.stage}" | modelo "${candidate.model}" esgotou ${maxAttempts} tentativas. Tentando fallback "${nextModel}".`
          );
        }
      }
    }

    if (lastModelError !== null) {
      modelErrors.push({
        model: candidate.model,
        statusCode: lastStatusCode,
        errorCode: lastErrorCode,
        message: lastRawMessage,
        attempts: attemptsForModel,
        isTransient: lastWasTransient,
      });
    }
  }

  const allTransient = modelErrors.length > 0 && modelErrors.every((e) => e.isTransient);
  const lastEntry = modelErrors[modelErrors.length - 1];
  const resolvedHttpStatus = allTransient
    ? lastEntry?.statusCode === 429
      ? 429
      : 503
    : (lastEntry?.statusCode ?? 500);
  const resolvedCode = allTransient
    ? lastEntry?.errorCode || 'UNAVAILABLE'
    : lastEntry?.errorCode || 'PIPELINE_INTERNAL_ERROR';
  const modelSummary = attemptedModels.join(' -> ');

  throw new GeminiPipelineError({
    stage: options.stage,
    failedModel: modelSummary,
    attemptedModels,
    attempts: totalAttempts,
    httpStatus: resolvedHttpStatus,
    errorCode: resolvedCode,
    isTransient: allTransient,
    causeMessage: lastEntry?.message || 'Todos os modelos configurados falharam.',
    modelErrors,
  });
}

function formatModelErrorsSummary(modelErrors: GeminiModelAttemptError[]): string {
  if (modelErrors.length === 0) return '';
  return modelErrors
    .map(
      (e) =>
        `[${e.model}: ${e.statusCode ?? e.errorCode} (${e.errorCode}) — ${e.message.slice(0, 220)}]`
    )
    .join(' | ');
}

/**
 * Formats pipeline errors preserving the REAL HTTP status code and exact Google API message
 * for every attempted model. Never masks 400/403/404 as "HTTP 503 Sobrecarga temporária".
 */
export function formatPipelineErrorResponse(
  error: unknown,
  fallbackStage: string,
  fallbackModel: string
): PipelineErrorResponse {
  if (error instanceof GeminiPipelineError) {
    const detailsSummary = formatModelErrorsSummary(error.modelErrors);

    if (error.errorCode === 'TIMEOUT_BUDGET_EXCEEDED') {
      return {
        statusCode: 503,
        payload: {
          error:
            error.causeMessage ||
            'A IA demorou mais que o esperado nesta folha. Reprocessando...',
          code: 'TIMEOUT_BUDGET_EXCEEDED',
          stage: error.stage,
          model: error.failedModel,
          httpStatus: 503,
          retryable: true,
          modelErrors: error.modelErrors,
        },
      };
    }

    if (error.isTransient) {
      const status = error.httpStatus === 429 ? 429 : 503;
      return {
        statusCode: status,
        payload: {
          error: `Sobrecarga temporária na etapa "${error.stage}" (modelos tentados: ${error.failedModel}). Aguarde alguns segundos e tente novamente. Detalhes: ${detailsSummary}`,
          code: error.errorCode || 'UNAVAILABLE',
          stage: error.stage,
          model: error.failedModel,
          httpStatus: status,
          retryable: true,
          modelErrors: error.modelErrors,
        },
      };
    }

    const realStatus =
      error.httpStatus >= 400 && error.httpStatus <= 599 ? error.httpStatus : 500;
    return {
      statusCode: realStatus,
      payload: {
        error: `Falha na etapa "${error.stage}" (HTTP ${realStatus} · ${error.errorCode} · modelos: ${error.failedModel}): ${detailsSummary || error.causeMessage.slice(0, 300)}`,
        code: error.errorCode || 'PIPELINE_INTERNAL_ERROR',
        stage: error.stage,
        model: error.failedModel,
        httpStatus: realStatus,
        retryable: false,
        modelErrors: error.modelErrors,
      },
    };
  }

  const rawMsg = extractRawErrorMessage(error);
  const statusCode = extractErrorStatusCode(error);
  const errorCode = extractErrorCodeString(error, statusCode);
  const transient = isTransientGeminiError(error);
  const realStatus = statusCode ?? (transient ? 503 : 500);

  const singleError: GeminiModelAttemptError = {
    model: fallbackModel,
    statusCode: realStatus,
    errorCode,
    message: rawMsg,
    attempts: 1,
    isTransient: transient,
  };

  if (transient) {
    return {
      statusCode: realStatus,
      payload: {
        error: `Sobrecarga temporária na etapa "${fallbackStage}" (modelo: ${fallbackModel} · HTTP ${realStatus} · ${errorCode}): ${rawMsg.slice(0, 260)}`,
        code: errorCode,
        stage: fallbackStage,
        model: fallbackModel,
        httpStatus: realStatus,
        retryable: true,
        modelErrors: [singleError],
      },
    };
  }

  return {
    statusCode: realStatus,
    payload: {
      error: `Erro na etapa "${fallbackStage}" (HTTP ${realStatus} · ${errorCode} · modelo: ${fallbackModel}): ${rawMsg.slice(0, 300)}`,
      code: errorCode,
      stage: fallbackStage,
      model: fallbackModel,
      httpStatus: realStatus,
      retryable: false,
      modelErrors: [singleError],
    },
  };
}
