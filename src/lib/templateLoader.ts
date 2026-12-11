import type {
  AnimalTypeId,
  PersonalityId,
  SpeciesProfile,
  SpriteSheetKind,
} from '../types';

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

export interface ClientTemplateSheetSpec {
  sheet: SpriteSheetKind;
  sheetKey: TemplateBaseSheetKey | 'personality' | 'tumble';
  publicBasePath: string;
  labelPt: string;
  cols: number;
  rows: number;
  aspectRatio: '4:3' | '16:9';
  poses: string[];
  personalitySlug?: TemplatePersonalitySlug;
}

export interface LoadedTemplateAsset {
  base64: string;
  mimeType: 'image/png' | 'image/jpeg';
  url: string;
  extension: '.png' | '.jpg' | '.jpeg';
}

const TEMPLATE_EXTENSIONS: ReadonlyArray<{
  ext: '.png' | '.jpg' | '.jpeg';
  fallbackMime: 'image/png' | 'image/jpeg';
}> = [
  { ext: '.png', fallbackMime: 'image/png' },
  { ext: '.jpg', fallbackMime: 'image/jpeg' },
  { ext: '.jpeg', fallbackMime: 'image/jpeg' },
];

const PERSONALITY_POSES: Record<TemplatePersonalitySlug, readonly string[]> = {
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

export function resolveClientTemplateArchetype(params: {
  animalType?: AnimalTypeId | string;
  customAnimalLabel?: string;
  speciesProfile?: Partial<SpeciesProfile>;
  description?: string;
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

  if (INSECT_RE.test(fullText)) return 'flyer_insect';
  if (BIRD_RE.test(fullText)) return 'flyer_bird';
  if (FISH_RE.test(fullText)) return 'aquatic_fish';
  if (SNAKE_RE.test(fullText)) return 'crawler_snake';
  if (TURTLE_RE.test(fullText)) return 'crawler_turtle';
  if (RABBIT_RE.test(fullText)) return 'hopper_rabbit';
  if (CAT_RE.test(fullText)) return 'quadruped_cat';
  return 'quadruped_dog';
}

export function resolveClientDuoPairKey(
  pet1Archetype: TemplateArchetypeId,
  pet2Archetype: TemplateArchetypeId
): DuoPairKey | null {
  const sorted = [pet1Archetype, pet2Archetype].sort();
  if (sorted[0] === 'quadruped_cat' && sorted[1] === 'quadruped_cat') return 'cat_cat';
  if (sorted[0] === 'quadruped_dog' && sorted[1] === 'quadruped_dog') return 'dog_dog';
  if (sorted[0] === 'quadruped_cat' && sorted[1] === 'quadruped_dog') return 'cat_dog';
  const isGroundedQuadrupedLike = (arch: TemplateArchetypeId) =>
    arch === 'quadruped_cat' || arch === 'quadruped_dog' || arch === 'hopper_rabbit';
  if (isGroundedQuadrupedLike(pet1Archetype) && isGroundedQuadrupedLike(pet2Archetype)) {
    return 'generic_quadruped';
  }
  return null;
}

export function getClientLegacyLocomotionFallbackSpec(
  archetype: TemplateArchetypeId,
  kind: 'base_walk' | 'base_run'
): ClientTemplateSheetSpec {
  const baseDir = `/templates/${archetype}`;
  const is8Frame = archetype === 'quadruped_cat' || archetype === 'quadruped_dog';
  if (kind === 'base_walk') {
    return {
      sheet: 'base_walk',
      sheetKey: 'base_walk',
      publicBasePath: `${baseDir}/base_walk`,
      labelPt: is8Frame ? 'Folha Caminhada (4x2)' : 'Folha Caminhada (2x2)',
      cols: is8Frame ? 4 : 2,
      rows: 2,
      aspectRatio: is8Frame ? '16:9' : '4:3',
      poses: is8Frame
        ? ['walk1', 'walk2', 'walk3', 'walk4', 'walk5', 'walk6', 'walk7', 'walk8']
        : ['walk1', 'walk2', 'walk3', 'walk4'],
    };
  }
  return {
    sheet: 'base_run',
    sheetKey: 'base_run',
    publicBasePath: `${baseDir}/base_run`,
    labelPt: is8Frame ? 'Folha Corrida (4x2)' : 'Folha Corrida (2x2)',
    cols: is8Frame ? 4 : 2,
    rows: 2,
    aspectRatio: is8Frame ? '16:9' : '4:3',
    poses: is8Frame
      ? ['run1', 'run2', 'run3', 'run4', 'run5', 'run6', 'run7', 'run8']
      : ['run1', 'run2', 'run3', 'run4'],
  };
}

export function getClientArchetypeTemplateSheets(
  archetype: TemplateArchetypeId,
  personality?: PersonalityId | string
): ClientTemplateSheetSpec[] {
  const baseDir = `/templates/${archetype}`;
  const usesSplit2x2 = archetype === 'quadruped_cat';
  const locomotionSheets: ClientTemplateSheetSpec[] = usesSplit2x2
    ? [
        {
          sheet: 'base_walk_a',
          sheetKey: 'base_walk_a',
          publicBasePath: `${baseDir}/base_walk_a`,
          labelPt: 'Folha Caminhada A (2x2)',
          cols: 2,
          rows: 2,
          aspectRatio: '4:3',
          poses: ['walk1', 'walk2', 'walk3', 'walk4'],
        },
        {
          sheet: 'base_walk_b',
          sheetKey: 'base_walk_b',
          publicBasePath: `${baseDir}/base_walk_b`,
          labelPt: 'Folha Caminhada B (2x2)',
          cols: 2,
          rows: 2,
          aspectRatio: '4:3',
          poses: ['walk5', 'walk6', 'walk7', 'walk8'],
        },
        {
          sheet: 'base_run_a',
          sheetKey: 'base_run_a',
          publicBasePath: `${baseDir}/base_run_a`,
          labelPt: 'Folha Corrida A (2x2)',
          cols: 2,
          rows: 2,
          aspectRatio: '4:3',
          poses: ['run1', 'run2', 'run3', 'run4'],
        },
        {
          sheet: 'base_run_b',
          sheetKey: 'base_run_b',
          publicBasePath: `${baseDir}/base_run_b`,
          labelPt: 'Folha Corrida B (2x2)',
          cols: 2,
          rows: 2,
          aspectRatio: '4:3',
          poses: ['run5', 'run6', 'run7', 'run8'],
        },
      ]
    : [
        getClientLegacyLocomotionFallbackSpec(archetype, 'base_walk'),
        getClientLegacyLocomotionFallbackSpec(archetype, 'base_run'),
      ];

  const sheets: ClientTemplateSheetSpec[] = [
    {
      sheet: 'base_core_a',
      sheetKey: 'base_core_a',
      publicBasePath: `${baseDir}/base_core_a`,
      labelPt: 'Folha Base A (3x3)',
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
    },
    {
      sheet: 'base_core_b',
      sheetKey: 'base_core_b',
      publicBasePath: `${baseDir}/base_core_b`,
      labelPt: 'Folha Base B (3x2)',
      cols: 3,
      rows: 2,
      aspectRatio: '4:3',
      poses: ['stretch2', 'crouch', 'jump', 'grab', 'fall1', 'fall2'],
    },
    {
      sheet: 'base_tap',
      sheetKey: 'base_tap',
      publicBasePath: `${baseDir}/base_tap`,
      labelPt: 'Folha Interação Tela (2x2)',
      cols: 2,
      rows: 2,
      aspectRatio: '4:3',
      poses: ['tap1', 'tap2', 'tap3', 'tap4'],
    },
    ...locomotionSheets,
  ];

  const normPers = String(personality || '')
    .trim()
    .toLowerCase();
  const slug: TemplatePersonalitySlug | null =
    normPers === 'carinhoso'
      ? 'carinhoso'
      : normPers === 'brabo'
        ? 'brabo'
        : normPers === 'eletrico'
          ? 'eletrico'
          : normPers === 'dorminhoco' || normPers === 'preguicoso'
            ? 'dorminhoco'
            : null;

  if (slug) {
    sheets.push({
      sheet: 'personality',
      sheetKey: 'personality',
      publicBasePath: `${baseDir}/personalities/${slug}`,
      labelPt: `Folha Personalidade (${slug} · 2x2)`,
      cols: 2,
      rows: 2,
      aspectRatio: '4:3',
      poses: [...PERSONALITY_POSES[slug]],
      personalitySlug: slug,
    });
  }

  return sheets;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export const TEMPLATE_FETCH_TIMEOUT_MS = 8000;

/**
 * Auto-detects a template image under public/templates/ trying:
 *   1) <basePath>.png
 *   2) <basePath>.jpg
 *   3) <basePath>.jpeg
 * Strictly validates res.ok AND Content-Type starts with "image/" (ignoring SPA index.html 200 fallbacks),
 * enforces a short 8000ms AbortController timeout so missing/stalled assets never hang a Promise,
 * and verifies real PNG/JPEG magic bytes before returning base64 + real MIME type.
 */
export async function fetchTemplateImageWithFallback(
  publicBasePathWithoutExt: string,
  fetchFn: typeof fetch = fetch,
  timeoutMs = TEMPLATE_FETCH_TIMEOUT_MS
): Promise<LoadedTemplateAsset | null> {
  const cleanBase = publicBasePathWithoutExt.replace(/\.(png|jpe?g)$/i, '');
  const safeTimeoutMs = Math.max(50, Math.floor(timeoutMs));

  for (const candidate of TEMPLATE_EXTENSIONS) {
    const url = `${cleanBase}${candidate.ext}`;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let timer: ReturnType<typeof setTimeout> | undefined;

    try {
      const fetchAndRead = (async (): Promise<LoadedTemplateAsset | null> => {
        const response = await fetchFn(url, {
          method: 'GET',
          cache: 'no-cache',
          ...(controller ? { signal: controller.signal } : {}),
        });

        const ct = (response.headers?.get?.('content-type') || '').toLowerCase();
        if (!response.ok || !ct.startsWith('image/')) {
          // Ignore 404s and SPA HTML fallback (e.g. text/html returning index.html with 200 OK)
          return null;
        }

        const buf = await response.arrayBuffer();
        if (!buf || buf.byteLength < 64) return null;

        const bytes = new Uint8Array(buf);
        const isPng =
          bytes.length >= 8 &&
          bytes[0] === 0x89 &&
          bytes[1] === 0x50 &&
          bytes[2] === 0x4e &&
          bytes[3] === 0x47;
        const isJpeg =
          bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
        if (!isPng && !isJpeg) {
          return null;
        }

        const realMimeType: 'image/png' | 'image/jpeg' = isPng
          ? 'image/png'
          : isJpeg
            ? 'image/jpeg'
            : candidate.fallbackMime;

        return {
          base64: arrayBufferToBase64(buf),
          mimeType: realMimeType,
          url,
          extension: candidate.ext,
        };
      })().catch(() => null);

      const timeoutPromise = new Promise<null>((resolve) => {
        timer = setTimeout(() => {
          controller?.abort();
          resolve(null);
        }, safeTimeoutMs);
      });

      const resolved = await Promise.race([fetchAndRead, timeoutPromise]);
      if (resolved) {
        return resolved;
      }
    } catch {
      // Try next extension without ever leaving a Promise hanging
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  }

  return null;
}
