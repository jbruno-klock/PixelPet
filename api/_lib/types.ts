export type PackageType = 'individual' | 'duo';

export type AnimalTypeId = 'gato' | 'cachorro' | 'coelho' | 'passaro' | 'hamster' | 'outro';

export type PersonalityId =
  | 'carinhoso'
  | 'brabo'
  | 'eletrico'
  | 'dorminhoco'
  | 'personalizado';

export type SpriteSheetKind = 'primary' | 'secondary' | 'tertiary';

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

export interface BackendPetInput {
  name: string;
  animalType: AnimalTypeId;
  customAnimalLabel?: string;
  accessories?: string[];
  personality: PersonalityId;
  customDescription?: string;
}

export interface BackendOrderInput {
  id?: string;
  orderNumber?: string;
  packageType: PackageType;
  pets: BackendPetInput[];
  toys?: string[];
  characterSheet?: string;
  palette?: Partial<PetPalette>;
  secondaryPalette?: Partial<PetPalette>;
  generatedSprites?: {
    pet1?: GeneratedSpriteAsset[];
    pet2?: GeneratedSpriteAsset[];
  };
}

export interface ApiRequest {
  method?: string;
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
