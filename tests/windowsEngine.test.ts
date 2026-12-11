import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import {
  buildLaunchersAndReadme,
  buildPetRuntimeConfig,
  buildPetSlug,
  buildWindowsEnginePs1,
  escapeBatchText,
  normalizeWindowsPersonality,
} from '../api/_lib/windowsEngine.js';
import { sanitizeSpeciesProfile } from '../api/_lib/defaults.js';
import { buildOrderZipBuffer } from '../api/_lib/handlers/pipelinePackage.js';
import type { BackendOrderInput } from '../api/_lib/types.js';

function extractEmbeddedCSharp(ps1: string): string {
  const startMarker = "$csharpCode = @'";
  const startIdx = ps1.indexOf(startMarker);
  assert.ok(startIdx >= 0, 'Expected $csharpCode PowerShell single-quoted here-string');
  const bodyStart = ps1.indexOf('\n', startIdx) + 1;
  const endIdx = ps1.indexOf("\r\n'@", bodyStart);
  assert.ok(endIdx > bodyStart, "Expected closing '@ marker for $csharpCode");
  return ps1.slice(bodyStart, endIdx);
}

test('embedded C# strictly obeys C# 5.0 rules (zero C# 6+ syntax) and includes all native Windows engine features', () => {
  const ps1 = buildWindowsEnginePs1();
  const cs = extractEmbeddedCSharp(ps1);

  // Strip comments before running strict syntax forbidden checks
  const codeNoComments = cs
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\r\n]*/g, '');

  // STRICT C# 5.0 FORBIDDEN CONSTRUCTS
  assert.ok(!/\?\./.test(codeNoComments), 'Forbidden C# 6 null-conditional operator "?." found');
  assert.ok(!/\?\[/.test(codeNoComments), 'Forbidden C# 6 null-conditional indexer "?[" found');
  assert.ok(!/\$@"|\$"/.test(codeNoComments), 'Forbidden C# 6 string interpolation $"..." found');
  assert.ok(!/\bout\s+var\b/.test(codeNoComments), 'Forbidden C# 7 "out var" found');
  assert.ok(!/\bnameof\s*\(/.test(codeNoComments), 'Forbidden C# 6 "nameof()" found');
  assert.ok(!/=>/.test(codeNoComments), 'Forbidden "=>" operator found (must use delegate / blocks)');
  assert.ok(!/\?\?=/.test(codeNoComments), 'Forbidden C# 8 "??=" operator found');
  assert.ok(
    !/\{\s*get;\s*set;\s*\}\s*=/.test(codeNoComments),
    'Forbidden C# 6 auto-property initializer found'
  );

  // Verify balanced braces in the C# source
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < codeNoComments.length; i++) {
    const ch = codeNoComments[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      assert.ok(depth >= 0, 'Unbalanced closing brace in embedded C#');
    }
  }
  assert.equal(depth, 0, 'Unbalanced curly braces in embedded C#');

  // Verify required native rendering, 60 FPS deltaTime, pre-scaled cache, sleep, physics, personality, toys, duo, and tray/menu capabilities
  const requiredSymbols = [
    'SetProcessDPIAware',
    'UpdateLayeredWindow',
    'WS_EX_LAYERED',
    'WS_EX_TOOLWINDOW',
    'WS_EX_TOPMOST',
    'Format32bppPArgb',
    'InterpolationMode.NearestNeighbor',
    'PixelOffsetMode.Half',
    'SetWindowPos',
    'HWND_TOPMOST',
    'DestroyIcon',
    'Stopwatch',
    'loopTimer.Interval = 16',
    'dt > 0.05f',
    'RebuildScaleBuffers',
    'CreatePrescaledBitmap',
    'DrawImageUnscaled',
    'GdiCache',
    'tickCount % 120 == 0',
    'SpriteBankHelper',
    'AdvanceDistanceSteps',
    'sleepBreathTimer >= 0.85f',
    'zzzTimer >= 1.5f',
    'AnyPetSleeping()',
    'wakeToWalk',
    'irritationMeter',
    'TriggerZoomies',
    'TriggerScreenTap',
    'BallForm',
    'KickByPet',
    'PreyForm',
    'TriggerPanicBolt',
    'StartDuoTag',
    'StartDuoNap',
    'ResizeAllPets',
    'ContextMenuStrip',
    'NotifyIcon',
    'Pequeno (P)',
    'Médio (M)',
    'Grande (G)',
    'Pega-pega!',
    'Deitar juntos',
    'Soltar presa de chão',
    'Soltar borboleta',
  ];
  for (const sym of requiredSymbols) {
    assert.ok(cs.includes(sym), `Missing required Windows engine feature/symbol: ${sym}`);
  }

  // Verify NEVER mutating this.Location anywhere in C# (UpdateLayeredWindow handles positioning atomically)
  assert.ok(
    !/this\.Location\s*=/.test(codeNoComments),
    'Must NEVER mutate this.Location in C# (use UpdateLayeredWindow)'
  );

  // Verify this.Size is only set inside form constructors (exact 4 occurrences: BallForm, PreyForm, TumbleForm, PetForm), never in ApplyScale or animation loop
  const sizeAssignments = codeNoComments.match(/this\.Size\s*=/g) || [];
  assert.equal(
    sizeAssignments.length,
    4,
    'this.Size should only be set once per Form constructor (never during animation or ApplyScale)'
  );

  // Verify strict sleep2 fallback -> ALWAYS sleep1 (never idle or walk)
  assert.ok(
    cs.includes('map["sleep2"] = new string[] { "sleep1" };'),
    'sleep2 fallback must map exclusively to sleep1'
  );

  // Verify "Tirar cochilo" disables followMouse and unchecks followItem
  const napMenuIdx = cs.indexOf('"Tirar cochilo"');
  assert.ok(napMenuIdx >= 0, 'Expected "Tirar cochilo" menu item');
  const napMenuSlice = cs.slice(napMenuIdx, napMenuIdx + 360);
  assert.ok(napMenuSlice.includes('followMouse = false;'), 'Tirar cochilo must disable followMouse');
  assert.ok(napMenuSlice.includes('followItem.Checked = false;'), 'Tirar cochilo must uncheck followItem');

  // Verify sleep mode wakes up through stretch before walking inside StepSimulation
  const sleepBlockIdx = cs.indexOf('MODO COCHILO (SLEEP)');
  assert.ok(sleepBlockIdx >= 0, 'Expected explicit StepSimulation sleep handling block');
  const sleepBlockSlice = cs.slice(sleepBlockIdx, sleepBlockIdx + 2200);
  assert.ok(sleepBlockSlice.includes('State = "stretch";'), 'Sleep must wake naturally through stretch');
  assert.ok(sleepBlockSlice.includes('wakeToWalk = true;'), 'Sleep wake-up must resume walking after stretch');
});

test('normalizeWindowsPersonality maps dorminhoco to preguicoso and preserves brabo, eletrico, carinhoso', () => {
  assert.equal(normalizeWindowsPersonality('dorminhoco'), 'preguicoso');
  assert.equal(normalizeWindowsPersonality('brabo'), 'brabo');
  assert.equal(normalizeWindowsPersonality('eletrico'), 'eletrico');
  assert.equal(normalizeWindowsPersonality('carinhoso'), 'carinhoso');
  assert.equal(normalizeWindowsPersonality('personalizado'), 'carinhoso');
});

test('buildOrderZipBuffer packages UTF-8 BOM + CRLF .ps1, silent Abrir-Pet.bat, all launchers/docs, duo config, and sprites', async () => {
  const order = {
    orderNumber: 'PP-2026-9999',
    packageType: 'duo' as const,
    pets: [
      {
        name: 'Mostarda',
        animalType: 'gato' as const,
        personality: 'brabo' as const,
        accessories: ['coleira'],
        customDescription: 'Gato branco com manchas laranja',
      },
      {
        name: 'Nori',
        animalType: 'gato' as const,
        personality: 'eletrico' as const,
        accessories: [],
        customDescription: 'Gato preto brincalhão',
      },
    ],
    toys: ['pacote_completo'],
  };

  const runtimeCfg = buildPetRuntimeConfig(order);
  assert.equal(runtimeCfg.duoMode, true);
  assert.equal(runtimeCfg.fps, 60);
  assert.equal(runtimeCfg.pets[0].personality, 'brabo');
  assert.equal(runtimeCfg.pets[1].personality, 'eletrico');

  const launchers = buildLaunchersAndReadme(order);
  assert.equal(
    launchers.openBat,
    '@echo off\r\nstart "" wscript.exe //nologo "%~dp0iniciar-silencioso.vbs"\r\nexit /b\r\n',
    'Abrir-Pet.bat must launch iniciar-silencioso.vbs silently via start "" wscript.exe //nologo and exit /b with CRLF'
  );
  assert.ok(
    launchers.silentVbs.includes(
      'powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -STA -File'
    )
  );
  assert.ok(launchers.diagnosticoBat.includes('PixelPetEngine.ps1'));
  assert.ok(launchers.diagnosticoBat.includes('pause'));
  assert.ok(launchers.readme.includes('shell:startup'));

  const zipBuffer = await buildOrderZipBuffer(order);
  const loaded = await JSZip.loadAsync(zipBuffer);

  // Verify required top-level files exist
  for (const fname of [
    'PixelPetEngine.ps1',
    'Abrir-Pet.bat',
    'iniciar-silencioso.vbs',
    'diagnostico.bat',
    'LEIA-ME.txt',
    'pet-config.json',
    'icon.png',
  ]) {
    assert.ok(loaded.file(fname), `Expected ${fname} inside generated ZIP`);
  }

  // Verify Abrir-Pet.bat inside ZIP matches silent launcher exactly
  const openBatContent = await loaded.file('Abrir-Pet.bat')!.async('string');
  assert.equal(
    openBatContent,
    '@echo off\r\nstart "" wscript.exe //nologo "%~dp0iniciar-silencioso.vbs"\r\nexit /b\r\n'
  );

  // Verify PixelPetEngine.ps1 starts with UTF-8 BOM (EF BB BF) and uses CRLF strictly
  const ps1Bytes = await loaded.file('PixelPetEngine.ps1')!.async('nodebuffer');
  assert.equal(ps1Bytes[0], 0xef, 'PixelPetEngine.ps1 must start with UTF-8 BOM byte 0xEF');
  assert.equal(ps1Bytes[1], 0xbb, 'PixelPetEngine.ps1 must start with UTF-8 BOM byte 0xBB');
  assert.equal(ps1Bytes[2], 0xbf, 'PixelPetEngine.ps1 must start with UTF-8 BOM byte 0xBF');
  const ps1Text = ps1Bytes.subarray(3).toString('utf8');
  assert.ok(ps1Text.includes('\r\n'), 'PixelPetEngine.ps1 must use CRLF line endings');
  assert.ok(
    !/(?<!\r)\n/.test(ps1Text),
    'PixelPetEngine.ps1 must have zero bare LF line endings'
  );

  // Verify duo sprite folders exist
  assert.ok(loaded.file('sprites/pet1/idle1.png'));
  assert.ok(loaded.file('sprites/pet2/idle1.png'));
  assert.ok(loaded.file('sprites/toys/ball1.png'));
});

test('customActions inject strictly C# 5.0 CustomActionRegistry, right-click submenu, 20% AI, 45% petting trigger, and custom PNGs in ZIP', async () => {
  const order = {
    orderNumber: 'PP-2026-CUSTOM',
    packageType: 'individual' as const,
    visualTraits: ['bandana vermelha no pescoço', 'ponta da cauda branca'],
    customActions: [
      {
        id: 'custom1' as const,
        label: 'Rolar no chão "feliz"',
        frame1Prompt: 'rolling sideways on floor',
        frame2Prompt: 'upside down mid-roll',
        motionType: 'roll' as const,
        reactionText: 'ROLA!',
        triggerOnPet: true,
      },
      {
        id: 'custom2' as const,
        label: 'Deitar de barriga para cima',
        frame1Prompt: 'lying on back showing belly',
        frame2Prompt: 'wiggling paws belly-up',
        motionType: 'stationary' as const,
        reactionText: 'BARRIGUINHA!',
        triggerOnPet: true,
      },
      {
        id: 'custom3' as const,
        label: 'Pedir petisco',
        frame1Prompt: 'sitting up begging with paws',
        frame2Prompt: 'hopping excitedly begging',
        motionType: 'hop' as const,
        reactionText: 'PETISCO!',
        triggerOnPet: false,
      },
    ],
    pets: [
      {
        name: 'Mostarda',
        animalType: 'gato' as const,
        personality: 'carinhoso' as const,
        accessories: ['bandana'],
        customDescription: 'Ama rolar no chão e deitar de barriga para cima',
      },
    ],
    toys: ['bolinha'],
  };

  const ps1 = buildWindowsEnginePs1(order);
  const cs = extractEmbeddedCSharp(ps1);
  const codeNoComments = cs.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\r\n]*/g, '');

  // Re-run strict C# 5.0 checks WITH populated customActions (including escaped quotes in label)
  assert.ok(!/\?\./.test(codeNoComments));
  assert.ok(!/\?\[/.test(codeNoComments));
  assert.ok(!/\$@"|\$"/.test(codeNoComments));
  assert.ok(!/\bout\s+var\b/.test(codeNoComments));
  assert.ok(!/\bnameof\s*\(/.test(codeNoComments));
  assert.ok(!/=>/.test(codeNoComments));
  assert.ok(!/\?\?=/.test(codeNoComments));

  // Verify CustomActionDef, CustomActionRegistry, submenu, autonomous 20%, petting 45%, motion types, and fallbacks
  for (const snippet of [
    'internal class CustomActionDef',
    'internal static class CustomActionRegistry',
    'Rolar no chão \\"feliz\\"',
    'Deitar de barriga para cima',
    'Pedir petisco',
    '"custom1_1"',
    '"custom1_2"',
    '"custom2_1"',
    '"custom3_2"',
    '"Truques exclusivos de {0}"',
    'State == "custom_action"',
    'mType == "roll"',
    'mType == "hop"',
    'TriggerCustomAction(',
    'PickPetTriggerCustomAction()',
    'rng.Next(100) < 20',
    'rng.Next(100) < 45',
    'map["custom1_1"] = new string[]',
    'map["custom3_2"] = new string[]',
  ]) {
    assert.ok(cs.includes(snippet), `Expected custom action C# snippet: ${snippet}`);
  }

  // Verify ZIP includes pet-config.json with visualTraits + customActions and fallback custom PNGs
  const zipBuffer = await buildOrderZipBuffer(order);
  const loaded = await JSZip.loadAsync(zipBuffer);
  const cfgJson = JSON.parse(await loaded.file('pet-config.json')!.async('string'));
  assert.equal(cfgJson.pets[0].visualTraits.length, 2);
  assert.equal(cfgJson.pets[0].customActions.length, 3);
  assert.equal(cfgJson.pets[0].customActions[0].id, 'custom1');
  assert.ok(loaded.file('sprites/pet1/custom1_1.png'));
  assert.ok(loaded.file('sprites/pet1/custom1_2.png'));
  assert.ok(loaded.file('sprites/pet1/custom2_1.png'));
  assert.ok(loaded.file('sprites/pet1/custom2_2.png'));
  assert.ok(loaded.file('sprites/pet1/custom3_1.png'));
  assert.ok(loaded.file('sprites/pet1/custom3_2.png'));

  const ps1InZip = (await loaded.file('PixelPetEngine.ps1')!.async('nodebuffer'))
    .subarray(3)
    .toString('utf8');
  assert.ok(ps1InZip.includes('Deitar de barriga para cima'));
  assert.ok(ps1InZip.includes('Pedir petisco'));
});

test('universal species duo (flyer + aquatic) obeys strict C# 5.0, wires all 5 archetypes, 7 custom motionTypes, 5 toyStyles, and species menu items', async () => {
  const order = {
    orderNumber: 'PP-2026-UNIV',
    packageType: 'duo' as const,
    speciesProfile: {
      speciesLabel: 'Calopsita Lutino',
      locomotionType: 'flyer' as const,
      anatomySummary: 'Yellow cockatiel with tall crest, orange cheek spots, wings and beak',
      speedMultiplier: 1.05,
      canJumpHigh: true,
      toyStyle: 'seed_treat' as const,
      toyLabelPt: 'Sementinha',
      moveParticle: 'feathers_notes' as const,
      sounds: { happy: 'PIU-PIU!', angry: 'KREE!', tap: 'FIIIU!', action: 'FIU-FIU!' },
      poseOverrides: {},
    },
    secondarySpeciesProfile: {
      speciesLabel: 'Peixe Betta Azul',
      locomotionType: 'aquatic' as const,
      anatomySummary: 'Flowing iridescent royal blue betta fish with veil tail fin',
      speedMultiplier: 0.85,
      canJumpHigh: false,
      toyStyle: 'bubble_orb' as const,
      toyLabelPt: 'Bolha Mágica',
      moveParticle: 'bubbles' as const,
      sounds: { happy: 'BLUB~', angry: 'SPLASH!', tap: 'GLUB!', action: 'WHOOSH!' },
      poseOverrides: {},
    },
    customActions: [
      {
        id: 'custom1' as const,
        label: 'Assobiar voando',
        frame1Prompt: 'flapping wings mid-loop singing',
        frame2Prompt: 'gliding happily with crest raised',
        motionType: 'fly_loop' as const,
        reactionText: 'FIU-FIU!',
        triggerOnPet: true,
      },
      {
        id: 'custom2' as const,
        label: 'Rodopiar na água',
        frame1Prompt: 'spinning tail gracefully',
        frame2Prompt: 'flaring veil fins mid-spin',
        motionType: 'float_spin' as const,
        reactionText: 'BLUB!',
        triggerOnPet: false,
      },
      {
        id: 'custom3' as const,
        label: 'Tremer empolgado',
        frame1Prompt: 'shivering excitedly',
        frame2Prompt: 'bobbing head rapidly',
        motionType: 'tremble' as const,
        reactionText: 'BZZZ!',
        triggerOnPet: true,
      },
    ],
    pets: [
      {
        name: 'Chico',
        animalType: 'passaro' as const,
        customAnimalLabel: 'Calopsita',
        personality: 'eletrico' as const,
        accessories: [],
        customDescription: 'Calopsita amarela que ama voar e assobiar',
      },
      {
        name: 'Netuno',
        animalType: 'peixe' as const,
        customAnimalLabel: 'Peixe Betta',
        personality: 'carinhoso' as const,
        accessories: [],
        customDescription: 'Peixe betta azul nadando em bolhas',
      },
    ],
    toys: ['pacote_completo'],
  };

  const ps1 = buildWindowsEnginePs1(order);
  const cs = extractEmbeddedCSharp(ps1);
  const codeNoComments = cs.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\r\n]*/g, '');

  // Strict C# 5.0 syntax check with full universal species payload
  assert.ok(!/\?\./.test(codeNoComments), 'Forbidden "?." in universal species C#');
  assert.ok(!/\?\[/.test(codeNoComments), 'Forbidden "?[" in universal species C#');
  assert.ok(!/\$@"|\$"/.test(codeNoComments), 'Forbidden string interpolation in universal species C#');
  assert.ok(!/\bout\s+var\b/.test(codeNoComments), 'Forbidden "out var" in universal species C#');
  assert.ok(!/\bnameof\s*\(/.test(codeNoComments), 'Forbidden "nameof()" in universal species C#');
  assert.ok(!/=>/.test(codeNoComments), 'Forbidden "=>" in universal species C#');
  assert.ok(!/\?\?=/.test(codeNoComments), 'Forbidden "??=" in universal species C#');
  assert.ok(!/this\.Location\s*=/.test(codeNoComments), 'Must never mutate this.Location');

  // Verify balanced braces
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < codeNoComments.length; i++) {
    const ch = codeNoComments[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      assert.ok(depth >= 0, 'Unbalanced closing brace in universal species C#');
    }
  }
  assert.equal(depth, 0, 'Unbalanced curly braces in universal species C#');

  // Verify all universal archetypes, 7 custom motionTypes, 5 toyStyles, particles, sounds & menus
  const expectedUniversalSnippets = [
    'internal class SpeciesProfileDef',
    'internal static class SpeciesProfileRegistry',
    'Calopsita Lutino',
    'Peixe Betta Azul',
    'StepAquaticSimulation',
    'StepFlyRoam',
    'TriggerFlyRoam',
    'UpdateHopCurve',
    'SpawnBubbleParticle',
    'SpawnMoveParticle',
    'StepCustomActionMotion',
    'string mType = (activeCustomAction != null && activeCustomAction.MotionType != null)',
    'mType == "roll"',
    'mType == "hop"',
    'mType == "dart"',
    'mType == "fly_loop"',
    'mType == "float_spin"',
    'mType == "tremble"',
    '"ball_yarn"',
    '"ball_tennis"',
    '"seed_treat"',
    '"bubble_orb"',
    '"insect_toy"',
    '"Voar livremente pela tela"',
    '"Dar um voo agora"',
    '"Voar pela tela inteira (recomendado)"',
    '"Voar só perto da barra"',
    '"Nadar pela tela inteira"',
    'Sementinha',
    'Bolha Mágica',
    'PIU-PIU!',
    'BLUB~',
  ];
  for (const snippet of expectedUniversalSnippets) {
    assert.ok(cs.includes(snippet), `Expected universal C# snippet: ${snippet}`);
  }

  // Verify ZIP pet-config.json embeds both species profiles
  const zipBuffer = await buildOrderZipBuffer(order);
  const loaded = await JSZip.loadAsync(zipBuffer);
  const cfgJson = JSON.parse(await loaded.file('pet-config.json')!.async('string'));
  assert.equal(cfgJson.pets[0].speciesProfile.locomotionType, 'flyer');
  assert.equal(cfgJson.pets[0].speciesProfile.toyStyle, 'seed_treat');
  assert.equal(cfgJson.pets[1].speciesProfile.locomotionType, 'aquatic');
  assert.equal(cfgJson.pets[1].speciesProfile.toyStyle, 'bubble_orb');
});

test('embedded C# has balanced {}, (), [] delimiters and mType is declared in StepCustomActionMotion scope before use', () => {
  const ps1 = buildWindowsEnginePs1();
  const cs = extractEmbeddedCSharp(ps1);

  // Strip comments and string/char literals accurately before checking delimiters
  const stack: Array<{ ch: string; line: number }> = [];
  const match: Record<string, string> = { '}': '{', ')': '(', ']': '[' };
  let line = 1;
  for (let i = 0; i < cs.length; i++) {
    const ch = cs[i];
    if (ch === '\n') {
      line++;
      continue;
    }
    if (ch === '/' && cs[i + 1] === '/') {
      while (i < cs.length && cs[i] !== '\n') i++;
      line++;
      continue;
    }
    if (ch === '/' && cs[i + 1] === '*') {
      i += 2;
      while (i < cs.length && !(cs[i] === '*' && cs[i + 1] === '/')) {
        if (cs[i] === '\n') line++;
        i++;
      }
      i++;
      continue;
    }
    if (ch === '@' && cs[i + 1] === '"') {
      i += 2;
      while (i < cs.length) {
        if (cs[i] === '\n') line++;
        if (cs[i] === '"' && cs[i + 1] === '"') {
          i += 2;
          continue;
        }
        if (cs[i] === '"') break;
        i++;
      }
      continue;
    }
    if (ch === '"') {
      i++;
      while (i < cs.length && cs[i] !== '"') {
        if (cs[i] === '\\') i++;
        else if (cs[i] === '\n') line++;
        i++;
      }
      continue;
    }
    if (ch === "'") {
      i++;
      while (i < cs.length && cs[i] !== "'") {
        if (cs[i] === '\\') i++;
        i++;
      }
      continue;
    }
    if (ch === '{' || ch === '(' || ch === '[') {
      stack.push({ ch, line });
    } else if (ch === '}' || ch === ')' || ch === ']') {
      const top = stack.pop();
      assert.ok(
        top && top.ch === match[ch],
        `Unbalanced C# delimiter "${ch}" at C# line ${line}`
      );
    }
  }
  assert.equal(stack.length, 0, `Unclosed C# delimiters: ${JSON.stringify(stack)}`);

  // Verify StepCustomActionMotion declares mType at top scope before any mType reference
  const stepStart = cs.indexOf('private void StepCustomActionMotion(');
  const stepEnd = cs.indexOf('private void StepAquaticSimulation(', stepStart);
  assert.ok(stepStart > 0 && stepEnd > stepStart, 'Expected StepCustomActionMotion method');
  const stepBody = cs.slice(stepStart, stepEnd);

  const declIdx = stepBody.indexOf('string mType =');
  const firstUseIdx = stepBody.indexOf('mType == "roll"');
  const endUseIdx = stepBody.lastIndexOf('if (mType == "tremble")');
  assert.ok(declIdx > 0, 'mType must be declared in StepCustomActionMotion');
  assert.ok(declIdx < firstUseIdx, 'mType must be declared before first branch');
  assert.ok(firstUseIdx < endUseIdx, 'mType must remain in scope in StateTimer <= 0f cleanup');

  // Verify mType is NOT referenced outside TriggerCustomAction or StepCustomActionMotion
  const csWithoutAllowed = cs
    .replace(cs.slice(stepStart, stepEnd), '')
    .replace(
      cs.slice(
        cs.indexOf('internal void TriggerCustomAction('),
        cs.indexOf('internal void TriggerFlyRoam(')
      ),
      ''
    );
  assert.equal(
    /\bmType\b/.test(csWithoutAllowed),
    false,
    'mType must never be referenced outside TriggerCustomAction / StepCustomActionMotion'
  );
});

test('flyer standard: ROT_PAD rotation buffer, HighQualityBicubic, full-screen flight + config.txt, aerial followMouse priority, 360° fly_loop, and ZERO Add-Type warnings', () => {
  const ps1 = buildWindowsEnginePs1();
  const cs = extractEmbeddedCSharp(ps1);
  const codeNoComments = cs.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\r\n]*/g, '');

  // 1. Verify ROT_PAD, HighQualityBicubic, GraphicsState rotation, and UpdateLayeredWindow offset
  for (const snippet of [
    'private const int ROT_PAD = 48;',
    'private float spriteRotationDeg = 0f;',
    'InterpolationMode.HighQualityBicubic',
    'PixelOffsetMode.HighQuality',
    'GraphicsState gState = g.Save();',
    'g.RotateTransform(spriteRotationDeg);',
    'g.Restore(gState);',
    'g.DrawImageUnscaled(cachedSprite, ROT_PAD, OverlayMarginTop);',
    'NativeMethods.ApplyLayeredBitmap(this.Handle, frameBuffer, rx - ROT_PAD, ry);',
    'internal float FlightCeilingRatio = 0.94f;',
    'FlightCeilingRatio = 0.38f;',
    'flightScope=',
    'config.txt',
    'PickNewFlightTarget(Rectangle wa)',
    'private void StepFlyLand(Rectangle wa, float floorY, float dt)',
    'private void StepFlyerFollowMouse(Rectangle wa, float floorY, Point cp, float dt)',
    'private void StepFlyerChaseTarget(',
    'internal void CancelCustomActionSafe()',
    'internal void OnFollowMouseDisabled()',
    'spriteRotationDeg = -customActionDir * (16.0f + u * 360.0f);',
    'Vy = Math.Min(140.0f, Vy + 240.0f * dt);',
  ]) {
    assert.ok(cs.includes(snippet), `Missing flyer-standard C# feature: ${snippet}`);
  }

  // 2. Verify aerial followMouse runs BEFORE gravity/fall inside StepSimulation
  const stepSimStart = cs.indexOf('internal void StepSimulation(');
  const stepSimEnd = cs.indexOf('private void StepZoomies(', stepSimStart);
  assert.ok(stepSimStart > 0 && stepSimEnd > stepSimStart);
  const stepSimBody = cs.slice(stepSimStart, stepSimEnd);
  const flyerFollowIdx = stepSimBody.indexOf('StepFlyerFollowMouse(wa, floorY, cp, dt);');
  const gravityFallIdx = stepSimBody.indexOf('if (State == "fall" || Y < floorY - 1.0f || Vy < 0)');
  assert.ok(flyerFollowIdx > 0 && gravityFallIdx > 0);
  assert.ok(
    flyerFollowIdx < gravityFallIdx,
    'Flyer aerial followMouse must execute BEFORE gravity/fall so gravity never pulls flying pets down'
  );

  // 3. ZERO CS0108 WARNINGS: No Form subclass may declare Deactivate/Activate/Focus/Hide/Show/Close
  const forbiddenFormMethods = ['Deactivate', 'Activate', 'Focus', 'Hide', 'Show', 'Close'];
  const formClassRegex = /class\s+(BallForm|PreyForm|TumbleForm|PetForm)\s*:\s*Form\s*\{/g;
  let m: RegExpExecArray | null;
  while ((m = formClassRegex.exec(codeNoComments)) !== null) {
    const className = m[1];
    // Extract class body using brace depth
    let idx = m.index + m[0].length;
    let depth = 1;
    while (idx < codeNoComments.length && depth > 0) {
      if (codeNoComments[idx] === '{') depth++;
      else if (codeNoComments[idx] === '}') depth--;
      idx++;
    }
    const classBody = codeNoComments.slice(m.index + m[0].length, idx - 1);
    for (const badName of forbiddenFormMethods) {
      const declPattern = new RegExp(`\\b(?:public|private|protected|internal)\\s+(?:static\\s+)?[\\w<>\\[\\]]+\\s+${badName}\\s*\\(`);
      assert.equal(
        declPattern.test(classBody),
        false,
        `CS0108 violation: ${className} must NEVER declare a method named ${badName}()`
      );
    }
  }

  // 4. ZERO CS0169 / CS0414 WARNINGS: Every private field/const in every class must be referenced at least twice (decl + use)
  const privateFieldRegex = /^\s*private\s+(?:const\s+|readonly\s+|static\s+)*[\w<>[\], ]+?\s+([A-Za-z_]\w*)\s*(?:=|;)/gm;
  let fm: RegExpExecArray | null;
  const unusedFields: string[] = [];
  while ((fm = privateFieldRegex.exec(codeNoComments)) !== null) {
    const fieldName = fm[1];
    const uses = codeNoComments.match(new RegExp(`\\b${fieldName}\\b`, 'g')) || [];
    if (uses.length < 2) {
      unusedFields.push(fieldName);
    }
  }
  assert.deepEqual(
    unusedFields,
    [],
    `CS0169/CS0414 warning risk: unused private fields found: ${unusedFields.join(', ')}`
  );
});

test('v9.4 batch escaping and ZIP/folder slug never leave raw & in .bat and map & to -e-', () => {
  assert.equal(escapeBatchText('Mostarda & Lily'), 'Mostarda ^& Lily');
  assert.equal(escapeBatchText('A^B&C|D<E>F%G!H'), 'A^^B^&C^|D^<E^>F%%G^!H');

  assert.equal(buildPetSlug('A & B'), 'A-e-B');
  assert.equal(buildPetSlug('Mostarda & Lily'), 'Mostarda-e-Lily');
  assert.equal(buildPetSlug('João & Café'), 'Joao-e-Cafe');

  const duoOrder = {
    orderNumber: 'PP-2026-DUO',
    packageType: 'duo' as const,
    pets: [
      {
        name: 'Mostarda',
        animalType: 'gato' as const,
        personality: 'carinhoso' as const,
        accessories: [],
        customDescription: 'Gato amarelo',
      },
      {
        name: 'Lily | %TEST%!',
        animalType: 'gato' as const,
        personality: 'eletrico' as const,
        accessories: [],
        customDescription: 'Gata siamês',
      },
    ],
    toys: ['bolinha'],
  };

  const { diagnosticoBat, readme } = buildLaunchersAndReadme(duoOrder);
  // Zero unescaped '&' anywhere in diagnostico.bat (every '&' must be preceded by '^')
  assert.equal(
    /(?<!\^)&/.test(diagnosticoBat),
    false,
    'diagnostico.bat must never contain raw unescaped &'
  );
  assert.ok(diagnosticoBat.includes('Mostarda ^& Lily ^| %%TEST%%^!'));
  assert.ok(readme.includes('PixelPet-Mostarda-e-Lily-TEST'));
});

test('v9.4 SpeciesProfileRegistry guarantees ball_yarn + Jogar bolinha de lã for all cats and ball_tennis for dogs', () => {
  const catCases: Array<{ animalType: 'gato' | 'outro'; customLabel?: string; raw?: Record<string, unknown> }> = [
    { animalType: 'gato' },
    { animalType: 'gato', raw: { speciesLabel: 'Gato Siamês', toyStyle: 'ball_tennis', toyLabelPt: 'Jogar bolinha de tênis' } },
    { animalType: 'outro', customLabel: 'Siamês' },
    { animalType: 'outro', customLabel: 'Gato leopardado' },
    { animalType: 'outro', customLabel: 'Persa branco' },
    { animalType: 'outro', customLabel: 'Bengal cat', raw: { speciesLabel: 'Bengal', toyStyle: 'ball_tennis' } },
  ];

  for (const tc of catCases) {
    const sp = sanitizeSpeciesProfile(tc.raw, tc.animalType, tc.customLabel);
    assert.equal(sp.toyStyle, 'ball_yarn', `Expected ball_yarn for ${tc.customLabel || tc.animalType}`);
    assert.equal(
      sp.toyLabelPt,
      'Jogar bolinha de lã',
      `Expected 'Jogar bolinha de lã' for ${tc.customLabel || tc.animalType}`
    );
  }

  const dogSp = sanitizeSpeciesProfile(undefined, 'cachorro', 'Golden');
  assert.equal(dogSp.toyStyle, 'ball_tennis');
  assert.equal(dogSp.toyLabelPt, 'Jogar bolinha de tênis');

  const ps1 = buildWindowsEnginePs1({
    orderNumber: 'PP-2026-CATS',
    packageType: 'duo',
    pets: [
      {
        name: 'Mostarda',
        animalType: 'gato',
        customAnimalLabel: 'Gato Siamês',
        personality: 'carinhoso',
        accessories: [],
        customDescription: '',
        speciesProfile: {
          speciesLabel: 'Siamês',
          locomotionType: 'quadruped',
          anatomySummary: 'cat',
          speedMultiplier: 1,
          canJumpHigh: true,
          toyStyle: 'ball_tennis',
          toyLabelPt: 'Jogar bolinha de tênis',
          moveParticle: 'dust',
          sounds: { happy: 'MIAU', angry: 'HISS', tap: 'TOC', action: 'BOOP' },
          poseOverrides: {},
        },
      },
      {
        name: 'Lily',
        animalType: 'outro',
        customAnimalLabel: 'Gata leopardada persa',
        personality: 'eletrico',
        accessories: [],
        customDescription: '',
      },
    ],
    toys: ['bolinha'],
  });
  const cs = extractEmbeddedCSharp(ps1);
  const regStart = cs.indexOf('internal static class SpeciesProfileRegistry');
  const regEnd = cs.indexOf('internal class PetProfileConfig', regStart);
  const regBody = cs.slice(regStart, regEnd);
  assert.equal(regBody.includes('"ball_tennis"'), false, 'Cats in SpeciesProfileRegistry must never get ball_tennis');
  assert.equal((regBody.match(/"ball_yarn"/g) || []).length, 2, 'Both cats must receive ball_yarn');
  assert.equal((regBody.match(/"Jogar bolinha de lã"/g) || []).length, 2, 'Both cats must receive Jogar bolinha de lã');
});

test('v9.4 engine includes ShowWithoutActivation on all 3 forms, tray 63-char limit, realistic duo nap/tag, reaction priority, and organic ball interest', () => {
  const ps1 = buildWindowsEnginePs1();
  const cs = extractEmbeddedCSharp(ps1);

  assert.ok(ps1.includes('Motor Windows Nativo v9.4'), 'Expected v9.4 header');

  // ShowWithoutActivation present on BallForm, PreyForm, TumbleForm, and PetForm (exact 4 occurrences)
  const swaMatches = cs.match(/protected override bool ShowWithoutActivation/g) || [];
  assert.equal(swaMatches.length, 4, 'ShowWithoutActivation must be overridden on BallForm, PreyForm, TumbleForm, and PetForm');

  // Tray icon text clamped at 63 chars
  assert.ok(cs.includes('if (trayLabel.Length > 63)'), 'SetupTrayIcon must check 63-char limit');
  assert.ok(cs.includes('trayLabel.Substring(0, 60) + "..."'), 'SetupTrayIcon must truncate to 60 + "..."');

  // Realistic duo nap ("meet_nap" -> "nap_together"), midpoint clamping, StateTimer -= dt, wake with TriggerStretch(true)
  for (const snippet of [
    'private float duoNapTargetX = 0f;',
    'float minMid = wa.Left + 180.0f;',
    'float maxMid = wa.Right - 180.0f;',
    'State = "meet_nap";',
    'float offset = WinW * 0.24f;',
    'private void StepDuoMeetNap(',
    'private void StepDuoNapTogether(',
    'internal void BeginDuoNapTogether()',
    'float napSec = 10.0f + (float)(rng.NextDouble() * 4.0);',
    'pets[i].TriggerStretch(true);',
    'internal class PixelBichoController : ApplicationContext',
    'internal void CancelDuoActivity(PetForm draggedPet)',
    'controller.CancelDuoActivity(this);',
    'private int duoTagSwapsLeft = 0;',
    'duoTagSwapsLeft = 3 + rng.Next(3);',
    'internal void OnDuoTumbleComplete(PetForm a, PetForm b)',
    'int sepDirA = (a.CenterX <= b.CenterX) ? -1 : 1;',
    'int sepDirB = -sepDirA;',
    'internal void FinishDuoTag()',
    'if (rng.Next(100) < 45)',
    'Y < GroundY - 8.0f',
    'private bool IsShortReactionState()',
    'internal float ChaseBallTimer = 0f;',
    'internal void OnBallThrown()',
    'controller.OnBallThrown();',
    'p.ChaseBallTimer = 8.0f + (float)(rng.NextDouble() * 4.0);',
    'private bool ShouldChaseBall(BallForm ball)',
  ]) {
    assert.ok(cs.includes(snippet), `Missing v9.4 C# feature: ${snippet}`);
  }

  // Verify StepDuoNapTogether decrements StateTimer -= dt
  const napStart = cs.indexOf('private void StepDuoNapTogether(');
  const napEnd = cs.indexOf('private void StepFollowMouse(', napStart);
  assert.ok(napStart > 0 && napEnd > napStart);
  const napBody = cs.slice(napStart, napEnd);
  assert.ok(napBody.includes('StateTimer -= dt;'), 'StepDuoNapTogether must decrement StateTimer each frame');
  assert.ok(napBody.includes('controller.WakeBothFromNap();'), 'StepDuoNapTogether must wake both pets when timer expires');

  // Verify short reactions complete BEFORE chasing prey, ball, or followMouse in StepSimulation
  const stepSimStart = cs.indexOf('internal void StepSimulation(');
  const stepSimEnd = cs.indexOf('private void StepZoomies(', stepSimStart);
  const stepSimBody = cs.slice(stepSimStart, stepSimEnd);
  const reactIdx = stepSimBody.indexOf('if (IsShortReactionState() && StateTimer > 0f)');
  const preyIdx = stepSimBody.indexOf('StepChasePrey(prey, dt);');
  const ballIdx = stepSimBody.indexOf('StepChaseBall(ball, dt);');
  const followIdx = stepSimBody.indexOf('StepFollowMouse(dt);');
  assert.ok(reactIdx > 0 && preyIdx > reactIdx && ballIdx > reactIdx && followIdx > reactIdx,
    'Short reaction states must complete StateTimer BEFORE chasing prey, ball, or followMouse');
});

test('C# accessibility audit (CS0050-CS0060) & zero Add-Type warnings: public strictly on EntryPoint.Run, no unused fields/locals/catch vars', () => {
  const ps1 = buildWindowsEnginePs1();
  const cs = extractEmbeddedCSharp(ps1);
  const lines = cs.split('\r\n');

  // 1. PowerShell calls strictly [PixelBichoEngine.EntryPoint]::Run(...)
  assert.ok(ps1.includes('[PixelBichoEngine.EntryPoint]::Run($scriptDir, $configPath)'));

  // 2. Parse all top-level types inside namespace PixelBichoEngine
  const typeRe = /^    (public|internal|private|protected)?\s*(static\s+)?(sealed\s+|abstract\s+|partial\s+)?(class|struct|enum|interface|delegate)\s+([A-Za-z_][A-Za-z0-9_]*)(.*)$/;
  const types: Array<{ access: string; name: string; base: string; start: number; end: number }> = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(typeRe);
    if (m) {
      if (types.length > 0) types[types.length - 1].end = i;
      types.push({
        access: m[1] || 'internal',
        name: m[5],
        base: m[6].trim(),
        start: i,
        end: lines.length,
      });
    }
  }

  const publicTypes = types.filter((t) => t.access === 'public').map((t) => t.name);
  assert.deepEqual(publicTypes, ['EntryPoint'], 'Only EntryPoint may be public in PixelBichoEngine');

  // 3. Only EntryPoint and EntryPoint.Run may use the `public` keyword anywhere in the C# source
  const publicCodeLines = lines
    .map((line, idx) => ({ line: line.replace(/\/\/.*$/, ''), num: idx + 1 }))
    .filter(({ line }) => /\bpublic\b/.test(line.replace(/"(?:\\.|[^"\\])*"/g, '""')));
  assert.deepEqual(
    publicCodeLines.map((x) => x.line.trim()),
    [
      'public static class EntryPoint {',
      'public static void Run(string baseDir, string configPath) {',
    ],
    'public must be restricted strictly to EntryPoint and EntryPoint.Run(string, string)'
  );

  // 4. Verify zero unused/write-only/unassigned private fields per class (CS0169, CS0414, CS0649)
  for (const t of types) {
    const blockLines = lines.slice(t.start, t.end);
    const blockText = blockLines.join('\n');
    for (let idx = 0; idx < blockLines.length; idx++) {
      const line = blockLines[idx];
      const fm = line.match(
        /^\s{8}private\s+(?:static\s+)?(?:readonly\s+)?(?:const\s+)?[A-Za-z0-9_<>,\[\]\s]+?\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:=|;)/
      );
      if (fm && !line.includes('(')) {
        const name = fm[1];
        const mentions = blockText.match(new RegExp(`\\b${name}\\b`, 'g')) || [];
        assert.ok(mentions.length > 1, `Unused private field (CS0169) ${t.name}.${name}`);
        let readCount = 0;
        blockLines.forEach((bl, bi) => {
          if (bi === idx) return;
          if (!new RegExp(`\\b${name}\\b`).test(bl)) return;
          const stripped = bl.replace(new RegExp(`\\b${name}\\s*=[^=]`, 'g'), 'LHS_ASSIGN');
          if (new RegExp(`\\b${name}\\b`).test(stripped)) readCount++;
        });
        assert.ok(readCount > 0, `Write-only private field (CS0414) ${t.name}.${name}`);
        if (line.trim().endsWith(';') && !line.includes('=')) {
          const assignRe = new RegExp(`\\b${name}\\s*(\\+|-|\\*|\\/)?=(?!=)|\\b${name}\\s*(\\+\\+|--)|\\b(out|ref)\\s+${name}\\b`);
          assert.ok(assignRe.test(blockText), `Never-assigned private field (CS0649) ${t.name}.${name}`);
        }
      }
    }
  }

  // 5. Verify zero unused catch exception variables (CS0168)
  for (const line of lines) {
    assert.equal(/catch\s*\(/.test(line), false, `Avoid unused catch variable (CS0168): ${line.trim()}`);
  }
});

test('Duo order with combined "Ab & Bc" splits cleanly into pet1 ("Ab") & pet2 ("Bc"), packages sprites/pet1 & sprites/pet2, escapes .bat safely, and formats PixelPet-Ab-e-Bc-PP-2026-9995', async () => {
  const combinedDuoOrder = {
    orderNumber: 'PP-2026-9995',
    packageType: 'duo' as const,
    pets: [
      {
        name: 'Ab & Bc',
        animalType: 'gato' as const,
        personality: 'carinhoso' as const,
        accessories: [],
        customDescription: 'Dois gatinhos irmãos',
      },
    ],
    toys: ['bolinha'],
  };

  assert.equal(buildPetSlug('Ab & Bc'), 'Ab-e-Bc');

  const zipBuffer = await buildOrderZipBuffer(combinedDuoOrder);
  const zip = await JSZip.loadAsync(zipBuffer);

  // Must separate sprites into sprites/pet1/ and sprites/pet2/
  assert.ok(zip.file('sprites/pet1/idle1.png'), 'Duo ZIP must contain sprites/pet1/idle1.png');
  assert.ok(zip.file('sprites/pet2/idle1.png'), 'Duo ZIP must contain sprites/pet2/idle1.png');

  const petConfigRaw = await zip.file('pet-config.json')?.async('string');
  assert.ok(petConfigRaw);
  const petConfig = JSON.parse(petConfigRaw);
  assert.equal(petConfig.duoMode, true);
  assert.equal(petConfig.pets.length, 2);
  assert.equal(petConfig.pets[0].name, 'Ab');
  assert.equal(petConfig.pets[1].name, 'Bc');

  const openBat = (await zip.file('Abrir-Pet.bat')?.async('string')) || '';
  const diagBat = (await zip.file('diagnostico.bat')?.async('string')) || '';
  const readme = (await zip.file('LEIA-ME.txt')?.async('string')) || '';

  // Zero raw unescaped & in Abrir-Pet.bat or diagnostico.bat
  assert.equal(/(?<!\^)&/.test(openBat), false, 'Abrir-Pet.bat must never contain raw &');
  assert.equal(/(?<!\^)&/.test(diagBat), false, 'diagnostico.bat must never contain raw &');
  assert.ok(diagBat.includes('Ab ^& Bc'));
  assert.ok(readme.includes('PixelPet-Ab-e-Bc-PP-2026-9995'));
});

test('Fluidity v9.4 upgrade: 60 FPS pre-scaled 1:1 blit, HideToy() anti-CS0108, dynamic RunFrames, CrouchCooldown + >=24px deadzone, anti-corner-trap, organic flyer glide, and calm sleep', () => {
  const ps1 = buildWindowsEnginePs1();
  const cs = extractEmbeddedCSharp(ps1);
  const codeNoComments = cs.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\r\n]*/g, '');

  // 1. 60 FPS Stopwatch dt + Format32bppPArgb pre-scaled 1:1 blit + HighSpeed compositing
  assert.ok(cs.includes('loopTimer.Interval = 16;'));
  assert.ok(cs.includes('if (dt > 0.05f) dt = 0.05f;'));
  assert.ok(cs.includes('PixelFormat.Format32bppPArgb'));
  assert.ok(cs.includes('g.CompositingQuality = CompositingQuality.HighSpeed;'));
  assert.ok(cs.includes('g.DrawImageUnscaled(cachedSprite, ROT_PAD, OverlayMarginTop);'));
  assert.ok(cs.includes('if (!contextMenuOpen && tickCount % 120 == 0)'));

  // 2. HideToy() on BallForm and PreyForm (avoids CS0108 Deactivate/Hide hiding Form members)
  const hideToyDecls = cs.match(/internal void HideToy\(\)/g) || [];
  assert.equal(hideToyDecls.length, 2, 'Both BallForm and PreyForm must expose HideToy()');
  assert.ok(cs.includes('ballForm.HideToy();'));
  assert.ok(cs.includes('preyForm.HideToy();'));
  assert.equal(/\bvoid\s+Deactivate\s*\(/.test(codeNoComments), false, 'Must never declare Deactivate() (CS0108)');

  // 3. Dynamic RunFrames + distance-synced walk/run + CrouchCooldown + >=32px horizontal deadzone anti-jitter
  for (const snippet of [
    'private string[] RunFrames;',
    'private string GetCurrentRunFrameKey()',
    'private float CrouchCooldown = 0f;',
    'private float targetFlipCooldown = 0f;',
    'private void UpdateFacingWithDeadzone(float dx, float deadzonePx, float cooldownSec)',
    'UpdateFacingWithDeadzone(dx, 32.0f, 0.32f);',
    'if (Math.Abs(targetCenterX - CenterX) >= 42.0f && Math.Abs(Vx) >= 28.0f)',
    'CrouchCooldown = 1.65f;',
    'CrouchCooldown = 1.35f;',
    'State = "curious";',
    'if (Vx < 0f) Vx = 0f;',
    'if (Vx > 0f) Vx = 0f;',
  ]) {
    assert.ok(cs.includes(snippet), `Missing fluidity C# snippet: ${snippet}`);
  }

  // 4. Anti-corner-trap for BallForm & PreyForm (always bounce/flee toward center near walls)
  assert.ok(cs.includes('if (Vx < 140.0f) Vx = 140.0f;'));
  assert.ok(cs.includes('if (Vx > -140.0f) Vx = -140.0f;'));
  assert.ok(cs.includes('else if (nearLeftEdge && Vx < 0f && nearestDist < 220.0f)'));
  assert.ok(cs.includes('else if (nearRightEdge && Vx > 0f && nearestDist < 220.0f)'));

  // 5. Organic winged pet flight: gentler airborne glide + wing flap + smooth level landing
  assert.ok(cs.includes('if (IsFlyer() && State != "jump" && State != "flip" && State != "spin_jump")'));
  assert.ok(cs.includes('if (IsFlyer()) return GetCurrentRunFrameKey();'));
  assert.ok(cs.includes('float nearFloorFactor = cursorNearFloor ? Math.Min(1.0f, Math.Max(0f, (floorY - Y) / 64.0f)) : 1.0f;'));

  // 6. Calm & protected sleep: zero Vx/Vy/bob, strict sleep1 <-> sleep2, double-click wakes via stretch
  assert.ok(cs.includes('if (State == "sleep") {\r\n                wakeToWalk = true;\r\n                State = "stretch";'));
  assert.ok(cs.includes('map["sleep2"] = new string[] { "sleep1" };'));
  assert.ok(cs.includes('if (sleepBreathTimer >= 0.85f)'));
});

test('Surgical Windows C# 5.0 fixes: facingLockTimer anti-flip-flop, proportional speciesScale (single & Duo), walk1..8 distance stride, and fluid Duo tag/nap_together', () => {
  const catAndBeeDuo: BackendOrderInput = {
    orderNumber: 'PP-2026-BEE-CAT',
    packageType: 'duo',
    pets: [
      {
        name: 'Mimi',
        animalType: 'gato',
        personality: 'carinhoso',
        accessories: [],
        customDescription: 'Gatinha malhada',
      },
      {
        name: 'Zuzu',
        animalType: 'outro',
        customAnimalLabel: 'Abelha',
        personality: 'eletrico',
        accessories: [],
        customDescription: 'Abelha fofinha com asas brilhantes',
      },
    ],
    toys: ['ball', 'mouse', 'butterfly'],
  };

  const config = buildPetRuntimeConfig(catAndBeeDuo);
  assert.equal(config.pets.length, 2);
  assert.equal(config.pets[0].speciesScale, 0.95);
  assert.equal(config.pets[1].speciesScale, 0.45);
  assert.equal(config.pets[0].speciesProfile.speciesScale, 0.95);
  assert.equal(config.pets[1].speciesProfile.speciesScale, 0.45);

  const ps1 = buildWindowsEnginePs1(catAndBeeDuo);
  const cs = extractEmbeddedCSharp(ps1);

  // Fix 1: facingLockTimer + SetFacingSmooth + flight long-stretch target + 42px/28px/36px flight rules + 32px quadruped deadzone
  for (const snippet of [
    'private float facingLockTimer = 0f;',
    'internal int Facing {',
    'internal void SetFacingSmooth(int desiredFacing, bool forceImmediate)',
    'facingLockTimer = airborneFlyer ? 0.45f : 0.32f;',
    'float minHorizTravel = Math.Min(usableW * 0.75f, Math.Max(180.0f, wa.Width * 0.18f));',
    'if (rawDist < 36.0f)',
    'if (Math.Abs(targetCenterX - CenterX) >= 42.0f && Math.Abs(Vx) >= 28.0f)',
    'if (Math.Abs(cp.X - CenterX) >= 42.0f && Math.Abs(Vx) >= 28.0f)',
    'UpdateFacingWithDeadzone(dx, 32.0f, 0.32f);',
    'if (absDx > 32.0f && preyFlipCooldown <= 0f)',
  ]) {
    assert.ok(cs.includes(snippet), `Missing Fix 1 anti-flip-flop snippet: ${snippet}`);
  }

  // Fix 2: Proportional speciesScale in SpeciesProfileDef + fallback tiers + independent Duo scaling + clickable mins
  assert.ok(cs.includes('0.95f)'), 'Cat pet1 should emit 0.95f speciesScale');
  assert.ok(cs.includes('0.45f)'), 'Bee pet2 should emit 0.45f speciesScale');
  for (const snippet of [
    'internal float SpeciesScale;',
    'internal static float ResolveFallbackSpeciesScale(string speciesLabel, string speciesKey)',
    'return 0.45f;',
    'return 0.68f;',
    'return 0.95f;',
    'return 1.10f;',
    'internal float GetEffectiveSpeciesScale()',
    'int minClickableW = (scaleFactor <= 0.80f) ? 64 : ((scaleFactor <= 1.05f) ? 82 : 96);',
    'petDrawW = Math.Max(minClickableW, (int)Math.Round(baseCanvasW * scaleFactor * spScale));',
    'petDrawH = Math.Max(48, (int)Math.Round(petDrawW * aspect));',
  ]) {
    assert.ok(cs.includes(snippet), `Missing Fix 2 speciesScale snippet: ${snippet}`);
  }

  // Fix 3: walk1..walk8 & run1..run8 unfiltered loading + Mostarda v7/v10 calibrated stride thresholds + eletrico acrobaticCooldown
  for (const snippet of [
    'string[] walkCandidates = new string[] { "walk1", "walk2", "walk3", "walk4", "walk5", "walk6", "walk7", "walk8" };',
    'string[] runCandidates = new string[] { "run1", "run2", "run3", "run4", "run5", "run6", "run7", "run8" };',
    'float sizeRatio = (float)PetW / 188.0f;',
    'threshold = 17.5f * sizeRatio;',
    'if (threshold < 9.0f) threshold = 9.0f;',
    'threshold = 26.0f * sizeRatio;',
    'if (threshold < 12.0f) threshold = 12.0f;',
    'threshold = 11.5f * sizeRatio;',
    'if (threshold < 6.0f) threshold = 6.0f;',
    'threshold = 18.0f * sizeRatio;',
    'if (threshold < 10.0f) threshold = 10.0f;',
    'private float acrobaticCooldown = 0f;',
    'private float zoomiesCooldown = 0f;',
    'private bool eletricoNeedBreather = false;',
    'acrobaticCooldown = 14.0f + (float)(rng.NextDouble() * 6.0);',
    'else if (roll < 78 && acrobaticCooldown <= 0f && lastAutonomousAction != "flip") {',
    'internal void EnterHappyPose(string preferredPose, float durationSec)',
    'internal void EnterIdlePose(float durationSec)',
    'Vx += (targetVx - Vx) * Math.Min(1.0f, dt * 8.5f);',
  ]) {
    assert.ok(cs.includes(snippet), `Missing Fix 3 calibrated stride/cooldown snippet: ${snippet}`);
  }
  assert.equal(cs.includes('walk1Aspect * 0.78f'), false, 'Must NOT discard narrow walk3/walk7 frames by aspect ratio');
  assert.equal(cs.includes('string.Format("happy{0}", f3)'), false, 'Must NOT strobe disconnected happy1..3 poses at 0.18s');
  assert.equal(cs.includes('string.Format("idle{0}", f3)'), false, 'Must NOT strobe idle1..3 between front and side at 0.18s');
  assert.equal(
    cs.includes('activeIdlePose == "idle2" && HasSprite("idle3")'),
    true,
    'Must softly blink idle2 <-> idle3 without teleporting to idle1'
  );

  // Fix 4: Fluid Duo tag (3-5 swaps, 1.18x chaser, <110px corner dribble, 0.35f catch, POW!, strict opposite sepDirA/-sepDirA),
  // 2-phase nap_together (>14f walk, 0.90s sleep breath, 10-14s wake via stretch, click/drag cancel on nap_together/tag)
  for (const snippet of [
    'duoTagSwapsLeft = 3 + rng.Next(3);',
    'float chaseSpeed = EffectiveRunSpeed * 1.18f;',
    'float catchDist = Math.Max(44.0f, (petDrawW + partner.PetW) * 0.35f);',
    'bool nearLeftEdge = (X < wa.Left + 110.0f);',
    'bool nearRightEdge = (X > wa.Right - petDrawW - 110.0f);',
    'SpawnFloatingParticle(rng.Next(2) == 0 ? "POW!" : "\u26A1"',
    'int sepDirA = (a.CenterX <= b.CenterX) ? -1 : 1;',
    'int sepDirB = -sepDirA;',
    'if (Math.Abs(dx) > 14.0f)',
    'if (sleepBreathTimer >= 0.90f)',
    'float napSec = 10.0f + (float)(rng.NextDouble() * 4.0);',
    'if (State == "meet_nap" || State == "nap_together" || State == "tag" || State == "tumble")',
    'internal void ResetFromDuo(bool resetToIdle)',
  ]) {
    assert.ok(cs.includes(snippet), `Missing Fix 4 Duo play snippet: ${snippet}`);
  }

  // Verify zero C# 6+ forbidden syntax even with the new code
  const codeOnly = cs.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\r\n]*/g, '').replace(/"(?:\\.|[^"\\])*"/g, '""');
  assert.equal(/\?\./.test(codeOnly), false, 'Forbidden C# 6 ?. operator detected');
  assert.equal(/\$"/.test(cs), false, 'Forbidden C# 6 interpolated string detected');
  assert.equal(/\bout\s+var\b/.test(codeOnly), false, 'Forbidden C# 7 out var detected');
  assert.equal(/\bnameof\s*\(/.test(codeOnly), false, 'Forbidden C# 6 nameof detected');
  assert.equal(/=>/.test(codeOnly), false, 'Forbidden => expression body / lambda detected');
});








