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
  buildStrictAccessoryPromptDirective,
  resolvePetSelectedAccessoryNames,
} from './storeCatalog.js';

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
    const idleBase = ov.idle || 'perched calmly facing right on both bird feet with wings folded';
    const walkBase = ov.walk || 'cute small perched bird hop/step sideways facing right with wings tucked';
    const happyBase = ov.happy || 'chirping happily facing right with cheerful squinted eyes and fluttering wings';
    const stretchBase = ov.stretch || 'stretching one wing and tail feathers out gracefully';
    return [
      { name: 'idle1', promptHint: `${idleBase}, bright alert eyes open` },
      { name: 'idle2', promptHint: `${idleBase}, gentle blinking eyes closed` },
      { name: 'idle3', promptHint: `${idleBase}, cute curious head tilt` },
      { name: 'sit_front', promptHint: 'perched calmly facing slightly toward viewer, warm adorable expression' },
      { name: 'walk1', promptHint: `${walkBase}, frame 1 step forward` },
      { name: 'walk2', promptHint: `${walkBase}, frame 2 tiny mid-hop lift` },
      { name: 'walk3', promptHint: `${walkBase}, frame 3 alternate foot step` },
      { name: 'walk4', promptHint: `${walkBase}, frame 4 landing neatly perched` },
      { name: 'happy1', promptHint: `${happyBase}, pose 1` },
      { name: 'happy2', promptHint: `${happyBase}, pose 2 excited bounce with beak open singing` },
      { name: 'happy3', promptHint: `${happyBase}, pose 3 affectionate puffed cozy feathers` },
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
      { name: 'walk1', promptHint: `${walkBase}, frame 1 tail fin sweeping left` },
      { name: 'walk2', promptHint: `${walkBase}, frame 2 body smoothly gliding straight` },
      { name: 'walk3', promptHint: `${walkBase}, frame 3 tail fin sweeping right` },
      { name: 'walk4', promptHint: `${walkBase}, frame 4 pectoral fins stroking smoothly` },
      { name: 'happy1', promptHint: `${happyBase}, frame 1 cheerful upward curve` },
      { name: 'happy2', promptHint: `${happyBase}, frame 2 excited fin flare` },
      { name: 'happy3', promptHint: `${happyBase}, frame 3 affectionate happy float` },
      { name: 'stretch1', promptHint: `${stretchBase}` },
    ];
  }

  if (loco === 'crawler') {
    const idleBase = ov.idle || 'resting low on the ground facing right with alert bright eyes';
    const walkBase = ov.walk || 'low steady crawling/slithering cycle facing right close to ground';
    const happyBase = ov.happy || 'happy cheerful head bob facing right with bright smiling eyes';
    const stretchBase = ov.stretch || 'stretching body and neck forward relaxed low on ground';
    return [
      { name: 'idle1', promptHint: `${idleBase}, eyes open` },
      { name: 'idle2', promptHint: `${idleBase}, gentle blinking eyes closed` },
      { name: 'idle3', promptHint: `${idleBase}, curious slight head tilt` },
      { name: 'sit_front', promptHint: 'resting low facing slightly toward viewer with adorable friendly expression' },
      { name: 'walk1', promptHint: `${walkBase}, frame 1 forward extension` },
      { name: 'walk2', promptHint: `${walkBase}, frame 2 mid-glide shift` },
      { name: 'walk3', promptHint: `${walkBase}, frame 3 alternate stride/coil` },
      { name: 'walk4', promptHint: `${walkBase}, frame 4 recovery step/coil` },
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
      promptHint: `complete 4-paw diagonal gait side-profile walking cycle facing right (ALL 4 front and hind paws actively moving, STRICTLY FORBIDDEN to keep hind legs static or copied from sitting/standing) — phase 1: left front paw extended forward and right hind paw pushing off backward, while right front paw and left hind paw cross under the torso${walkHint}`,
    },
    {
      name: 'walk2',
      promptHint: `complete 4-paw diagonal gait side-profile walking cycle facing right (ALL 4 front and hind paws actively moving, STRICTLY FORBIDDEN to keep hind legs static or copied from sitting/standing) — phase 2: left front paw planted on the ground bearing weight and left hind paw advancing flexed forward, with slight hip lift and natural tail sway${walkHint}`,
    },
    {
      name: 'walk3',
      promptHint: `complete 4-paw diagonal gait side-profile walking cycle facing right (ALL 4 front and hind paws actively moving, STRICTLY FORBIDDEN to keep hind legs static or copied from sitting/standing) — phase 3: right front paw extended forward and left hind paw pushing off backward, with opposite front and hind paws passing under the torso${walkHint}`,
    },
    {
      name: 'walk4',
      promptHint: `complete 4-paw diagonal gait side-profile walking cycle facing right (ALL 4 front and hind paws actively moving, STRICTLY FORBIDDEN to keep hind legs static or copied from sitting/standing) — phase 4: right front paw planted on the ground bearing weight and right hind paw advancing flexed forward, completing the fluid stride${walkHint}`,
    },
    { name: 'happy1', promptHint: `happy joyful pose facing right, cheerful squinted smiling eyes${happyHint}` },
    { name: 'happy2', promptHint: `excited happy bounce pose, beaming expression${happyHint}` },
    { name: 'happy3', promptHint: `affectionate content smiling pose${happyHint}` },
    { name: 'stretch1', promptHint: `stretching forward low and playfully${stretchHint}` },
  ];
}

function buildSecondaryPoses(speciesProfile?: SpeciesProfile): SheetPoseSpec[] {
  const ov = speciesProfile?.poseOverrides || {};
  const loco = speciesProfile?.locomotionType || 'quadruped';

  if (loco === 'flyer') {
    const runBase = ov.run || 'full wing-flap mid-air flying cycle facing right with wings spread';
    const sleepBase = ov.sleep || 'fluffed up peacefully perched asleep with eyes gently closed';
    const jumpBase = ov.jump || 'energetic upward takeoff with strong wingbeat';
    return [
      { name: 'run1', promptHint: `${runBase}, frame 1 wings raised high at top of upstroke` },
      { name: 'run2', promptHint: `${runBase}, frame 2 wings sweeping powerfully downward` },
      { name: 'run3', promptHint: `${runBase}, frame 3 wings extended low at bottom of downstroke` },
      { name: 'run4', promptHint: `${runBase}, frame 4 wings folding slightly for upward recovery` },
      { name: 'crouch', promptHint: 'crouched low perched ready to take off facing right, intense curious eyes' },
      { name: 'stalk', promptHint: 'leaning forward curiously perched facing right peering closely' },
      { name: 'jump', promptHint: `${jumpBase}, facing right` },
      { name: 'sprint', promptHint: 'sleek high-speed swooping dive flight facing right, wings swept back' },
      { name: 'sleep1', promptHint: `${sleepBase}, calm resting breath` },
      { name: 'sleep2', promptHint: `${sleepBase}, gentle breathing rise` },
      { name: 'stretch2', promptHint: ov.stretch || 'both wings raised in a proud bird stretch facing right' },
      { name: 'grab', promptHint: 'gently held mid-air looking surprised with tiny feet tucked and wings fluttering slightly' },
    ];
  }

  if (loco === 'aquatic') {
    const runBase = ov.run || 'fast sleek darting underwater swim facing right';
    const sleepBase = ov.sleep || 'calmly floating horizontally asleep with eyes gently closed and relaxed fins';
    const jumpBase = ov.jump || 'playful curved upward dart through water facing right';
    return [
      { name: 'run1', promptHint: `${runBase}, frame 1 sleek forward thrust` },
      { name: 'run2', promptHint: `${runBase}, frame 2 tail fin snapped powerfully left` },
      { name: 'run3', promptHint: `${runBase}, frame 3 streamlined glide burst` },
      { name: 'run4', promptHint: `${runBase}, frame 4 tail fin snapped powerfully right` },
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
      { name: 'run1', promptHint: `${runBase}, frame 1` },
      { name: 'run2', promptHint: `${runBase}, frame 2` },
      { name: 'run3', promptHint: `${runBase}, frame 3` },
      { name: 'run4', promptHint: `${runBase}, frame 4` },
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

  if (loco === 'hopper') {
    return [
      {
        name: 'run1',
        promptHint: `continuous dynamic gallop/running cycle facing right (STRICTLY FORBIDDEN to sit or stand still) — phase 1: powerful rear push-off with body leaning forward${runHint}`,
      },
      {
        name: 'run2',
        promptHint: `continuous dynamic gallop/running cycle facing right (STRICTLY FORBIDDEN to sit or stand still) — phase 2: extended aerial gallop suspension phase with all 4 paws stretched out${runHint}`,
      },
      {
        name: 'run3',
        promptHint: `continuous dynamic gallop/running cycle facing right (STRICTLY FORBIDDEN to sit or stand still) — phase 3: front paws landing forward absorbing impact${runHint}`,
      },
      {
        name: 'run4',
        promptHint: `continuous dynamic gallop/running cycle facing right (STRICTLY FORBIDDEN to sit or stand still) — phase 4: gathered tucked body with hind paws brought under torso ready for next impulse${runHint}`,
      },
      { name: 'crouch', promptHint: 'low crouched ready stance facing right, focused cute eyes' },
      { name: 'stalk', promptHint: 'stealthy low sneaking stride facing right, intense curious eyes' },
      { name: 'jump', promptHint: `energetic upward jump facing right${jumpHint}` },
      { name: 'sprint', promptHint: `maximum-speed dash facing right, dynamic lean${runHint}` },
      { name: 'sleep1', promptHint: `curled up peacefully asleep on ground, eyes gently closed${sleepHint}` },
      { name: 'sleep2', promptHint: `curled up peacefully asleep on ground, gentle breathing rise${sleepHint}` },
      { name: 'stretch2', promptHint: `proud full body stretch facing right${stretchHint}` },
      { name: 'grab', promptHint: 'gently lifted mid-air by the torso, limbs dangling softly, surprised cute face' },
    ];
  }

  // Quadruped grounded low gallop: at least 3 of 4 frames have paws planted on the ground baseline
  return [
    {
      name: 'run1',
      promptHint: `grounded low gallop/running cycle facing right (STRICTLY FORBIDDEN to sit or stand still; at least 3 of 4 run frames MUST have paws planted on the ground line; STRICTLY FORBIDDEN to draw 3 consecutive airborne stretched frames) — phase 1: powerful rear push-off with hind paws firmly planted on the ground line and front paws projected forward${runHint}`,
    },
    {
      name: 'run2',
      promptHint: `grounded low gallop/running cycle facing right (STRICTLY FORBIDDEN to sit or stand still; ONLY frame without ground contact; STRICTLY FORBIDDEN to draw 3 consecutive airborne stretched frames) — phase 2: brief low aerial gallop suspension skimming close to the ground line${runHint}`,
    },
    {
      name: 'run3',
      promptHint: `grounded low gallop/running cycle facing right (STRICTLY FORBIDDEN to sit or stand still; at least 3 of 4 run frames MUST have paws planted on the ground line) — phase 3: front paws landing firmly planted on the ground line absorbing the stride${runHint}`,
    },
    {
      name: 'run4',
      promptHint: `grounded low gallop/running cycle facing right (STRICTLY FORBIDDEN to sit or stand still; at least 3 of 4 run frames MUST have paws planted on the ground line) — phase 4: low gathered tucked body with hind paws brought under torso touching the ground line ready for next impulse${runHint}`,
    },
    { name: 'crouch', promptHint: 'low crouched ready stance facing right, focused cute eyes' },
    { name: 'stalk', promptHint: 'stealthy low sneaking stride facing right, intense curious eyes' },
    { name: 'jump', promptHint: `energetic upward jump facing right${jumpHint}` },
    { name: 'sprint', promptHint: `maximum-speed dash facing right, dynamic lean${runHint}` },
    { name: 'sleep1', promptHint: `curled up peacefully asleep on ground, eyes gently closed${sleepHint}` },
    { name: 'sleep2', promptHint: `curled up peacefully asleep on ground, gentle breathing rise${sleepHint}` },
    { name: 'stretch2', promptHint: `proud full body stretch facing right${stretchHint}` },
    { name: 'grab', promptHint: 'gently lifted mid-air by the torso, limbs dangling softly, surprised cute face' },
  ];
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
 * Sheet 2 (Movement, Sleep & Physics): 4x3 = 12 roomy poses anchored to Sheet 1.
 */
export const SECONDARY_SHEET_GRID: SheetGridSpec = {
  sheet: 'secondary',
  title: 'MOVEMENT & SLEEP SPRITE SHEET (Sheet 2 of 3)',
  cols: 4,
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

export function getSecondarySheetGrid(
  _personality?: PersonalityId,
  speciesProfile?: SpeciesProfile
): SheetGridSpec {
  return {
    sheet: 'secondary',
    title: 'MOVEMENT & SLEEP SPRITE SHEET (Sheet 2 of 3)',
    cols: 4,
    rows: 3,
    aspectRatio: '4:3',
    poses: buildSecondaryPoses(speciesProfile),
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
      ? 'raising one wing/beak forward'
      : loco === 'aquatic'
        ? 'flicking pectoral fin/mouth forward'
        : loco === 'crawler'
          ? 'nudging head/front limb forward'
          : 'raising/extending one front limb forward';

  switch (personality) {
    case 'brabo':
      return [
        { name: 'hiss', promptHint: `grumpy puffed/defensive stance, fierce cute scowl${hissOv}, body isolated on solid green` },
        { name: 'bite', promptHint: 'feisty playful forward nibble/snap lunge with wide expressive eyes, body isolated on solid green' },
        { name: 'scratch_prep', promptHint: `ready wind-up stance ${gestureActor}, grumpy focused eyebrows, body ONLY with zero props or lines` },
        { name: 'scratch', promptHint: `quick playful swipe/nudge ${gestureActor}, body ONLY isolated on solid #00FF00 with NO slash lines, NO glass, NO frame` },
        { name: 'flip', promptHint: 'feisty mid-air/dynamic sideways dodge roll' },
        { name: 'spin_jump', promptHint: 'energetic feisty pounce/dart burst' },
      ];
    case 'eletrico':
      return [
        { name: 'hiss', promptHint: `hyper-alert startled pose, wide sparkling eyes${hissOv}, body isolated on solid green` },
        { name: 'bite', promptHint: 'playful speedy forward chomp/lunge, body isolated on solid green' },
        { name: 'scratch_prep', promptHint: `eager wind-up pose ${gestureActor}, body ONLY with zero props or lines` },
        { name: 'scratch', promptHint: `playful fast pat/flick ${gestureActor}, body ONLY isolated on solid #00FF00 with NO slash lines, NO glass, NO frame` },
        { name: 'flip', promptHint: 'acrobatic mid-air somersault/twirl pose' },
        { name: 'spin_jump', promptHint: 'joyful spinning star-burst leap/loop' },
      ];
    case 'dorminhoco':
      return [
        { name: 'hiss', promptHint: `sleepy mildly annoyed grumble pose, half-closed eyes${hissOv}, body isolated on solid green` },
        { name: 'bite', promptHint: 'big cozy wide-mouth sleepy yawn, body isolated on solid green' },
        { name: 'scratch_prep', promptHint: `lazy gentle pose ${gestureActor}, body ONLY with zero props or lines` },
        { name: 'scratch', promptHint: `gentle lazy pat/nudge ${gestureActor}, body ONLY isolated on solid #00FF00 with NO slash lines, NO glass, NO frame` },
        { name: 'flip', promptHint: 'playful relaxed roll/turn showing cozy underside' },
        { name: 'spin_jump', promptHint: 'soft small cheerful bounce/drift' },
      ];
    default:
      return [
        { name: 'hiss', promptHint: `playful startled spook pose${hissOv}, body isolated on solid green` },
        { name: 'bite', promptHint: 'playful gentle nibble/nudge forward, body isolated on solid green' },
        { name: 'scratch_prep', promptHint: `cute playful ready pose ${gestureActor}, body ONLY with zero props or lines` },
        { name: 'scratch', promptHint: `cute playful pat/nudge ${gestureActor}, body ONLY isolated on solid #00FF00 with NO slash lines, NO glass, NO frame` },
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

  const fall1Hint =
    ov.fall ||
    (loco === 'flyer'
      ? 'gliding smoothly downward with both wings open wide'
      : loco === 'aquatic'
        ? 'drifting gracefully suspended in water with fins spread'
        : 'mid-air falling pose 1, balanced and cute');
  const fall2Hint =
    ov.fall
      ? `${ov.fall}, alternate frame 2 preparing to settle`
      : loco === 'flyer'
        ? 'gliding softly downward with wings angled ready to land on feet'
        : loco === 'aquatic'
          ? 'drifting gently stabilizing fins calmly'
          : 'mid-air falling pose 2, preparing to land safely';

  const tapBase =
    ov.screenTap ||
    (loco === 'flyer'
      ? 'facing viewer curiously pecking gently forward with beak'
      : loco === 'aquatic'
        ? 'facing viewer pressing mouth softly forward curiously'
        : loco === 'crawler'
          ? 'facing viewer lifting head curiously forward'
          : 'facing forward playfully raising one front limb in a cute patting gesture');

  const basePoses: SheetPoseSpec[] = [
    { name: 'fall1', promptHint: fall1Hint },
    { name: 'fall2', promptHint: fall2Hint },
    ...personalityPoses,
    {
      name: 'screen_tap1',
      promptHint: `${tapBase} (frame 1) — draw ONLY the isolated pet body on solid #00FF00, NEVER draw a glass pane, screen border, diagonal reflection stripes, or rectangular frame`,
    },
    {
      name: 'screen_tap2',
      promptHint: `${tapBase} (frame 2 animated reaction with bright curious eyes) — draw ONLY the isolated pet body on solid #00FF00, NEVER draw a glass pane, screen border, diagonal reflection stripes, or rectangular frame`,
    },
    {
      name: 'groom',
      promptHint:
        loco === 'flyer'
          ? 'calmly preening wing feathers with beak, happy closed eyes, body isolated on solid green'
          : loco === 'aquatic'
            ? 'calmly blowing a tiny cute expression while hovering happily, body isolated on solid green'
            : 'calm happy self-care/relaxing pose with eyes happily closed, body isolated on solid green',
    },
    {
      name: 'curious',
      promptHint:
        'leaning slightly forward attentively with big curious sparkling eyes, body isolated on solid green',
    },
  ];

  const validCustoms = Array.isArray(customActions) ? customActions.slice(0, 3) : [];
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

  const removableOrder = ['groom', 'curious', 'fall2', 'scratch_prep', 'bite', 'spin_jump'];
  const toRemove = new Set(removableOrder.slice(0, validCustoms.length * 2));
  const keptBase = basePoses.filter((p) => !toRemove.has(p.name));

  const customPoses: SheetPoseSpec[] = [];
  for (let i = 0; i < validCustoms.length; i++) {
    const action = validCustoms[i];
    const safeId = action.id || `custom${i + 1}`;
    customPoses.push(
      {
        name: `${safeId}_1`,
        promptHint: `EXCLUSIVE CLIENT TRICK "${action.label}" (frame 1 of 2): ${action.frame1Prompt}, strictly faithful to the real species anatomy, body isolated on solid #00FF00 with NO text, NO props frame, NO shadows`,
      },
      {
        name: `${safeId}_2`,
        promptHint: `EXCLUSIVE CLIENT TRICK "${action.label}" (frame 2 of 2): ${action.frame2Prompt}, strictly faithful to the real species anatomy, body isolated on solid #00FF00 with NO text, NO props frame, NO shadows`,
      }
    );
  }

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
  speciesProfile?: SpeciesProfile
): SheetGridSpec {
  if (sheet === 'primary') return getPrimarySheetGrid(speciesProfile);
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

const CORE_STYLE_REQUIREMENTS = `MANDATORY ART DIRECTION:
- High-detail 16-bit / 32-bit modern pixel art sprite sheet (SNES/GBA anime-cute style, Stardew Valley / modern indie quality), crisp 1px dark outline, rich 3-tone cel shading, expressive eyes with white specular highlights, faithful colors, real anatomical texture (feathers, scales, shell, smooth skin, plush, or coat), silhouette, and exact markings from the reference photo.
- Strictly FORBIDDEN: NOT chunky 8-bit Atari blocks, NO blurry anti-aliasing, NO checkerboard background, NO drop shadows, NO ground shadows, NO grid lines, NO borders, NO frames, NO text or labels inside the cells. NEVER add mammal ears, extra legs, or fur if the real species does not have them.
- BACKGROUND & SPACING: Generous wide empty spacing between every sprite on a flat solid chroma green (#00FF00) background so NO two poses ever touch or overlap. NO grid lines, NO borders, NO frames, NO drop shadows, NO text labels.
- ISOLATED BODY RULE (CRITICAL FOR screen_tap AND scratch POSES): Draw ONLY the pet body isolated on solid #00FF00 background — NEVER draw a glass pane, screen border, aquarium tank, window, diagonal reflection stripes, claw marks, or rectangular frame.
- LAYOUT & SCALE: Place each sprite cleanly inside an invisible, spacious 4x3 arrangement with wide pure #00FF00 margins between every column and every row. Every pose must depict the EXACT SAME character at the EXACT SAME consistent body scale and proportion.`;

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

  const previewAnchorBlock = hasPreviewAnchor
    ? `
APPROVED PIXEL ART PREVIEW ANCHOR (CRITICAL — 100% VISUAL CONSISTENCY):
- The FIRST attached reference image is the exact 16-bit pixel art preview ("idle1") shown on a neutral light-gray (#EFEFEF) background that the customer already saw and approved before checkout.
- You MUST treat that approved pixel art sprite as the STRICT VISUAL MASTER ANCHOR for all ${grid.poses.length} poses in this sheet: preserve its exact face, eye shape, colors, spots/stripes, ear/beak/fin proportions, 1px dark outline style, pixel density, shading style, and accessories 100% identically.
- STRICT COLOR & PALETTE LOCK: Match the EXACT fur/coat RGB colors, warmth, and shading tones of the reference sprites. NEVER let the #00FF00 background tint or shift gray, white, or brown fur toward green/olive.
- Use the accompanying real pet photo(s) strictly as supplementary references for side/back angles and anatomy details that are not visible from the front preview.
`
    : '';

  const walkCycleRule =
    profile.locomotionType === 'quadruped' || profile.locomotionType === 'hopper'
      ? '\n- STRICT 4-PAW DIAGONAL WALK CYCLE RULE: ALL four walk poses (walk1, walk2, walk3, walk4) MUST form a complete side-profile diagonal gait where ALL FOUR PAWS (both front AND hind legs) clearly change position in every single frame — STRICTLY FORBIDDEN to keep hind legs static or copied from a sitting/standing pose.'
      : '';

  return `Create the ${grid.title} (exact ${grid.cols} columns x ${grid.rows} rows = ${grid.poses.length} widely separated sprites) for a custom Windows Desktop Pet based faithfully on the attached reference image(s).
${previewAnchorBlock}
${CORE_STYLE_REQUIREMENTS}${walkCycleRule}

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

EXACT ${grid.cols}x${grid.rows} POSES (LEFT-TO-RIGHT, TOP-TO-BOTTOM, WIDE EMPTY #00FF00 GAPS, NO TEXT LABELS):
${formatGridInstructions(grid)}

Remember: Generous wide empty spacing between every sprite on a flat solid chroma green (#00FF00) background so NO two poses ever touch or overlap. NO grid lines, NO borders, NO frames, NO drop shadows, NO text labels. ${accessoryDirective}`;
}

export function buildAnchoredSheetPrompt(params: {
  pet: BackendPetInput;
  characterSheet: string;
  palette: PetPalette;
  grid: SheetGridSpec;
  visualTraits?: string[];
  speciesProfile?: SpeciesProfile;
  selectedAccessory?: string;
}): string {
  const { pet, characterSheet, palette, grid, visualTraits, selectedAccessory } = params;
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

  const runCycleRule =
    grid.sheet === 'secondary' && profile.locomotionType === 'quadruped'
      ? '\n- STRICT GROUNDED LOW GALLOP RULE: ALL four run poses (run1, run2, run3, run4) MUST be a low grounded gallop — at least 3 of the 4 frames (run1, run3, run4) MUST have paws firmly planted on the ground baseline, and ONLY run2 may show a brief low suspension close to the ground (STRICTLY FORBIDDEN to draw 3 consecutive airborne/flying stretched frames or to sit/stand still).'
      : grid.sheet === 'secondary' && profile.locomotionType === 'hopper'
        ? '\n- STRICT RUN/GALLOP CYCLE RULE: ALL four run poses (run1, run2, run3, run4) MUST be distinct continuous dynamic gallop/running phases in full motion — STRICTLY FORBIDDEN to draw the pet sitting or standing still in ANY run1..run4 frame.'
        : '';

  return `Create the ${grid.title} (exact ${grid.cols} columns x ${grid.rows} rows = ${grid.poses.length} widely separated sprites) for the EXACT SAME pixel art character shown in the attached PRIMARY MASTER SPRITE SHEET reference image (presented on a neutral light-gray #EFEFEF background strictly for clean color reference; draw THIS NEW sheet on pure flat #00FF00 chroma green).

VISUAL ANCHOR CONSISTENCY (CRITICAL):
- Match the attached primary sprite sheet's exact art style, pixel density, 1px dark outline weight, head-to-body ratio, real species anatomy, appendages, eyes, facial expression style, colors, markings, and accessories 100% identically.
- STRICT COLOR & PALETTE LOCK: Match the EXACT fur/coat RGB colors, warmth, and shading tones of the reference sprites. NEVER let the #00FF00 background tint or shift gray, white, or brown fur toward green/olive.
- Do NOT redesign the character, do NOT change colors or proportions, and keep the exact same character scale across every pose.

ACCESSORY LOCK RULE (MANDATORY IN ALL ${grid.poses.length} POSES):
- ${accessoryDirective}

${CORE_STYLE_REQUIREMENTS}${runCycleRule}

PET IDENTITY, REAL ANATOMY & CHARACTER SHEET:
- Name: ${pet.name}
- Species: ${profile.speciesLabel} (locomotion archetype: ${profile.locomotionType})
- MANDATORY REAL ANATOMY (FOLLOW STRICTLY IN EVERY POSE): ${profile.anatomySummary}
- Personality: ${pet.personality}
- Chosen Accessory: ${accessoriesText}
- ${chosenAccessories.length > 0 ? 'MANDATORY VISUAL TRAITS & ACCESSORIES (MUST APPEAR IN EVERY SINGLE POSE)' : 'MANDATORY VISUAL TRAITS (MUST APPEAR IN EVERY SINGLE POSE, NO ACCESSORIES)'}: ${mandatoryTraitsText}
- Multimodal Character Sheet: ${characterSheet}
- Color Palette Guide: ${formatPaletteGuide(palette, chosenAccessories.length > 0)}

EXACT ${grid.cols}x${grid.rows} POSES (LEFT-TO-RIGHT, TOP-TO-BOTTOM, WIDE EMPTY #00FF00 GAPS, NO TEXT LABELS):
${formatGridInstructions(grid)}

Remember: Draw ONLY the pet body isolated on solid #00FF00 background — NEVER draw a glass pane, aquarium tank, screen border, diagonal reflection stripes, or rectangular frame. Generous wide empty spacing between every sprite on pure flat #00FF00 so NO two poses ever touch or overlap. STRICT COLOR & PALETTE LOCK: NEVER tint fur/coat toward green or olive. ${accessoryDirective}`;
}

export function buildSecondarySheetPrompt(params: {
  pet: BackendPetInput;
  characterSheet: string;
  palette: PetPalette;
  grid: SheetGridSpec;
  visualTraits?: string[];
  speciesProfile?: SpeciesProfile;
  selectedAccessory?: string;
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
}): string {
  return buildAnchoredSheetPrompt(params);
}
