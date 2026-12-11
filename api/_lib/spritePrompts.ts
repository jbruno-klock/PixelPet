import type {
  BackendPetInput,
  CustomActionDef,
  PersonalityId,
  PetPalette,
  SpeciesProfile,
  SpriteSheetKind,
} from './types.js';
import { buildDefaultSpeciesProfile } from './defaults.js';
import {
  getTemplateSheetSpecByKey,
  isTemplateSheetKind,
  resolveTemplateArchetype,
  type DuoPairKey,
  type TemplateArchetypeId,
  type TemplateSheetSpec,
} from './poseTemplates.js';
import {
  buildStrictAccessoryPromptDirective,
  resolvePetSelectedAccessoryNames,
} from './storeCatalog.js';

export const CHROMA_BG_HEX = '#FF00FF';
export const NEUTRAL_ANCHOR_HEX = '#E6E6E6';

export const WINGED_SPECIES_MANDATORY_RULE =
  'Wings MUST be drawn as solid opaque pixel art (crisp white and pale sky-blue shading) fully enclosed by a solid 1px dark outline, clearly attached to the back. NO translucent/alpha-blended wings, NO blurry wing motion streaks, NO thin disconnected 1px floating lines.';

export const STRICT_DIRECTION_LOCK_RULE =
  'STRICT DIRECTION LOCK: EVERY SINGLE FRAME of walk1..4 and run1..4 MUST be in STRICT 90-DEGREE SIDE PROFILE FACING RIGHT (head, snout, eyes, body, and flight direction pointing strictly to the RIGHT edge of each cell). NEVER face left, NEVER look toward the camera/viewer, NEVER turn the head back, NEVER alternate left/right between frames.';

export const FLYER_DIRECTION_LOCK_RULE =
  'The insect/bird body MUST remain strictly facing RIGHT in all 4 flight frames (head on the right, stinger/tail on the left). ONLY the wings cycle up -> mid-down -> down -> mid-up, with a subtle 2px body bob. NEVER flip the bee horizontally or show front/back views in run1..4.';

export const QUADRUPED_HIND_LEG_PROHIBITION =
  'CRITICAL: Both BACK LEGS must visibly swing forward and backward just as wide as the front legs. NEVER keep the hind legs frozen in the same angle across frames. NEVER reuse a sitting pose in walk1..4.';

export const QUADRUPED_ANTI_POSE_BLEED_RULE =
  "CRITICAL IDENTITY vs POSE RULE: Extract ONLY the pet's species, breed, coat colors, spots/stripes markings, ear shape, face, eye color, and tail pattern from the user photo. COMPLETELY IGNORE the sitting, crouched, or curled body posture and camera angle of the user photo. Redraw the pet from scratch in the exact target anatomical pose required for each cell.";

export const QUADRUPED_STANDING_WALK_RULE =
  'ALL 4 WALK FRAMES (walk1, walk2, walk3, walk4) MUST BE FULL STANDING QUADRUPED SIDE PROFILES FACING RIGHT — body horizontal and elevated high off the ground on all four extended legs, hips raised, with CLEAR EMPTY BACKGROUND SPACE (daylight) visible underneath the belly between the front legs and hind legs. ABSOLUTELY NEVER sitting on its rump/haunches, NEVER crouched low, NEVER just lifting one front paw while seated!';

export const QUADRUPED_GALLOP_ANTI_SUPERMAN_RULE =
  'NEVER repeat the same pose across run1, run2, run3! NEVER draw the pet flat on its belly like a rug or flying horizontally like Superman with stiff straight legs. The torso MUST stay elevated at running height with clear leg joints bending underneath the body, and each of the 4 frames must have a noticeably different silhouette:';

export const QUADRUPED_ANCHOR_STYLE_ONLY_RULE =
  'CRITICAL ANCHOR USAGE (STYLE & COLORS ONLY — NEVER COPY SITTING POSE): Use the attached Sheet 1 visual reference strictly to preserve 16-bit HD pixel art style, coat/fur colors, markings, face, eye color, and proportions. NEVER copy the sitting pose of idle1/idle2 into run1..4, sprint, jump, crouch, stalk, sleep1..2, bite, hiss, scratch, flip, or spin_jump!';

export const MANDATORY_LEFT_TO_RIGHT_ANATOMY_RULE =
  "MANDATORY LEFT-TO-RIGHT ANATOMY IN EVERY SINGLE CELL: The pet's HEAD and NOSE must ALWAYS be on the RIGHT side of the cell, and the pet's TAIL must ALWAYS be on the LEFT side of the cell. Check all 4 cells (walk1, walk2, walk3, walk4): ZERO cells may face left!";

export const MANDATORY_LEFT_TO_RIGHT_GALLOP_RULE =
  "MANDATORY LEFT-TO-RIGHT ANATOMY IN EVERY SINGLE CELL: The pet's HEAD and NOSE must ALWAYS be on the RIGHT side of the cell, and the pet's TAIL must ALWAYS be on the LEFT side of the cell. Check all 4 cells (run1, run2, run3, run4): ZERO cells may face left!";

export const SINGLE_PET_PER_CELL_RULE =
  'STRICTLY ONE SINGLE ANIMAL per cell, NEVER draw two pets hugging or duplicate characters.';

export const GALLOP_2X2_DIFFERENTIATION_RULE =
  'ALL 4 CELLS MUST HAVE VISIBLY DIFFERENT LEG POSITIONS AND SPINE ANGLES. NEVER repeat the same pose in run2 and run3. NEVER draw a calm walking pose in run1. NEVER draw a sitting pose.';

const WINGED_SPECIES_RE =
  /(abelha|\bbee\b|joaninha|ladybug|borboleta|butterfly|lib[eé]lula|dragonfly|vespa|wasp|mariposa|moth|besouro|beetle|vagalume|firefly|inseto|insect|\bave\b|p[aá]ssaro|bird|calopsita|cockatiel|coruja|owl|periquito|parakeet|papagaio|parrot|arara|macaw|can[aá]rio|canary|pombo|pigeon|morcego|\bbat\b|drag[aã]o|dragon|\bfada\b|fairy|wing|asa)/i;

export function isWingedSpecies(params: {
  animalType?: string;
  customAnimalLabel?: string;
  speciesProfile?: SpeciesProfile;
  description?: string;
  characterSheet?: string;
}): boolean {
  if (params.speciesProfile?.locomotionType === 'flyer') return true;
  if (params.animalType === 'passaro') return true;
  const combined = [
    params.animalType || '',
    params.customAnimalLabel || '',
    params.speciesProfile?.speciesLabel || '',
    params.speciesProfile?.anatomySummary || '',
    params.description || '',
    params.characterSheet || '',
  ].join(' ');
  return WINGED_SPECIES_RE.test(combined);
}

export interface SheetPoseSpec {
  name: string;
  promptHint: string;
}

export interface SheetGridSpec {
  sheet: SpriteSheetKind;
  title: string;
  cols: number;
  rows: number;
  aspectRatio: '4:3' | '16:9';
  poses: SheetPoseSpec[];
}

function buildPrimaryPoses(speciesProfile?: SpeciesProfile): SheetPoseSpec[] {
  const ov = speciesProfile?.poseOverrides || {};
  const loco = speciesProfile?.locomotionType || 'quadruped';

  if (loco === 'flyer') {
    const idleBase =
      ov.idle || 'perched or hovering calmly facing right with solid opaque outlined wings neatly folded';
    const walkBase =
      ov.walk || 'cute small hop/step or gentle buzz-glide facing right with solid opaque outlined wings tucked';
    const happyBase =
      ov.happy || 'cheerful happy pose facing right with squinted smiling eyes and fluttering opaque outlined wings';
    const stretchBase =
      ov.stretch || 'stretching solid opaque outlined wings gracefully facing right';
    return [
      { name: 'idle1', promptHint: `${idleBase}, bright alert eyes open` },
      { name: 'idle2', promptHint: `${idleBase}, gentle blinking eyes closed` },
      { name: 'idle3', promptHint: `${idleBase}, cute curious head tilt` },
      { name: 'sit_front', promptHint: 'resting calmly facing slightly toward viewer, warm adorable expression' },
      { name: 'walk1', promptHint: `STRICT 90-DEGREE SIDE PROFILE FACING RIGHT (head on right, tail/stinger on left) — ${walkBase}, frame 1 step forward, NEVER look at camera or flip left` },
      { name: 'walk2', promptHint: `STRICT 90-DEGREE SIDE PROFILE FACING RIGHT (head on right, tail/stinger on left) — ${walkBase}, frame 2 tiny mid-hop lift, NEVER look at camera or flip left` },
      { name: 'walk3', promptHint: `STRICT 90-DEGREE SIDE PROFILE FACING RIGHT (head on right, tail/stinger on left) — ${walkBase}, frame 3 alternate step/bob, NEVER look at camera or flip left` },
      { name: 'walk4', promptHint: `STRICT 90-DEGREE SIDE PROFILE FACING RIGHT (head on right, tail/stinger on left) — ${walkBase}, frame 4 landing neatly balanced, NEVER look at camera or flip left` },
      { name: 'happy1', promptHint: `${happyBase}, pose 1` },
      { name: 'happy2', promptHint: `${happyBase}, pose 2 excited bounce celebrating` },
      { name: 'happy3', promptHint: `${happyBase}, pose 3 affectionate cozy happy pose` },
      { name: 'stretch1', promptHint: `${stretchBase}, facing right` },
    ];
  }

  if (loco === 'aquatic') {
    const idleBase = ov.idle || 'floating horizontally facing right with gentle undulating fins';
    const walkBase = ov.walk || 'graceful gentle horizontal swimming fin strokes facing right';
    const happyBase = ov.happy || 'joyful playful swim wiggle facing right with sparkling happy eyes';
    const stretchBase = ov.stretch || 'flaring dorsal and tail fins wide gracefully facing right';
    return [
      { name: 'idle1', promptHint: `${idleBase}, bright alert eyes open` },
      { name: 'idle2', promptHint: `${idleBase}, gentle blink and soft fin drift` },
      { name: 'idle3', promptHint: `${idleBase}, curious slight upward tilt` },
      { name: 'sit_front', promptHint: 'floating calmly facing slightly toward viewer, cute expressive eyes' },
      { name: 'walk1', promptHint: `STRICT 90-DEGREE SIDE PROFILE FACING RIGHT — ${walkBase}, frame 1 tail fin sweeping left, NEVER face left or camera` },
      { name: 'walk2', promptHint: `STRICT 90-DEGREE SIDE PROFILE FACING RIGHT — ${walkBase}, frame 2 body smoothly gliding straight, NEVER face left or camera` },
      { name: 'walk3', promptHint: `STRICT 90-DEGREE SIDE PROFILE FACING RIGHT — ${walkBase}, frame 3 tail fin sweeping right, NEVER face left or camera` },
      { name: 'walk4', promptHint: `STRICT 90-DEGREE SIDE PROFILE FACING RIGHT — ${walkBase}, frame 4 pectoral fins stroking smoothly, NEVER face left or camera` },
      { name: 'happy1', promptHint: `${happyBase}, frame 1 cheerful upward curve` },
      { name: 'happy2', promptHint: `${happyBase}, frame 2 excited fin flare` },
      { name: 'happy3', promptHint: `${happyBase}, frame 3 affectionate happy float` },
      { name: 'stretch1', promptHint: `${stretchBase}` },
    ];
  }

  if (loco === 'crawler') {
    const idleBase = ov.idle || 'resting compactly on the ground in a neat curled S-shape facing right with alert bright eyes';
    const walkBase = ov.walk || 'compact sinusoidal S-wave crawling/slithering cycle facing right fitting inside ~65% of cell width';
    const happyBase = ov.happy || 'happy cheerful head bob in compact curled posture facing right with bright smiling eyes';
    const stretchBase = ov.stretch || 'compact curved upward neck stretch fitting comfortably inside ~65% of cell width';
    return [
      { name: 'idle1', promptHint: `${idleBase}, eyes open` },
      { name: 'idle2', promptHint: `${idleBase}, gentle blinking eyes closed` },
      { name: 'idle3', promptHint: `${idleBase}, curious slight head tilt` },
      { name: 'sit_front', promptHint: 'compact curled body resting low facing slightly toward viewer with adorable friendly expression' },
      { name: 'walk1', promptHint: `STRICT 90-DEGREE SIDE PROFILE FACING RIGHT — ${walkBase}, frame 1 forward S-wave crest near head, NEVER face left or stretch to cell edges` },
      { name: 'walk2', promptHint: `STRICT 90-DEGREE SIDE PROFILE FACING RIGHT — ${walkBase}, frame 2 mid-body S-wave shift, NEVER face left or stretch to cell edges` },
      { name: 'walk3', promptHint: `STRICT 90-DEGREE SIDE PROFILE FACING RIGHT — ${walkBase}, frame 3 rear S-wave push, NEVER face left or stretch to cell edges` },
      { name: 'walk4', promptHint: `STRICT 90-DEGREE SIDE PROFILE FACING RIGHT — ${walkBase}, frame 4 compact coil recovery, NEVER face left or stretch to cell edges` },
      { name: 'happy1', promptHint: `${happyBase}, pose 1` },
      { name: 'happy2', promptHint: `${happyBase}, pose 2 excited lifted head` },
      { name: 'happy3', promptHint: `${happyBase}, pose 3 affectionate cozy smile` },
      { name: 'stretch1', promptHint: `${stretchBase}` },
    ];
  }

  const idleHint = ov.idle ? ` (${ov.idle})` : '';
  const walkHint = ov.walk ? ` (${ov.walk})` : '';
  const happyHint = ov.happy ? ` (${ov.happy})` : '';
  const stretchHint = ov.stretch ? ` (${ov.stretch})` : '';

  return [
    { name: 'idle1', promptHint: `resting/sitting calmly facing right, bright alert eyes open${idleHint}` },
    { name: 'idle2', promptHint: `resting/sitting calmly facing right, gentle blinking eyes closed${idleHint}` },
    { name: 'idle3', promptHint: `resting/sitting calmly facing right, cute slight head tilt${idleHint}` },
    { name: 'sit_front', promptHint: 'resting/sitting calmly facing slightly toward viewer, warm adorable smile' },
    {
      name: 'walk1',
      promptHint: `STRICT 90-DEGREE SIDE PROFILE FACING RIGHT (HEAD & NOSE on RIGHT, TAIL on LEFT, wider than tall, NEVER sitting, NEVER facing left) — FULL STANDING wide stride A: front-left leg reaching forward, front-right leg angled back; HIND-RIGHT leg stepping forward under belly, HIND-LEFT leg stretched backward. Clear empty background gap (daylight) under belly${walkHint}`,
    },
    {
      name: 'walk2',
      promptHint: `STRICT 90-DEGREE SIDE PROFILE FACING RIGHT (HEAD & NOSE on RIGHT, TAIL on LEFT, wider than tall, NEVER sitting, NEVER facing left) — FULL STANDING passing A: front-left leg vertical supporting weight, front-right paw lifted bent forward; HIND-RIGHT leg vertical under hip, HIND-LEFT hind paw lifted mid-stride. Body elevated with clear gap under belly${walkHint}`,
    },
    {
      name: 'walk3',
      promptHint: `STRICT 90-DEGREE SIDE PROFILE FACING RIGHT (HEAD & NOSE on RIGHT, TAIL on LEFT, wider than tall, NEVER sitting, NEVER facing left) — FULL STANDING wide stride B: front-right leg reaching forward, front-left leg angled back; HIND-LEFT leg stepping forward under belly, HIND-RIGHT leg stretched backward. Clear empty background gap (daylight) under belly${walkHint}`,
    },
    {
      name: 'walk4',
      promptHint: `STRICT 90-DEGREE SIDE PROFILE FACING RIGHT (HEAD & NOSE on RIGHT, TAIL on LEFT, wider than tall, NEVER sitting, NEVER facing left!) — FULL STANDING passing B: front-right leg vertical supporting weight, front-left paw lifted bent forward; HIND-LEFT leg vertical under hip, HIND-RIGHT hind paw lifted mid-stride. Body elevated with clear gap under belly${walkHint}`,
    },
    { name: 'happy1', promptHint: `happy joyful pose facing right, cheerful squinted smiling eyes${happyHint}` },
    { name: 'happy2', promptHint: `excited happy bounce pose, beaming expression${happyHint}` },
    { name: 'happy3', promptHint: `affectionate content smiling pose${happyHint}` },
    {
      name: 'stretch1',
      promptHint: `Classic downward-dog morning stretch facing right (head on right, tail on left) — front paws extended far forward low to the floor, chest low, hind legs tall and rump raised high with tail curled up${stretchHint}`,
    },
  ];
}

function buildGallopPoses(speciesProfile?: SpeciesProfile): SheetPoseSpec[] {
  const runHint = speciesProfile?.poseOverrides?.run ? ` (${speciesProfile.poseOverrides.run})` : '';
  return [
    {
      name: 'run1',
      promptHint: `Top-Left = run1 (DRIVE / PUSH-OFF) — STRICT 90-DEGREE SIDE PROFILE FACING RIGHT (HEAD & NOSE on RIGHT, TAIL on LEFT): Hind paws planted on the bottom line pushing hard backward; body angled slightly upward; front legs lifted high reaching forward; tail stretched straight back. Distinct silhouette #1 (NEVER a calm walking pose, NEVER flat Superman)${runHint}`,
    },
    {
      name: 'run2',
      promptHint: `Top-Right = run2 (FULL AIRBORNE LEAP) — STRICT 90-DEGREE SIDE PROFILE FACING RIGHT (HEAD & NOSE on RIGHT, TAIL on LEFT): Classic full gallop extension — front legs stretched far forward-down, hind legs kicked far backward, body stretched horizontally with generous empty space under the belly (NOT flat on the floor, NOT standing upright). Distinct silhouette #2${runHint}`,
    },
    {
      name: 'run3',
      promptHint: `Bottom-Left = run3 (FRONT CATCH / LANDING) — STRICT 90-DEGREE SIDE PROFILE FACING RIGHT (HEAD & NOSE on RIGHT, TAIL on LEFT): Front paws firmly planted on the bottom line taking the weight; hind quarters raised higher as hind legs swing forward under the belly toward the front paws. Distinct silhouette #3 (NEVER repeat run2)${runHint}`,
    },
    {
      name: 'run4',
      promptHint: `Bottom-Right = run4 (TIGHT COILED SPRING) — STRICT 90-DEGREE SIDE PROFILE FACING RIGHT (HEAD & NOSE on RIGHT, TAIL on LEFT): Back visibly arched upward in a tight curve; front paws tucked backward and hind paws tucked forward CROSSING underneath the belly near the ground, ready to spring into run1 (NEVER sitting upright on its butt!). Distinct silhouette #4${runHint}`,
    },
  ];
}

function buildSecondaryPoses(speciesProfile?: SpeciesProfile): SheetPoseSpec[] {
  const ov = speciesProfile?.poseOverrides || {};
  const loco = speciesProfile?.locomotionType || 'quadruped';

  if (loco === 'flyer') {
    const sleepBase = ov.sleep || 'cozy peacefully asleep with eyes gently closed and solid opaque outlined wings resting neatly';
    const jumpBase = ov.jump || 'energetic upward takeoff with strong opaque outlined wingbeat';
    return [
      {
        name: 'run1',
        promptHint:
          'STRICT 90-DEGREE SIDE PROFILE FACING RIGHT (head on the right, stinger/tail on the left, subtle 2px body bob, NEVER flip horizontally or show front/back views), 4-beat flight cycle, body centered in cell with wide clear #FF00FF margin around wings — upstroke: solid opaque outlined wings spread wide upward above the back',
      },
      {
        name: 'run2',
        promptHint:
          'STRICT 90-DEGREE SIDE PROFILE FACING RIGHT (head on the right, stinger/tail on the left, subtle 2px body bob, NEVER flip horizontally or show front/back views), 4-beat flight cycle, body centered in cell with wide clear #FF00FF margin around wings — mid-downstroke: solid opaque outlined wings sweeping halfway down',
      },
      {
        name: 'run3',
        promptHint:
          'STRICT 90-DEGREE SIDE PROFILE FACING RIGHT (head on the right, stinger/tail on the left, subtle 2px body bob, NEVER flip horizontally or show front/back views), 4-beat flight cycle, body centered in cell with wide clear #FF00FF margin around wings — downstroke: solid opaque outlined wings spread wide downward below body level',
      },
      {
        name: 'run4',
        promptHint:
          'STRICT 90-DEGREE SIDE PROFILE FACING RIGHT (head on the right, stinger/tail on the left, subtle 2px body bob, NEVER flip horizontally or show front/back views), 4-beat flight cycle, body centered in cell with wide clear #FF00FF margin around wings — mid-upstroke: solid opaque outlined wings lifting halfway back up',
      },
      { name: 'crouch', promptHint: 'crouched low ready to take off facing right, intense curious eyes' },
      { name: 'stalk', promptHint: 'leaning forward curiously facing right peering closely' },
      { name: 'jump', promptHint: `${jumpBase}, facing right` },
      { name: 'sprint', promptHint: 'sleek high-speed swooping flight facing right, solid opaque outlined wings angled back' },
      { name: 'sleep1', promptHint: `${sleepBase}, calm resting breath` },
      { name: 'sleep2', promptHint: `${sleepBase}, gentle breathing rise` },
      { name: 'stretch2', promptHint: ov.stretch || 'both solid opaque outlined wings raised in a proud stretch facing right' },
      { name: 'grab', promptHint: 'gently held mid-air looking surprised with tiny feet tucked and solid opaque outlined wings fluttering slightly' },
    ];
  }

  if (loco === 'aquatic') {
    const runBase = ov.run || 'fast sleek darting underwater swim facing right';
    const sleepBase = ov.sleep || 'calmly floating horizontally asleep with eyes gently closed and relaxed fins';
    const jumpBase = ov.jump || 'playful curved upward dart through water facing right';
    return [
      { name: 'run1', promptHint: `STRICT 90-DEGREE SIDE PROFILE FACING RIGHT — ${runBase}, frame 1 sleek forward thrust` },
      { name: 'run2', promptHint: `STRICT 90-DEGREE SIDE PROFILE FACING RIGHT — ${runBase}, frame 2 tail fin snapped powerfully left` },
      { name: 'run3', promptHint: `STRICT 90-DEGREE SIDE PROFILE FACING RIGHT — ${runBase}, frame 3 streamlined glide burst` },
      { name: 'run4', promptHint: `STRICT 90-DEGREE SIDE PROFILE FACING RIGHT — ${runBase}, frame 4 tail fin snapped powerfully right` },
      { name: 'crouch', promptHint: 'poised still hovering intently facing right ready to dart' },
      { name: 'stalk', promptHint: 'slow stealthy horizontal underwater glide facing right with curious eyes' },
      { name: 'jump', promptHint: `${jumpBase}` },
      { name: 'sprint', promptHint: 'maximum-speed streamlined underwater dash facing right with fins swept back' },
      { name: 'sleep1', promptHint: `${sleepBase}, frame 1` },
      { name: 'sleep2', promptHint: `${sleepBase}, frame 2 gentle drift` },
      { name: 'stretch2', promptHint: ov.stretch || 'full graceful fin-flaring curve stretch facing right' },
      { name: 'grab', promptHint: 'gently lifted floating mid-air with cute surprised expression and spread fins' },
    ];
  }

  if (loco === 'crawler') {
    const runBase = ov.run || 'quick energetic low crawling/slithering dash facing right close to ground';
    const sleepBase = ov.sleep || 'peacefully coiled up or tucked cozy asleep on the ground with eyes closed';
    const jumpBase = ov.jump || 'quick animated forward lunge/peek low to the ground facing right';
    return [
      { name: 'run1', promptHint: `STRICT 90-DEGREE SIDE PROFILE FACING RIGHT — ${runBase}, frame 1` },
      { name: 'run2', promptHint: `STRICT 90-DEGREE SIDE PROFILE FACING RIGHT — ${runBase}, frame 2` },
      { name: 'run3', promptHint: `STRICT 90-DEGREE SIDE PROFILE FACING RIGHT — ${runBase}, frame 3` },
      { name: 'run4', promptHint: `STRICT 90-DEGREE SIDE PROFILE FACING RIGHT — ${runBase}, frame 4` },
      { name: 'crouch', promptHint: 'hunkered down low and alert facing right' },
      { name: 'stalk', promptHint: 'slow stealthy creeping glide close to the ground facing right' },
      { name: 'jump', promptHint: `${jumpBase}` },
      { name: 'sprint', promptHint: 'determined fast low scurrying/slithering burst facing right' },
      { name: 'sleep1', promptHint: `${sleepBase}, frame 1` },
      { name: 'sleep2', promptHint: `${sleepBase}, frame 2 gentle breathing rise` },
      { name: 'stretch2', promptHint: ov.stretch || 'extending head and body upward proudly in a cozy stretch' },
      { name: 'grab', promptHint: 'gently lifted mid-air looking surprised with compact balanced body' },
    ];
  }

  const runHint = ov.run ? ` (${ov.run})` : '';
  const sleepHint = ov.sleep ? ` (${ov.sleep})` : '';
  const jumpHint = ov.jump ? ` (${ov.jump})` : '';
  const stretchHint = ov.stretch ? ` (${ov.stretch})` : '';
  const fallHint = ov.fall ? ` (${ov.fall})` : '';

  // For quadrupeds, run1..run4 live in their own dedicated 2x2 gallop sheet (ZERO frozen sprint sprite).
  // Sheet 2 (secondary) becomes a super-roomy 3x3 (9-pose) physics, sleep & falling sheet so jump, grab,
  // stretch2, fall1, and fall2 are ALWAYS generated with huge detail and can never be overwritten!
  if (loco === 'quadruped') {
    return [
      {
        name: 'crouch',
        promptHint:
          'STRICT 90-DEGREE SIDE PROFILE FACING RIGHT (head on right, tail on left) — low hunting pounce crouch ready to strike: chest and belly pressed low near ground, rear haunches raised slightly wiggling, EYES WIDE OPEN and intensely focused to the RIGHT (NEVER sleeping, NEVER eyes closed, NEVER sitting upright!)',
      },
      {
        name: 'stalk',
        promptHint:
          'STRICT 90-DEGREE SIDE PROFILE FACING RIGHT (head on right, tail on left) — stealthy low sneaking stride on all four bent legs, belly close to ground, intense wide-open curious eyes focused right (NEVER sitting upright)',
      },
      {
        name: 'jump',
        promptHint: `Dynamic upward diagonal leap off the ground facing right (head on right, tail on left), front paws reaching up-right, hind legs trailing down-left, all four paws clearly off the ground${jumpHint}`,
      },
      {
        name: 'sleep1',
        promptHint: `COMPLETELY LYING DOWN / CURLED UP FLAT ON THE GROUND fast asleep with eyes tightly closed, head resting down on paws/floor, tail wrapped cozily around body (NEVER sitting upright awake, NEVER sitting upright with eyes closed!)${sleepHint}`,
      },
      {
        name: 'sleep2',
        promptHint: `SAME COMPLETELY LYING DOWN / CURLED UP SLEEPING POSE ON THE GROUND as sleep1 with eyes tightly closed — ONLY a subtle gentle breathing rise of the back/ribcage (NEVER sitting upright, NEVER awake!)${sleepHint}`,
      },
      {
        name: 'stretch2',
        promptHint: `Classic downward-dog morning stretch facing right (head on right, tail on left) — slightly deeper front stretch and cozy yawn, front paws extended far forward low to the floor, chest low, hind legs tall and rump raised high with tail curled up${stretchHint}`,
      },
      {
        name: 'grab',
        promptHint:
          'UPRIGHT orientation (HEAD AT THE TOP, NEVER upside down!): the pet dangling helplessly in mid-air as if lifted gently by the scruff of its back/neck, all four paws hanging loosely DOWNWARD, surprised wide cute eyes, slight vertical stretch. NEVER lying down or sleeping!',
      },
      {
        name: 'fall1',
        promptHint: `UPRIGHT orientation (HEAD AT THE TOP, upright/belly-down, paws pointing DOWNWARD — NEVER upside down!): falling through the air facing right (head on right, tail on left) with all 4 legs spread out bracing to land, tail flared for balance, frame 1${fallHint}`,
      },
      {
        name: 'fall2',
        promptHint: `UPRIGHT orientation (HEAD AT THE TOP, upright/belly-down, paws pointing DOWNWARD — NEVER upside down!): falling through the air facing right (head on right, tail on left) with all 4 legs spread out bracing to land, tail flared for balance, frame 2 preparing for touchdown${fallHint}`,
      },
    ];
  }

  const hopperGallopPoses: SheetPoseSpec[] = [
    {
      name: 'run1',
      promptHint: `STRICT 90-DEGREE SIDE PROFILE FACING RIGHT (HEAD & NOSE on RIGHT, TAIL on LEFT) — 4-phase gallop — run1 (REAR PUSH-OFF): Back paws firmly planted on the bottom ground line pushing forward, hind legs driving diagonally back, chest lifted slightly, front paws lifted and reaching forward. Distinct silhouette #1 (NEVER flat Superman)${runHint}`,
    },
    {
      name: 'run2',
      promptHint: `STRICT 90-DEGREE SIDE PROFILE FACING RIGHT (HEAD & NOSE on RIGHT, TAIL on LEFT) — 4-phase gallop — run2 (ELEVATED STRIDE EXTENSION): Elevated horizontal running torso (clear background gap under the belly), front legs reaching forward-and-down toward the ground, hind legs trailing back off the ground, tail streaming behind. Distinct silhouette #2 (NEVER flat on belly like a rug or stiff Superman)${runHint}`,
    },
    {
      name: 'run3',
      promptHint: `STRICT 90-DEGREE SIDE PROFILE FACING RIGHT (HEAD & NOSE on RIGHT, TAIL on LEFT) — 4-phase gallop — run3 (FRONT LANDING / CATCH): Front paws firmly planted on the bottom ground line absorbing impact, front legs angled under chest, hind legs swinging forward underneath the belly to land. Distinct silhouette #3 (NEVER repeat run1/run2)${runHint}`,
    },
    {
      name: 'run4',
      promptHint: `STRICT 90-DEGREE SIDE PROFILE FACING RIGHT (HEAD & NOSE on RIGHT, TAIL on LEFT) — 4-phase gallop — run4 (COILED / GATHERED SPRING): Spine visibly arched upward like a coiled spring, front and hind legs pulled inward and crossing tightly underneath the belly near the ground ready to launch again (NEVER sitting upright on its butt!). Distinct silhouette #4${runHint}`,
    },
    {
      name: 'crouch',
      promptHint:
        'STRICT 90-DEGREE SIDE PROFILE FACING RIGHT (head on right, tail on left) — low hunting pounce crouch ready to strike: chest and belly pressed low near ground, rear haunches raised slightly wiggling, EYES WIDE OPEN and intensely focused to the RIGHT (NEVER sleeping, NEVER eyes closed, NEVER sitting upright!)',
    },
    {
      name: 'stalk',
      promptHint:
        'STRICT 90-DEGREE SIDE PROFILE FACING RIGHT (head on right, tail on left) — stealthy low sneaking stride on all four bent legs, belly close to ground, intense wide-open curious eyes focused right (NEVER sitting upright)',
    },
    {
      name: 'jump',
      promptHint: `Dynamic upward diagonal leap off the ground facing right (head on right, tail on left), front paws reaching up-right, hind legs trailing down-left, all four paws clearly off the ground${jumpHint}`,
    },
    {
      name: 'sprint',
      promptHint: `STRICT 90-DEGREE SIDE PROFILE FACING RIGHT (head on right, tail on left) — low crouched side-profile full-speed gallop sprint with bent legs actively driving underneath the elevated torso and ears swept back (NEVER standing upright on two hind legs looking up, NEVER sitting)${runHint}`,
    },
    {
      name: 'sleep1',
      promptHint: `COMPLETELY LYING DOWN / CURLED UP FLAT ON THE GROUND fast asleep with eyes tightly closed, head resting down on paws/floor, tail wrapped cozily around body (NEVER sitting upright awake, NEVER sitting upright with eyes closed!)${sleepHint}`,
    },
    {
      name: 'sleep2',
      promptHint: `SAME COMPLETELY LYING DOWN / CURLED UP SLEEPING POSE ON THE GROUND as sleep1 with eyes tightly closed — ONLY a subtle gentle breathing rise of the back/ribcage (NEVER sitting upright, NEVER awake!)${sleepHint}`,
    },
    {
      name: 'stretch2',
      promptHint: `Classic downward-dog morning stretch facing right (head on right, tail on left) — slightly deeper stretch and cozy yawn, front paws extended far forward low to the floor, chest low, hind legs tall and rump raised high${stretchHint}`,
    },
    {
      name: 'grab',
      promptHint:
        'The pet dangling helplessly in mid-air as if lifted gently by the scruff of its back/neck, all four paws hanging loosely downward, surprised wide cute eyes, slight vertical stretch. NEVER lying down or sleeping!',
    },
  ];

  return hopperGallopPoses;
}

/**
 * Sheet 1 (Primary Visual Anchor): 4x3 = 12 roomy poses.
 */
export const PRIMARY_SHEET_GRID: SheetGridSpec = {
  sheet: 'primary',
  title: 'PRIMARY MASTER SPRITE SHEET (Sheet 1 of 3 — Visual Anchor)',
  cols: 4,
  rows: 3,
  aspectRatio: '4:3',
  poses: buildPrimaryPoses(),
};

/**
 * Dedicated 2x2 Gallop Sheet (Quadrupeds ONLY): 4 large widely spaced cells (run1..run4).
 */
export const GALLOP_SHEET_GRID: SheetGridSpec = {
  sheet: 'gallop',
  title: 'DEDICATED 2x2 QUADRUPED GALLOP SHEET (run1..run4)',
  cols: 2,
  rows: 2,
  aspectRatio: '4:3',
  poses: buildGallopPoses(),
};

/**
 * Sheet 2 (Movement, Sleep & Physics): 3x3 = 9 roomy poses for quadrupeds (run1..4 live in dedicated 2x2 gallop sheet),
 * or 4x3 = 12 roomy poses for flyers/aquatic/crawlers/hoppers.
 */
export const SECONDARY_SHEET_GRID: SheetGridSpec = {
  sheet: 'secondary',
  title: 'PHYSICS, SLEEP & FALL SPRITE SHEET (Sheet 2 — 3x3)',
  cols: 3,
  rows: 3,
  aspectRatio: '4:3',
  poses: buildSecondaryPoses(),
};

export function getPrimarySheetGrid(speciesProfile?: SpeciesProfile): SheetGridSpec {
  return {
    sheet: 'primary',
    title: 'PRIMARY MASTER SPRITE SHEET (Sheet 1 of 3 — Visual Anchor)',
    cols: 4,
    rows: 3,
    aspectRatio: '4:3',
    poses: buildPrimaryPoses(speciesProfile),
  };
}

export function getGallopSheetGrid(speciesProfile?: SpeciesProfile): SheetGridSpec {
  return {
    sheet: 'gallop',
    title: 'DEDICATED 2x2 QUADRUPED GALLOP SHEET (run1..run4)',
    cols: 2,
    rows: 2,
    aspectRatio: '4:3',
    poses: buildGallopPoses(speciesProfile),
  };
}

export function getSecondarySheetGrid(
  _personality?: PersonalityId,
  speciesProfile?: SpeciesProfile
): SheetGridSpec {
  const loco = speciesProfile?.locomotionType || 'quadruped';
  const poses = buildSecondaryPoses(speciesProfile);
  if (loco === 'quadruped') {
    return {
      sheet: 'secondary',
      title: 'PHYSICS, SLEEP & FALL SPRITE SHEET (3x3)',
      cols: 3,
      rows: 3,
      aspectRatio: '4:3',
      poses,
    };
  }
  return {
    sheet: 'secondary',
    title: 'MOVEMENT & SLEEP SPRITE SHEET (Sheet 2 of 3)',
    cols: 4,
    rows: 3,
    aspectRatio: '4:3',
    poses,
  };
}

function buildPersonalityPoses(
  personality: PersonalityId,
  speciesProfile?: SpeciesProfile
): SheetPoseSpec[] {
  const hissOv = speciesProfile?.poseOverrides?.hiss ? ` (${speciesProfile.poseOverrides.hiss})` : '';
  const loco = speciesProfile?.locomotionType || 'quadruped';
  const gestureActor =
    loco === 'flyer'
      ? 'raising one wing/front appendage forward'
      : loco === 'aquatic'
        ? 'flicking pectoral fin/mouth forward'
        : loco === 'crawler'
          ? 'nudging head/front limb forward'
          : 'raising/extending one front limb forward';

  const isQuadrupedOrHopper = loco === 'quadruped' || loco === 'hopper';
  if (isQuadrupedOrHopper) {
    const smoothBackGuard =
      'CRITICAL: smooth realistic fur contour ONLY — NO dinosaur spikes, NO shark fin, NO bumpy alien ridge on the back!';
    switch (personality) {
      case 'brabo':
        return [
          {
            name: 'hiss',
            promptHint: `DYNAMIC classic angry cat/dog defensive pose in side profile — smooth arched back with subtly puffed tail, ears pinned flat back, mouth open hissing. ${smoothBackGuard} (NEVER a calm sitting idle1 clone!)${hissOv}, body isolated on solid ${CHROMA_BG_HEX}`,
          },
          {
            name: 'bite',
            promptHint: `DYNAMIC FORWARD LUNGE on moving legs with mouth wide open snapping/biting forward, ears pinned, intense eyes, smooth normal back contour (NEVER a static sitting idle1 clone!), body isolated on solid ${CHROMA_BG_HEX}`,
          },
          {
            name: 'scratch_prep',
            promptHint: `DYNAMIC STANDING WIND-UP on hind/three paws with one front paw cocked high ready to swipe, grumpy focused eyebrows, smooth normal back contour (NEVER sitting calmly like idle1!), body ONLY with zero props or lines`,
          },
          {
            name: 'scratch',
            promptHint: `DYNAMIC standing on hind/three paws swiping one front paw forward dynamically (smooth normal back contour, NO spikes/ridge on back, NEVER a static sitting idle1 clone!), body ONLY isolated on solid ${CHROMA_BG_HEX} with NO slash lines, NO glass, NO frame`,
          },
          {
            name: 'flip',
            promptHint:
              'DYNAMIC cute playful mid-air somersault/roll tucked neatly (smooth normal back contour, NO weird dorsal fin/ridge, NEVER sitting upright!)',
          },
          {
            name: 'spin_jump',
            promptHint:
              'DYNAMIC MID-AIR SPINNING LEAP with body twisting/turning in the air and paws outstretched, smooth normal back contour (NEVER a static sitting idle1 clone!)',
          },
        ];
      case 'eletrico':
        return [
          {
            name: 'hiss',
            promptHint: `DYNAMIC classic startled cat/dog defensive pose in side profile — smooth arched back with subtly puffed tail, ears angled back, wide sparkling eyes. ${smoothBackGuard} (NEVER a calm sitting idle1 clone!)${hissOv}, body isolated on solid ${CHROMA_BG_HEX}`,
          },
          {
            name: 'bite',
            promptHint: `DYNAMIC PLAYFUL FORWARD LUNGE with mouth wide open chomping forward energetically, smooth normal back contour (NEVER a static sitting idle1 clone!), body isolated on solid ${CHROMA_BG_HEX}`,
          },
          {
            name: 'scratch_prep',
            promptHint: `DYNAMIC STANDING EAGER WIND-UP on hind/three paws with one front paw raised high ready to swipe playfully, smooth normal back contour (NEVER sitting calmly like idle1!), body ONLY with zero props or lines`,
          },
          {
            name: 'scratch',
            promptHint: `DYNAMIC standing on hind/three paws swiping one front paw forward dynamically batting playfully (smooth normal back contour, NO spikes/ridge on back, NEVER a static sitting idle1 clone!), body ONLY isolated on solid ${CHROMA_BG_HEX} with NO slash lines, NO glass, NO frame`,
          },
          {
            name: 'flip',
            promptHint:
              'DYNAMIC cute playful mid-air somersault/roll tucked neatly (smooth normal back contour, NO weird dorsal fin/ridge, NEVER sitting upright!)',
          },
          {
            name: 'spin_jump',
            promptHint:
              'DYNAMIC MID-AIR SPINNING STAR-BURST LEAP with body rotating in the air and all four paws off the ground, smooth normal back contour (NEVER a static sitting idle1 clone!)',
          },
        ];
      case 'dorminhoco':
        return [
          {
            name: 'hiss',
            promptHint: `DYNAMIC classic annoyed sleepy cat/dog defensive pose in side profile — smooth arched back with subtly puffed tail, ears back, sleepy grumble expression. ${smoothBackGuard} (NEVER a calm sitting idle1 clone!)${hissOv}, body isolated on solid ${CHROMA_BG_HEX}`,
          },
          {
            name: 'bite',
            promptHint: `DYNAMIC FORWARD LEANING BIG WIDE-MOUTH YAWN/NIBBLE stretching head forward, smooth normal back contour (NEVER a static sitting idle1 clone!), body isolated on solid ${CHROMA_BG_HEX}`,
          },
          {
            name: 'scratch_prep',
            promptHint: `DYNAMIC STANDING WIND-UP lifting one front paw ready to bat gently, smooth normal back contour (NEVER sitting calmly like idle1!), body ONLY with zero props or lines`,
          },
          {
            name: 'scratch',
            promptHint: `DYNAMIC standing on hind/three paws swiping one front paw forward dynamically in a playful pat (smooth normal back contour, NO spikes/ridge on back, NEVER a static sitting idle1 clone!), body ONLY isolated on solid ${CHROMA_BG_HEX} with NO slash lines, NO glass, NO frame`,
          },
          {
            name: 'flip',
            promptHint:
              'DYNAMIC cute playful mid-air somersault/roll tucked neatly showing cozy belly (smooth normal back contour, NO weird dorsal fin/ridge, NEVER sitting upright!)',
          },
          {
            name: 'spin_jump',
            promptHint:
              'DYNAMIC MID-AIR TWIRLING BOUNCE LEAP with all four paws off the ground, smooth normal back contour (NEVER a static sitting idle1 clone!)',
          },
        ];
      default:
        return [
          {
            name: 'hiss',
            promptHint: `DYNAMIC classic startled cat/dog defensive pose in side profile — smooth arched back with subtly puffed tail, ears pinned back, mouth open hissing. ${smoothBackGuard} (NEVER a calm sitting idle1 clone!)${hissOv}, body isolated on solid ${CHROMA_BG_HEX}`,
          },
          {
            name: 'bite',
            promptHint: `DYNAMIC FORWARD LUNGE with mouth open in a playful forward nibble/snap, smooth normal back contour (NEVER a static sitting idle1 clone!), body isolated on solid ${CHROMA_BG_HEX}`,
          },
          {
            name: 'scratch_prep',
            promptHint: `DYNAMIC STANDING WIND-UP lifting one front paw high ready to bat forward, smooth normal back contour (NEVER sitting calmly like idle1!), body ONLY with zero props or lines`,
          },
          {
            name: 'scratch',
            promptHint: `DYNAMIC standing on hind/three paws swiping one front paw forward dynamically batting playfully (smooth normal back contour, NO spikes/ridge on back, NEVER a static sitting idle1 clone!), body ONLY isolated on solid ${CHROMA_BG_HEX} with NO slash lines, NO glass, NO frame`,
          },
          {
            name: 'flip',
            promptHint:
              'DYNAMIC cute playful mid-air somersault/roll tucked neatly (smooth normal back contour, NO weird dorsal fin/ridge, NEVER sitting upright!)',
          },
          {
            name: 'spin_jump',
            promptHint:
              'DYNAMIC MID-AIR SPINNING CELEBRATORY LEAP with body turning in the air and paws outstretched, smooth normal back contour (NEVER a static sitting idle1 clone!)',
          },
        ];
    }
  }

  switch (personality) {
    case 'brabo':
      return [
        { name: 'hiss', promptHint: `grumpy puffed/defensive stance, fierce cute scowl${hissOv}, body isolated on solid ${CHROMA_BG_HEX}` },
        { name: 'bite', promptHint: `feisty playful forward nibble/snap lunge with wide expressive eyes, body isolated on solid ${CHROMA_BG_HEX}` },
        { name: 'scratch_prep', promptHint: `ready wind-up stance ${gestureActor}, grumpy focused eyebrows, body ONLY with zero props or lines` },
        { name: 'scratch', promptHint: `quick playful swipe/nudge ${gestureActor}, body ONLY isolated on solid ${CHROMA_BG_HEX} with NO slash lines, NO glass, NO frame` },
        { name: 'flip', promptHint: 'feisty mid-air/dynamic sideways dodge roll' },
        { name: 'spin_jump', promptHint: 'energetic feisty pounce/dart burst' },
      ];
    case 'eletrico':
      return [
        { name: 'hiss', promptHint: `hyper-alert startled pose, wide sparkling eyes${hissOv}, body isolated on solid ${CHROMA_BG_HEX}` },
        { name: 'bite', promptHint: `playful speedy forward chomp/lunge, body isolated on solid ${CHROMA_BG_HEX}` },
        { name: 'scratch_prep', promptHint: `eager wind-up pose ${gestureActor}, body ONLY with zero props or lines` },
        { name: 'scratch', promptHint: `playful fast pat/flick ${gestureActor}, body ONLY isolated on solid ${CHROMA_BG_HEX} with NO slash lines, NO glass, NO frame` },
        { name: 'flip', promptHint: 'acrobatic mid-air somersault/twirl pose' },
        { name: 'spin_jump', promptHint: 'joyful spinning star-burst leap/loop' },
      ];
    case 'dorminhoco':
      return [
        { name: 'hiss', promptHint: `sleepy mildly annoyed grumble pose, half-closed eyes${hissOv}, body isolated on solid ${CHROMA_BG_HEX}` },
        { name: 'bite', promptHint: `big cozy wide-mouth sleepy yawn, body isolated on solid ${CHROMA_BG_HEX}` },
        { name: 'scratch_prep', promptHint: `lazy gentle pose ${gestureActor}, body ONLY with zero props or lines` },
        { name: 'scratch', promptHint: `gentle lazy pat/nudge ${gestureActor}, body ONLY isolated on solid ${CHROMA_BG_HEX} with NO slash lines, NO glass, NO frame` },
        { name: 'flip', promptHint: 'playful relaxed roll/turn showing cozy underside' },
        { name: 'spin_jump', promptHint: 'soft small cheerful bounce/drift' },
      ];
    default:
      return [
        { name: 'hiss', promptHint: `playful startled spook pose${hissOv}, body isolated on solid ${CHROMA_BG_HEX}` },
        { name: 'bite', promptHint: `playful gentle nibble/nudge forward, body isolated on solid ${CHROMA_BG_HEX}` },
        { name: 'scratch_prep', promptHint: `cute playful ready pose ${gestureActor}, body ONLY with zero props or lines` },
        { name: 'scratch', promptHint: `cute playful pat/nudge ${gestureActor}, body ONLY isolated on solid ${CHROMA_BG_HEX} with NO slash lines, NO glass, NO frame` },
        { name: 'flip', promptHint: 'playful joyful twirl/flip' },
        { name: 'spin_jump', promptHint: 'cheerful celebratory hop/dart' },
      ];
  }
}

/**
 * Sheet 3 (Actions, Personality, Front Interaction & Custom Client Tricks):
 * Always stays strictly within 4x3 = 12 roomy poses anchored to Sheet 1 (zero extra image API call).
 */
export function getTertiarySheetGrid(
  personality: PersonalityId,
  customActions?: CustomActionDef[],
  speciesProfile?: SpeciesProfile
): SheetGridSpec {
  const personalityPoses = buildPersonalityPoses(personality, speciesProfile);
  const ov = speciesProfile?.poseOverrides || {};
  const loco = speciesProfile?.locomotionType || 'quadruped';

  const isQuadrupedOrHopper = loco === 'quadruped' || loco === 'hopper';
  const fall1Hint =
    ov.fall ||
    (loco === 'flyer'
      ? 'gliding smoothly downward with both solid opaque outlined wings open wide'
      : loco === 'aquatic'
        ? 'drifting gracefully suspended in water with fins spread'
        : isQuadrupedOrHopper
          ? 'Falling through the air upright/belly-down facing right (head on right, tail on left) with all 4 legs spread out bracing to land, tail flared for balance, frame 1'
          : 'mid-air falling pose 1, balanced and cute');
  const fall2Hint =
    ov.fall
      ? `${ov.fall}, alternate frame 2 preparing to settle`
      : loco === 'flyer'
        ? 'gliding softly downward with solid opaque outlined wings angled ready to settle'
        : loco === 'aquatic'
          ? 'drifting gently stabilizing fins calmly'
          : isQuadrupedOrHopper
            ? 'Falling through the air upright/belly-down facing right (head on right, tail on left) with all 4 legs spread out bracing to land, tail flared for balance, frame 2 preparing for touchdown'
            : 'mid-air falling pose 2, preparing to land safely';

  const tapBase =
    ov.screenTap ||
    (loco === 'flyer'
      ? 'facing viewer curiously tapping or pecking gently forward'
      : loco === 'aquatic'
        ? 'facing viewer pressing mouth softly forward curiously'
        : loco === 'crawler'
          ? 'facing viewer lifting head curiously forward'
          : 'Pet sitting/standing naturally in cute front-3/4 view leaning forward pressing one front paw gently against the viewer screen');

  const screenTap1Pose: SheetPoseSpec = isQuadrupedOrHopper && !ov.screenTap
    ? {
        name: 'screen_tap1',
        promptHint: `Pet sitting/standing naturally in cute front-3/4 view leaning forward with one front paw raised playfully toward the viewer (NEVER standing like a human T-posing with both arms stretched wide sideways!) — draw ONLY the isolated pet body on solid ${CHROMA_BG_HEX}, zero boxes, borders, or frames`,
      }
    : {
        name: 'screen_tap1',
        promptHint: `${tapBase} (frame 1) — draw ONLY the isolated pet body on solid ${CHROMA_BG_HEX}, zero boxes, borders, or frames`,
      };

  const screenTap2Pose: SheetPoseSpec = isQuadrupedOrHopper && !ov.screenTap
    ? {
        name: 'screen_tap2',
        promptHint: `Pet sitting/standing naturally in cute front-3/4 view leaning forward reaching one front paw gently toward the viewer with bright curious eyes (NEVER standing like a human T-posing with both arms stretched wide sideways!) — draw ONLY the isolated pet body on solid ${CHROMA_BG_HEX}, zero boxes, borders, or frames`,
      }
    : {
        name: 'screen_tap2',
        promptHint: `${tapBase} (frame 2 animated reaction with bright curious eyes) — draw ONLY the isolated pet body on solid ${CHROMA_BG_HEX}, zero boxes, borders, or frames`,
      };

  const groomPose: SheetPoseSpec = {
    name: 'groom',
    promptHint:
      loco === 'flyer'
        ? `calmly preening or resting peacefully with happy closed eyes, body isolated on solid ${CHROMA_BG_HEX}`
        : loco === 'aquatic'
          ? `calmly blowing a tiny cute expression while hovering happily, body isolated on solid ${CHROMA_BG_HEX}`
          : `calm happy self-care/relaxing pose with eyes happily closed, body isolated on solid ${CHROMA_BG_HEX}`,
  };

  const curiousPose: SheetPoseSpec = {
    name: 'curious',
    promptHint: `leaning slightly forward attentively with big curious sparkling eyes, body isolated on solid ${CHROMA_BG_HEX}`,
  };

  const validCustoms = Array.isArray(customActions) ? customActions.slice(0, 3) : [];
  const customPoses: SheetPoseSpec[] = [];
  for (let i = 0; i < validCustoms.length; i++) {
    const action = validCustoms[i];
    const safeId = action.id || `custom${i + 1}`;
    customPoses.push(
      {
        name: `${safeId}_1`,
        promptHint: `EXCLUSIVE CLIENT TRICK "${action.label}" (frame 1 of 2): ${action.frame1Prompt}, STRICTLY ONE SINGLE ANIMAL per cell, strictly faithful to the real species anatomy, body isolated on solid ${CHROMA_BG_HEX} with NO text, NO props frame, NO shadows`,
      },
      {
        name: `${safeId}_2`,
        promptHint: `EXCLUSIVE CLIENT TRICK "${action.label}" (frame 2 of 2): ${action.frame2Prompt}, STRICTLY ONE SINGLE ANIMAL per cell, strictly faithful to the real species anatomy, body isolated on solid ${CHROMA_BG_HEX} with NO text, NO props frame, NO shadows`,
      }
    );
  }

  // For quadrupeds, fall1 & fall2 live safely in Sheet 2 (3x3).
  // When no customActions were requested (default), render a super-clean 4x2 = 8-pose sheet with ZERO custom* poses!
  if (loco === 'quadruped') {
    const quadCore8: SheetPoseSpec[] = [...personalityPoses, screenTap1Pose, screenTap2Pose];
    if (validCustoms.length === 0) {
      return {
        sheet: 'tertiary',
        title: 'ACTIONS & PERSONALITY SPRITE SHEET (4x2)',
        cols: 4,
        rows: 2,
        aspectRatio: '4:3',
        poses: quadCore8,
      };
    }
    if (validCustoms.length === 1) {
      return {
        sheet: 'tertiary',
        title: 'ACTIONS, PERSONALITY & EXCLUSIVE TRICKS SPRITE SHEET (4x3)',
        cols: 4,
        rows: 3,
        aspectRatio: '4:3',
        poses: [...quadCore8, groomPose, curiousPose, ...customPoses].slice(0, 12),
      };
    }
    if (validCustoms.length === 2) {
      return {
        sheet: 'tertiary',
        title: 'ACTIONS, PERSONALITY & EXCLUSIVE TRICKS SPRITE SHEET (4x3)',
        cols: 4,
        rows: 3,
        aspectRatio: '4:3',
        poses: [...quadCore8, ...customPoses].slice(0, 12),
      };
    }
    // 3 explicit custom actions (6 slots): keep hiss, bite, scratch, flip, screen_tap1, screen_tap2 (never dropping screen_tap1/2!)
    const kept6 = quadCore8.filter((p) => p.name !== 'scratch_prep' && p.name !== 'spin_jump');
    return {
      sheet: 'tertiary',
      title: 'ACTIONS, PERSONALITY & EXCLUSIVE TRICKS SPRITE SHEET (4x3)',
      cols: 4,
      rows: 3,
      aspectRatio: '4:3',
      poses: [...kept6, ...customPoses].slice(0, 12),
    };
  }

  const basePoses: SheetPoseSpec[] = [
    { name: 'fall1', promptHint: fall1Hint },
    { name: 'fall2', promptHint: fall2Hint },
    ...personalityPoses,
    screenTap1Pose,
    screenTap2Pose,
    groomPose,
    curiousPose,
  ];

  if (validCustoms.length === 0) {
    return {
      sheet: 'tertiary',
      title: 'ACTIONS & PERSONALITY SPRITE SHEET (Sheet 3 of 3)',
      cols: 4,
      rows: 3,
      aspectRatio: '4:3',
      poses: basePoses,
    };
  }

  // Never drop fall1, fall2, screen_tap1, screen_tap2 even when user explicitly requests up to 3 custom tricks!
  const removableOrder = ['groom', 'curious', 'scratch_prep', 'bite', 'spin_jump', 'flip'];
  const toRemove = new Set(removableOrder.slice(0, validCustoms.length * 2));
  const keptBase = basePoses.filter((p) => !toRemove.has(p.name));

  const finalPoses = [...keptBase, ...customPoses].slice(0, 12);

  return {
    sheet: 'tertiary',
    title: 'ACTIONS, PERSONALITY & EXCLUSIVE TRICKS SPRITE SHEET (Sheet 3 of 3)',
    cols: 4,
    rows: 3,
    aspectRatio: '4:3',
    poses: finalPoses,
  };
}

export function getSheetGridSpec(
  sheet: SpriteSheetKind,
  personality: PersonalityId,
  customActions?: CustomActionDef[],
  speciesProfile?: SpeciesProfile,
  templateOptions?: {
    archetype?: TemplateArchetypeId;
    duoPairKey?: DuoPairKey;
    cols?: number;
    rows?: number;
    poses?: string[];
  }
): SheetGridSpec {
  if (isTemplateSheetKind(sheet)) {
    const resolvedArchetype =
      templateOptions?.archetype ||
      resolveTemplateArchetype({ speciesProfile });
    const tpl = getTemplateSheetSpecByKey({
      sheet,
      archetype: resolvedArchetype,
      personality,
      duoPairKey: templateOptions?.duoPairKey,
    });
    const cols =
      typeof templateOptions?.cols === 'number' && templateOptions.cols >= 1 && templateOptions.cols <= 8
        ? Math.floor(templateOptions.cols)
        : tpl?.cols || 2;
    const rows =
      typeof templateOptions?.rows === 'number' && templateOptions.rows >= 1 && templateOptions.rows <= 8
        ? Math.floor(templateOptions.rows)
        : tpl?.rows || 2;
    const poseNames =
      Array.isArray(templateOptions?.poses) && templateOptions.poses.length > 0
        ? templateOptions.poses
        : tpl?.poses || [];
    return {
      sheet,
      title: tpl?.labelPt || `TEMPLATE RESKIN SHEET (${sheet})`,
      cols,
      rows,
      aspectRatio: tpl?.aspectRatio || (cols >= 4 && rows <= 2 ? '16:9' : '4:3'),
      poses: poseNames.map((name) => ({
        name,
        promptHint: `Exact reskin matching cell "${name}" of IMAGE 1 template`,
      })),
    };
  }
  if (sheet === 'primary') return getPrimarySheetGrid(speciesProfile);
  if (sheet === 'gallop') return getGallopSheetGrid(speciesProfile);
  if (sheet === 'secondary') return getSecondarySheetGrid(personality, speciesProfile);
  return getTertiarySheetGrid(personality, customActions, speciesProfile);
}

function formatPaletteGuide(palette: PetPalette, hasAccessory: boolean): string {
  const parts = [
    `Primary body color: ${palette.primary}`,
    `Markings/secondary shade: ${palette.secondary}`,
    `Accent details (crest/fins/highlights): ${palette.accent}`,
    `Belly/underside: ${palette.belly}`,
    `Crisp 1px outline: ${palette.outline}`,
    `Eyes: ${palette.eyes}`,
    `Beak/nose/mouth: ${palette.nose}`,
  ];
  if (hasAccessory) {
    parts.push(`Accessory accent: ${palette.collar}`);
  }
  parts.push(`Surface pattern: ${palette.pattern}`);
  return parts.join(', ');
}

function formatVisualTraitsBlock(pet: BackendPetInput, visualTraits?: string[]): string {
  const merged: string[] = [];
  const seen = new Set<string>();

  const add = (val: string) => {
    const clean = val.trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    merged.push(clean);
  };

  if (Array.isArray(visualTraits)) {
    for (const t of visualTraits) {
      if (typeof t === 'string') add(t);
    }
  }
  if (Array.isArray(pet.visualTraits)) {
    for (const t of pet.visualTraits) {
      if (typeof t === 'string') add(t);
    }
  }
  if (Array.isArray(pet.accessories)) {
    for (const acc of pet.accessories) {
      if (typeof acc === 'string' && acc.trim().toLowerCase() !== 'nenhum') {
        add(acc);
      }
    }
  }

  if (merged.length === 0) {
    return 'Keep 100% faithful to the reference photos (exact anatomy, colors, eyes, and markings).';
  }
  return merged.join('; ');
}

function formatGridInstructions(grid: SheetGridSpec): string {
  const lines: string[] = [];
  for (let r = 0; r < grid.rows; r++) {
    const rowItems = grid.poses
      .slice(r * grid.cols, (r + 1) * grid.cols)
      .map((pose, c) => `Col ${c + 1} (${pose.name}): ${pose.promptHint}`);
    if (rowItems.length > 0) {
      lines.push(`Row ${r + 1}: ${rowItems.join(' | ')}`);
    }
  }
  return lines.join('\n');
}

function buildCoreStyleRequirements(grid: SheetGridSpec): string {
  const layoutText =
    grid.cols === 2 && grid.rows === 2
      ? `clean, roomy 2x2 layout (ONLY 4 large widely spaced cells — each pose occupying ~60-70% of its quadrant with ~15-20% empty solid pure magenta ${CHROMA_BG_HEX} padding on ALL sides so NO sprite ever exceeds 42% of total image width/height)`
      : `clean, roomy ${grid.cols}x${grid.rows} layout (${grid.poses.length} poses — never cramped) with generous wide empty solid pure magenta (${CHROMA_BG_HEX}) margins between every column and every row so NO two poses ever touch or overlap`;

  return `MANDATORY ART DIRECTION (16-BIT HD DEFINITIVE STANDARD):
- High-detail 16-bit / 32-bit modern pixel art sprite sheet (SNES/GBA anime-cute style), crisp 1px dark closed outline around the entire silhouette, rich 3-to-4 tone cel shading, expressive eyes with white specular highlights, faithful breed proportions, ears, tail, and coat markings from the reference photo.
- Strictly FORBIDDEN: NOT chunky 8-bit Atari blocks, NO blurry anti-aliasing, NO semi-transparent feathers/wings, NO drop shadows, NO ground lines, NO glass frames/rectangles around poses, NO checkerboard background, NO text or labels. NEVER add mammal ears, extra legs, or fur if the real species does not have them.
- HIGH-RES ROOMY CELLS: Draw large, finely detailed 16-bit HD sprites inside a ${layoutText}. NO grid lines, NO borders, NO frames, NO text labels.
- BACKGROUND CHROMA KEY: 100% flat solid pure magenta (${CHROMA_BG_HEX}) background everywhere outside the sprites. NEVER let the ${CHROMA_BG_HEX} background tint or color-bleed onto fur, feathers, white wings, gray/yellow coats, or shading.
- ISOLATED BODY RULE (CRITICAL FOR screen_tap AND scratch POSES): Draw ONLY the pet body isolated on solid ${CHROMA_BG_HEX} background — NEVER draw a glass pane, screen border, aquarium tank, window, diagonal reflection stripes, claw marks, or rectangular frame.
- SCALE CONSISTENCY: Every pose must depict the EXACT SAME character at the EXACT SAME consistent body scale, silhouette proportion, and pixel density.`;
}

export function buildPrimarySheetPrompt(params: {
  pet: BackendPetInput;
  characterSheet: string;
  palette: PetPalette;
  visualTraits?: string[];
  speciesProfile?: SpeciesProfile;
  hasPreviewAnchor?: boolean;
  selectedAccessory?: string;
}): string {
  const { pet, characterSheet, palette, visualTraits, hasPreviewAnchor, selectedAccessory } = params;
  const profile =
    params.speciesProfile ||
    pet.speciesProfile ||
    buildDefaultSpeciesProfile(pet.animalType, pet.customAnimalLabel);
  const grid = getPrimarySheetGrid(profile);
  const effectiveSelectedAccessory = selectedAccessory ?? pet.selectedAccessory;
  const chosenAccessories = resolvePetSelectedAccessoryNames(
    pet.accessories,
    effectiveSelectedAccessory
  );
  const accessoriesText = chosenAccessories.length > 0 ? chosenAccessories.join(', ') : 'Nenhum';
  const accessoryDirective = buildStrictAccessoryPromptDirective(
    pet.accessories,
    effectiveSelectedAccessory
  );
  const mandatoryTraitsText = formatVisualTraitsBlock(pet, visualTraits);
  const winged = isWingedSpecies({
    animalType: pet.animalType,
    customAnimalLabel: pet.customAnimalLabel,
    speciesProfile: profile,
    description: pet.customDescription,
    characterSheet,
  });

  const previewAnchorBlock = hasPreviewAnchor
    ? `
APPROVED PIXEL ART PREVIEW ANCHOR (CRITICAL — 100% VISUAL CONSISTENCY):
- The FIRST attached reference image is the exact 16-bit HD pixel art preview ("idle1") shown on a neutral light-gray (${NEUTRAL_ANCHOR_HEX}) background that the customer already saw and approved before checkout.
- You MUST treat that approved pixel art sprite as the STRICT VISUAL MASTER ANCHOR for all ${grid.poses.length} poses in this sheet: preserve its exact face, eye shape, colors, spots/stripes, ear/beak/fin/wing proportions, 1px dark closed outline style, pixel density, 3-to-4 tone shading style, and accessories 100% identically.
- STRICT COLOR & PALETTE LOCK: Match the EXACT fur/coat/feather RGB colors, warmth, and shading tones of the reference sprite. NEVER let the ${CHROMA_BG_HEX} background tint or shift gray, white, yellow, or brown colors.
- Use the accompanying real pet photo(s) strictly as supplementary references for side/back angles and anatomy details that are not visible from the front preview.
`
    : '';

  const isQuadrupedOrHopper =
    profile.locomotionType === 'quadruped' || profile.locomotionType === 'hopper';

  const walkCycleRule = isQuadrupedOrHopper
    ? `\n- STRICT 4-PAW STANDING SIDE-PROFILE WALK CYCLE RULE: ${QUADRUPED_STANDING_WALK_RULE} ${MANDATORY_LEFT_TO_RIGHT_ANATOMY_RULE} NEVER freeze the back legs, NEVER draw a sitting or standing-still pose in walk1..walk4, all 4 legs must visibly alternate positions across the 4 frames. ${QUADRUPED_HIND_LEG_PROHIBITION}\n- SINGLE CHARACTER RULE: ${SINGLE_PET_PER_CELL_RULE}`
    : '';

  const wingedRule = winged
    ? `\n- WINGED SPECIES RULE (MANDATORY IN EVERY POSE): ${WINGED_SPECIES_MANDATORY_RULE}`
    : '';

  const directionLockTopBlock = winged || profile.locomotionType === 'flyer'
    ? `\n${STRICT_DIRECTION_LOCK_RULE}\n${FLYER_DIRECTION_LOCK_RULE}`
    : isQuadrupedOrHopper
      ? `\n${STRICT_DIRECTION_LOCK_RULE}\n${QUADRUPED_ANTI_POSE_BLEED_RULE}\n${MANDATORY_LEFT_TO_RIGHT_ANATOMY_RULE}\n${SINGLE_PET_PER_CELL_RULE}`
      : `\n${STRICT_DIRECTION_LOCK_RULE}`;

  return `Create the ${grid.title} (exact ${grid.cols} columns x ${grid.rows} rows = ${grid.poses.length} widely separated 16-bit HD sprites) for a custom Windows Desktop Pet based faithfully on the attached reference image(s).
${directionLockTopBlock}
${previewAnchorBlock}
${buildCoreStyleRequirements(grid)}${walkCycleRule}${wingedRule}

ACCESSORY LOCK RULE (MANDATORY IN ALL ${grid.poses.length} POSES):
- ${accessoryDirective}

PET IDENTITY, REAL ANATOMY & CHARACTER SHEET:
- Name: ${pet.name}
- Species: ${profile.speciesLabel} (locomotion archetype: ${profile.locomotionType})
- MANDATORY REAL ANATOMY (FOLLOW STRICTLY IN EVERY POSE): ${profile.anatomySummary}
- Personality: ${pet.personality}
- Chosen Accessory: ${accessoriesText}
- ${chosenAccessories.length > 0 ? 'MANDATORY VISUAL TRAITS & ACCESSORIES (MUST APPEAR IN EVERY SINGLE POSE)' : 'MANDATORY VISUAL TRAITS (MUST APPEAR IN EVERY SINGLE POSE, NO ACCESSORIES)'}: ${mandatoryTraitsText}
- Owner description: ${pet.customDescription || 'Keep faithful to the reference photos.'}
- Multimodal Character Sheet: ${characterSheet}
- Color Palette Guide: ${formatPaletteGuide(palette, chosenAccessories.length > 0)}

EXACT ${grid.cols}x${grid.rows} POSES (LEFT-TO-RIGHT, TOP-TO-BOTTOM, WIDE EMPTY ${CHROMA_BG_HEX} GAPS, NO TEXT LABELS):
${formatGridInstructions(grid)}

Remember: Generous wide empty spacing between every sprite on a flat solid pure magenta (${CHROMA_BG_HEX}) background so NO two poses ever touch or overlap. NO grid lines, NO borders, NO frames, NO drop shadows, NO ground lines, NO text labels. ${accessoryDirective}`;
}

export function buildGallopSheetPrompt(params: {
  pet: BackendPetInput;
  characterSheet: string;
  palette: PetPalette;
  grid?: SheetGridSpec;
  visualTraits?: string[];
  speciesProfile?: SpeciesProfile;
  selectedAccessory?: string;
  hasStandingAnchor?: boolean;
}): string {
  const {
    pet,
    characterSheet,
    palette,
    visualTraits,
    selectedAccessory,
    hasStandingAnchor = true,
  } = params;
  const profile =
    params.speciesProfile ||
    pet.speciesProfile ||
    buildDefaultSpeciesProfile(pet.animalType, pet.customAnimalLabel);
  const grid = params.grid || getGallopSheetGrid(profile);
  const effectiveSelectedAccessory = selectedAccessory ?? pet.selectedAccessory;
  const chosenAccessories = resolvePetSelectedAccessoryNames(
    pet.accessories,
    effectiveSelectedAccessory
  );
  const accessoriesText = chosenAccessories.length > 0 ? chosenAccessories.join(', ') : 'Nenhum';
  const accessoryDirective = buildStrictAccessoryPromptDirective(
    pet.accessories,
    effectiveSelectedAccessory
  );
  const mandatoryTraitsText = formatVisualTraitsBlock(pet, visualTraits);

  const anchorHeading = hasStandingAnchor
    ? `CLEAN STANDING "walk1" VISUAL ANCHOR (NEUTRAL ${NEUTRAL_ANCHOR_HEX} BACKGROUND — ZERO CHROMA GREEN):
- The FIRST attached reference image is the isolated standing side-profile "walk1" sprite of this exact pet on neutral light-gray (${NEUTRAL_ANCHOR_HEX}).
- Match its EXACT 16-bit HD pixel art style, coat/fur RGB colors, markings, ear shape, face, eye color, tail pattern, 1px dark closed outline, and body proportions 100% identically.`
    : `VISUAL ANCHOR CONSISTENCY (NEUTRAL ${NEUTRAL_ANCHOR_HEX} BACKGROUND):
- Match the attached primary sprite reference's exact 16-bit HD pixel art style, coat/fur RGB colors, markings, face, eye color, tail pattern, and proportions 100% identically.`;

  return `Create the ${grid.title} (EXACT 2x2 GRID = ONLY 4 LARGE WIDELY SPACED 16-BIT HD GALLOP SPRITES: run1, run2, run3, run4) for the EXACT SAME quadruped pixel art pet shown in the attached clean reference sprite (presented on neutral light-gray ${NEUTRAL_ANCHOR_HEX}; draw THIS NEW 2x2 sheet on 100% pure flat solid magenta ${CHROMA_BG_HEX}).

${STRICT_DIRECTION_LOCK_RULE}
${MANDATORY_LEFT_TO_RIGHT_GALLOP_RULE}
${SINGLE_PET_PER_CELL_RULE}
${QUADRUPED_ANTI_POSE_BLEED_RULE}
${GALLOP_2X2_DIFFERENTIATION_RULE}

${anchorHeading}
- STRICT COLOR & PALETTE LOCK: Match the EXACT fur/coat RGB colors, warmth, and 3-to-4 tone shading of the reference sprite on ${NEUTRAL_ANCHOR_HEX}. NEVER let the ${CHROMA_BG_HEX} background tint or shift gray, white, yellow, brown, or cream colors.
- ${QUADRUPED_GALLOP_ANTI_SUPERMAN_RULE}

ACCESSORY LOCK RULE (MANDATORY IN ALL 4 CELLS):
- ${accessoryDirective}

${buildCoreStyleRequirements(grid)}

PET IDENTITY, REAL ANATOMY & CHARACTER SHEET:
- Name: ${pet.name}
- Species: ${profile.speciesLabel} (locomotion archetype: ${profile.locomotionType})
- MANDATORY REAL ANATOMY (FOLLOW STRICTLY IN ALL 4 CELLS): ${profile.anatomySummary}
- Personality: ${pet.personality}
- Chosen Accessory: ${accessoriesText}
- ${chosenAccessories.length > 0 ? 'MANDATORY VISUAL TRAITS & ACCESSORIES (MUST APPEAR IN ALL 4 CELLS)' : 'MANDATORY VISUAL TRAITS (MUST APPEAR IN ALL 4 CELLS, NO ACCESSORIES)'}: ${mandatoryTraitsText}
- Multimodal Character Sheet: ${characterSheet}
- Color Palette Guide: ${formatPaletteGuide(palette, chosenAccessories.length > 0)}

EXACT 2x2 QUADRUPED GALLOP CYCLE (CLASSIC 16-BIT CAT/DOG GALLOP — HEAD STRICTLY RIGHT, TAIL STRICTLY LEFT IN ALL 4 CELLS — NO TEXT LABELS):
- Row 1, Col 1 (Top-Left = run1): ${grid.poses[0]?.promptHint}
- Row 1, Col 2 (Top-Right = run2): ${grid.poses[1]?.promptHint}
- Row 2, Col 1 (Bottom-Left = run3): ${grid.poses[2]?.promptHint}
- Row 2, Col 2 (Bottom-Right = run4): ${grid.poses[3]?.promptHint}

Remember: EXACTLY 4 large widely spaced cells in a clean 2x2 grid on 100% pure flat solid magenta (${CHROMA_BG_HEX}), with generous empty ${CHROMA_BG_HEX} margins around EVERY sprite so NO sprite touches a neighbor or exceeds 42% of total image width/height. ${GALLOP_2X2_DIFFERENTIATION_RULE} ${MANDATORY_LEFT_TO_RIGHT_GALLOP_RULE} ${SINGLE_PET_PER_CELL_RULE} ${accessoryDirective}`;
}

export function buildAnchoredSheetPrompt(params: {
  pet: BackendPetInput;
  characterSheet: string;
  palette: PetPalette;
  grid: SheetGridSpec;
  visualTraits?: string[];
  speciesProfile?: SpeciesProfile;
  selectedAccessory?: string;
  hasStandingAnchor?: boolean;
}): string {
  const {
    pet,
    characterSheet,
    palette,
    grid,
    visualTraits,
    selectedAccessory,
    hasStandingAnchor,
  } = params;

  if (grid.sheet === 'gallop') {
    return buildGallopSheetPrompt(params);
  }

  const profile =
    params.speciesProfile ||
    pet.speciesProfile ||
    buildDefaultSpeciesProfile(pet.animalType, pet.customAnimalLabel);
  const effectiveSelectedAccessory = selectedAccessory ?? pet.selectedAccessory;
  const chosenAccessories = resolvePetSelectedAccessoryNames(
    pet.accessories,
    effectiveSelectedAccessory
  );
  const accessoriesText = chosenAccessories.length > 0 ? chosenAccessories.join(', ') : 'Nenhum';
  const accessoryDirective = buildStrictAccessoryPromptDirective(
    pet.accessories,
    effectiveSelectedAccessory
  );
  const mandatoryTraitsText = formatVisualTraitsBlock(pet, visualTraits);
  const winged = isWingedSpecies({
    animalType: pet.animalType,
    customAnimalLabel: pet.customAnimalLabel,
    speciesProfile: profile,
    description: pet.customDescription,
    characterSheet,
  });
  const isQuadrupedOrHopper =
    profile.locomotionType === 'quadruped' || profile.locomotionType === 'hopper';

  const runCycleRule =
    grid.sheet === 'secondary' && profile.locomotionType === 'hopper'
      ? `\n- STRICT GROUNDED 4-PHASE GALLOP RULE: ${QUADRUPED_GALLOP_ANTI_SUPERMAN_RULE} run1 (REAR PUSH-OFF: back paws planted pushing forward, chest slightly lifted, front paws reaching forward), run2 (ELEVATED STRIDE EXTENSION: elevated horizontal torso with clear belly gap, front legs reaching forward-and-down, hind legs trailing back, tail streaming), run3 (FRONT LANDING / CATCH: front paws firmly planted absorbing impact, hind legs swinging forward under belly), run4 (COILED / GATHERED SPRING: spine arched upward like a spring, front and hind legs pulled tightly underneath belly ready to launch — NEVER sitting upright!).`
      : grid.sheet === 'secondary' && profile.locomotionType === 'flyer'
        ? `\n- STRICT 4-BEAT FLIGHT CYCLE RULE: ALL four run poses (run1, run2, run3, run4) MUST clearly alternate wing angles (upstroke, mid-downstroke, downstroke, mid-upstroke) with the body centered inside each cell and wide clear empty margin around the wings. ${FLYER_DIRECTION_LOCK_RULE}`
        : '';

  const singlePetRule = isQuadrupedOrHopper ? `\n- SINGLE CHARACTER RULE: ${SINGLE_PET_PER_CELL_RULE}` : '';

  const wingedRule = winged
    ? `\n- WINGED SPECIES RULE (MANDATORY IN EVERY POSE): ${WINGED_SPECIES_MANDATORY_RULE}`
    : '';

  const directionLockTopBlock =
    grid.sheet === 'secondary'
      ? winged || profile.locomotionType === 'flyer'
        ? `\n${STRICT_DIRECTION_LOCK_RULE}\n${FLYER_DIRECTION_LOCK_RULE}\n`
        : isQuadrupedOrHopper
          ? `\n${STRICT_DIRECTION_LOCK_RULE}\n${QUADRUPED_ANTI_POSE_BLEED_RULE}\n${SINGLE_PET_PER_CELL_RULE}\n`
          : `\n${STRICT_DIRECTION_LOCK_RULE}\n`
      : isQuadrupedOrHopper
        ? `\n${QUADRUPED_ANTI_POSE_BLEED_RULE}\n${SINGLE_PET_PER_CELL_RULE}\n`
        : '';

  const standingAnchorLine =
    isQuadrupedOrHopper && hasStandingAnchor
      ? `\n- STANDING FOUR-LEGGED REFERENCE (walk1): An isolated standing side-profile sprite ("walk1") on neutral ${NEUTRAL_ANCHOR_HEX} is ALSO attached so you clearly see all four extended legs, full torso length, and belly clearance — use it as your anatomical proportion guide for crouching, stalking, jumping, and standing action poses.`
      : '';

  const quadrupedAnchorGuardLine = isQuadrupedOrHopper
    ? `\n- ${QUADRUPED_ANCHOR_STYLE_ONLY_RULE}${standingAnchorLine}`
    : '';

  return `Create the ${grid.title} (exact ${grid.cols} columns x ${grid.rows} rows = ${grid.poses.length} widely separated 16-bit HD sprites) for the EXACT SAME pixel art character shown in the attached PRIMARY MASTER SPRITE SHEET reference image (presented on a neutral light-gray ${NEUTRAL_ANCHOR_HEX} background strictly for clean, uncontaminated color reference; draw THIS NEW sheet on 100% pure flat solid magenta ${CHROMA_BG_HEX}).
${directionLockTopBlock}
VISUAL ANCHOR CONSISTENCY (CRITICAL):
- Match the attached primary sprite sheet's exact art style, 16-bit HD pixel density, 1px dark closed outline weight, head-to-body ratio, real species anatomy, appendages, eyes, facial expression style, colors, markings, and accessories 100% identically.
- STRICT COLOR & PALETTE LOCK: Match the EXACT fur/coat/feather RGB colors, warmth, and 3-to-4 tone shading of the reference sprites on ${NEUTRAL_ANCHOR_HEX}. NEVER let the ${CHROMA_BG_HEX} background tint or shift gray, white, yellow, brown, or green colors.
- Do NOT redesign the character, do NOT change colors or proportions, and keep the exact same character scale across every pose.${quadrupedAnchorGuardLine}

ACCESSORY LOCK RULE (MANDATORY IN ALL ${grid.poses.length} POSES):
- ${accessoryDirective}

${buildCoreStyleRequirements(grid)}${runCycleRule}${singlePetRule}${wingedRule}

PET IDENTITY, REAL ANATOMY & CHARACTER SHEET:
- Name: ${pet.name}
- Species: ${profile.speciesLabel} (locomotion archetype: ${profile.locomotionType})
- MANDATORY REAL ANATOMY (FOLLOW STRICTLY IN EVERY POSE): ${profile.anatomySummary}
- Personality: ${pet.personality}
- Chosen Accessory: ${accessoriesText}
- ${chosenAccessories.length > 0 ? 'MANDATORY VISUAL TRAITS & ACCESSORIES (MUST APPEAR IN EVERY SINGLE POSE)' : 'MANDATORY VISUAL TRAITS (MUST APPEAR IN EVERY SINGLE POSE, NO ACCESSORIES)'}: ${mandatoryTraitsText}
- Multimodal Character Sheet: ${characterSheet}
- Color Palette Guide: ${formatPaletteGuide(palette, chosenAccessories.length > 0)}

EXACT ${grid.cols}x${grid.rows} POSES (LEFT-TO-RIGHT, TOP-TO-BOTTOM, WIDE EMPTY ${CHROMA_BG_HEX} GAPS, NO TEXT LABELS):
${formatGridInstructions(grid)}

Remember: Draw ONLY the pet body isolated on pure flat solid magenta (${CHROMA_BG_HEX}) background — NEVER draw a glass pane, aquarium tank, screen border, diagonal reflection stripes, or rectangular frame. Generous wide empty spacing between every sprite on pure flat ${CHROMA_BG_HEX} so NO two poses ever touch or overlap. STRICT COLOR & PALETTE LOCK: match the exact reference colors from the neutral ${NEUTRAL_ANCHOR_HEX} sheet with zero tinting. ${accessoryDirective}`;
}

export function buildSecondarySheetPrompt(params: {
  pet: BackendPetInput;
  characterSheet: string;
  palette: PetPalette;
  grid: SheetGridSpec;
  visualTraits?: string[];
  speciesProfile?: SpeciesProfile;
  selectedAccessory?: string;
  hasStandingAnchor?: boolean;
}): string {
  return buildAnchoredSheetPrompt(params);
}

export function buildTertiarySheetPrompt(params: {
  pet: BackendPetInput;
  characterSheet: string;
  palette: PetPalette;
  grid: SheetGridSpec;
  visualTraits?: string[];
  speciesProfile?: SpeciesProfile;
  selectedAccessory?: string;
  hasStandingAnchor?: boolean;
}): string {
  return buildAnchoredSheetPrompt(params);
}

export const CRITICAL_FULL_SHEET_RECOLOR_RULE =
  'CRITICAL FULL-SHEET RECOLOR RULE: You MUST replace the light-gray mannequin fur in EVERY SINGLE CELL of the grid (especially top-left cell #1 as well as all other cells). ZERO cells may remain light-gray like IMAGE 1. Double-check that every single pose in the sheet has the exact same coat colors, spots/stripes, and markings as IMAGE 2 / IMAGE 3.';

export const BASE_CORE_A_ANTI_MANNEQUIN_WARNING =
  'WARNING — IMAGE 1 IS A BLANK COLORLESS POSE MANNEQUIN ONLY. DO NOT KEEP ITS WHITE/LIGHT-GRAY FUR COLOR IN ANY OF THE 9 CELLS! Completely repaint EVERY SINGLE CELL (all 9 poses from top-left to bottom-right) with the EXACT fur coat colors, black/dark patches, white chest/paws markings, and eye color of the real pet in IMAGE 2. If IMAGE 2 is a black or black-and-white tuxedo cat, the body, back, head, and tail MUST be rich dark black/charcoal pixel art in ALL 9 poses, NEVER blank white.';

export const WALK_B_CHAINING_RULE =
  'Match 100% the exact side-profile coat darkness, fur shade, and markings of IMAGE 3 (`walk1`) so frames 5–8 blend seamlessly with frames 1–4.';

export const RUN_B_CHAINING_RULE =
  'Match 100% the exact side-profile coat darkness, fur shade, and markings of IMAGE 3 (`run1`) — NEVER leave the torso gray!';

export const RUN_A_SIDE_ANCHOR_RULE =
  'Match 100% the exact 90-degree side-profile head shape, 1-eye profile view, coat darkness, fur shade, and markings of IMAGE 3 (`walk1`) across all 4 run cells — NEVER turn the head toward the camera!';

export const STRICT_SIDE_PROFILE_90_RULE =
  'STRICT 90-DEGREE SIDE PROFILE LOCK (EVERY CELL): Every single cell MUST stay in pure 90-degree horizontal side profile facing RIGHT (nose pointing right, ONLY ONE EYE visible on the side of the head). NEVER turn the head toward the camera, NEVER draw a front-facing or 3/4 face with 2 eyes, and NEVER copy the frontal head angle of IMAGE 2 or IMAGE 3 (`idle1`) — use IMAGE 2/3 strictly for fur colors, markings, and shading ONLY.';

export const EXACT_SILHOUETTE_LEG_ANGLE_TRACE_RULE =
  'EXACT SILHOUETTE & LEG-ANGLE TRACE: Copy the EXACT leg bends, lifted bent front paws, crossed legs under the belly, and spine tilt of EVERY SINGLE ONE of the 4 cells in IMAGE 1 pixel-for-pixel. Each of the 4 cells has a DIFFERENT leg posture — NEVER homogenize or clone the 4 poses!';

export const STRICT_COAT_FIDELITY_RULE =
  'STRICT COAT FIDELITY: Match the EXACT fur pattern and colors of IMAGE 2 and IMAGE 3 (color & markings ONLY — NEVER copy a front-facing head angle from `idle1`!). If the pet has a solid/cream/colorpoint coat (like a Siamese or solid black/white cat), keep the torso 100% SOLID with ZERO invented stripes or spots!';

export const GRAB_DANGLING_SILHOUETTE_RULE =
  'Cell 4 (`grab`, bottom-left): MUST keep the exact arched-back dangling silhouette from IMAGE 1 — pet suspended in mid-air by the scruff with all 4 legs hanging loosely downward, with ZERO hand, fingers, wrist, or cuff drawn above the back. NEVER draw it standing upright on hind legs!';

/**
 * Block 3: Faithful Template-Driven Reskin Prompt.
 * IMAGE 1 = Pose & Grid Master Template (PNG or JPEG)
 * IMAGE 2 = Customer's real pet photo
 * IMAGE 3 (optional, from 2nd sheet onward) = Clean cropped 16-bit anchor sprite on neutral #E6E6E6
 *   - For base_walk_b: walk1 from base_walk_a
 *   - For base_run_b: run1 from base_run_a
 *   - For other sheets: validated clean idle1 (or first verified colored/dark sprite)
 */
export function buildTemplateReskinPrompt(params: {
  pet: BackendPetInput;
  characterSheet: string;
  palette: PetPalette;
  templateSpec: Pick<TemplateSheetSpec, 'sheetKey' | 'cols' | 'rows' | 'poses'>;
  visualTraits?: string[];
  speciesProfile?: SpeciesProfile;
  selectedAccessory?: string;
  hasAnchorSprite?: boolean;
  anchorPoseLabel?: string;
  recolorRetryPoses?: string[];
  fullSheetRecolorRetry?: boolean;
  brightnessMismatchRetry?: boolean;
  cloneRetry?: boolean;
}): string {
  const {
    pet,
    characterSheet,
    palette,
    templateSpec,
    visualTraits,
    selectedAccessory,
    hasAnchorSprite = false,
    anchorPoseLabel,
    recolorRetryPoses,
    fullSheetRecolorRetry = false,
    brightnessMismatchRetry = false,
    cloneRetry = false,
  } = params;
  const profile =
    params.speciesProfile ||
    pet.speciesProfile ||
    buildDefaultSpeciesProfile(pet.animalType, pet.customAnimalLabel);
  const effectiveSelectedAccessory = selectedAccessory ?? pet.selectedAccessory;
  const chosenAccessories = resolvePetSelectedAccessoryNames(
    pet.accessories,
    effectiveSelectedAccessory
  );
  const accessoryDirective = buildStrictAccessoryPromptDirective(
    pet.accessories,
    effectiveSelectedAccessory
  );
  const mandatoryTraitsText = formatVisualTraitsBlock(pet, visualTraits);
  const winged = isWingedSpecies({
    animalType: pet.animalType,
    customAnimalLabel: pet.customAnimalLabel,
    speciesProfile: profile,
    description: pet.customDescription,
    characterSheet,
  });

  const resolvedAnchorLabel = (
    anchorPoseLabel ||
    (templateSpec.sheetKey === 'base_walk_b'
      ? 'walk1'
      : templateSpec.sheetKey === 'base_run_b'
        ? 'run1'
        : 'idle1')
  )
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 32) || 'idle1';

  const isLocomotionTemplate =
    templateSpec.sheetKey === 'base_walk_a' ||
    templateSpec.sheetKey === 'base_walk_b' ||
    templateSpec.sheetKey === 'base_run_a' ||
    templateSpec.sheetKey === 'base_run_b' ||
    templateSpec.sheetKey === 'base_walk' ||
    templateSpec.sheetKey === 'base_run';

  const anchorImageLine = hasAnchorSprite
    ? `\nIMAGE 3 is the APPROVED 16-BIT PIXEL ART ANCHOR SPRITE (\`${resolvedAnchorLabel}\`) of this exact pet on neutral ${NEUTRAL_ANCHOR_HEX} background.`
    : '';

  const anchorRuleLine = hasAnchorSprite
    ? isLocomotionTemplate
      ? `\n3. Match IMAGE 3's exact 16-bit pixel art style, palette RGB colors, coat darkness, 1px dark outline, head-to-body ratio, and markings 100% identically across every cell — FOR COLORS & MARKINGS ONLY, strictly keeping IMAGE 1's pure 90-degree side-profile head angle (only 1 eye visible, NEVER turning the face toward the camera).`
      : `\n3. Match IMAGE 3's exact 16-bit pixel art style, palette RGB colors, coat darkness, 1px dark outline, head-to-body ratio, and markings 100% identically across every cell.`
    : '';

  const sheetSpecificRules: string[] = [];
  if (templateSpec.sheetKey === 'base_core_a') {
    sheetSpecificRules.push(BASE_CORE_A_ANTI_MANNEQUIN_WARNING);
  } else {
    sheetSpecificRules.push(
      `WARNING — IMAGE 1 IS A BLANK COLORLESS POSE MANNEQUIN ONLY (silhouette guide, NEVER a color reference). Completely repaint EVERY SINGLE CELL with the real fur coat colors and markings of IMAGE 2${hasAnchorSprite ? ` and IMAGE 3 (\`${resolvedAnchorLabel}\`)` : ''}.`
    );
  }
  if (isLocomotionTemplate) {
    sheetSpecificRules.push(STRICT_SIDE_PROFILE_90_RULE);
    sheetSpecificRules.push(EXACT_SILHOUETTE_LEG_ANGLE_TRACE_RULE);
    sheetSpecificRules.push(STRICT_COAT_FIDELITY_RULE);
  }
  if (templateSpec.sheetKey === 'base_walk_b' && hasAnchorSprite) {
    sheetSpecificRules.push(`HALF-CYCLE COLOR CONTINUITY (walk5..walk8): ${WALK_B_CHAINING_RULE}`);
  }
  if (templateSpec.sheetKey === 'base_run_a' && hasAnchorSprite && resolvedAnchorLabel === 'walk1') {
    sheetSpecificRules.push(`SIDE-PROFILE CONTINUITY (run1..run4 from walk1): ${RUN_A_SIDE_ANCHOR_RULE}`);
  }
  if (templateSpec.sheetKey === 'base_run_b' && hasAnchorSprite) {
    sheetSpecificRules.push(`HALF-CYCLE COLOR CONTINUITY (run5..run8): ${RUN_B_CHAINING_RULE}`);
  }
  if (templateSpec.sheetKey === 'base_core_b') {
    sheetSpecificRules.push(GRAB_DANGLING_SILHOUETTE_RULE);
  }
  const sheetSpecificBlock =
    sheetSpecificRules.length > 0 ? `\n\n${sheetSpecificRules.join('\n')}` : '';

  const wingedRuleLine = winged
    ? `\n- WINGED SPECIES RULE: ${WINGED_SPECIES_MANDATORY_RULE}`
    : '';

  const cleanRetryPoses = Array.isArray(recolorRetryPoses)
    ? recolorRetryPoses
        .map((p) => String(p || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32))
        .filter(Boolean)
        .slice(0, 9)
    : [];
  const retryAnchorRefText = hasAnchorSprite
    ? `the ${resolvedAnchorLabel} anchor sprite (IMAGE 3) and customer photo (IMAGE 2)`
    : `the customer's real pet photo (IMAGE 2) and the Color Palette Guide below`;
  const retryRecolorWarning =
    fullSheetRecolorRetry || cleanRetryPoses.length >= templateSpec.poses.length
      ? `\n7. MANDATORY FULL-SHEET REPAINT CORRECTION${cleanRetryPoses.length > 0 ? ` FOR POSE(S) [${cleanRetryPoses.join(', ')}]` : ''}: On the previous attempt, the sheet came out BLANK WHITE / LIGHT-GRAY like the unpainted mannequin in IMAGE 1! You MUST completely discard IMAGE 1's white/gray fur color and repaint ALL ${templateSpec.poses.length} CELLS from scratch with rich, accurate fur coat colors, dark/black coat areas, markings, and eye colors matching ${retryAnchorRefText}. ZERO blank white/gray mannequin cells allowed!`
      : cleanRetryPoses.length > 0
        ? `\n7. MANDATORY RECOLOR CORRECTION FOR POSE(S) [${cleanRetryPoses.join(', ')}]: On the previous attempt, the cell(s) "${cleanRetryPoses.join(', ')}" mistakenly kept the light-gray/white mannequin fur from IMAGE 1. You MUST fully recolor "${cleanRetryPoses.join(', ')}" (and EVERY other cell in the grid) with the EXACT same fur/coat colors, darkness, markings, and shading as ${retryAnchorRefText}.`
        : '';

  const brightnessRetryWarning = brightnessMismatchRetry
    ? `\n8. MANDATORY COAT-DARKNESS & TORSO-SHADE CORRECTION: On the previous attempt, the torso/coat brightness of frames 5–8 drifted noticeably lighter/grayer than IMAGE 3 (\`${resolvedAnchorLabel}\`). You MUST match 100% of IMAGE 3's exact torso darkness, fur hex tones, black/dark patches, and contrast across all 4 cells so frames 5–8 are visually indistinguishable in color from frames 1–4!`
    : '';

  const cloneRetryWarning = cloneRetry
    ? templateSpec.sheetKey === 'base_walk_a'
      ? `\n${brightnessMismatchRetry ? '9' : '8'}. MANDATORY ANTI-CLONE CORRECTION: On the previous attempt, walk1, walk2, and walk3 came out nearly identical with stiff legs! You MUST trace IMAGE 1's 4 distinct leg silhouettes strictly: walk2 MUST clearly show the front paw lifted and bent forward off the ground, and walk3 MUST clearly show the legs crossed tightly underneath the belly! Every single one of the 4 cells MUST have a visibly different leg silhouette.`
      : `\n${brightnessMismatchRetry ? '9' : '8'}. MANDATORY ANTI-CLONE CORRECTION: On the previous attempt, the frames came out nearly identical with stiff legs! You MUST trace IMAGE 1's 4 distinct leg bends, lifted paws, crossed legs under the belly, and spine tilt pixel-for-pixel so every single cell has a clearly different motion silhouette.`
    : '';

  const cellOrderList = templateSpec.poses
    .map((pose, idx) => {
      const r = Math.floor(idx / templateSpec.cols) + 1;
      const c = (idx % templateSpec.cols) + 1;
      return `Row ${r}, Col ${c} = ${pose}`;
    })
    .join(' | ');

  return `PIXEL ART CHARACTER RESKIN — STRICT POSE & GRID LOCK:
IMAGE 1 is the MASTER POSE & GRID TEMPLATE (${templateSpec.cols} columns x ${templateSpec.rows} rows = ${templateSpec.poses.length} cells) — SILHOUETTE & POSE SKELETON ONLY, NEVER A COLOR REFERENCE.
IMAGE 2 is the CUSTOMER'S REAL PET PHOTO.${anchorImageLine}

${CRITICAL_FULL_SHEET_RECOLOR_RULE}${sheetSpecificBlock}

RULES:
1. Preserve 100% of the exact grid layout, cell spacing, margins, facing direction, body orientation, spine curve, head angle, leg/paw/wing/tail positions, and frame-to-frame animation rhythm of IMAGE 1. Do NOT invent new poses, do NOT flip directions, do NOT move sprites out of their cells.
2. Replace the generic blank mannequin character with the EXACT real pet from IMAGE 2 (exact breed, fur/coat/feather/scale colors, dark/black coat areas, spots, stripes, ear shape, face, eye color, tail markings) — completely ignoring the sitting/lying posture of IMAGE 2.${anchorRuleLine}
4. Render in crisp 16-bit HD pixel art (SNES/GBA style, clean 1px dark closed outline, 3-to-4 tone cel shading) on a 100% flat solid uniform ${CHROMA_BG_HEX} pure magenta chroma background.
5. NO grid lines, NO boxes, NO borders, NO frames, NO drop shadows, NO ground lines, NO text or labels.
6. ACCESSORY LOCK (ALL ${templateSpec.poses.length} CELLS): ${accessoryDirective}${retryRecolorWarning}${brightnessRetryWarning}${cloneRetryWarning}${wingedRuleLine}

PET IDENTITY & PALETTE REFERENCE:
- Name: ${pet.name} | Species: ${profile.speciesLabel}
- Visual traits: ${mandatoryTraitsText}
- Color Palette Guide: ${formatPaletteGuide(palette, chosenAccessories.length > 0)}
- Character Sheet Summary: ${characterSheet}
- Cell order (${templateSpec.cols}x${templateSpec.rows}, left-to-right, top-to-bottom, NO labels drawn): ${cellOrderList}`;
}

/**
 * Block 4: Exclusive Duo Tumble Reskin Prompt (2x2 -> tumble1..tumble4).
 * IMAGE 1 = 2x2 Master Tumble Template (VERY LIGHT WHITE-GRAY mannequin = PET 1; MEDIUM-GRAY mannequin = PET 2)
 * IMAGE 2 = Photo or clean neutral anchor sprite of PET 1
 * IMAGE 3 = Photo or clean neutral anchor sprite of PET 2
 */
export function buildDuoTumbleReskinPrompt(params: {
  pet1: BackendPetInput;
  pet2: BackendPetInput;
  palette1: PetPalette;
  palette2: PetPalette;
  characterSheet1?: string;
  characterSheet2?: string;
  selectedAccessory?: string;
}): string {
  const { pet1, pet2, palette1, palette2, characterSheet1, characterSheet2, selectedAccessory } =
    params;
  const effectiveAccessory = selectedAccessory ?? pet1.selectedAccessory;
  const chosenAccessories1 = resolvePetSelectedAccessoryNames(pet1.accessories, effectiveAccessory);
  const chosenAccessories2 = resolvePetSelectedAccessoryNames(pet2.accessories, pet2.selectedAccessory);
  const accessoryDirective1 = buildStrictAccessoryPromptDirective(
    pet1.accessories,
    effectiveAccessory
  );

  return `2x2 PIXEL ART DUO TUMBLE RESKIN — STRICT POSE & GRID LOCK:
IMAGE 1 is the 2x2 MASTER TUMBLE TEMPLATE (4 cells: tumble1, tumble2, tumble3, tumble4) showing TWO pets tumbling playfully together.
Notice the two distinct gray mannequins in IMAGE 1: the VERY LIGHT WHITE-GRAY mannequin is PET 1, and the MEDIUM-GRAY mannequin is PET 2.
IMAGE 2 is PET 1 (${pet1.name}).
IMAGE 3 is PET 2 (${pet2.name}).

RULES:
1. Preserve 100% of the exact 2x2 grid, cell margins, overlapping body positions, tumbling angles, and animation progression of IMAGE 1.
2. Reskin the VERY LIGHT WHITE-GRAY mannequin into PET 1 (exact colors, markings, ears, tail, and 16-bit pixel art style of IMAGE 2).
3. Reskin the MEDIUM-GRAY mannequin into PET 2 (exact colors, markings, ears, tail, and 16-bit pixel art style of IMAGE 3).
4. Keep both pets clearly distinguishable in every cell (zero color bleeding between them).
5. Render in crisp 16-bit HD pixel art (1px dark closed outline, 3-to-4 tone cel shading) on a 100% flat solid uniform ${CHROMA_BG_HEX} pure magenta chroma background. NO grid lines, NO borders, NO shadows, NO text.

DUO IDENTITY REFERENCE:
- PET 1 (VERY LIGHT WHITE-GRAY mannequin): ${pet1.name} — ${formatPaletteGuide(palette1, chosenAccessories1.length > 0)}. ${characterSheet1 ? `Summary: ${characterSheet1.slice(0, 380)}` : ''} ${accessoryDirective1}
- PET 2 (MEDIUM-GRAY mannequin): ${pet2.name} — ${formatPaletteGuide(palette2, chosenAccessories2.length > 0)}. ${characterSheet2 ? `Summary: ${characterSheet2.slice(0, 380)}` : ''}
- Cell order (2x2, NO labels drawn): Row 1, Col 1 = tumble1 | Row 1, Col 2 = tumble2 | Row 2, Col 1 = tumble3 | Row 2, Col 2 = tumble4`;
}
