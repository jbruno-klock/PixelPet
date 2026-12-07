import type {
  HiddenAdminMetrics,
  HiddenAdminOrder,
  HiddenAdminOrderPhoto,
  HiddenAdminOrderStatus,
  Order,
  PackageType,
} from '../types';
import { roundCurrency } from './pricing';

export const SECRET_ADMIN_PATH = '/mostardafofinho';
export const SECRET_ADMIN_HASH = '#/mostardafofinho';

export const HIDDEN_ADMIN_STATUSES: Array<{
  value: HiddenAdminOrderStatus;
  label: string;
}> = [
  { value: 'aguardando_pagamento', label: 'Aguardando pagamento' },
  { value: 'gerando_sprites', label: 'Gerando sprites' },
  { value: 'pronto', label: 'Pronto' },
  { value: 'enviado', label: 'Enviado' },
];

export function isSecretAdminRoute(pathname: string, hash: string): boolean {
  const cleanPath = (pathname || '').trim().replace(/\/+$/, '').toLowerCase();
  const cleanHash = (hash || '').trim().replace(/\/+$/, '').toLowerCase();
  return cleanPath === SECRET_ADMIN_PATH || cleanHash === SECRET_ADMIN_HASH;
}

export function normalizeAdminOrderStatus(raw: unknown): HiddenAdminOrderStatus {
  const normalized = String(raw || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '_');

  switch (normalized) {
    case 'aguardando_pagamento':
    case 'pending':
    case 'awaiting_payment':
    case 'queued':
      return 'aguardando_pagamento';
    case 'gerando_sprites':
    case 'analyzing':
    case 'generating':
    case 'cleaning':
    case 'packaging':
    case 'processing':
      return 'gerando_sprites';
    case 'pronto':
    case 'ready':
    case 'done':
      return 'pronto';
    case 'enviado':
    case 'sent':
    case 'delivered':
    case 'shipped':
      return 'enviado';
    default:
      return 'aguardando_pagamento';
  }
}

export function getAdminStatusLabel(status: HiddenAdminOrderStatus): string {
  const found = HIDDEN_ADMIN_STATUSES.find((s) => s.value === status);
  return found ? found.label : 'Aguardando pagamento';
}

const SAFE_DATA_IMAGE_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i;

export function isSafeImageUrl(url: string): boolean {
  const trimmed = (url || '').trim();
  if (!trimmed) return false;
  if (SAFE_DATA_IMAGE_RE.test(trimmed)) return true;
  if (trimmed.startsWith('blob:')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function sanitizeDownloadFilename(
  petName: string,
  index: number,
  urlOrMime?: string
): string {
  const safeBase =
    (petName || 'pet')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'pet';

  let ext = 'jpg';
  const hint = (urlOrMime || '').toLowerCase();
  if (hint.includes('image/png') || hint.endsWith('.png')) ext = 'png';
  else if (hint.includes('image/webp') || hint.endsWith('.webp')) ext = 'webp';
  else if (hint.includes('image/gif') || hint.endsWith('.gif')) ext = 'gif';

  return `${safeBase}-foto-${index + 1}.${ext}`;
}

export function extractSafePhotos(raw: unknown): HiddenAdminOrderPhoto[] {
  if (!Array.isArray(raw)) return [];
  const result: HiddenAdminOrderPhoto[] = [];
  raw.forEach((entry, idx) => {
    if (typeof entry === 'string') {
      if (isSafeImageUrl(entry)) {
        result.push({ name: `foto-${idx + 1}`, url: entry });
      }
      return;
    }
    if (entry && typeof entry === 'object') {
      const rec = entry as Record<string, unknown>;
      const candidateUrl = String(rec.url || rec.dataUrl || rec.src || '').trim();
      if (isSafeImageUrl(candidateUrl)) {
        result.push({
          name: String(rec.name || `foto-${idx + 1}`).slice(0, 80),
          url: candidateUrl,
        });
      }
    }
  });
  return result;
}

export function normalizeSupabaseOrderRow(row: Record<string, unknown>): HiddenAdminOrder {
  const rawPets = Array.isArray(row.pets)
    ? (row.pets as Array<Record<string, unknown>>)
    : [];

  const petName =
    String(row.pet_name || row.petName || '').trim() ||
    rawPets
      .map((p) => String(p?.name || '').trim())
      .filter(Boolean)
      .join(' & ') ||
    'Pet sem nome';

  const species =
    String(row.species || row.especie || row.animal_type || '').trim() ||
    rawPets
      .map((p) => String(p?.customAnimalLabel || p?.animalType || '').trim())
      .filter(Boolean)
      .join(' / ') ||
    'Não informado';

  const personality =
    String(row.personality || row.personalidade || '').trim() ||
    rawPets
      .map((p) => String(p?.personality || '').trim())
      .filter(Boolean)
      .join(' / ') ||
    'Carinhoso';

  const packageRaw = String(row.package_type || row.packageType || '').toLowerCase();
  const packageType: PackageType =
    packageRaw === 'duo' || rawPets.length > 1 ? 'duo' : 'individual';

  const photos = extractSafePhotos(row.photos ?? row.photo_urls ?? row.photoUrls);

  const amount = Number(row.total_amount ?? row.totalAmount ?? row.amount ?? 0);
  const createdRaw = String(row.created_at || row.createdAtIso || row.createdAt || '');
  const createdDate = createdRaw ? new Date(createdRaw) : new Date();
  const createdAtIso = Number.isNaN(createdDate.getTime())
    ? new Date().toISOString()
    : createdDate.toISOString();

  return {
    id: String(row.id || `ord_${Date.now()}`),
    orderNumber: row.order_number
      ? String(row.order_number)
      : row.orderNumber
        ? String(row.orderNumber)
        : undefined,
    customerName: String(row.customer_name || row.customerName || 'Cliente').trim(),
    customerEmail: row.customer_email
      ? String(row.customer_email)
      : row.customerEmail
        ? String(row.customerEmail)
        : undefined,
    petName,
    species,
    personality,
    packageType,
    photos,
    status: normalizeAdminOrderStatus(row.status),
    totalAmount: Number.isFinite(amount) && amount >= 0 ? roundCurrency(amount) : 0,
    createdAtIso,
  };
}

export function mapLocalOrderToHiddenAdminOrder(order: Order): HiddenAdminOrder {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    customerName: order.customerName,
    customerEmail: order.customerEmail,
    petName: order.pets.map((p) => p.name).filter(Boolean).join(' & ') || 'Pet',
    species:
      order.pets
        .map((p) => p.customAnimalLabel || p.animalType)
        .filter(Boolean)
        .join(' / ') || 'gato',
    personality: order.pets.map((p) => p.personality).filter(Boolean).join(' / ') || 'carinhoso',
    packageType: order.packageType,
    photos: extractSafePhotos(order.photoUrls),
    status: normalizeAdminOrderStatus(
      order.paymentStatus === 'pending' ? 'aguardando_pagamento' : order.status
    ),
    totalAmount: roundCurrency(order.totalAmount || 0),
    createdAtIso: order.createdAtIso || new Date().toISOString(),
  };
}

export function computeHiddenAdminMetrics(
  orders: HiddenAdminOrder[],
  referenceDate: Date = new Date()
): HiddenAdminMetrics {
  const refYear = referenceDate.getFullYear();
  const refMonth = referenceDate.getMonth();

  let pendingOrders = 0;
  let monthlyRevenue = 0;

  for (const order of orders) {
    if (order.status === 'aguardando_pagamento' || order.status === 'gerando_sprites') {
      pendingOrders += 1;
    }

    const dt = new Date(order.createdAtIso);
    if (
      !Number.isNaN(dt.getTime()) &&
      dt.getFullYear() === refYear &&
      dt.getMonth() === refMonth
    ) {
      monthlyRevenue += Number(order.totalAmount) || 0;
    }
  }

  return {
    totalOrders: orders.length,
    pendingOrders,
    monthlyRevenue: roundCurrency(monthlyRevenue),
  };
}

export function createRapidClickDetector(requiredClicks = 5, windowMs = 2500) {
  let timestamps: number[] = [];

  return (nowMs: number = Date.now()): boolean => {
    timestamps = timestamps.filter((t) => nowMs - t <= windowMs);
    timestamps.push(nowMs);
    if (timestamps.length >= requiredClicks) {
      timestamps = [];
      return true;
    }
    return false;
  };
}
