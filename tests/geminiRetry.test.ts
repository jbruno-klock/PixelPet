import assert from 'node:assert/strict';
import test from 'node:test';
import {
  GeminiPipelineError,
  callGeminiWithRetryAndFallback,
  formatPipelineErrorResponse,
  isTransientGeminiError,
} from '../api/_lib/geminiRetry.js';

test('isTransientGeminiError detects 503, 429, UNAVAILABLE, OVERLOADED, and RESOURCE_EXHAUSTED', () => {
  assert.equal(
    isTransientGeminiError(
      new Error('503 UNAVAILABLE: This model is currently experiencing high demand')
    ),
    true
  );
  assert.equal(isTransientGeminiError({ status: 503, message: 'Service Unavailable' }), true);
  assert.equal(isTransientGeminiError({ statusCode: 429, message: 'Too Many Requests' }), true);
  assert.equal(
    isTransientGeminiError({ error: { code: 503, status: 'OVERLOADED', message: 'busy' } }),
    true
  );
  assert.equal(isTransientGeminiError(new Error('RESOURCE_EXHAUSTED: quota limit')), true);

  // Real code or invalid argument errors must NOT be classified as transient overload
  assert.equal(isTransientGeminiError(new TypeError('Cannot read properties of undefined')), false);
  assert.equal(isTransientGeminiError({ status: 400, message: 'INVALID_ARGUMENT' }), false);
});

test('retries up to 3 times with 2s then 4s backoff and succeeds on attempt 3', async () => {
  const sleeps: number[] = [];
  let calls = 0;

  const outcome = await callGeminiWithRetryAndFallback(
    [
      {
        model: 'gemini-nano-banana-2.1',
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
        model: 'gemini-3.1-flash-lite-image',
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
  assert.equal(outcome.modelUsed, 'gemini-nano-banana-2.1');
  assert.equal(outcome.usedFallback, false);
  assert.equal(outcome.attempts, 3);
  assert.deepEqual(sleeps, [2000, 4000]);
});

test('automatically switches to fallback model after 3 transient 503 failures on primary', async () => {
  const sleeps: number[] = [];
  const calledModels: string[] = [];

  const outcome = await callGeminiWithRetryAndFallback(
    [
      {
        model: 'gemini-nano-banana-2.1',
        execute: async (model) => {
          calledModels.push(model);
          throw { status: 503, message: 'UNAVAILABLE: high demand' };
        },
      },
      {
        model: 'gemini-3.1-flash-lite-image',
        execute: async (model) => {
          calledModels.push(model);
          return 'FALLBACK_SHEET_OK';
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

  assert.equal(outcome.result, 'FALLBACK_SHEET_OK');
  assert.equal(outcome.modelUsed, 'gemini-3.1-flash-lite-image');
  assert.equal(outcome.usedFallback, true);
  assert.equal(outcome.attempts, 4);
  assert.deepEqual(calledModels, [
    'gemini-nano-banana-2.1',
    'gemini-nano-banana-2.1',
    'gemini-nano-banana-2.1',
    'gemini-3.1-flash-lite-image',
  ]);
  assert.deepEqual(sleeps, [2000, 4000]);
});

test('returns HTTP 503 with stage, attempted models, and retryable=true when all models are overloaded', async () => {
  let caught: unknown = null;
  try {
    await callGeminiWithRetryAndFallback(
      [
        {
          model: 'gemini-nano-banana-2.1',
          execute: async () => {
            throw new Error('503 UNAVAILABLE: This model is currently experiencing high demand');
          },
        },
        {
          model: 'gemini-3.1-flash-lite-image',
          execute: async () => {
            throw new Error('429 RESOURCE_EXHAUSTED');
          },
        },
      ],
      {
        stage: 'Fábrica de Sprites — Folha Extra',
        maxAttemptsPerModel: 3,
        backoffMs: [2000, 4000],
        sleepFn: async () => {},
        logger: () => {},
      }
    );
  } catch (err) {
    caught = err;
  }

  assert.ok(caught instanceof GeminiPipelineError);
  const formatted = formatPipelineErrorResponse(
    caught,
    'Fábrica de Sprites — Folha Extra',
    'gemini-nano-banana-2.1'
  );
  assert.equal(formatted.statusCode, 503);
  assert.equal(formatted.payload.retryable, true);
  assert.equal(formatted.payload.code, 'GEMINI_TEMPORARY_OVERLOAD');
  assert.equal(formatted.payload.stage, 'Fábrica de Sprites — Folha Extra');
  assert.ok(formatted.payload.model.includes('gemini-nano-banana-2.1'));
  assert.ok(formatted.payload.model.includes('gemini-3.1-flash-lite-image'));
  assert.ok(formatted.payload.error.includes('Fábrica de Sprites — Folha Extra'));
  assert.ok(formatted.payload.error.includes('tente novamente'));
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
  assert.equal(formatted.payload.code, 'PIPELINE_INTERNAL_ERROR');
  assert.equal(formatted.payload.stage, 'Análise multimodal das fotos');
  assert.equal(formatted.payload.model, 'gemini-4-hydrogen');
  assert.ok(formatted.payload.error.includes('Unexpected JSON bug'));
});
