export type PackageType = 'individual' | 'duo';

export type AnimalTypeId =
  | 'cachorro'
  | 'gato'
  | 'passaro'
  | 'peixe'
  | 'reptil'
  | 'coelho'
  | 'hamster'
  | 'outro';

export type LocomotionType = 'quadruped' | 'hopper' | 'flyer' | 'crawler' | 'aquatic';
export type ToyStyle = 'ball_yarn' | 'ball_tennis' | 'seed_treat' | 'bubble_orb' | 'insect_toy';
export type MoveParticleType = 'dust' | 'bubbles' | 'feathers_notes';

export interface SpeciesSounds {
  happy: string;
  angry: string;
  tap: string;
  action: string;
}

export interface SpeciesPoseOverrides {
  idle?: string;
  walk?: string;
  run?: string;
  sleep?: string;
  fall?: string;
  screenTap?: string;
  stretch?: string;
  happy?: string;
  hiss?: string;
  jump?: string;
}

export interface SpeciesProfile {
  speciesLabel: string;
  locomotionType: LocomotionType;
  anatomySummary: string;
  speedMultiplier: number;
  /** Metadata-only proportional display scale (0.42..1.15). Never reduces cropped PNG resolution. */
  speciesScale?: number;
  canJumpHigh: boolean;
  toyStyle: ToyStyle;
  toyLabelPt: string;
  moveParticle: MoveParticleType;
  sounds: SpeciesSounds;
  poseOverrides: SpeciesPoseOverrides;
}

export type PersonalityId =
  | 'carinhoso'
  | 'brabo'
  | 'eletrico'
  | 'dorminhoco'
  | 'personalizado';

export type SpriteSheetKind =
  | 'primary'
  | 'walk'
  | 'gallop'
  | 'secondary'
  | 'tertiary'
  | 'base_core_a'
  | 'base_core_b'
  | 'base_tap'
  | 'base_walk'
  | 'base_walk_a'
  | 'base_walk_b'
  | 'base_run'
  | 'base_run_a'
  | 'base_run_b'
  | 'personality'
  | 'tumble';

export interface PetPalette {
  primary: string;
  secondary: string;
  accent: string;
  belly: string;
  outline: string;
  eyes: string;
  nose: string;
  collar: string;
  pattern: 'solid' | 'tabby' | 'spotted' | 'tuxedo' | 'calico';
}

export interface GeneratedSpriteAsset {
  name: string;
  width: number;
  height: number;
  bottomY: number;
  dataUrl: string;
  sheet: SpriteSheetKind;
}

export interface SheetProcessingMetrics {
  frameWidth: number;
  frameHeight: number;
  bottomY: number;
  appliedScale: number;
  spriteCount: number;
  detectedBgHex: string;
  detectedIslands?: number;
  splitCount?: number;
}

export type CustomActionMotionType =
  | 'stationary'
  | 'roll'
  | 'hop'
  | 'dart'
  | 'fly_loop'
  | 'float_spin'
  | 'tremble';

export interface CustomActionDef {
  id: 'custom1' | 'custom2' | 'custom3';
  label: string;
  frame1Prompt: string;
  frame2Prompt: string;
  motionType: CustomActionMotionType;
  reactionText: string;
  triggerOnPet: boolean;
}

export interface BackendPetInput {
  name: string;
  animalType: AnimalTypeId;
  customAnimalLabel?: string;
  size?: string;
  accessories?: string[];
  selectedAccessory?: string;
  personality: PersonalityId;
  customDescription?: string;
  customBehaviors?: string[];
  notes?: string;
  visualTraits?: string[];
  customActions?: CustomActionDef[];
  speciesProfile?: SpeciesProfile;
}

export interface BackendOrderInput {
  id?: string;
  orderNumber?: string;
  packageType: PackageType;
  pets: BackendPetInput[];
  toys?: string[];
  selectedAddons?: string[];
  selected_addons?: string[];
  selectedAccessory?: string;
  selected_accessory?: string;
  addonsTotal?: number;
  addons_total?: number;
  characterSheet?: string;
  speciesProfile?: SpeciesProfile;
  secondarySpeciesProfile?: SpeciesProfile;
  visualTraits?: string[];
  customActions?: CustomActionDef[];
  secondaryVisualTraits?: string[];
  secondaryCustomActions?: CustomActionDef[];
  palette?: Partial<PetPalette>;
  secondaryPalette?: Partial<PetPalette>;
  generatedSprites?: {
    pet1?: GeneratedSpriteAsset[];
    pet2?: GeneratedSpriteAsset[];
    extras?: GeneratedSpriteAsset[];
  };
}

export interface ApiRequest {
  method?: string;
  url?: string;
  params?: Record<string, string | undefined>;
  query?: Record<string, unknown>;
  body?: unknown;
  headers?: Record<string, string | string[] | undefined>;
}

export interface ApiResponse {
  status: (code: number) => ApiResponse;
  setHeader: (name: string, value: string) => unknown;
  json: (body: unknown) => unknown;
  send: (body: unknown) => unknown;
  end?: () => unknown;
}
