import type {
  CatalogItem,
  PetConfigInput,
  StoreAccessoryConfigItem,
  StoreAddonConfigItem,
  ToyCatalogItem,
} from '../types';
import { roundCurrency } from './pricing';

export const DEFAULT_ADDONS_CONFIG: StoreAddonConfigItem[] = [
  {
    id: 'ball',
    name: 'Bolinha de Lã / Tênis',
    description: 'Física de arremesso, gravidade e quique nas bordas da tela (ball1–4).',
    price: 0,
    active: true,
    included: true,
  },
  {
    id: 'mouse',
    name: 'Ratinho de Corda',
    description: 'Corre, foge e dribla nos cantos da barra de tarefas (mouse1–2).',
    price: 9.9,
    active: true,
  },
  {
    id: 'butterfly',
    name: 'Borboleta Azul',
    description: 'Voa em trajetória senoidal fazendo seu pet saltar para caçar (butterfly1–2).',
    price: 9.9,
    active: true,
  },
  {
    id: 'bundle',
    name: 'Pacote Completo de Brincadeiras',
    description: 'Desbloqueia todos os brinquedos interativos + modo caça automático.',
    price: 14.9,
    active: true,
    isBundle: true,
  },
];

export const DEFAULT_ACCESSORIES_CONFIG: StoreAccessoryConfigItem[] = [
  { id: 'nenhum', name: 'Nenhum', price: 0, active: true, isNone: true },
  { id: 'coleira', name: 'Coleira colorida', price: 0, active: true },
  { id: 'lacinho', name: 'Lacinho', price: 0, active: true },
  { id: 'bandana', name: 'Bandana', price: 0, active: true },
  { id: 'oculos', name: 'Óculos', price: 0, active: true },
  { id: 'chapeu', name: 'Chapéu', price: 0, active: true },
];

function clampPrice(value: unknown, fallback = 0): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return roundCurrency(fallback);
  return roundCurrency(Math.min(100000, n));
}

function sanitizeText(value: unknown, maxLen: number, fallback = ''): string {
  if (typeof value !== 'string') return fallback;
  return value.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export function normalizeAddonId(raw: unknown): string {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_-]+/g, '_');

  if (cleaned === 'ball' || cleaned === 'bolinha' || cleaned === 'bolinha_de_la') return 'ball';
  if (cleaned === 'mouse' || cleaned === 'ratinho' || cleaned === 'ratinho_de_corda') return 'mouse';
  if (cleaned === 'butterfly' || cleaned === 'borboleta' || cleaned === 'borboleta_azul') {
    return 'butterfly';
  }
  if (
    cleaned === 'bundle' ||
    cleaned === 'pacote_completo' ||
    cleaned === 'combo' ||
    cleaned === 'pacote_completo_de_brincadeiras'
  ) {
    return 'bundle';
  }
  return cleaned;
}

export function normalizeAccessoryId(raw: unknown): string {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');

  if (!cleaned || cleaned === 'nenhum' || cleaned === 'none' || cleaned === 'sem_acessorio') {
    return 'nenhum';
  }
  if (cleaned === 'coleira' || cleaned === 'coleira_colorida') return 'coleira';
  if (cleaned === 'lacinho' || cleaned === 'laco') return 'lacinho';
  if (cleaned === 'bandana') return 'bandana';
  if (cleaned === 'oculos') return 'oculos';
  if (cleaned === 'chapeu') return 'chapeu';
  return cleaned.slice(0, 48);
}

export function normalizeAddonsConfig(raw: unknown): StoreAddonConfigItem[] {
  const defaultsById = new Map(DEFAULT_ADDONS_CONFIG.map((item) => [item.id, item]));
  if (!Array.isArray(raw) || raw.length === 0) {
    return DEFAULT_ADDONS_CONFIG.map((item) => ({ ...item }));
  }

  const seen = new Set<string>();
  const normalized: StoreAddonConfigItem[] = [];

  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const id = normalizeAddonId(obj.id ?? obj.key);
    if (!id || seen.has(id)) continue;
    seen.add(id);

    const def = defaultsById.get(id);
    const isIncluded = id === 'ball' || obj.included === true || obj.includedByDefault === true;
    const isBundle = id === 'bundle' || obj.isBundle === true || obj.is_bundle === true;

    normalized.push({
      id,
      name: sanitizeText(obj.name ?? obj.label, 80, def?.name || id),
      description: sanitizeText(obj.description, 240, def?.description || ''),
      price: isIncluded ? 0 : clampPrice(obj.price, def?.price ?? 0),
      active: isIncluded ? true : obj.active !== false && obj.enabled !== false,
      ...(isIncluded ? { included: true } : {}),
      ...(isBundle ? { isBundle: true } : {}),
    });
  }

  for (const def of DEFAULT_ADDONS_CONFIG) {
    if (!seen.has(def.id)) {
      normalized.push({ ...def });
    }
  }

  return normalized;
}

export function normalizeAccessoriesConfig(raw: unknown): StoreAccessoryConfigItem[] {
  const defaultsById = new Map(DEFAULT_ACCESSORIES_CONFIG.map((item) => [item.id, item]));
  if (!Array.isArray(raw) || raw.length === 0) {
    return DEFAULT_ACCESSORIES_CONFIG.map((item) => ({ ...item }));
  }

  const seen = new Set<string>();
  const normalized: StoreAccessoryConfigItem[] = [];

  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const rawName = sanitizeText(obj.name ?? obj.label, 60, '');
    const id = normalizeAccessoryId(obj.id ?? rawName);
    if (!id || seen.has(id)) continue;
    seen.add(id);

    const def = defaultsById.get(id);
    const isNone = id === 'nenhum' || obj.isNone === true || obj.is_none === true;

    normalized.push({
      id,
      name: isNone ? 'Nenhum' : rawName || def?.name || id,
      price: isNone ? 0 : clampPrice(obj.price, def?.price ?? 0),
      active: isNone ? true : obj.active !== false && obj.enabled !== false,
      ...(isNone ? { isNone: true } : {}),
    });
  }

  if (!seen.has('nenhum')) {
    normalized.unshift({ id: 'nenhum', name: 'Nenhum', price: 0, active: true, isNone: true });
  } else {
    const noneIdx = normalized.findIndex((item) => item.id === 'nenhum');
    if (noneIdx > 0) {
      const [noneItem] = normalized.splice(noneIdx, 1);
      normalized.unshift(noneItem);
    }
  }

  return normalized;
}

export function addonsConfigToToyCatalog(addons: StoreAddonConfigItem[]): ToyCatalogItem[] {
  return normalizeAddonsConfig(addons).map((item) => ({
    id: item.id,
    label: item.name,
    description: item.description,
    price: item.included ? 0 : roundCurrency(item.price),
    includedByDefault: Boolean(item.included || item.id === 'ball'),
    isBundle: Boolean(item.isBundle || item.id === 'bundle'),
    enabled: Boolean(item.active),
  }));
}

export function toyCatalogToAddonsConfig(toys: ToyCatalogItem[]): StoreAddonConfigItem[] {
  return normalizeAddonsConfig(
    toys.map((t) => ({
      id: t.id,
      name: t.label,
      description: t.description || '',
      price: t.price,
      active: t.enabled,
      included: t.includedByDefault,
      isBundle: t.isBundle,
    }))
  );
}

export function accessoriesConfigToCatalog(accessories: StoreAccessoryConfigItem[]): CatalogItem[] {
  return normalizeAccessoriesConfig(accessories).map((item) => ({
    id: item.id,
    label: item.name,
    price: item.isNone ? 0 : roundCurrency(item.price),
    isNone: Boolean(item.isNone || item.id === 'nenhum'),
    enabled: Boolean(item.active),
  }));
}

export function catalogToAccessoriesConfig(items: CatalogItem[]): StoreAccessoryConfigItem[] {
  return normalizeAccessoriesConfig(
    items.map((item) => ({
      id: item.id,
      name: item.label,
      price: item.price ?? 0,
      active: item.enabled,
      isNone: item.isNone || item.id === 'nenhum',
    }))
  );
}

export interface ClientResolvedAddons {
  selectedAddons: string[];
  addonsTotal: number;
  bundleApplied: boolean;
  bundleSavings: number;
}

export function resolveClientAddonsPricing(
  rawSelected: string[],
  toys: ToyCatalogItem[]
): ClientResolvedAddons {
  const config = toyCatalogToAddonsConfig(toys);
  const byId = new Map(config.map((item) => [item.id, item]));
  const activeRequested = new Set<string>(['ball']);

  for (const rawId of rawSelected) {
    const id = normalizeAddonId(rawId);
    const item = byId.get(id);
    if (item && item.active) {
      activeRequested.add(item.id);
    }
  }

  const bundleItem = config.find((item) => (item.isBundle || item.id === 'bundle') && item.active);
  const mouseItem = byId.get('mouse');
  const butterflyItem = byId.get('butterfly');

  let bundleApplied = Boolean(bundleItem && activeRequested.has(bundleItem.id));
  let bundleSavings = 0;

  if (
    !bundleApplied &&
    bundleItem &&
    mouseItem?.active &&
    butterflyItem?.active &&
    activeRequested.has('mouse') &&
    activeRequested.has('butterfly')
  ) {
    const individualSum = roundCurrency(mouseItem.price + butterflyItem.price);
    if (individualSum > bundleItem.price) {
      bundleApplied = true;
      bundleSavings = roundCurrency(individualSum - bundleItem.price);
      activeRequested.add(bundleItem.id);
    }
  }

  const canonical: string[] = ['ball'];
  let addonsTotal = 0;

  if (bundleApplied && bundleItem) {
    if (mouseItem?.active) canonical.push('mouse');
    if (butterflyItem?.active) canonical.push('butterfly');
    canonical.push(bundleItem.id);
    addonsTotal = roundCurrency(bundleItem.price);

    if (mouseItem?.active && butterflyItem?.active) {
      const individualSum = roundCurrency(mouseItem.price + butterflyItem.price);
      if (individualSum > bundleItem.price) {
        bundleSavings = roundCurrency(individualSum - bundleItem.price);
      }
    }

    for (const id of activeRequested) {
      if (id === 'ball' || id === 'mouse' || id === 'butterfly' || id === bundleItem.id) continue;
      const item = byId.get(id);
      if (item && item.active && !item.included) {
        canonical.push(item.id);
        addonsTotal = roundCurrency(addonsTotal + item.price);
      }
    }
  } else {
    for (const item of config) {
      if (item.id === 'ball' || item.included) continue;
      if (activeRequested.has(item.id) && item.active) {
        canonical.push(item.id);
        addonsTotal = roundCurrency(addonsTotal + item.price);
      }
    }
  }

  return {
    selectedAddons: Array.from(new Set(canonical)),
    addonsTotal: roundCurrency(Math.max(0, addonsTotal)),
    bundleApplied,
    bundleSavings,
  };
}

export function resolveClientAccessoriesPricing(
  pets: Array<Pick<PetConfigInput, 'accessories'>>,
  catalog: CatalogItem[]
): { selectedAccessory: string; selectedAccessoryNames: string[]; accessoryPrice: number } {
  const config = catalogToAccessoriesConfig(catalog);
  const chosenNames: string[] = [];
  let accessoryPrice = 0;

  for (const pet of pets) {
    const petSeen = new Set<string>();
    for (const rawToken of pet.accessories || []) {
      const norm = normalizeAccessoryId(rawToken);
      const matched =
        config.find((item) => item.id === norm && item.active) ||
        config.find(
          (item) => item.active && item.name.trim().toLowerCase() === rawToken.trim().toLowerCase()
        );
      if (!matched || matched.isNone || matched.id === 'nenhum') continue;
      if (petSeen.has(matched.id)) continue;
      petSeen.add(matched.id);
      chosenNames.push(matched.name);
      accessoryPrice = roundCurrency(accessoryPrice + matched.price);
    }
  }

  const uniqueNames = Array.from(new Set(chosenNames));
  return {
    selectedAccessory: uniqueNames.length > 0 ? uniqueNames.join(', ') : 'Nenhum',
    selectedAccessoryNames: uniqueNames,
    accessoryPrice: roundCurrency(Math.max(0, accessoryPrice)),
  };
}
