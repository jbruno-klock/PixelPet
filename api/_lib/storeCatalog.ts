import type { BackendPetInput } from './types.js';

export interface StoreAddonConfigItem {
  id: string;
  name: string;
  description: string;
  price: number;
  active: boolean;
  included?: boolean;
  isBundle?: boolean;
}

export interface StoreAccessoryConfigItem {
  id: string;
  name: string;
  price: number;
  active: boolean;
  isNone?: boolean;
}

export interface AddonUnlockFlags {
  ball: boolean;
  mouse: boolean;
  butterfly: boolean;
  autoHunt: boolean;
}

export interface ResolvedAddonsPricing {
  selectedAddons: string[];
  addonsTotal: number;
  bundleApplied: boolean;
  bundleSavings: number;
  unlocks: AddonUnlockFlags;
}

export interface ResolvedAccessoryPricing {
  selectedAccessory: string;
  selectedAccessoryNames: string[];
  accessoryPrice: number;
}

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

export function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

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

export function resolveAddonUnlockFlags(rawSelectedAddons: unknown): AddonUnlockFlags {
  const list = Array.isArray(rawSelectedAddons)
    ? rawSelectedAddons.map((item) => normalizeAddonId(item)).filter(Boolean)
    : [];
  const set = new Set(list);
  const hasBundle = set.has('bundle');
  return {
    ball: true,
    mouse: hasBundle || set.has('mouse'),
    butterfly: hasBundle || set.has('butterfly'),
    autoHunt: hasBundle,
  };
}

export function resolveSelectedAddonsAndPrice(
  rawSelectedAddons: unknown,
  rawAddonsConfig?: unknown
): ResolvedAddonsPricing {
  const config = normalizeAddonsConfig(rawAddonsConfig);
  const byId = new Map(config.map((item) => [item.id, item]));

  const requested = Array.isArray(rawSelectedAddons)
    ? rawSelectedAddons.map((item) => normalizeAddonId(item)).filter(Boolean)
    : [];

  const activeRequested = new Set<string>(['ball']);
  for (const id of requested) {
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

  let addonsTotal = 0;
  const canonicalSelected: string[] = ['ball'];

  if (bundleApplied && bundleItem) {
    if (mouseItem?.active) canonicalSelected.push('mouse');
    if (butterflyItem?.active) canonicalSelected.push('butterfly');
    canonicalSelected.push(bundleItem.id);
    addonsTotal = roundCurrency(bundleItem.price);

    if (mouseItem?.active && butterflyItem?.active) {
      const individualSum = roundCurrency(mouseItem.price + butterflyItem.price);
      if (individualSum > bundleItem.price) {
        bundleSavings = roundCurrency(individualSum - bundleItem.price);
      }
    }

    // Any extra custom paid addon beyond ball/mouse/butterfly/bundle
    for (const id of activeRequested) {
      if (id === 'ball' || id === 'mouse' || id === 'butterfly' || id === bundleItem.id) continue;
      const item = byId.get(id);
      if (item && item.active && !item.included) {
        canonicalSelected.push(item.id);
        addonsTotal = roundCurrency(addonsTotal + item.price);
      }
    }
  } else {
    for (const item of config) {
      if (item.id === 'ball' || item.included) continue;
      if (activeRequested.has(item.id) && item.active) {
        canonicalSelected.push(item.id);
        addonsTotal = roundCurrency(addonsTotal + item.price);
      }
    }
  }

  const uniqueSelected = Array.from(new Set(canonicalSelected));
  return {
    selectedAddons: uniqueSelected,
    addonsTotal: roundCurrency(Math.max(0, addonsTotal)),
    bundleApplied,
    bundleSavings,
    unlocks: resolveAddonUnlockFlags(uniqueSelected),
  };
}

function matchAccessoryInConfig(
  rawToken: string,
  config: StoreAccessoryConfigItem[]
): StoreAccessoryConfigItem | null {
  const token = sanitizeText(rawToken, 80, '');
  if (!token) return null;
  const normId = normalizeAccessoryId(token);
  const byId = config.find((item) => item.id === normId && item.active);
  if (byId) return byId;
  const lower = token.toLowerCase();
  const byName = config.find(
    (item) => item.active && item.name.trim().toLowerCase() === lower
  );
  return byName || null;
}

export function resolveSelectedAccessoryAndPrice(params: {
  rawSelectedAccessory?: unknown;
  pets?: Array<Pick<BackendPetInput, 'accessories'> & { selectedAccessory?: string }>;
  rawAccessoriesConfig?: unknown;
}): ResolvedAccessoryPricing {
  const config = normalizeAccessoriesConfig(params.rawAccessoriesConfig);
  const chosenItems: StoreAccessoryConfigItem[] = [];
  let accessoryPrice = 0;

  const pets = Array.isArray(params.pets) ? params.pets : [];
  if (pets.length > 0) {
    for (const pet of pets) {
      const petTokens: string[] = [];
      if (typeof pet.selectedAccessory === 'string' && pet.selectedAccessory.trim()) {
        petTokens.push(pet.selectedAccessory);
      }
      if (Array.isArray(pet.accessories)) {
        for (const a of pet.accessories) {
          if (typeof a === 'string' && a.trim()) petTokens.push(a);
        }
      }
      const petMatchedIds = new Set<string>();
      for (const token of petTokens) {
        const matched = matchAccessoryInConfig(token, config);
        if (!matched || matched.isNone || matched.id === 'nenhum') continue;
        if (petMatchedIds.has(matched.id)) continue;
        petMatchedIds.add(matched.id);
        chosenItems.push(matched);
        accessoryPrice = roundCurrency(accessoryPrice + matched.price);
      }
    }
  }

  // Fallback to top-level rawSelectedAccessory when pets had no matched accessories
  if (chosenItems.length === 0 && params.rawSelectedAccessory) {
    const rawList = Array.isArray(params.rawSelectedAccessory)
      ? params.rawSelectedAccessory
      : String(params.rawSelectedAccessory)
          .split(/[,+]/)
          .map((s) => s.trim())
          .filter(Boolean);

    const seen = new Set<string>();
    for (const entry of rawList) {
      const matched = matchAccessoryInConfig(String(entry), config);
      if (!matched || matched.isNone || matched.id === 'nenhum') continue;
      if (seen.has(matched.id)) continue;
      seen.add(matched.id);
      chosenItems.push(matched);
      accessoryPrice = roundCurrency(accessoryPrice + matched.price);
    }
  }

  const uniqueNames = Array.from(new Set(chosenItems.map((item) => item.name)));
  return {
    selectedAccessory: uniqueNames.length > 0 ? uniqueNames.join(', ') : 'Nenhum',
    selectedAccessoryNames: uniqueNames,
    accessoryPrice: roundCurrency(Math.max(0, accessoryPrice)),
  };
}

export function resolvePetSelectedAccessoryNames(
  accessories?: string[],
  selectedAccessory?: string
): string[] {
  const names: string[] = [];
  const seen = new Set<string>();

  const pushToken = (raw: string) => {
    const cleaned = sanitizeText(raw, 60, '');
    if (!cleaned) return;
    const norm = normalizeAccessoryId(cleaned);
    if (norm === 'nenhum') return;
    const def = DEFAULT_ACCESSORIES_CONFIG.find((item) => item.id === norm);
    const label = def ? def.name : cleaned;
    const key = label.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      names.push(label);
    }
  };

  if (Array.isArray(accessories)) {
    for (const item of accessories) {
      if (typeof item === 'string') pushToken(item);
    }
  }
  if (names.length === 0 && typeof selectedAccessory === 'string' && selectedAccessory.trim()) {
    for (const part of selectedAccessory.split(/[,+]/)) {
      pushToken(part);
    }
  }

  return names;
}

export const STRICT_NO_ACCESSORIES_RULE =
  'NO ACCESSORIES ALLOWED: Do NOT draw any collar, bow, bandana, glasses, hat, scarf, or clothing on the pet, even if the reference photo shows one. Render pure natural fur/body only.';

export function buildStrictAccessoryPromptDirective(
  accessories?: string[],
  selectedAccessory?: string
): string {
  const chosen = resolvePetSelectedAccessoryNames(accessories, selectedAccessory);
  if (chosen.length === 0) {
    return STRICT_NO_ACCESSORIES_RULE;
  }

  const joined = chosen.join(', ');
  return `STRICT ACCESSORY LOCK: Draw EXCLUSIVELY the chosen accessory (${joined}) consistently on the pet across every single pose and sheet. Do NOT add any other unrequested collar, bow, bandana, glasses, hat, scarf, or extra clothing beyond "${joined}".`;
}
