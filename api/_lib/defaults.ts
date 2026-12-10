import type {
  AnimalTypeId,
  CustomActionDef,
  CustomActionMotionType,
  LocomotionType,
  MoveParticleType,
  PetPalette,
  SpeciesPoseOverrides,
  SpeciesProfile,
  ToyStyle,
} from './types.js';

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
  peixe: {
    primary: '#2563EB',
    secondary: '#1D4ED8',
    accent: '#F43F5E',
    belly: '#DBEAFE',
    outline: '#0F172A',
    eyes: '#111318',
    nose: '#38BDF8',
    collar: '#38BDF8',
    pattern: 'solid',
  },
  reptil: {
    primary: '#4D7C0F',
    secondary: '#365314',
    accent: '#A3E635',
    belly: '#ECFCCB',
    outline: '#1A2E05',
    eyes: '#D97706',
    nose: '#65A30D',
    collar: '#EA580C',
    pattern: 'spotted',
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
const VALID_MOTION_TYPES = new Set<CustomActionMotionType>([
  'stationary',
  'roll',
  'hop',
  'dart',
  'fly_loop',
  'float_spin',
  'tremble',
]);
const VALID_LOCOMOTIONS = new Set<LocomotionType>([
  'quadruped',
  'hopper',
  'flyer',
  'crawler',
  'aquatic',
]);
const VALID_TOY_STYLES = new Set<ToyStyle>([
  'ball_yarn',
  'ball_tennis',
  'seed_treat',
  'bubble_orb',
  'insect_toy',
]);
const VALID_MOVE_PARTICLES = new Set<MoveParticleType>([
  'dust',
  'bubbles',
  'feathers_notes',
]);
const CUSTOM_ACTION_IDS: Array<'custom1' | 'custom2' | 'custom3'> = [
  'custom1',
  'custom2',
  'custom3',
];

const ACCESSORY_TRAIT_LABELS: Record<string, string> = {
  coleira: 'coleira com pingente visível no pescoço',
  bandana: 'bandana estilosa amarrada no pescoço',
  laco: 'laço fofo na cabeça/orelha',
  chapeu: 'chapeuzinho fofo na cabeça',
  oculos: 'óculos estilosos no rosto',
};

export function sanitizeVisualTraits(
  rawTraits: unknown,
  accessories?: string[]
): string[] {
  const result: string[] = [];
  const seen = new Set<string>();

  const pushTrait = (value: string) => {
    const clean = value.replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    result.push(clean);
  };

  if (Array.isArray(rawTraits)) {
    for (const item of rawTraits) {
      if (typeof item === 'string') {
        pushTrait(item);
      }
      if (result.length >= 10) break;
    }
  }

  // Ensure selected non-'nenhum' accessories are always reflected in visualTraits
  if (Array.isArray(accessories)) {
    for (const acc of accessories) {
      if (typeof acc !== 'string') continue;
      const cleanAcc = acc.trim().toLowerCase();
      if (!cleanAcc || cleanAcc === 'nenhum') continue;
      const alreadyMentioned = result.some((t) => t.toLowerCase().includes(cleanAcc));
      if (!alreadyMentioned && result.length < 10) {
        pushTrait(ACCESSORY_TRAIT_LABELS[cleanAcc] || acc);
      }
    }
  }

  return result;
}

export function sanitizeCustomActions(rawActions: unknown): CustomActionDef[] {
  if (!Array.isArray(rawActions)) return [];
  const sanitized: CustomActionDef[] = [];

  for (const raw of rawActions) {
    if (sanitized.length >= 3) break;
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;

    const label =
      typeof item.label === 'string' ? item.label.replace(/\s+/g, ' ').trim().slice(0, 48) : '';
    const frame1Prompt =
      typeof item.frame1Prompt === 'string'
        ? item.frame1Prompt.replace(/\s+/g, ' ').trim().slice(0, 260)
        : '';
    const frame2Prompt =
      typeof item.frame2Prompt === 'string'
        ? item.frame2Prompt.replace(/\s+/g, ' ').trim().slice(0, 260)
        : '';

    if (!label || !frame1Prompt) continue;

    const rawMotion =
      typeof item.motionType === 'string' ? item.motionType.trim().toLowerCase() : 'stationary';
    const motionType: CustomActionMotionType = VALID_MOTION_TYPES.has(
      rawMotion as CustomActionMotionType
    )
      ? (rawMotion as CustomActionMotionType)
      : 'stationary';

    const reactionText =
      typeof item.reactionText === 'string' && item.reactionText.trim().length > 0
        ? item.reactionText.replace(/\s+/g, ' ').trim().slice(0, 24)
        : '♥';

    const id = CUSTOM_ACTION_IDS[sanitized.length];
    sanitized.push({
      id,
      label,
      frame1Prompt,
      frame2Prompt: frame2Prompt || `${frame1Prompt}, playful variation frame 2`,
      motionType,
      reactionText,
      triggerOnPet: Boolean(item.triggerOnPet),
    });
  }

  return sanitized;
}

function inferLocomotionFromHint(animalType: AnimalTypeId, customLabel?: string): LocomotionType {
  if (isCatSpeciesHint(animalType, customLabel)) {
    return 'quadruped';
  }
  const hint = `${animalType || ''} ${customLabel || ''}`.toLowerCase();
  if (
    animalType === 'passaro' ||
    /(\bave\b|p[aá]ssaro|bird|calopsita|coruja|owl|periquito|papagaio|parrot|arara|can[aá]rio|pombo|morcego|bat\b|borboleta|butterfly|joaninha|ladybug|abelha|bee\b|lib[eé]lula|dragonfly|vespa|wasp|mariposa|moth|besouro|beetle|vagalume|firefly|inseto|insect|drag[aã]o|\bfada\b)/.test(
      hint
    )
  ) {
    return 'flyer';
  }
  if (
    animalType === 'peixe' ||
    /(peixe|betta|axolote|aqu[aá]tico|tubar[aã]o|golfinho|baleia|polvo|agua[- ]viva|cavalo[- ]marinho|tartaruga marinha|camar[aã]o)/.test(
      hint
    )
  ) {
    return 'aquatic';
  }
  if (
    animalType === 'reptil' ||
    /(r[eé]ptil|cobra|serpente|tartaruga|jabuti|caracol|lesma|lagarto|iguana|gecko|camale[aã]o|jacar[eé]|crocodilo|minhoca)/.test(
      hint
    )
  ) {
    return 'crawler';
  }
  if (
    animalType === 'coelho' ||
    /(coelho|sapo|\br[aã]\b|perereca|canguru|chinchila|esquilo|grilo)/.test(hint)
  ) {
    return 'hopper';
  }
  return 'quadruped';
}

const CAT_SPECIES_HINT_RE =
  /(gato|gata|gatinh[oa]|felin[oa]|cat\b|kitten|siam[eê]s|leopardad[oa]|persa|bengal|angor[aá]|sphynx|maine\s*coon|ragdoll|frajola|bichano)/i;
const DOG_SPECIES_HINT_RE =
  /(cachorr[oa]|c[aã]o|c[aã]ozinho|dog\b|puppy|golden|labrador|poodle|bulldog|pug|shih\s*tzu|yorkshire|dachshund|salsicha|pinscher|beagle|husky|spitz|border\s*collie)/i;

export function isCatSpeciesHint(
  animalType: AnimalTypeId,
  customLabel?: string,
  speciesLabel?: string
): boolean {
  if (animalType === 'gato') return true;
  if (animalType === 'cachorro') return false;
  const combined = `${animalType || ''} ${customLabel || ''} ${speciesLabel || ''}`.toLowerCase();
  if (DOG_SPECIES_HINT_RE.test(combined) && !CAT_SPECIES_HINT_RE.test(combined)) {
    return false;
  }
  return CAT_SPECIES_HINT_RE.test(combined);
}

export const MIN_SPECIES_SCALE = 0.42;
export const MAX_SPECIES_SCALE = 1.15;

const SMALL_INSECT_SCALE_RE =
  /(abelha|\bbee\b|joaninha|ladybug|borboleta|butterfly|besouro|beetle|lib[eé]lula|dragonfly|formiga|\bant\b|vespa|wasp|mariposa|moth|vagalume|firefly|grilo|cricket|inseto|insect)/i;
const TINY_ANIMAL_SCALE_RE =
  /(hamster|ratinho|camundongo|\brato\b|mouse|gerbil|periquito|parakeet|budgie|calopsita|cockatiel|can[aá]rio|canary|beija[- ]flor|passarinho|peixe|betta|\bfish\b|axolote|sapinho|\bsapo\b|\br[aã]\b|perereca|frog|tartaruguinha|caracol|lesma|gecko)/i;
const LARGE_ANIMAL_SCALE_RE =
  /(c[aã]o\s+grande|cachorro\s+grande|lobo|wolf|capivara|capybara|cavalo|horse|drag[aã]o|dragon|urso|bear|le[aã]o|lion|tigre|tiger|golden|labrador|husky|pastor|rottweiler|s[aã]o\s+bernardo|dogue|doberman|border\s*collie|alpaca|lhama)/i;
const MEDIUM_SMALL_SCALE_RE =
  /(gato|gata|gatinh[oa]|\bcat\b|coelho|rabbit|fur[aã]o|ferret|porquinho[- ]da[- ][ií]ndia|guinea\s*pig|coruja|owl|papagaio|parrot|arara|macaw|chinchila|ouri[cç]o|hedgehog)/i;

/**
 * Infers proportional screen scale (0.42..1.15) from real-world species size.
 * Metadata-only: NEVER downscales cropped 16-bit HD sprite PNGs.
 */
export function inferDefaultSpeciesScale(
  animalType: AnimalTypeId,
  customLabel?: string,
  size?: string,
  speciesLabel?: string
): number {
  const combined = `${animalType || ''} ${customLabel || ''} ${speciesLabel || ''}`.toLowerCase();
  const normSize = String(size || '').trim().toLowerCase();

  if (SMALL_INSECT_SCALE_RE.test(combined)) {
    return 0.45;
  }
  if (
    animalType === 'hamster' ||
    animalType === 'peixe' ||
    (animalType === 'passaro' && !/(coruja|owl|papagaio|parrot|arara|macaw|aguia|[aá]guia|falc[aã]o|tucano)/i.test(combined)) ||
    TINY_ANIMAL_SCALE_RE.test(combined)
  ) {
    return 0.68;
  }
  if (
    LARGE_ANIMAL_SCALE_RE.test(combined) ||
    (normSize === 'grande' && (animalType === 'cachorro' || animalType === 'outro'))
  ) {
    return 1.1;
  }
  if (
    animalType === 'gato' ||
    animalType === 'coelho' ||
    MEDIUM_SMALL_SCALE_RE.test(combined) ||
    normSize === 'pequeno'
  ) {
    return 0.95;
  }
  return 1.0;
}

export function clampSpeciesScale(rawValue: unknown, fallback: number): number {
  const num = Number(rawValue);
  const safeFallback = Math.max(
    MIN_SPECIES_SCALE,
    Math.min(MAX_SPECIES_SCALE, Number.isFinite(fallback) ? Number(fallback.toFixed(2)) : 1.0)
  );
  if (!Number.isFinite(num) || num <= 0) {
    return safeFallback;
  }
  return Math.max(MIN_SPECIES_SCALE, Math.min(MAX_SPECIES_SCALE, Number(num.toFixed(2))));
}

export function buildDefaultSpeciesProfile(
  animalType: AnimalTypeId,
  customLabel?: string,
  size?: string
): SpeciesProfile {
  const locomotion = inferLocomotionFromHint(animalType, customLabel);
  const labelClean = (customLabel || '').trim().slice(0, 48);
  const hint = `${animalType || ''} ${labelClean}`.toLowerCase();
  const defaultScale = inferDefaultSpeciesScale(animalType, labelClean, size);

  if (locomotion === 'flyer') {
    const isWingedInsect =
      /(abelha|\bbee\b|joaninha|ladybug|borboleta|butterfly|lib[eé]lula|dragonfly|vespa|wasp|mariposa|moth|besouro|beetle|vagalume|firefly|inseto|insect)/.test(
        hint
      );

    if (isWingedInsect) {
      return {
        speciesLabel: labelClean || 'Inseto Alado',
        locomotionType: 'flyer',
        anatomySummary:
          'adorable winged insect body faithful to the reference photo (e.g., fuzzy striped thorax/abdomen or glossy spotted carapace, cute curved antennae, expressive glossy eyes, tiny insect feet, and solid opaque crisp white and pale sky-blue wings fully enclosed by a solid 1px dark outline — NO bird beak, NO bird feathers, NO mammal fur, NO four dog/cat paws)',
        speedMultiplier: 1.2,
        speciesScale: defaultScale,
        canJumpHigh: true,
        toyStyle: 'seed_treat',
        toyLabelPt: 'Jogar néctar / florzinha',
        moveParticle: 'feathers_notes',
        sounds: { happy: 'BZZ! ♥', angry: 'ZRRR!', tap: 'BZZ BZZ!', action: 'ZOOOM!' },
        poseOverrides: {
          idle: 'hovering or resting cutely facing right with opaque outlined wings neatly angled on back',
          walk: 'cute little fluttering buzz-steps facing right with opaque outlined wings bobbing gently',
          run: '4-beat mid-air flying cycle with solid opaque outlined wings clearly alternating upstroke, mid-downstroke, downstroke, and mid-upstroke',
          sleep: 'curled cozy asleep with antennae relaxed, eyes gently closed, and solid opaque wings resting flat on back',
          fall: 'gliding gently downward with solid opaque outlined wings spread wide',
          screenTap: 'facing forward curiously nudging with tiny front legs and antennae (isolated body ONLY, NO glass)',
          stretch: 'stretching solid opaque outlined wings proudly upward',
          happy: 'buzzing joyfully with cheerful squinted eyes and quick opaque wing flutter',
          hiss: 'puffed feisty insect stance with angled antennae and raised opaque wings',
          jump: 'energetic upward buzz-takeoff with strong opaque wingbeat',
        },
      };
    }

    return {
      speciesLabel: labelClean || 'Ave',
      locomotionType: 'flyer',
      anatomySummary:
        'feathered bird body, expressive beak, two small perched bird feet, solid opaque folded or spread wings with crisp 1px dark outline, expressive eyes and tail feathers matching the reference photo (NO mammal fur, NO four paws, NO cat/dog ears)',
      speedMultiplier: 1.2,
      speciesScale: defaultScale,
      canJumpHigh: true,
      toyStyle: 'seed_treat',
      toyLabelPt: 'Jogar semente / petisco',
      moveParticle: 'feathers_notes',
      sounds: { happy: 'PIU! ♪', angry: 'KRAK!', tap: 'BIC BIC!', action: 'WOOSH!' },
      poseOverrides: {
        idle: 'perched calmly on both bird feet with wings neatly folded',
        walk: 'cute little perched bird hops/steps sideways along the bar with wings tucked',
        run: '4-beat full wing-flap flying cycle mid-air with solid opaque wings clearly alternating upstroke, mid-downstroke, downstroke, and mid-upstroke',
        sleep: 'puffed up round feathers perched asleep with head tucked slightly and eyes closed',
        fall: 'gliding gently downward with both solid opaque wings wide open',
        screenTap: 'facing forward curiously pecking gently with beak raised (isolated body ONLY, NO glass)',
        stretch: 'stretching one wing and tail feathers wide elegantly',
        happy: 'chirping joyfully with tiny wing flutter and happy closed eyes',
        hiss: 'feathers puffed up, wings half-raised in a feisty bird stance',
        jump: 'taking off upward with strong upward wingbeat',
      },
    };
  }

  if (locomotion === 'aquatic') {
    return {
      speciesLabel: labelClean || 'Peixe',
      locomotionType: 'aquatic',
      anatomySummary:
        'aquatic creature with smooth scales/skin, flowing dorsal, pectoral and tail fins (or gills/fins from the reference photo), bright expressive eyes (NO legs, NO paws, NO mammal fur, NO ears)',
      speedMultiplier: 0.9,
      speciesScale: defaultScale,
      canJumpHigh: false,
      toyStyle: 'bubble_orb',
      toyLabelPt: 'Soltar bolhas de ar',
      moveParticle: 'bubbles',
      sounds: { happy: 'BLUB! ♥', angry: 'SPLASH!', tap: 'BLUB!', action: 'WHOOSH!' },
      poseOverrides: {
        idle: 'gently floating suspended horizontally with soft undulating tail fin',
        walk: 'graceful gentle swimming fin strokes gliding forward horizontally',
        run: 'fast darting underwater swim with sleek tucked fins and rapid tail swish',
        sleep: 'calmly floating still with gently closed eyes and relaxed fins',
        fall: 'floating serenely drifting smoothly in water with fins spread',
        screenTap: 'facing viewer curiously pressing mouth gently forward (isolated body ONLY, NO aquarium glass or frame)',
        stretch: 'flaring all fins wide proudly in a graceful curve',
        happy: 'joyful wriggling swim with sparkling happy eyes and flared fins',
        hiss: 'flaring gill covers and fins boldly in a feisty underwater display',
        jump: 'quick playful upward water dart curving through the air',
      },
    };
  }

  if (locomotion === 'crawler') {
    const isSlow = /(tartaruga|jabuti|caracol|lesma)/.test(hint);
    const isSnake = /(cobra|serpente|minhoca)/.test(hint);
    return {
      speciesLabel: labelClean || (isSnake ? 'Cobra' : 'Réptil'),
      locomotionType: 'crawler',
      anatomySummary: isSnake
        ? 'limbless scaled snake body with elongated flexible coils, smooth patterned scales, expressive eyes and forked tongue (NO legs, NO paws, NO fur, NO ears)'
        : 'reptile/crawler anatomy faithful to reference photo (shell or textured scales, low sturdy body, short clawed feet or foot, expressive eyes, NO mammal fur or cat ears)',
      speedMultiplier: isSlow ? 0.45 : 0.72,
      speciesScale: defaultScale,
      canJumpHigh: false,
      toyStyle: 'insect_toy',
      toyLabelPt: 'Soltar inseto / petisco',
      moveParticle: 'dust',
      sounds: {
        happy: isSnake ? 'SSS ♥' : '♥',
        angry: isSnake ? 'SZZZ!' : 'HISS!',
        tap: 'TOC TOC!',
        action: 'SNAP!',
      },
      poseOverrides: {
        idle: isSnake
          ? 'coiled neatly low on the ground with head raised alertly'
          : 'resting low on the ground with alert bright eyes',
        walk: isSnake
          ? 'smooth low S-curve slithering cycle across the ground'
          : 'steady low crawling stride close to the ground',
        run: isSnake
          ? 'fast undulating slither darting forward low to ground'
          : 'determined quick scurrying crawl close to ground',
        sleep: isSnake
          ? 'coiled tightly into a peaceful resting spiral with eyes closed'
          : 'tucked cozily low (or inside shell if shelled) with eyes peacefully closed',
        fall: 'bracing calmly mid-air keeping body compact and balanced',
        screenTap: 'facing forward lifting head curiously to nudge front (isolated body ONLY, NO glass)',
        stretch: 'extending neck and body long and relaxed close to ground',
        happy: 'cheerful head bob with happy squinted eyes',
        hiss: 'coiled/puffed defensive hiss stance with fierce cute eyes',
        jump: 'quick playful forward lunge/peek low to the ground',
      },
    };
  }

  if (locomotion === 'hopper') {
    return {
      speciesLabel: labelClean || (animalType === 'coelho' ? 'Coelho' : 'Saltador'),
      locomotionType: 'hopper',
      anatomySummary:
        'faithful anatomy from the reference photo with strong hind legs built for hopping, expressive face, ears/skin/fur matching the photo accurately',
      speedMultiplier: 1.05,
      speciesScale: defaultScale,
      canJumpHigh: true,
      toyStyle: 'seed_treat',
      toyLabelPt: 'Jogar petisco / bolinha',
      moveParticle: 'dust',
      sounds: { happy: 'BOING! ♥', angry: 'THUMP!', tap: 'PAT PAT!', action: 'BOING!' },
      poseOverrides: {
        walk: 'cute rhythmic hopping stride pushing off with strong hind legs',
        run: 'energetic rapid bounding hops mid-air and landing',
        jump: 'high joyful springy leap with hind legs fully extended',
      },
    };
  }

  const isCat = isCatSpeciesHint(animalType, labelClean);
  const isDog = !isCat && (animalType === 'cachorro' || DOG_SPECIES_HINT_RE.test(hint));
  return {
    speciesLabel:
      labelClean || (isDog ? 'Cachorro' : isCat ? 'Gato' : animalType === 'hamster' ? 'Hamster' : 'Pet'),
    locomotionType: 'quadruped',
    anatomySummary:
      'faithful quadruped/companion anatomy matching the reference photo (exact body shape, coat/skin texture, limbs, ears/head features, and tail from the photo)',
    speedMultiplier: 1.0,
    speciesScale: defaultScale,
    canJumpHigh: true,
    toyStyle: isDog ? 'ball_tennis' : 'ball_yarn',
    toyLabelPt: isDog
      ? 'Jogar bolinha de tênis'
      : isCat
        ? 'Jogar bolinha de lã'
        : 'Jogar bolinha',
    moveParticle: 'dust',
    sounds: {
      happy: isDog ? 'AU! ♥' : isCat ? 'PURR! ♥' : '♥',
      angry: 'GRRR!',
      tap: 'TOC TOC!',
      action: isDog ? 'BOOP!' : 'POW!',
    },
    poseOverrides: {},
  };
}

export function sanitizeSpeciesProfile(
  rawProfile: unknown,
  animalType: AnimalTypeId,
  customLabel?: string,
  size?: string,
  topLevelScale?: unknown
): SpeciesProfile {
  const fallback = buildDefaultSpeciesProfile(animalType, customLabel, size);
  if (!rawProfile || typeof rawProfile !== 'object') {
    return {
      ...fallback,
      speciesScale: clampSpeciesScale(
        topLevelScale,
        fallback.speciesScale ?? inferDefaultSpeciesScale(animalType, customLabel, size)
      ),
    };
  }

  const raw = rawProfile as Record<string, unknown>;
  const cleanStr = (v: unknown, maxLen: number, fb: string): string =>
    typeof v === 'string' && v.trim().length > 0
      ? v.replace(/\s+/g, ' ').trim().slice(0, maxLen)
      : fb;

  const rawLoco = typeof raw.locomotionType === 'string' ? raw.locomotionType.trim().toLowerCase() : '';
  const locomotionType: LocomotionType = VALID_LOCOMOTIONS.has(rawLoco as LocomotionType)
    ? (rawLoco as LocomotionType)
    : fallback.locomotionType;

  const resolvedSpeciesLabel = cleanStr(raw.speciesLabel, 48, fallback.speciesLabel);

  // Rebuild fallback for the detected locomotion so defaults stay coherent when animalType === 'outro'
  const locoFallback =
    locomotionType !== fallback.locomotionType
      ? buildDefaultSpeciesProfile(
          locomotionType === 'flyer'
            ? 'passaro'
            : locomotionType === 'aquatic'
              ? 'peixe'
              : locomotionType === 'crawler'
                ? 'reptil'
                : locomotionType === 'hopper'
                  ? 'coelho'
                  : animalType,
          resolvedSpeciesLabel
        )
      : fallback;

  const rawSpeed = Number(raw.speedMultiplier);
  const speedMultiplier = Number.isFinite(rawSpeed)
    ? Math.max(0.35, Math.min(1.35, Number(rawSpeed.toFixed(2))))
    : locoFallback.speedMultiplier;

  const inferredScale = inferDefaultSpeciesScale(
    animalType,
    customLabel,
    size,
    resolvedSpeciesLabel
  );
  const speciesScale = clampSpeciesScale(
    raw.speciesScale !== undefined ? raw.speciesScale : topLevelScale,
    inferredScale
  );

  const isCat = isCatSpeciesHint(animalType, customLabel, resolvedSpeciesLabel);
  const rawToyStyle = typeof raw.toyStyle === 'string' ? raw.toyStyle.trim().toLowerCase() : '';
  const toyStyle: ToyStyle = isCat
    ? 'ball_yarn'
    : VALID_TOY_STYLES.has(rawToyStyle as ToyStyle)
      ? (rawToyStyle as ToyStyle)
      : locoFallback.toyStyle;

  const toyLabelPt = isCat
    ? 'Jogar bolinha de lã'
    : cleanStr(raw.toyLabelPt, 48, locoFallback.toyLabelPt);

  const rawParticle =
    typeof raw.moveParticle === 'string' ? raw.moveParticle.trim().toLowerCase() : '';
  const moveParticle: MoveParticleType = VALID_MOVE_PARTICLES.has(rawParticle as MoveParticleType)
    ? (rawParticle as MoveParticleType)
    : locoFallback.moveParticle;

  const rawSounds =
    raw.sounds && typeof raw.sounds === 'object' ? (raw.sounds as Record<string, unknown>) : {};
  const sounds = {
    happy: cleanStr(rawSounds.happy, 20, locoFallback.sounds.happy),
    angry: cleanStr(rawSounds.angry, 20, locoFallback.sounds.angry),
    tap: cleanStr(rawSounds.tap, 20, locoFallback.sounds.tap),
    action: cleanStr(rawSounds.action, 20, locoFallback.sounds.action),
  };

  const rawOverrides =
    raw.poseOverrides && typeof raw.poseOverrides === 'object'
      ? (raw.poseOverrides as Record<string, unknown>)
      : {};
  const poseOverrides: SpeciesPoseOverrides = { ...locoFallback.poseOverrides };
  const overrideKeys: Array<keyof SpeciesPoseOverrides> = [
    'idle',
    'walk',
    'run',
    'sleep',
    'fall',
    'screenTap',
    'stretch',
    'happy',
    'hiss',
    'jump',
  ];
  for (const key of overrideKeys) {
    if (typeof rawOverrides[key] === 'string' && rawOverrides[key]!.trim().length > 0) {
      poseOverrides[key] = (rawOverrides[key] as string).replace(/\s+/g, ' ').trim().slice(0, 220);
    }
  }

  return {
    speciesLabel: resolvedSpeciesLabel,
    locomotionType,
    anatomySummary: cleanStr(raw.anatomySummary, 340, locoFallback.anatomySummary),
    speedMultiplier,
    speciesScale,
    canJumpHigh:
      typeof raw.canJumpHigh === 'boolean' ? raw.canJumpHigh : locoFallback.canJumpHigh,
    toyStyle,
    toyLabelPt,
    moveParticle,
    sounds,
    poseOverrides,
  };
}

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

export function splitDuoCombinedName(rawName: string): [string, string] | null {
  const cleaned = String(rawName || '').trim();
  if (!cleaned) return null;
  const separators = [/\s*&\s*/, /\s*\+\s*/, /\s*\/\s*/, /\s+e\s+/i, /\s*,\s*/];
  for (const sep of separators) {
    const parts = cleaned
      .split(sep)
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
    if (parts.length >= 2) {
      return [parts[0].slice(0, 60), parts.slice(1).join(' ').slice(0, 60)];
    }
  }
  return null;
}

export function resolveBackendOrderPetsForDuo<T extends { name: string }>(
  packageType: 'individual' | 'duo' | undefined,
  pets: T[]
): T[] {
  if (!Array.isArray(pets) || pets.length === 0) return [];
  if (packageType !== 'duo') {
    return [{ ...pets[0], name: (pets[0].name || 'PixelPet').trim() || 'PixelPet' }];
  }

  const first = pets[0];
  const second = pets[1];
  const firstName = (first?.name || '').trim();
  const secondName = (second?.name || '').trim();

  if (second && secondName) {
    const splitFirst = splitDuoCombinedName(firstName);
    const normalizedFirstName =
      splitFirst && splitFirst[1].toLowerCase() === secondName.toLowerCase()
        ? splitFirst[0]
        : firstName || 'Pet 1';
    return [
      { ...first, name: normalizedFirstName },
      { ...second, name: secondName },
    ];
  }

  const split = splitDuoCombinedName(firstName);
  const resolvedPet1Name = split ? split[0] : firstName || 'Pet 1';
  const resolvedPet2Name = split ? split[1] : `${resolvedPet1Name} 2`;

  return [
    { ...first, name: resolvedPet1Name },
    second ? { ...second, name: resolvedPet2Name } : { ...first, name: resolvedPet2Name },
  ];
}

