import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import pipelineHandler, { maxDuration as pipelineMaxDuration } from '../api/pipeline/[step].js';
import paymentsHandler, { maxDuration as paymentsMaxDuration } from '../api/payments/[action].js';
import pwaHandler, { maxDuration as pwaMaxDuration } from '../api/pwa/[action].js';
import { DEMO_PWA_FLYER_TOKEN } from '../api/_lib/pwaData.js';
import type { ApiRequest, ApiResponse } from '../api/_lib/types.js';

function collectFilesRecursive(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFilesRecursive(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

function createMockResponse() {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let body: unknown = undefined;
  let ended = false;

  const res: ApiResponse = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = value;
      return res;
    },
    json(payload: unknown) {
      body = payload;
      ended = true;
      return res;
    },
    send(payload: unknown) {
      body = payload;
      ended = true;
      return res;
    },
    end() {
      ended = true;
      return res;
    },
  };

  return {
    res,
    getStatus: () => statusCode,
    getBody: () => body,
    getHeaders: () => headers,
    isEnded: () => ended,
  };
}

test('Vercel Hobby serverless function budget: at most 4 functions outside api/_lib/ (currently 3) and all export maxDuration=60', () => {
  const allApiFiles = collectFilesRecursive('api').map((f) => f.replace(/\\/g, '/'));
  const serverlessFunctions = allApiFiles.filter((filePath) => {
    const rel = filePath.replace(/^api\//, '');
    const segments = rel.split('/');
    // Files or directories starting with "_" are ignored by Vercel's Serverless Functions builder
    return !segments.some((seg) => seg.startsWith('_'));
  });

  assert.ok(
    serverlessFunctions.length <= 4,
    `Expected <= 4 Vercel Serverless Functions, found ${serverlessFunctions.length}: ${serverlessFunctions.join(', ')}`
  );
  assert.deepEqual(serverlessFunctions.sort(), [
    'api/payments/[action].ts',
    'api/pipeline/[step].ts',
    'api/pwa/[action].ts',
  ]);

  assert.equal(pipelineMaxDuration, 60);
  assert.equal(paymentsMaxDuration, 60);
  assert.equal(pwaMaxDuration, 60);
});

test('Vercel ESM & isolation rules: zero /src imports in /api and .js extension on all relative imports', () => {
  const allApiTsFiles = collectFilesRecursive('api')
    .map((f) => f.replace(/\\/g, '/'))
    .filter((f) => f.endsWith('.ts') || f.endsWith('.js'));

  const importSpecifierRe =
    /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g;

  for (const filePath of allApiTsFiles) {
    const content = fs.readFileSync(filePath, 'utf8');
    let match: RegExpExecArray | null;
    while ((match = importSpecifierRe.exec(content)) !== null) {
      const spec = match[1];
      assert.equal(
        spec.includes('/src') || spec === 'src' || spec.startsWith('../src'),
        false,
        `Forbidden /src import "${spec}" found in ${filePath}`
      );
      if (spec.startsWith('./') || spec.startsWith('../')) {
        assert.ok(
          spec.endsWith('.js'),
          `Relative import "${spec}" in ${filePath} must end with .js for Vercel ESM`
        );
      }
    }
  }
});

test('vercel.json rewrites preserve /api/preview-pet, /api/coupons/validate, /api/health and exclude /api/* from SPA fallback', () => {
  const vercelJson = JSON.parse(fs.readFileSync('vercel.json', 'utf8')) as {
    functions?: Record<string, { maxDuration?: number }>;
    rewrites?: Array<{ source?: string; destination?: string }>;
  };

  assert.deepEqual(Object.keys(vercelJson.functions || {}), ['api/**/*.ts']);
  assert.equal(vercelJson.functions?.['api/**/*.ts']?.maxDuration, 60);

  const rewrites = vercelJson.rewrites || [];
  assert.ok(
    rewrites.some(
      (r) => r.source === '/api/preview-pet' && r.destination === '/api/pipeline/preview-pet'
    )
  );
  assert.ok(
    rewrites.some(
      (r) =>
        r.source === '/api/coupons/validate' && r.destination === '/api/payments/validate-coupon'
    )
  );
  assert.ok(
    rewrites.some((r) => r.source === '/api/health' && r.destination === '/api/pipeline/health')
  );

  const spaIdx = rewrites.findIndex((r) => r.destination === '/index.html');
  assert.ok(spaIdx >= 3, 'SPA fallback rewrite must come AFTER all /api rewrites');
  const spaSource = rewrites[spaIdx].source || '';
  assert.ok(spaSource.includes('!api'), 'SPA rewrite must exclude /api routes');
  assert.ok(spaSource.includes('templates'), 'SPA rewrite must exclude /templates static assets');
  const spaRegex = new RegExp(`^${spaSource}$`);
  assert.equal(spaRegex.test('/api/pipeline/analyze'), false);
  assert.equal(spaRegex.test('/templates/quadruped_cat/base_walk_a.png'), false);
  assert.equal(spaRegex.test('/templates/quadruped_dog/base_core_a.jpeg'), false);
  assert.equal(spaRegex.test('/pedidos'), true);
});

test('consolidated dynamic handlers dispatch valid routes (including URL fallback) and return 404 on unknown actions', async () => {
  // 1. /api/health via pipeline/[step] (URL fallback without req.query.step)
  const healthMock = createMockResponse();
  await pipelineHandler({ method: 'GET', url: '/api/health' } as ApiRequest, healthMock.res);
  assert.equal(healthMock.getStatus(), 200);
  assert.equal((healthMock.getBody() as { ok?: boolean }).ok, true);

  // 2. /api/pipeline/analyze validates POST body (400 when pets missing)
  const analyzeMock = createMockResponse();
  await pipelineHandler(
    { method: 'POST', query: { step: 'analyze' }, body: {} } as ApiRequest,
    analyzeMock.res
  );
  assert.equal(analyzeMock.getStatus(), 400);

  // 3. /api/pipeline/unknown returns 404 JSON
  const unknownPipelineMock = createMockResponse();
  await pipelineHandler(
    { method: 'GET', query: { step: 'nonexistent' } } as ApiRequest,
    unknownPipelineMock.res
  );
  assert.equal(unknownPipelineMock.getStatus(), 404);

  // 4. /api/coupons/validate via payments/[action] (URL fallback "validate" & rewritten "validate-coupon")
  const couponMock1 = createMockResponse();
  await paymentsHandler(
    { method: 'POST', url: '/api/coupons/validate', body: { code: '' } } as ApiRequest,
    couponMock1.res
  );
  assert.equal(couponMock1.getStatus(), 200);
  assert.equal((couponMock1.getBody() as { valid?: boolean }).valid, false);

  const couponMock2 = createMockResponse();
  await paymentsHandler(
    {
      method: 'POST',
      query: { action: 'validate-coupon' },
      body: { code: '' },
    } as ApiRequest,
    couponMock2.res
  );
  assert.equal(couponMock2.getStatus(), 200);
  assert.equal((couponMock2.getBody() as { valid?: boolean }).valid, false);

  // 5. /api/payments/unknown returns 404 JSON
  const unknownPayMock = createMockResponse();
  await paymentsHandler(
    { method: 'POST', query: { action: 'does-not-exist' } } as ApiRequest,
    unknownPayMock.res
  );
  assert.equal(unknownPayMock.getStatus(), 404);

  // 6. /api/pwa/pet and /api/pwa/manifest with demo flyer token
  const pwaPetMock = createMockResponse();
  await pwaHandler(
    {
      method: 'GET',
      query: { action: 'pet', token: DEMO_PWA_FLYER_TOKEN },
    } as ApiRequest,
    pwaPetMock.res
  );
  assert.equal(pwaPetMock.getStatus(), 200);
  assert.equal((pwaPetMock.getBody() as { status?: string }).status, 'ready');

  const pwaManifestMock = createMockResponse();
  await pwaHandler(
    {
      method: 'GET',
      query: { action: 'manifest', token: DEMO_PWA_FLYER_TOKEN },
    } as ApiRequest,
    pwaManifestMock.res
  );
  assert.equal(pwaManifestMock.getStatus(), 200);
  assert.equal(
    pwaManifestMock.getHeaders()['content-type'],
    'application/manifest+json; charset=utf-8'
  );

  // 7. /api/pwa/unknown returns 404 JSON
  const unknownPwaMock = createMockResponse();
  await pwaHandler(
    { method: 'GET', query: { action: 'unknown' } } as ApiRequest,
    unknownPwaMock.res
  );
  assert.equal(unknownPwaMock.getStatus(), 404);
});
