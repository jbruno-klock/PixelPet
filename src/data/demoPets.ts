import type { AnimalTypeId, PersonalityId } from '../types';

/**
 * Manifesto oficial dos sprites 16-bit de demonstração (Hero + Pet Flutuante + Vitrine).
 *
 * COMO SUBSTITUIR POR NOVOS SPRITES PNG NO FUTURO:
 * Basta substituir qualquer arquivo mantendo exatamente a pasta e o nome abaixo
 * (PNG transparente 180×180px, alinhado pela base para poses no chão):
 *
 *   public/demo-pets/gato/{idle1,walk1,walk2,run1,sleep1,happy1}.png
 *   public/demo-pets/cao/{idle1,walk1,walk2,run1,sleep1,happy1}.png
 *   public/demo-pets/calopsita/{idle1,walk1,walk2,run1,sleep1,happy1}.png
 *   public/demo-pets/coelho/{idle1,walk1,walk2,run1,sleep1,happy1}.png
 *   public/demo-pets/capivara/{idle1,walk1,walk2,run1,sleep1,happy1}.png
 *
 * Papel de parede do simulador Windows 11:
 *   public/showcase/win11-bloom.jpg
 */

export type DemoPetId = 'gato' | 'cao' | 'calopsita' | 'coelho' | 'capivara';

export type DemoPetPose = 'idle1' | 'walk1' | 'walk2' | 'run1' | 'sleep1' | 'happy1';

export type DemoPetLocomotion = 'quadruped' | 'flyer' | 'hopper';

export type DemoToyKind = 'yarn' | 'tennis' | 'seeds' | 'yarn_mint' | 'tangerine';

export interface DemoPetProfile {
  id: DemoPetId;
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
  iconSrc: string;
  sprites: Record<DemoPetPose, string>;
}

export const DEMO_PET_POSES: readonly DemoPetPose[] = [
  'idle1',
  'walk1',
  'walk2',
  'run1',
  'sleep1',
  'happy1',
] as const;

function buildSpriteMap(slug: DemoPetId): Record<DemoPetPose, string> {
  return {
    idle1: `/demo-pets/${slug}/idle1.png`,
    walk1: `/demo-pets/${slug}/walk1.png`,
    walk2: `/demo-pets/${slug}/walk2.png`,
    run1: `/demo-pets/${slug}/run1.png`,
    sleep1: `/demo-pets/${slug}/sleep1.png`,
    happy1: `/demo-pets/${slug}/happy1.png`,
  };
}

export const DEMO_PETS: readonly DemoPetProfile[] = [
  {
    id: 'gato',
    speciesLabel: 'Gato',
    petName: 'Mostarda',
    selectorSubtitle: '(Mostarda)',
    locomotion: 'quadruped',
    primaryActionLabel: 'Andar',
    toyLabel: 'Jogar Bolinha',
    toyKind: 'yarn',
    defaultSpeech: 'Miau!',
    pettingLines: ['Miau! ♥', 'Prrr... ♥', 'Miau!'],
    sleepSpeech: 'Zzz...',
    walkSpeed: 76,
    runSpeed: 165,
    calm: false,
    configuratorAnimalType: 'gato',
    iconSrc: '/demo-pets/gato/idle1.png',
    sprites: buildSpriteMap('gato'),
  },
  {
    id: 'cao',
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
    runSpeed: 185,
    calm: false,
    configuratorAnimalType: 'cachorro',
    iconSrc: '/demo-pets/cao/idle1.png',
    sprites: buildSpriteMap('cao'),
  },
  {
    id: 'calopsita',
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
    runSpeed: 160,
    calm: false,
    configuratorAnimalType: 'passaro',
    iconSrc: '/demo-pets/calopsita/idle1.png',
    sprites: buildSpriteMap('calopsita'),
  },
  {
    id: 'coelho',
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
    runSpeed: 168,
    calm: false,
    configuratorAnimalType: 'coelho',
    iconSrc: '/demo-pets/coelho/idle1.png',
    sprites: buildSpriteMap('coelho'),
  },
  {
    id: 'capivara',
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
    runSpeed: 98,
    calm: true,
    configuratorAnimalType: 'outro',
    configuratorCustomLabel: 'Capivara',
    iconSrc: '/demo-pets/capivara/idle1.png',
    sprites: buildSpriteMap('capivara'),
  },
] as const;

export const DEMO_PET_MAP: Record<DemoPetId, DemoPetProfile> = {
  gato: DEMO_PETS[0],
  cao: DEMO_PETS[1],
  calopsita: DEMO_PETS[2],
  coelho: DEMO_PETS[3],
  capivara: DEMO_PETS[4],
};

export function getDemoPet(id: DemoPetId): DemoPetProfile {
  return DEMO_PET_MAP[id] || DEMO_PETS[0];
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
