import type { BackendPetInput, PersonalityId, PetPalette, SpriteSheetKind } from './types.js';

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

/**
 * Sheet 1 (Primary Visual Anchor): 4x3 = 12 roomy poses (base idle, front sit, walk cycle, affection, stretch).
 */
export const PRIMARY_SHEET_GRID: SheetGridSpec = {
  sheet: 'primary',
  title: 'PRIMARY MASTER SPRITE SHEET (Sheet 1 of 3 — Visual Anchor)',
  cols: 4,
  rows: 3,
  aspectRatio: '4:3',
  poses: [
    { name: 'idle1', promptHint: 'sitting calmly facing right, bright alert eyes open' },
    { name: 'idle2', promptHint: 'sitting calmly facing right, gentle blinking eyes closed' },
    { name: 'idle3', promptHint: 'sitting calmly facing right, cute slight head tilt and perked ears' },
    { name: 'sit_front', promptHint: 'sitting calmly facing slightly toward viewer, warm adorable smile, ears perked' },
    { name: 'walk1', promptHint: 'walking side-profile facing right, frame 1 front-right and back-left legs extended' },
    { name: 'walk2', promptHint: 'walking side-profile facing right, frame 2 mid-stride legs passing under body' },
    { name: 'walk3', promptHint: 'walking side-profile facing right, frame 3 front-left and back-right legs extended' },
    { name: 'walk4', promptHint: 'walking side-profile facing right, frame 4 mid-stride recoil' },
    { name: 'happy1', promptHint: 'happy joyful sitting pose facing right, cheerful squinted smiling eyes' },
    { name: 'happy2', promptHint: 'excited happy bounce pose, front paws slightly lifted, beaming expression' },
    { name: 'happy3', promptHint: 'affectionate content smiling pose, tail curled up happily' },
    { name: 'stretch1', promptHint: 'stretching forward, front paws extended low on ground, rear raised playfully' },
  ],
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
  poses: [
    { name: 'run1', promptHint: 'fast running gallop facing right, frame 1 full horizontal stretch forward' },
    { name: 'run2', promptHint: 'fast running gallop facing right, frame 2 gathered legs tucked mid-air' },
    { name: 'run3', promptHint: 'fast running gallop facing right, frame 3 front paws touching ground' },
    { name: 'run4', promptHint: 'fast running gallop facing right, frame 4 powerful hind-leg push-off' },
    { name: 'crouch', promptHint: 'low crouched pounce-ready stance facing right, ears forward, tail low' },
    { name: 'stalk', promptHint: 'stealthy low sneaking stalk stride facing right, intense curious eyes' },
    { name: 'jump', promptHint: 'energetic upward jump facing right, front paws reaching high, hind legs extended' },
    { name: 'sprint', promptHint: 'maximum-speed dash facing right, body leaning low, ears flattened back' },
    { name: 'sleep1', promptHint: 'curled up peacefully asleep on ground, eyes gently closed, tucked paws' },
    { name: 'sleep2', promptHint: 'curled up peacefully asleep on ground, gentle breathing rise, relaxed tail' },
    { name: 'stretch2', promptHint: 'stretching back arched high upward, legs straight, proud pet stretch' },
    { name: 'grab', promptHint: 'gently lifted mid-air by the torso, paws dangling softly downward, surprised cute face' },
  ],
};

function buildPersonalityPoses(personality: PersonalityId): SheetPoseSpec[] {
  switch (personality) {
    case 'brabo':
      return [
        { name: 'hiss', promptHint: 'grumpy arched-back stance, fur puffed up, fierce cute scowl, body isolated on solid green' },
        { name: 'bite', promptHint: 'feisty playful forward nibble lunge with wide expressive eyes, body isolated on solid green' },
        { name: 'scratch_prep', promptHint: 'sitting upright raising one front paw high ready to swipe, grumpy focused eyebrows, body ONLY with zero props or lines' },
        { name: 'scratch', promptHint: 'sitting upright extending one front paw forward in a quick playful swipe, body ONLY isolated on solid #00FF00 with NO slash lines, NO glass, NO frame' },
        { name: 'flip', promptHint: 'feisty mid-air sideways dodge roll with tucked paws' },
        { name: 'spin_jump', promptHint: 'energetic angry-cute pounce leap with fluffed tail' },
      ];
    case 'eletrico':
      return [
        { name: 'hiss', promptHint: 'hyper-alert startled arched pose, wide sparkling eyes, body isolated on solid green' },
        { name: 'bite', promptHint: 'playful speedy forward chomp lunge, body isolated on solid green' },
        { name: 'scratch_prep', promptHint: 'sitting upright lifting both front paws eagerly in a wind-up pose, body ONLY with zero props or lines' },
        { name: 'scratch', promptHint: 'sitting upright playfully batting one front paw forward, body ONLY isolated on solid #00FF00 with NO slash lines, NO glass, NO frame' },
        { name: 'flip', promptHint: 'acrobatic mid-air backflip somersault pose, ears streaming back' },
        { name: 'spin_jump', promptHint: 'joyful spinning star-jump mid-air, dynamic tail swirl' },
      ];
    case 'dorminhoco':
      return [
        { name: 'hiss', promptHint: 'sleepy mildly annoyed grumble pose, half-closed eyes, body isolated on solid green' },
        { name: 'bite', promptHint: 'big cozy wide-mouth sleepy yawn stretching jaw, body isolated on solid green' },
        { name: 'scratch_prep', promptHint: 'sitting lazily raising one front paw near cheek/ear, body ONLY with zero props or lines' },
        { name: 'scratch', promptHint: 'sitting lazily extending one front paw forward in a gentle pat, body ONLY isolated on solid #00FF00 with NO slash lines, NO glass, NO frame' },
        { name: 'flip', promptHint: 'rolling over playfully onto back showing soft belly' },
        { name: 'spin_jump', promptHint: 'soft small hop landing comfortably' },
      ];
    default:
      return [
        { name: 'hiss', promptHint: 'playful startled arched-back spook pose, fluffed tail, body isolated on solid green' },
        { name: 'bite', promptHint: 'playful gentle nibble lunge forward, body isolated on solid green' },
        { name: 'scratch_prep', promptHint: 'sitting upright with one cute front paw raised ready to pat, body ONLY with zero props or lines' },
        { name: 'scratch', promptHint: 'sitting upright extending one front paw forward in a cute playful pat, body ONLY isolated on solid #00FF00 with NO slash lines, NO glass, NO frame' },
        { name: 'flip', promptHint: 'playful joyful mid-air twirl/flip' },
        { name: 'spin_jump', promptHint: 'cheerful high celebratory jump with perked ears' },
      ];
  }
}

/**
 * Sheet 3 (Actions, Personality & Front Interaction): 4x3 = 12 roomy poses anchored to Sheet 1.
 */
export function getTertiarySheetGrid(personality: PersonalityId): SheetGridSpec {
  const personalityPoses = buildPersonalityPoses(personality);
  return {
    sheet: 'tertiary',
    title: 'ACTIONS & PERSONALITY SPRITE SHEET (Sheet 3 of 3)',
    cols: 4,
    rows: 3,
    aspectRatio: '4:3',
    poses: [
      { name: 'fall1', promptHint: 'mid-air falling pose 1, paws spread out for balance, tail fluffed' },
      { name: 'fall2', promptHint: 'mid-air falling pose 2, paws reaching downward preparing to land safely' },
      ...personalityPoses,
      {
        name: 'screen_tap1',
        promptHint:
          'sitting upright facing forward with one front paw raised forward in a cute patting gesture — draw ONLY the isolated pet body on solid #00FF00, NEVER draw a glass pane, screen border, diagonal reflection stripes, or rectangular frame',
      },
      {
        name: 'screen_tap2',
        promptHint:
          'sitting upright facing forward with both cute front paws raised forward playfully and bright curious eyes — draw ONLY the isolated pet body on solid #00FF00, NEVER draw a glass pane, screen border, diagonal reflection stripes, or rectangular frame',
      },
      {
        name: 'groom',
        promptHint: 'sitting calmly lifting one front paw to groom cheek, eyes happily closed, body isolated on solid green',
      },
      {
        name: 'curious',
        promptHint: 'sitting attentively leaning slightly forward with big curious sparkling eyes and perked ears, body isolated on solid green',
      },
    ],
  };
}

/**
 * Returns the grid spec for any of the 3 sheets.
 * Kept backwards-compatible with getSecondarySheetGrid helper.
 */
export function getSecondarySheetGrid(_personality?: PersonalityId): SheetGridSpec {
  return SECONDARY_SHEET_GRID;
}

export function getSheetGridSpec(
  sheet: SpriteSheetKind,
  personality: PersonalityId
): SheetGridSpec {
  if (sheet === 'primary') return PRIMARY_SHEET_GRID;
  if (sheet === 'secondary') return SECONDARY_SHEET_GRID;
  return getTertiarySheetGrid(personality);
}

function formatPaletteGuide(palette: PetPalette): string {
  return [
    `Primary fur: ${palette.primary}`,
    `Markings/secondary fur: ${palette.secondary}`,
    `Inner ears/accents: ${palette.accent}`,
    `Belly/chest/paws: ${palette.belly}`,
    `Crisp 1px outline: ${palette.outline}`,
    `Eyes: ${palette.eyes}`,
    `Nose: ${palette.nose}`,
    `Collar/accessory accent: ${palette.collar}`,
    `Coat pattern: ${palette.pattern}`,
  ].join(', ');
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
- High-detail 16-bit / 32-bit modern pixel art sprite sheet (SNES/GBA anime-cute style, Stardew Valley / modern indie quality), crisp 1px dark outline, rich 3-tone cel shading, expressive eyes with white specular highlights, faithful fur colors, ear shape, tail and exact coat markings from the reference photo.
- Strictly FORBIDDEN: NOT chunky 8-bit Atari blocks, NO blurry anti-aliasing, NO checkerboard background, NO drop shadows, NO ground shadows, NO grid lines, NO borders, NO frames, NO text or labels inside the cells.
- BACKGROUND & SPACING: Generous wide empty spacing between every sprite on a flat solid chroma green (#00FF00) background so NO two poses ever touch or overlap. NO grid lines, NO borders, NO frames, NO drop shadows, NO text labels.
- ISOLATED BODY RULE (CRITICAL FOR screen_tap AND scratch POSES): Draw ONLY the pet body isolated on solid #00FF00 background (e.g. sitting upright with one front paw raised forward) — NEVER draw a glass pane, screen border, window, diagonal reflection stripes, claw marks, or rectangular frame.
- LAYOUT & SCALE: Place each sprite cleanly inside an invisible, spacious ${PRIMARY_SHEET_GRID.cols}x${PRIMARY_SHEET_GRID.rows} arrangement with wide pure #00FF00 margins between every column and every row. Every pose must depict the EXACT SAME character at the EXACT SAME consistent body scale and proportion.`;

export function buildPrimarySheetPrompt(params: {
  pet: BackendPetInput;
  characterSheet: string;
  palette: PetPalette;
}): string {
  const { pet, characterSheet, palette } = params;
  const species = pet.customAnimalLabel?.trim() || pet.animalType;
  const accessoriesText =
    pet.accessories && pet.accessories.length > 0 && !pet.accessories.includes('nenhum')
      ? pet.accessories.join(', ')
      : 'none';

  return `Create the ${PRIMARY_SHEET_GRID.title} (exact ${PRIMARY_SHEET_GRID.cols} columns x ${PRIMARY_SHEET_GRID.rows} rows = ${PRIMARY_SHEET_GRID.poses.length} widely separated sprites) for a custom Windows Desktop Pet based faithfully on the attached reference photo(s).

${CORE_STYLE_REQUIREMENTS}

PET IDENTITY & CHARACTER SHEET:
- Name: ${pet.name}
- Species/Breed: ${species}
- Personality: ${pet.personality}
- Accessories to include consistently on every pose: ${accessoriesText}
- Owner description: ${pet.customDescription || 'Keep faithful to the reference photos.'}
- Multimodal Character Sheet: ${characterSheet}
- Color Palette Guide: ${formatPaletteGuide(palette)}

EXACT ${PRIMARY_SHEET_GRID.cols}x${PRIMARY_SHEET_GRID.rows} POSES (LEFT-TO-RIGHT, TOP-TO-BOTTOM, WIDE EMPTY #00FF00 GAPS, NO TEXT LABELS):
${formatGridInstructions(PRIMARY_SHEET_GRID)}

Remember: Generous wide empty spacing between every sprite on a flat solid chroma green (#00FF00) background so NO two poses ever touch or overlap. NO grid lines, NO borders, NO frames, NO drop shadows, NO text labels.`;
}

export function buildAnchoredSheetPrompt(params: {
  pet: BackendPetInput;
  characterSheet: string;
  palette: PetPalette;
  grid: SheetGridSpec;
}): string {
  const { pet, characterSheet, palette, grid } = params;
  const species = pet.customAnimalLabel?.trim() || pet.animalType;
  const accessoriesText =
    pet.accessories && pet.accessories.length > 0 && !pet.accessories.includes('nenhum')
      ? pet.accessories.join(', ')
      : 'none';

  return `Create the ${grid.title} (exact ${grid.cols} columns x ${grid.rows} rows = ${grid.poses.length} widely separated sprites) for the EXACT SAME pixel art character shown in the attached PRIMARY MASTER SPRITE SHEET reference image.

VISUAL ANCHOR CONSISTENCY (CRITICAL):
- Match the attached primary sprite sheet's exact art style, pixel density, 1px dark outline weight, head-to-body ratio, ear shape, tail shape, eyes, facial expression style, fur shades, coat markings, and accessories 100% identically.
- Do NOT redesign the character, do NOT change colors or proportions, and keep the exact same character scale across every pose.

${CORE_STYLE_REQUIREMENTS}

PET IDENTITY & CHARACTER SHEET:
- Name: ${pet.name}
- Species/Breed: ${species}
- Personality: ${pet.personality}
- Accessories: ${accessoriesText}
- Multimodal Character Sheet: ${characterSheet}
- Color Palette Guide: ${formatPaletteGuide(palette)}

EXACT ${grid.cols}x${grid.rows} POSES (LEFT-TO-RIGHT, TOP-TO-BOTTOM, WIDE EMPTY #00FF00 GAPS, NO TEXT LABELS):
${formatGridInstructions(grid)}

Remember: Draw ONLY the pet body isolated on solid #00FF00 background — NEVER draw a glass pane, screen border, diagonal reflection stripes, or rectangular frame. Generous wide empty spacing between every sprite on pure flat #00FF00 so NO two poses ever touch or overlap.`;
}

export function buildSecondarySheetPrompt(params: {
  pet: BackendPetInput;
  characterSheet: string;
  palette: PetPalette;
  grid: SheetGridSpec;
}): string {
  return buildAnchoredSheetPrompt(params);
}

export function buildTertiarySheetPrompt(params: {
  pet: BackendPetInput;
  characterSheet: string;
  palette: PetPalette;
  grid: SheetGridSpec;
}): string {
  return buildAnchoredSheetPrompt(params);
}
