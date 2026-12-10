/**
 * High-craft 16-bit procedural fallback pixel-art renderer for demo pets
 * whose PNG folders in `public/demo-pets/<petId>/` have not yet been populated
 * (e.g. Lily, Joaninha, Abelha).
 *
 * Guarantees:
 * - Full 4-paw alternating diagonal gait (BOTH hind legs + BOTH front legs move clearly)
 *   with hip bounce and tail sway for quadrupeds (Lily, etc.).
 * - Organic 4-frame flapping translucent wings + leg articulation for flyers (Joaninha, Abelha).
 * - Crisp 16-bit shading (highlight, base, mid-shadow, dark outline) rendered with
 *   `imageSmoothingEnabled = false` and cached cleanly as PNG data URLs.
 */

export type ProceduralDemoKind = 'lily' | 'joaninha' | 'abelha' | 'cat_fallback';

interface GridHelper {
  w: number;
  h: number;
  set: (x: number, y: number, color: string) => void;
  rect: (x: number, y: number, w: number, h: number, color: string) => void;
  ellipse: (cx: number, cy: number, rx: number, ry: number, color: string) => void;
  line: (x0: number, y0: number, x1: number, y1: number, color: string, thickness?: number) => void;
  addOutline: (color: string) => void;
  pixels: Map<string, string>;
}

function makeGrid(w: number, h: number): GridHelper {
  const pixels = new Map<string, string>();
  const set = (x: number, y: number, color: string) => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix >= 0 && ix < w && iy >= 0 && iy < h) {
      pixels.set(`${ix},${iy}`, color);
    }
  };
  const rect = (x: number, y: number, rw: number, rh: number, color: string) => {
    for (let dy = 0; dy < rh; dy++) {
      for (let dx = 0; dx < rw; dx++) {
        set(x + dx, y + dy, color);
      }
    }
  };
  const ellipse = (cx: number, cy: number, rx: number, ry: number, color: string) => {
    for (let dy = -Math.ceil(ry); dy <= Math.ceil(ry); dy++) {
      for (let dx = -Math.ceil(rx); dx <= Math.ceil(rx); dx++) {
        if ((dx * dx) / (rx * rx + 0.001) + (dy * dy) / (ry * ry + 0.001) <= 1.0) {
          set(cx + dx, cy + dy, color);
        }
      }
    }
  };
  const line = (x0: number, y0: number, x1: number, y1: number, color: string, thickness = 1) => {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1) * 2;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const px = x0 + (x1 - x0) * t;
      const py = y0 + (y1 - y0) * t;
      if (thickness <= 1) {
        set(px, py, color);
      } else {
        rect(Math.round(px - thickness / 2), Math.round(py - thickness / 2), thickness, thickness, color);
      }
    }
  };
  const addOutline = (outlineColor: string) => {
    const keys = Array.from(pixels.keys());
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    for (const k of keys) {
      const [x, y] = k.split(',').map(Number);
      for (const [dx, dy] of dirs) {
        const nx = x + dx;
        const ny = y + dy;
        const nk = `${nx},${ny}`;
        if (nx >= 0 && nx < w && ny >= 0 && ny < h && !pixels.has(nk)) {
          pixels.set(nk, outlineColor);
        }
      }
    }
  };
  return { w, h, set, rect, ellipse, line, addOutline, pixels };
}

function parsePosePhase(pose: string): { base: string; idx: number } {
  const match = /^([a-z_]+?)(\d+)?$/i.exec(pose.trim().toLowerCase());
  return {
    base: match?.[1] || 'idle',
    idx: Math.max(1, Number(match?.[2] || 1)),
  };
}

/**
 * Draws Lily (gata tricolor/calico 16-bit HD) on a 48x48 logical pixel grid.
 * Bottom baseline is y = 45 so ground poses sit flush on the taskbar.
 */
function buildLilyGrid(pose: string): GridHelper {
  const g = makeGrid(48, 48);
  const { base, idx } = parsePosePhase(pose);
  const phase4 = (idx - 1) % 4;

  const white = '#FFF9F2';
  const creamShade = '#E9DACB';
  const ginger = '#E68A3E';
  const gingerDark = '#B85D1E';
  const charcoal = '#3A353B';
  const charcoalDark = '#231F25';
  const pink = '#F497A9';
  const outline = '#1D181C';

  if (base === 'sleep') {
    const breath = idx % 2 === 0 ? -1 : 0;
    g.ellipse(23, 39 + breath, 12, 6, white);
    g.ellipse(19, 36 + breath, 7, 4, ginger);
    g.ellipse(27, 36 + breath, 6, 4, charcoal);
    g.rect(14, 42, 18, 3, creamShade);
    // Tucked head
    g.ellipse(31, 38 + breath, 6, 5, white);
    g.ellipse(29, 35 + breath, 4, 3, ginger);
    g.rect(27, 31 + breath, 3, 3, charcoal);
    g.rect(33, 31 + breath, 3, 3, ginger);
    g.set(28, 32 + breath, pink);
    g.set(34, 32 + breath, pink);
    // Closed eyes & pink nose
    g.rect(29, 39 + breath, 2, 1, outline);
    g.rect(33, 39 + breath, 2, 1, outline);
    g.set(32, 40 + breath, pink);
    // Curled tail
    g.line(12, 41, 20, 44, charcoal, 2);
    g.set(21, 44, white);
    g.addOutline(outline);
    return g;
  }

  const isWalk = base === 'walk';
  const isRun = base === 'run';
  const isHappy = base === 'happy';
  const isStretch = base === 'stretch';

  const bodyBob = isWalk
    ? [0, -1, 0, -1][phase4]
    : isRun
      ? [-1, -2, 0, -2][phase4]
      : isHappy
        ? idx % 2 === 0
          ? -1
          : 0
        : 0;

  const torsoY = (isStretch ? 32 : 30) + bodyBob;
  const torsoLen = isStretch ? 18 : isRun ? 17 : 15;
  const torsoX = isStretch ? 12 : 13;

  // Tail with lively sway
  const tailSwayX = isWalk ? [-2, 0, 2, 0][phase4] : isRun ? [-3, -4, -3, -2][phase4] : isHappy ? 2 : 0;
  const tailLift = isRun ? 3 : isHappy ? -2 : 0;
  g.line(torsoX, torsoY + 1, torsoX - 5 + tailSwayX, torsoY - 8 + tailLift, charcoal, 2);
  g.line(torsoX - 3 + Math.round(tailSwayX * 0.6), torsoY - 5 + tailLift, torsoX - 5 + tailSwayX, torsoY - 10 + tailLift, ginger, 2);
  g.rect(torsoX - 6 + tailSwayX, torsoY - 11 + tailLift, 2, 2, white);

  // Full 4-paw diagonal kinematics!
  // Both HIND paws (near & far) and BOTH FRONT paws (near & far) articulate independently!
  const hipY = torsoY + 6;
  const groundY = 45;

  let hindFarDx = 1;
  let hindFarLift = 0;
  let hindNearDx = -1;
  let hindNearLift = 0;
  let frontFarDx = -1;
  let frontFarLift = 0;
  let frontNearDx = 1;
  let frontNearLift = 0;

  if (isWalk) {
    // 4-frame alternating diagonal gait:
    // Frame 1: Hind-near BACK, Hind-far FWD, Front-near FWD, Front-far BACK
    // Frame 2: Hind-near LIFT/PASS FWD, Hind-far PLANT, Front-near PLANT, Front-far LIFT/PASS FWD
    // Frame 3: Hind-near FWD, Hind-far BACK, Front-near BACK, Front-far FWD
    // Frame 4: Hind-near PLANT, Hind-far LIFT/PASS FWD, Front-near LIFT/PASS FWD, Front-far PLANT
    hindNearDx = [-4, 1, 4, 1][phase4];
    hindNearLift = [0, -2, 0, 0][phase4];
    hindFarDx = [3, 0, -4, 0][phase4];
    hindFarLift = [0, 0, -1, -2][phase4];
    frontNearDx = [3, 0, -3, 1][phase4];
    frontNearLift = [0, 0, -1, -2][phase4];
    frontFarDx = [-3, 1, 4, 0][phase4];
    frontFarLift = [-1, -2, 0, 0][phase4];
  } else if (isRun) {
    // Grounded 4-frame gallop (paws hug baseline, never floating)
    hindNearDx = [-6, 2, 4, -4][phase4];
    hindNearLift = [0, -1, 0, -1][phase4];
    hindFarDx = [-4, 4, 2, -6][phase4];
    hindFarLift = [-1, 0, -1, 0][phase4];
    frontNearDx = [5, -2, -4, 4][phase4];
    frontNearLift = [-1, 0, -1, 0][phase4];
    frontFarDx = [3, -4, -2, 5][phase4];
    frontFarLift = [0, -1, 0, -1][phase4];
  } else if (base === 'idle' || isHappy) {
    hindNearDx = -1;
    hindFarDx = 2;
    frontNearDx = 0;
    frontFarDx = 2;
  }

  // Far legs (drawn behind torso in warm shadow)
  g.line(torsoX + 4, hipY, torsoX + 4 + hindFarDx, groundY + hindFarLift, creamShade, 3);
  g.line(torsoX + torsoLen - 4, hipY, torsoX + torsoLen - 4 + frontFarDx, groundY + frontFarLift, creamShade, 3);

  // Torso (plump 16-bit calico body)
  g.ellipse(torsoX + Math.round(torsoLen * 0.48), torsoY + 3, Math.round(torsoLen * 0.55), 5.5, white);
  g.rect(torsoX + 2, torsoY + 5, torsoLen - 4, 3, creamShade);
  // Distinct calico patches (ginger + charcoal)
  g.ellipse(torsoX + 4, torsoY + 1, 4, 3, charcoal);
  g.ellipse(torsoX + 9, torsoY + 1, 4, 3, ginger);
  g.rect(torsoX + 9, torsoY - 1, 3, 2, gingerDark);
  g.rect(torsoX + 3, torsoY, 2, 2, charcoalDark);

  // Near legs (drawn in front of torso — crisp white socks + paw tips!)
  g.line(torsoX + 2, hipY, torsoX + 2 + hindNearDx, groundY + hindNearLift, white, 3);
  g.rect(torsoX + 1 + hindNearDx, groundY - 1 + hindNearLift, 3, 2, white);
  g.line(torsoX + torsoLen - 2, hipY, torsoX + torsoLen - 2 + frontNearDx, groundY + frontNearLift, white, 3);
  g.rect(torsoX + torsoLen - 3 + frontNearDx, groundY - 1 + frontNearLift, 3, 2, white);

  // Head
  const headX = torsoX + torsoLen - 1;
  const headY = torsoY - 4 + (isStretch ? 3 : 0);
  g.ellipse(headX, headY, 6.5, 6, white);
  // Calico head patches
  g.ellipse(headX - 3, headY - 3, 4, 3, charcoal);
  g.ellipse(headX + 2, headY - 3, 3.5, 3, ginger);
  // Pointy ears + pink inner ear
  g.rect(headX - 5, headY - 9, 3, 4, charcoal);
  g.rect(headX - 4, headY - 8, 1, 2, pink);
  g.rect(headX + 2, headY - 9, 3, 4, ginger);
  g.rect(headX + 3, headY - 8, 1, 2, pink);

  // Expressive eyes
  const blink = base === 'idle' && idx === 2;
  if (isHappy || blink) {
    g.rect(headX + 1, headY, 2, 1, outline);
    g.rect(headX + 4, headY, 2, 1, outline);
  } else {
    g.rect(headX + 1, headY - 1, 2, 3, '#1E293B');
    g.set(headX + 1, headY - 1, '#FFFFFF');
    g.set(headX + 2, headY + 1, '#4ADE80');
    g.rect(headX + 5, headY - 1, 1, 3, '#1E293B');
    g.set(headX + 5, headY - 1, '#FFFFFF');
  }
  // Cute pink nose & cheek blush
  g.set(headX + 5, headY + 2, pink);
  g.set(headX + 3, headY + 3, '#F9C6CE');

  g.addOutline(outline);
  return g;
}

/**
 * Draws Joaninha (16-bit ladybug flyer) on a 48x48 logical pixel grid.
 * Ground poses: domed red spotted shell + 6 tiny articulating legs.
 * Flying poses (`run1..4` / airborne): open red elytra + translucent 16-bit wings flapping across 4 angles!
 */
function buildJoaninhaGrid(pose: string): GridHelper {
  const g = makeGrid(48, 48);
  const { base, idx } = parsePosePhase(pose);
  const phase4 = (idx - 1) % 4;
  const isFlying = base === 'run' || base === 'happy';
  const isWalk = base === 'walk';
  const isSleep = base === 'sleep';

  const red = '#E53935';
  const redLight = '#FF6F61';
  const redDark = '#991B1B';
  const dark = '#24232A';
  const darkShade = '#3C3A45';
  const wingFill = '#E0F2FE';
  const wingEdge = '#7DD3FC';
  const outline = '#17151A';

  const cy = isSleep ? 39 : isFlying ? 25 + [-2, 0, 2, 0][phase4] : 35 + (isWalk && phase4 % 2 === 1 ? -1 : 0);
  const cx = 23;

  // Translucent flapping inner wings when flying!
  if (isFlying) {
    const wingAngleY = [-11, -5, 1, -6][phase4];
    const wingSpread = [11, 13, 9, 12][phase4];
    // Back translucent wing
    g.ellipse(cx - 5, cy + wingAngleY - 2, wingSpread * 0.65, 3.5, wingEdge);
    g.ellipse(cx - 4, cy + wingAngleY - 2, wingSpread * 0.52, 2.2, wingFill);
    // Front translucent wing
    g.ellipse(cx + 2, cy + wingAngleY, wingSpread * 0.72, 3.8, wingEdge);
    g.ellipse(cx + 2, cy + wingAngleY, wingSpread * 0.56, 2.5, wingFill);
  }

  // Tiny articulating insect legs (all 3 pairs stride during walk!)
  const legGround = isFlying ? cy + 8 : 45;
  if (!isSleep) {
    const stepA = isWalk ? [-2, 0, 2, 0][phase4] : 0;
    const stepB = isWalk ? [2, 0, -2, 0][phase4] : 0;
    g.line(cx - 6, cy + 5, cx - 8 + stepA, legGround, dark, 2);
    g.line(cx - 1, cy + 6, cx - 1 + stepB, legGround, dark, 2);
    g.line(cx + 5, cy + 5, cx + 7 + stepA, legGround, dark, 2);
  }

  // Head (right side, cute rounded dark head + antennae)
  const headX = cx + 10;
  const headY = cy + 1;
  g.ellipse(headX, headY, 5, 5, dark);
  g.rect(headX - 1, headY - 3, 3, 2, darkShade);
  // Cute eyes
  if (isSleep) {
    g.rect(headX + 1, headY, 2, 1, '#FFFFFF');
  } else {
    g.rect(headX + 1, headY - 1, 2, 2, '#FFFFFF');
    g.set(headX + 2, headY, outline);
    g.set(headX + 3, headY + 2, '#FDA4AF'); // cheek blush
  }
  // Antennae with subtle bob
  const antBob = phase4 % 2 === 0 ? 0 : -1;
  g.line(headX + 2, headY - 4, headX + 6, headY - 8 + antBob, dark, 1);
  g.set(headX + 6, headY - 9 + antBob, dark);
  g.line(headX, headY - 4, headX + 3, headY - 9 - antBob, dark, 1);
  g.set(headX + 3, headY - 10 - antBob, dark);

  // Domed red carapace / elytra
  const shellLift = isFlying ? -2 : 0;
  g.ellipse(cx - 1, cy + shellLift, 11, 8, red);
  g.ellipse(cx - 3, cy - 3 + shellLift, 6, 3, redLight);
  g.rect(cx - 10, cy + 5 + shellLift, 17, 2, redDark);

  // Characteristic black ladybug spots
  g.ellipse(cx - 6, cy - 1 + shellLift, 2, 2, dark);
  g.ellipse(cx, cy - 3 + shellLift, 2, 2, dark);
  g.ellipse(cx + 3, cy + 2 + shellLift, 2, 2, dark);
  g.ellipse(cx - 3, cy + 3 + shellLift, 1.5, 1.5, dark);

  // Raised open outer red shell cap during flight
  if (isFlying) {
    const elytraLift = [-4, -3, -2, -3][phase4];
    g.ellipse(cx - 4, cy - 6 + elytraLift, 6, 3.2, red);
    g.set(cx - 5, cy - 6 + elytraLift, dark);
    g.set(cx - 2, cy - 7 + elytraLift, redLight);
  }

  g.addOutline(outline);
  return g;
}

/**
 * Draws Abelha (16-bit golden honeybee flyer) on a 48x48 logical pixel grid.
 * Features crisp translucent double-wings flapping smoothly across 4 angles!
 */
function buildAbelhaGrid(pose: string): GridHelper {
  const g = makeGrid(48, 48);
  const { base, idx } = parsePosePhase(pose);
  const phase4 = (idx - 1) % 4;
  const isFlying = base === 'run' || base === 'happy';
  const isWalk = base === 'walk';
  const isSleep = base === 'sleep';

  const gold = '#FACC15';
  const goldLight = '#FEF08A';
  const amber = '#D97706';
  const stripe = '#26211F';
  const wingFill = '#ECFEFF';
  const wingRim = '#93C5FD';
  const outline = '#181412';

  const cy = isSleep ? 39 : isFlying ? 25 + [-2, 0, 2, 0][phase4] : 34 + (isWalk && phase4 % 2 === 1 ? -1 : 0);
  const cx = 23;

  // Crisp 16-bit translucent double wings (flap strongly in flight, flutter gently when perched)
  const wingOffsetY = isSleep ? -4 : isFlying ? [-11, -6, -1, -7][phase4] : [-7, -6, -7, -8][phase4];
  const wingH = isFlying ? [5.5, 4.2, 2.6, 4.5][phase4] : 3.5;
  // Back wing
  g.ellipse(cx - 4, cy + wingOffsetY - 1, 6, wingH, wingRim);
  g.ellipse(cx - 4, cy + wingOffsetY - 1, 4.6, Math.max(1.4, wingH - 1.2), wingFill);
  // Front wing
  g.ellipse(cx + 2, cy + wingOffsetY, 7, wingH + 0.5, wingRim);
  g.ellipse(cx + 2, cy + wingOffsetY, 5.4, Math.max(1.6, wingH - 0.9), wingFill);

  // Cute tiny bee legs (articulating when perched/walking)
  const legGround = isFlying ? cy + 9 : 45;
  if (!isSleep) {
    const sA = isWalk ? [-2, 0, 2, 0][phase4] : 0;
    const sB = isWalk ? [2, 0, -2, 0][phase4] : 0;
    g.line(cx - 5, cy + 5, cx - 6 + sA, legGround, stripe, 1);
    g.line(cx, cy + 6, cx + sB, legGround, stripe, 1);
    g.line(cx + 5, cy + 5, cx + 6 + sA, legGround, stripe, 1);
  }

  // Cute stinger tip on left
  g.line(cx - 11, cy + 1, cx - 14, cy + 2, stripe, 2);

  // Plump golden-amber striped abdomen + thorax
  g.ellipse(cx - 1, cy + 1, 10.5, 7.5, gold);
  g.ellipse(cx - 2, cy - 3, 7, 2.5, goldLight);
  g.rect(cx - 9, cy + 5, 16, 2, amber);

  // Bold dark honeybee stripes (clipped inside body shape)
  for (const sx of [cx - 7, cx - 2, cx + 3]) {
    for (let dy = -6; dy <= 6; dy++) {
      if (g.pixels.has(`${sx},${cy + 1 + dy}`)) {
        g.set(sx, cy + 1 + dy, stripe);
        g.set(sx + 1, cy + 1 + dy, stripe);
      }
    }
  }

  // Cute furry golden head on right
  const headX = cx + 9;
  const headY = cy;
  g.ellipse(headX, headY, 5.5, 5.5, gold);
  g.ellipse(headX - 1, headY - 2, 3, 2, goldLight);
  // Eyes & smile
  if (isSleep) {
    g.rect(headX + 1, headY, 2, 1, outline);
  } else {
    g.rect(headX + 1, headY - 1, 2, 3, stripe);
    g.set(headX + 1, headY - 1, '#FFFFFF');
    g.set(headX + 3, headY + 2, '#FB7185'); // blush
    g.set(headX + 4, headY + 1, outline);
  }
  // Curved antennae
  const antBob = phase4 % 2 === 0 ? 0 : -1;
  g.line(headX + 2, headY - 5, headX + 6, headY - 9 + antBob, stripe, 1);
  g.line(headX - 1, headY - 5, headX + 2, headY - 10 - antBob, stripe, 1);

  g.addOutline(outline);
  return g;
}

export function buildProceduralDemoGrid(kind: ProceduralDemoKind, pose: string): GridHelper {
  if (kind === 'joaninha') return buildJoaninhaGrid(pose);
  if (kind === 'abelha') return buildAbelhaGrid(pose);
  return buildLilyGrid(pose);
}

/**
 * Inspects bounding-box pixel difference of the bottom-left (hind) leg region
 * between two procedural frames — used in unit tests to guarantee hind paws move!
 */
export function measureProceduralHindLegDelta(
  kind: ProceduralDemoKind,
  poseA: string,
  poseB: string
): number {
  const a = buildProceduralDemoGrid(kind, poseA);
  const b = buildProceduralDemoGrid(kind, poseB);
  let diff = 0;
  for (let y = 34; y < 48; y++) {
    for (let x = 0; x < 24; x++) {
      const k = `${x},${y}`;
      if (a.pixels.get(k) !== b.pixels.get(k)) diff++;
    }
  }
  return diff;
}

const dataUrlCache = new Map<string, string>();

export function getProceduralDemoSpriteDataUrl(kind: ProceduralDemoKind, pose: string): string {
  const key = `${kind}:${pose}`;
  const cached = dataUrlCache.get(key);
  if (cached) return cached;

  if (typeof document === 'undefined') {
    return '';
  }

  const grid = buildProceduralDemoGrid(kind, pose);
  const scale = 3; // 48x48 -> crisp 144x144 16-bit PNG
  const canvas = document.createElement('canvas');
  canvas.width = grid.w * scale;
  canvas.height = grid.h * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.imageSmoothingEnabled = false;
  grid.pixels.forEach((color, coord) => {
    const [x, y] = coord.split(',').map(Number);
    ctx.fillStyle = color;
    ctx.fillRect(x * scale, y * scale, scale, scale);
  });

  const url = canvas.toDataURL('image/png');
  dataUrlCache.set(key, url);
  return url;
}
