import type { AnimalTypeId, PetPalette } from './types.js';

export const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

export const DEFAULT_PALETTES: Record<AnimalTypeId, PetPalette> = {
  gato: {
    primary: '#E08A3C',
    secondary: '#B55B1E',
    accent: '#F7C98B',
    belly: '#FFF6EA',
    outline: '#1E1B18',
    eyes: '#2E7D32',
    nose: '#E88B97',
    collar: '#DC2626',
    pattern: 'tabby',
  },
  cachorro: {
    primary: '#D48A45',
    secondary: '#9E5924',
    accent: '#F5D3A6',
    belly: '#FFFFFF',
    outline: '#1E1B18',
    eyes: '#2B1F16',
    nose: '#231F20',
    collar: '#2563EB',
    pattern: 'tuxedo',
  },
  coelho: {
    primary: '#EDE9E2',
    secondary: '#C9C1B6',
    accent: '#F3B8C4',
    belly: '#FFFFFF',
    outline: '#22201E',
    eyes: '#332A24',
    nose: '#EA8C9E',
    collar: '#16A34A',
    pattern: 'spotted',
  },
  passaro: {
    primary: '#2F9FD6',
    secondary: '#1B6FA0',
    accent: '#F7C948',
    belly: '#E6F5FC',
    outline: '#16202A',
    eyes: '#111318',
    nose: '#F59E0B',
    collar: '#F59E0B',
    pattern: 'solid',
  },
  hamster: {
    primary: '#D8A366',
    secondary: '#A6723B',
    accent: '#F4DFC2',
    belly: '#FFF9F0',
    outline: '#231C16',
    eyes: '#1B1815',
    nose: '#EB96A4',
    collar: '#DC2626',
    pattern: 'spotted',
  },
  outro: {
    primary: '#4B5563',
    secondary: '#2D3540',
    accent: '#D1D5DB',
    belly: '#F9FAFB',
    outline: '#111318',
    eyes: '#D97706',
    nose: '#E88B97',
    collar: '#2563EB',
    pattern: 'tuxedo',
  },
};

export const SECONDARY_DUO_PALETTE: PetPalette = {
  primary: '#262930',
  secondary: '#171A20',
  accent: '#525866',
  belly: '#F9FAFB',
  outline: '#0F1115',
  eyes: '#EAB308',
  nose: '#F09AA7',
  collar: '#2563EB',
  pattern: 'tuxedo',
};

const VALID_PATTERNS = new Set(['solid', 'tabby', 'spotted', 'tuxedo', 'calico']);

export function sanitizePalette(
  candidate: Partial<PetPalette> | undefined,
  fallback: PetPalette
): PetPalette {
  return {
    primary:
      candidate?.primary && HEX_COLOR_RE.test(candidate.primary)
        ? candidate.primary
        : fallback.primary,
    secondary:
      candidate?.secondary && HEX_COLOR_RE.test(candidate.secondary)
        ? candidate.secondary
        : fallback.secondary,
    accent:
      candidate?.accent && HEX_COLOR_RE.test(candidate.accent)
        ? candidate.accent
        : fallback.accent,
    belly:
      candidate?.belly && HEX_COLOR_RE.test(candidate.belly)
        ? candidate.belly
        : fallback.belly,
    outline:
      candidate?.outline && HEX_COLOR_RE.test(candidate.outline)
        ? candidate.outline
        : fallback.outline,
    eyes:
      candidate?.eyes && HEX_COLOR_RE.test(candidate.eyes) ? candidate.eyes : fallback.eyes,
    nose:
      candidate?.nose && HEX_COLOR_RE.test(candidate.nose) ? candidate.nose : fallback.nose,
    collar:
      candidate?.collar && HEX_COLOR_RE.test(candidate.collar)
        ? candidate.collar
        : fallback.collar,
    pattern:
      candidate?.pattern && VALID_PATTERNS.has(candidate.pattern)
        ? (candidate.pattern as PetPalette['pattern'])
        : fallback.pattern,
  };
}

export function parseRequestBody(body: unknown): Record<string, unknown> {
  if (!body) return {};
  if (typeof body === 'string') {
    try {
      return JSON.parse(body) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  if (Buffer.isBuffer(body)) {
    try {
      return JSON.parse(body.toString('utf8')) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  if (typeof body === 'object') {
    return body as Record<string, unknown>;
  }
  return {};
}
