import type { OrderApprovedPreviews, PackageType, PersonalityId, PetConfigInput } from '../types';

export const MAX_FREE_PREVIEWS_PER_VISITOR = 2;
export const PREVIEW_QUOTA_STORAGE_KEY = 'pixelpet_live_preview_quota_v1';
export const ORDER_PREVIEW_ANCHORS_STORAGE_KEY = 'pixelpet_order_preview_anchors_v1';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export interface PreviewQuotaState {
  sessionId: string;
  usedCount: number;
  remainingCount: number;
  maxAllowed: number;
}

interface StoredQuotaPayload {
  sessionId: string;
  usedCount: number;
  updatedAtIso?: string;
}

function getDefaultLocalStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function getDefaultSessionStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function generateVisitorSessionId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return `vis_${ts}_${rand}`;
}

export function readPreviewQuotaState(storage?: StorageLike | null): PreviewQuotaState {
  const store = storage === undefined ? getDefaultLocalStorage() : storage;
  let sessionId = '';
  let usedCount = 0;

  if (store) {
    try {
      const raw = store.getItem(PREVIEW_QUOTA_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StoredQuotaPayload>;
        if (typeof parsed.sessionId === 'string' && parsed.sessionId.trim().length >= 6) {
          sessionId = parsed.sessionId.trim().slice(0, 64);
        }
        if (typeof parsed.usedCount === 'number' && Number.isFinite(parsed.usedCount)) {
          usedCount = Math.max(0, Math.min(MAX_FREE_PREVIEWS_PER_VISITOR, Math.floor(parsed.usedCount)));
        }
      }
    } catch {
      // Ignore corrupted localStorage
    }
  }

  if (!sessionId) {
    sessionId = generateVisitorSessionId();
    if (store) {
      try {
        store.setItem(
          PREVIEW_QUOTA_STORAGE_KEY,
          JSON.stringify({
            sessionId,
            usedCount,
            updatedAtIso: new Date().toISOString(),
          } satisfies StoredQuotaPayload)
        );
      } catch {
        // Ignore storage write failure in private browsing
      }
    }
  }

  return {
    sessionId,
    usedCount,
    remainingCount: Math.max(0, MAX_FREE_PREVIEWS_PER_VISITOR - usedCount),
    maxAllowed: MAX_FREE_PREVIEWS_PER_VISITOR,
  };
}

export function canConsumeFreePreview(storage?: StorageLike | null): boolean {
  return readPreviewQuotaState(storage).remainingCount > 0;
}

export function recordFreePreviewGeneration(storage?: StorageLike | null): PreviewQuotaState {
  const store = storage === undefined ? getDefaultLocalStorage() : storage;
  const current = readPreviewQuotaState(store);
  const nextUsed = Math.min(MAX_FREE_PREVIEWS_PER_VISITOR, current.usedCount + 1);

  if (store) {
    try {
      store.setItem(
        PREVIEW_QUOTA_STORAGE_KEY,
        JSON.stringify({
          sessionId: current.sessionId,
          usedCount: nextUsed,
          updatedAtIso: new Date().toISOString(),
        } satisfies StoredQuotaPayload)
      );
    } catch {
      // Ignore storage write error
    }
  }

  return {
    sessionId: current.sessionId,
    usedCount: nextUsed,
    remainingCount: Math.max(0, MAX_FREE_PREVIEWS_PER_VISITOR - nextUsed),
    maxAllowed: MAX_FREE_PREVIEWS_PER_VISITOR,
  };
}

export interface PreviewSignaturePhoto {
  name: string;
  base64: string;
}

export function buildPreviewInputSignature(params: {
  photos: PreviewSignaturePhoto[];
  animalType: string;
  customAnimalLabel?: string;
  accessories: string[];
  customDescription?: string;
}): string {
  const photoSig = params.photos
    .slice(0, 3)
    .map((p) => {
      const len = p.base64.length;
      const head = p.base64.slice(0, 24);
      const tail = len > 24 ? p.base64.slice(-24) : '';
      return `${p.name}:${len}:${head}:${tail}`;
    })
    .join('|');

  const sortedAcc = [...params.accessories]
    .map((a) => a.trim().toLowerCase())
    .filter((a) => a && a !== 'nenhum')
    .sort()
    .join(',');

  return [
    photoSig,
    params.animalType.trim().toLowerCase(),
    (params.customAnimalLabel || '').trim().toLowerCase(),
    sortedAcc,
    (params.customDescription || '').trim().toLowerCase(),
  ].join('::');
}

const PERSONALITY_DISPLAY_MAP: Record<PersonalityId, string> = {
  carinhoso: 'carinhoso',
  brabo: 'brabo',
  eletrico: 'brincalhão',
  dorminhoco: 'dorminhoco',
  personalizado: 'personalizado',
};

export function formatPersonalityCaptionLabel(personality: PersonalityId): string {
  return PERSONALITY_DISPLAY_MAP[personality] || personality;
}

export function formatPreviewCaption(params: {
  packageType: PackageType;
  pet1: Pick<PetConfigInput, 'name' | 'personality'>;
  pet2?: Pick<PetConfigInput, 'name' | 'personality'>;
}): string {
  const name1 = params.pet1.name.trim() || 'Seu Pet';
  const p1 = formatPersonalityCaptionLabel(params.pet1.personality);

  if (params.packageType === 'duo' && params.pet2) {
    const name2 = params.pet2.name.trim() || 'Pet 2';
    const p2 = formatPersonalityCaptionLabel(params.pet2.personality);
    if (p1 === p2) {
      return `${name1} & ${name2} • ${p1}`;
    }
    return `${name1} (${p1}) & ${name2} (${p2})`;
  }

  return `${name1} • ${p1}`;
}

export function saveOrderPreviewAnchors(
  orderId: string,
  anchors: OrderApprovedPreviews | undefined,
  storage?: StorageLike | null
): void {
  if (!orderId || !anchors || (!anchors.pet1 && !anchors.pet2)) return;
  const store = storage === undefined ? getDefaultSessionStorage() : storage;
  if (!store) return;

  try {
    const existingRaw = store.getItem(ORDER_PREVIEW_ANCHORS_STORAGE_KEY);
    const map: Record<string, OrderApprovedPreviews> = existingRaw
      ? (JSON.parse(existingRaw) as Record<string, OrderApprovedPreviews>)
      : {};
    map[orderId] = anchors;
    // Keep only the 3 most recent orders in sessionStorage to avoid storage bloat
    const keys = Object.keys(map);
    if (keys.length > 3) {
      for (const oldKey of keys.slice(0, keys.length - 3)) {
        delete map[oldKey];
      }
    }
    store.setItem(ORDER_PREVIEW_ANCHORS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore sessionStorage quota limits
  }
}

export function loadOrderPreviewAnchors(
  orderId: string,
  storage?: StorageLike | null
): OrderApprovedPreviews | null {
  if (!orderId) return null;
  const store = storage === undefined ? getDefaultSessionStorage() : storage;
  if (!store) return null;

  try {
    const raw = store.getItem(ORDER_PREVIEW_ANCHORS_STORAGE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, OrderApprovedPreviews>;
    return map[orderId] || null;
  } catch {
    return null;
  }
}
