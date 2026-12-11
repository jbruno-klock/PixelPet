import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ANALYSIS_PHOTO_JPEG_QUALITY,
  ANALYSIS_PHOTO_MAX_DIMENSION,
  ANCHOR_JPEG_QUALITY,
  ANCHOR_MAX_WIDTH,
  PIPELINE_AUTO_RETRY_DELAY_MS,
  PIPELINE_AUTO_RETRY_MAX,
  PIPELINE_FETCH_TIMEOUT_MS,
  PIPELINE_RETRY_DELAYS_MS,
  compressPhotosForAnalysis,
  computeConstrainedDimensions,
  fetchPipelineJsonWithAutoRetry,
  formatFriendlyPipelineError,
  isRetryableSheetStatus,
  prioritizeNextCleanAnchorSheet,
  resolveOrderPetsForPipeline,
  resolveTemplateSheetAnchorForChaining,
  selectSafeAnchorFromCroppedSheet,
  splitDuoCombinedName,
  splitPhotosForDuoPets,
} from './pipelineClient';

test('computeConstrainedDimensions defaults to 768px max anchor width and retry/timeout constants match anti-freeze spec', () => {
  assert.equal(ANCHOR_MAX_WIDTH, 768);
  assert.equal(ANCHOR_JPEG_QUALITY, 0.82);
  assert.equal(ANALYSIS_PHOTO_MAX_DIMENSION, 768);
  assert.equal(ANALYSIS_PHOTO_JPEG_QUALITY, 0.8);
  assert.equal(PIPELINE_FETCH_TIMEOUT_MS, 68_000);
  assert.equal(PIPELINE_AUTO_RETRY_MAX, 3);
  assert.deepEqual([...PIPELINE_RETRY_DELAYS_MS], [3000, 6000, 10000]);
  assert.equal(PIPELINE_AUTO_RETRY_DELAY_MS, 3000);
  assert.deepEqual(computeConstrainedDimensions(1536, 1152), { width: 768, height: 576 });
  assert.deepEqual(computeConstrainedDimensions(2048, 1536), { width: 768, height: 576 });
  assert.deepEqual(computeConstrainedDimensions(1200, 1600), { width: 576, height: 768 });
  assert.deepEqual(computeConstrainedDimensions(768, 768), { width: 768, height: 768 });
  assert.deepEqual(computeConstrainedDimensions(600, 450), { width: 600, height: 450 });
});

test('isRetryableSheetStatus matches HTTP 503, 504, and 429 only', () => {
  assert.equal(isRetryableSheetStatus(503), true);
  assert.equal(isRetryableSheetStatus(504), true);
  assert.equal(isRetryableSheetStatus(429), true);
  assert.equal(isRetryableSheetStatus(200), false);
  assert.equal(isRetryableSheetStatus(402), false);
  assert.equal(isRetryableSheetStatus(404), false);
  assert.equal(isRetryableSheetStatus(500), false);
});

test('fetchPipelineJsonWithAutoRetry enforces 3 progressive retries [3s, 6s, 10s] on 503/504/429 and AbortController timeouts', async () => {
  let calls = 0;
  const retries: Array<{ attempt: number; status: number; delayMs: number; maxRetries: number }> = [];
  const sleeps: number[] = [];

  // Succeeds on 4th attempt (after 3 automatic retries with progressive [3000, 6000, 10000] delays)
  const result503 = await fetchPipelineJsonWithAutoRetry<{ ok: boolean }>({
    url: '/api/pipeline/analyze',
    headers: { 'Content-Type': 'application/json' },
    body: { packageType: 'duo' },
    stageLabel: 'análise multimodal',
    fallbackError: 'Falha na análise',
    onRetry: (attempt, status, delayMs, maxRetries) =>
      retries.push({ attempt, status, delayMs, maxRetries }),
    sleepFn: async (ms) => {
      sleeps.push(ms);
    },
    fetchFn: (async () => {
      calls++;
      if (calls <= 3) {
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
  assert.equal(calls, 4);
  assert.deepEqual(retries, [
    { attempt: 1, status: 503, delayMs: 3000, maxRetries: 3 },
    { attempt: 2, status: 503, delayMs: 6000, maxRetries: 3 },
    { attempt: 3, status: 503, delayMs: 10000, maxRetries: 3 },
  ]);
  assert.deepEqual(sleeps, [3000, 6000, 10000]);

  // If all 4 attempts return 503, rejects cleanly with stageLabel + error so UI unlocks "Tentar novamente"
  let failCalls = 0;
  const failSleeps: number[] = [];
  await assert.rejects(
    () =>
      fetchPipelineJsonWithAutoRetry({
        url: '/api/pipeline/analyze',
        headers: { 'Content-Type': 'application/json' },
        body: { packageType: 'duo' },
        stageLabel: 'análise multimodal',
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
    /\[análise multimodal\].*Servidor temporariamente sobrecarregado/
  );
  assert.equal(failCalls, 4);
  assert.deepEqual(failSleeps, [3000, 6000, 10000]);

  // Also retries on HTTP 429 rate-limit and raw text/HTML Vercel 504 gateway timeout
  let calls429And504 = 0;
  const result429And504 = await fetchPipelineJsonWithAutoRetry<{ sheet: string }>({
    url: '/api/pipeline/generate-sheet',
    headers: { 'Content-Type': 'application/json' },
    body: { sheet: 'base_walk_a' },
    fallbackError: 'Falha na Folha',
    retryDelaysMs: [10, 20, 30],
    sleepFn: async () => {},
    fetchFn: (async () => {
      calls429And504++;
      if (calls429And504 === 1) {
        return new Response(JSON.stringify({ error: 'Rate limited' }), {
          status: 429,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (calls429And504 === 2) {
        return new Response('FUNCTION_INVOCATION_TIMEOUT', {
          status: 504,
          headers: { 'Content-Type': 'text/plain' },
        });
      }
      return new Response(JSON.stringify({ sheet: 'base_walk_a' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch,
  });
  assert.deepEqual(result429And504, { sheet: 'base_walk_a' });
  assert.equal(calls429And504, 3);

  // Stalled fetch hits AbortController timeout, triggers abort signal, retries 3x, then rejects cleanly (never hangs)
  let stalledCalls = 0;
  let abortedSignals = 0;
  const timeoutRetries: number[] = [];
  await assert.rejects(
    () =>
      fetchPipelineJsonWithAutoRetry({
        url: '/api/pipeline/generate-sheet',
        headers: { 'Content-Type': 'application/json' },
        body: { sheet: 'base_core_a' },
        stageLabel: 'folha base_core_a',
        fallbackError: 'Falha na geração da folha.',
        timeoutMs: 60,
        retryDelaysMs: [1, 1, 1],
        onRetry: (attempt, status) => {
          timeoutRetries.push(status);
          assert.ok(attempt >= 1 && attempt <= 3);
        },
        sleepFn: async () => {},
        fetchFn: ((_url: RequestInfo | URL, init?: RequestInit) => {
          stalledCalls++;
          return new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              abortedSignals++;
              const err = new Error('The operation was aborted.');
              err.name = 'AbortError';
              reject(err);
            });
          });
        }) as typeof fetch,
      }),
    /\[folha base_core_a\].*HTTP 504/
  );
  assert.equal(stalledCalls, 4);
  assert.equal(abortedSignals, 4);
  assert.deepEqual(timeoutRetries, [504, 504, 504]);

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

test('Safe anchor lock never propagates unpainted idle1, prioritizes base_tap/base_core_b, and chains walk1->walk_b & run1->run_b', () => {
  const sprites = [
    { name: 'idle1', dataUrl: 'data:image/png;base64,IDLE1', width: 64, height: 64, bottomY: 60, sheet: 'base_core_a' as const },
    { name: 'idle2', dataUrl: 'data:image/png;base64,IDLE2', width: 64, height: 64, bottomY: 60, sheet: 'base_core_a' as const },
  ];

  // 1. All-blank base_core_a (validAnchorPoseName === null or sheetAverageFailed) -> NEVER propagate idle1
  assert.equal(
    selectSafeAnchorFromCroppedSheet({
      sprites,
      validAnchorPoseName: null,
      mannequinRecolorFailed: true,
      sheetAverageFailed: true,
    }),
    null
  );

  // 2. Only idle1 failed, idle2 passed -> pick idle2 instead of broken idle1
  const fallbackAnchor = selectSafeAnchorFromCroppedSheet({
    sprites,
    validAnchorPoseName: 'idle2',
    mannequinRecolorFailed: true,
    sheetAverageFailed: false,
  });
  assert.deepEqual(fallbackAnchor, {
    base64: 'IDLE2',
    mimeType: 'image/png',
    poseLabel: 'idle2',
  });

  // 3. prioritizeNextCleanAnchorSheet moves base_tap right after failed base_core_a
  const queue = [
    { spec: { sheetKey: 'base_core_a' } },
    { spec: { sheetKey: 'base_core_b' } },
    { spec: { sheetKey: 'base_tap' } },
    { spec: { sheetKey: 'base_walk_a' } },
  ];
  const reordered = prioritizeNextCleanAnchorSheet(queue, 1);
  assert.deepEqual(
    reordered.map((x) => x.spec.sheetKey),
    ['base_core_a', 'base_tap', 'base_core_b', 'base_walk_a']
  );

  // 4. Direct half-cycle chaining: base_walk_b uses walk1, base_run_b uses run1, others use cleanAnchor
  const cleanAnchor = { base64: 'CLEAN_IDLE', mimeType: 'image/png', poseLabel: 'idle1' };
  const walk1Anchor = { base64: 'WALK1_NEUTRAL', mimeType: 'image/jpeg', poseLabel: 'walk1' };
  const run1Anchor = { base64: 'RUN1_NEUTRAL', mimeType: 'image/jpeg', poseLabel: 'run1' };

  assert.deepEqual(
    resolveTemplateSheetAnchorForChaining({
      sheetKey: 'base_walk_b',
      isFirstTemplateSheet: false,
      cleanAnchor,
      walk1Anchor,
      walk1TorsoLuminance: 74,
      run1Anchor,
      run1TorsoLuminance: 68,
    }),
    {
      anchorBase64: 'WALK1_NEUTRAL',
      anchorMimeType: 'image/jpeg',
      anchorPoseLabel: 'walk1',
      referenceTorsoLuminance: 74,
    }
  );

  assert.deepEqual(
    resolveTemplateSheetAnchorForChaining({
      sheetKey: 'base_run_a',
      isFirstTemplateSheet: false,
      cleanAnchor,
      walk1Anchor,
      walk1TorsoLuminance: 74,
      run1Anchor,
      run1TorsoLuminance: 68,
    }),
    {
      anchorBase64: 'WALK1_NEUTRAL',
      anchorMimeType: 'image/jpeg',
      anchorPoseLabel: 'walk1',
      referenceTorsoLuminance: 74,
    },
    'base_run_a must prefer side-profile walk1Anchor over front-facing idle1 cleanAnchor'
  );

  assert.deepEqual(
    resolveTemplateSheetAnchorForChaining({
      sheetKey: 'base_run_b',
      isFirstTemplateSheet: false,
      cleanAnchor,
      walk1Anchor,
      walk1TorsoLuminance: 74,
      run1Anchor,
      run1TorsoLuminance: 68,
    }),
    {
      anchorBase64: 'RUN1_NEUTRAL',
      anchorMimeType: 'image/jpeg',
      anchorPoseLabel: 'run1',
      referenceTorsoLuminance: 68,
    }
  );

  assert.deepEqual(
    resolveTemplateSheetAnchorForChaining({
      sheetKey: 'personality',
      isFirstTemplateSheet: false,
      cleanAnchor: null,
      walk1Anchor,
      run1Anchor,
    }),
    {},
    'When cleanAnchor is null, never inject a poisoned anchor into unrelated sheets'
  );
});

test('formatFriendlyPipelineError turns raw HTTP 429 / JSON / Gemini errors into friendly Portuguese copy', () => {
  const raw429 =
    'Etapa "Gerando folha 6 de 8 (base_run_a)": [Geração da folha base_run_a] HTTP 429: (modelos tentados: gemini-2.5-flash-image). Detalhes: [{"error":{"code":429,"message":"Your project is temporarily rate-limited to prevent exceeding its monthly spending cap.","status":"RESOURCE_EXHAUSTED"}}]';
  const friendly429 = formatFriendlyPipelineError(raw429);
  assert.ok(friendly429.includes('alta demanda'));
  assert.ok(friendly429.includes('Tentar novamente'));
  assert.equal(friendly429.includes('RESOURCE_EXHAUSTED'), false);
  assert.equal(friendly429.includes('gemini-2.5-flash-image'), false);
  assert.equal(friendly429.includes('spending cap'), false);

  const friendlyTimeout = formatFriendlyPipelineError('AbortError: timeout exceeded on sheet');
  assert.ok(friendlyTimeout.includes('demorou'));

  const friendlyNet = formatFriendlyPipelineError('TypeError: Failed to fetch');
  assert.ok(friendlyNet.includes('conexão'));

  const friendlyRawJson = formatFriendlyPipelineError('HTTP 500 {"error":{"status":"INTERNAL"}}');
  assert.equal(friendlyRawJson.includes('INTERNAL'), false);
  assert.ok(friendlyRawJson.includes('Tentar novamente'));
});

