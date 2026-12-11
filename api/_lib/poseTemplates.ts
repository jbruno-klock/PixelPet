import type {
  AnimalTypeId,
  PersonalityId,
  SpeciesProfile,
  SpriteSheetKind,
} from './types.js';

export type TemplateArchetypeId =
  | 'quadruped_cat'
  | 'quadruped_dog'
  | 'flyer_insect'
  | 'flyer_bird'
  | 'hopper_rabbit'
  | 'crawler_snake'
  | 'crawler_turtle'
  | 'aquatic_fish';

export type TemplateBaseSheetKey =
  | 'base_core_a'
  | 'base_core_b'
  | 'base_tap'
  | 'base_walk'
  | 'base_walk_a'
  | 'base_walk_b'
  | 'base_run'
  | 'base_run_a'
  | 'base_run_b';

export type TemplatePersonalitySlug =
  | 'carinhoso'
  | 'brabo'
  | 'eletrico'
  | 'dorminhoco';

export type DuoPairKey =
  | 'cat_cat'
  | 'dog_dog'
  | 'cat_dog'
  | 'generic_quadruped';

export interface TemplateSheetSpec {
  sheet: SpriteSheetKind;
  sheetKey: TemplateBaseSheetKey | 'personality' | 'tumble';
  fileStem: string;
  publicBasePath: string;
  labelPt: string;
  cols: number;
  rows: number;
  aspectRatio: '4:3' | '16:9';
  poses: string[];
  personalitySlug?: TemplatePersonalitySlug;
}

export const ALL_TEMPLATE_ARCHETYPES: readonly TemplateArchetypeId[] = [
  'quadruped_cat',
  'quadruped_dog',
  'flyer_insect',
  'flyer_bird',
  'hopper_rabbit',
  'crawler_snake',
  'crawler_turtle',
  'aquatic_fish',
];

export const ALL_DUO_PAIR_KEYS: readonly DuoPairKey[] = [
  'cat_cat',
  'dog_dog',
  'cat_dog',
  'generic_quadruped',
];

export const TEMPLATE_EXTENSIONS_ORDER: readonly ['.png', '.jpg', '.jpeg'] = [
  '.png',
  '.jpg',
  '.jpeg',
];

export const PERSONALITY_TEMPLATE_POSES: Record<TemplatePersonalitySlug, readonly string[]> = {
  carinhoso: ['purr_rub', 'knead1', 'knead2', 'beg_hug'],
  brabo: ['hiss', 'bite', 'scratch_prep', 'scratch'],
  eletrico: ['stalk', 'sprint', 'flip', 'spin_jump'],
  dorminhoco: ['yawn', 'loaf', 'drowsy_sit', 'deep_sleep'],
};

const INSECT_RE =
  /(abelha|\bbee\b|joaninha|ladybug|borboleta|butterfly|lib[eé]lula|dragonfly|vespa|wasp|mariposa|moth|besouro|beetle|vagalume|firefly|inseto|insect|formiga|mosca|mosquito|\bfada\b|fairy)/i;
const BIRD_RE =
  /(calopsita|cockatiel|papagaio|parrot|p[aá]ssaro|passaro|\bave\b|\bbird\b|arara|macaw|periquito|parakeet|can[aá]rio|canary|coruja|owl|pombo|pigeon|tucano|toucan|flamingo|morcego|\bbat\b|drag[aã]o|dragon)/i;
const SNAKE_RE =
  /(cobra|serpente|snake|python|piton|p[ií]ton|jiboia|jib[oó]ia|sucuri|anaconda|v[ií]bora|viper|naja|cascavel|corn\s*snake|ball\s*python)/i;
const TURTLE_RE =
  /(tartaruga|jabuti|c[aá]gado|turtle|tortoise|iguana|lagarto|lizard|gecko|camale[aã]o|chameleon|drag[aã]o\s*barbudo|bearded\s*dragon|axolot|r[eé]ptil|reptil)/i;
const FISH_RE =
  /(peixe|\bfish\b|betta|goldfish|kinguio|carpa|koi|tubar[aã]o|shark|baleia|whale|golfinho|dolphin|polvo|octopus|[aá]gua[- ]?viva|jellyfish|axolote|axolotl|cavalo[- ]?marinho)/i;
const RABBIT_RE =
  /(coelho|coelha|rabbit|bunny|lebre|hare|sapo|frog|perereca|canguru|kangaroo|chinchila)/i;
const CAT_RE =
  /(gato|gata|gatinh[oa]|\bcat\b|kitten|felin[oa]|feline|siam[eê]s|persa|maine\s*coon|sphynx|bengal|ragdoll|angora)/i;
const DOG_RE =
  /(cachorr[oa]|c[aã]o|c[aã]ozinho|\bdog\b|puppy|lobo|wolf|raposa|fox|husky|pug|poodle|golden|labrador|bulldog|buldogue|salsicha|dachshund|shih|spitz|pinscher|beagle|border\s*collie|pitbull|rottweiler|pastor|chihuahua|yorkshire|corgi|shiba|akita|vira[- ]?lata)/i;

/**
 * Maps any pet profile / multimodal analysis result to one of the 8 universal
 * template archetypes under public/templates/<archetype>/.
 */
export function resolveTemplateArchetype(params: {
  animalType?: AnimalTypeId | string;
  customAnimalLabel?: string;
  speciesProfile?: Partial<SpeciesProfile>;
  description?: string;
  characterSheet?: string;
}): TemplateArchetypeId {
  const animalType = String(params.animalType || '').trim().toLowerCase();
  const loco = params.speciesProfile?.locomotionType;
  const primaryText = [
    params.customAnimalLabel || '',
    params.speciesProfile?.speciesLabel || '',
    animalType,
  ].join(' ');
  const fullText = [
    primaryText,
    params.speciesProfile?.anatomySummary || '',
    params.description || '',
  ].join(' ');

  if (INSECT_RE.test(primaryText) || (loco === 'flyer' && INSECT_RE.test(fullText))) {
    return 'flyer_insect';
  }
  if (animalType === 'passaro' || BIRD_RE.test(primaryText) || loco === 'flyer') {
    return INSECT_RE.test(fullText) ? 'flyer_insect' : 'flyer_bird';
  }
  if (animalType === 'peixe' || FISH_RE.test(primaryText) || loco === 'aquatic') {
    return 'aquatic_fish';
  }
  if (SNAKE_RE.test(primaryText) || (loco === 'crawler' && SNAKE_RE.test(fullText))) {
    return 'crawler_snake';
  }
  if (animalType === 'reptil' || TURTLE_RE.test(primaryText) || loco === 'crawler') {
    return SNAKE_RE.test(fullText) ? 'crawler_snake' : 'crawler_turtle';
  }
  if (animalType === 'coelho' || RABBIT_RE.test(primaryText) || loco === 'hopper') {
    return 'hopper_rabbit';
  }
  if (animalType === 'gato' || CAT_RE.test(primaryText)) {
    return 'quadruped_cat';
  }
  if (animalType === 'cachorro' || DOG_RE.test(primaryText)) {
    return 'quadruped_dog';
  }

  // Secondary check on broader description for 'outro' / 'hamster'
  if (INSECT_RE.test(fullText)) return 'flyer_insect';
  if (BIRD_RE.test(fullText)) return 'flyer_bird';
  if (FISH_RE.test(fullText)) return 'aquatic_fish';
  if (SNAKE_RE.test(fullText)) return 'crawler_snake';
  if (TURTLE_RE.test(fullText)) return 'crawler_turtle';
  if (RABBIT_RE.test(fullText)) return 'hopper_rabbit';
  if (CAT_RE.test(fullText)) return 'quadruped_cat';
  return 'quadruped_dog';
}

export function normalizeTemplatePersonalitySlug(
  personality?: PersonalityId | string
): TemplatePersonalitySlug | null {
  const norm = String(personality || '')
    .trim()
    .toLowerCase();
  if (norm === 'carinhoso') return 'carinhoso';
  if (norm === 'brabo') return 'brabo';
  if (norm === 'eletrico') return 'eletrico';
  if (norm === 'dorminhoco' || norm === 'preguicoso') return 'dorminhoco';
  return null; // 'personalizado' loads NO fixed personality template
}

export function uses8FrameLocomotionTemplates(archetype: TemplateArchetypeId): boolean {
  return archetype === 'quadruped_cat' || archetype === 'quadruped_dog';
}

export function usesSplit2x2LocomotionTemplates(archetype: TemplateArchetypeId): boolean {
  return archetype === 'quadruped_cat';
}

export function getBaseTemplateSheetSpec(
  archetype: TemplateArchetypeId,
  sheetKey: TemplateBaseSheetKey
): TemplateSheetSpec {
  const baseDir = `/templates/${archetype}`;
  const is8Frame = uses8FrameLocomotionTemplates(archetype);

  switch (sheetKey) {
    case 'base_core_a':
      return {
        sheet: 'base_core_a',
        sheetKey: 'base_core_a',
        fileStem: 'base_core_a',
        publicBasePath: `${baseDir}/base_core_a`,
        labelPt: 'Folha Base A (3x3 — idle, happy, sleep, stretch1)',
        cols: 3,
        rows: 3,
        aspectRatio: '4:3',
        poses: [
          'idle1',
          'idle2',
          'idle3',
          'happy1',
          'happy2',
          'happy3',
          'sleep1',
          'sleep2',
          'stretch1',
        ],
      };
    case 'base_core_b':
      return {
        sheet: 'base_core_b',
        sheetKey: 'base_core_b',
        fileStem: 'base_core_b',
        publicBasePath: `${baseDir}/base_core_b`,
        labelPt: 'Folha Base B (3x2 — stretch2, crouch, jump, grab, fall1..2)',
        cols: 3,
        rows: 2,
        aspectRatio: '4:3',
        poses: ['stretch2', 'crouch', 'jump', 'grab', 'fall1', 'fall2'],
      };
    case 'base_tap':
      return {
        sheet: 'base_tap',
        sheetKey: 'base_tap',
        fileStem: 'base_tap',
        publicBasePath: `${baseDir}/base_tap`,
        labelPt: 'Folha Interação Tela (2x2 — tap1..tap4)',
        cols: 2,
        rows: 2,
        aspectRatio: '4:3',
        poses: ['tap1', 'tap2', 'tap3', 'tap4'],
      };
    case 'base_walk_a':
      return {
        sheet: 'base_walk_a',
        sheetKey: 'base_walk_a',
        fileStem: 'base_walk_a',
        publicBasePath: `${baseDir}/base_walk_a`,
        labelPt: 'Folha Caminhada A 2x2 (walk1..walk4)',
        cols: 2,
        rows: 2,
        aspectRatio: '4:3',
        poses: ['walk1', 'walk2', 'walk3', 'walk4'],
      };
    case 'base_walk_b':
      return {
        sheet: 'base_walk_b',
        sheetKey: 'base_walk_b',
        fileStem: 'base_walk_b',
        publicBasePath: `${baseDir}/base_walk_b`,
        labelPt: 'Folha Caminhada B 2x2 (walk5..walk8)',
        cols: 2,
        rows: 2,
        aspectRatio: '4:3',
        poses: ['walk5', 'walk6', 'walk7', 'walk8'],
      };
    case 'base_run_a':
      return {
        sheet: 'base_run_a',
        sheetKey: 'base_run_a',
        fileStem: 'base_run_a',
        publicBasePath: `${baseDir}/base_run_a`,
        labelPt: 'Folha Corrida A 2x2 (run1..run4)',
        cols: 2,
        rows: 2,
        aspectRatio: '4:3',
        poses: ['run1', 'run2', 'run3', 'run4'],
      };
    case 'base_run_b':
      return {
        sheet: 'base_run_b',
        sheetKey: 'base_run_b',
        fileStem: 'base_run_b',
        publicBasePath: `${baseDir}/base_run_b`,
        labelPt: 'Folha Corrida B 2x2 (run5..run8)',
        cols: 2,
        rows: 2,
        aspectRatio: '4:3',
        poses: ['run5', 'run6', 'run7', 'run8'],
      };
    case 'base_walk':
      return {
        sheet: 'base_walk',
        sheetKey: 'base_walk',
        fileStem: 'base_walk',
        publicBasePath: `${baseDir}/base_walk`,
        labelPt: is8Frame
          ? 'Folha Caminhada 4x2 (walk1..walk8)'
          : 'Folha Caminhada 2x2 (walk1..walk4)',
        cols: is8Frame ? 4 : 2,
        rows: 2,
        aspectRatio: is8Frame ? '16:9' : '4:3',
        poses: is8Frame
          ? ['walk1', 'walk2', 'walk3', 'walk4', 'walk5', 'walk6', 'walk7', 'walk8']
          : ['walk1', 'walk2', 'walk3', 'walk4'],
      };
    case 'base_run':
      return {
        sheet: 'base_run',
        sheetKey: 'base_run',
        fileStem: 'base_run',
        publicBasePath: `${baseDir}/base_run`,
        labelPt: is8Frame
          ? 'Folha Corrida 4x2 (run1..run8)'
          : 'Folha Corrida 2x2 (run1..run4)',
        cols: is8Frame ? 4 : 2,
        rows: 2,
        aspectRatio: is8Frame ? '16:9' : '4:3',
        poses: is8Frame
          ? ['run1', 'run2', 'run3', 'run4', 'run5', 'run6', 'run7', 'run8']
          : ['run1', 'run2', 'run3', 'run4'],
      };
  }
}

export function getPersonalityTemplateSheetSpec(
  archetype: TemplateArchetypeId,
  personality?: PersonalityId | string
): TemplateSheetSpec | null {
  const slug = normalizeTemplatePersonalitySlug(personality);
  if (!slug) return null;
  const poses = [...PERSONALITY_TEMPLATE_POSES[slug]];
  return {
    sheet: 'personality',
    sheetKey: 'personality',
    fileStem: `personalities/${slug}`,
    publicBasePath: `/templates/${archetype}/personalities/${slug}`,
    labelPt: `Folha Personalidade "${slug}" (2x2 — ${poses.join(', ')})`,
    cols: 2,
    rows: 2,
    aspectRatio: '4:3',
    poses,
    personalitySlug: slug,
  };
}

/**
 * Returns the complete ordered list of template sheets for a given archetype + personality.
 * Notice: when personality === 'personalizado', NO fixed personality sheet is included.
 */
export function getArchetypeTemplateSheets(
  archetype: TemplateArchetypeId,
  personality?: PersonalityId | string
): TemplateSheetSpec[] {
  const sheets: TemplateSheetSpec[] = [
    getBaseTemplateSheetSpec(archetype, 'base_core_a'),
    getBaseTemplateSheetSpec(archetype, 'base_core_b'),
    getBaseTemplateSheetSpec(archetype, 'base_tap'),
    ...(usesSplit2x2LocomotionTemplates(archetype)
      ? [
          getBaseTemplateSheetSpec(archetype, 'base_walk_a'),
          getBaseTemplateSheetSpec(archetype, 'base_walk_b'),
          getBaseTemplateSheetSpec(archetype, 'base_run_a'),
          getBaseTemplateSheetSpec(archetype, 'base_run_b'),
        ]
      : [
          getBaseTemplateSheetSpec(archetype, 'base_walk'),
          getBaseTemplateSheetSpec(archetype, 'base_run'),
        ]),
  ];
  const personalitySheet = getPersonalityTemplateSheetSpec(archetype, personality);
  if (personalitySheet) {
    sheets.push(personalitySheet);
  }
  return sheets;
}

/**
 * Computes the alphabetically ordered Duo pair key for exclusive `tumble` animations.
 * Returns null when the two species are incompatible for ground tumble (e.g. cat + bee or fish).
 */
export function resolveDuoTumblePairKey(
  pet1Archetype: TemplateArchetypeId,
  pet2Archetype: TemplateArchetypeId
): DuoPairKey | null {
  const sorted = [pet1Archetype, pet2Archetype].sort();
  if (sorted[0] === 'quadruped_cat' && sorted[1] === 'quadruped_cat') {
    return 'cat_cat';
  }
  if (sorted[0] === 'quadruped_dog' && sorted[1] === 'quadruped_dog') {
    return 'dog_dog';
  }
  if (sorted[0] === 'quadruped_cat' && sorted[1] === 'quadruped_dog') {
    return 'cat_dog';
  }
  const isGroundedQuadrupedLike = (arch: TemplateArchetypeId) =>
    arch === 'quadruped_cat' || arch === 'quadruped_dog' || arch === 'hopper_rabbit';
  if (isGroundedQuadrupedLike(pet1Archetype) && isGroundedQuadrupedLike(pet2Archetype)) {
    return 'generic_quadruped';
  }
  return null;
}

export function getDuoTumbleSheetSpec(pairKey: DuoPairKey = 'cat_cat'): TemplateSheetSpec {
  return {
    sheet: 'tumble',
    sheetKey: 'tumble',
    fileStem: 'tumble',
    publicBasePath: `/templates/duo/${pairKey}/tumble`,
    labelPt: `Folha Dupla Tumble 2x2 (${pairKey} — tumble1..tumble4)`,
    cols: 2,
    rows: 2,
    aspectRatio: '4:3',
    poses: ['tumble1', 'tumble2', 'tumble3', 'tumble4'],
  };
}

export function isTemplateSheetKind(sheet: SpriteSheetKind): boolean {
  return (
    sheet === 'base_core_a' ||
    sheet === 'base_core_b' ||
    sheet === 'base_tap' ||
    sheet === 'base_walk' ||
    sheet === 'base_walk_a' ||
    sheet === 'base_walk_b' ||
    sheet === 'base_run' ||
    sheet === 'base_run_a' ||
    sheet === 'base_run_b' ||
    sheet === 'personality' ||
    sheet === 'tumble'
  );
}

export function getTemplateSheetSpecByKey(params: {
  sheet: SpriteSheetKind;
  archetype: TemplateArchetypeId;
  personality?: PersonalityId | string;
  duoPairKey?: DuoPairKey;
}): TemplateSheetSpec | null {
  switch (params.sheet) {
    case 'base_core_a':
    case 'base_core_b':
    case 'base_tap':
    case 'base_walk':
    case 'base_walk_a':
    case 'base_walk_b':
    case 'base_run':
    case 'base_run_a':
    case 'base_run_b':
      return getBaseTemplateSheetSpec(params.archetype, params.sheet);
    case 'personality':
      return getPersonalityTemplateSheetSpec(params.archetype, params.personality);
    case 'tumble':
      return getDuoTumbleSheetSpec(params.duoPairKey || 'cat_cat');
    default:
      return null;
  }
}
