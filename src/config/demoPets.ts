import type { AnimalTypeId, PersonalityId } from '../types';
import {
  getProceduralDemoSpriteDataUrl,
  type ProceduralDemoKind,
} from '../lib/demoPetProceduralArt';

/**
 * Manifesto centralizado dos pets demonstrativos da Página de Vendas
 * (Hero Simulator + Pet Flutuante + Vitrine 16-bit HD).
 *
 * COMO SUBSTITUIR OU ADICIONAR OS SPRITES FINAIS APROVADOS:
 * Coloque os PNGs transparentes 16-bit HD (ex.: ~268x198px ou 180x180px, alinhados
 * pela base para poses no chão) diretamente na pasta correspondente abaixo:
 *
 *   public/demo-pets/mostarda/   (Gato — quadruped)
 *   public/demo-pets/lily/       (Gata — quadruped)
 *   public/demo-pets/cao/        (Cão — quadruped)
 *   public/demo-pets/joaninha/   (Joaninha — flyer)
 *   public/demo-pets/abelha/     (Abelha — flyer)
 *   public/demo-pets/calopsita/  (Calopsita — flyer)
 *   public/demo-pets/coelho/     (Coelho — hopper)
 *   public/demo-pets/capivara/   (Capivara — quadruped)
 *
 * Detecção automática via `/demo-pets/manifest.json` (gerado ao vivo no dev e no build):
 * - Caminhada completa: walk1.png..walk4.png ou walk1.png..walk8.png
 * - Corrida / Voo:      run1.png..run4.png ou run1.png..run8.png
 * - Estados extras:     idle1..3.png, happy1..3.png, sleep1..2.png,
 *                       stretch1..2.png, screen_tap1..2.png
 *
 * Nunca mistura `idle1` dentro do ciclo de caminhada ou corrida.
 */

export type DemoPetId =
  | 'mostarda'
  | 'lily'
  | 'cao'
  | 'joaninha'
  | 'abelha'
  | 'calopsita'
  | 'coelho'
  | 'capivara'
  | 'gato'; // Legacy alias mapped to 'mostarda'

export type DemoPetCanonicalId = Exclude<DemoPetId, 'gato'>;

export type DemoPetPose =
  | 'idle1'
  | 'idle2'
  | 'idle3'
  | 'walk1'
  | 'walk2'
  | 'walk3'
  | 'walk4'
  | 'walk5'
  | 'walk6'
  | 'walk7'
  | 'walk8'
  | 'run1'
  | 'run2'
  | 'run3'
  | 'run4'
  | 'run5'
  | 'run6'
  | 'run7'
  | 'run8'
  | 'happy1'
  | 'happy2'
  | 'happy3'
  | 'sleep1'
  | 'sleep2'
  | 'stretch1'
  | 'stretch2'
  | 'screen_tap1'
  | 'screen_tap2';

export type DemoPetLocomotion = 'quadruped' | 'flyer' | 'hopper';

export type DemoToyKind = 'yarn' | 'tennis' | 'seeds' | 'yarn_mint' | 'tangerine' | 'flower';

export interface DemoPetFrameSet {
  walk: DemoPetPose[];
  run: DemoPetPose[];
  idle: DemoPetPose[];
  happy: DemoPetPose[];
  sleep: DemoPetPose[];
  stretch: DemoPetPose[];
  screenTap: DemoPetPose[];
  hasRealPngs: boolean;
  /** Map from pose name to resolved public PNG URL */
  urls: Partial<Record<DemoPetPose, string>>;
}

export interface DemoPetProfile {
  id: DemoPetCanonicalId;
  folder: string; // e.g. 'mostarda' -> /demo-pets/mostarda/
  speciesLabel: string;
  petName: string;
  selectorSubtitle: string;
  locomotion: DemoPetLocomotion;
  primaryActionLabel: string;
  toyLabel: string;
  toyKind: DemoToyKind;
  defaultSpeech: string;
  pettingLines: string[];
  sleepSpeech: string;
  walkSpeed: number;
  runSpeed: number;
  calm: boolean;
  configuratorAnimalType: AnimalTypeId;
  configuratorCustomLabel?: string;
  proceduralFallback: ProceduralDemoKind;
  /** Default static paths for baseline PNGs (overridden when manifest detects extra frames) */
  iconSrc: string;
  sprites: Record<'idle1' | 'walk1' | 'walk2' | 'walk3' | 'walk4' | 'run1' | 'run2' | 'run3' | 'run4' | 'sleep1' | 'happy1', string>;
}

export const DEMO_PET_BASE_POSES: readonly ('idle1' | 'walk1' | 'walk2' | 'walk3' | 'walk4' | 'run1' | 'run2' | 'run3' | 'run4' | 'sleep1' | 'happy1')[] = [
  'idle1',
  'walk1',
  'walk2',
  'walk3',
  'walk4',
  'run1',
  'run2',
  'run3',
  'run4',
  'sleep1',
  'happy1',
] as const;

// Backwards-compatible alias kept for existing tests/imports
export const DEMO_PET_POSES = DEMO_PET_BASE_POSES;

function buildDefaultSpriteMap(folder: string): DemoPetProfile['sprites'] {
  return {
    idle1: `/demo-pets/${folder}/idle1.png`,
    walk1: `/demo-pets/${folder}/walk1.png`,
    walk2: `/demo-pets/${folder}/walk2.png`,
    walk3: `/demo-pets/${folder}/walk3.png`,
    walk4: `/demo-pets/${folder}/walk4.png`,
    run1: `/demo-pets/${folder}/run1.png`,
    run2: `/demo-pets/${folder}/run2.png`,
    run3: `/demo-pets/${folder}/run3.png`,
    run4: `/demo-pets/${folder}/run4.png`,
    sleep1: `/demo-pets/${folder}/sleep1.png`,
    happy1: `/demo-pets/${folder}/happy1.png`,
  };
}

export const DEMO_PETS: readonly DemoPetProfile[] = [
  {
    id: 'mostarda',
    folder: 'mostarda',
    speciesLabel: 'Gato',
    petName: 'Mostarda',
    selectorSubtitle: '(Mostarda)',
    locomotion: 'quadruped',
    primaryActionLabel: 'Andar',
    toyLabel: 'Jogar Bolinha',
    toyKind: 'yarn',
    defaultSpeech: 'Miau!',
    pettingLines: ['Miau! ♥', 'Prrr... ♥', 'Ronron!'],
    sleepSpeech: 'Zzz...',
    walkSpeed: 76,
    runSpeed: 172,
    calm: false,
    configuratorAnimalType: 'gato',
    proceduralFallback: 'cat_fallback',
    iconSrc: '/demo-pets/mostarda/idle1.png',
    sprites: buildDefaultSpriteMap('mostarda'),
  },
  {
    id: 'lily',
    folder: 'lily',
    speciesLabel: 'Gata',
    petName: 'Lily',
    selectorSubtitle: '(Lily)',
    locomotion: 'quadruped',
    primaryActionLabel: 'Andar',
    toyLabel: 'Jogar Novelo',
    toyKind: 'yarn_mint',
    defaultSpeech: 'Miau! ♥',
    pettingLines: ['Prrr... ♥', 'Miau! ♥', 'Carinho!'],
    sleepSpeech: 'Zzz...',
    walkSpeed: 74,
    runSpeed: 168,
    calm: false,
    configuratorAnimalType: 'gato',
    proceduralFallback: 'lily',
    iconSrc: '/demo-pets/lily/idle1.png',
    sprites: buildDefaultSpriteMap('lily'),
  },
  {
    id: 'cao',
    folder: 'cao',
    speciesLabel: 'Cão',
    petName: 'Pipoca',
    selectorSubtitle: '(Pipoca)',
    locomotion: 'quadruped',
    primaryActionLabel: 'Andar',
    toyLabel: 'Jogar Bolinha',
    toyKind: 'tennis',
    defaultSpeech: 'Au au!',
    pettingLines: ['Au au! ♥', 'Woof! ♥', 'Alegria!'],
    sleepSpeech: 'Zzz...',
    walkSpeed: 88,
    runSpeed: 188,
    calm: false,
    configuratorAnimalType: 'cachorro',
    proceduralFallback: 'cat_fallback',
    iconSrc: '/demo-pets/cao/idle1.png',
    sprites: buildDefaultSpriteMap('cao'),
  },
  {
    id: 'joaninha',
    folder: 'joaninha',
    speciesLabel: 'Joaninha',
    petName: 'Joaninha',
    selectorSubtitle: '(Voador)',
    locomotion: 'flyer',
    primaryActionLabel: 'Voar',
    toyLabel: 'Jogar Florzinha',
    toyKind: 'flower',
    defaultSpeech: 'Bzz! ♥',
    pettingLines: ['Bzz! ♥', 'Sortuda! ★', 'Voando!'],
    sleepSpeech: 'Zzz...',
    walkSpeed: 58,
    runSpeed: 158,
    calm: false,
    configuratorAnimalType: 'outro',
    configuratorCustomLabel: 'Joaninha',
    proceduralFallback: 'joaninha',
    iconSrc: '/demo-pets/joaninha/idle1.png',
    sprites: buildDefaultSpriteMap('joaninha'),
  },
  {
    id: 'abelha',
    folder: 'abelha',
    speciesLabel: 'Abelha',
    petName: 'Abelha',
    selectorSubtitle: '(Voador)',
    locomotion: 'flyer',
    primaryActionLabel: 'Voar',
    toyLabel: 'Jogar Florzinha',
    toyKind: 'flower',
    defaultSpeech: 'Bzzz! ♪',
    pettingLines: ['Bzzz! ♥', 'Mel! ♪', 'Zumbindo!'],
    sleepSpeech: 'Zzz...',
    walkSpeed: 62,
    runSpeed: 168,
    calm: false,
    configuratorAnimalType: 'outro',
    configuratorCustomLabel: 'Abelha',
    proceduralFallback: 'abelha',
    iconSrc: '/demo-pets/abelha/idle1.png',
    sprites: buildDefaultSpriteMap('abelha'),
  },
  {
    id: 'calopsita',
    folder: 'calopsita',
    speciesLabel: 'Calopsita',
    petName: 'Bento',
    selectorSubtitle: '(Bento)',
    locomotion: 'flyer',
    primaryActionLabel: 'Voar',
    toyLabel: 'Jogar Sementes',
    toyKind: 'seeds',
    defaultSpeech: 'Piu! ♪',
    pettingLines: ['Piu! ♪', '♪ ♫ ♥', 'Fiu-fiu!'],
    sleepSpeech: 'Zzz...',
    walkSpeed: 64,
    runSpeed: 162,
    calm: false,
    configuratorAnimalType: 'passaro',
    proceduralFallback: 'abelha',
    iconSrc: '/demo-pets/calopsita/idle1.png',
    sprites: buildDefaultSpriteMap('calopsita'),
  },
  {
    id: 'coelho',
    folder: 'coelho',
    speciesLabel: 'Coelho',
    petName: 'Algodão',
    selectorSubtitle: '(Algodão)',
    locomotion: 'hopper',
    primaryActionLabel: 'Pular',
    toyLabel: 'Jogar Bolinha',
    toyKind: 'yarn_mint',
    defaultSpeech: 'Boing!',
    pettingLines: ['Boing! ♥', 'Sniff ♥', 'Fofinho!'],
    sleepSpeech: 'Zzz...',
    walkSpeed: 86,
    runSpeed: 170,
    calm: false,
    configuratorAnimalType: 'coelho',
    proceduralFallback: 'lily',
    iconSrc: '/demo-pets/coelho/idle1.png',
    sprites: buildDefaultSpriteMap('coelho'),
  },
  {
    id: 'capivara',
    folder: 'capivara',
    speciesLabel: 'Capivara',
    petName: 'Tuca',
    selectorSubtitle: '(Tuca)',
    locomotion: 'quadruped',
    primaryActionLabel: 'Andar',
    toyLabel: 'Jogar Tangerina',
    toyKind: 'tangerine',
    defaultSpeech: 'De boa ♥',
    pettingLines: ['De boa ♥', 'Zen ♥', 'Tangerina!'],
    sleepSpeech: 'Zzz...',
    walkSpeed: 50,
    runSpeed: 102,
    calm: true,
    configuratorAnimalType: 'outro',
    configuratorCustomLabel: 'Capivara',
    proceduralFallback: 'lily',
    iconSrc: '/demo-pets/capivara/idle1.png',
    sprites: buildDefaultSpriteMap('capivara'),
  },
] as const;

export const DEMO_PET_MAP: Record<DemoPetId, DemoPetProfile> = {
  mostarda: DEMO_PETS[0],
  gato: DEMO_PETS[0], // Legacy alias -> Mostarda
  lily: DEMO_PETS[1],
  cao: DEMO_PETS[2],
  joaninha: DEMO_PETS[3],
  abelha: DEMO_PETS[4],
  calopsita: DEMO_PETS[5],
  coelho: DEMO_PETS[6],
  capivara: DEMO_PETS[7],
};

export function normalizeDemoPetId(id: DemoPetId): DemoPetCanonicalId {
  return id === 'gato' ? 'mostarda' : id;
}

export function getDemoPet(id: DemoPetId): DemoPetProfile {
  return DEMO_PET_MAP[id] || DEMO_PETS[0];
}

const VALID_POSES = new Set<string>([
  'idle1', 'idle2', 'idle3',
  'walk1', 'walk2', 'walk3', 'walk4', 'walk5', 'walk6', 'walk7', 'walk8',
  'run1', 'run2', 'run3', 'run4', 'run5', 'run6', 'run7', 'run8',
  'happy1', 'happy2', 'happy3',
  'sleep1', 'sleep2',
  'stretch1', 'stretch2',
  'screen_tap1', 'screen_tap2',
]);

function collectSortedSequence(
  available: Set<string>,
  prefix: string,
  maxNum: number
): DemoPetPose[] {
  const out: DemoPetPose[] = [];
  for (let i = 1; i <= maxNum; i++) {
    const key = `${prefix}${i}`;
    if (available.has(key) && VALID_POSES.has(key)) {
      out.push(key as DemoPetPose);
    }
  }
  return out;
}

/**
 * Pure frame-set builder from a folder's PNG filenames.
 * Auto-detects 4-frame or 8-frame walk/run cycles + extra states (idle1..3, happy1..3,
 * sleep1..2, stretch1..2, screen_tap1..2).
 * NEVER mixes `idle1` into `walk` or `run`.
 */
export function buildDemoPetFrameSet(folder: string, filenames: readonly string[]): DemoPetFrameSet {
  const available = new Set<string>();
  const urls: Partial<Record<DemoPetPose, string>> = {};

  for (const file of filenames) {
    if (!file.toLowerCase().endsWith('.png')) continue;
    const stem = file.slice(0, -4).toLowerCase();
    if (VALID_POSES.has(stem)) {
      available.add(stem);
      urls[stem as DemoPetPose] = `/demo-pets/${folder}/${file}`;
    }
  }

  const walk = collectSortedSequence(available, 'walk', 8);
  const run = collectSortedSequence(available, 'run', 8);
  const idle = collectSortedSequence(available, 'idle', 3);
  const happy = collectSortedSequence(available, 'happy', 3);
  const sleep = collectSortedSequence(available, 'sleep', 2);
  const stretch = collectSortedSequence(available, 'stretch', 2);
  const screenTap = collectSortedSequence(available, 'screen_tap', 2);

  const hasRealPngs = available.size > 0;

  return {
    // Default procedural fallback sequences when folder has no PNGs yet (4-frame walk & run)
    walk: walk.length > 0 ? walk : ['walk1', 'walk2', 'walk3', 'walk4'],
    run: run.length > 0 ? run : walk.length > 0 ? walk : ['run1', 'run2', 'run3', 'run4'],
    idle: idle.length > 0 ? idle : ['idle1'],
    happy: happy.length > 0 ? happy : ['happy1'],
    sleep: sleep.length > 0 ? sleep : ['sleep1'],
    stretch: stretch.length > 0 ? stretch : [],
    screenTap: screenTap.length > 0 ? screenTap : [],
    hasRealPngs,
    urls,
  };
}

/**
 * Default synchronous inventory matching the committed PNGs on disk so initial paint
 * works immediately without waiting for network fetch or causing 404s.
 */
const DEFAULT_DISK_MANIFEST: Record<string, string[]> = {
  mostarda: ['happy1.png', 'idle1.png', 'run1.png', 'run2.png', 'run3.png', 'run4.png', 'sleep1.png', 'walk1.png', 'walk2.png', 'walk3.png', 'walk4.png'],
  gato: ['happy1.png', 'idle1.png', 'run1.png', 'run2.png', 'run3.png', 'run4.png', 'sleep1.png', 'walk1.png', 'walk2.png', 'walk3.png', 'walk4.png'],
  cao: ['happy1.png', 'idle1.png', 'run1.png', 'run2.png', 'run3.png', 'run4.png', 'sleep1.png', 'walk1.png', 'walk2.png', 'walk3.png', 'walk4.png'],
  calopsita: ['happy1.png', 'idle1.png', 'run1.png', 'run2.png', 'run3.png', 'run4.png', 'sleep1.png', 'walk1.png', 'walk2.png', 'walk3.png', 'walk4.png'],
  coelho: ['happy1.png', 'idle1.png', 'run1.png', 'run2.png', 'run3.png', 'run4.png', 'sleep1.png', 'walk1.png', 'walk2.png', 'walk3.png', 'walk4.png'],
  capivara: ['happy1.png', 'idle1.png', 'run1.png', 'run2.png', 'run3.png', 'run4.png', 'sleep1.png', 'walk1.png', 'walk2.png', 'walk3.png', 'walk4.png'],
  lily: [],
  joaninha: [],
  abelha: [],
};

let cachedManifest: Record<string, string[]> = { ...DEFAULT_DISK_MANIFEST };
let manifestPromise: Promise<Record<string, string[]>> | null = null;
const preloadedUrlCache = new Set<string>();

/**
 * Fetches `/demo-pets/manifest.json` once (zero 404s) so newly dropped PNGs
 * (like walk5..walk8, stretch1..2, screen_tap1..2, or lily/joaninha/abelha PNGs)
 * are discovered automatically without code edits.
 */
export async function loadDemoPetsManifest(): Promise<Record<string, string[]>> {
  if (typeof window === 'undefined') return cachedManifest;
  if (manifestPromise) return manifestPromise;

  manifestPromise = fetch('/demo-pets/manifest.json', { cache: 'no-cache' })
    .then(async (res) => {
      if (!res.ok) return cachedManifest;
      const json = (await res.json()) as Record<string, string[]>;
      if (json && typeof json === 'object') {
        cachedManifest = { ...DEFAULT_DISK_MANIFEST, ...json };
      }
      return cachedManifest;
    })
    .catch(() => cachedManifest);

  return manifestPromise;
}

export function getDemoPetFrameSet(
  petId: DemoPetId,
  manifest: Record<string, string[]> = cachedManifest
): DemoPetFrameSet {
  const profile = getDemoPet(petId);
  const files = manifest[profile.folder] || [];
  return buildDemoPetFrameSet(profile.folder, files);
}

/**
 * Resolves the exact image src for a demo pet pose:
 * 1) Real 16-bit HD PNG from `public/demo-pets/<petId>/<pose>.png` when present.
 * 2) High-craft 16-bit procedural fallback (with full 4-paw walk / flapping wings)
 *    when the pet's folder doesn't have PNGs uploaded yet.
 */
export function resolveDemoPetSpriteSrc(
  petId: DemoPetId,
  pose: DemoPetPose,
  frameSet: DemoPetFrameSet
): string {
  const realUrl = frameSet.urls[pose];
  if (realUrl) return realUrl;

  const profile = getDemoPet(petId);
  if (frameSet.hasRealPngs) {
    // If real PNGs exist for this pet, fall back to same-family real frame (never mixing idle into walk/run!)
    if (pose.startsWith('walk') && frameSet.urls[frameSet.walk[0]]) {
      return frameSet.urls[frameSet.walk[0]]!;
    }
    if (pose.startsWith('run') && frameSet.urls[frameSet.run[0]]) {
      return frameSet.urls[frameSet.run[0]]!;
    }
    if (frameSet.urls.idle1) return frameSet.urls.idle1;
  }

  return getProceduralDemoSpriteDataUrl(profile.proceduralFallback, pose);
}

export function resolveDemoPetIconSrc(
  petId: DemoPetId,
  manifest: Record<string, string[]> = cachedManifest
): string {
  const frameSet = getDemoPetFrameSet(petId, manifest);
  return resolveDemoPetSpriteSrc(petId, 'idle1', frameSet);
}

/**
 * Preloads all PNGs for the active demo pet into browser memory so
 * switching between walk1..walk8 / run1..run8 has ZERO network flicker.
 */
export function preloadDemoPetFrames(petId: DemoPetId, frameSet: DemoPetFrameSet): void {
  if (typeof window === 'undefined' || typeof Image === 'undefined') return;
  if (!frameSet.hasRealPngs) {
    // Pre-warm procedural canvas cache for walk/run/idle/happy/sleep
    const profile = getDemoPet(petId);
    const poses: DemoPetPose[] = [
      'idle1',
      'walk1',
      'walk2',
      'walk3',
      'walk4',
      'run1',
      'run2',
      'run3',
      'run4',
      'happy1',
      'sleep1',
    ];
    for (const p of poses) {
      getProceduralDemoSpriteDataUrl(profile.proceduralFallback, p);
    }
    return;
  }

  for (const url of Object.values(frameSet.urls)) {
    if (!url || preloadedUrlCache.has(url)) continue;
    preloadedUrlCache.add(url);
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
  }
}

export interface QuickStartDraft {
  animalType: AnimalTypeId;
  customAnimalLabel?: string;
  personality: PersonalityId;
  photos: Array<{
    id: string;
    name: string;
    mimeType: string;
    dataUrl: string;
    base64: string;
  }>;
  createdAt: number;
}

export const WIN11_BLOOM_WALLPAPER_URL = '/showcase/win11-bloom.jpg';
