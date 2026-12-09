import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ANALYSIS_PHOTO_JPEG_QUALITY,
  ANALYSIS_PHOTO_MAX_DIMENSION,
  ANCHOR_JPEG_QUALITY,
  ANCHOR_MAX_WIDTH,
  PIPELINE_AUTO_RETRY_DELAY_MS,
  PIPELINE_AUTO_RETRY_MAX,
  compressPhotosForAnalysis,
  computeConstrainedDimensions,
  fetchPipelineJsonWithAutoRetry,
  isRetryableSheetStatus,
  resolveOrderPetsForPipeline,
  splitDuoCombinedName,
  splitPhotosForDuoPets,
} from './pipelineClient';

test('computeConstrainedDimensions defaults to 768px max anchor width and preserves aspect ratio without upscaling', () => {
  assert.equal(ANCHOR_MAX_WIDTH, 768);
  assert.equal(ANCHOR_JPEG_QUALITY, 0.82);
  assert.equal(ANALYSIS_PHOTO_MAX_DIMENSION, 768);
  assert.equal(ANALYSIS_PHOTO_JPEG_QUALITY, 0.8);
  assert.equal(PIPELINE_AUTO_RETRY_MAX, 2);
  assert.equal(PIPELINE_AUTO_RETRY_DELAY_MS, 2000);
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

test('fetchPipelineJsonWithAutoRetry defaults to 2 extra retries with 2s interval on HTTP 503 before surfacing error', async () => {
  let calls = 0;
  const retries: Array<{ attempt: number; status: number }> = [];
  const sleeps: number[] = [];

  // Succeeds on 3rd attempt (after 2 automatic retries with 2000ms interval)
  const result503 = await fetchPipelineJsonWithAutoRetry<{ ok: boolean }>({
    url: '/api/pipeline/analyze',
    headers: { 'Content-Type': 'application/json' },
    body: { packageType: 'duo' },
    fallbackError: 'Falha na análise',
    onRetry: (attempt, status) => retries.push({ attempt, status }),
    sleepFn: async (ms) => {
      sleeps.push(ms);
    },
    fetchFn: (async () => {
      calls++;
      if (calls <= 2) {
        return new Response(
          JSON.stringify({
            error: 'A IA demorou mais que o esperado na análise. Reprocessando...',
          }),
          { status: 503, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch,
  });

  assert.deepEqual(result503, { ok: true });
  assert.equal(calls, 3);
  assert.deepEqual(retries, [
    { attempt: 1, status: 503 },
    { attempt: 2, status: 503 },
  ]);
  assert.deepEqual(sleeps, [2000, 2000]);

  // If all 3 attempts return 503, rejects cleanly so UI shows red "Reprocessar agora" button
  let failCalls = 0;
  const failSleeps: number[] = [];
  await assert.rejects(
    () =>
      fetchPipelineJsonWithAutoRetry({
        url: '/api/pipeline/analyze',
        headers: { 'Content-Type': 'application/json' },
        body: { packageType: 'duo' },
        fallbackError: 'Falha na análise',
        sleepFn: async (ms) => {
          failSleeps.push(ms);
        },
        fetchFn: (async () => {
          failCalls++;
          return new Response(JSON.stringify({ error: 'Servidor temporariamente sobrecarregado.' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          });
        }) as typeof fetch,
      }),
    /Servidor temporariamente sobrecarregado/
  );
  assert.equal(failCalls, 3);
  assert.deepEqual(failSleeps, [2000, 2000]);

  // Also retries on raw text/HTML Vercel 504 gateway timeout
  let calls504 = 0;
  const result504 = await fetchPipelineJsonWithAutoRetry<{ sheet: string }>({
    url: '/api/pipeline/generate-sheet',
    headers: { 'Content-Type': 'application/json' },
    body: { sheet: 'tertiary' },
    fallbackError: 'Falha na Folha 3',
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

test('splitDuoCombinedName, resolveOrderPetsForPipeline, and splitPhotosForDuoPets separate "Ab & Bc" cleanly for Pacote Dupla', async () => {
  assert.deepEqual(splitDuoCombinedName('Ab & Bc'), ['Ab', 'Bc']);
  assert.deepEqual(splitDuoCombinedName('Mostarda e Lily'), ['Mostarda', 'Lily']);
  assert.deepEqual(splitDuoCombinedName('Luna + Thor'), ['Luna', 'Thor']);
  assert.equal(splitDuoCombinedName('Mostarda'), null);

  // Duo order with single combined name "Ab & Bc" splits cleanly into Pet 1 = "Ab" and Pet 2 = "Bc"
  const splitDuo = resolveOrderPetsForPipeline('duo', [
    { name: 'Ab & Bc', photoCount: 4, animalType: 'gato' },
  ]);
  assert.equal(splitDuo.length, 2);
  assert.equal(splitDuo[0].name, 'Ab');
  assert.equal(splitDuo[1].name, 'Bc');
  assert.equal(splitDuo[0].photoCount, 2);
  assert.equal(splitDuo[1].photoCount, 2);

  // Explicit individual Pet 1 & Pet 2 fields stay intact
  const explicitDuo = resolveOrderPetsForPipeline('duo', [
    { name: 'Ab', photoCount: 2, animalType: 'gato' },
    { name: 'Bc', photoCount: 1, animalType: 'cachorro' },
  ]);
  assert.equal(explicitDuo.length, 2);
  assert.equal(explicitDuo[0].name, 'Ab');
  assert.equal(explicitDuo[1].name, 'Bc');

  // Photos split cleanly between Pet 1 and Pet 2 according to photoCount
  const photos = [
    { mimeType: 'image/jpeg', base64: 'AAA' },
    { mimeType: 'image/jpeg', base64: 'BBB' },
    { mimeType: 'image/jpeg', base64: 'CCC' },
  ];
  const { pet1Photos, pet2Photos } = splitPhotosForDuoPets(photos, 2, 1, true);
  assert.deepEqual(
    pet1Photos.map((p) => p.base64),
    ['AAA', 'BBB']
  );
  assert.deepEqual(
    pet2Photos.map((p) => p.base64),
    ['CCC']
  );

  // compressPhotosForAnalysis handles Node test environment safely without crashing
  const compressed = await compressPhotosForAnalysis(photos, 768, 0.8);
  assert.equal(compressed.length, 3);
  assert.equal(compressed[0].base64, 'AAA');
});

