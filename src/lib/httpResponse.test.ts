import test from 'node:test';
import assert from 'node:assert/strict';
import { extractApiErrorMessage, parseApiJsonResponse } from './httpResponse';

test('parseApiJsonResponse returns parsed JSON when 200 OK and application/json', async () => {
  const res = new Response(JSON.stringify({ ok: true, value: 42 }), {
    status: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
  const data = await parseApiJsonResponse<{ ok: boolean; value: number }>(res);
  assert.deepEqual(data, { ok: true, value: 42 });
});

test('parseApiJsonResponse handles Vercel 404 plain text without throwing JSON syntax error', async () => {
  const res = new Response('The page could not be found.\n\nNOT_FOUND', {
    status: 404,
    statusText: 'Not Found',
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });

  await assert.rejects(
    () => parseApiJsonResponse(res),
    (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.match(err.message, /HTTP 404/);
      assert.match(err.message, /The page could not be found/);
      return true;
    }
  );
});

test('parseApiJsonResponse surfaces status and real error from JSON error payloads', async () => {
  const res = new Response(
    JSON.stringify({ error: 'Chave GEMINI_API_KEY não configurada no servidor.' }),
    {
      status: 503,
      statusText: 'Service Unavailable',
      headers: { 'Content-Type': 'application/json' },
    }
  );

  await assert.rejects(
    () => parseApiJsonResponse(res),
    (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.match(err.message, /HTTP 503/);
      assert.match(err.message, /GEMINI_API_KEY/);
      return true;
    }
  );
});

test('parseApiJsonResponse catches 200 OK HTML fallback instead of throwing Unexpected token', async () => {
  const res = new Response('<!doctype html><html><body><div id="root"></div></body></html>', {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });

  await assert.rejects(
    () => parseApiJsonResponse(res),
    (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.match(err.message, /HTTP 200/);
      assert.match(err.message, /text\/html/);
      return true;
    }
  );
});

test('extractApiErrorMessage strips HTML tags on 500 error pages', async () => {
  const res = new Response('<html><body><h1>500 Internal Error</h1><p>Function crashed</p></body></html>', {
    status: 500,
    headers: { 'Content-Type': 'text/html' },
  });

  const msg = await extractApiErrorMessage(res);
  assert.match(msg, /HTTP 500/);
  assert.match(msg, /Function crashed/);
  assert.doesNotMatch(msg, /<h1>/);
});
