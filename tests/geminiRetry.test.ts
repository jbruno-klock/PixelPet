import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import {
  GeminiPipelineError,
  callGeminiWithRetryAndFallback,
  extractErrorStatusCode,
  formatPipelineErrorResponse,
  isImmediateFallbackError,
  isTransientGeminiError,
} from '../api/_lib/geminiRetry.js';
import {
  IMAGE_SHEET_ATTEMPT_TIMEOUT_MS,
  IMAGE_SHEET_MAX_ELAPSED_FOR_RETRY_MS,
  IMAGE_SHEET_MIN_REMAINING_FOR_RETRY_MS,
  IMAGE_SHEET_TIMEOUT_ERROR_MESSAGE,
  IMAGE_SHEET_TOTAL_BUDGET_MS,
  getImageModelFallbackChain,
  maxDuration as generateSheetMaxDuration,
} from '../api/pipeline/generate-sheet.js';
import {
  getAnalyzeModelFallbackChain,
  maxDuration as analyzeMaxDuration,
  parseAnalyzeJsonResponse,
} from '../api/pipeline/analyze.js';
import { maxDuration as cropMaxDuration } from '../api/pipeline/crop.js';
import { maxDuration as packageMaxDuration } from '../api/pipeline/package.js';
import { maxDuration as previewPetMaxDuration } from '../api/preview-pet.js';

test('getImageModelFallbackChain uses only gemini-2.5-flash-image (no dead preview/pro models) and honors GEMINI_IMAGE_MODEL', () => {
  const previous = process.env.GEMINI_IMAGE_MODEL;
  try {
    delete process.env.GEMINI_IMAGE_MODEL;
    const defaultChain = getImageModelFallbackChain();
    assert.deepEqual(defaultChain, ['gemini-2.5-flash-image']);
    assert.equal(defaultChain.includes('gemini-2.5-flash-image-preview'), false);
    assert.equal(defaultChain.includes('gemini-3-pro-image-preview'), false);

    process.env.GEMINI_IMAGE_MODEL = 'gemini-2.5-flash-image-custom';
    assert.deepEqual(getImageModelFallbackChain(), [
      'gemini-2.5-flash-image-custom',
      'gemini-2.5-flash-image',
    ]);

    // Deduplicates if GEMINI_IMAGE_MODEL matches default
    process.env.GEMINI_IMAGE_MODEL = 'gemini-2.5-flash-image';
    assert.deepEqual(getImageModelFallbackChain(), ['gemini-2.5-flash-image']);
  } finally {
    if (previous === undefined) {
      delete process.env.GEMINI_IMAGE_MODEL;
    } else {
      process.env.GEMINI_IMAGE_MODEL = previous;
    }
  }
});

test('all api/pipeline and preview-pet routes export maxDuration=60 and vercel.json matches only existing api/**/*.ts functions', () => {
  assert.equal(analyzeMaxDuration, 60);
  assert.equal(generateSheetMaxDuration, 60);
  assert.equal(cropMaxDuration, 60);
  assert.equal(packageMaxDuration, 60);
  assert.equal(previewPetMaxDuration, 60);
  assert.equal(IMAGE_SHEET_TOTAL_BUDGET_MS, 45_000);
  assert.equal(IMAGE_SHEET_ATTEMPT_TIMEOUT_MS, 45_000);
  assert.equal(IMAGE_SHEET_MAX_ELAPSED_FOR_RETRY_MS, 20_000);
  assert.equal(IMAGE_SHEET_MIN_REMAINING_FOR_RETRY_MS, 22_000);
  assert.equal(
    IMAGE_SHEET_TIMEOUT_ERROR_MESSAGE,
    'A IA demorou mais que o esperado nesta folha. Reprocessando...'
  );

  const vercelJson = JSON.parse(fs.readFileSync('vercel.json', 'utf8'));
  assert.deepEqual(Object.keys(vercelJson.functions), ['api/**/*.ts']);
  assert.equal(vercelJson.functions['api/**/*.ts']?.maxDuration, 60);
  assert.equal(vercelJson.functions['api/**/*.js'], undefined);
  assert.ok(
    Array.isArray(vercelJson.rewrites) &&
      vercelJson.rewrites.some(
        (r: { source?: string; destination?: string }) =>
          typeof r.source === 'string' &&
          r.source.includes('!api') &&
          r.destination === '/index.html'
      )
  );
});

test('classifies transient (503/429) vs immediate-fallback (404/400) vs auth/runtime errors accurately', () => {
  const err503 = new Error(
    '{"error":{"code":503,"message":"This model is currently experiencing high demand.","status":"UNAVAILABLE"}}'
  );
  const err429 = new Error(
    '{"error":{"code":429,"message":"Resource exhausted","status":"RESOURCE_EXHAUSTED"}}'
  );
  const err404 = new Error(
    '{"error":{"code":404,"message":"models/foo is not found for API version v1beta","status":"NOT_FOUND"}}'
  );
  const err400 = new Error(
    '{"error":{"code":400,"message":"Invalid aspect ratio parameter","status":"INVALID_ARGUMENT"}}'
  );
  const err403 = new Error(
    '{"error":{"code":403,"message":"API key not valid for this model","status":"PERMISSION_DENIED"}}'
  );

  assert.equal(extractErrorStatusCode(err503), 503);
  assert.equal(extractErrorStatusCode(err429), 429);
  assert.equal(extractErrorStatusCode(err404), 404);
  assert.equal(extractErrorStatusCode(err400), 400);
  assert.equal(extractErrorStatusCode(err403), 403);

  assert.equal(isTransientGeminiError(err503), true);
  assert.equal(isTransientGeminiError(err429), true);
  assert.equal(isTransientGeminiError({ status: 503, message: 'Service Unavailable' }), true);
  assert.equal(isTransientGeminiError({ statusCode: 429, message: 'Too Many Requests' }), true);
  assert.equal(
    isTransientGeminiError({ error: { code: 503, status: 'OVERLOADED', message: 'busy' } }),
    true
  );

  // 404, 400, 403, and JS bugs must NEVER be classified as transient overload
  assert.equal(isTransientGeminiError(err404), false);
  assert.equal(isTransientGeminiError(err400), false);
  assert.equal(isTransientGeminiError(err403), false);
  assert.equal(isTransientGeminiError(new TypeError('Cannot read properties of undefined')), false);

  // 404 and 400 trigger immediate fallback without retry
  assert.equal(isImmediateFallbackError(err404), true);
  assert.equal(isImmediateFallbackError(err400), true);
  assert.equal(isImmediateFallbackError(err403), false);
  assert.equal(isImmediateFallbackError(err503), false);
});

test('retries up to 3 times with 2s then 4s backoff on 503 and succeeds on attempt 3', async () => {
  const sleeps: number[] = [];
  let calls = 0;

  const outcome = await callGeminiWithRetryAndFallback(
    [
      {
        model: 'gemini-2.5-flash-image',
        execute: async () => {
          calls++;
          if (calls < 3) {
            throw Object.assign(
              new Error('503 UNAVAILABLE: This model is currently experiencing high demand'),
              { status: 503 }
            );
          }
          return 'SHEET_OK';
        },
      },
      {
        model: 'gemini-2.5-flash-image-preview',
        execute: async () => 'SHOULD_NOT_RUN',
      },
    ],
    {
      stage: 'Fábrica de Sprites — Folha Principal',
      maxAttemptsPerModel: 3,
      backoffMs: [2000, 4000],
      sleepFn: async (ms) => {
        sleeps.push(ms);
      },
      logger: () => {},
    }
  );

  assert.equal(outcome.result, 'SHEET_OK');
  assert.equal(outcome.modelUsed, 'gemini-2.5-flash-image');
  assert.equal(outcome.usedFallback, false);
  assert.equal(outcome.attempts, 3);
  assert.deepEqual(sleeps, [2000, 4000]);
});

test('404 and 400 perform zero retries and zero sleep, jumping immediately to the next fallback model', async () => {
  const sleeps: number[] = [];
  const calledModels: string[] = [];

  const outcome = await callGeminiWithRetryAndFallback(
    [
      {
        model: 'gemini-2.5-flash-image',
        execute: async (model) => {
          calledModels.push(model);
          throw Object.assign(
            new Error('{"error":{"code":404,"message":"Model not found","status":"NOT_FOUND"}}'),
            { status: 404 }
          );
        },
      },
      {
        model: 'gemini-2.5-flash-image-preview',
        execute: async (model) => {
          calledModels.push(model);
          throw Object.assign(
            new Error(
              '{"error":{"code":400,"message":"Unsupported responseModalities","status":"INVALID_ARGUMENT"}}'
            ),
            { status: 400 }
          );
        },
      },
      {
        model: 'gemini-3-pro-image-preview',
        execute: async (model) => {
          calledModels.push(model);
          return 'PRO_SHEET_OK';
        },
      },
    ],
    {
      stage: 'Fábrica de Sprites — Folha Principal',
      maxAttemptsPerModel: 3,
      backoffMs: [2000, 4000],
      sleepFn: async (ms) => {
        sleeps.push(ms);
      },
      logger: () => {},
    }
  );

  assert.equal(outcome.result, 'PRO_SHEET_OK');
  assert.equal(outcome.modelUsed, 'gemini-3-pro-image-preview');
  assert.equal(outcome.usedFallback, true);
  assert.equal(outcome.attempts, 3);
  assert.deepEqual(calledModels, [
    'gemini-2.5-flash-image',
    'gemini-2.5-flash-image-preview',
    'gemini-3-pro-image-preview',
  ]);
  assert.deepEqual(sleeps, []);
  assert.equal(outcome.priorErrors.length, 2);
  assert.equal(outcome.priorErrors[0].statusCode, 404);
  assert.equal(outcome.priorErrors[1].statusCode, 400);
});

test('never masks 404/400 as HTTP 503 when all fallback models fail; preserves real status and Google messages', async () => {
  const sleeps: number[] = [];
  let caught: unknown = null;

  try {
    await callGeminiWithRetryAndFallback(
      [
        {
          model: 'gemini-2.5-flash-image',
          execute: async () => {
            throw Object.assign(
              new Error('models/gemini-2.5-flash-image is not found for API version v1beta'),
              { status: 404 }
            );
          },
        },
        {
          model: 'gemini-2.5-flash-image-preview',
          execute: async () => {
            throw Object.assign(
              new Error('models/gemini-2.5-flash-image-preview is not found'),
              { status: 404 }
            );
          },
        },
      ],
      {
        stage: 'Fábrica de Sprites — Folha Principal',
        maxAttemptsPerModel: 3,
        backoffMs: [2000, 4000],
        sleepFn: async (ms) => {
          sleeps.push(ms);
        },
        logger: () => {},
      }
    );
  } catch (err) {
    caught = err;
  }

  assert.deepEqual(sleeps, []);
  assert.ok(caught instanceof GeminiPipelineError);
  const formatted = formatPipelineErrorResponse(
    caught,
    'Fábrica de Sprites — Folha Principal',
    'gemini-2.5-flash-image'
  );

  assert.equal(formatted.statusCode, 404);
  assert.equal(formatted.payload.httpStatus, 404);
  assert.equal(formatted.payload.code, 'NOT_FOUND');
  assert.equal(formatted.payload.retryable, false);
  assert.equal(formatted.payload.modelErrors.length, 2);
  assert.equal(formatted.payload.modelErrors[0].model, 'gemini-2.5-flash-image');
  assert.equal(formatted.payload.modelErrors[0].statusCode, 404);
  assert.equal(formatted.payload.modelErrors[1].model, 'gemini-2.5-flash-image-preview');
  assert.ok(formatted.payload.error.includes('HTTP 404'));
  assert.ok(!formatted.payload.error.includes('Sobrecarga temporária'));
  assert.ok(formatted.payload.error.includes('is not found for API version v1beta'));
});

test('stops immediately with real HTTP 403 on PERMISSION_DENIED without masking as 503', async () => {
  let calls = 0;
  let caught: unknown = null;

  try {
    await callGeminiWithRetryAndFallback(
      [
        {
          model: 'gemini-2.5-flash-image',
          execute: async () => {
            calls++;
            throw new Error(
              '{"error":{"code":403,"message":"Your API key does not have permission for image generation.","status":"PERMISSION_DENIED"}}'
            );
          },
        },
        {
          model: 'gemini-3-pro-image-preview',
          execute: async () => 'NEVER',
        },
      ],
      {
        stage: 'Fábrica de Sprites — Folha Principal',
        sleepFn: async () => {},
        logger: () => {},
      }
    );
  } catch (err) {
    caught = err;
  }

  assert.equal(calls, 1);
  const formatted = formatPipelineErrorResponse(
    caught,
    'Fábrica de Sprites — Folha Principal',
    'gemini-2.5-flash-image'
  );
  assert.equal(formatted.statusCode, 403);
  assert.equal(formatted.payload.code, 'PERMISSION_DENIED');
  assert.equal(formatted.payload.retryable, false);
  assert.ok(!formatted.payload.error.includes('Sobrecarga temporária'));
});

test('switches to fallback model after 3 transient 503 failures and reports HTTP 503/429 only when all models are overloaded', async () => {
  const sleeps: number[] = [];
  let caught: unknown = null;

  try {
    await callGeminiWithRetryAndFallback(
      [
        {
          model: 'gemini-2.5-flash-image',
          execute: async () => {
            throw new Error('503 UNAVAILABLE: This model is currently experiencing high demand');
          },
        },
        {
          model: 'gemini-2.5-flash-image-preview',
          execute: async () => {
            throw new Error('429 RESOURCE_EXHAUSTED: Rate limit exceeded');
          },
        },
      ],
      {
        stage: 'Fábrica de Sprites — Folha Extra',
        maxAttemptsPerModel: 3,
        backoffMs: [2000, 4000],
        sleepFn: async (ms) => {
          sleeps.push(ms);
        },
        logger: () => {},
      }
    );
  } catch (err) {
    caught = err;
  }

  assert.deepEqual(sleeps, [2000, 4000, 2000, 4000]);
  assert.ok(caught instanceof GeminiPipelineError);
  const formatted = formatPipelineErrorResponse(
    caught,
    'Fábrica de Sprites — Folha Extra',
    'gemini-2.5-flash-image'
  );
  assert.equal(formatted.statusCode, 429);
  assert.equal(formatted.payload.retryable, true);
  assert.equal(formatted.payload.code, 'RESOURCE_EXHAUSTED');
  assert.equal(formatted.payload.modelErrors.length, 2);
  assert.equal(formatted.payload.modelErrors[0].statusCode, 503);
  assert.equal(formatted.payload.modelErrors[1].statusCode, 429);
  assert.ok(formatted.payload.error.includes('Sobrecarga temporária'));
  assert.ok(formatted.payload.error.includes('gemini-2.5-flash-image'));
  assert.ok(formatted.payload.error.includes('gemini-2.5-flash-image-preview'));
});

test('returns HTTP 500 without wasting retries on real non-transient code errors', async () => {
  let calls = 0;
  let caught: unknown = null;

  try {
    await callGeminiWithRetryAndFallback(
      [
        {
          model: 'gemini-4-hydrogen',
          execute: async () => {
            calls++;
            throw new TypeError('Unexpected JSON bug in prompt builder');
          },
        },
        {
          model: 'gemini-3.1-flash-lite',
          execute: async () => 'NEVER',
        },
      ],
      {
        stage: 'Análise multimodal das fotos',
        sleepFn: async () => {},
        logger: () => {},
      }
    );
  } catch (err) {
    caught = err;
  }

  assert.equal(calls, 1);
  const formatted = formatPipelineErrorResponse(
    caught,
    'Análise multimodal das fotos',
    'gemini-4-hydrogen'
  );
  assert.equal(formatted.statusCode, 500);
  assert.equal(formatted.payload.retryable, false);
  assert.equal(formatted.payload.stage, 'Análise multimodal das fotos');
  assert.equal(formatted.payload.model, 'gemini-4-hydrogen');
  assert.ok(formatted.payload.error.includes('Unexpected JSON bug'));
});

test('getAnalyzeModelFallbackChain defaults to gemini-3.5-flash-lite, excludes discontinued 2.5 flash models, and honors GEMINI_ANALYSIS_MODEL', () => {
  const prevAnalysis = process.env.GEMINI_ANALYSIS_MODEL;
  const prevLegacy = process.env.GEMINI_ANALYZE_MODEL;
  try {
    delete process.env.GEMINI_ANALYSIS_MODEL;
    delete process.env.GEMINI_ANALYZE_MODEL;

    const defaultChain = getAnalyzeModelFallbackChain();
    assert.deepEqual(defaultChain, ['gemini-3.5-flash-lite']);
    assert.equal(defaultChain.includes('gemini-2.5-flash'), false);
    assert.equal(defaultChain.includes('gemini-2.5-flash-lite'), false);

    process.env.GEMINI_ANALYSIS_MODEL = '  gemini-custom-vision  ';
    assert.deepEqual(getAnalyzeModelFallbackChain(), [
      'gemini-custom-vision',
      'gemini-3.5-flash-lite',
    ]);

    // Deduplicates when GEMINI_ANALYSIS_MODEL matches default
    process.env.GEMINI_ANALYSIS_MODEL = 'gemini-3.5-flash-lite';
    assert.deepEqual(getAnalyzeModelFallbackChain(), ['gemini-3.5-flash-lite']);
  } finally {
    if (prevAnalysis === undefined) delete process.env.GEMINI_ANALYSIS_MODEL;
    else process.env.GEMINI_ANALYSIS_MODEL = prevAnalysis;
    if (prevLegacy === undefined) delete process.env.GEMINI_ANALYZE_MODEL;
    else process.env.GEMINI_ANALYZE_MODEL = prevLegacy;
  }
});

test('parseAnalyzeJsonResponse parses plain JSON, Markdown fences, and prose-wrapped JSON safely', () => {
  assert.deepEqual(parseAnalyzeJsonResponse('{"characterSheet":"Gato laranja"}'), {
    characterSheet: 'Gato laranja',
  });

  assert.deepEqual(
    parseAnalyzeJsonResponse('```json\n{"characterSheet":"Calopsita","visualTraits":["crista"]}\n```'),
    { characterSheet: 'Calopsita', visualTraits: ['crista'] }
  );

  assert.deepEqual(
    parseAnalyzeJsonResponse('Aqui está a análise:\n```\n{"characterSheet":"Peixe Betta"}\n```\nPronto!'),
    { characterSheet: 'Peixe Betta' }
  );

  assert.deepEqual(
    parseAnalyzeJsonResponse('Resultado: {"characterSheet":"Tartaruga"} fim.'),
    { characterSheet: 'Tartaruga' }
  );

  assert.throws(() => parseAnalyzeJsonResponse('sem json algum'));
});

test('aborts stalled image call via AbortController timeout and returns friendly HTTP 503 without server retry', async () => {
  let receivedSignal: AbortSignal | undefined;
  let calls = 0;
  let caught: unknown = null;

  try {
    await callGeminiWithRetryAndFallback(
      [
        {
          model: 'gemini-2.5-flash-image',
          execute: async (_model, signal) => {
            calls++;
            receivedSignal = signal;
            return await new Promise<string>((_resolve, reject) => {
              signal?.addEventListener('abort', () => {
                reject(new Error('Request aborted'));
              });
            });
          },
        },
      ],
      {
        stage: 'Fábrica de Sprites — Folha 2',
        maxAttemptsPerModel: 2,
        backoffMs: [1500],
        totalBudgetMs: 60,
        attemptTimeoutMs: 30,
        minRemainingForRetryMs: 40,
        timeoutErrorMessage: 'A IA demorou mais que o esperado nesta folha. Tente reprocessar.',
        sleepFn: async () => {},
        logger: () => {},
      }
    );
  } catch (err) {
    caught = err;
  }

  assert.equal(calls, 1);
  assert.equal(receivedSignal?.aborted, true);
  assert.ok(caught instanceof GeminiPipelineError);
  const formatted = formatPipelineErrorResponse(
    caught,
    'Fábrica de Sprites — Folha 2',
    'gemini-2.5-flash-image'
  );
  assert.equal(formatted.statusCode, 503);
  assert.equal(formatted.payload.code, 'TIMEOUT_BUDGET_EXCEEDED');
  assert.equal(formatted.payload.retryable, true);
  assert.equal(
    formatted.payload.error,
    'A IA demorou mais que o esperado nesta folha. Tente reprocessar.'
  );
});

test('skips server retry immediately when more than 20s elapsed (prevents Vercel 504)', async () => {
  let fakeNow = 10_000;
  const invocationStartedAt = fakeNow;
  // Simulate 2s spent in orderGuard before Gemini call starts
  fakeNow += 2_000;

  let calls = 0;
  const sleeps: number[] = [];
  let caught: unknown = null;

  try {
    await callGeminiWithRetryAndFallback(
      [
        {
          model: 'gemini-2.5-flash-image',
          execute: async () => {
            calls++;
            // 19s in Gemini + 2s in orderGuard = 21s elapsed (> 20s ceiling) even though 24s remain in 45s budget
            fakeNow += 19_000;
            throw Object.assign(new Error('503 UNAVAILABLE'), { status: 503 });
          },
        },
      ],
      {
        stage: 'Fábrica de Sprites — Folha 1',
        maxAttemptsPerModel: 2,
        backoffMs: [1200],
        startedAtMs: invocationStartedAt,
        totalBudgetMs: 45_000,
        attemptTimeoutMs: 45_000,
        maxElapsedForRetryMs: 20_000,
        minRemainingForRetryMs: 22_000,
        timeoutErrorMessage: 'A IA demorou mais que o esperado nesta folha. Reprocessando...',
        nowFn: () => fakeNow,
        sleepFn: async (ms) => {
          sleeps.push(ms);
          fakeNow += ms;
        },
        logger: () => {},
      }
    );
  } catch (err) {
    caught = err;
  }

  assert.equal(calls, 1);
  assert.deepEqual(sleeps, []);
  const formatted = formatPipelineErrorResponse(
    caught,
    'Fábrica de Sprites — Folha 1',
    'gemini-2.5-flash-image'
  );
  assert.equal(formatted.statusCode, 503);
  assert.equal(formatted.payload.code, 'TIMEOUT_BUDGET_EXCEEDED');
  assert.equal(formatted.payload.retryable, true);
  assert.equal(
    formatted.payload.error,
    'A IA demorou mais que o esperado nesta folha. Reprocessando...'
  );
});


