import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import {
  buildLaunchersAndReadme,
  buildPetRuntimeConfig,
  buildWindowsEnginePs1,
  normalizeWindowsPersonality,
} from '../api/_lib/windowsEngine.js';
import { buildOrderZipBuffer } from '../api/pipeline/package.js';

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

  // Verify required native rendering, physics, personality, toys, duo, and tray/menu capabilities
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
    'SpriteBankHelper',
    'AdvanceDistanceSteps',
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
});

test('normalizeWindowsPersonality maps dorminhoco to preguicoso and preserves brabo, eletrico, carinhoso', () => {
  assert.equal(normalizeWindowsPersonality('dorminhoco'), 'preguicoso');
  assert.equal(normalizeWindowsPersonality('brabo'), 'brabo');
  assert.equal(normalizeWindowsPersonality('eletrico'), 'eletrico');
  assert.equal(normalizeWindowsPersonality('carinhoso'), 'carinhoso');
  assert.equal(normalizeWindowsPersonality('personalizado'), 'carinhoso');
});

test('buildOrderZipBuffer packages UTF-8 BOM + CRLF .ps1, all 4 launchers/docs, duo config, and sprites', async () => {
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
  assert.equal(runtimeCfg.pets[0].personality, 'brabo');
  assert.equal(runtimeCfg.pets[1].personality, 'eletrico');

  const launchers = buildLaunchersAndReadme(order);
  assert.ok(launchers.openBat.includes('iniciar-silencioso.vbs'));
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
