import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSupabaseOrderInsertPayload,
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

test('normalizeAdminOrderStatus maps all 5 schema statuses cleanly', () => {
  assert.equal(normalizeAdminOrderStatus('aguardando_pagamento'), 'aguardando_pagamento');
  assert.equal(normalizeAdminOrderStatus('gerando_sprites'), 'gerando_sprites');
  assert.equal(normalizeAdminOrderStatus('pronto'), 'pronto');
  assert.equal(normalizeAdminOrderStatus('enviado'), 'enviado');
  assert.equal(normalizeAdminOrderStatus('cancelado'), 'cancelado');
  assert.equal(normalizeAdminOrderStatus('cancelled'), 'cancelado');
});

test('buildSupabaseOrderInsertPayload fills exact columns and nulls second_pet for 1_pet', () => {
  const payload1 = buildSupabaseOrderInsertPayload({
    customerName: 'Maria Silva',
    customerEmail: 'maria@example.com',
    customerWhatsapp: '11999998888',
    packageType: 'individual',
    totalPrice: 39.9,
    pets: [
      {
        name: 'Mostarda',
        animalType: 'gato',
        size: 'pequeno',
        accessories: ['coleira'],
        personality: 'carinhoso',
        customDescription: 'Mancha laranja na orelha',
        photoCount: 2,
      },
    ],
    photoPaths: ['uuid-1/1700000000-0.jpg', 'uuid-1/1700000001-1.jpg'],
  });

  assert.equal(payload1.plan_type, '1_pet');
  assert.equal(payload1.status, 'aguardando_pagamento');
  assert.equal(payload1.customer_whatsapp, '11999998888');
  assert.equal(payload1.pet_size, 'pequeno');
  assert.equal(payload1.second_pet_name, null);
  assert.equal(payload1.second_pet_species, null);
  assert.equal(payload1.second_pet_personality, null);
  assert.equal(payload1.second_pet_notes, null);
  assert.deepEqual(payload1.photo_paths, ['uuid-1/1700000000-0.jpg', 'uuid-1/1700000001-1.jpg']);

  const payload2 = buildSupabaseOrderInsertPayload({
    customerName: 'João Lima',
    customerEmail: 'joao@example.com',
    customerWhatsapp: '11988887777',
    packageType: 'duo',
    totalPrice: 64.9,
    pets: [
      {
        name: 'Mostarda',
        animalType: 'gato',
        size: 'medio',
        accessories: [],
        personality: 'carinhoso',
        customDescription: '',
        photoCount: 1,
      },
      {
        name: 'Bento',
        animalType: 'cachorro',
        size: 'grande',
        accessories: ['bandana'],
        personality: 'eletrico',
        customDescription: 'Muito agitado',
        photoCount: 1,
      },
    ],
    photoPaths: ['uuid-2/1-0.jpg', 'uuid-2/2-1.jpg'],
  });

  assert.equal(payload2.plan_type, '2_pets');
  assert.equal(payload2.second_pet_name, 'Bento');
  assert.equal(payload2.second_pet_species, 'cachorro');
  assert.equal(payload2.second_pet_personality, 'eletrico');
  assert.match(payload2.second_pet_notes || '', /bandana/);
});

test('computeHiddenAdminMetrics excludes cancelado from totalRevenue and monthlyRevenue', () => {
  const ref = new Date('2026-12-15T12:00:00.000Z');
  const orders = [
    normalizeSupabaseOrderRow({
      id: '1',
      customer_name: 'Ana',
      customer_email: 'ana@example.com',
      customer_whatsapp: '11911112222',
      plan_type: '1_pet',
      total_price: 39.9,
      pet_name: 'Mostarda',
      pet_species: 'gato',
      pet_size: 'medio',
      pet_personality: 'carinhoso',
      photo_paths: ['a/1.jpg'],
      status: 'aguardando_pagamento',
      admin_notes: '',
      created_at: '2026-12-03T10:00:00.000Z',
    }),
    normalizeSupabaseOrderRow({
      id: '2',
      customer_name: 'Bruno',
      customer_email: 'bruno@example.com',
      customer_whatsapp: '11922223333',
      plan_type: '2_pets',
      total_price: 64.9,
      pet_name: 'Mel',
      pet_species: 'cachorro',
      pet_size: 'grande',
      pet_personality: 'eletrico',
      second_pet_name: 'Pipoca',
      second_pet_species: 'gato',
      second_pet_personality: 'dorminhoco',
      photo_paths: ['b/1.jpg', '../evil.jpg'],
      status: 'gerando_sprites',
      admin_notes: 'Prioridade',
      created_at: '2026-11-20T10:00:00.000Z',
    }),
    normalizeSupabaseOrderRow({
      id: '3',
      customer_name: 'Carla',
      customer_email: 'carla@example.com',
      customer_whatsapp: '11933334444',
      plan_type: '1_pet',
      total_price: 50,
      pet_name: 'Bento',
      pet_species: 'gato',
      pet_size: 'pequeno',
      pet_personality: 'dorminhoco',
      photo_paths: [],
      status: 'cancelado',
      admin_notes: 'Desistência',
      created_at: '2026-12-10T10:00:00.000Z',
    }),
  ];

  // Traversal path must be stripped out
  assert.deepEqual(orders[1].photoPaths, ['b/1.jpg']);

  const metrics = computeHiddenAdminMetrics(orders, ref);
  assert.equal(metrics.totalOrders, 3);
  assert.equal(metrics.pendingOrders, 2);
  assert.equal(metrics.totalRevenue, 104.8);
  assert.equal(metrics.monthlyRevenue, 39.9);
});

test('isSafeImageUrl allows signed https URLs and rejects XSS payloads', () => {
  assert.equal(isSafeImageUrl('https://xyz.supabase.co/storage/v1/object/sign/pet-photos/a.jpg?token=abc'), true);
  assert.equal(isSafeImageUrl('javascript:alert(1)'), false);
  assert.equal(isSafeImageUrl('data:text/html;base64,PHNjcmlwdD4='), false);
});

test('createRapidClickDetector triggers only on 5 rapid clicks', () => {
  const click = createRapidClickDetector(5, 2500);
  assert.equal(click(1000), false);
  assert.equal(click(1200), false);
  assert.equal(click(1400), false);
  assert.equal(click(1600), false);
  assert.equal(click(1800), true);
  assert.equal(click(1900), false);
});

test('sanitizeDownloadFilename handles signed URL query strings safely', () => {
  assert.equal(
    sanitizeDownloadFilename('Mostarda / #1!', 0, 'https://x.supabase.co/pet-photos/abc/123-0.jpg?token=123'),
    'Mostarda-1-foto-1.jpg'
  );
});
