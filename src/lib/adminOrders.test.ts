import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeHiddenAdminMetrics,
  createRapidClickDetector,
  isSafeImageUrl,
  isSecretAdminRoute,
  normalizeAdminOrderStatus,
  normalizeSupabaseOrderRow,
  sanitizeDownloadFilename,
} from './adminOrders';

test('isSecretAdminRoute matches /mostardafofinho pathname and #/mostardafofinho hash only', () => {
  assert.equal(isSecretAdminRoute('/mostardafofinho', ''), true);
  assert.equal(isSecretAdminRoute('/mostardafofinho/', ''), true);
  assert.equal(isSecretAdminRoute('/', '#/mostardafofinho'), true);
  assert.equal(isSecretAdminRoute('/', '#/mostardafofinho/'), true);
  assert.equal(isSecretAdminRoute('/', ''), false);
  assert.equal(isSecretAdminRoute('/admin', ''), false);
  assert.equal(isSecretAdminRoute('/mostardafofinho/extra', ''), false);
});

test('normalizeAdminOrderStatus maps Portuguese and legacy statuses cleanly', () => {
  assert.equal(normalizeAdminOrderStatus('Aguardando pagamento'), 'aguardando_pagamento');
  assert.equal(normalizeAdminOrderStatus('queued'), 'aguardando_pagamento');
  assert.equal(normalizeAdminOrderStatus('Gerando sprites'), 'gerando_sprites');
  assert.equal(normalizeAdminOrderStatus('generating'), 'gerando_sprites');
  assert.equal(normalizeAdminOrderStatus('Pronto'), 'pronto');
  assert.equal(normalizeAdminOrderStatus('ready'), 'pronto');
  assert.equal(normalizeAdminOrderStatus('Enviado'), 'enviado');
  assert.equal(normalizeAdminOrderStatus('sent'), 'enviado');
});

test('isSafeImageUrl allows safe image schemes and rejects XSS payloads', () => {
  assert.equal(isSafeImageUrl('https://cdn.example.com/pet.png'), true);
  assert.equal(isSafeImageUrl('data:image/jpeg;base64,/9j/4AAQSkZJRg=='), true);
  assert.equal(isSafeImageUrl('blob:https://example.com/abc-123'), true);
  assert.equal(isSafeImageUrl('javascript:alert(1)'), false);
  assert.equal(isSafeImageUrl('data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg=='), false);
  assert.equal(isSafeImageUrl(''), false);
});

test('computeHiddenAdminMetrics calculates total, pending, and current-month revenue', () => {
  const ref = new Date('2026-12-15T12:00:00.000Z');
  const orders = [
    normalizeSupabaseOrderRow({
      id: '1',
      customer_name: 'Ana',
      pet_name: 'Mostarda',
      species: 'Gato',
      personality: 'Carinhoso',
      status: 'aguardando_pagamento',
      total_amount: 39.9,
      created_at: '2026-12-03T10:00:00.000Z',
    }),
    normalizeSupabaseOrderRow({
      id: '2',
      customer_name: 'Bruno',
      pet_name: 'Mel',
      species: 'Cachorro',
      personality: 'Elétrico',
      status: 'gerando_sprites',
      total_amount: 64.9,
      created_at: '2026-12-10T10:00:00.000Z',
    }),
    normalizeSupabaseOrderRow({
      id: '3',
      customer_name: 'Carla',
      pet_name: 'Bento',
      species: 'Gato',
      personality: 'Dorminhoco',
      status: 'enviado',
      total_amount: 39.9,
      created_at: '2026-11-28T10:00:00.000Z', // previous month
    }),
  ];

  const metrics = computeHiddenAdminMetrics(orders, ref);
  assert.equal(metrics.totalOrders, 3);
  assert.equal(metrics.pendingOrders, 2);
  assert.equal(metrics.monthlyRevenue, 104.8);
});

test('createRapidClickDetector triggers only on 5 clicks within the time window', () => {
  const click = createRapidClickDetector(5, 2500);
  assert.equal(click(1000), false);
  assert.equal(click(1300), false);
  assert.equal(click(1600), false);
  assert.equal(click(1900), false);
  assert.equal(click(2200), true);
  // Resets after trigger
  assert.equal(click(2300), false);

  // Slow clicks outside window should not trigger
  const slow = createRapidClickDetector(5, 1000);
  assert.equal(slow(0), false);
  assert.equal(slow(400), false);
  assert.equal(slow(800), false);
  assert.equal(slow(2500), false);
  assert.equal(slow(2900), false);
});

test('sanitizeDownloadFilename strips unsafe characters and picks extension', () => {
  assert.equal(
    sanitizeDownloadFilename('Mostarda / #1!', 0, 'data:image/png;base64,AAA'),
    'Mostarda-1-foto-1.png'
  );
  assert.equal(
    sanitizeDownloadFilename('Bento', 1, 'https://example.com/pic.webp'),
    'Bento-foto-2.webp'
  );
});
