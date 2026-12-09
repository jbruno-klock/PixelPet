import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ANCHOR_JPEG_QUALITY,
  ANCHOR_MAX_WIDTH,
  computeConstrainedDimensions,
  fetchPipelineJsonWithAutoRetry,
  isRetryableSheetStatus,
} from './pipelineClient';

test('computeConstrainedDimensions defaults to 768px max anchor width and preserves aspect ratio without upscaling', () => {
  assert.equal(ANCHOR_MAX_WIDTH, 768);
  assert.equal(ANCHOR_JPEG_QUALITY, 0.82);
  assert.deepEqual(computeConstrainedDimensions(1536, 1152), { width: 768, height: 576 });
  assert.deepEqual(computeConstrainedDimensions(2048, 1536), { width: 768, height: 576 });
  assert.deepEqual(computeConstrainedDimensions(1200, 1600), { width: 576, height: 768 });
  assert.deepEqual(computeConstrainedDimensions(768, 768), { width: 768, height: 768 });
  assert.deepEqual(computeConstrainedDimensions(600, 450), { width: 600, height: 450 });
});

test('isRetryableSheetStatus matches only HTTP 503 and HTTP 504', () => {
  assert.equal(isRetryableSheetStatus(503), true);
  assert.equal(isRetryableSheetStatus(504), true);
  assert.equal(isRetryableSheetStatus(200), false);
  assert.equal(isRetryableSheetStatus(402), false);
  assert.equal(isRetryableSheetStatus(404), false);
  assert.equal(isRetryableSheetStatus(429), false);
  assert.equal(isRetryableSheetStatus(500), false);
});

test('fetchPipelineJsonWithAutoRetry automatically retries once on HTTP 503 or 504 without restarting earlier sheets', async () => {
  let calls = 0;
  const retries: Array<{ attempt: number; status: number }> = [];
  const sleeps: number[] = [];

  const result503 = await fetchPipelineJsonWithAutoRetry<{ sheet: string; ok: boolean }>({
    url: '/api/pipeline/generate-sheet',
    headers: { 'Content-Type': 'application/json' },
    body: { sheet: 'secondary' },
    fallbackError: 'Falha na Folha 2',
    maxAutoRetries: 1,
    retryDelayMs: 1500,
    onRetry: (attempt, status) => retries.push({ attempt, status }),
    sleepFn: async (ms) => {
      sleeps.push(ms);
    },
    fetchFn: (async () => {
      calls++;
      if (calls === 1) {
        return new Response(
          JSON.stringify({
            error: 'A IA demorou mais que o esperado nesta folha. Tente reprocessar.',
          }),
          { status: 503, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ sheet: 'secondary', ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch,
  });

  assert.deepEqual(result503, { sheet: 'secondary', ok: true });
  assert.equal(calls, 2);
  assert.deepEqual(retries, [{ attempt: 1, status: 503 }]);
  assert.deepEqual(sleeps, [1500]);

  // Also retries once on raw text/HTML Vercel 504 gateway timeout
  let calls504 = 0;
  const result504 = await fetchPipelineJsonWithAutoRetry<{ sheet: string }>({
    url: '/api/pipeline/generate-sheet',
    headers: { 'Content-Type': 'application/json' },
    body: { sheet: 'tertiary' },
    fallbackError: 'Falha na Folha 3',
    maxAutoRetries: 1,
    retryDelayMs: 100,
    sleepFn: async () => {},
    fetchFn: (async () => {
      calls504++;
      if (calls504 === 1) {
        return new Response('FUNCTION_INVOCATION_TIMEOUT', {
          status: 504,
          headers: { 'Content-Type': 'text/plain' },
        });
      }
      return new Response(JSON.stringify({ sheet: 'tertiary' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch,
  });
  assert.deepEqual(result504, { sheet: 'tertiary' });
  assert.equal(calls504, 2);

  // Non-retryable 402 payment error does NOT auto-retry
  let calls402 = 0;
  await assert.rejects(
    () =>
      fetchPipelineJsonWithAutoRetry({
        url: '/api/pipeline/generate-sheet',
        headers: { 'Content-Type': 'application/json' },
        body: { sheet: 'primary' },
        fallbackError: 'Falha na Folha 1',
        maxAutoRetries: 1,
        sleepFn: async () => {},
        fetchFn: (async () => {
          calls402++;
          return new Response(JSON.stringify({ error: 'Pagamento ainda não confirmado.' }), {
            status: 402,
            headers: { 'Content-Type': 'application/json' },
          });
        }) as typeof fetch,
      }),
    /Pagamento ainda não confirmado/
  );
  assert.equal(calls402, 1);
});
