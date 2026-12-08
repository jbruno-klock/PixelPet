import type { BackendPetInput, PersonalityId, PetPalette } from './types.js';

export interface SheetPoseSpec {
  name: string;
  promptHint: string;
}

export interface SheetGridSpec {
  cols: number;
  rows: number;
  aspectRatio: '16:9' | '4:3';
  poses: SheetPoseSpec[];
}

export const PRIMARY_SHEET_GRID: SheetGridSpec = {
  cols: 6,
  rows: 3,
  aspectRatio: '16:9',
  poses: [
    { name: 'idle1', promptHint: 'sitting calmly facing right, bright alert eyes open' },
    { name: 'idle2', promptHint: 'sitting calmly facing right, gentle blinking eyes closed' },
    { name: 'idle3', promptHint: 'sitting calmly facing right, cute slight head tilt and perked ears' },
    { name: 'walk1', promptHint: 'walking side-profile facing right, frame 1 front-right and back-left legs extended' },
    { name: 'walk2', promptHint: 'walking side-profile facing right, frame 2 mid-stride legs passing under body' },
    { name: 'walk3', promptHint: 'walking side-profile facing right, frame 3 front-left and back-right legs extended' },
    { name: 'walk4', promptHint: 'walking side-profile facing right, frame 4 mid-stride recoil' },
    { name: 'sleep1', promptHint: 'curled up peacefully asleep on ground, eyes gently closed, tucked paws' },
    { name: 'sleep2', promptHint: 'curled up peacefully asleep on ground, gentle breathing rise, relaxed tail' },
    { name: 'stretch1', promptHint: 'stretching forward, front paws extended low on ground, rear raised playfully' },
    { name: 'stretch2', promptHint: 'stretching back arched high upward, legs straight, proud feline/pet stretch' },
    { name: 'happy1', promptHint: 'happy joyful sitting pose facing right, cheerful squinted smiling eyes (^ ^)' },
    { name: 'happy2', promptHint: 'excited happy bounce pose, front paws slightly lifted, beaming expression' },
    { name: 'happy3', promptHint: 'affectionate content purring/smiling pose, tail curled up happily' },
    { name: 'grab', promptHint: 'gently lifted mid-air by the torso, paws dangling softly downward, surprised cute face' },
    { name: 'fall1', promptHint: 'mid-air falling pose 1, paws spread out for balance, tail fluffed' },
    { name: 'fall2', promptHint: 'mid-air falling pose 2, paws reaching downward preparing to land safely' },
    { name: 'sit_front', promptHint: 'sitting facing slightly toward viewer, warm adorable smile, ears perked' },
  ],
};

function buildPersonalityPoses(personality: PersonalityId): SheetPoseSpec[] {
  switch (personality) {
    case 'brabo':
      return [
        { name: 'hiss', promptHint: 'grumpy arched-back hiss pose, fur puffed up, fierce cute scowl' },
        { name: 'bite', promptHint: 'feisty playful chomp/bite lunge forward with wide expressive eyes' },
        { name: 'scratch_prep', promptHint: 'raising front paw ready to swipe, grumpy focused eyebrows' },
        { name: 'scratch', promptHint: 'quick dramatic front paw swipe attack forward, energetic motion' },
        { name: 'flip', promptHint: 'feisty mid-air sideways dodge roll with tucked paws' },
        { name: 'spin_jump', promptHint: 'energetic angry-cute pounce leap with fluffed tail' },
      ];
    case 'eletrico':
      return [
        { name: 'hiss', promptHint: 'hyper-alert startled arched pose, wide sparkling eyes' },
        { name: 'bite', promptHint: 'playful speedy toy-chasing chomp forward' },
        { name: 'scratch_prep', promptHint: 'energetic double-paw batting wind-up pose' },
        { name: 'scratch', promptHint: 'fast playful double-paw flurry bat forward' },
        { name: 'flip', promptHint: 'acrobatic mid-air backflip somersault pose, ears streaming back' },
        { name: 'spin_jump', promptHint: 'joyful spinning star-jump mid-air, dynamic tail swirl' },
      ];
    case 'dorminhoco':
      return [
        { name: 'hiss', promptHint: 'sleepy mildly annoyed yawn/grumble pose, half-closed eyes' },
        { name: 'bite', promptHint: 'big cozy wide-mouth sleepy yawn stretching jaw' },
        { name: 'scratch_prep', promptHint: 'lazy paw raise rubbing sleepy face/ear' },
        { name: 'scratch', promptHint: 'gentle lazy paw stretch pat forward' },
        { name: 'flip', promptHint: 'rolling over playfully onto back showing soft belly' },
        { name: 'spin_jump', promptHint: 'soft small hop landing comfortably' },
      ];
    default:
      return [
        { name: 'hiss', promptHint: 'playful startled arched-back spook pose, fluffed tail' },
        { name: 'bite', promptHint: 'playful gentle nibble lunge forward' },
        { name: 'scratch_prep', promptHint: 'cute raised paw wind-up ready to pat' },
        { name: 'scratch', promptHint: 'playful forward paw swipe batting an invisible toy' },
        { name: 'flip', promptHint: 'playful joyful mid-air twirl/flip' },
        { name: 'spin_jump', promptHint: 'cheerful high celebratory jump with perked ears' },
      ];
  }
}

export function getSecondarySheetGrid(personality: PersonalityId): SheetGridSpec {
  const personalityPoses = buildPersonalityPoses(personality);
  return {
    cols: 4,
    rows: 4,
    aspectRatio: '4:3',
    poses: [
      { name: 'run1', promptHint: 'fast running gallop facing right, frame 1 full horizontal stretch forward' },
      { name: 'run2', promptHint: 'fast running gallop facing right, frame 2 gathered legs tucked mid-air' },
      { name: 'run3', promptHint: 'fast running gallop facing right, frame 3 front paws touching ground' },
      { name: 'run4', promptHint: 'fast running gallop facing right, frame 4 powerful hind-leg push-off' },
      { name: 'crouch', promptHint: 'low crouched pounce-ready stance facing right, ears forward, tail low' },
      { name: 'stalk', promptHint: 'stealthy low sneaking stalk stride facing right, intense curious eyes' },
      { name: 'jump', promptHint: 'energetic upward jump facing right, front paws reaching high, hind legs extended' },
      { name: 'sprint', promptHint: 'maximum-speed zoomies dash facing right, body leaning low, ears flattened back' },
      ...personalityPoses,
      {
        name: 'screen_tap1',
        promptHint: 'facing straight toward the camera/viewer, standing on hind legs lifting one front paw to tap the glass monitor screen',
      },
      {
        name: 'screen_tap2',
        promptHint: 'facing straight toward the camera/viewer, pressing both cute paws playfully against the invisible glass screen with bright curious eyes',
      },
    ],
  };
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
    lines.push(`Row ${r + 1}: ${rowItems.join(' | ')}`);
  }
  return lines.join('\n');
}

const CORE_STYLE_REQUIREMENTS = `MANDATORY ART DIRECTION:
- High-detail 16-bit / 32-bit modern pixel art sprite sheet (SNES/GBA anime-cute style, Stardew Valley / modern indie quality), crisp 1px dark outline, rich 3-tone cel shading, expressive eyes with white specular highlights, faithful fur colors, ear shape, tail and exact coat markings from the reference photo.
- Strictly FORBIDDEN: NOT chunky 8-bit Atari blocks, NO blurry anti-aliasing, NO checkerboard background, NO drop shadows, NO ground shadows, NO grid lines, NO borders, NO text or labels inside the cells.
- BACKGROUND: 100% solid flat pure chroma green (#00FF00) background across the entire canvas and every single cell — completely uniform #00FF00 with zero gradients, zero lighting falloff, and zero shadows.
- LAYOUT & SCALE: Arrange sprites strictly inside an invisible, evenly spaced grid with generous #00FF00 padding around every sprite so NO sprite touches a neighbor or cell edge. Every pose must depict the EXACT SAME character at the EXACT SAME consistent body scale and proportion, grounded cleanly on the same horizontal floor baseline inside each cell.`;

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

  return `Create the PRIMARY MASTER SPRITE SHEET (exact ${PRIMARY_SHEET_GRID.cols} columns x ${PRIMARY_SHEET_GRID.rows} rows = ${PRIMARY_SHEET_GRID.poses.length} evenly spaced sprites) for a custom Windows Desktop Pet based faithfully on the attached reference photo(s).

${CORE_STYLE_REQUIREMENTS}

PET IDENTITY & CHARACTER SHEET:
- Name: ${pet.name}
- Species/Breed: ${species}
- Personality: ${pet.personality}
- Accessories to include consistently on every pose: ${accessoriesText}
- Owner description: ${pet.customDescription || 'Keep faithful to the reference photos.'}
- Multimodal Character Sheet: ${characterSheet}
- Color Palette Guide: ${formatPaletteGuide(palette)}

EXACT ${PRIMARY_SHEET_GRID.cols}x${PRIMARY_SHEET_GRID.rows} INVISIBLE GRID POSES (LEFT-TO-RIGHT, TOP-TO-BOTTOM, NO TEXT LABELS):
${formatGridInstructions(PRIMARY_SHEET_GRID)}

Remember: Pure flat solid #00FF00 chroma green background everywhere, NO grid borders, NO text, NO numbers, NO shadows, high-detail 16-bit/32-bit SNES/GBA pixel art only.`;
}

export function buildSecondarySheetPrompt(params: {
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

  return `Create the SECONDARY ACTION SPRITE SHEET (exact ${grid.cols} columns x ${grid.rows} rows = ${grid.poses.length} evenly spaced sprites) for the EXACT SAME pixel art character shown in the attached PRIMARY MASTER SPRITE SHEET reference image.

VISUAL ANCHOR CONSISTENCY (CRITICAL):
- Match the attached primary sprite sheet's exact art style, pixel density, 1px dark outline weight, head-to-body ratio, ear shape, tail shape, eyes, facial expression style, fur shades, coat markings, and accessories 100% identically.
- Do NOT redesign the character, do NOT change colors or proportions, and keep the exact same character size across every cell.

${CORE_STYLE_REQUIREMENTS}

PET IDENTITY & CHARACTER SHEET:
- Name: ${pet.name}
- Species/Breed: ${species}
- Personality: ${pet.personality}
- Accessories: ${accessoriesText}
- Multimodal Character Sheet: ${characterSheet}
- Color Palette Guide: ${formatPaletteGuide(palette)}

EXACT ${grid.cols}x${grid.rows} INVISIBLE GRID POSES (LEFT-TO-RIGHT, TOP-TO-BOTTOM, NO TEXT LABELS):
${formatGridInstructions(grid)}

Remember: Pure flat solid #00FF00 chroma green background everywhere, NO grid borders, NO text, NO numbers, NO shadows, high-detail 16-bit/32-bit SNES/GBA pixel art matching the visual anchor sheet exactly.`;
}
