import type { BackendOrderInput, CustomActionDef, PersonalityId, SpeciesProfile } from './types.js';
import {
  resolveBackendOrderPetsForDuo,
  sanitizeCustomActions,
  sanitizeSpeciesProfile,
} from './defaults.js';
import { resolveAddonUnlockFlags } from './storeCatalog.js';

export type WindowsPersonalityProfile = 'carinhoso' | 'brabo' | 'eletrico' | 'preguicoso';

export interface WindowsPetRuntimeConfig {
  version: string;
  orderNumber: string;
  packageType: 'individual' | 'duo';
  duoMode: boolean;
  fps: number;
  canvasSize: { width: number; height: number };
  pets: Array<{
    name: string;
    animalType: string;
    speciesKey: string;
    speciesScale: number;
    speciesProfile: SpeciesProfile;
    personality: WindowsPersonalityProfile;
    rawPersonality: PersonalityId;
    accessories: string[];
    customDescription: string;
    visualTraits: string[];
    customActions: CustomActionDef[];
    speeds: { walk: number; run: number; sprint: number };
    probabilities: {
      sleep: number;
      play: number;
      zoomies: number;
      grumpyOnHover: number;
      affectionHearts: number;
    };
  }>;
  activeToys: string[];
  spriteFolders: {
    base: string;
    secondary?: string;
    toys: string;
  };
}

export function normalizeWindowsPersonality(personality: PersonalityId): WindowsPersonalityProfile {
  if (personality === 'brabo') return 'brabo';
  if (personality === 'eletrico') return 'eletrico';
  if (personality === 'dorminhoco') return 'preguicoso';
  return 'carinhoso';
}

function getBehaviorParams(personality: WindowsPersonalityProfile) {
  switch (personality) {
    case 'brabo':
      return {
        speeds: { walk: 2.3, run: 5.8, sprint: 7.4 },
        probabilities: {
          sleep: 0.14,
          play: 0.25,
          zoomies: 0.14,
          grumpyOnHover: 0.78,
          affectionHearts: 0.35,
        },
      };
    case 'eletrico':
      return {
        speeds: { walk: 2.6, run: 5.8, sprint: 7.8 },
        probabilities: {
          sleep: 0.12,
          play: 0.48,
          zoomies: 0.42,
          grumpyOnHover: 0.05,
          affectionHearts: 0.65,
        },
      };
    case 'preguicoso':
      return {
        speeds: { walk: 1.4, run: 3.4, sprint: 4.8 },
        probabilities: {
          sleep: 0.66,
          play: 0.16,
          zoomies: 0.04,
          grumpyOnHover: 0.04,
          affectionHearts: 0.52,
        },
      };
    default:
      return {
        speeds: { walk: 2.3, run: 5.2, sprint: 6.8 },
        probabilities: {
          sleep: 0.2,
          play: 0.42,
          zoomies: 0.16,
          grumpyOnHover: 0.02,
          affectionHearts: 0.92,
        },
      };
  }
}

export function escapeBatchText(text: string): string {
  return String(text || '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\^/g, '^^')
    .replace(/%/g, '%%')
    .replace(/([&|<>!])/g, '^$1')
    .trim();
}

export function buildPetSlug(name: string, maxLen = 36): string {
  return (
    String(name || 'PixelPet')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/&/g, '-e-')
      .replace(/[^a-zA-Z0-9_-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^[-_]+|[-_]+$/g, '')
      .slice(0, maxLen) || 'PixelPet'
  );
}

export function toWindowsCrlf(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n/g, '\r\n');
}

export function encodeUtf8BomCrlf(text: string): Buffer {
  return Buffer.from('\uFEFF' + toWindowsCrlf(text), 'utf8');
}

export function buildPetRuntimeConfig(order: BackendOrderInput): WindowsPetRuntimeConfig {
  const resolvedPets = resolveBackendOrderPetsForDuo(order.packageType, order.pets);
  const rawAddons = order.selected_addons ?? order.selectedAddons ?? order.toys ?? [];
  const unlocks = resolveAddonUnlockFlags(rawAddons);
  const expandedToys: string[] = ['ball'];
  if (unlocks.mouse) expandedToys.push('mouse');
  if (unlocks.butterfly) expandedToys.push('butterfly');
  if (unlocks.autoHunt) expandedToys.push('bundle');

  const hasHdSprites =
    Array.isArray(order.generatedSprites?.pet1) && order.generatedSprites.pet1.length > 0;
  const frameW = hasHdSprites ? order.generatedSprites!.pet1![0].width || 268 : 128;
  const frameH = hasHdSprites ? order.generatedSprites!.pet1![0].height || 198 : 96;

  return {
    version: '9.4-HD-Native-60FPS-UniversalSpecies',
    orderNumber: order.orderNumber || 'ORDER',
    packageType: order.packageType === 'duo' ? 'duo' : 'individual',
    duoMode: order.packageType === 'duo' && resolvedPets.length > 1,
    fps: 60,
    canvasSize: { width: frameW, height: frameH },
    pets: resolvedPets.map((pet, idx) => {
      const rawPersonality = pet.personality || 'carinhoso';
      const normalizedPersonality = normalizeWindowsPersonality(rawPersonality);
      const petVisualTraits =
        idx === 0
          ? pet.visualTraits || order.visualTraits || []
          : pet.visualTraits || order.secondaryVisualTraits || [];
      const petCustomActions = sanitizeCustomActions(
        idx === 0
          ? pet.customActions || order.customActions || []
          : pet.customActions || order.secondaryCustomActions || []
      );
      const petSpeciesProfile = sanitizeSpeciesProfile(
        idx === 0
          ? pet.speciesProfile || order.speciesProfile
          : pet.speciesProfile || order.secondarySpeciesProfile,
        pet.animalType || 'gato',
        pet.customAnimalLabel,
        pet.size
      );
      return {
        name: pet.name || 'PixelPet',
        animalType: pet.customAnimalLabel?.trim() || pet.animalType,
        speciesKey: pet.animalType || 'gato',
        speciesScale: petSpeciesProfile.speciesScale ?? 1.0,
        speciesProfile: petSpeciesProfile,
        personality: normalizedPersonality,
        rawPersonality,
        accessories: Array.isArray(pet.accessories) ? pet.accessories : [],
        customDescription: pet.customDescription || '',
        visualTraits: petVisualTraits,
        customActions: petCustomActions,
        ...getBehaviorParams(normalizedPersonality),
      };
    }),
    activeToys: expandedToys,
    spriteFolders: {
      base: 'sprites/pet1',
      ...(order.packageType === 'duo' ? { secondary: 'sprites/pet2' } : {}),
      toys: 'sprites/toys',
    },
  };
}

function escapeCSharpString(value: string): string {
  return String(value || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .trim();
}

function buildCustomActionInitCSharp(order?: BackendOrderInput): string {
  const pet1Actions = sanitizeCustomActions(
    order?.pets?.[0]?.customActions ?? order?.customActions ?? []
  );
  const pet2Actions = sanitizeCustomActions(
    order?.pets?.[1]?.customActions ?? order?.secondaryCustomActions ?? []
  );

  const emitList = (actions: CustomActionDef[]): string => {
    if (actions.length === 0) return '            // Sem truques exclusivos configurados';
    return actions
      .map((a, idx) => {
        const safeId = a.id || `custom${idx + 1}`;
        const f1 = `${safeId}_1`;
        const f2 = `${safeId}_2`;
        return `            list.Add(new CustomActionDef("${escapeCSharpString(safeId)}", "${escapeCSharpString(a.label)}", "${escapeCSharpString(f1)}", "${escapeCSharpString(f2)}", "${escapeCSharpString(a.motionType)}", "${escapeCSharpString(a.reactionText)}", ${a.triggerOnPet ? 'true' : 'false'}));`;
      })
      .join('\n');
  };

  return `        internal static List<CustomActionDef> GetForPet(int petIndex) {
            List<CustomActionDef> list = new List<CustomActionDef>();
            if (petIndex == 0) {
${emitList(pet1Actions)}
            } else if (petIndex == 1) {
${emitList(pet2Actions)}
            }
            return list;
        }`;
}

function formatCSharpFloat(n: number): string {
  const clamped = Math.max(0.35, Math.min(1.35, Number.isFinite(n) ? n : 1.0));
  return `${clamped.toFixed(2)}f`;
}

function buildSpeciesProfileInitCSharp(order?: BackendOrderInput): string {
  const p1 = order?.pets?.[0];
  const p2 = order?.pets?.[1];
  const sp1 = sanitizeSpeciesProfile(
    p1?.speciesProfile ?? order?.speciesProfile,
    p1?.animalType || 'gato',
    p1?.customAnimalLabel,
    p1?.size
  );
  const sp2 = sanitizeSpeciesProfile(
    p2?.speciesProfile ?? order?.secondarySpeciesProfile,
    p2?.animalType || 'gato',
    p2?.customAnimalLabel,
    p2?.size
  );

  const emitProfile = (sp: SpeciesProfile): string =>
    `new SpeciesProfileDef("${escapeCSharpString(sp.speciesLabel)}", "${escapeCSharpString(sp.locomotionType)}", ${formatCSharpFloat(sp.speedMultiplier)}, ${sp.canJumpHigh ? 'true' : 'false'}, "${escapeCSharpString(sp.toyStyle)}", "${escapeCSharpString(sp.toyLabelPt)}", "${escapeCSharpString(sp.moveParticle)}", "${escapeCSharpString(sp.sounds.happy)}", "${escapeCSharpString(sp.sounds.angry)}", "${escapeCSharpString(sp.sounds.tap)}", "${escapeCSharpString(sp.sounds.action)}", ${formatCSharpFloat(sp.speciesScale ?? 1.0)})`;

  return `        internal static SpeciesProfileDef GetForPet(int petIndex) {
            if (petIndex == 1) {
                return ${emitProfile(sp2)};
            }
            return ${emitProfile(sp1)};
        }`;
}

/**
 * Generates the complete native Windows PowerShell 5.1 + C# 5.0 desktop pet engine (60 FPS smooth dt + pre-scaled sprite cache + universal species physics + custom client tricks).
 * STRICT C# 5.0 COMPLIANCE:
 * - Zero "?." or "?[" operators
 * - Zero string interpolation $"..."
 * - Zero "out var", "nameof()", "??=", pattern matching, or "=>" expression bodies/lambdas
 * - Uses explicit null checks, string.Format(...), { return ...; }, and anonymous delegate(...) blocks
 */
export function buildWindowsEnginePs1(order?: BackendOrderInput): string {
  const customActionsInitCode = buildCustomActionInitCSharp(order);
  const speciesProfileInitCode = buildSpeciesProfileInitCSharp(order);
  const addonUnlocks = resolveAddonUnlockFlags(
    order?.selected_addons ?? order?.selectedAddons ?? order?.toys
  );
  const unlockMouseLit = addonUnlocks.mouse ? 'true' : 'false';
  const unlockButterflyLit = addonUnlocks.butterfly ? 'true' : 'false';
  const unlockAutoHuntLit = addonUnlocks.autoHunt ? 'true' : 'false';
  const ps1 = `<#
  PixelBicho / PixelPet Studio — Motor Windows Nativo v9.4 (.NET Framework + C# 5.0)
  60 FPS fluido com Stopwatch deltaTime, física universal por espécie, cache de sprites pré-escalados, sono suave e truques exclusivos.
  Compatível com Windows PowerShell 5.1 nativo (sem Node.js, Electron ou Python).
#>
$ErrorActionPreference = "Stop"

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Web.Extensions

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$configPath = Join-Path $scriptDir "pet-config.json"
if (-not (Test-Path $configPath)) {
    [System.Windows.Forms.MessageBox]::Show("Arquivo pet-config.json não encontrado na pasta do pet.", "PixelBicho")
    exit 1
}

$csharpCode = @'
using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace PixelBichoEngine {

    internal static class NativeMethods {
        internal static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);
        internal const uint SWP_NOSIZE = 0x0001;
        internal const uint SWP_NOMOVE = 0x0002;
        internal const uint SWP_NOACTIVATE = 0x0010;
        internal const int WS_EX_LAYERED = 0x80000;
        internal const int WS_EX_TOOLWINDOW = 0x80;
        internal const int WS_EX_TOPMOST = 0x8;
        internal const int ULW_ALPHA = 2;

        [StructLayout(LayoutKind.Sequential, Pack = 1)]
        internal struct BLENDFUNCTION {
            internal byte BlendOp;
            internal byte BlendFlags;
            internal byte SourceConstantAlpha;
            internal byte AlphaFormat;
        }

        [DllImport("user32.dll")]
        internal static extern bool SetProcessDPIAware();

        [DllImport("user32.dll", ExactSpelling = true, SetLastError = true)]
        internal static extern bool UpdateLayeredWindow(
            IntPtr hwnd,
            IntPtr hdcDst,
            ref Point pptDst,
            ref Size psize,
            IntPtr hdcSrc,
            ref Point pptSrc,
            int crKey,
            ref BLENDFUNCTION pblend,
            int dwFlags
        );

        [DllImport("user32.dll", SetLastError = true)]
        internal static extern bool SetWindowPos(
            IntPtr hWnd,
            IntPtr hWndInsertAfter,
            int X,
            int Y,
            int cx,
            int cy,
            uint uFlags
        );

        [DllImport("gdi32.dll", ExactSpelling = true, SetLastError = true)]
        internal static extern IntPtr CreateCompatibleDC(IntPtr hDC);

        [DllImport("user32.dll", ExactSpelling = true, SetLastError = true)]
        internal static extern IntPtr GetDC(IntPtr hWnd);

        [DllImport("user32.dll", ExactSpelling = true, SetLastError = true)]
        internal static extern int ReleaseDC(IntPtr hWnd, IntPtr hDC);

        [DllImport("gdi32.dll", ExactSpelling = true, SetLastError = true)]
        internal static extern bool DeleteDC(IntPtr hdc);

        [DllImport("gdi32.dll", ExactSpelling = true, SetLastError = true)]
        internal static extern IntPtr SelectObject(IntPtr hDC, IntPtr hObject);

        [DllImport("gdi32.dll", ExactSpelling = true, SetLastError = true)]
        internal static extern bool DeleteObject(IntPtr hObject);

        [DllImport("user32.dll", CharSet = CharSet.Auto)]
        internal static extern bool DestroyIcon(IntPtr handle);

        internal static void ApplyLayeredBitmap(IntPtr hwnd, Bitmap bitmap, int left, int top) {
            if (hwnd == IntPtr.Zero || bitmap == null) return;
            IntPtr screenDc = GetDC(IntPtr.Zero);
            IntPtr memDc = CreateCompatibleDC(screenDc);
            IntPtr hBitmap = IntPtr.Zero;
            IntPtr oldBitmap = IntPtr.Zero;
            try {
                hBitmap = bitmap.GetHbitmap(Color.FromArgb(0));
                oldBitmap = SelectObject(memDc, hBitmap);
                Size size = new Size(bitmap.Width, bitmap.Height);
                Point pointSource = new Point(0, 0);
                Point topPos = new Point(left, top);
                BLENDFUNCTION blend = new BLENDFUNCTION();
                blend.BlendOp = 0;
                blend.BlendFlags = 0;
                blend.SourceConstantAlpha = 255;
                blend.AlphaFormat = 1;
                UpdateLayeredWindow(hwnd, screenDc, ref topPos, ref size, memDc, ref pointSource, 0, ref blend, ULW_ALPHA);
            } finally {
                ReleaseDC(IntPtr.Zero, screenDc);
                if (hBitmap != IntPtr.Zero) {
                    SelectObject(memDc, oldBitmap);
                    DeleteObject(hBitmap);
                }
                DeleteDC(memDc);
            }
        }

        internal static void KeepTopMost(IntPtr hwnd) {
            if (hwnd == IntPtr.Zero) return;
            SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
        }
    }

    internal static class GdiCache {
        private static Font particleFont;
        private static readonly Dictionary<int, SolidBrush> Brushes = new Dictionary<int, SolidBrush>();
        private static readonly Dictionary<int, Pen> ScratchPens = new Dictionary<int, Pen>();

        internal static Font GetParticleFont() {
            if (particleFont == null) {
                particleFont = new Font("Segoe UI", 9.5f, FontStyle.Bold);
            }
            return particleFont;
        }

        internal static SolidBrush GetBrush(int alpha, int r, int g, int b) {
            int qa = (alpha < 0) ? 0 : (alpha > 255 ? 255 : ((alpha + 4) / 8) * 8);
            if (qa > 255) qa = 255;
            int key = (qa << 24) | ((r & 255) << 16) | ((g & 255) << 8) | (b & 255);
            SolidBrush cached = null;
            if (!Brushes.TryGetValue(key, out cached)) {
                cached = new SolidBrush(Color.FromArgb(qa, r, g, b));
                Brushes[key] = cached;
            }
            return cached;
        }

        internal static Pen GetScratchPen(int alpha) {
            int qa = (alpha < 0) ? 0 : (alpha > 255 ? 255 : ((alpha + 4) / 8) * 8);
            if (qa > 255) qa = 255;
            Pen cached = null;
            if (!ScratchPens.TryGetValue(qa, out cached)) {
                cached = new Pen(Color.FromArgb(qa, 255, 240, 240), 2.0f);
                ScratchPens[qa] = cached;
            }
            return cached;
        }

        internal static void DisposeAll() {
            if (particleFont != null) {
                particleFont.Dispose();
                particleFont = null;
            }
            foreach (KeyValuePair<int, SolidBrush> kv in Brushes) {
                if (kv.Value != null) kv.Value.Dispose();
            }
            Brushes.Clear();
            foreach (KeyValuePair<int, Pen> kv in ScratchPens) {
                if (kv.Value != null) kv.Value.Dispose();
            }
            ScratchPens.Clear();
        }
    }

    internal class CustomActionDef {
        internal string Id;
        internal string Label;
        internal string Frame1Key;
        internal string Frame2Key;
        internal string MotionType; // stationary, roll, hop, dart, fly_loop, float_spin, tremble
        internal string ReactionText;
        internal bool TriggerOnPet;

        internal CustomActionDef(string id, string label, string frame1Key, string frame2Key, string motionType, string reactionText, bool triggerOnPet) {
            Id = id;
            Label = label;
            Frame1Key = frame1Key;
            Frame2Key = frame2Key;
            MotionType = motionType;
            ReactionText = reactionText;
            TriggerOnPet = triggerOnPet;
        }
    }

    internal static class CustomActionRegistry {
${customActionsInitCode}
    }

    internal class SpeciesProfileDef {
        internal string SpeciesLabel;
        internal string LocomotionType; // quadruped, hopper, flyer, crawler, aquatic
        internal float SpeedMultiplier;
        internal bool CanJumpHigh;
        internal string ToyStyle; // ball_yarn, ball_tennis, seed_treat, bubble_orb, insect_toy
        internal string ToyLabelPt;
        internal string MoveParticle; // dust, bubbles, feathers_notes
        internal string SoundHappy;
        internal string SoundAngry;
        internal string SoundTap;
        internal string SoundAction;
        internal float SpeciesScale;

        internal SpeciesProfileDef(
            string speciesLabel,
            string locomotionType,
            float speedMultiplier,
            bool canJumpHigh,
            string toyStyle,
            string toyLabelPt,
            string moveParticle,
            string soundHappy,
            string soundAngry,
            string soundTap,
            string soundAction,
            float speciesScale
        ) {
            SpeciesLabel = speciesLabel;
            LocomotionType = locomotionType;
            SpeedMultiplier = speedMultiplier;
            CanJumpHigh = canJumpHigh;
            ToyStyle = toyStyle;
            ToyLabelPt = toyLabelPt;
            MoveParticle = moveParticle;
            SoundHappy = soundHappy;
            SoundAngry = soundAngry;
            SoundTap = soundTap;
            SoundAction = soundAction;
            SpeciesScale = (speciesScale >= 0.40f && speciesScale <= 1.25f)
                ? speciesScale
                : ResolveFallbackSpeciesScale(speciesLabel, locomotionType);
        }

        internal static float ResolveFallbackSpeciesScale(string speciesLabel, string speciesKey) {
            string text = ((speciesLabel ?? "") + " " + (speciesKey ?? "")).ToLowerInvariant();
            if (text.Contains("abelha") || text.Contains("joaninha") || text.Contains("borboleta") ||
                text.Contains("besouro") || text.Contains("inseto") || text.Contains("formiga") ||
                text.Contains("libelula") || text.Contains("lib\u00E9lula") || text.Contains("mariposa") ||
                text.Contains("vespa") || text.Contains("grilo") || text.Contains("bee") ||
                text.Contains("ladybug") || text.Contains("butterfly") || text.Contains("beetle") ||
                text.Contains("insect")) {
                return 0.45f;
            }
            if (text.Contains("hamster") || text.Contains("ratinho") || text.Contains("camundongo") ||
                text.Contains("periquito") || text.Contains("calopsita") || text.Contains("canario") ||
                text.Contains("can\u00E1rio") || text.Contains("peixe") || text.Contains("betta") ||
                text.Contains("sapo") || text.Contains("perereca") || text.Contains("tartaruga") ||
                text.Contains("jabuti") || text.Contains("beija-flor") || text.Contains("passarinho") ||
                text.Contains("chinchila") || text.Contains("ourico") || text.Contains("ouri\u00E7o") ||
                text.Contains("axolote") || text.Contains("gecko") || text.Contains("frog") ||
                text.Contains("fish") || text.Contains("turtle") || text.Contains("budgie") ||
                text.Contains("cockatiel")) {
                return 0.68f;
            }
            if (text.Contains("grande") || text.Contains("lobo") || text.Contains("capivara") ||
                text.Contains("cavalo") || text.Contains("dragao") || text.Contains("drag\u00E3o") ||
                text.Contains("golden") || text.Contains("husky") || text.Contains("labrador") ||
                text.Contains("pastor") || text.Contains("rottweiler") || text.Contains("urso") ||
                text.Contains("leao") || text.Contains("le\u00E3o") || text.Contains("tigre") ||
                text.Contains("wolf") || text.Contains("capybara") || text.Contains("horse") ||
                text.Contains("dragon")) {
                return 1.10f;
            }
            if (text.Contains("gato") || text.Contains("gatinho") || text.Contains("coelho") ||
                text.Contains("furao") || text.Contains("fur\u00E3o") || text.Contains("pequeno") ||
                text.Contains("cat") || text.Contains("rabbit") || text.Contains("ferret") ||
                text.Contains("raposa") || text.Contains("coruja")) {
                return 0.95f;
            }
            return 1.0f;
        }
    }

    internal static class SpeciesProfileRegistry {
${speciesProfileInitCode}
    }

    internal class PetProfileConfig {
        internal string Name;
        internal string Species;
        internal string Personality; // carinhoso, brabo, eletrico, preguicoso
        internal float WalkSpeedPxSec;
        internal float RunSpeedPxSec;
        internal float SprintSpeedPxSec;
        internal float SpeciesScale;
        internal string SpriteFolder;

        internal PetProfileConfig() {
            Name = "PixelPet";
            Species = "gato";
            Personality = "carinhoso";
            WalkSpeedPxSec = 115.0f;
            RunSpeedPxSec = 270.0f;
            SprintSpeedPxSec = 370.0f;
            SpeciesScale = 0f;
            SpriteFolder = "sprites/pet1";
        }
    }

    internal class ParticleItem {
        internal string Kind; // dust, text
        internal string Text;
        internal float X;
        internal float Y;
        internal float Vx; // px/sec
        internal float Vy; // px/sec
        internal float Size;
        internal float LifeSec;
        internal float MaxLifeSec;
        internal Color Color;
    }

    internal class ScratchOverlay {
        internal float LifeSec;
        internal float MaxLifeSec;
        internal int OffsetX;
        internal int OffsetY;
    }

    internal static class SpriteBankHelper {
        private static readonly Dictionary<string, string[]> FallbackMap = BuildFallbackMap();

        private static Dictionary<string, string[]> BuildFallbackMap() {
            Dictionary<string, string[]> map = new Dictionary<string, string[]>(StringComparer.OrdinalIgnoreCase);
            map["idle2"] = new string[] { "idle1", "idle3", "sit_front" };
            map["idle3"] = new string[] { "idle1", "idle2", "sit_front" };
            map["sit_front"] = new string[] { "idle1", "happy1", "idle3" };
            map["walk1"] = new string[] { "walk2", "run1", "idle1" };
            map["walk2"] = new string[] { "walk1", "walk3", "idle1" };
            map["walk3"] = new string[] { "walk1", "walk2", "idle1" };
            map["walk4"] = new string[] { "walk2", "walk1", "idle1" };
            map["walk5"] = new string[] { "walk1", "walk3", "idle1" };
            map["walk6"] = new string[] { "walk2", "walk4", "idle1" };
            map["walk7"] = new string[] { "walk3", "walk1", "idle1" };
            map["walk8"] = new string[] { "walk4", "walk2", "idle1" };
            map["run1"] = new string[] { "walk1", "sprint", "idle1" };
            map["run2"] = new string[] { "run1", "walk2", "idle1" };
            map["run3"] = new string[] { "run1", "walk3", "idle1" };
            map["run4"] = new string[] { "run2", "walk4", "idle1" };
            map["run5"] = new string[] { "run1", "run3", "walk1", "idle1" };
            map["run6"] = new string[] { "run2", "run4", "walk2", "idle1" };
            map["run7"] = new string[] { "run3", "run1", "walk3", "idle1" };
            map["run8"] = new string[] { "run4", "run2", "walk4", "idle1" };
            map["sprint"] = new string[] { "run1", "run3", "walk1", "idle1" };
            map["crouch"] = new string[] { "stalk", "stretch1", "idle1" };
            map["stalk"] = new string[] { "crouch", "walk1", "idle1" };
            map["jump"] = new string[] { "spin_jump", "fall1", "happy2", "idle1" };
            map["spin_jump"] = new string[] { "flip", "jump", "happy2", "idle1" };
            map["flip"] = new string[] { "spin_jump", "jump", "fall1", "idle1" };
            map["grab"] = new string[] { "fall1", "jump", "idle1" };
            map["fall1"] = new string[] { "fall2", "grab", "jump", "idle1" };
            map["fall2"] = new string[] { "fall1", "grab", "jump", "idle1" };
            // Regra estrita do cochilo: sleep2 e deep_sleep mapeiam SEMPRE para sleep1 (nunca para idle ou walk)
            map["sleep2"] = new string[] { "sleep1" };
            map["sleep1"] = new string[] { "sleep2", "crouch" };
            map["deep_sleep"] = new string[] { "sleep2", "sleep1" };
            map["yawn"] = new string[] { "stretch2", "stretch1", "idle2", "idle1" };
            map["loaf"] = new string[] { "idle2", "idle1", "sleep1" };
            map["drowsy_sit"] = new string[] { "idle2", "loaf", "idle1" };
            map["stretch1"] = new string[] { "stretch2", "crouch", "idle1" };
            map["stretch2"] = new string[] { "stretch1", "happy2", "idle1" };
            map["happy1"] = new string[] { "happy2", "happy3", "sit_front", "idle1" };
            map["happy2"] = new string[] { "happy1", "happy3", "jump", "idle1" };
            map["happy3"] = new string[] { "happy1", "happy2", "idle1" };
            map["purr_rub"] = new string[] { "happy3", "happy1", "idle2", "idle1" };
            map["knead1"] = new string[] { "knead2", "happy1", "idle1" };
            map["knead2"] = new string[] { "knead1", "happy2", "idle1" };
            map["beg_hug"] = new string[] { "happy2", "happy1", "sit_front", "idle1" };
            map["hiss"] = new string[] { "scratch_prep", "stretch2", "crouch", "idle1" };
            map["bite"] = new string[] { "hiss", "scratch", "jump", "idle1" };
            map["scratch_prep"] = new string[] { "scratch", "hiss", "happy2", "idle1" };
            map["scratch"] = new string[] { "scratch_prep", "bite", "hiss", "happy2", "idle1" };
            map["tap1"] = new string[] { "screen_tap1", "tap2", "sit_front", "happy1", "idle1" };
            map["tap2"] = new string[] { "screen_tap2", "tap1", "sit_front", "happy2", "idle1" };
            map["tap3"] = new string[] { "tap1", "screen_tap1", "happy1", "idle1" };
            map["tap4"] = new string[] { "tap2", "screen_tap2", "happy2", "idle1" };
            map["screen_tap1"] = new string[] { "tap1", "screen_tap2", "sit_front", "happy1", "idle1" };
            map["screen_tap2"] = new string[] { "tap2", "screen_tap1", "sit_front", "happy2", "idle1" };
            map["groom"] = new string[] { "happy3", "sit_front", "idle2", "idle1" };
            map["curious"] = new string[] { "sit_front", "idle3", "idle1" };
            map["custom1_1"] = new string[] { "custom1_2", "happy1", "idle1" };
            map["custom1_2"] = new string[] { "custom1_1", "happy2", "idle1" };
            map["custom2_1"] = new string[] { "custom2_2", "happy1", "idle1" };
            map["custom2_2"] = new string[] { "custom2_1", "happy2", "idle1" };
            map["custom3_1"] = new string[] { "custom3_2", "happy1", "idle1" };
            map["custom3_2"] = new string[] { "custom3_1", "happy2", "idle1" };
            return map;
        }

        internal static Dictionary<string, Bitmap> LoadFolder(string folderPath) {
            Dictionary<string, Bitmap> dict = new Dictionary<string, Bitmap>(StringComparer.OrdinalIgnoreCase);
            if (!string.IsNullOrEmpty(folderPath) && Directory.Exists(folderPath)) {
                string[] files = Directory.GetFiles(folderPath, "*.png");
                for (int i = 0; i < files.Length; i++) {
                    try {
                        string key = Path.GetFileNameWithoutExtension(files[i]);
                        using (Bitmap raw = new Bitmap(files[i])) {
                            Bitmap pargb = new Bitmap(raw.Width, raw.Height, PixelFormat.Format32bppPArgb);
                            using (Graphics g = Graphics.FromImage(pargb)) {
                                g.Clear(Color.Transparent);
                                g.InterpolationMode = InterpolationMode.NearestNeighbor;
                                g.PixelOffsetMode = PixelOffsetMode.Half;
                                g.DrawImage(raw, 0, 0, raw.Width, raw.Height);
                            }
                            dict[key] = pargb;
                        }
                    } catch {
                        // Ignora imagem corrompida individualmente sem travar o motor
                    }
                }
            }
            if (dict.Count == 0) {
                dict["idle1"] = CreateFallbackPetBitmap();
            }
            return dict;
        }

        internal static Bitmap CreatePrescaledBitmap(Bitmap src, int targetW, int targetH, bool flipHorizontal) {
            Bitmap dst = new Bitmap(targetW, targetH, PixelFormat.Format32bppPArgb);
            using (Graphics g = Graphics.FromImage(dst)) {
                g.Clear(Color.Transparent);
                bool isHdSprite = (src != null && (src.Width >= 160 || src.Height >= 160));
                if (isHdSprite) {
                    g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                    g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                    g.SmoothingMode = SmoothingMode.HighQuality;
                } else {
                    g.InterpolationMode = InterpolationMode.NearestNeighbor;
                    g.PixelOffsetMode = PixelOffsetMode.Half;
                }
                if (flipHorizontal) {
                    g.TranslateTransform(targetW, 0);
                    g.ScaleTransform(-1, 1);
                }
                g.DrawImage(src, 0, 0, targetW, targetH);
            }
            return dst;
        }

        internal static string ResolveKey(Dictionary<string, Bitmap> bank, string desiredKey) {
            if (bank == null || bank.Count == 0) return "idle1";
            if (!string.IsNullOrEmpty(desiredKey) && bank.ContainsKey(desiredKey)) {
                return desiredKey;
            }
            string[] chain = null;
            if (!string.IsNullOrEmpty(desiredKey) && FallbackMap.TryGetValue(desiredKey, out chain)) {
                for (int i = 0; i < chain.Length; i++) {
                    if (bank.ContainsKey(chain[i])) {
                        return chain[i];
                    }
                }
            }
            if (bank.ContainsKey("idle1")) return "idle1";
            foreach (KeyValuePair<string, Bitmap> kv in bank) {
                return kv.Key;
            }
            return "idle1";
        }

        internal static Bitmap Resolve(Dictionary<string, Bitmap> bank, string desiredKey) {
            if (bank == null || bank.Count == 0) {
                return CreateFallbackPetBitmap();
            }
            string resolved = ResolveKey(bank, desiredKey);
            Bitmap found = null;
            if (bank.TryGetValue(resolved, out found)) return found;
            foreach (KeyValuePair<string, Bitmap> kv in bank) {
                return kv.Value;
            }
            return CreateFallbackPetBitmap();
        }

        internal static float MeasureOpaqueAspectRatio(Bitmap bmp) {
            if (bmp == null || bmp.Width <= 0 || bmp.Height <= 0) return 1.0f;
            int w = bmp.Width;
            int h = bmp.Height;
            int minX = w;
            int minY = h;
            int maxX = -1;
            int maxY = -1;
            BitmapData bd = null;
            try {
                bd = bmp.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadOnly, PixelFormat.Format32bppPArgb);
                int stride = bd.Stride;
                int byteCount = Math.Abs(stride) * h;
                byte[] bytes = new byte[byteCount];
                Marshal.Copy(bd.Scan0, bytes, 0, byteCount);
                for (int y = 0; y < h; y++) {
                    int rowOff = y * stride;
                    for (int x = 0; x < w; x++) {
                        byte alpha = bytes[rowOff + x * 4 + 3];
                        if (alpha > 20) {
                            if (x < minX) minX = x;
                            if (y < minY) minY = y;
                            if (x > maxX) maxX = x;
                            if (y > maxY) maxY = y;
                        }
                    }
                }
            } catch {
                return (float)w / (float)h;
            } finally {
                if (bd != null) {
                    bmp.UnlockBits(bd);
                }
            }
            if (maxX < minX || maxY < minY) {
                return (float)w / (float)h;
            }
            int opaqueW = maxX - minX + 1;
            int opaqueH = maxY - minY + 1;
            if (opaqueH <= 0) return 1.0f;
            return (float)opaqueW / (float)opaqueH;
        }

        internal static Bitmap CreateFallbackPetBitmap() {
            Bitmap bmp = new Bitmap(128, 128, PixelFormat.Format32bppPArgb);
            using (Graphics g = Graphics.FromImage(bmp)) {
                g.Clear(Color.Transparent);
                using (SolidBrush outline = new SolidBrush(Color.FromArgb(255, 30, 27, 24)))
                using (SolidBrush fur = new SolidBrush(Color.FromArgb(255, 224, 138, 60)))
                using (SolidBrush eye = new SolidBrush(Color.FromArgb(255, 255, 255, 255))) {
                    g.FillRectangle(outline, 32, 48, 64, 56);
                    g.FillRectangle(fur, 36, 52, 56, 48);
                    g.FillRectangle(outline, 36, 32, 16, 20);
                    g.FillRectangle(outline, 76, 32, 16, 20);
                    g.FillRectangle(fur, 40, 36, 8, 16);
                    g.FillRectangle(fur, 80, 36, 8, 16);
                    g.FillRectangle(outline, 48, 64, 8, 10);
                    g.FillRectangle(outline, 72, 64, 8, 10);
                    g.FillRectangle(eye, 50, 66, 3, 3);
                    g.FillRectangle(eye, 74, 66, 3, 3);
                }
            }
            return bmp;
        }
    }

    internal static class ToyArtFactory {
        internal static Bitmap CreateBallBitmap(string toyStyle, float angleDeg, int size) {
            Bitmap bmp = new Bitmap(size, size, PixelFormat.Format32bppPArgb);
            using (Graphics g = Graphics.FromImage(bmp)) {
                g.Clear(Color.Transparent);
                g.InterpolationMode = InterpolationMode.NearestNeighbor;
                g.PixelOffsetMode = PixelOffsetMode.Half;
                g.SmoothingMode = SmoothingMode.None;

                string style = string.IsNullOrEmpty(toyStyle) ? "ball_yarn" : toyStyle.ToLowerInvariant();
                if (style != "bubble_orb") {
                    g.TranslateTransform(size / 2.0f, size / 2.0f);
                    g.RotateTransform(angleDeg);
                    g.TranslateTransform(-size / 2.0f, -size / 2.0f);
                }

                Color dark = Color.FromArgb(255, 28, 24, 24);
                int pad = 4;
                int d = size - pad * 2;

                if (style == "bubble_orb") {
                    using (SolidBrush outer = new SolidBrush(Color.FromArgb(145, 56, 189, 248)))
                    using (SolidBrush inner = new SolidBrush(Color.FromArgb(95, 186, 230, 253)))
                    using (SolidBrush sheen = new SolidBrush(Color.FromArgb(220, 255, 255, 255)))
                    using (Pen rim = new Pen(Color.FromArgb(220, 125, 211, 252), 2.0f)) {
                        g.FillEllipse(outer, pad, pad, d, d);
                        g.FillEllipse(inner, pad + 4, pad + 4, d - 8, d - 8);
                        g.DrawEllipse(rim, pad + 1, pad + 1, d - 2, d - 2);
                        g.FillEllipse(sheen, pad + 8, pad + 7, 9, 6);
                        g.FillEllipse(sheen, pad + 18, pad + 13, 4, 4);
                    }
                } else if (style == "seed_treat") {
                    using (SolidBrush bDark = new SolidBrush(dark))
                    using (SolidBrush bGold = new SolidBrush(Color.FromArgb(255, 245, 184, 65)))
                    using (SolidBrush bWarm = new SolidBrush(Color.FromArgb(255, 180, 114, 34)))
                    using (SolidBrush bHighlight = new SolidBrush(Color.FromArgb(255, 254, 243, 199))) {
                        g.FillEllipse(bDark, pad + 2, pad + 4, d - 4, d - 8);
                        g.FillEllipse(bGold, pad + 4, pad + 6, d - 8, d - 12);
                        g.FillPie(bWarm, pad + 4, pad + 6, d - 8, d - 12, 20, 145);
                        g.FillRectangle(bHighlight, pad + 10, pad + 11, 10, 4);
                        g.FillRectangle(bWarm, pad + 11, pad + 17, 14, 3);
                    }
                } else if (style == "insect_toy") {
                    using (SolidBrush bDark = new SolidBrush(dark))
                    using (SolidBrush bShell = new SolidBrush(Color.FromArgb(255, 74, 222, 128)))
                    using (SolidBrush bShade = new SolidBrush(Color.FromArgb(255, 22, 163, 74)))
                    using (SolidBrush bSpot = new SolidBrush(Color.FromArgb(255, 250, 204, 21))) {
                        g.FillRectangle(bDark, pad + 4, pad + 10, 6, 3);
                        g.FillRectangle(bDark, pad + d - 10, pad + 10, 6, 3);
                        g.FillRectangle(bDark, pad + 4, pad + d - 13, 6, 3);
                        g.FillRectangle(bDark, pad + d - 10, pad + d - 13, 6, 3);
                        g.FillEllipse(bDark, pad + 5, pad + 5, d - 10, d - 10);
                        g.FillEllipse(bShell, pad + 7, pad + 7, d - 14, d - 14);
                        g.FillPie(bShade, pad + 7, pad + 7, d - 14, d - 14, 25, 140);
                        g.FillRectangle(bDark, (size / 2) - 1, pad + 7, 2, d - 14);
                        g.FillRectangle(bSpot, pad + 11, pad + 12, 4, 4);
                        g.FillRectangle(bSpot, pad + d - 15, pad + 12, 4, 4);
                    }
                } else {
                    bool isTennis = (style == "ball_tennis" || style == "cachorro");
                    Color mainColor = isTennis ? Color.FromArgb(255, 198, 232, 42) : Color.FromArgb(255, 226, 74, 118);
                    Color shadeColor = isTennis ? Color.FromArgb(255, 148, 186, 24) : Color.FromArgb(255, 168, 36, 78);
                    Color stripeColor = isTennis ? Color.FromArgb(255, 250, 252, 244) : Color.FromArgb(255, 252, 174, 198);

                    using (SolidBrush bDark = new SolidBrush(dark))
                    using (SolidBrush bMain = new SolidBrush(mainColor))
                    using (SolidBrush bShade = new SolidBrush(shadeColor))
                    using (Pen pStripe = new Pen(stripeColor, 3.0f)) {
                        g.FillEllipse(bDark, pad - 2, pad - 2, d + 4, d + 4);
                        g.FillEllipse(bMain, pad, pad, d, d);
                        g.FillPie(bShade, pad, pad, d, d, 30, 140);
                        if (isTennis) {
                            g.DrawArc(pStripe, pad - 6, pad + 4, d - 6, d - 8, -60, 120);
                            g.DrawArc(pStripe, pad + 12, pad + 4, d - 6, d - 8, 120, 120);
                        } else {
                            g.DrawLine(pStripe, pad + 5, pad + 8, pad + d - 6, pad + d - 10);
                            g.DrawLine(pStripe, pad + 8, pad + d - 8, pad + d - 5, pad + 10);
                            g.DrawLine(pStripe, pad + 4, size / 2, pad + d - 4, size / 2 - 4);
                        }
                    }
                }
            }
            return bmp;
        }

        internal static Bitmap CreateGroundPreyBitmap(bool facingLeft, int frame, int w, int h) {
            Bitmap bmp = new Bitmap(w, h, PixelFormat.Format32bppPArgb);
            using (Graphics g = Graphics.FromImage(bmp)) {
                g.Clear(Color.Transparent);
                g.InterpolationMode = InterpolationMode.NearestNeighbor;
                g.PixelOffsetMode = PixelOffsetMode.Half;
                if (facingLeft) {
                    g.TranslateTransform(w, 0);
                    g.ScaleTransform(-1, 1);
                }
                int bob = (frame % 2 == 0) ? 0 : -2;
                using (SolidBrush dark = new SolidBrush(Color.FromArgb(255, 32, 32, 38)))
                using (SolidBrush body = new SolidBrush(Color.FromArgb(255, 168, 174, 188)))
                using (SolidBrush light = new SolidBrush(Color.FromArgb(255, 214, 218, 228)))
                using (SolidBrush pink = new SolidBrush(Color.FromArgb(255, 240, 132, 164)))
                using (SolidBrush key = new SolidBrush(Color.FromArgb(255, 244, 198, 64))) {
                    g.FillRectangle(pink, 4, 22 + bob, 14, 4);
                    g.FillRectangle(pink, 2, 18 + bob, 6, 4);
                    g.FillRectangle(dark, 22, 6 + bob, 10, 10);
                    g.FillRectangle(key, 24, 8 + bob, 6, 6);
                    g.FillRectangle(dark, 14, 14 + bob, 32, 20);
                    g.FillRectangle(body, 16, 16 + bob, 28, 16);
                    g.FillRectangle(light, 20, 18 + bob, 16, 6);
                    g.FillRectangle(dark, 32, 8 + bob, 10, 10);
                    g.FillRectangle(pink, 34, 10 + bob, 6, 6);
                    g.FillRectangle(pink, 46, 22 + bob, 4, 4);
                    g.FillRectangle(dark, 40, 20 + bob, 4, 4);
                    int legShift = (frame % 2 == 0) ? 0 : 3;
                    g.FillRectangle(dark, 18 + legShift, 34, 6, 4);
                    g.FillRectangle(dark, 34 - legShift, 34, 6, 4);
                }
            }
            return bmp;
        }

        internal static Bitmap CreateButterflyBitmap(bool facingLeft, int frame, int w, int h) {
            Bitmap bmp = new Bitmap(w, h, PixelFormat.Format32bppPArgb);
            using (Graphics g = Graphics.FromImage(bmp)) {
                g.Clear(Color.Transparent);
                g.InterpolationMode = InterpolationMode.NearestNeighbor;
                g.PixelOffsetMode = PixelOffsetMode.Half;
                if (facingLeft) {
                    g.TranslateTransform(w, 0);
                    g.ScaleTransform(-1, 1);
                }
                int wingLift = (frame % 2 == 0) ? 0 : 8;
                using (SolidBrush dark = new SolidBrush(Color.FromArgb(255, 36, 26, 42)))
                using (SolidBrush wingTop = new SolidBrush(Color.FromArgb(255, 255, 168, 42)))
                using (SolidBrush wingBot = new SolidBrush(Color.FromArgb(255, 246, 108, 152)))
                using (SolidBrush spot = new SolidBrush(Color.FromArgb(255, 255, 248, 220))) {
                    g.FillRectangle(dark, 8, 8 + wingLift, 18, 16 - (wingLift / 2));
                    g.FillRectangle(wingTop, 10, 10 + wingLift, 14, 12 - (wingLift / 2));
                    g.FillRectangle(spot, 14, 12 + wingLift, 4, 4);

                    g.FillRectangle(dark, 24, 6 + wingLift, 20, 18 - (wingLift / 2));
                    g.FillRectangle(wingBot, 26, 8 + wingLift, 16, 14 - (wingLift / 2));
                    g.FillRectangle(spot, 32, 12 + wingLift, 4, 4);

                    g.FillRectangle(dark, 20, 16, 12, 6);
                    g.FillRectangle(dark, 30, 10, 4, 6);
                    g.FillRectangle(dark, 34, 8, 4, 4);
                }
            }
            return bmp;
        }
    }

    internal class BallForm : Form {
        private PixelBichoController controller;
        internal float X;
        internal float Y;
        internal float Vx; // px/sec
        internal float Vy; // px/sec
        internal float Angle;
        internal bool Dragging;
        private Point dragOffset;
        private Point lastMouse;
        private int ballSize = 44;
        private string toyStyle = "ball_yarn";
        private float bubblePhase = 0f;
        private Bitmap[] angleCache;
        private int lastRenderedX = -99999;
        private int lastRenderedY = -99999;
        private int lastAngleBucket = -1;

        protected override CreateParams CreateParams {
            get {
                CreateParams cp = base.CreateParams;
                cp.ExStyle |= NativeMethods.WS_EX_LAYERED | NativeMethods.WS_EX_TOOLWINDOW | NativeMethods.WS_EX_TOPMOST;
                return cp;
            }
        }

        protected override bool ShowWithoutActivation {
            get { return true; }
        }

        internal BallForm(PixelBichoController ctrl, string styleKey) {
            controller = ctrl;
            toyStyle = string.IsNullOrEmpty(styleKey) ? "ball_yarn" : styleKey.ToLowerInvariant();
            this.FormBorderStyle = FormBorderStyle.None;
            this.ShowInTaskbar = false;
            this.TopMost = true;
            this.Size = new Size(ballSize, ballSize);
            this.ContextMenuStrip = ctrl.SharedMenu;

            // Pré-gera 24 ângulos rotacionados em cache (zero alocação de Bitmap por frame!)
            angleCache = new Bitmap[24];
            for (int i = 0; i < 24; i++) {
                angleCache[i] = ToyArtFactory.CreateBallBitmap(toyStyle, i * 15.0f, ballSize);
            }

            this.MouseDown += delegate(object s, MouseEventArgs e) {
                if (e.Button == MouseButtons.Left) {
                    Dragging = true;
                    dragOffset = new Point(e.X, e.Y);
                    lastMouse = Cursor.Position;
                    Vx = 0;
                    Vy = 0;
                    controller.RegisterUserInteraction();
                }
            };
            this.MouseMove += delegate(object s, MouseEventArgs e) {
                if (Dragging) {
                    Point cur = Cursor.Position;
                    Vx = (cur.X - lastMouse.X) * 38.0f;
                    Vy = (cur.Y - lastMouse.Y) * 38.0f;
                    lastMouse = cur;
                    X = cur.X - dragOffset.X;
                    Y = cur.Y - dragOffset.Y;
                }
            };
            this.MouseUp += delegate(object s, MouseEventArgs e) {
                if (Dragging) {
                    Dragging = false;
                    if (Vx > 1100.0f) Vx = 1100.0f;
                    if (Vx < -1100.0f) Vx = -1100.0f;
                    if (Vy > 900.0f) Vy = 900.0f;
                    if (Vy < -1000.0f) Vy = -1000.0f;
                    controller.RegisterUserInteraction();
                    controller.OnBallThrown();
                }
            };
        }

        internal int BallSize {
            get { return ballSize; }
        }

        internal void Toss(float startX, float startY, float vxPxSec, float vyPxSec) {
            X = startX;
            Y = startY;
            Vx = (toyStyle == "bubble_orb") ? (vxPxSec * 0.45f) : vxPxSec;
            Vy = (toyStyle == "bubble_orb") ? (vyPxSec * 0.35f) : vyPxSec;
            lastRenderedX = -99999;
            if (!this.Visible) {
                this.Show();
            }
            RenderFrame(true);
        }

        internal void HideToy() {
            Dragging = false;
            Vx = 0f;
            Vy = 0f;
            lastRenderedX = -99999;
            if (this.Visible) {
                this.Hide();
            }
        }

        internal void KickByPet(float petCenterX, bool isGrumpy) {
            Rectangle wa = Screen.PrimaryScreen.WorkingArea;
            float ballCenterX = X + (ballSize / 2.0f);
            float screenCenterX = wa.Left + (wa.Width / 2.0f);
            float basePower = isGrumpy ? 760.0f : 560.0f;
            float kickDir = (ballCenterX >= petCenterX) ? 1.0f : -1.0f;

            // Anti-travamento nos cantos: se estiver a < 90px das bordas, aplica impulso obrigatório para o centro
            if (ballCenterX < wa.Left + 90) {
                kickDir = 1.0f;
                basePower = Math.Max(basePower, 650.0f);
            } else if (ballCenterX > wa.Right - 90) {
                kickDir = -1.0f;
                basePower = Math.Max(basePower, 650.0f);
            } else if (Math.Abs(ballCenterX - screenCenterX) > (wa.Width * 0.42f)) {
                kickDir = (screenCenterX > ballCenterX) ? 1.0f : -1.0f;
            }

            if (toyStyle == "bubble_orb") {
                Vx = kickDir * (basePower * 0.42f);
                Vy = isGrumpy ? -260.0f : -190.0f;
            } else {
                Vx = kickDir * basePower;
                Vy = isGrumpy ? -670.0f : -520.0f;
            }
        }

        internal void StepPhysics(float dt) {
            if (!this.Visible) return;
            Rectangle wa = Screen.PrimaryScreen.WorkingArea;
            float floorY = wa.Bottom - ballSize;

            if (!Dragging) {
                if (toyStyle == "bubble_orb") {
                    bubblePhase += dt * 2.6f;
                    Vy += 120.0f * dt;
                    Vy *= (float)Math.Pow(0.65, dt);
                    Vx *= (float)Math.Pow(0.72, dt);
                    X += (Vx + (float)Math.Sin(bubblePhase) * 24.0f) * dt;
                    Y += (Vy + (float)Math.Cos(bubblePhase * 0.8f) * 18.0f) * dt;

                    float maxBubbleY = wa.Bottom - ballSize - 36.0f;
                    if (Y >= maxBubbleY) {
                        Y = maxBubbleY;
                        Vy = -Math.Abs(Vy) * 0.65f - 45.0f;
                    }
                    if (Y < wa.Top + 20) {
                        Y = wa.Top + 20;
                        Vy = Math.Abs(Vy) * 0.6f + 25.0f;
                    }
                    if (X < wa.Left + 12) {
                        X = wa.Left + 12;
                        Vx = Math.Abs(Vx) * 0.85f + 65.0f;
                    }
                    if (X > wa.Right - ballSize - 12) {
                        X = wa.Right - ballSize - 12;
                        Vx = -Math.Abs(Vx) * 0.85f - 65.0f;
                    }
                } else {
                    Vy += 1550.0f * dt;
                    X += Vx * dt;
                    Y += Vy * dt;

                    if (Y >= floorY) {
                        Y = floorY;
                        if (Math.Abs(Vy) > 120.0f) {
                            Vy = -Vy * 0.68f;
                        } else {
                            Vy = 0;
                        }
                        float drag = (float)Math.Pow(0.18, dt);
                        Vx *= drag;
                        if (Math.Abs(Vx) < 6.0f) Vx = 0;
                    }

                    if (X < wa.Left + 6) {
                        X = wa.Left + 6;
                        Vx = Math.Abs(Vx) * 0.84f;
                        if (Vx < 140.0f) Vx = 140.0f;
                        if (Y >= floorY - 2.0f) Vy = Math.Min(Vy, -120.0f);
                    }
                    if (X > wa.Right - ballSize - 6) {
                        X = wa.Right - ballSize - 6;
                        Vx = -Math.Abs(Vx) * 0.84f;
                        if (Vx > -140.0f) Vx = -140.0f;
                        if (Y >= floorY - 2.0f) Vy = Math.Min(Vy, -120.0f);
                    }
                    if (Y < wa.Top) {
                        Y = wa.Top;
                        Vy = Math.Abs(Vy) * 0.7f;
                    }

                    Angle = (Angle + Vx * dt * 4.5f) % 360.0f;
                    if (Angle < 0) Angle += 360.0f;
                }
            }

            RenderFrame(false);
        }

        internal void RenderFrame(bool force) {
            if (!this.Visible || !this.IsHandleCreated) return;
            int rx = (int)Math.Round(X);
            int ry = (int)Math.Round(Y);
            int bucket = ((int)Math.Round(Angle / 15.0f)) % 24;
            if (bucket < 0) bucket += 24;

            if (!force && rx == lastRenderedX && ry == lastRenderedY && bucket == lastAngleBucket) {
                return;
            }
            lastRenderedX = rx;
            lastRenderedY = ry;
            lastAngleBucket = bucket;

            NativeMethods.ApplyLayeredBitmap(this.Handle, angleCache[bucket], rx, ry);
        }

        protected override void Dispose(bool disposing) {
            if (disposing && angleCache != null) {
                for (int i = 0; i < angleCache.Length; i++) {
                    if (angleCache[i] != null) angleCache[i].Dispose();
                }
            }
            base.Dispose(disposing);
        }
    }

    internal class PreyForm : Form {
        private PixelBichoController controller;
        internal string PreyKind; // "mouse" ou "butterfly"
        internal float X;
        internal float Y;
        internal float Vx; // px/sec
        internal float Vy; // px/sec
        internal bool FacingLeft;
        private float wavePhase;
        private float horizWavePhase;
        private float butterflyBaseY;
        private float highBaseHeight = 120.0f;
        private float currentHeightAboveBar = 120.0f;
        private float swoopCycleTimer = 0f;
        private float swoopActiveTimer = 0f;
        private float swoopTargetHeight = 42.0f;
        private float swatEscapeTimer = 0f;
        private float animTimer;
        private int animFrame;
        private float panicCooldownSec;
        private int preyW = 54;
        private int preyH = 40;
        private Bitmap[] mouseRight;
        private Bitmap[] mouseLeft;
        private Bitmap[] butterflyRight;
        private Bitmap[] butterflyLeft;
        private int lastRenderedX = -99999;
        private int lastRenderedY = -99999;
        private int lastRenderedFrame = -1;
        private bool lastRenderedLeft = false;
        private string lastRenderedKind = "";
        private Random rng = new Random(Guid.NewGuid().GetHashCode());

        protected override CreateParams CreateParams {
            get {
                CreateParams cp = base.CreateParams;
                cp.ExStyle |= NativeMethods.WS_EX_LAYERED | NativeMethods.WS_EX_TOOLWINDOW | NativeMethods.WS_EX_TOPMOST;
                return cp;
            }
        }

        protected override bool ShowWithoutActivation {
            get { return true; }
        }

        internal PreyForm(PixelBichoController ctrl) {
            controller = ctrl;
            PreyKind = "mouse";
            this.FormBorderStyle = FormBorderStyle.None;
            this.ShowInTaskbar = false;
            this.TopMost = true;
            this.Size = new Size(preyW, preyH);
            this.ContextMenuStrip = ctrl.SharedMenu;

            // Pré-gera sprites da presa em cache (zero alocação por frame!)
            mouseRight = new Bitmap[] {
                ToyArtFactory.CreateGroundPreyBitmap(false, 0, preyW, preyH),
                ToyArtFactory.CreateGroundPreyBitmap(false, 1, preyW, preyH)
            };
            mouseLeft = new Bitmap[] {
                ToyArtFactory.CreateGroundPreyBitmap(true, 0, preyW, preyH),
                ToyArtFactory.CreateGroundPreyBitmap(true, 1, preyW, preyH)
            };
            butterflyRight = new Bitmap[] {
                ToyArtFactory.CreateButterflyBitmap(false, 0, preyW, preyH),
                ToyArtFactory.CreateButterflyBitmap(false, 1, preyW, preyH)
            };
            butterflyLeft = new Bitmap[] {
                ToyArtFactory.CreateButterflyBitmap(true, 0, preyW, preyH),
                ToyArtFactory.CreateButterflyBitmap(true, 1, preyW, preyH)
            };

            this.MouseClick += delegate(object s, MouseEventArgs e) {
                if (e.Button == MouseButtons.Left) {
                    controller.RegisterUserInteraction();
                    TriggerPanicBolt(true);
                }
            };
        }

        internal int PreyWidth {
            get { return preyW; }
        }

        internal int PreyHeight {
            get { return preyH; }
        }

        internal void OnSwatted(int dir) {
            float pushDir = (dir < 0) ? -1.0f : 1.0f;
            if (PreyKind == "butterfly") {
                Vx = pushDir * 310.0f;
                FacingLeft = (Vx < 0);
                swoopActiveTimer = 0f;
                swoopCycleTimer = 0f;
                highBaseHeight = 105.0f + (float)(rng.NextDouble() * 50.0f);
                swatEscapeTimer = 0.65f;
            } else {
                Vx = pushDir * 420.0f;
                Vy = -320.0f;
                FacingLeft = (Vx < 0);
                panicCooldownSec = 0.60f;
            }
        }

        internal void Spawn(string kind) {
            Rectangle wa = Screen.PrimaryScreen.WorkingArea;
            PreyKind = (string.Equals(kind, "butterfly", StringComparison.OrdinalIgnoreCase)) ? "butterfly" : "mouse";
            X = wa.Left + (wa.Width * 0.25f) + (float)(rng.NextDouble() * wa.Width * 0.5f);
            if (PreyKind == "butterfly") {
                highBaseHeight = 85.0f + (float)(rng.NextDouble() * 75.0f);
                currentHeightAboveBar = highBaseHeight;
                swoopCycleTimer = 1.6f;
                swoopActiveTimer = 0f;
                swoopTargetHeight = 40.0f;
                swatEscapeTimer = 0f;
                horizWavePhase = (float)(rng.NextDouble() * Math.PI * 2.0);
                butterflyBaseY = wa.Bottom - preyH - currentHeightAboveBar;
                Y = butterflyBaseY;
                Vx = (rng.Next(2) == 0) ? 128.0f : -128.0f;
                Vy = 0;
            } else {
                Y = wa.Bottom - preyH;
                Vx = (rng.Next(2) == 0) ? 160.0f : -160.0f;
                Vy = 0;
            }
            FacingLeft = (Vx < 0);
            panicCooldownSec = 0;
            lastRenderedX = -99999;
            if (!this.Visible) this.Show();
            RenderFrame(true);
        }

        internal void HideToy() {
            Vx = 0f;
            Vy = 0f;
            swoopActiveTimer = 0f;
            swatEscapeTimer = 0f;
            panicCooldownSec = 0f;
            lastRenderedX = -99999;
            if (this.Visible) {
                this.Hide();
            }
        }

        private void TriggerPanicBolt(bool towardCenter) {
            Rectangle wa = Screen.PrimaryScreen.WorkingArea;
            float centerX = wa.Left + (wa.Width / 2.0f);
            float dir;
            if (towardCenter) {
                dir = (centerX >= X) ? 1.0f : -1.0f;
            } else {
                dir = (Vx >= 0) ? -1.0f : 1.0f;
            }
            Vx = dir * 480.0f;
            Vy = -380.0f;
            FacingLeft = (Vx < 0);
            panicCooldownSec = 0.72f;
        }

        internal void StepPhysics(List<PetForm> pets, float dt) {
            if (!this.Visible) return;
            animTimer += dt;
            if (animTimer >= 0.09f) {
                animTimer -= 0.09f;
                animFrame = (animFrame + 1) % 2;
            }
            if (panicCooldownSec > 0) panicCooldownSec -= dt;

            Rectangle wa = Screen.PrimaryScreen.WorkingArea;

            if (PreyKind == "butterfly") {
                wavePhase += dt * 4.2f;
                horizWavePhase += dt * 1.65f;

                if (swatEscapeTimer > 0f) {
                    swatEscapeTimer -= dt;
                    float targetCruise = (Vx < 0f) ? -128.0f : 128.0f;
                    Vx += (targetCruise - Vx) * Math.Min(1.0f, dt * 3.8f);
                } else if (Math.Abs(Vx) > 145.0f) {
                    Vx *= (float)Math.Pow(0.25, dt);
                } else if (Math.Abs(Vx) < 95.0f) {
                    Vx = (FacingLeft ? -125.0f : 125.0f);
                }

                // Alterna entre voo médio-alto (85-160px) e rasantes periódicos alcançáveis (30-55px a cada ~3.5s por ~1.4s)
                if (swoopActiveTimer > 0f) {
                    swoopActiveTimer -= dt;
                    if (swoopActiveTimer <= 0f) {
                        swoopActiveTimer = 0f;
                        swoopCycleTimer = 0f;
                        highBaseHeight = 85.0f + (float)(rng.NextDouble() * 75.0f);
                    }
                } else {
                    swoopCycleTimer += dt;
                    if (swoopCycleTimer >= 3.5f) {
                        swoopCycleTimer = 0f;
                        swoopActiveTimer = 1.4f;
                        swoopTargetHeight = 30.0f + (float)(rng.NextDouble() * 25.0f);
                    }
                }

                float desiredHeight = (swoopActiveTimer > 0f) ? swoopTargetHeight : highBaseHeight;
                currentHeightAboveBar += (desiredHeight - currentHeightAboveBar) * Math.Min(1.0f, dt * 3.2f);

                float horizWave = (float)Math.Sin(horizWavePhase) * 28.0f;
                X += (Vx + horizWave) * dt;

                float vertAmp = (swoopActiveTimer > 0f) ? 8.0f : 18.0f;
                butterflyBaseY = wa.Bottom - preyH - currentHeightAboveBar;
                Y = butterflyBaseY + (float)Math.Sin(wavePhase) * vertAmp;

                float minY = wa.Top + 20.0f;
                float maxY = wa.Bottom - preyH - 18.0f;
                if (Y < minY) Y = minY;
                if (Y > maxY) Y = maxY;

                float minX = wa.Left + 80.0f;
                float maxX = wa.Right - preyW - 80.0f;
                if (maxX < minX) maxX = minX;
                if (X < minX) {
                    X = minX;
                    Vx = Math.Abs(Vx);
                } else if (X > maxX) {
                    X = maxX;
                    Vx = -Math.Abs(Vx);
                }
                FacingLeft = (Vx < 0);
            } else {
                float floorY = wa.Bottom - preyH;

                float nearestDist = 99999f;
                float nearestPetX = X;
                for (int i = 0; i < pets.Count; i++) {
                    PetForm pf = pets[i];
                    if (pf == null || !pf.Visible || pf.State == "sleep" || pf.State == "nap_together" || pf.State == "meet_nap") continue;
                    float dx = pf.CenterX - (X + preyW / 2.0f);
                    float dist = Math.Abs(dx);
                    if (dist < nearestDist) {
                        nearestDist = dist;
                        nearestPetX = pf.CenterX;
                    }
                }

                // Panic Bolt anti-travamento perto das bordas (< 120px) com cooldown anti-vibração
                bool nearLeftEdge = (X < wa.Left + 120);
                bool nearRightEdge = (X > wa.Right - preyW - 120);

                if (panicCooldownSec <= 0 && (nearLeftEdge || nearRightEdge) && nearestDist < 240) {
                    TriggerPanicBolt(true);
                } else if (panicCooldownSec <= 0 && nearestDist < 180) {
                    float awayDir = (X + preyW / 2.0f >= nearestPetX) ? 1.0f : -1.0f;
                    if (nearLeftEdge) awayDir = 1.0f;
                    if (nearRightEdge) awayDir = -1.0f;
                    Vx = awayDir * 370.0f;
                    FacingLeft = (Vx < 0);
                    panicCooldownSec = 0.32f;
                } else {
                    if (Math.Abs(Vx) > 165.0f) {
                        Vx *= (float)Math.Pow(0.25, dt);
                    } else if (Math.Abs(Vx) < 85.0f) {
                        Vx = (FacingLeft ? -125.0f : 125.0f);
                    }
                }

                Vy += 1600.0f * dt;
                X += Vx * dt;
                Y += Vy * dt;

                if (Y >= floorY) {
                    Y = floorY;
                    Vy = 0;
                }

                if (X < wa.Left + 10) {
                    X = wa.Left + 10;
                    Vx = Math.Max(240.0f, Math.Abs(Vx));
                    FacingLeft = false;
                    panicCooldownSec = Math.Max(panicCooldownSec, 0.48f);
                } else if (X > wa.Right - preyW - 10) {
                    X = wa.Right - preyW - 10;
                    Vx = -Math.Max(240.0f, Math.Abs(Vx));
                    FacingLeft = true;
                    panicCooldownSec = Math.Max(panicCooldownSec, 0.48f);
                } else if (nearLeftEdge && Vx < 0f && nearestDist < 220.0f) {
                    Vx = Math.Max(240.0f, Math.Abs(Vx));
                    FacingLeft = false;
                } else if (nearRightEdge && Vx > 0f && nearestDist < 220.0f) {
                    Vx = -Math.Max(240.0f, Math.Abs(Vx));
                    FacingLeft = true;
                }
            }

            RenderFrame(false);
        }

        internal void RenderFrame(bool force) {
            if (!this.Visible || !this.IsHandleCreated) return;
            int rx = (int)Math.Round(X);
            int ry = (int)Math.Round(Y);
            if (!force && rx == lastRenderedX && ry == lastRenderedY && animFrame == lastRenderedFrame && FacingLeft == lastRenderedLeft && PreyKind == lastRenderedKind) {
                return;
            }
            lastRenderedX = rx;
            lastRenderedY = ry;
            lastRenderedFrame = animFrame;
            lastRenderedLeft = FacingLeft;
            lastRenderedKind = PreyKind;

            Bitmap bmp;
            if (PreyKind == "butterfly") {
                bmp = FacingLeft ? butterflyLeft[animFrame] : butterflyRight[animFrame];
            } else {
                bmp = FacingLeft ? mouseLeft[animFrame] : mouseRight[animFrame];
            }
            NativeMethods.ApplyLayeredBitmap(this.Handle, bmp, rx, ry);
        }

        protected override void Dispose(bool disposing) {
            if (disposing) {
                DisposeArray(mouseRight);
                DisposeArray(mouseLeft);
                DisposeArray(butterflyRight);
                DisposeArray(butterflyLeft);
            }
            base.Dispose(disposing);
        }

        private void DisposeArray(Bitmap[] arr) {
            if (arr == null) return;
            for (int i = 0; i < arr.Length; i++) {
                if (arr[i] != null) arr[i].Dispose();
            }
        }
    }

    internal class TumbleForm : Form {
        private List<Bitmap> rawFrames = new List<Bitmap>();
        private List<Bitmap> scaledFrames = new List<Bitmap>();
        private Bitmap frameBuffer;
        private List<ParticleItem> particles = new List<ParticleItem>();
        private int baseW;
        private int baseH;
        private int drawW;
        private int drawH;
        private const int OverlayTop = 40;
        private float posX;
        private float posY;
        private int rollDir = 1;
        private float remainingSec = 0f;
        private float animTimer = 0f;
        private float particleTimer = 0f;
        private int frameIdx = 0;
        private bool isActive = false;
        private Random rng = new Random();

        internal bool HasSprites {
            get { return rawFrames.Count > 0; }
        }

        internal bool Active {
            get { return isActive; }
        }

        internal float CenterX {
            get { return posX + (drawW * 0.5f); }
        }

        protected override CreateParams CreateParams {
            get {
                CreateParams cp = base.CreateParams;
                cp.ExStyle |= NativeMethods.WS_EX_LAYERED | NativeMethods.WS_EX_TOOLWINDOW | NativeMethods.WS_EX_TOPMOST;
                return cp;
            }
        }

        protected override bool ShowWithoutActivation {
            get { return true; }
        }

        internal TumbleForm(string baseDir, int canvasW, int canvasH) {
            baseW = Math.Max(148, (int)Math.Round(canvasW * 0.72f));
            baseH = Math.Max(120, (int)Math.Round(canvasH * 0.72f));
            this.FormBorderStyle = FormBorderStyle.None;
            this.ShowInTaskbar = false;
            this.TopMost = true;

            string extrasDir = Path.Combine(Path.Combine(baseDir, "sprites"), "extras");
            if (Directory.Exists(extrasDir)) {
                string[] names = new string[] { "tumble1.png", "tumble2.png", "tumble3.png", "tumble4.png" };
                for (int i = 0; i < names.Length; i++) {
                    string fullPath = Path.Combine(extrasDir, names[i]);
                    if (File.Exists(fullPath)) {
                        try {
                            using (Bitmap raw = new Bitmap(fullPath)) {
                                Bitmap pargb = new Bitmap(raw.Width, raw.Height, PixelFormat.Format32bppPArgb);
                                using (Graphics g = Graphics.FromImage(pargb)) {
                                    g.Clear(Color.Transparent);
                                    g.InterpolationMode = InterpolationMode.NearestNeighbor;
                                    g.PixelOffsetMode = PixelOffsetMode.Half;
                                    g.DrawImage(raw, 0, 0, raw.Width, raw.Height);
                                }
                                rawFrames.Add(pargb);
                            }
                        } catch {
                            // Ignora quadro corrompido individualmente
                        }
                    }
                }
            }

            if (rawFrames.Count > 0) {
                RebuildScaleBuffers(1.0f);
            }
        }

        internal void RebuildScaleBuffers(float scale) {
            if (rawFrames.Count == 0) return;
            DisposeScaledBuffers();
            drawW = Math.Max(110, (int)Math.Round(baseW * scale));
            drawH = Math.Max(90, (int)Math.Round(baseH * scale));
            for (int i = 0; i < rawFrames.Count; i++) {
                scaledFrames.Add(SpriteBankHelper.CreatePrescaledBitmap(rawFrames[i], drawW, drawH, false));
            }
            frameBuffer = new Bitmap(drawW, drawH + OverlayTop, PixelFormat.Format32bppPArgb);
            this.Size = new Size(drawW, drawH + OverlayTop);
        }

        private void DisposeScaledBuffers() {
            for (int i = 0; i < scaledFrames.Count; i++) {
                if (scaledFrames[i] != null) scaledFrames[i].Dispose();
            }
            scaledFrames.Clear();
            if (frameBuffer != null) {
                frameBuffer.Dispose();
                frameBuffer = null;
            }
        }

        internal void StartTumble(float centerX, float groundBottomY, int direction, float durationSec, float scale) {
            if (rawFrames.Count == 0) return;
            RebuildScaleBuffers(scale);
            Rectangle wa = Screen.PrimaryScreen.WorkingArea;
            posX = centerX - (drawW * 0.5f);
            if (posX < wa.Left + 8.0f) posX = wa.Left + 8.0f;
            if (posX > wa.Right - drawW - 8.0f) posX = wa.Right - drawW - 8.0f;
            posY = groundBottomY - drawH - OverlayTop;
            rollDir = (direction < 0) ? -1 : 1;
            remainingSec = Math.Max(0.6f, durationSec);
            animTimer = 0f;
            particleTimer = 0f;
            frameIdx = 0;
            particles.Clear();
            SpawnParticle("POW!", Color.FromArgb(255, 249, 115, 22), 0.72f);
            SpawnParticle("\u2726", Color.FromArgb(255, 250, 204, 21), 0.68f);
            isActive = true;
            if (!this.Visible) {
                this.Show();
            }
            RenderFrame();
        }

        internal void HideTumble() {
            isActive = false;
            remainingSec = 0f;
            particles.Clear();
            if (this.Visible) {
                this.Hide();
            }
        }

        private void SpawnParticle(string text, Color color, float lifeSec) {
            ParticleItem p = new ParticleItem();
            p.Kind = "text";
            p.Text = text;
            p.X = (drawW * 0.35f) + (float)(rng.NextDouble() * drawW * 0.30f);
            p.Y = OverlayTop + 8.0f - (float)(rng.NextDouble() * 10.0f);
            p.Vx = (float)((rng.NextDouble() - 0.5) * 46.0);
            p.Vy = -38.0f - (float)(rng.NextDouble() * 18.0);
            p.Size = 12f;
            p.LifeSec = lifeSec;
            p.MaxLifeSec = lifeSec;
            p.Color = color;
            particles.Add(p);
        }

        internal bool StepTumble(Rectangle wa, float dt) {
            if (!isActive || scaledFrames.Count == 0) return true;
            remainingSec -= dt;
            posX += rollDir * 68.0f * dt;
            if (posX < wa.Left + 8.0f) { posX = wa.Left + 8.0f; rollDir = 1; }
            if (posX > wa.Right - drawW - 8.0f) { posX = wa.Right - drawW - 8.0f; rollDir = -1; }

            animTimer += dt;
            if (animTimer >= 0.11f) {
                animTimer -= 0.11f;
                frameIdx = (frameIdx + 1) % scaledFrames.Count;
            }

            particleTimer += dt;
            if (particleTimer >= 0.24f) {
                particleTimer = 0f;
                bool pow = (rng.Next(2) == 0);
                SpawnParticle(
                    pow ? "POW!" : "\u2726",
                    pow ? Color.FromArgb(255, 249, 115, 22) : Color.FromArgb(255, 250, 204, 21),
                    0.58f
                );
            }

            for (int i = particles.Count - 1; i >= 0; i--) {
                ParticleItem p = particles[i];
                p.X += p.Vx * dt;
                p.Y += p.Vy * dt;
                p.LifeSec -= dt;
                if (p.LifeSec <= 0f) particles.RemoveAt(i);
            }

            RenderFrame();
            return (remainingSec <= 0f);
        }

        private void RenderFrame() {
            if (!this.Visible || !this.IsHandleCreated || frameBuffer == null || scaledFrames.Count == 0) return;
            Bitmap spr = scaledFrames[frameIdx % scaledFrames.Count];
            using (Graphics g = Graphics.FromImage(frameBuffer)) {
                g.CompositingMode = CompositingMode.SourceCopy;
                g.Clear(Color.Transparent);
                g.CompositingMode = CompositingMode.SourceOver;
                g.CompositingQuality = CompositingQuality.HighSpeed;
                g.InterpolationMode = InterpolationMode.NearestNeighbor;
                g.PixelOffsetMode = PixelOffsetMode.Half;
                g.DrawImageUnscaled(spr, 0, OverlayTop);

                if (particles.Count > 0) {
                    Font font = GdiCache.GetParticleFont();
                    for (int i = 0; i < particles.Count; i++) {
                        ParticleItem p = particles[i];
                        int alpha = (int)((p.LifeSec / Math.Max(0.01f, p.MaxLifeSec)) * 255.0f);
                        if (!string.IsNullOrEmpty(p.Text)) {
                            SolidBrush shadow = GdiCache.GetBrush(alpha, 18, 18, 24);
                            SolidBrush fg = GdiCache.GetBrush(alpha, p.Color.R, p.Color.G, p.Color.B);
                            g.DrawString(p.Text, font, shadow, p.X + 1, p.Y + 1);
                            g.DrawString(p.Text, font, fg, p.X, p.Y);
                        }
                    }
                }
            }
            NativeMethods.ApplyLayeredBitmap(this.Handle, frameBuffer, (int)Math.Round(posX), (int)Math.Round(posY));
        }

        protected override void Dispose(bool disposing) {
            if (disposing) {
                DisposeScaledBuffers();
                for (int i = 0; i < rawFrames.Count; i++) {
                    if (rawFrames[i] != null) rawFrames[i].Dispose();
                }
                rawFrames.Clear();
            }
            base.Dispose(disposing);
        }
    }

    internal class PetForm : Form {
        private PixelBichoController controller;
        internal PetProfileConfig Profile;
        internal SpeciesProfileDef SpeciesProfile;
        private Dictionary<string, Bitmap> rawSprites;
        private Dictionary<string, Bitmap> scaledRight = new Dictionary<string, Bitmap>(StringComparer.OrdinalIgnoreCase);
        private Dictionary<string, Bitmap> scaledLeft = new Dictionary<string, Bitmap>(StringComparer.OrdinalIgnoreCase);
        private Bitmap frameBuffer;
        private Random rng;

        internal float X;
        internal float Y;
        internal float Vx; // px/sec
        internal float Vy; // px/sec
        internal bool FacingLeft;
        internal int Facing {
            get { return FacingLeft ? -1 : 1; }
        }
        private float facingLockTimer = 0f;
        internal bool Dragging;
        private Point dragOffset;
        private Point dragStartCursor;
        private bool dragMoved;

        internal string State;
        internal float StateTimer;
        private float animClock;
        private float strideAccum = 0f;
        private float stridePhase = 0f;
        private float strideBobOffsetY = 0f;
        private string[] WalkFrames;
        private string[] RunFrames;
        private string[] TapFrames;
        private int walkCycleIdx;
        private int runCycleIdx;
        private float butterflyJumpCooldown = 0f;
        private float CrouchCooldown = 0f;
        private float acrobaticCooldown = 0f;
        private float zoomiesCooldown = 0f;
        private bool eletricoNeedBreather = false;
        private string lastAutonomousAction = "";
        private string activeHappyPose = "happy1";
        private string activeIdlePose = "idle1";
        private float preyFlipCooldown = 0f;
        private float targetFlipCooldown = 0f;
        private bool butterflySwatRewardPending = false;

        // Física universal por arquétipo de locomoção
        private float hopPhase = 0f;
        private float hopOffsetY = 0f;
        private float flyPhase = 0f;
        private float flyTargetX = 0f;
        private float flyTargetY = 0f;
        private float flyTakeoffTimer = 0f;
        private float flyWingTimer = 0f;
        private float fallDriftClock = 0f;
        private float swimPhase = 0f;
        private float swimBaseY = 0f;
        private float swimTargetY = 0f;
        private float bubbleEmitTimer = 0f;

        // Sono calmo e respiração lenta
        private float sleepBreathTimer;
        private int sleepBreathFrame = 1;
        private float sleepElapsedSec = 0f;
        private float pendingNapSec = 0f;
        private float personalityParticleTimer = 0f;
        private float zzzTimer;
        private bool wakeToWalk = false;

        // Truques exclusivos do pedido (customActions — todos os 7 motionTypes)
        internal List<CustomActionDef> CustomActions = new List<CustomActionDef>();
        private CustomActionDef activeCustomAction = null;
        private float customActionFrameTimer = 0f;
        private int customActionFrameIdx = 0;
        private float customActionParticleTimer = 0f;
        private float customActionClock = 0f;
        private float customActionTotalSec = 3.5f;
        private float customActionAnchorX = 0f;
        private float customActionAnchorY = 0f;
        private float customActionStartY = 0f;
        private int customActionDir = 1;
        private float customActionSpinTimer = 0f;

        // Personalidade & tédio (em segundos)
        private int irritationMeter;
        private float hoverTimer;
        private float irritationDecayTimer;
        private int recentPetsCount;
        private float petCooldownTimer;
        private float boredomTimer;
        private float tapBubbleTimer;
        private float dustEmitTimer;
        private float sparkEmitTimer;

        private float scaleFactor = 1.0f;
        private int baseCanvasW;
        private int baseCanvasH;
        private int petDrawW;
        private int petDrawH;
        internal int WinW;
        internal int WinH;
        private const int OverlayMarginTop = 44;
        private const int ROT_PAD = 48;
        private float spriteRotationDeg = 0f;

        // Dirty-check para evitar redesenho desnecessário
        private int lastRenderedX = -99999;
        private int lastRenderedY = -99999;
        private string lastRenderedPose = "";
        private bool lastRenderedFacingLeft = false;
        private float lastRenderedRot = -99999f;
        private bool hadActiveOverlays = false;

        // Duo state & interesse orgânico na bolinha
        internal bool IsTagChaser;
        internal float TagCooldownSec;
        internal int DuoNapSide = -1;
        internal bool DuoNapReady = false;
        internal float ChaseBallTimer = 0f;
        internal float BallInterestCooldown = 0f;

        private List<ParticleItem> particles = new List<ParticleItem>();
        private List<ScratchOverlay> scratches = new List<ScratchOverlay>();

        protected override CreateParams CreateParams {
            get {
                CreateParams cp = base.CreateParams;
                cp.ExStyle |= NativeMethods.WS_EX_LAYERED | NativeMethods.WS_EX_TOOLWINDOW | NativeMethods.WS_EX_TOPMOST;
                return cp;
            }
        }

        protected override bool ShowWithoutActivation {
            get { return true; }
        }

        internal PetForm(PixelBichoController ctrl, PetProfileConfig profile, string baseDir, int canvasW, int canvasH, int seedOffset) {
            controller = ctrl;
            Profile = profile;
            SpeciesProfile = SpeciesProfileRegistry.GetForPet(seedOffset);
            baseCanvasW = canvasW;
            baseCanvasH = canvasH;
            rng = new Random(Guid.NewGuid().GetHashCode() + seedOffset * 97);
            CustomActions = CustomActionRegistry.GetForPet(seedOffset);

            string fullFolder = Path.Combine(baseDir, profile.SpriteFolder.Replace('/', Path.DirectorySeparatorChar));
            rawSprites = SpriteBankHelper.LoadFolder(fullFolder);

            // Monta WalkFrames dinamicamente com todos os quadros walk1..walk8 presentes (sem filtrar por aspect ratio quadros legítimos como walk3/walk7)
            List<string> loadedWalkFrames = new List<string>();
            string[] walkCandidates = new string[] { "walk1", "walk2", "walk3", "walk4", "walk5", "walk6", "walk7", "walk8" };
            for (int wi = 0; wi < walkCandidates.Length; wi++) {
                if (rawSprites.ContainsKey(walkCandidates[wi])) {
                    loadedWalkFrames.Add(walkCandidates[wi]);
                }
            }
            WalkFrames = loadedWalkFrames.ToArray();

            List<string> loadedRunFrames = new List<string>();
            string[] runCandidates = new string[] { "run1", "run2", "run3", "run4", "run5", "run6", "run7", "run8" };
            for (int ri = 0; ri < runCandidates.Length; ri++) {
                if (rawSprites.ContainsKey(runCandidates[ri])) {
                    loadedRunFrames.Add(runCandidates[ri]);
                }
            }
            RunFrames = loadedRunFrames.ToArray();

            List<string> loadedTapFrames = new List<string>();
            string[] tapCandidates = new string[] { "tap1", "tap2", "tap3", "tap4" };
            for (int ti = 0; ti < tapCandidates.Length; ti++) {
                if (rawSprites.ContainsKey(tapCandidates[ti])) {
                    loadedTapFrames.Add(tapCandidates[ti]);
                }
            }
            if (loadedTapFrames.Count == 0) {
                string[] legacyTapCandidates = new string[] { "screen_tap1", "screen_tap2" };
                for (int ti = 0; ti < legacyTapCandidates.Length; ti++) {
                    if (rawSprites.ContainsKey(legacyTapCandidates[ti])) {
                        loadedTapFrames.Add(legacyTapCandidates[ti]);
                    }
                }
            }
            TapFrames = loadedTapFrames.ToArray();

            this.FormBorderStyle = FormBorderStyle.None;
            this.ShowInTaskbar = false;
            this.TopMost = true;
            this.ContextMenuStrip = ctrl.SharedMenu;

            RebuildScaleBuffers(1.0f);
            this.Size = new Size(WinW, WinH);

            Rectangle wa = Screen.PrimaryScreen.WorkingArea;
            X = wa.Left + (wa.Width / 2.0f) - (petDrawW / 2.0f) + (seedOffset * 130);
            if (X < wa.Left + 20) X = wa.Left + 20;
            if (X > wa.Right - petDrawW - 20) X = wa.Right - petDrawW - 20;
            if (IsAquatic()) {
                swimBaseY = Math.Max(wa.Top + 40.0f, GroundY - 130.0f);
                swimTargetY = swimBaseY;
                swimPhase = (float)(rng.NextDouble() * Math.PI * 2.0);
                Y = swimBaseY;
            } else {
                Y = GroundY;
            }

            State = "walk";
            StateTimer = 2.4f;
            FacingLeft = (seedOffset % 2 == 1);

            this.MouseDown += delegate(object s, MouseEventArgs e) {
                if (e.Button == MouseButtons.Left) {
                    Dragging = true;
                    dragMoved = false;
                    // e.X é relativo à janela (X - ROT_PAD), portanto compensamos ROT_PAD para zero salto ao arrastar
                    dragOffset = new Point(e.X - ROT_PAD, e.Y);
                    dragStartCursor = Cursor.Position;
                    controller.RegisterUserInteraction();
                    if (State == "meet_nap" || State == "nap_together" || State == "tag" || State == "tumble") {
                        controller.CancelDuoActivity(this);
                    }
                }
            };
            this.MouseMove += delegate(object s, MouseEventArgs e) {
                if (Dragging) {
                    Point cur = Cursor.Position;
                    if (Math.Abs(cur.X - dragStartCursor.X) > 6 || Math.Abs(cur.Y - dragStartCursor.Y) > 6) {
                        if (!dragMoved) {
                            CancelCustomActionSafe();
                            controller.CancelDuoActivity(this);
                        }
                        dragMoved = true;
                        State = "grab";
                        spriteRotationDeg = 0f;
                        Vx = 0;
                        Vy = 0;
                    }
                    if (dragMoved) {
                        X = cur.X - dragOffset.X;
                        Y = cur.Y - dragOffset.Y;
                    }
                }
            };
            this.MouseUp += delegate(object s, MouseEventArgs e) {
                if (e.Button == MouseButtons.Left && Dragging) {
                    Dragging = false;
                    float floorY = GroundY;
                    if (dragMoved) {
                        if (IsAquatic()) {
                            // Aquáticos NUNCA caem no chão ao soltar: voltam a nadar dali mesmo!
                            Rectangle curWa = Screen.PrimaryScreen.WorkingArea;
                            float minY = GetAquaticMinY(curWa, controller.SwimFullScreen);
                            float maxY = GroundY - 10.0f;
                            if (Y < minY) Y = minY;
                            if (Y > maxY) Y = maxY;
                            swimBaseY = Y;
                            swimTargetY = Y;
                            Vx = 0f;
                            Vy = 0f;
                            spriteRotationDeg = 0f;
                            State = "walk";
                            StateTimer = 2.6f;
                            SpawnMoveParticle();
                            SpawnMoveParticle();
                        } else if (Y < floorY - 6) {
                            State = "fall";
                            fallDriftClock = 0f;
                            Vy = IsFlyer() ? 24.0f : (IsCrawler() ? 55.0f : 80.0f);
                        } else {
                            OnLandedFromDrop();
                        }
                    } else {
                        HandleSinglePetClick();
                    }
                }
            };
            this.MouseDoubleClick += delegate(object s, MouseEventArgs e) {
                if (e.Button == MouseButtons.Left) {
                    controller.RegisterUserInteraction();
                    HandleDoubleClick();
                }
            };
        }

        internal bool IsQuadruped() {
            return SpeciesProfile == null || SpeciesProfile.LocomotionType == "quadruped";
        }

        internal bool IsAquatic() {
            return SpeciesProfile != null && SpeciesProfile.LocomotionType == "aquatic";
        }

        internal bool IsFlyer() {
            return SpeciesProfile != null && SpeciesProfile.LocomotionType == "flyer";
        }

        internal bool IsHopper() {
            return SpeciesProfile != null && SpeciesProfile.LocomotionType == "hopper";
        }

        internal bool IsCrawler() {
            return SpeciesProfile != null && SpeciesProfile.LocomotionType == "crawler";
        }

        internal void ApplyIndependentPhaseOffset(string initialState, float stateTimerSec, float strideAccumPx, int startWalkIdx, float animClockOffset) {
            if (!string.IsNullOrEmpty(initialState)) {
                State = initialState;
            }
            StateTimer = stateTimerSec;
            strideAccum = strideAccumPx;
            stridePhase = (strideAccumPx / 18.0f) * (float)(Math.PI * 0.5);
            int walkLen = (WalkFrames != null && WalkFrames.Length > 0) ? WalkFrames.Length : 4;
            int runLen = (RunFrames != null && RunFrames.Length > 0) ? RunFrames.Length : 4;
            walkCycleIdx = Math.Abs(startWalkIdx) % walkLen;
            runCycleIdx = Math.Abs(startWalkIdx) % runLen;
            animClock = animClockOffset;
        }

        internal float EffectiveWalkSpeed {
            get {
                float mult = (SpeciesProfile != null) ? SpeciesProfile.SpeedMultiplier : 1.0f;
                return Profile.WalkSpeedPxSec * mult;
            }
        }

        internal float EffectiveRunSpeed {
            get {
                float mult = (SpeciesProfile != null) ? SpeciesProfile.SpeedMultiplier : 1.0f;
                return Profile.RunSpeedPxSec * mult;
            }
        }

        internal float EffectiveSprintSpeed {
            get {
                float mult = (SpeciesProfile != null) ? SpeciesProfile.SpeedMultiplier : 1.0f;
                return Profile.SprintSpeedPxSec * mult;
            }
        }

        private float GetAquaticMinY(Rectangle wa, bool fullScreen) {
            if (fullScreen) {
                return wa.Top + 28.0f;
            }
            return Math.Max(wa.Top + 28.0f, GroundY - 220.0f);
        }

        private void DisposeScaledCaches() {
            foreach (KeyValuePair<string, Bitmap> kv in scaledRight) {
                if (kv.Value != null) kv.Value.Dispose();
            }
            scaledRight.Clear();
            foreach (KeyValuePair<string, Bitmap> kv in scaledLeft) {
                if (kv.Value != null) kv.Value.Dispose();
            }
            scaledLeft.Clear();
            if (frameBuffer != null) {
                frameBuffer.Dispose();
                frameBuffer = null;
            }
        }

        internal int PetW {
            get { return petDrawW; }
        }

        internal int PetH {
            get { return petDrawH; }
        }

        internal float GetEffectiveSpeciesScale() {
            if (Profile != null && Profile.SpeciesScale >= 0.40f && Profile.SpeciesScale <= 1.25f) {
                return Profile.SpeciesScale;
            }
            if (SpeciesProfile != null && SpeciesProfile.SpeciesScale >= 0.40f && SpeciesProfile.SpeciesScale <= 1.25f) {
                return SpeciesProfile.SpeciesScale;
            }
            string spLabel = (SpeciesProfile != null && !string.IsNullOrEmpty(SpeciesProfile.SpeciesLabel))
                ? SpeciesProfile.SpeciesLabel
                : ((Profile != null) ? Profile.Species : "gato");
            string spKey = (Profile != null) ? Profile.Species : "";
            return SpeciesProfileDef.ResolveFallbackSpeciesScale(spLabel, spKey);
        }

        private void RebuildScaleBuffers(float nextScale) {
            DisposeScaledCaches();
            scaleFactor = nextScale;
            float spScale = GetEffectiveSpeciesScale();
            float aspect = (baseCanvasW > 0) ? ((float)baseCanvasH / (float)baseCanvasW) : 0.74f;
            int minClickableW = (scaleFactor <= 0.80f) ? 64 : ((scaleFactor <= 1.05f) ? 82 : 96);
            petDrawW = Math.Max(minClickableW, (int)Math.Round(baseCanvasW * scaleFactor * spScale));
            petDrawH = Math.Max(48, (int)Math.Round(petDrawW * aspect));
            WinW = petDrawW + ROT_PAD * 2;
            WinH = petDrawH + OverlayMarginTop + ROT_PAD;

            foreach (KeyValuePair<string, Bitmap> kv in rawSprites) {
                scaledRight[kv.Key] = SpriteBankHelper.CreatePrescaledBitmap(kv.Value, petDrawW, petDrawH, false);
                scaledLeft[kv.Key] = SpriteBankHelper.CreatePrescaledBitmap(kv.Value, petDrawW, petDrawH, true);
            }
            frameBuffer = new Bitmap(WinW, WinH, PixelFormat.Format32bppPArgb);
            lastRenderedX = -99999;
            lastRenderedRot = -99999f;
        }

        internal Bitmap GetIconSourceBitmap() {
            return SpriteBankHelper.Resolve(rawSprites, "happy1");
        }

        internal float CenterX {
            get { return X + (petDrawW / 2.0f); }
        }

        internal float GroundY {
            get { return Screen.PrimaryScreen.WorkingArea.Bottom - (OverlayMarginTop + petDrawH); }
        }

        internal void ApplyScale(float nextScale) {
            Rectangle wa = Screen.PrimaryScreen.WorkingArea;
            float prevBottom = Y + OverlayMarginTop + petDrawH;
            float prevCenterX = X + (petDrawW / 2.0f);

            RebuildScaleBuffers(nextScale);

            X = prevCenterX - (petDrawW / 2.0f);
            if (X < wa.Left) X = wa.Left;
            if (X > wa.Right - petDrawW) X = wa.Right - petDrawW;
            Y = GroundY;
            if (prevBottom < wa.Bottom - 20) {
                Y = Math.Min(GroundY, prevBottom - (OverlayMarginTop + petDrawH));
            }
            // UpdateLayeredWindow redimensiona e reposiciona atomicamente sem mexer em this.Size / this.Location
            RenderFrame(true);
        }

        internal void EnterHappyPose(string preferredPose, float durationSec) {
            State = "happy";
            StateTimer = durationSec;
            if (!string.IsNullOrEmpty(preferredPose) && HasSprite(preferredPose)) {
                activeHappyPose = preferredPose;
            } else if (HasSprite("happy1")) {
                activeHappyPose = "happy1";
            } else if (HasSprite("happy2")) {
                activeHappyPose = "happy2";
            } else {
                activeHappyPose = "happy3";
            }
        }

        internal void EnterIdlePose(float durationSec) {
            State = "idle";
            StateTimer = durationSec;
            if (HasSprite("idle2") && rng.Next(100) < 62) {
                activeIdlePose = "idle2";
            } else {
                activeIdlePose = "idle1";
            }
        }

        internal void ResetBoredom() {
            boredomTimer = 0f;
            if (State == "screen_tap") {
                EnterHappyPose("happy3", 0.9f);
            }
        }

        internal void SpawnDustPuff() {
            ParticleItem p = new ParticleItem();
            p.Kind = "dust";
            p.X = ROT_PAD + (petDrawW / 2.0f) + (FacingLeft ? 28.0f : -28.0f) + (float)rng.Next(-8, 9);
            p.Y = OverlayMarginTop + petDrawH - 10.0f + (float)rng.Next(-4, 3);
            p.Vx = FacingLeft ? 55.0f : -55.0f;
            p.Vy = -18.0f - (float)(rng.NextDouble() * 20.0);
            p.Size = 6.0f + (float)rng.Next(5);
            p.LifeSec = 0.36f;
            p.MaxLifeSec = 0.36f;
            p.Color = Color.FromArgb(200, 224, 220, 214);
            particles.Add(p);
        }

        internal void SpawnBubbleParticle() {
            string[] glyphs = new string[] { "\u00B0", "o", "\u25CB" };
            ParticleItem p = new ParticleItem();
            p.Kind = "text";
            p.Text = glyphs[rng.Next(glyphs.Length)];
            p.X = ROT_PAD + (petDrawW / 2.0f) + (FacingLeft ? -16.0f : 16.0f) + (float)rng.Next(-18, 19);
            p.Y = OverlayMarginTop + (petDrawH * 0.45f) + (float)rng.Next(-14, 15);
            p.Vx = (float)(rng.NextDouble() * 22.0 - 11.0);
            p.Vy = -50.0f - (float)(rng.NextDouble() * 28.0);
            p.Size = 10.0f;
            p.LifeSec = 1.05f;
            p.MaxLifeSec = 1.05f;
            p.Color = Color.FromArgb(215, 125, 211, 252);
            particles.Add(p);
        }

        internal void SpawnMoveParticle() {
            string mode = (SpeciesProfile != null) ? SpeciesProfile.MoveParticle : "dust";
            if (mode == "bubbles") {
                SpawnBubbleParticle();
            } else if (mode == "feathers_notes") {
                bool isNote = (rng.Next(2) == 0);
                SpawnFloatingParticle(
                    isNote ? "\u266A" : "\u2726",
                    isNote ? Color.FromArgb(255, 56, 189, 248) : Color.FromArgb(255, 250, 204, 21),
                    0.75f
                );
            } else {
                SpawnDustPuff();
            }
        }

        internal void SpawnFloatingParticle(string text, Color color, float lifeSec) {
            ParticleItem p = new ParticleItem();
            p.Kind = "text";
            p.Text = text;
            p.X = ROT_PAD + (petDrawW / 2.0f) + (float)rng.Next(-28, 29);
            p.Y = OverlayMarginTop + 10.0f + (float)rng.Next(-6, 8);
            p.Vx = (float)(rng.NextDouble() * 40.0 - 20.0);
            p.Vy = -42.0f;
            p.Size = 11.0f;
            p.LifeSec = lifeSec;
            p.MaxLifeSec = lifeSec;
            p.Color = color;
            particles.Add(p);
        }

        private void SpawnScratchMark() {
            ScratchOverlay sc = new ScratchOverlay();
            sc.LifeSec = 0.56f;
            sc.MaxLifeSec = 0.56f;
            sc.OffsetX = ROT_PAD + (petDrawW / 2) + rng.Next(-22, 22);
            sc.OffsetY = OverlayMarginTop + 34 + rng.Next(-10, 18);
            scratches.Add(sc);
        }

        private string GetSpeciesSoundHappy() {
            return (SpeciesProfile != null && !string.IsNullOrEmpty(SpeciesProfile.SoundHappy)) ? SpeciesProfile.SoundHappy : "\u2665";
        }

        private string GetSpeciesSoundAngry() {
            return (SpeciesProfile != null && !string.IsNullOrEmpty(SpeciesProfile.SoundAngry)) ? SpeciesProfile.SoundAngry : "GRRR!";
        }

        private string GetSpeciesSoundTap() {
            return (SpeciesProfile != null && !string.IsNullOrEmpty(SpeciesProfile.SoundTap)) ? SpeciesProfile.SoundTap : "TOC TOC!";
        }

        private string GetSpeciesSoundAction() {
            return (SpeciesProfile != null && !string.IsNullOrEmpty(SpeciesProfile.SoundAction)) ? SpeciesProfile.SoundAction : "BOOP!";
        }

        private void OnLandedFromDrop() {
            Y = GroundY;
            Vy = 0;
            Vx = 0;
            hopOffsetY = 0f;
            spriteRotationDeg = 0f;
            SpawnMoveParticle();
            SpawnMoveParticle();
            if (Profile.Personality == "brabo" && rng.Next(100) < 60) {
                State = "hiss";
                StateTimer = 0.95f;
                SpawnFloatingParticle(GetSpeciesSoundAngry(), Color.FromArgb(255, 239, 68, 68), 0.78f);
            } else {
                State = "idle";
                StateTimer = 0.65f;
            }
        }

        internal void CancelCustomActionSafe() {
            if (activeCustomAction != null && activeCustomAction.MotionType == "tremble") {
                X = customActionAnchorX;
            }
            activeCustomAction = null;
            spriteRotationDeg = 0f;
        }

        internal void OnFollowMouseDisabled() {
            if (IsFlyer() && Y < GroundY - 5.0f && State != "sleep" && State != "custom_action") {
                State = "fly_land";
                StateTimer = 2.5f;
            }
        }

        private CustomActionDef PickPetTriggerCustomAction() {
            if (CustomActions == null || CustomActions.Count == 0) return null;
            List<CustomActionDef> pettable = new List<CustomActionDef>();
            for (int i = 0; i < CustomActions.Count; i++) {
                if (CustomActions[i] != null && CustomActions[i].TriggerOnPet) {
                    pettable.Add(CustomActions[i]);
                }
            }
            if (pettable.Count == 0) return null;
            if (rng.Next(100) < 45) {
                return pettable[rng.Next(pettable.Count)];
            }
            return null;
        }

        internal void TriggerCustomAction(CustomActionDef action) {
            if (action == null) return;
            ResetBoredom();
            CancelCustomActionSafe();
            activeCustomAction = action;
            State = "custom_action";
            string mType = (action.MotionType != null) ? action.MotionType : "stationary";
            customActionTotalSec = (mType == "fly_loop") ? 2.6f : (3.2f + (float)rng.NextDouble() * 0.8f);
            StateTimer = customActionTotalSec;
            customActionClock = 0f;
            customActionFrameTimer = 0f;
            customActionFrameIdx = 0;
            customActionParticleTimer = 0.95f;
            customActionSpinTimer = 0f;
            flyWingTimer = 0f;
            spriteRotationDeg = 0f;
            Vx = 0f;
            Vy = 0f;
            hopOffsetY = 0f;

            Rectangle wa = Screen.PrimaryScreen.WorkingArea;
            if (mType == "fly_loop") {
                customActionStartY = Math.Min(Y, GroundY);
                customActionDir = FacingLeft ? -1 : 1;
                if (customActionDir < 0 && X < wa.Left + 190.0f) {
                    customActionDir = 1;
                    FacingLeft = false;
                } else if (customActionDir > 0 && X > wa.Right - petDrawW - 190.0f) {
                    customActionDir = -1;
                    FacingLeft = true;
                }
                customActionAnchorX = X;
                customActionAnchorY = customActionStartY;
            } else {
                if (!IsAquatic()) {
                    Y = GroundY;
                }
                customActionAnchorX = X;
                customActionAnchorY = Y;
                customActionStartY = Y;
                customActionDir = FacingLeft ? -1 : 1;
            }

            if (mType == "hop") {
                Vy = IsAquatic() ? -140.0f : -370.0f;
                SpawnMoveParticle();
            } else if (mType == "dart") {
                float dir = FacingLeft ? -1.0f : 1.0f;
                Vx = dir * Math.Max(220.0f, EffectiveSprintSpeed * 1.15f);
                SpawnMoveParticle();
            } else if (mType == "fly_loop" || mType == "float_spin") {
                SpawnMoveParticle();
            }

            string txt = string.IsNullOrEmpty(action.ReactionText) ? GetSpeciesSoundAction() : action.ReactionText;
            SpawnFloatingParticle(txt, Color.FromArgb(255, 244, 63, 94), 1.05f);
            SpawnFloatingParticle("\u2726", Color.FromArgb(255, 250, 204, 21), 0.90f);
        }

        private void PickNewFlightTarget(Rectangle wa) {
            float floorY = GroundY;
            float usableW = Math.Max(120.0f, wa.Width - petDrawW - 36.0f);
            float minX = wa.Left + 18.0f;
            float maxX = Math.Max(minX + 40.0f, wa.Right - petDrawW - 18.0f);

            float ceilingRatio = controller.FlightCeilingRatio;
            float minY;
            float maxY;
            if (ceilingRatio > 0.6f) {
                minY = wa.Top + 18.0f;
                maxY = Math.Max(minY + 40.0f, floorY - 65.0f);
            } else {
                float bandH = Math.Max(110.0f, wa.Height * ceilingRatio);
                minY = Math.Max(wa.Top + 18.0f, floorY - bandH);
                maxY = Math.Max(minY + 30.0f, floorY - 45.0f);
            }

            // Garante deslocamento horizontal amplo para o voador atravessar a tela sem ficar girando no mesmo ponto
            float minHorizTravel = Math.Min(usableW * 0.75f, Math.Max(180.0f, wa.Width * 0.18f));
            float minTravel = Math.Max(minHorizTravel, Math.Min(usableW * 0.42f, 420.0f));
            float bestX = minX + (float)(rng.NextDouble() * Math.Max(20.0f, maxX - minX));
            float bestY = minY + (float)(rng.NextDouble() * Math.Max(20.0f, maxY - minY));
            float bestScore = -1.0f;
            bool nearTaskbar = (Y > floorY - 140.0f);
            float upperHalfMaxY = minY + (maxY - minY) * 0.55f;

            for (int attempt = 0; attempt < 12; attempt++) {
                float candX = minX + (float)(rng.NextDouble() * Math.Max(20.0f, maxX - minX));
                float candY;
                if (nearTaskbar && ceilingRatio > 0.6f && attempt < 4) {
                    candY = minY + (float)(rng.NextDouble() * Math.Max(20.0f, upperHalfMaxY - minY));
                } else {
                    candY = minY + (float)(rng.NextDouble() * Math.Max(20.0f, maxY - minY));
                }
                float dx = candX - X;
                float dy = candY - Y;
                float absDx = Math.Abs(dx);
                float dist = (float)Math.Sqrt(dx * dx + dy * dy);
                if (absDx >= minHorizTravel && dist >= minTravel) {
                    bestX = candX;
                    bestY = candY;
                    break;
                }
                if (absDx > bestScore) {
                    bestScore = absDx;
                    bestX = candX;
                    bestY = candY;
                }
            }

            if (Math.Abs(bestX - X) < minHorizTravel) {
                float midScreenX = minX + (maxX - minX) * 0.5f;
                bestX = (X <= midScreenX)
                    ? Math.Min(maxX, X + minHorizTravel + 40.0f)
                    : Math.Max(minX, X - minHorizTravel - 40.0f);
            }

            flyTargetX = bestX;
            flyTargetY = bestY;
        }

        internal void TriggerFlyRoam() {
            TriggerFlyRoam(false);
        }

        internal void TriggerFlyRoam(bool manualTrigger) {
            if (!IsFlyer()) return;
            ResetBoredom();
            CancelCustomActionSafe();
            Rectangle wa = Screen.PrimaryScreen.WorkingArea;
            float floorY = GroundY;
            State = "fly_roam";
            StateTimer = manualTrigger ? 9.5f : (7.5f + (float)rng.NextDouble() * 5.0f);
            flyPhase = (float)(rng.NextDouble() * Math.PI * 2.0);
            flyWingTimer = 0f;
            hopOffsetY = 0f;
            flyTakeoffTimer = (Y >= floorY - 18.0f) ? 0.52f : 0f;
            PickNewFlightTarget(wa);
            if (Math.Abs(flyTargetX - X) >= 42.0f) {
                SetFacingSmooth((flyTargetX < X) ? -1 : 1, true);
            }
            SpawnMoveParticle();
            SpawnFloatingParticle(GetSpeciesSoundAction(), Color.FromArgb(255, 56, 189, 248), 0.88f);
        }

        internal void HandleSinglePetClick() {
            controller.RegisterUserInteraction();
            if (State == "nap_together" || State == "meet_nap" || State == "tag" || State == "tumble") {
                controller.CancelDuoActivity(this);
            }
            CancelCustomActionSafe();
            if (State == "sleep") {
                // Acorda suavemente espreguiçando quando clicado
                if (Profile.Personality == "preguicoso") {
                    SpawnFloatingParticle("YAWN...", Color.FromArgb(255, 148, 163, 184), 0.95f);
                } else {
                    SpawnFloatingParticle(GetSpeciesSoundHappy(), Color.FromArgb(255, 244, 63, 94), 0.85f);
                }
                wakeToWalk = true;
                State = "stretch";
                StateTimer = 1.4f;
                return;
            }

            if (Profile.Personality == "brabo") {
                recentPetsCount++;
                petCooldownTimer = 3.6f;
                if (recentPetsCount <= 2 && irritationMeter < 65) {
                    irritationMeter += 24;
                    CustomActionDef braboTrick = PickPetTriggerCustomAction();
                    if (braboTrick != null) {
                        TriggerCustomAction(braboTrick);
                        return;
                    }
                    EnterHappyPose((rng.Next(2) == 0) ? "happy1" : "happy2", 1.15f);
                    SpawnFloatingParticle(GetSpeciesSoundHappy(), Color.FromArgb(255, 244, 63, 94), 0.78f);
                } else {
                    TriggerGrumpyOutburst();
                }
                return;
            }

            CustomActionDef petTrick = PickPetTriggerCustomAction();
            if (petTrick != null) {
                TriggerCustomAction(petTrick);
                return;
            }

            if (Profile.Personality == "carinhoso") {
                int cRoll = rng.Next(3);
                if (cRoll == 0 && HasSprite("purr_rub")) {
                    State = "purr_rub";
                    StateTimer = 2.0f;
                } else if (cRoll == 1 && (HasSprite("knead1") || HasSprite("knead2"))) {
                    State = "knead";
                    StateTimer = 2.3f;
                } else if (cRoll == 2 && HasSprite("beg_hug")) {
                    State = "beg_hug";
                    StateTimer = 2.0f;
                } else {
                    EnterHappyPose((rng.Next(2) == 0) ? "happy1" : "happy2", 2.0f);
                }
                personalityParticleTimer = 0f;
                SpawnFloatingParticle(GetSpeciesSoundHappy(), Color.FromArgb(255, 244, 63, 94), 0.92f);
                for (int i = 0; i < 3; i++) {
                    SpawnFloatingParticle("\u2665", Color.FromArgb(255, 244, 63, 94), 0.85f + i * 0.16f);
                }
                return;
            }

            EnterHappyPose((rng.Next(2) == 0) ? "happy1" : "happy2", 1.55f);
            SpawnFloatingParticle(GetSpeciesSoundHappy(), Color.FromArgb(255, 244, 63, 94), 0.90f);
            SpawnFloatingParticle("\u2665", Color.FromArgb(255, 244, 63, 94), 0.82f);
        }

        internal void TriggerGrumpyOutburst() {
            CancelCustomActionSafe();
            int roll = rng.Next(3);
            irritationMeter = 0;
            recentPetsCount = 0;
            Vx = 0;
            string angryWord = GetSpeciesSoundAngry();
            if (roll == 0) {
                State = "hiss";
                StateTimer = 1.05f;
                SpawnFloatingParticle(angryWord, Color.FromArgb(255, 239, 68, 68), 0.90f);
            } else if (roll == 1) {
                State = "bite";
                StateTimer = 0.88f;
                SpawnFloatingParticle(rng.Next(2) == 0 ? angryWord : "NHAC!", Color.FromArgb(255, 249, 115, 22), 0.85f);
            } else {
                State = "scratch";
                StateTimer = 0.96f;
                SpawnFloatingParticle(angryWord, Color.FromArgb(255, 239, 68, 68), 0.90f);
                SpawnScratchMark();
            }
        }

        internal void HandleDoubleClick() {
            if (State == "nap_together") {
                controller.WakeBothFromNap();
                return;
            }
            if (State == "sleep") {
                wakeToWalk = true;
                State = "stretch";
                StateTimer = 1.4f;
                return;
            }
            if (IsFlyer() && controller.FlyFreeEnabled) {
                TriggerFlyRoam();
                return;
            }
            if (IsAquatic()) {
                TriggerZoomies();
                return;
            }
            if (SpeciesProfile != null && !SpeciesProfile.CanJumpHigh) {
                TriggerJump();
                return;
            }
            if (Profile.Personality == "eletrico") {
                TriggerAcrobaticFlip();
            } else {
                TriggerJump();
            }
        }

        internal void TriggerJump() {
            ResetBoredom();
            CancelCustomActionSafe();
            if (IsAquatic()) {
                // Mergulho/impulso rápido aquático com bolhas
                State = "zoomies";
                StateTimer = 1.6f;
                SpawnMoveParticle();
                SpawnMoveParticle();
                SpawnFloatingParticle(GetSpeciesSoundAction(), Color.FromArgb(255, 56, 189, 248), 0.85f);
                return;
            }
            if (SpeciesProfile != null && !SpeciesProfile.CanJumpHigh) {
                // Rastejadores sem salto alto: bote curto animado / espiadinha
                State = "lunge";
                StateTimer = 0.65f;
                Vx = (FacingLeft ? -1.0f : 1.0f) * Math.Max(140.0f, EffectiveRunSpeed * 1.15f);
                SpawnMoveParticle();
                SpawnFloatingParticle(GetSpeciesSoundAction(), Color.FromArgb(255, 249, 115, 22), 0.78f);
                return;
            }
            if (Y >= GroundY - 4) {
                float baseJump = (Profile.Personality == "eletrico") ? -680.0f : -560.0f;
                if (IsHopper()) baseJump *= 1.12f;
                Vy = baseJump;
                hopOffsetY = 0f;
                State = "jump";
                StateTimer = 0.75f;
                SpawnMoveParticle();
            }
        }

        internal void TriggerAcrobaticFlip() {
            if (IsAquatic() || (SpeciesProfile != null && !SpeciesProfile.CanJumpHigh)) {
                TriggerJump();
                return;
            }
            Vy = IsHopper() ? -680.0f : -640.0f;
            hopOffsetY = 0f;
            State = (rng.Next(2) == 0) ? "flip" : "spin_jump";
            StateTimer = 1.05f;
            acrobaticCooldown = 14.0f + (float)(rng.NextDouble() * 6.0);
            eletricoNeedBreather = true;
            SpawnMoveParticle();
            SpawnFloatingParticle("\u2726", Color.FromArgb(255, 250, 204, 21), 0.75f);
            SpawnFloatingParticle("\u26A1", Color.FromArgb(255, 56, 189, 248), 0.75f);
        }

        internal void TriggerZoomies() {
            CancelCustomActionSafe();
            State = "zoomies";
            StateTimer = 2.6f;
            zoomiesCooldown = 12.0f + (float)(rng.NextDouble() * 6.0);
            eletricoNeedBreather = true;
            FacingLeft = (rng.Next(2) == 0);
            SpawnMoveParticle();
            SpawnFloatingParticle(GetSpeciesSoundAction() + " \u26A1", Color.FromArgb(255, 250, 204, 21), 0.90f);
        }

        internal void TriggerScreenTap() {
            Vx = 0;
            State = "screen_tap";
            StateTimer = 2.6f;
            tapBubbleTimer = 0f;
        }

        internal void TriggerPersonalitySpecial() {
            ResetBoredom();
            if (Profile.Personality == "brabo") {
                TriggerGrumpyOutburst();
            } else if (Profile.Personality == "eletrico") {
                if (IsFlyer() && controller.FlyFreeEnabled) TriggerFlyRoam();
                else if (HasSprite("stalk") && rng.Next(3) == 0) {
                    State = "stalk";
                    StateTimer = 1.5f;
                    SpawnFloatingParticle("\u26A1", Color.FromArgb(255, 250, 204, 21), 0.80f);
                } else if (rng.Next(2) == 0) TriggerZoomies();
                else TriggerAcrobaticFlip();
            } else if (Profile.Personality == "preguicoso") {
                if (HasSprite("yawn")) {
                    pendingNapSec = 0f;
                    State = "yawn";
                    StateTimer = 1.5f;
                } else if (HasSprite("loaf")) {
                    State = "loaf";
                    StateTimer = 4.2f;
                } else {
                    State = "stretch";
                    StateTimer = 1.6f;
                }
                SpawnFloatingParticle("YAWN...", Color.FromArgb(255, 148, 163, 184), 0.95f);
            } else {
                if (HasSprite("knead1") || HasSprite("knead2")) {
                    State = "knead";
                    StateTimer = 2.4f;
                } else if (HasSprite("beg_hug")) {
                    State = "beg_hug";
                    StateTimer = 2.1f;
                } else if (HasSprite("purr_rub")) {
                    State = "purr_rub";
                    StateTimer = 2.1f;
                } else {
                    EnterHappyPose("happy1", 2.0f);
                }
                personalityParticleTimer = 0f;
                SpawnFloatingParticle(GetSpeciesSoundHappy(), Color.FromArgb(255, 244, 63, 94), 0.92f);
                SpawnFloatingParticle("\u2665", Color.FromArgb(255, 251, 113, 133), 1.05f);
                SpawnFloatingParticle("\u2665", Color.FromArgb(255, 244, 63, 94), 1.20f);
            }
        }

        internal void TriggerStretch() {
            TriggerStretch(false);
        }

        internal void TriggerStretch(bool resumeWalk) {
            ResetBoredom();
            CancelCustomActionSafe();
            Vx = 0f;
            Vy = 0f;
            spriteRotationDeg = 0f;
            wakeToWalk = resumeWalk;
            State = "stretch";
            StateTimer = 1.7f;
        }

        internal void ResetFromDuo(bool resetToIdle) {
            DuoNapReady = false;
            TagCooldownSec = 0f;
            IsTagChaser = false;
            Vx = 0f;
            Vy = 0f;
            strideBobOffsetY = 0f;
            hopOffsetY = 0f;
            spriteRotationDeg = 0f;
            if (resetToIdle) {
                State = "idle";
                StateTimer = 1.0f;
            }
        }

        internal void EnterNapTogether(float durationSec) {
            ResetBoredom();
            CancelCustomActionSafe();
            Vx = 0f;
            Vy = 0f;
            hopOffsetY = 0f;
            spriteRotationDeg = 0f;
            DuoNapReady = false;
            if (!IsAquatic()) {
                Y = GroundY;
            } else {
                swimBaseY = Y;
            }
            State = "nap_together";
            StateTimer = durationSec;
            sleepBreathTimer = 0f;
            sleepBreathFrame = 1;
            zzzTimer = 0.45f;
        }

        private bool HasSprite(string key) {
            return rawSprites != null && !string.IsNullOrEmpty(key) && rawSprites.ContainsKey(key);
        }

        private bool IsShortReactionState() {
            return State == "happy" || State == "hiss" || State == "bite" ||
                   State == "scratch" || State == "stretch" || State == "lunge" ||
                   State == "purr_rub" || State == "knead" || State == "beg_hug" ||
                   State == "yawn" || State == "loaf" || State == "drowsy_sit";
        }

        private bool ShouldChaseBall(BallForm ball) {
            if (ball == null || !ball.Visible || ball.Dragging) return false;
            if (ChaseBallTimer > 0f) return true;
            if (BallInterestCooldown <= 0f && (Math.Abs(ball.Vx) > 45.0f || Math.Abs(ball.Vy) > 45.0f)) {
                ChaseBallTimer = 6.0f + (float)(rng.NextDouble() * 3.0);
                return true;
            }
            return false;
        }

        internal void TriggerNap(float durationSec) {
            ResetBoredom();
            CancelCustomActionSafe();
            Vx = 0f;
            Vy = 0f;
            hopOffsetY = 0f;
            strideBobOffsetY = 0f;
            spriteRotationDeg = 0f;
            if (!IsAquatic()) {
                Y = GroundY;
            } else {
                swimBaseY = Y;
            }
            float effectiveNap = (Profile.Personality == "preguicoso") ? (durationSec * 1.35f) : durationSec;
            if (Profile.Personality == "preguicoso" && HasSprite("yawn") && State != "yawn") {
                pendingNapSec = effectiveNap;
                State = "yawn";
                StateTimer = 1.15f;
                SpawnFloatingParticle("YAWN...", Color.FromArgb(255, 148, 163, 184), 0.95f);
                return;
            }
            pendingNapSec = 0f;
            State = "sleep";
            StateTimer = effectiveNap;
            sleepBreathTimer = 0f;
            sleepBreathFrame = 1;
            sleepElapsedSec = 0f;
            zzzTimer = 0.25f;
            SpawnFloatingParticle("Zzz", Color.FromArgb(255, 148, 163, 184), 1.15f);
        }

        internal void TriggerWalk() {
            ResetBoredom();
            CancelCustomActionSafe();
            spriteRotationDeg = 0f;
            State = "walk";
            StateTimer = 2.6f;
            FacingLeft = (rng.Next(2) == 0);
        }

        private void AdvanceDistanceSteps(float movedPx, bool isRunning) {
            float absMove = Math.Abs(movedPx);
            if (absMove < 0.005f) return;
            strideAccum += absMove;
            int walkLen = (WalkFrames != null && WalkFrames.Length > 0) ? WalkFrames.Length : 4;
            int runLen = (RunFrames != null && RunFrames.Length > 0) ? RunFrames.Length : 4;
            // Calibração Mostarda v7/v10 proporcional ao PetW real:
            // >=6 quadros: walk 11.5f * (PetW/188f) (min 6f) | run 17.5f * (PetW/188f) (min 9f)
            // 4 quadros:   walk 18.0f * (PetW/188f) (min 10f) | run 26.0f * (PetW/188f) (min 12f)
            float sizeRatio = (float)PetW / 188.0f;
            float threshold;
            if (isRunning) {
                if (runLen >= 6) {
                    threshold = 17.5f * sizeRatio;
                    if (threshold < 9.0f) threshold = 9.0f;
                } else {
                    threshold = 26.0f * sizeRatio;
                    if (threshold < 12.0f) threshold = 12.0f;
                }
            } else {
                if (walkLen >= 6) {
                    threshold = 11.5f * sizeRatio;
                    if (threshold < 6.0f) threshold = 6.0f;
                } else {
                    threshold = 18.0f * sizeRatio;
                    if (threshold < 10.0f) threshold = 10.0f;
                }
            }
            bool isQuadrupedGallop = (IsQuadruped() && Y >= GroundY - 2.0f &&
                (State == "run" || State == "sprint" || State == "tag"));
            while (strideAccum >= threshold) {
                strideAccum -= threshold;
                if (isRunning) {
                    runCycleIdx = (runCycleIdx + 1) % runLen;
                    if (isQuadrupedGallop && (runCycleIdx == 0 || runCycleIdx == 2 || runCycleIdx == 4 || runCycleIdx == 6)) {
                        SpawnDustPuff();
                    }
                } else {
                    walkCycleIdx = (walkCycleIdx + 1) % walkLen;
                }
            }
            stridePhase += (absMove / threshold) * (float)(Math.PI * 0.5);
            if (stridePhase > 628.0f) {
                stridePhase -= 628.0f;
            }
            bool isGroundStride = (!IsAquatic() && !IsHopper() && Y >= GroundY - 2.0f &&
                (State == "walk" || State == "run" || State == "sprint" || State == "zoomies" || State == "tag" || (State == "meet_nap" && !DuoNapReady)));
            if (isQuadrupedGallop) {
                // Cadência vertical de galope aterrado (apenas quadrúpedes em run/sprint/tag):
                // quadros apoiados 0, 2, 3 firmam +2px no chão; quadro 1 eleva brevemente -3px
                int gallopFrame = runCycleIdx % 4;
                float gallopOffsetY = (gallopFrame == 1) ? -3.0f : 2.0f;
                strideBobOffsetY = gallopOffsetY * scaleFactor;
            } else if (isGroundStride) {
                strideBobOffsetY = (float)Math.Sin(stridePhase) * 1.5f;
            } else {
                strideBobOffsetY = 0f;
            }
        }

        private void StepGroundVelocity(float targetVx, bool isRunning, float dt) {
            // Aceleração e desaceleração horizontal suaves sem snaps bruscos
            Vx += (targetVx - Vx) * Math.Min(1.0f, dt * 8.5f);
            if (Math.Abs(targetVx) < 0.01f && Math.Abs(Vx) < 2.0f) {
                Vx = 0f;
            }
            X += Vx * dt;
            float frameDist = Math.Abs(Vx) * dt;
            if (Math.Abs(Vx) > 8.0f) {
                AdvanceDistanceSteps(frameDist, isRunning);
            } else {
                strideBobOffsetY *= (float)Math.Pow(0.02, dt);
                if (Math.Abs(strideBobOffsetY) < 0.1f) strideBobOffsetY = 0f;
            }
        }

        internal void SetFacingSmooth(int desiredFacing, bool forceImmediate) {
            if (desiredFacing == 0) return;
            int normDesired = (desiredFacing < 0) ? -1 : 1;
            if (normDesired == Facing) return;
            if (!forceImmediate && facingLockTimer > 0f) return;
            FacingLeft = (normDesired < 0);
            bool airborneFlyer = (IsFlyer() && (State == "fly_roam" || State == "fly_land" || State == "fly_follow" || Y < GroundY - 5.0f));
            facingLockTimer = airborneFlyer ? 0.45f : 0.32f;
        }

        private void UpdateFacingWithDeadzone(float dx, float deadzonePx, float cooldownSec) {
            if (Math.Abs(dx) > deadzonePx && targetFlipCooldown <= 0f) {
                int desiredFacing = (dx < 0f) ? -1 : 1;
                if (desiredFacing != Facing && facingLockTimer <= 0f) {
                    SetFacingSmooth(desiredFacing, false);
                    targetFlipCooldown = cooldownSec;
                }
            }
        }

        private void UpdateHopCurve(float dt, bool isMovingHoriz, bool isFast) {
            if (!IsHopper()) {
                hopOffsetY = 0f;
                return;
            }
            if (isMovingHoriz && Y >= GroundY - 2.0f) {
                hopPhase += dt * (isFast ? 12.5f : 8.5f);
                float amp = (isFast ? 24.0f : 14.0f) * scaleFactor;
                hopOffsetY = -(float)Math.Abs(Math.Sin(hopPhase)) * amp;
            } else {
                hopOffsetY *= (float)Math.Pow(0.05, dt);
                if (Math.Abs(hopOffsetY) < 0.5f) hopOffsetY = 0f;
            }
        }

        private void StepCustomActionMotion(Rectangle wa, float floorY, float dt) {
            if (activeCustomAction == null) {
                State = "idle";
                StateTimer = 0.8f;
                return;
            }

            string mType = (activeCustomAction != null && activeCustomAction.MotionType != null)
                ? activeCustomAction.MotionType
                : "stationary";

            StateTimer -= dt;
            customActionClock += dt;
            customActionFrameTimer += dt;
            if (customActionFrameTimer >= 0.30f) {
                customActionFrameTimer -= 0.30f;
                customActionFrameIdx = (customActionFrameIdx == 0) ? 1 : 0;
            }

            if (mType == "roll") {
                if (!IsAquatic()) Y = floorY;
                Vy = 0f;
                float rollSpeed = EffectiveWalkSpeed * 1.45f;
                float move = (FacingLeft ? -rollSpeed : rollSpeed) * dt;
                X += move;
                dustEmitTimer += dt;
                if (dustEmitTimer >= 0.15f) {
                    dustEmitTimer = 0f;
                    SpawnMoveParticle();
                }
                if (X <= wa.Left + 8) {
                    X = wa.Left + 8;
                    FacingLeft = false;
                    SpawnMoveParticle();
                } else if (X >= wa.Right - petDrawW - 8) {
                    X = wa.Right - petDrawW - 8;
                    FacingLeft = true;
                    SpawnMoveParticle();
                }
            } else if (mType == "hop") {
                if (IsAquatic()) {
                    Y = customActionAnchorY - (float)Math.Abs(Math.Sin(customActionClock * 6.5f)) * 42.0f;
                    bubbleEmitTimer += dt;
                    if (bubbleEmitTimer >= 0.25f) { bubbleEmitTimer = 0f; SpawnBubbleParticle(); }
                } else {
                    Vy += 1550.0f * dt;
                    Y += Vy * dt;
                    if (Y >= floorY) {
                        Y = floorY;
                        Vy = 0f;
                        SpawnMoveParticle();
                        if (StateTimer > 0.35f) {
                            Vy = -370.0f;
                        }
                    }
                }
            } else if (mType == "dart") {
                if (!IsAquatic()) Y = floorY;
                X += Vx * dt;
                Vx *= (float)Math.Pow(0.42, dt);
                if (Math.Abs(Vx) < 45.0f && StateTimer > 0.6f) {
                    FacingLeft = !FacingLeft;
                    Vx = (FacingLeft ? -1.0f : 1.0f) * Math.Max(220.0f, EffectiveSprintSpeed * 1.05f);
                }
                dustEmitTimer += dt;
                if (dustEmitTimer >= 0.10f) { dustEmitTimer = 0f; SpawnMoveParticle(); }
                if (X <= wa.Left + 10) {
                    X = wa.Left + 10;
                    FacingLeft = false;
                    Vx = Math.Abs(Vx);
                } else if (X >= wa.Right - petDrawW - 10) {
                    X = wa.Right - petDrawW - 10;
                    FacingLeft = true;
                    Vx = -Math.Abs(Vx);
                }
            } else if (mType == "fly_loop") {
                // Looping real 360° no ar em 3 fases suaves (~2.6s), direção travada em customActionDir (NUNCA inverte FacingLeft)
                flyWingTimer += dt;
                if (flyWingTimer >= 0.0625f) {
                    flyWingTimer -= 0.0625f;
                    runCycleIdx = (runCycleIdx + 1) % 4;
                }
                float progress = Math.Max(0f, Math.Min(1.0f, customActionClock / Math.Max(0.5f, customActionTotalSec)));
                float radiusX = 88.0f * scaleFactor;
                float radiusY = 72.0f * scaleFactor;
                float entryX = customActionAnchorX + customActionDir * 52.0f * scaleFactor;
                float minEntryY = wa.Top + 24.0f + radiusY * 2.0f;
                float entryY = Math.Max(minEntryY, customActionStartY - 82.0f * scaleFactor);
                float circleCenterX = entryX;
                float circleCenterY = entryY - radiusY;

                if (progress < 0.16f) {
                    // Fase 1 (0%-16%): decolagem smoothstep até a entrada do loop
                    float p = progress / 0.16f;
                    float s = p * p * (3.0f - 2.0f * p);
                    X = customActionAnchorX + (entryX - customActionAnchorX) * s;
                    Y = customActionStartY + (entryY - customActionStartY) * s;
                    spriteRotationDeg = -customActionDir * (16.0f * s);
                } else if (progress < 0.84f) {
                    // Fase 2 (16%-84%): círculo vertical completo + rotação real 360°
                    float u = (progress - 0.16f) / 0.68f;
                    double theta = u * Math.PI * 2.0;
                    X = circleCenterX + customActionDir * (float)Math.Sin(theta) * radiusX;
                    Y = circleCenterY + (float)Math.Cos(theta) * radiusY;
                    spriteRotationDeg = -customActionDir * (16.0f + u * 360.0f);
                    dustEmitTimer += dt;
                    if (dustEmitTimer >= 0.16f) {
                        dustEmitTimer = 0f;
                        bool isNote = (rng.Next(2) == 0);
                        SpawnFloatingParticle(
                            isNote ? "\u266A" : "\u2726",
                            isNote ? Color.FromArgb(255, 56, 189, 248) : Color.FromArgb(255, 250, 204, 21),
                            0.78f
                        );
                    }
                } else {
                    // Fase 3 (84%-100%): pouso smoothstep até floorY voltando rotação suavemente a 0°
                    float p = (progress - 0.84f) / 0.16f;
                    if (p > 1.0f) p = 1.0f;
                    float s = p * p * (3.0f - 2.0f * p);
                    float landX = entryX + customActionDir * 36.0f * scaleFactor;
                    if (landX < wa.Left + 12.0f) landX = wa.Left + 12.0f;
                    if (landX > wa.Right - petDrawW - 12.0f) landX = wa.Right - petDrawW - 12.0f;
                    X = entryX + (landX - entryX) * s;
                    Y = entryY + (floorY - entryY) * s;
                    spriteRotationDeg = -customActionDir * (16.0f * (1.0f - s));
                }

                if (X < wa.Left + 8.0f) X = wa.Left + 8.0f;
                if (X > wa.Right - petDrawW - 8.0f) X = wa.Right - petDrawW - 8.0f;
                if (Y < wa.Top + 10.0f) Y = wa.Top + 10.0f;
                if (!IsAquatic() && Y > floorY) Y = floorY;
            } else if (mType == "float_spin") {
                float progress = Math.Min(1.0f, customActionClock / Math.Max(0.5f, customActionTotalSec));
                float env = (float)Math.Sin(progress * Math.PI);
                float lift = Math.Min(95.0f, Math.Max(35.0f, customActionAnchorY - (wa.Top + 30.0f)));
                Y = customActionAnchorY - (env * lift) + (float)Math.Sin(customActionClock * 4.5f) * 14.0f;
                X = customActionAnchorX + (float)Math.Sin(customActionClock * 2.4f) * 28.0f;
                customActionSpinTimer += dt;
                if (customActionSpinTimer >= 0.45f) {
                    customActionSpinTimer -= 0.45f;
                    FacingLeft = !FacingLeft;
                    SpawnBubbleParticle();
                }
            } else if (mType == "tremble") {
                float jitterX = (float)Math.Sin(customActionClock * 58.0f) * 4.5f;
                float jitterY = (float)Math.Cos(customActionClock * 48.0f) * 2.5f;
                X = customActionAnchorX + jitterX;
                Y = (IsAquatic() ? customActionAnchorY : floorY) + jitterY;
                dustEmitTimer += dt;
                if (dustEmitTimer >= 0.24f) { dustEmitTimer = 0f; SpawnMoveParticle(); }
            } else {
                // stationary
                Vx = 0f;
                Vy = 0f;
                if (!IsAquatic()) Y = floorY;
            }

            customActionParticleTimer -= dt;
            if (customActionParticleTimer <= 0f) {
                customActionParticleTimer = 1.05f;
                string txt = (rng.Next(2) == 0 && !string.IsNullOrEmpty(activeCustomAction.ReactionText))
                    ? activeCustomAction.ReactionText
                    : (rng.Next(2) == 0 ? "\u2665" : "\u2726");
                Color pCol = (txt == "\u2726")
                    ? Color.FromArgb(255, 250, 204, 21)
                    : Color.FromArgb(255, 244, 63, 94);
                SpawnFloatingParticle(txt, pCol, 0.95f);
            }

            if (StateTimer <= 0f) {
                if (!IsAquatic()) {
                    Y = floorY;
                } else {
                    swimBaseY = Y;
                    swimTargetY = Y;
                }
                if (mType == "tremble") {
                    X = customActionAnchorX;
                }
                Vx = 0f;
                Vy = 0f;
                spriteRotationDeg = 0f;
                activeCustomAction = null;
                State = "idle";
                StateTimer = 0.9f;
            }
        }

        private void StepAquaticSimulation(BallForm ball, PreyForm prey, Rectangle wa, bool followMouse, bool autoEvents, bool swimFullScreen, float dt) {
            float minY = GetAquaticMinY(wa, swimFullScreen);
            float maxY = GroundY - 10.0f;
            if (maxY < minY) maxY = minY;

            swimPhase += dt * 2.1f;
            bubbleEmitTimer += dt;
            if (bubbleEmitTimer >= 0.55f) {
                bubbleEmitTimer = 0f;
                SpawnBubbleParticle();
            }

            // Medidor de tédio aquático -> bater no vidro / chamar atenção
            float boredomLimit = 23.0f;
            if (Profile.Personality == "carinhoso") boredomLimit = 15.5f;
            else if (Profile.Personality == "preguicoso") boredomLimit = 33.0f;
            else if (Profile.Personality == "eletrico") boredomLimit = 19.0f;

            if (autoEvents && State != "screen_tap" && State != "zoomies") {
                boredomTimer += dt;
                if (boredomTimer >= boredomLimit) {
                    boredomTimer = 0f;
                    TriggerScreenTap();
                }
            }

            if (State == "screen_tap") {
                StateTimer -= dt;
                Y = swimBaseY + (float)Math.Sin(swimPhase * 1.4f) * 8.0f;
                tapBubbleTimer -= dt;
                if (tapBubbleTimer <= 0f) {
                    SpawnFloatingParticle(GetSpeciesSoundTap(), Color.FromArgb(255, 56, 189, 248), 0.90f);
                    SpawnBubbleParticle();
                    tapBubbleTimer = 0.85f;
                }
                if (StateTimer <= 0f) { State = "walk"; StateTimer = 2.6f; }
                return;
            }

            if (State == "zoomies") {
                StateTimer -= dt;
                float spd = EffectiveSprintSpeed * 0.95f;
                float move = (FacingLeft ? -spd : spd) * dt;
                X += move;
                AdvanceDistanceSteps(move, true);
                Y = swimBaseY + (float)Math.Sin(swimPhase * 2.8f) * 28.0f;
                if (X <= wa.Left + 12) { X = wa.Left + 12; FacingLeft = false; SpawnBubbleParticle(); }
                if (X >= wa.Right - petDrawW - 12) { X = wa.Right - petDrawW - 12; FacingLeft = true; SpawnBubbleParticle(); }
                if (Y < minY) Y = minY;
                if (Y > maxY) Y = maxY;
                if (StateTimer <= 0f) { EnterHappyPose("happy3", 0.9f); }
                return;
            }

            if (IsShortReactionState() && StateTimer > 0f) {
                StateTimer -= dt;
                Y = swimBaseY + (float)Math.Sin(swimPhase) * 10.0f;
                if (Y < minY) Y = minY;
                if (Y > maxY) Y = maxY;
                if (StateTimer <= 0f) {
                    if (wakeToWalk) {
                        wakeToWalk = false;
                        State = "walk";
                        StateTimer = 2.4f;
                    } else {
                        State = "idle";
                        StateTimer = 0.7f;
                    }
                }
                return;
            }

            if (ShouldChaseBall(ball)) {
                float bx = ball.X + (ball.BallSize / 2.0f);
                float by = ball.Y + (ball.BallSize / 2.0f) - (OverlayMarginTop + petDrawH * 0.5f);
                if (by < minY) by = minY;
                if (by > maxY) by = maxY;
                float dx = bx - CenterX;
                float dy = by - Y;
                float dist = (float)Math.Sqrt(dx * dx + dy * dy);
                if (dist > 44.0f) {
                    UpdateFacingWithDeadzone(dx, 24.0f, 0.22f);
                    float spd = (dist > 140.0f) ? EffectiveRunSpeed : EffectiveWalkSpeed;
                    float moveX = (dx / dist) * spd * dt;
                    float moveY = (dy / dist) * spd * dt;
                    X += moveX;
                    Y += moveY;
                    swimBaseY = Y;
                    State = (dist > 140.0f) ? "run" : "walk";
                    AdvanceDistanceSteps(Math.Abs(moveX) + Math.Abs(moveY), dist > 140.0f);
                } else {
                    bool grumpyKick = (Profile.Personality == "brabo");
                    ball.KickByPet(CenterX, grumpyKick);
                    SpawnBubbleParticle();
                    SpawnBubbleParticle();
                    State = grumpyKick ? "scratch" : "happy";
                    StateTimer = 0.55f;
                    SpawnFloatingParticle(grumpyKick ? GetSpeciesSoundAngry() : GetSpeciesSoundAction(), Color.FromArgb(255, 56, 189, 248), 0.72f);
                }
                return;
            }

            if (followMouse) {
                Point cp = Cursor.Position;
                float targetY = cp.Y - (OverlayMarginTop + petDrawH * 0.5f);
                if (targetY < minY) targetY = minY;
                if (targetY > maxY) targetY = maxY;
                float dx = cp.X - CenterX;
                float dy = targetY - Y;
                float dist = (float)Math.Sqrt(dx * dx + dy * dy);
                if (dist > 32.0f) {
                    UpdateFacingWithDeadzone(dx, 24.0f, 0.22f);
                    bool fast = dist > 180.0f;
                    float spd = fast ? EffectiveRunSpeed : EffectiveWalkSpeed;
                    float mx = (dx / dist) * spd * dt;
                    float my = (dy / dist) * spd * dt;
                    X += mx;
                    Y += my;
                    swimBaseY = Y;
                    State = fast ? "run" : "walk";
                    AdvanceDistanceSteps(Math.Abs(mx) + Math.Abs(my), fast);
                } else {
                    Y = swimBaseY + (float)Math.Sin(swimPhase) * 8.0f;
                    State = (Profile.Personality == "brabo") ? "hiss" : "happy";
                    StateTimer = 0f;
                }
                return;
            }

            // Nado autônomo suave em curvas senoidais
            if (StateTimer > 0f) {
                StateTimer -= dt;
                if (State == "walk" || State == "run" || State == "sprint") {
                    bool fast = (State == "run" || State == "sprint");
                    float spd = fast ? EffectiveRunSpeed : EffectiveWalkSpeed;
                    float move = (FacingLeft ? -spd : spd) * dt;
                    X += move;
                    AdvanceDistanceSteps(move, fast);
                    // Interpola suavemente swimBaseY até swimTargetY
                    float dyTarget = swimTargetY - swimBaseY;
                    swimBaseY += dyTarget * Math.Min(1.0f, dt * 1.4f);
                    Y = swimBaseY + (float)Math.Sin(swimPhase) * 20.0f;
                    if (Y < minY) { Y = minY; swimBaseY = minY + 12.0f; }
                    if (Y > maxY) { Y = maxY; swimBaseY = maxY - 12.0f; }
                    if (X <= wa.Left + 16) {
                        X = wa.Left + 16;
                        FacingLeft = false;
                        swimTargetY = minY + (float)(rng.NextDouble() * Math.Max(16.0f, maxY - minY));
                    } else if (X >= wa.Right - petDrawW - 16) {
                        X = wa.Right - petDrawW - 16;
                        FacingLeft = true;
                        swimTargetY = minY + (float)(rng.NextDouble() * Math.Max(16.0f, maxY - minY));
                    }
                } else {
                    // Flutuação calma no lugar (idle, happy, stretch, hiss, etc.)
                    Y = swimBaseY + (float)Math.Sin(swimPhase) * 10.0f;
                    if (Y < minY) Y = minY;
                    if (Y > maxY) Y = maxY;
                }
                return;
            }

            // Escolhe novo alvo vertical dentro da faixa de nado
            swimTargetY = minY + (float)(rng.NextDouble() * Math.Max(16.0f, maxY - minY));
            PickAutonomousBehavior(autoEvents);
        }

        private void StepFlyRoam(Rectangle wa, float floorY, float dt) {
            StateTimer -= dt;
            flyPhase += dt;
            flyWingTimer += dt;
            if (flyWingTimer >= 0.066f) {
                flyWingTimer -= 0.066f;
                int runLen = (RunFrames != null && RunFrames.Length > 0) ? RunFrames.Length : 4;
                runCycleIdx = (runCycleIdx + 1) % runLen;
            }

            float spd = (SpeciesProfile != null) ? SpeciesProfile.SpeedMultiplier : 1.0f;
            float minY = wa.Top + 12.0f;
            float maxY = Math.Max(minY + 20.0f, floorY - 12.0f);

            if (flyTakeoffTimer > 0f) {
                flyTakeoffTimer -= dt;
                float dir = FacingLeft ? -1.0f : 1.0f;
                float desiredVx = dir * 150.0f * spd;
                float desiredVy = -255.0f * spd;
                float blend = Math.Min(1.0f, dt * 6.0f);
                Vx += (desiredVx - Vx) * blend;
                Vy += (desiredVy - Vy) * blend;
                X += Vx * dt;
                Y += Vy * dt;
                float targetRot = -dir * 12.0f;
                spriteRotationDeg += (targetRot - spriteRotationDeg) * Math.Min(1.0f, dt * 8.0f);
            } else {
                float rawDx = flyTargetX - X;
                float rawDy = flyTargetY - Y;
                float rawDist = (float)Math.Sqrt(rawDx * rawDx + rawDy * rawDy);
                if (rawDist < 36.0f) {
                    if (StateTimer <= 1.2f) {
                        State = "fly_land";
                        StateTimer = 3.0f;
                        return;
                    }
                    PickNewFlightTarget(wa);
                    rawDx = flyTargetX - X;
                    rawDy = flyTargetY - Y;
                    rawDist = (float)Math.Sqrt(rawDx * rawDx + rawDy * rawDy);
                }

                // A ondulação senoidal vertical NUNCA altera a direção horizontal (Facing)
                float waveY = flyTargetY + (float)Math.Sin(flyPhase * 4.6f) * 24.0f;
                if (waveY < minY) waveY = minY;
                if (waveY > maxY) waveY = maxY;
                float dx = rawDx;
                float dy = waveY - Y;
                float dist = (float)Math.Sqrt(dx * dx + dy * dy);

                float cruiseSpd = Math.Max(200.0f, Math.Min(305.0f, 185.0f + rawDist * 0.28f)) * spd;
                float invD = (dist > 1.0f) ? (1.0f / dist) : 0f;
                float desiredVx = dx * invD * cruiseSpd;
                float desiredVy = dy * invD * cruiseSpd;
                float lerpT = Math.Min(1.0f, dt * 2.8f);
                Vx += (desiredVx - Vx) * lerpT;
                Vy += (desiredVy - Vy) * lerpT;
                X += Vx * dt;
                Y += Vy * dt;

                // Trava anti flip-flop no voo: só troca Facing se distância horizontal >= 42px E |Vx| >= 28px/s
                float targetCenterX = flyTargetX + (petDrawW * 0.5f);
                if (Math.Abs(targetCenterX - CenterX) >= 42.0f && Math.Abs(Vx) >= 28.0f) {
                    SetFacingSmooth((Vx < 0f) ? -1 : 1, false);
                }

                float dir = FacingLeft ? -1.0f : 1.0f;
                float tilt = (Vy / 240.0f) * 14.0f * dir;
                if (tilt < -14.0f) tilt = -14.0f;
                if (tilt > 14.0f) tilt = 14.0f;
                spriteRotationDeg += (tilt - spriteRotationDeg) * Math.Min(1.0f, dt * 6.5f);
            }

            if (X <= wa.Left + 8.0f) {
                X = wa.Left + 8.0f;
                Vx = Math.Abs(Vx);
                SetFacingSmooth(1, true);
                PickNewFlightTarget(wa);
            } else if (X >= wa.Right - petDrawW - 8.0f) {
                X = wa.Right - petDrawW - 8.0f;
                Vx = -Math.Abs(Vx);
                SetFacingSmooth(-1, true);
                PickNewFlightTarget(wa);
            }
            if (Y < minY) { Y = minY; if (Vy < 0f) Vy = 0f; }
            if (Y > maxY) { Y = maxY; if (Vy > 0f) Vy = 0f; }

            dustEmitTimer += dt;
            if (dustEmitTimer >= 0.42f) {
                dustEmitTimer = 0f;
                SpawnMoveParticle();
            }

            if (StateTimer <= 0f) {
                State = "fly_land";
                StateTimer = 3.0f;
            }
        }

        private void StepFlyLand(Rectangle wa, float floorY, float dt) {
            flyWingTimer += dt;
            if (flyWingTimer >= 0.075f) {
                flyWingTimer -= 0.075f;
                int runLen = (RunFrames != null && RunFrames.Length > 0) ? RunFrames.Length : 4;
                runCycleIdx = (runCycleIdx + 1) % runLen;
            }

            float distToFloor = Math.Max(0f, floorY - Y);
            float dir = FacingLeft ? -1.0f : 1.0f;
            float targetVy = Math.Max(75.0f, Math.Min(230.0f, distToFloor * 1.6f));
            float targetVx = dir * Math.Max(45.0f, Math.Min(160.0f, distToFloor * 0.85f));
            float blend = Math.Min(1.0f, dt * 4.0f);
            Vx += (targetVx - Vx) * blend;
            Vy += (targetVy - Vy) * blend;
            X += Vx * dt;
            Y += Vy * dt;

            if (X <= wa.Left + 8.0f) {
                X = wa.Left + 8.0f;
                Vx = Math.Abs(Vx);
                SetFacingSmooth(1, true);
            } else if (X >= wa.Right - petDrawW - 8.0f) {
                X = wa.Right - petDrawW - 8.0f;
                Vx = -Math.Abs(Vx);
                SetFacingSmooth(-1, true);
            }

            float tiltFactor = Math.Min(1.0f, distToFloor / 90.0f);
            float tilt = (Vy / 240.0f) * 10.0f * dir * tiltFactor;
            if (tilt < -12.0f) tilt = -12.0f;
            if (tilt > 12.0f) tilt = 12.0f;
            spriteRotationDeg += (tilt - spriteRotationDeg) * Math.Min(1.0f, dt * 7.0f);

            if (Y >= floorY - 2.0f) {
                Y = floorY;
                Vx = 0f;
                Vy = 0f;
                spriteRotationDeg = 0f;
                State = "idle";
                StateTimer = 1.2f;
                SpawnMoveParticle();
            }
        }

        private void StepFlyerFollowMouse(Rectangle wa, float floorY, Point cp, float dt) {
            bool cursorNearFloor = (cp.Y >= floorY - 26.0f);
            if (cursorNearFloor && Y >= floorY - 8.0f) {
                Y = floorY;
                Vy = 0f;
                spriteRotationDeg = 0f;
                StepFollowMouse(dt);
                return;
            }

            flyWingTimer += dt;
            if (flyWingTimer >= 0.066f) {
                flyWingTimer -= 0.066f;
                int runLen = (RunFrames != null && RunFrames.Length > 0) ? RunFrames.Length : 4;
                runCycleIdx = (runCycleIdx + 1) % runLen;
            }

            float targetX = cp.X - (petDrawW * 0.5f);
            float targetY = cp.Y - (OverlayMarginTop + petDrawH * 0.5f);
            if (targetY < wa.Top + 12.0f) targetY = wa.Top + 12.0f;
            if (targetY > floorY) targetY = floorY;

            float dx = targetX - X;
            float dy = targetY - Y;
            float dist = (float)Math.Sqrt(dx * dx + dy * dy);
            State = "fly_follow";

            if (dist <= 44.0f) {
                // Pairando suavemente batendo asas ao lado do cursor (NUNCA inverte direção)
                flyPhase += dt * 5.2f;
                Vx *= (float)Math.Pow(0.08, dt);
                Vy = (float)Math.Sin(flyPhase) * 26.0f;
                Y += Vy * dt;
                spriteRotationDeg += (0f - spriteRotationDeg) * Math.Min(1.0f, dt * 7.0f);
            } else {
                float spd = Math.Max(175.0f, Math.Min(360.0f, 155.0f + dist * 0.65f));
                float invD = 1.0f / dist;
                float desiredVx = dx * invD * spd;
                float desiredVy = dy * invD * spd;
                float lerpT = Math.Min(1.0f, dt * 5.2f);
                Vx += (desiredVx - Vx) * lerpT;
                Vy += (desiredVy - Vy) * lerpT;
                X += Vx * dt;
                Y += Vy * dt;

                if (Math.Abs(cp.X - CenterX) >= 42.0f && Math.Abs(Vx) >= 28.0f) {
                    SetFacingSmooth((dx < 0f) ? -1 : 1, false);
                }

                float dir = FacingLeft ? -1.0f : 1.0f;
                float nearFloorFactor = cursorNearFloor ? Math.Min(1.0f, Math.Max(0f, (floorY - Y) / 64.0f)) : 1.0f;
                float tilt = (Vy / 240.0f) * 14.0f * dir * nearFloorFactor;
                if (tilt < -14.0f) tilt = -14.0f;
                if (tilt > 14.0f) tilt = 14.0f;
                spriteRotationDeg += (tilt - spriteRotationDeg) * Math.Min(1.0f, dt * 7.0f);
            }

            if (Y < wa.Top + 12.0f) Y = wa.Top + 12.0f;
            if (Y >= floorY) {
                Y = floorY;
                Vy = 0f;
                if (cursorNearFloor) {
                    spriteRotationDeg = 0f;
                }
            }
        }

        private void StepFlyerChaseTarget(Rectangle wa, float floorY, float targetCenterX, float targetCenterY, float dt, bool isBall, BallForm ball) {
            flyWingTimer += dt;
            if (flyWingTimer >= 0.064f) {
                flyWingTimer -= 0.064f;
                int runLen = (RunFrames != null && RunFrames.Length > 0) ? RunFrames.Length : 4;
                runCycleIdx = (runCycleIdx + 1) % runLen;
            }

            float targetX = targetCenterX - (petDrawW * 0.5f);
            float targetY = targetCenterY - (OverlayMarginTop + petDrawH * 0.5f);
            if (targetY < wa.Top + 12.0f) targetY = wa.Top + 12.0f;
            if (targetY > floorY) targetY = floorY;

            float dx = targetX - X;
            float dy = targetY - Y;
            float dist = (float)Math.Sqrt(dx * dx + dy * dy);
            State = "fly_follow";

            if (dist > 46.0f) {
                float spd = Math.Max(195.0f, Math.Min(370.0f, 180.0f + dist * 0.6f));
                float invD = 1.0f / dist;
                float desiredVx = dx * invD * spd;
                float desiredVy = dy * invD * spd;
                float lerpT = Math.Min(1.0f, dt * 5.0f);
                Vx += (desiredVx - Vx) * lerpT;
                Vy += (desiredVy - Vy) * lerpT;
                X += Vx * dt;
                Y += Vy * dt;

                if (Math.Abs(targetCenterX - CenterX) >= 42.0f && Math.Abs(Vx) >= 28.0f) {
                    SetFacingSmooth((dx < 0f) ? -1 : 1, false);
                }
                float dir = FacingLeft ? -1.0f : 1.0f;
                float tilt = (Vy / 240.0f) * 14.0f * dir;
                if (tilt < -14.0f) tilt = -14.0f;
                if (tilt > 14.0f) tilt = 14.0f;
                spriteRotationDeg += (tilt - spriteRotationDeg) * Math.Min(1.0f, dt * 7.0f);
            } else if (isBall && ball != null) {
                bool grumpyKick = (Profile.Personality == "brabo");
                ball.KickByPet(CenterX, grumpyKick);
                SpawnMoveParticle();
                spriteRotationDeg = 0f;
                State = grumpyKick ? "scratch" : "happy";
                StateTimer = 0.50f;
                SpawnFloatingParticle(
                    grumpyKick ? GetSpeciesSoundAngry() : GetSpeciesSoundAction(),
                    grumpyKick ? Color.FromArgb(255, 239, 68, 68) : Color.FromArgb(255, 56, 189, 248),
                    0.68f
                );
            } else {
                flyPhase += dt * 6.0f;
                Y += (float)Math.Sin(flyPhase) * 24.0f * dt;
                dustEmitTimer += dt;
                if (dustEmitTimer >= 0.45f) {
                    dustEmitTimer = 0f;
                    SpawnFloatingParticle("\u2726", Color.FromArgb(255, 250, 204, 21), 0.65f);
                }
            }

            if (Y < wa.Top + 12.0f) Y = wa.Top + 12.0f;
            if (Y > floorY) Y = floorY;
        }

        internal void StepSimulation(BallForm ball, PreyForm prey, PetForm partner, bool followMouse, bool autoEvents, float dt) {
            if (!this.Visible) return;
            animClock += dt;
            if (facingLockTimer > 0f) {
                facingLockTimer -= dt;
                if (facingLockTimer < 0f) facingLockTimer = 0f;
            }
            if (TagCooldownSec > 0) TagCooldownSec -= dt;
            if (butterflyJumpCooldown > 0f) {
                butterflyJumpCooldown -= dt;
                if (butterflyJumpCooldown < 0f) butterflyJumpCooldown = 0f;
            }
            if (CrouchCooldown > 0f) {
                CrouchCooldown -= dt;
                if (CrouchCooldown < 0f) CrouchCooldown = 0f;
            }
            if (acrobaticCooldown > 0f) {
                acrobaticCooldown -= dt;
                if (acrobaticCooldown < 0f) acrobaticCooldown = 0f;
            }
            if (zoomiesCooldown > 0f) {
                zoomiesCooldown -= dt;
                if (zoomiesCooldown < 0f) zoomiesCooldown = 0f;
            }
            if (preyFlipCooldown > 0f) {
                preyFlipCooldown -= dt;
                if (preyFlipCooldown < 0f) preyFlipCooldown = 0f;
            }
            if (targetFlipCooldown > 0f) {
                targetFlipCooldown -= dt;
                if (targetFlipCooldown < 0f) targetFlipCooldown = 0f;
            }
            if (ChaseBallTimer > 0f) {
                ChaseBallTimer -= dt;
                if (ChaseBallTimer <= 0f) {
                    ChaseBallTimer = 0f;
                    BallInterestCooldown = 12.0f;
                }
            } else if (BallInterestCooldown > 0f) {
                BallInterestCooldown -= dt;
            }
            if (petCooldownTimer > 0) {
                petCooldownTimer -= dt;
                if (petCooldownTimer <= 0) recentPetsCount = 0;
            }

            UpdateParticles(dt);

            Rectangle wa = Screen.PrimaryScreen.WorkingArea;
            float floorY = GroundY;

            if (Dragging && dragMoved) {
                RenderFrame(false);
                return;
            }

            // MODO COCHILO (SLEEP): completamente calmo, sem tédio, sem distrações automáticas
            if (State == "sleep") {
                Vx = 0f;
                Vy = 0f;
                hopOffsetY = 0f;
                strideBobOffsetY = 0f;
                spriteRotationDeg = 0f;
                if (IsAquatic()) {
                    swimPhase += dt * 1.1f;
                    Y = swimBaseY + (float)Math.Sin(swimPhase) * 5.0f;
                } else {
                    Y = floorY;
                }
                StateTimer -= dt;
                sleepElapsedSec += dt;

                // Respiração calma entre sleep1 e sleep2 (~0.85s)
                sleepBreathTimer += dt;
                if (sleepBreathTimer >= 0.85f) {
                    sleepBreathTimer -= 0.85f;
                    sleepBreathFrame = (sleepBreathFrame == 1) ? 2 : 1;
                }

                // Partículas "Zzz" suaves a cada ~1.5s
                zzzTimer += dt;
                float zzzInterval = (Profile.Personality == "preguicoso" && sleepElapsedSec > 3.0f) ? 1.85f : 1.5f;
                if (zzzTimer >= zzzInterval) {
                    zzzTimer -= zzzInterval;
                    SpawnFloatingParticle("Zzz", Color.FromArgb(255, 148, 163, 184), 1.15f);
                    if (IsAquatic()) SpawnBubbleParticle();
                }

                // Ao acordar naturalmente, faz transição suave por stretch1/stretch2 antes de voltar a andar
                if (StateTimer <= 0f) {
                    wakeToWalk = true;
                    State = "stretch";
                    StateTimer = 1.6f;
                }

                RenderFrame(false);
                return;
            }

            // MODO TRUQUE EXCLUSIVO (CUSTOM_ACTION): todos os 7 motionTypes
            if (State == "custom_action" && activeCustomAction != null) {
                strideBobOffsetY = 0f;
                StepCustomActionMotion(wa, floorY, dt);
                RenderFrame(false);
                return;
            }

            // Medidor de irritação ao deixar cursor parado sobre pet brabo
            if (Profile.Personality == "brabo" && !Dragging && State != "nap_together" && State != "meet_nap") {
                Point cp = Cursor.Position;
                bool cursorOverPet = (cp.X >= X + 16 && cp.X <= X + petDrawW - 16 && cp.Y >= Y + OverlayMarginTop && cp.Y <= Y + OverlayMarginTop + petDrawH);
                if (cursorOverPet) {
                    hoverTimer += dt;
                    if (hoverTimer >= 1.1f && State != "hiss" && State != "bite" && State != "scratch") {
                        hoverTimer = 0f;
                        irritationMeter += 35;
                        if (irritationMeter >= 70) {
                            TriggerGrumpyOutburst();
                        } else {
                            State = "hiss";
                            StateTimer = 0.72f;
                            SpawnFloatingParticle(GetSpeciesSoundAngry(), Color.FromArgb(255, 239, 68, 68), 0.72f);
                        }
                    }
                } else {
                    hoverTimer = 0f;
                    irritationDecayTimer += dt;
                    if (irritationDecayTimer >= 0.4f) {
                        irritationDecayTimer = 0f;
                        if (irritationMeter > 0) irritationMeter--;
                    }
                }
            }

            // MODO AQUÁTICO 100% SEM GRAVIDADE
            if (IsAquatic()) {
                strideBobOffsetY = 0f;
                StepAquaticSimulation(ball, prey, wa, followMouse, autoEvents, controller.SwimFullScreen, dt);
                if (X < wa.Left) { X = wa.Left; FacingLeft = false; }
                if (X > wa.Right - petDrawW) { X = wa.Right - petDrawW; FacingLeft = true; }
                RenderFrame(false);
                return;
            }

            // PRIORIDADE AÉREA PARA TODOS OS VOADORES (flyer) — ANTES DE GRAVIDADE / QUEDA!
            if (IsFlyer()) {
                bool canInterruptAir = (!IsShortReactionState() || StateTimer <= 0f) &&
                    State != "meet_nap" && State != "nap_together" && State != "tag" && State != "tumble";

                // 0. Pega-pega em dupla voando com suavidade
                if (State == "tag" && partner != null && partner.Visible && partner.State != "sleep" && partner.State != "meet_nap" && partner.State != "nap_together") {
                    strideBobOffsetY = 0f;
                    StepDuoTag(partner, wa, dt);
                    if (X < wa.Left) { X = wa.Left; SetFacingSmooth(1, true); }
                    if (X > wa.Right - petDrawW) { X = wa.Right - petDrawW; SetFacingSmooth(-1, true); }
                    RenderFrame(false);
                    return;
                }

                // 1. Caçar brinquedo / presa voando sempre que estiver acima do chão
                if (canInterruptAir) {
                    if (prey != null && prey.Visible && (prey.PreyKind == "butterfly" || prey.Y < wa.Bottom - 80.0f || Y < floorY - 5.0f)) {
                        strideBobOffsetY = 0f;
                        StepFlyerChaseTarget(wa, floorY, prey.X + prey.PreyWidth * 0.5f, prey.Y + 20.0f, dt, false, null);
                        if (X < wa.Left) { X = wa.Left; SetFacingSmooth(1, true); }
                        if (X > wa.Right - petDrawW) { X = wa.Right - petDrawW; SetFacingSmooth(-1, true); }
                        RenderFrame(false);
                        return;
                    }
                    if (ShouldChaseBall(ball) && (ball.Y < wa.Bottom - ball.BallSize - 32.0f || Y < floorY - 5.0f)) {
                        strideBobOffsetY = 0f;
                        StepFlyerChaseTarget(wa, floorY, ball.X + ball.BallSize * 0.5f, ball.Y + ball.BallSize * 0.5f, dt, true, ball);
                        if (X < wa.Left) { X = wa.Left; SetFacingSmooth(1, true); }
                        if (X > wa.Right - petDrawW) { X = wa.Right - petDrawW; SetFacingSmooth(-1, true); }
                        RenderFrame(false);
                        return;
                    }
                }

                // 2. Seguir o mouse voando ANTES de State == "fall" ou Y < floorY - 1f
                if (followMouse && canInterruptAir) {
                    Point cp = Cursor.Position;
                    if (cp.Y < floorY - 26.0f || Y < floorY - 5.0f) {
                        strideBobOffsetY = 0f;
                        StepFlyerFollowMouse(wa, floorY, cp, dt);
                        if (X < wa.Left) { X = wa.Left; SetFacingSmooth(1, true); }
                        if (X > wa.Right - petDrawW) { X = wa.Right - petDrawW; SetFacingSmooth(-1, true); }
                        RenderFrame(false);
                        return;
                    }
                }

                // 3. Voo livre pela tela inteira e pouso suave diagonal
                if (State == "fly_roam") {
                    strideBobOffsetY = 0f;
                    StepFlyRoam(wa, floorY, dt);
                    if (X < wa.Left) { X = wa.Left; SetFacingSmooth(1, true); }
                    if (X > wa.Right - petDrawW) { X = wa.Right - petDrawW; SetFacingSmooth(-1, true); }
                    RenderFrame(false);
                    return;
                }
                if (State == "fly_land") {
                    strideBobOffsetY = 0f;
                    StepFlyLand(wa, floorY, dt);
                    if (X < wa.Left) { X = wa.Left; SetFacingSmooth(1, true); }
                    if (X > wa.Right - petDrawW) { X = wa.Right - petDrawW; SetFacingSmooth(-1, true); }
                    RenderFrame(false);
                    return;
                }
            }

            // Gravidade e queda (voadores descem flutuando com gravidade reduzida e deriva senoidal)
            if (State == "fall" || Y < floorY - 1.0f || Vy < 0) {
                hopOffsetY = 0f;
                strideBobOffsetY = 0f;
                if (IsFlyer() && State != "jump" && State != "flip" && State != "spin_jump") {
                    fallDriftClock += dt;
                    flyWingTimer += dt;
                    if (flyWingTimer >= 0.068f) {
                        flyWingTimer -= 0.068f;
                        int runLen = (RunFrames != null && RunFrames.Length > 0) ? RunFrames.Length : 4;
                        runCycleIdx = (runCycleIdx + 1) % runLen;
                    }
                    Vy = Math.Min(140.0f, Vy + 240.0f * dt);
                    float driftVx = (float)Math.Sin(fallDriftClock * 6.5f) * 38.0f;
                    X += driftVx * dt;
                    Y += Vy * dt;
                    float fallTilt = (float)Math.Sin(fallDriftClock * 6.5f) * 8.0f;
                    spriteRotationDeg += (fallTilt - spriteRotationDeg) * Math.Min(1.0f, dt * 6.0f);
                } else {
                    float grav = 1650.0f;
                    if (State == "fall" && IsCrawler()) {
                        grav = 1650.0f * 0.45f;
                    }
                    Vy += grav * dt;
                    if (State == "fall" && IsCrawler() && Vy > 300.0f) Vy = 300.0f;
                    Y += Vy * dt;
                    X += Vx * dt;
                }
                // Acerto real no ar na borboleta durante o salto
                if ((State == "jump" || State == "spin_jump" || Vy < 0f) &&
                    prey != null && prey.Visible && prey.PreyKind == "butterfly" && !butterflySwatRewardPending) {
                    float petMidX = CenterX;
                    float petMidY = Y + OverlayMarginTop + (petDrawH * 0.5f);
                    float preyMidX = prey.X + (prey.PreyWidth * 0.5f);
                    float preyMidY = prey.Y + (prey.PreyHeight * 0.5f);
                    float sdx = preyMidX - petMidX;
                    float sdy = preyMidY - petMidY;
                    float dist = (float)Math.Sqrt(sdx * sdx + sdy * sdy);
                    if (dist < 62.0f) {
                        butterflySwatRewardPending = true;
                        prey.OnSwatted(FacingLeft ? -1 : 1);
                        SpawnFloatingParticle("\u2726", Color.FromArgb(255, 250, 204, 21), 0.75f);
                        SpawnFloatingParticle("\u2665", Color.FromArgb(255, 244, 63, 94), 0.85f);
                    }
                }
                if (Y >= floorY) {
                    Y = floorY;
                    Vy = 0;
                    Vx = 0;
                    spriteRotationDeg = 0f;
                    if (State == "fall" || State == "grab") {
                        butterflySwatRewardPending = false;
                        OnLandedFromDrop();
                    } else if (State == "jump" || State == "flip" || State == "spin_jump") {
                        SpawnMoveParticle();
                        if (butterflySwatRewardPending) {
                            butterflySwatRewardPending = false;
                            EnterHappyPose("happy3", 0.95f);
                        } else {
                            State = "walk";
                            StateTimer = 1.4f;
                        }
                    }
                }
            } else {
                spriteRotationDeg = 0f;
                // Medidor de tédio -> Bater / arranhar a tela
                float boredomLimit = 23.0f;
                if (Profile.Personality == "carinhoso") boredomLimit = 15.5f;
                else if (Profile.Personality == "preguicoso") boredomLimit = 33.0f;
                else if (Profile.Personality == "eletrico") boredomLimit = 19.0f;

                if (autoEvents && State != "meet_nap" && State != "nap_together" && State != "tag" && State != "tumble" && State != "screen_tap") {
                    boredomTimer += dt;
                    if (boredomTimer >= boredomLimit) {
                        boredomTimer = 0f;
                        TriggerScreenTap();
                    }
                }

                // Se o parceiro ficou oculto durante atividade em dupla, volta suavemente para idle
                if ((State == "meet_nap" || State == "nap_together" || State == "tag" || State == "tumble") &&
                    (partner == null || !partner.Visible)) {
                    State = "idle";
                    StateTimer = 0.8f;
                    DuoNapReady = false;
                }

                // Prioridade de comportamento no chão:
                // 1) Estados curtos de reação e personalidade (happy, hiss, bite, scratch, stretch, lunge, purr_rub, knead, beg_hug, yawn, loaf, drowsy_sit)
                if (IsShortReactionState() && StateTimer > 0f) {
                    StateTimer -= dt;
                    if (State == "lunge") {
                        X += Vx * dt;
                        Vx *= (float)Math.Pow(0.20, dt);
                        strideBobOffsetY = 0f;
                    } else {
                        StepGroundVelocity(0f, false, dt);
                        UpdateHopCurve(dt, false, false);
                    }
                    if (State == "purr_rub" || State == "knead" || State == "beg_hug") {
                        personalityParticleTimer += dt;
                        if (personalityParticleTimer >= 0.65f) {
                            personalityParticleTimer = 0f;
                            SpawnFloatingParticle("\u2665", Color.FromArgb(255, 244, 63, 94), 0.92f);
                        }
                    } else if (State == "drowsy_sit" || State == "loaf") {
                        personalityParticleTimer += dt;
                        if (personalityParticleTimer >= 1.6f) {
                            personalityParticleTimer = 0f;
                            SpawnFloatingParticle("z..", Color.FromArgb(255, 148, 163, 184), 0.95f);
                        }
                    }
                    if (StateTimer <= 0f) {
                        Vx = 0f;
                        strideBobOffsetY = 0f;
                        if (State == "yawn" && pendingNapSec > 0f) {
                            float nextNap = pendingNapSec;
                            pendingNapSec = 0f;
                            State = "sleep";
                            StateTimer = nextNap;
                            sleepBreathTimer = 0f;
                            sleepBreathFrame = 1;
                            sleepElapsedSec = 0f;
                            zzzTimer = 0.25f;
                            SpawnFloatingParticle("Zzz", Color.FromArgb(255, 148, 163, 184), 1.15f);
                        } else if (wakeToWalk) {
                            wakeToWalk = false;
                            State = "walk";
                            StateTimer = 2.0f + (float)rng.NextDouble() * 1.5f;
                            FacingLeft = (rng.Next(2) == 0);
                        } else {
                            State = "idle";
                            StateTimer = 0.65f;
                        }
                    }
                } else if (State == "tumble") {
                    strideBobOffsetY = 0f;
                    StateTimer -= dt;
                    dustEmitTimer += dt;
                    if (dustEmitTimer >= 0.12f) { dustEmitTimer = 0f; SpawnMoveParticle(); }
                    if (StateTimer <= 0f) {
                        controller.OnDuoTumbleComplete(this, partner);
                    }
                } else if (State == "tag" && partner != null && partner.Visible && partner.State != "sleep" && partner.State != "meet_nap" && partner.State != "nap_together") {
                    StepDuoTag(partner, wa, dt);
                } else if (State == "meet_nap" && partner != null && partner.Visible) {
                    StepDuoMeetNap(partner, wa, dt);
                } else if (State == "nap_together" && partner != null && partner.Visible) {
                    StepDuoNapTogether(partner, dt);
                } else if (State == "screen_tap") {
                    StepGroundVelocity(0f, false, dt);
                    UpdateHopCurve(dt, false, false);
                    StateTimer -= dt;
                    tapBubbleTimer -= dt;
                    if (tapBubbleTimer <= 0f) {
                        string[] shouts = new string[] { GetSpeciesSoundTap(), "TOC TOC!", "EI!" };
                        SpawnFloatingParticle(shouts[rng.Next(shouts.Length)], Color.FromArgb(255, 59, 130, 246), 0.85f);
                        if (Profile.Personality == "brabo") {
                            SpawnScratchMark();
                        }
                        tapBubbleTimer = 0.85f;
                    }
                    if (StateTimer <= 0f) {
                        State = "idle";
                        StateTimer = 1.0f;
                    }
                } else if (State == "zoomies") {
                    StepZoomies(wa, dt);
                } else if (prey != null && prey.Visible) {
                    StepChasePrey(prey, dt);
                } else if (ShouldChaseBall(ball)) {
                    StepChaseBall(ball, dt);
                } else if (followMouse) {
                    StepFollowMouse(dt);
                } else {
                    StepAutonomous(wa, autoEvents, dt);
                }
            }

            if (X < wa.Left) {
                X = wa.Left;
                if (Vx < 0f) Vx = 0f;
                SetFacingSmooth(1, true);
            }
            if (X > wa.Right - petDrawW) {
                X = wa.Right - petDrawW;
                if (Vx > 0f) Vx = 0f;
                SetFacingSmooth(-1, true);
            }

            RenderFrame(false);
        }

        private void StepZoomies(Rectangle wa, float dt) {
            StateTimer -= dt;
            float targetVx = FacingLeft ? -EffectiveSprintSpeed : EffectiveSprintSpeed;
            StepGroundVelocity(targetVx, true, dt);
            UpdateHopCurve(dt, true, true);

            dustEmitTimer += dt;
            if (dustEmitTimer >= 0.08f) { dustEmitTimer = 0f; SpawnMoveParticle(); }
            sparkEmitTimer += dt;
            if (sparkEmitTimer >= 0.28f) {
                sparkEmitTimer = 0f;
                SpawnFloatingParticle(rng.Next(2) == 0 ? "\u26A1" : "\u2726", Color.FromArgb(255, 250, 204, 21), 0.55f);
            }

            if (X <= wa.Left) {
                FacingLeft = false;
                SpawnMoveParticle();
            } else if (X >= wa.Right - petDrawW) {
                FacingLeft = true;
                SpawnMoveParticle();
            }
            if (StateTimer <= 0f) {
                hopOffsetY = 0f;
                strideBobOffsetY = 0f;
                EnterHappyPose("happy3", 0.9f);
            }
        }

        private void StepChaseBall(BallForm ball, float dt) {
            float ballCenterX = ball.X + (ball.BallSize / 2.0f);
            float dx = ballCenterX - CenterX;
            if (Math.Abs(dx) > 36.0f) {
                UpdateFacingWithDeadzone(dx, 32.0f, 0.32f);
                bool run = Math.Abs(dx) > 120.0f;
                float spd = run ? EffectiveRunSpeed : EffectiveWalkSpeed;
                float targetVx = (dx < 0 ? -spd : spd);
                State = run ? "run" : "walk";
                StepGroundVelocity(targetVx, run, dt);
                UpdateHopCurve(dt, true, run);
                if (run) {
                    dustEmitTimer += dt;
                    if (dustEmitTimer >= 0.12f) { dustEmitTimer = 0f; SpawnMoveParticle(); }
                }
            } else if (ball.Y >= Screen.PrimaryScreen.WorkingArea.Bottom - 120) {
                StepGroundVelocity(0f, false, dt);
                UpdateHopCurve(dt, false, false);
                bool grumpyKick = (Profile.Personality == "brabo");
                ball.KickByPet(CenterX, grumpyKick);
                SpawnMoveParticle();
                if (grumpyKick) {
                    State = "scratch";
                    StateTimer = 0.52f;
                    SpawnFloatingParticle(GetSpeciesSoundAngry(), Color.FromArgb(255, 239, 68, 68), 0.68f);
                } else {
                    EnterHappyPose("happy3", 0.65f);
                    SpawnFloatingParticle(GetSpeciesSoundAction(), Color.FromArgb(255, 37, 99, 235), 0.60f);
                }
            } else {
                StepGroundVelocity(0f, false, dt);
                UpdateHopCurve(dt, false, false);
                State = "curious";
            }
        }

        private void StepChasePrey(PreyForm prey, float dt) {
            float preyCenterX = prey.X + (prey.PreyWidth / 2.0f);
            float dx = preyCenterX - CenterX;

            if (prey.PreyKind == "butterfly") {
                float absDx = Math.Abs(dx);
                // 1. Zona morta de direção (anti-vibração): só vira com |dx| > 32px e cooldown zerado
                if (absDx > 32.0f && preyFlipCooldown <= 0f) {
                    int desiredFacing = (dx < 0f) ? -1 : 1;
                    if (desiredFacing != Facing && facingLockTimer <= 0f) {
                        SetFacingSmooth(desiredFacing, false);
                        preyFlipCooldown = 0.32f;
                    }
                }

                // 2. Agachamento curto (0.22s) e salto limpo com cooldown de 1.65s anti-loop
                if (State == "crouch") {
                    StepGroundVelocity(0f, false, dt);
                    UpdateHopCurve(dt, false, false);
                    StateTimer -= dt;
                    if (StateTimer <= 0f) {
                        if (IsFlyer() && controller.FlyFreeEnabled) {
                            butterflyJumpCooldown = 1.65f;
                            TriggerFlyRoam();
                        } else if (SpeciesProfile != null && !SpeciesProfile.CanJumpHigh) {
                            butterflyJumpCooldown = 1.65f;
                            TriggerJump();
                        } else {
                            Vy = -430.0f;
                            float pounceDir = (absDx > 6.0f) ? (dx < 0f ? -1.0f : 1.0f) : (FacingLeft ? -1.0f : 1.0f);
                            Vx = pounceDir * Math.Min(110.0f, Math.Max(45.0f, absDx * 1.4f));
                            butterflyJumpCooldown = 1.65f;
                            butterflySwatRewardPending = false;
                            State = (Profile.Personality == "eletrico") ? "spin_jump" : "jump";
                            StateTimer = 0.65f;
                            SpawnMoveParticle();
                            SpawnFloatingParticle("\u2726", Color.FromArgb(255, 250, 204, 21), 0.55f);
                        }
                    }
                    return;
                }

                // 3. Só inicia "crouch" se perto (|dx| < 65px), cooldown zerado e apoiado no chão
                if (absDx < 65.0f && butterflyJumpCooldown <= 0f && Y >= GroundY - 2.0f) {
                    if (CrouchCooldown <= 0f) {
                        StepGroundVelocity(0f, false, dt);
                        UpdateHopCurve(dt, false, false);
                        State = "crouch";
                        StateTimer = 0.22f;
                        CrouchCooldown = 1.65f;
                        return;
                    }
                }

                // 4. Durante o cooldown ou longe da borboleta, acompanha andando/correndo sem travar
                if (absDx <= 32.0f) {
                    StepGroundVelocity(0f, false, dt);
                    UpdateHopCurve(dt, false, false);
                    State = "idle";
                } else {
                    bool run = absDx > 130.0f;
                    float spd = run ? (EffectiveRunSpeed * 0.85f) : EffectiveWalkSpeed;
                    float targetVx = (dx < 0f ? -spd : spd);
                    State = run ? "run" : "walk";
                    StepGroundVelocity(targetVx, run, dt);
                    UpdateHopCurve(dt, true, run);
                }
            } else {
                UpdateFacingWithDeadzone(dx, 32.0f, 0.32f);
                if (Profile.Personality == "eletrico" && Math.Abs(dx) > 130.0f && Math.Abs(dx) < 210.0f && State != "stalk" && CrouchCooldown <= 0f && rng.Next(65) == 0) {
                    State = "stalk";
                    StateTimer = 0.42f;
                    CrouchCooldown = 1.4f;
                    return;
                }
                if (State == "stalk" && StateTimer > 0f) {
                    StateTimer -= dt;
                    float targetSneakVx = (dx < 0 ? -70.0f : 70.0f);
                    StepGroundVelocity(targetSneakVx, false, dt);
                    return;
                }
                if (Math.Abs(dx) > 42.0f) {
                    float targetVx = (dx < 0 ? -EffectiveRunSpeed : EffectiveRunSpeed);
                    State = "run";
                    StepGroundVelocity(targetVx, true, dt);
                    UpdateHopCurve(dt, true, true);
                    dustEmitTimer += dt;
                    if (dustEmitTimer >= 0.11f) { dustEmitTimer = 0f; SpawnMoveParticle(); }
                } else if (CrouchCooldown <= 0f && Y >= GroundY - 2.0f) {
                    StepGroundVelocity(0f, false, dt);
                    CrouchCooldown = 1.35f;
                    if (SpeciesProfile != null && !SpeciesProfile.CanJumpHigh) {
                        TriggerJump();
                    } else {
                        Vy = -480.0f;
                        State = "jump";
                        StateTimer = 0.52f;
                        SpawnFloatingParticle(GetSpeciesSoundAction(), Color.FromArgb(255, 249, 115, 22), 0.55f);
                    }
                } else {
                    StepGroundVelocity(0f, false, dt);
                    UpdateHopCurve(dt, false, false);
                    State = "curious";
                }
            }
        }

        private void StepDuoTag(PetForm partner, Rectangle wa, float dt) {
            StateTimer -= dt;
            float dx = partner.CenterX - CenterX;
            float catchDist = Math.Max(44.0f, (petDrawW + partner.PetW) * 0.35f);

            if (IsTagChaser) {
                float chaseSpeed = EffectiveRunSpeed * 1.18f;
                if (IsFlyer()) {
                    flyWingTimer += dt;
                    if (flyWingTimer >= 0.064f) {
                        flyWingTimer -= 0.064f;
                        int runLen = (RunFrames != null && RunFrames.Length > 0) ? RunFrames.Length : 4;
                        runCycleIdx = (runCycleIdx + 1) % runLen;
                    }
                    float desiredY = Math.Max(wa.Top + 32.0f, Math.Min(GroundY, partner.Y - 14.0f));
                    float dy = desiredY - Y;
                    float dist = (float)Math.Sqrt(dx * dx + dy * dy);
                    float invD = (dist > 1.0f) ? (1.0f / dist) : 0f;
                    float desiredVx = dx * invD * chaseSpeed;
                    float desiredVy = dy * invD * chaseSpeed;
                    float lerpT = Math.Min(1.0f, dt * 8.5f);
                    Vx += (desiredVx - Vx) * lerpT;
                    Vy += (desiredVy - Vy) * lerpT;
                    X += Vx * dt;
                    Y += Vy * dt;
                    if (Math.Abs(dx) >= 32.0f && Math.Abs(Vx) >= 28.0f) {
                        SetFacingSmooth((dx < 0f) ? -1 : 1, false);
                    }
                    float tilt = (Vy / 240.0f) * 12.0f * (FacingLeft ? -1.0f : 1.0f);
                    if (tilt < -12.0f) tilt = -12.0f;
                    if (tilt > 12.0f) tilt = 12.0f;
                    spriteRotationDeg += (tilt - spriteRotationDeg) * Math.Min(1.0f, dt * 7.0f);
                } else {
                    if (Math.Abs(dx) >= 32.0f) {
                        SetFacingSmooth((dx < 0f) ? -1 : 1, false);
                    }
                    float targetVx = (dx < 0f) ? -chaseSpeed : chaseSpeed;
                    StepGroundVelocity(targetVx, true, dt);
                    UpdateHopCurve(dt, true, true);
                }
                dustEmitTimer += dt;
                if (dustEmitTimer >= 0.11f) { dustEmitTimer = 0f; SpawnMoveParticle(); }

                float verticalGap = Math.Abs((Y + petDrawH * 0.5f) - (partner.Y + partner.PetH * 0.5f));
                if (TagCooldownSec <= 0f && Math.Abs(dx) < catchDist && verticalGap < Math.Max(52.0f, (petDrawH + partner.PetH) * 0.42f)) {
                    controller.TriggerDuoTumbleCatch(this, partner);
                    return;
                }
            } else {
                float fleeDir = (dx >= 0f) ? -1.0f : 1.0f;
                bool nearLeftEdge = (X < wa.Left + 110.0f);
                bool nearRightEdge = (X > wa.Right - petDrawW - 110.0f);
                if (nearLeftEdge || nearRightEdge) {
                    float screenCenterX = wa.Left + (wa.Width * 0.5f);
                    fleeDir = (screenCenterX >= CenterX) ? 1.0f : -1.0f;
                    if (!IsFlyer() && !IsAquatic() && Y >= GroundY - 2.0f && (SpeciesProfile == null || SpeciesProfile.CanJumpHigh)) {
                        Vy = -410.0f;
                        SpawnMoveParticle();
                    }
                }
                float fleeSpeed = EffectiveRunSpeed * 0.96f;
                if (IsFlyer()) {
                    flyPhase += dt * 4.2f;
                    flyWingTimer += dt;
                    if (flyWingTimer >= 0.064f) {
                        flyWingTimer -= 0.064f;
                        int runLen = (RunFrames != null && RunFrames.Length > 0) ? RunFrames.Length : 4;
                        runCycleIdx = (runCycleIdx + 1) % runLen;
                    }
                    float desiredVx = fleeDir * fleeSpeed;
                    float hoverY = Math.Max(wa.Top + 48.0f, GroundY - 120.0f) + (float)Math.Sin(flyPhase) * 26.0f;
                    float desiredVy = (hoverY - Y) * 2.4f;
                    float lerpT = Math.Min(1.0f, dt * 8.5f);
                    Vx += (desiredVx - Vx) * lerpT;
                    Vy += (desiredVy - Vy) * lerpT;
                    X += Vx * dt;
                    Y += Vy * dt;
                    if (nearLeftEdge || nearRightEdge || Math.Abs(Vx) >= 28.0f) {
                        SetFacingSmooth((fleeDir < 0f) ? -1 : 1, nearLeftEdge || nearRightEdge);
                    }
                    float tilt = (Vy / 240.0f) * 12.0f * (FacingLeft ? -1.0f : 1.0f);
                    if (tilt < -12.0f) tilt = -12.0f;
                    if (tilt > 12.0f) tilt = 12.0f;
                    spriteRotationDeg += (tilt - spriteRotationDeg) * Math.Min(1.0f, dt * 7.0f);
                } else {
                    SetFacingSmooth((fleeDir < 0f) ? -1 : 1, nearLeftEdge || nearRightEdge);
                    float targetVx = fleeDir * fleeSpeed;
                    StepGroundVelocity(targetVx, true, dt);
                    UpdateHopCurve(dt, true, true);
                }
                dustEmitTimer += dt;
                if (dustEmitTimer >= 0.13f) { dustEmitTimer = 0f; SpawnMoveParticle(); }
            }

            if (StateTimer <= 0f) {
                controller.FinishDuoTag();
            }
        }

        private void StepDuoMeetNap(PetForm partner, Rectangle wa, float dt) {
            // Sub-fase 1 ("approaching"): caminha normalmente até cuddleTargetX sem deslizar dormindo
            StateTimer -= dt;
            float offset = WinW * 0.24f;
            float cuddleTargetX = controller.DuoNapTargetX + (DuoNapSide * offset);
            float minCenterX = wa.Left + (petDrawW * 0.5f) + 8.0f;
            float maxCenterX = wa.Right - (petDrawW * 0.5f) - 8.0f;
            if (cuddleTargetX < minCenterX) cuddleTargetX = minCenterX;
            if (cuddleTargetX > maxCenterX) cuddleTargetX = maxCenterX;

            float dx = cuddleTargetX - CenterX;
            if (Math.Abs(dx) > 14.0f) {
                DuoNapReady = false;
                SetFacingSmooth((dx < 0f) ? -1 : 1, false);
                float targetVx = (dx < 0f ? -EffectiveWalkSpeed : EffectiveWalkSpeed);
                StepGroundVelocity(targetVx, false, dt);
                UpdateHopCurve(dt, true, false);
            } else {
                StepGroundVelocity(0f, false, dt);
                UpdateHopCurve(dt, false, false);
                if (Math.Abs(Vx) <= 4.0f) {
                    X = cuddleTargetX - (petDrawW * 0.5f);
                    Vx = 0f;
                    Vy = 0f;
                    strideBobOffsetY = 0f;
                    DuoNapReady = true;
                    SetFacingSmooth((partner.CenterX < CenterX) ? -1 : 1, true);
                }
            }

            if ((DuoNapReady && partner.DuoNapReady && Math.Abs(Vx) < 1.0f && Math.Abs(partner.Vx) < 1.0f) ||
                StateTimer <= 0f || partner.StateTimer <= 0f) {
                controller.BeginDuoNapTogether();
            }
        }

        private void StepDuoNapTogether(PetForm partner, float dt) {
            // Sub-fase 2 ("sleeping"): 100% imóvel no chão, alternando sleep1/sleep2 a cada ~0.90s
            UpdateHopCurve(dt, false, false);
            Vx = 0f;
            Vy = 0f;
            strideBobOffsetY = 0f;
            hopOffsetY = 0f;
            if (!IsAquatic()) {
                Y = GroundY;
            }
            StateTimer -= dt;
            SetFacingSmooth((partner.CenterX < CenterX) ? -1 : 1, true);

            sleepBreathTimer += dt;
            if (sleepBreathTimer >= 0.90f) {
                sleepBreathTimer -= 0.90f;
                sleepBreathFrame = (sleepBreathFrame == 1) ? 2 : 1;
            }
            zzzTimer += dt;
            if (zzzTimer >= 1.5f) {
                zzzTimer -= 1.5f;
                bool heart = (rng.Next(3) == 0);
                SpawnFloatingParticle(heart ? "\u2665" : "Zzz",
                    heart ? Color.FromArgb(255, 244, 63, 94) : Color.FromArgb(255, 148, 163, 184), 1.15f);
            }

            if (StateTimer <= 0f) {
                controller.WakeBothFromNap();
            }
        }

        private void StepFollowMouse(float dt) {
            Point cp = Cursor.Position;
            float dx = cp.X - CenterX;
            if (Math.Abs(dx) > 32.0f) {
                UpdateFacingWithDeadzone(dx, 32.0f, 0.32f);
                bool run = Math.Abs(dx) > 180.0f;
                float spd = run ? EffectiveRunSpeed : EffectiveWalkSpeed;
                float targetVx = (dx < 0 ? -spd : spd);
                State = run ? "run" : "walk";
                StepGroundVelocity(targetVx, run, dt);
                UpdateHopCurve(dt, true, run);
                if (run) {
                    dustEmitTimer += dt;
                    if (dustEmitTimer >= 0.12f) { dustEmitTimer = 0f; SpawnMoveParticle(); }
                }
            } else {
                StepGroundVelocity(0f, false, dt);
                UpdateHopCurve(dt, false, false);
                if (Profile.Personality == "brabo") {
                    State = "hiss";
                    StateTimer = 0f;
                } else {
                    EnterHappyPose("happy3", 0f);
                }
                if (Profile.Personality == "carinhoso") {
                    sparkEmitTimer += dt;
                    if (sparkEmitTimer >= 0.9f) {
                        sparkEmitTimer = 0f;
                        SpawnFloatingParticle(GetSpeciesSoundHappy(), Color.FromArgb(255, 244, 63, 94), 0.85f);
                    }
                }
            }
        }

        private void StepAutonomous(Rectangle wa, bool autoEvents, float dt) {
            if (StateTimer > 0f) {
                StateTimer -= dt;
                if (State == "walk") {
                    float targetVx = FacingLeft ? -EffectiveWalkSpeed : EffectiveWalkSpeed;
                    StepGroundVelocity(targetVx, false, dt);
                    UpdateHopCurve(dt, true, false);
                    if (X <= wa.Left + 8) FacingLeft = false;
                    if (X >= wa.Right - petDrawW - 8) FacingLeft = true;
                } else if (State == "run" || State == "sprint") {
                    float spd = (State == "sprint") ? EffectiveSprintSpeed : EffectiveRunSpeed;
                    float targetVx = FacingLeft ? -spd : spd;
                    StepGroundVelocity(targetVx, true, dt);
                    UpdateHopCurve(dt, true, true);
                    dustEmitTimer += dt;
                    if (dustEmitTimer >= 0.11f) { dustEmitTimer = 0f; SpawnMoveParticle(); }
                    if (X <= wa.Left + 8) FacingLeft = false;
                    if (X >= wa.Right - petDrawW - 8) FacingLeft = true;
                } else {
                    // Desaceleração suave até parar ao sentar ou descansar
                    StepGroundVelocity(0f, false, dt);
                    UpdateHopCurve(dt, false, false);
                }
                return;
            }

            PickAutonomousBehavior(autoEvents);
        }

        private void PickAutonomousBehavior(bool autoEvents) {
            if (wakeToWalk) {
                wakeToWalk = false;
                State = "walk";
                StateTimer = 2.0f + (float)rng.NextDouble() * 1.5f;
                FacingLeft = (rng.Next(2) == 0);
                return;
            }

            // ~20% de chance autônoma de executar um truque exclusivo do pedido
            if (CustomActions != null && CustomActions.Count > 0 && rng.Next(100) < 20) {
                CustomActionDef picked = CustomActions[rng.Next(CustomActions.Count)];
                TriggerCustomAction(picked);
                return;
            }

            // Aves/voadores: ~60% pousado/andando na barra de tarefas e ~40% decolando em voo livre
            if (IsFlyer() && controller.FlyFreeEnabled && rng.Next(100) < 38) {
                TriggerFlyRoam();
                return;
            }

            // Próximo estado ponderado pela personalidade (com suporte real aos 4 packs de personalidade quando presentes)
            int roll = rng.Next(100);
            if (Profile.Personality == "preguicoso") {
                if (roll < 38) { TriggerNap(6.5f + (float)rng.NextDouble() * 4.5f); }
                else if (roll < 52 && HasSprite("loaf")) { State = "loaf"; StateTimer = 4.2f + (float)rng.NextDouble() * 2.4f; personalityParticleTimer = 0f; }
                else if (roll < 64 && HasSprite("drowsy_sit")) { State = "drowsy_sit"; StateTimer = 3.2f + (float)rng.NextDouble() * 2.0f; personalityParticleTimer = 0f; }
                else if (roll < 74) { State = "stretch"; StateTimer = 1.6f + (float)rng.NextDouble() * 0.8f; }
                else if (roll < 90) { State = "walk"; StateTimer = 2.0f + (float)rng.NextDouble() * 1.8f; FacingLeft = (rng.Next(2) == 0); }
                else { EnterIdlePose(2.0f + (float)rng.NextDouble() * 1.4f); }
            } else if (Profile.Personality == "eletrico") {
                // Pausa de respiro obrigatória após zoomies, corrida ou pirueta (evita ritmo frenético)
                if (eletricoNeedBreather) {
                    eletricoNeedBreather = false;
                    lastAutonomousAction = "breather";
                    if (roll < 35 && HasSprite("stretch1")) {
                        State = "stretch";
                        StateTimer = 1.8f + (float)rng.NextDouble() * 0.9f;
                    } else if (roll < 60 && HasSprite("stalk")) {
                        State = "stalk";
                        StateTimer = 1.8f + (float)rng.NextDouble() * 1.0f;
                    } else {
                        EnterIdlePose(2.4f + (float)rng.NextDouble() * 1.6f);
                    }
                } else if (autoEvents && roll < 10 && zoomiesCooldown <= 0f && lastAutonomousAction != "zoomies") {
                    lastAutonomousAction = "zoomies";
                    TriggerZoomies();
                } else if (roll < 22 && HasSprite("stalk") && lastAutonomousAction != "stalk") {
                    lastAutonomousAction = "stalk";
                    State = "stalk";
                    StateTimer = 1.8f + (float)rng.NextDouble() * 1.0f;
                } else if (roll < 42 && lastAutonomousAction != "run") {
                    lastAutonomousAction = "run";
                    eletricoNeedBreather = true;
                    State = "run";
                    StateTimer = 2.2f + (float)rng.NextDouble() * 1.6f;
                    FacingLeft = (rng.Next(2) == 0);
                } else if (roll < 70) {
                    lastAutonomousAction = "walk";
                    State = "walk";
                    StateTimer = 2.4f + (float)rng.NextDouble() * 2.0f;
                    FacingLeft = (rng.Next(2) == 0);
                } else if (roll < 78 && acrobaticCooldown <= 0f && lastAutonomousAction != "flip") {
                    lastAutonomousAction = "flip";
                    TriggerAcrobaticFlip();
                } else if (roll < 88) {
                    lastAutonomousAction = "nap";
                    TriggerNap(3.5f + (float)rng.NextDouble() * 2.0f);
                } else {
                    lastAutonomousAction = "idle";
                    EnterIdlePose(2.2f + (float)rng.NextDouble() * 1.6f);
                }
            } else if (Profile.Personality == "carinhoso") {
                if (roll < 34) { State = "walk"; StateTimer = 2.0f + (float)rng.NextDouble() * 2.0f; FacingLeft = (rng.Next(2) == 0); }
                else if (roll < 46 && (HasSprite("knead1") || HasSprite("knead2"))) { State = "knead"; StateTimer = 2.5f + (float)rng.NextDouble() * 1.0f; personalityParticleTimer = 0f; SpawnFloatingParticle("\u2665", Color.FromArgb(255, 244, 63, 94), 0.95f); }
                else if (roll < 56 && HasSprite("purr_rub")) { State = "purr_rub"; StateTimer = 2.2f + (float)rng.NextDouble() * 0.9f; personalityParticleTimer = 0f; SpawnFloatingParticle("\u2665", Color.FromArgb(255, 244, 63, 94), 0.95f); }
                else if (roll < 64 && HasSprite("beg_hug")) { State = "beg_hug"; StateTimer = 2.0f + (float)rng.NextDouble() * 0.8f; personalityParticleTimer = 0f; SpawnFloatingParticle("\u2665", Color.FromArgb(255, 244, 63, 94), 0.95f); }
                else if (roll < 76) { EnterHappyPose("happy3", 2.0f + (float)rng.NextDouble() * 1.2f); SpawnFloatingParticle(GetSpeciesSoundHappy(), Color.FromArgb(255, 244, 63, 94), 0.95f); }
                else if (roll < 88) { EnterIdlePose(2.0f + (float)rng.NextDouble() * 1.4f); }
                else { TriggerNap(4.0f + (float)rng.NextDouble() * 2.5f); }
            } else {
                // brabo
                if (roll < 38) { State = "walk"; StateTimer = 1.8f + (float)rng.NextDouble() * 2.0f; FacingLeft = (rng.Next(2) == 0); }
                else if (roll < 56) { EnterIdlePose(2.0f + (float)rng.NextDouble() * 1.4f); }
                else if (roll < 70) { State = "stretch"; StateTimer = 1.4f + (float)rng.NextDouble() * 0.7f; }
                else if (roll < 86) { State = "run"; StateTimer = 1.6f + (float)rng.NextDouble() * 1.2f; FacingLeft = (rng.Next(2) == 0); }
                else { TriggerNap(3.8f + (float)rng.NextDouble() * 2.2f); }
            }
        }

        private void UpdateParticles(float dt) {
            for (int i = particles.Count - 1; i >= 0; i--) {
                ParticleItem p = particles[i];
                p.X += p.Vx * dt;
                p.Y += p.Vy * dt;
                p.LifeSec -= dt;
                if (p.LifeSec <= 0f) particles.RemoveAt(i);
            }
            for (int i = scratches.Count - 1; i >= 0; i--) {
                scratches[i].LifeSec -= dt;
                if (scratches[i].LifeSec <= 0f) scratches.RemoveAt(i);
            }
        }

        private string GetCurrentWalkFrameKey() {
            if (WalkFrames != null && WalkFrames.Length > 0) {
                return WalkFrames[walkCycleIdx % WalkFrames.Length];
            }
            return "walk1";
        }

        private string GetCurrentRunFrameKey() {
            if (RunFrames != null && RunFrames.Length > 0) {
                return RunFrames[runCycleIdx % RunFrames.Length];
            }
            if (WalkFrames != null && WalkFrames.Length > 0) {
                return WalkFrames[runCycleIdx % WalkFrames.Length];
            }
            return string.Format("run{0}", (runCycleIdx % 4) + 1);
        }

        private string GetCurrentTapFrameKey() {
            if (TapFrames != null && TapFrames.Length > 0) {
                int tapIdx = ((int)(animClock / 0.22f)) % TapFrames.Length;
                return TapFrames[tapIdx];
            }
            int f2 = ((int)(animClock / 0.28f)) % 2 + 1;
            return string.Format("screen_tap{0}", f2);
        }

        private string ResolvePoseKey() {
            int f2 = ((int)(animClock / 0.28f)) % 2 + 1;

            if (State == "custom_action" && activeCustomAction != null) {
                if (activeCustomAction.MotionType == "fly_loop") {
                    return GetCurrentRunFrameKey();
                }
                return (customActionFrameIdx == 0) ? activeCustomAction.Frame1Key : activeCustomAction.Frame2Key;
            }
            if (State == "fly_roam" || State == "fly_land" || State == "fly_follow") return GetCurrentRunFrameKey();
            if (!IsAquatic() && Y < GroundY - 8.0f &&
                State != "fall" && State != "grab" && State != "fly_roam" &&
                State != "fly_land" && State != "fly_follow" && State != "custom_action" &&
                State != "tumble") {
                if (IsFlyer()) return GetCurrentRunFrameKey();
                if (State == "flip") return "flip";
                if (State == "spin_jump") return "spin_jump";
                return "jump";
            }
            if (State == "lunge") return (StateTimer > 0.32f) ? "stretch2" : "happy2";
            if (State == "meet_nap") return DuoNapReady ? "idle1" : GetCurrentWalkFrameKey();
            if (State == "walk") return GetCurrentWalkFrameKey();
            if (State == "run" || State == "tag") return GetCurrentRunFrameKey();
            if (State == "sprint" || State == "zoomies") {
                return (RunFrames != null && RunFrames.Length >= 2) ? GetCurrentRunFrameKey() : "sprint";
            }
            if (State == "tumble") return (((int)(animClock / 0.12f)) % 2 == 0) ? "flip" : "spin_jump";
            if (State == "sleep") {
                if (Profile.Personality == "preguicoso" && sleepElapsedSec > 3.0f && HasSprite("deep_sleep")) {
                    return "deep_sleep";
                }
                return string.Format("sleep{0}", sleepBreathFrame);
            }
            if (State == "nap_together") return string.Format("sleep{0}", sleepBreathFrame);
            if (State == "yawn") return "yawn";
            if (State == "loaf") return "loaf";
            if (State == "drowsy_sit") return "drowsy_sit";
            if (State == "purr_rub") return "purr_rub";
            if (State == "knead") return (((int)(animClock / 0.34f)) % 2 == 0) ? "knead1" : "knead2";
            if (State == "beg_hug") return "beg_hug";
            if (State == "stretch") return (StateTimer > 0.8f) ? "stretch1" : "stretch2";
            if (State == "happy") {
                return string.IsNullOrEmpty(activeHappyPose) ? "happy1" : activeHappyPose;
            }
            if (State == "fall") return string.Format("fall{0}", f2);
            if (State == "grab") return "grab";
            if (State == "crouch") return "crouch";
            if (State == "stalk") return "stalk";
            if (State == "jump") return "jump";
            if (State == "flip") return "flip";
            if (State == "spin_jump") return "spin_jump";
            if (State == "hiss") return "hiss";
            if (State == "bite") return "bite";
            if (State == "scratch") return (StateTimer > 0.55f) ? "scratch_prep" : "scratch";
            if (State == "screen_tap") return GetCurrentTapFrameKey();
            if (State == "curious") return "curious";
            if (activeIdlePose == "idle2" && HasSprite("idle3")) {
                int blinkSlot = ((int)(animClock / 0.45f)) % 6;
                return (blinkSlot == 5) ? "idle3" : "idle2";
            }
            return string.IsNullOrEmpty(activeIdlePose) ? "idle1" : activeIdlePose;
        }

        internal void RenderFrame(bool force) {
            if (!this.Visible || !this.IsHandleCreated || frameBuffer == null) return;

            int rx = (int)Math.Round(X);
            int ry = (int)Math.Round(Y + hopOffsetY + strideBobOffsetY);
            string desiredPose = ResolvePoseKey();
            string resolvedKey = SpriteBankHelper.ResolveKey(rawSprites, desiredPose);
            bool hasOverlays = (particles.Count > 0 || scratches.Count > 0);
            bool rotChanged = (Math.Abs(spriteRotationDeg - lastRenderedRot) > 0.25f);

            // Dirty-check: só redesenha quando posição, sprite, orientação, rotação ou partículas mudarem
            if (!force && !hasOverlays && !hadActiveOverlays && !rotChanged &&
                rx == lastRenderedX && ry == lastRenderedY &&
                resolvedKey == lastRenderedPose && FacingLeft == lastRenderedFacingLeft) {
                return;
            }

            lastRenderedX = rx;
            lastRenderedY = ry;
            lastRenderedPose = resolvedKey;
            lastRenderedFacingLeft = FacingLeft;
            lastRenderedRot = spriteRotationDeg;
            hadActiveOverlays = hasOverlays;

            Dictionary<string, Bitmap> bank = FacingLeft ? scaledLeft : scaledRight;
            Bitmap cachedSprite = null;
            if (!bank.TryGetValue(resolvedKey, out cachedSprite)) {
                cachedSprite = SpriteBankHelper.Resolve(bank, "idle1");
            }

            using (Graphics g = Graphics.FromImage(frameBuffer)) {
                g.CompositingMode = CompositingMode.SourceCopy;
                g.Clear(Color.Transparent);
                g.CompositingMode = CompositingMode.SourceOver;

                if (Math.Abs(spriteRotationDeg) > 0.5f) {
                    GraphicsState gState = g.Save();
                    g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                    g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                    g.SmoothingMode = SmoothingMode.HighQuality;
                    g.TranslateTransform(ROT_PAD + petDrawW * 0.5f, OverlayMarginTop + petDrawH * 0.5f);
                    g.RotateTransform(spriteRotationDeg);
                    g.DrawImage(cachedSprite, -petDrawW * 0.5f, -petDrawH * 0.5f, petDrawW, petDrawH);
                    g.Restore(gState);
                } else {
                    g.CompositingQuality = CompositingQuality.HighSpeed;
                    g.InterpolationMode = InterpolationMode.NearestNeighbor;
                    g.PixelOffsetMode = PixelOffsetMode.Half;
                    // Desenho 1:1 do bitmap pré-escalado com margem ROT_PAD (zero redimensionamento por frame!)
                    g.DrawImageUnscaled(cachedSprite, ROT_PAD, OverlayMarginTop);
                }

                // Risquinhos temporários de arranhão (perfil brabo) com Pen em cache
                for (int i = 0; i < scratches.Count; i++) {
                    ScratchOverlay sc = scratches[i];
                    int alpha = (int)((sc.LifeSec / Math.Max(0.01f, sc.MaxLifeSec)) * 230.0f);
                    Pen clawPen = GdiCache.GetScratchPen(alpha);
                    g.DrawLine(clawPen, sc.OffsetX - 10, sc.OffsetY - 12, sc.OffsetX + 8, sc.OffsetY + 12);
                    g.DrawLine(clawPen, sc.OffsetX - 2, sc.OffsetY - 14, sc.OffsetX + 16, sc.OffsetY + 10);
                    g.DrawLine(clawPen, sc.OffsetX + 6, sc.OffsetY - 12, sc.OffsetX + 24, sc.OffsetY + 12);
                }

                // Partículas usando Font e SolidBrush reutilizados do GdiCache (zero alocação por frame)
                if (particles.Count > 0) {
                    Font font = GdiCache.GetParticleFont();
                    for (int i = 0; i < particles.Count; i++) {
                        ParticleItem p = particles[i];
                        int alpha = (int)((p.LifeSec / Math.Max(0.01f, p.MaxLifeSec)) * 255.0f);
                        if (p.Kind == "dust") {
                            SolidBrush dustBrush = GdiCache.GetBrush((alpha * 3) / 4, p.Color.R, p.Color.G, p.Color.B);
                            g.FillEllipse(dustBrush, p.X, p.Y, p.Size, p.Size * 0.75f);
                        } else if (!string.IsNullOrEmpty(p.Text)) {
                            SolidBrush shadow = GdiCache.GetBrush(alpha, 18, 18, 24);
                            SolidBrush fg = GdiCache.GetBrush(alpha, p.Color.R, p.Color.G, p.Color.B);
                            g.DrawString(p.Text, font, shadow, p.X + 1, p.Y + 1);
                            g.DrawString(p.Text, font, fg, p.X, p.Y);
                        }
                    }
                }
            }

            NativeMethods.ApplyLayeredBitmap(this.Handle, frameBuffer, rx - ROT_PAD, ry);
        }

        protected override void Dispose(bool disposing) {
            if (disposing) {
                DisposeScaledCaches();
                if (rawSprites != null) {
                    foreach (KeyValuePair<string, Bitmap> kv in rawSprites) {
                        if (kv.Value != null) kv.Value.Dispose();
                    }
                    rawSprites.Clear();
                }
            }
            base.Dispose(disposing);
        }
    }

    internal class PixelBichoController : ApplicationContext {
        private string baseDir;
        private List<PetForm> pets = new List<PetForm>();
        private BallForm ballForm;
        private PreyForm preyForm;
        private TumbleForm tumbleForm;
        private Timer loopTimer;
        private Stopwatch frameWatch;
        private NotifyIcon trayIcon;
        private IntPtr trayIconHandle = IntPtr.Zero;
        internal ContextMenuStrip SharedMenu;

        private const bool UNLOCK_MOUSE = ${unlockMouseLit};
        private const bool UNLOCK_BUTTERFLY = ${unlockButterflyLit};
        private const bool UNLOCK_AUTO_HUNT = ${unlockAutoHuntLit};

        private static bool IsAddonUnlocked(bool flag) {
            return flag;
        }

        private bool followMouse = false;
        private bool autoEvents = true;
        internal bool FlyFreeEnabled = true;
        internal float FlightCeilingRatio = 0.94f;
        internal bool SwimFullScreen = true;
        private string userConfigPath;
        private bool contextMenuOpen = false;
        private bool allHidden = false;
        private int tickCount = 0;
        private float autoEventTimer = 0f;
        private float duoNapTargetX = 0f;
        private int duoTagSwapsLeft = 0;
        private float currentScale = 1.0f;
        private Random rng = new Random();

        internal float DuoNapTargetX {
            get { return duoNapTargetX; }
        }

        private ToolStripMenuItem followItem;
        private ToolStripMenuItem autoEventsItem;
        private ToolStripMenuItem flyFreeItem;
        private ToolStripMenuItem flightFullItem;
        private ToolStripMenuItem flightBarItem;
        private ToolStripMenuItem swimFullItem;
        private ToolStripMenuItem toggleBallItem;
        private ToolStripMenuItem toggleAllItem;

        internal PixelBichoController(string dir, string configPath) {
            baseDir = dir;
            userConfigPath = Path.Combine(baseDir, "config.txt");
            LoadUserConfig();
            JavaScriptSerializer serializer = new JavaScriptSerializer();
            Dictionary<string, object> cfg = serializer.Deserialize<Dictionary<string, object>>(File.ReadAllText(configPath));

            int canvasW = 268;
            int canvasH = 198;
            if (cfg.ContainsKey("canvasSize") && cfg["canvasSize"] is Dictionary<string, object>) {
                Dictionary<string, object> cs = (Dictionary<string, object>)cfg["canvasSize"];
                if (cs.ContainsKey("width")) canvasW = Convert.ToInt32(cs["width"]);
                if (cs.ContainsKey("height")) canvasH = Convert.ToInt32(cs["height"]);
            }

            List<PetProfileConfig> profiles = ParseProfiles(cfg);
            BuildSharedContextMenu(profiles);

            for (int i = 0; i < profiles.Count; i++) {
                PetForm pf = new PetForm(this, profiles[i], baseDir, canvasW, canvasH, i);
                pets.Add(pf);
                pf.Show();
                pf.RenderFrame(true);
            }

            if (pets.Count > 1) {
                // Ritmo independente entre pet1 e pet2: StateTimer (ModeTimer), strideAccum (walkDistAccum) e fases defasados
                pets[0].ApplyIndependentPhaseOffset(
                    "walk",
                    1.6f + (float)(rng.NextDouble() * 1.2),
                    (float)(rng.NextDouble() * 5.0),
                    0,
                    0.0f
                );
                string pet2InitialState = (rng.Next(2) == 0) ? "idle" : "walk";
                pets[1].ApplyIndependentPhaseOffset(
                    pet2InitialState,
                    3.2f + (float)(rng.NextDouble() * 1.8),
                    9.5f + (float)(rng.NextDouble() * 7.5),
                    2,
                    0.47f + (float)(rng.NextDouble() * 0.65)
                );
                pets[0].RenderFrame(true);
                pets[1].RenderFrame(true);

                // TumbleForm EXCLUSIVO para Dupla: carrega sprites/extras/tumble1..4.png somente se existirem
                TumbleForm candidateTumble = new TumbleForm(baseDir, canvasW, canvasH);
                if (candidateTumble.HasSprites) {
                    tumbleForm = candidateTumble;
                } else {
                    candidateTumble.Dispose();
                }
            }

            SpeciesProfileDef primarySp = SpeciesProfileRegistry.GetForPet(0);
            string primaryToyStyle = (primarySp != null && !string.IsNullOrEmpty(primarySp.ToyStyle)) ? primarySp.ToyStyle : "ball_yarn";
            ballForm = new BallForm(this, primaryToyStyle);
            preyForm = new PreyForm(this);

            SetupTrayIcon(profiles);

            frameWatch = Stopwatch.StartNew();
            loopTimer = new Timer();
            loopTimer.Interval = 16; // ~60 FPS com deltaTime real via Stopwatch
            loopTimer.Tick += delegate(object s, EventArgs e) { OnTick(); };
            loopTimer.Start();
        }

        private void LoadUserConfig() {
            FlightCeilingRatio = 0.94f;
            try {
                if (File.Exists(userConfigPath)) {
                    string[] lines = File.ReadAllLines(userConfigPath);
                    for (int i = 0; i < lines.Length; i++) {
                        string line = (lines[i] != null) ? lines[i].Trim() : "";
                        if (line.StartsWith("flightScope=", StringComparison.OrdinalIgnoreCase)) {
                            string val = line.Substring("flightScope=".Length).Trim().ToLowerInvariant();
                            if (val == "bar") {
                                FlightCeilingRatio = 0.38f;
                            } else {
                                FlightCeilingRatio = 0.94f;
                            }
                        }
                    }
                }
            } catch {
                FlightCeilingRatio = 0.94f;
            }
        }

        private void SaveFlightScopeConfig(string scopeValue) {
            try {
                List<string> outLines = new List<string>();
                bool updated = false;
                if (File.Exists(userConfigPath)) {
                    string[] existing = File.ReadAllLines(userConfigPath);
                    for (int i = 0; i < existing.Length; i++) {
                        string line = (existing[i] != null) ? existing[i] : "";
                        if (line.Trim().StartsWith("flightScope=", StringComparison.OrdinalIgnoreCase)) {
                            outLines.Add("flightScope=" + scopeValue);
                            updated = true;
                        } else if (!string.IsNullOrEmpty(line.Trim())) {
                            outLines.Add(line);
                        }
                    }
                }
                if (!updated) {
                    outLines.Add("flightScope=" + scopeValue);
                }
                File.WriteAllLines(userConfigPath, outLines.ToArray());
            } catch {
                // Ignora erro de escrita se a pasta estiver somente leitura
            }
        }

        private List<PetProfileConfig> ParseProfiles(Dictionary<string, object> cfg) {
            List<PetProfileConfig> result = new List<PetProfileConfig>();
            if (cfg.ContainsKey("pets") && cfg["pets"] is ArrayList) {
                ArrayList list = (ArrayList)cfg["pets"];
                for (int i = 0; i < list.Count; i++) {
                    Dictionary<string, object> item = list[i] as Dictionary<string, object>;
                    if (item == null) continue;
                    PetProfileConfig p = new PetProfileConfig();
                    if (item.ContainsKey("name") && item["name"] != null) p.Name = item["name"].ToString();
                    if (item.ContainsKey("speciesKey") && item["speciesKey"] != null) p.Species = item["speciesKey"].ToString().ToLowerInvariant();
                    else if (item.ContainsKey("animalType") && item["animalType"] != null) p.Species = item["animalType"].ToString().ToLowerInvariant();

                    string pers = "carinhoso";
                    if (item.ContainsKey("personality") && item["personality"] != null) {
                        pers = item["personality"].ToString().ToLowerInvariant();
                    }
                    if (pers == "dorminhoco") pers = "preguicoso";
                    if (pers != "brabo" && pers != "eletrico" && pers != "preguicoso") pers = "carinhoso";
                    p.Personality = pers;

                    if (item.ContainsKey("speeds") && item["speeds"] is Dictionary<string, object>) {
                        Dictionary<string, object> sp = (Dictionary<string, object>)item["speeds"];
                        if (sp.ContainsKey("walk")) p.WalkSpeedPxSec = Convert.ToSingle(sp["walk"]) * 50.0f;
                        if (sp.ContainsKey("run")) p.RunSpeedPxSec = Convert.ToSingle(sp["run"]) * 50.0f;
                        if (sp.ContainsKey("sprint")) p.SprintSpeedPxSec = Convert.ToSingle(sp["sprint"]) * 50.0f;
                    }
                    if (item.ContainsKey("speciesScale") && item["speciesScale"] != null) {
                        try { p.SpeciesScale = Convert.ToSingle(item["speciesScale"]); } catch { p.SpeciesScale = 0f; }
                    } else if (item.ContainsKey("speciesProfile") && item["speciesProfile"] is Dictionary<string, object>) {
                        Dictionary<string, object> spDict = (Dictionary<string, object>)item["speciesProfile"];
                        if (spDict.ContainsKey("speciesScale") && spDict["speciesScale"] != null) {
                            try { p.SpeciesScale = Convert.ToSingle(spDict["speciesScale"]); } catch { p.SpeciesScale = 0f; }
                        }
                    }
                    p.SpriteFolder = (i == 0) ? "sprites/pet1" : "sprites/pet2";
                    result.Add(p);
                }
            }
            if (result.Count == 0) {
                result.Add(new PetProfileConfig());
            }
            return result;
        }

        private string GetSpecialActionLabel(string personality) {
            if (personality == "brabo") return "Provocar (Brabo)";
            if (personality == "eletrico") return "Zoomies / Pirueta!";
            if (personality == "preguicoso") return "Espreguiçar & Bocejar";
            return "Chuva de Carinho";
        }

        private void BuildSharedContextMenu(List<PetProfileConfig> profiles) {
            SharedMenu = new ContextMenuStrip();
            SharedMenu.Opened += delegate(object s, EventArgs e) { contextMenuOpen = true; };
            SharedMenu.Closed += delegate(object s, ToolStripDropDownClosedEventArgs e) { contextMenuOpen = false; };

            SpeciesProfileDef primarySp = SpeciesProfileRegistry.GetForPet(0);
            bool hasFlyer = false;
            bool hasAquatic = false;
            for (int i = 0; i < profiles.Count; i++) {
                SpeciesProfileDef sp = SpeciesProfileRegistry.GetForPet(i);
                if (sp != null && sp.LocomotionType == "flyer") hasFlyer = true;
                if (sp != null && sp.LocomotionType == "aquatic") hasAquatic = true;
            }

            string headerText = (profiles.Count > 1)
                ? string.Format("{0} & {1}", profiles[0].Name, profiles[1].Name)
                : string.Format("{0} ({1} · {2})", profiles[0].Name, primarySp.SpeciesLabel, profiles[0].Personality);

            ToolStripMenuItem header = new ToolStripMenuItem(headerText);
            header.Enabled = false;
            SharedMenu.Items.Add(header);
            SharedMenu.Items.Add(new ToolStripSeparator());

            SharedMenu.Items.Add("Fazer carinho", null, delegate(object s, EventArgs e) {
                RegisterUserInteraction();
                for (int i = 0; i < pets.Count; i++) pets[i].HandleSinglePetClick();
            });

            SharedMenu.Items.Add(GetSpecialActionLabel(profiles[0].Personality), null, delegate(object s, EventArgs e) {
                RegisterUserInteraction();
                for (int i = 0; i < pets.Count; i++) pets[i].TriggerPersonalitySpecial();
            });

            if (hasFlyer) {
                ToolStripMenuItem flightMenu = new ToolStripMenuItem("Voo");
                flightMenu.DropDownItems.Add("Dar um voo agora", null, delegate(object s, EventArgs e) {
                    RegisterUserInteraction();
                    for (int i = 0; i < pets.Count; i++) {
                        if (pets[i].IsFlyer()) pets[i].TriggerFlyRoam(true);
                    }
                });
                flightMenu.DropDownItems.Add(new ToolStripSeparator());

                flightFullItem = new ToolStripMenuItem("Voar pela tela inteira (recomendado)");
                flightFullItem.Checked = (FlightCeilingRatio > 0.6f);
                flightFullItem.Click += delegate(object s, EventArgs e) {
                    FlightCeilingRatio = 0.94f;
                    FlyFreeEnabled = true;
                    flightFullItem.Checked = true;
                    if (flightBarItem != null) flightBarItem.Checked = false;
                    if (flyFreeItem != null) flyFreeItem.Checked = true;
                    SaveFlightScopeConfig("full");
                };
                flightMenu.DropDownItems.Add(flightFullItem);

                flightBarItem = new ToolStripMenuItem("Voar só perto da barra");
                flightBarItem.Checked = (FlightCeilingRatio <= 0.6f);
                flightBarItem.Click += delegate(object s, EventArgs e) {
                    FlightCeilingRatio = 0.38f;
                    FlyFreeEnabled = true;
                    flightBarItem.Checked = true;
                    if (flightFullItem != null) flightFullItem.Checked = false;
                    if (flyFreeItem != null) flyFreeItem.Checked = true;
                    SaveFlightScopeConfig("bar");
                };
                flightMenu.DropDownItems.Add(flightBarItem);

                SharedMenu.Items.Add(flightMenu);
            }

            SharedMenu.Items.Add("Bater na tela", null, delegate(object s, EventArgs e) {
                for (int i = 0; i < pets.Count; i++) pets[i].TriggerScreenTap();
            });

            string jumpMenuLabel = hasAquatic
                ? "Dar um mergulho rápido"
                : ((primarySp != null && !primarySp.CanJumpHigh) ? "Dar um impulso" : "Dar um pulo");
            SharedMenu.Items.Add(jumpMenuLabel, null, delegate(object s, EventArgs e) {
                RegisterUserInteraction();
                for (int i = 0; i < pets.Count; i++) pets[i].TriggerJump();
            });

            // Submenu de truques exclusivos por pet (extraídos do pedido do cliente)
            for (int pIdx = 0; pIdx < profiles.Count; pIdx++) {
                List<CustomActionDef> customList = CustomActionRegistry.GetForPet(pIdx);
                if (customList.Count > 0) {
                    int targetPetIdx = pIdx;
                    ToolStripMenuItem tricksMenu = new ToolStripMenuItem(string.Format("Truques exclusivos de {0}", profiles[pIdx].Name));
                    for (int tIdx = 0; tIdx < customList.Count; tIdx++) {
                        CustomActionDef trickDef = customList[tIdx];
                        tricksMenu.DropDownItems.Add(trickDef.Label, null, delegate(object s, EventArgs e) {
                            RegisterUserInteraction();
                            if (targetPetIdx < pets.Count) {
                                pets[targetPetIdx].TriggerCustomAction(trickDef);
                            }
                        });
                    }
                    SharedMenu.Items.Add(tricksMenu);
                }
            }

            SharedMenu.Items.Add(new ToolStripSeparator());

            string toyActionLabel = (primarySp != null && !string.IsNullOrEmpty(primarySp.ToyLabelPt))
                ? primarySp.ToyLabelPt
                : "Jogar bolinha";
            ToolStripMenuItem toysMenu = new ToolStripMenuItem("Brinquedos");
            toysMenu.DropDownItems.Add(toyActionLabel, null, delegate(object s, EventArgs e) {
                RegisterUserInteraction();
                Rectangle wa = Screen.PrimaryScreen.WorkingArea;
                float vx = (rng.Next(2) == 0) ? 470.0f : -470.0f;
                ballForm.Toss(wa.Left + wa.Width / 2.0f, wa.Bottom - 260, vx, -320.0f);
                for (int i = 0; i < pets.Count; i++) {
                    if (pets[i].State == "sleep") pets[i].TriggerWalk();
                }
                OnBallThrown();
            });
            toggleBallItem = new ToolStripMenuItem("Mostrar / Ocultar brinquedo", null, delegate(object s, EventArgs e) {
                if (ballForm.Visible) {
                    ballForm.HideToy();
                } else {
                    Rectangle wa = Screen.PrimaryScreen.WorkingArea;
                    ballForm.Toss(wa.Left + wa.Width / 2.0f, wa.Bottom - 220, 380.0f, -250.0f);
                    OnBallThrown();
                }
            });
            toysMenu.DropDownItems.Add(toggleBallItem);
            SharedMenu.Items.Add(toysMenu);

            bool canUseMouse = IsAddonUnlocked(UNLOCK_MOUSE);
            bool canUseButterfly = IsAddonUnlocked(UNLOCK_BUTTERFLY);
            if (canUseMouse || canUseButterfly) {
                ToolStripMenuItem huntMenu = new ToolStripMenuItem("Caçar");
                if (canUseMouse) {
                    huntMenu.DropDownItems.Add("Soltar presa de chão (ratinho)", null, delegate(object s, EventArgs e) {
                        RegisterUserInteraction();
                        preyForm.Spawn("mouse");
                        for (int i = 0; i < pets.Count; i++) {
                            if (pets[i].State == "sleep") pets[i].TriggerWalk();
                        }
                    });
                }
                if (canUseButterfly) {
                    huntMenu.DropDownItems.Add("Soltar borboleta", null, delegate(object s, EventArgs e) {
                        RegisterUserInteraction();
                        preyForm.Spawn("butterfly");
                        for (int i = 0; i < pets.Count; i++) {
                            if (pets[i].State == "sleep") pets[i].TriggerWalk();
                        }
                    });
                }
                huntMenu.DropDownItems.Add("Recolher caça", null, delegate(object s, EventArgs e) {
                    preyForm.HideToy();
                });
                SharedMenu.Items.Add(huntMenu);
            }

            if (profiles.Count > 1) {
                ToolStripMenuItem duoMenu = new ToolStripMenuItem("Brincadeiras em dupla");
                duoMenu.DropDownItems.Add("Pega-pega!", null, delegate(object s, EventArgs e) {
                    StartDuoTag();
                });
                duoMenu.DropDownItems.Add("Deitar juntos", null, delegate(object s, EventArgs e) {
                    StartDuoNap();
                });
                ToolStripMenuItem petsVisMenu = new ToolStripMenuItem("Pets na tela");
                for (int i = 0; i < profiles.Count; i++) {
                    int petIndex = i;
                    ToolStripMenuItem pToggle = new ToolStripMenuItem(profiles[i].Name);
                    pToggle.Checked = true;
                    pToggle.CheckOnClick = true;
                    pToggle.Click += delegate(object s, EventArgs e) {
                        if (petIndex < pets.Count) {
                            if (pToggle.Checked) {
                                pets[petIndex].Show();
                                pets[petIndex].RenderFrame(true);
                            } else {
                                pets[petIndex].Hide();
                            }
                        }
                    };
                    petsVisMenu.DropDownItems.Add(pToggle);
                }
                duoMenu.DropDownItems.Add(petsVisMenu);
                SharedMenu.Items.Add(duoMenu);
            }

            ToolStripMenuItem behaviorMenu = new ToolStripMenuItem("Comportamento");
            followItem = new ToolStripMenuItem("Seguir o mouse");
            followItem.CheckOnClick = true;
            followItem.Click += delegate(object s, EventArgs e) {
                followMouse = followItem.Checked;
                if (followMouse) {
                    for (int i = 0; i < pets.Count; i++) {
                        if (pets[i].State == "sleep") pets[i].TriggerWalk();
                    }
                } else {
                    for (int i = 0; i < pets.Count; i++) {
                        pets[i].OnFollowMouseDisabled();
                    }
                }
            };
            behaviorMenu.DropDownItems.Add(followItem);

            if (hasFlyer) {
                flyFreeItem = new ToolStripMenuItem("Voar livremente pela tela");
                flyFreeItem.Checked = true;
                flyFreeItem.CheckOnClick = true;
                flyFreeItem.Click += delegate(object s, EventArgs e) {
                    FlyFreeEnabled = flyFreeItem.Checked;
                };
                behaviorMenu.DropDownItems.Add(flyFreeItem);
            }

            if (hasAquatic) {
                swimFullItem = new ToolStripMenuItem("Nadar pela tela inteira");
                swimFullItem.Checked = true;
                swimFullItem.CheckOnClick = true;
                swimFullItem.Click += delegate(object s, EventArgs e) {
                    SwimFullScreen = swimFullItem.Checked;
                };
                behaviorMenu.DropDownItems.Add(swimFullItem);
            }

            behaviorMenu.DropDownItems.Add(hasAquatic ? "Nadar pela tela" : "Andar pela tela", null, delegate(object s, EventArgs e) {
                for (int i = 0; i < pets.Count; i++) pets[i].TriggerWalk();
            });
            behaviorMenu.DropDownItems.Add("Espreguiçar", null, delegate(object s, EventArgs e) {
                for (int i = 0; i < pets.Count; i++) pets[i].TriggerStretch();
            });
            behaviorMenu.DropDownItems.Add("Tirar cochilo", null, delegate(object s, EventArgs e) {
                // Ao acionar cochilo pelo menu, desativa followMouse para o pet dormir em paz
                followMouse = false;
                if (followItem != null) followItem.Checked = false;
                for (int i = 0; i < pets.Count; i++) pets[i].TriggerNap(12.0f);
            });
            autoEventsItem = new ToolStripMenuItem("Eventos automáticos");
            autoEventsItem.Checked = true;
            autoEventsItem.CheckOnClick = true;
            autoEventsItem.Click += delegate(object s, EventArgs e) { autoEvents = autoEventsItem.Checked; };
            behaviorMenu.DropDownItems.Add(autoEventsItem);
            SharedMenu.Items.Add(behaviorMenu);

            ToolStripMenuItem sizeMenu = new ToolStripMenuItem("Tamanho");
            sizeMenu.DropDownItems.Add("Pequeno (P)", null, delegate(object s, EventArgs e) { ResizeAllPets(0.75f); });
            sizeMenu.DropDownItems.Add("Médio (M)", null, delegate(object s, EventArgs e) { ResizeAllPets(1.0f); });
            sizeMenu.DropDownItems.Add("Grande (G)", null, delegate(object s, EventArgs e) { ResizeAllPets(1.3f); });
            SharedMenu.Items.Add(sizeMenu);

            SharedMenu.Items.Add(new ToolStripSeparator());

            toggleAllItem = new ToolStripMenuItem("Ocultar tudo", null, delegate(object s, EventArgs e) {
                ToggleAllVisibility();
            });
            SharedMenu.Items.Add(toggleAllItem);

            SharedMenu.Items.Add("Fechar", null, delegate(object s, EventArgs e) {
                Shutdown();
            });
        }

        private void SetupTrayIcon(List<PetProfileConfig> profiles) {
            trayIcon = new NotifyIcon();
            Bitmap iconBmp = null;
            string iconPath = Path.Combine(baseDir, "icon.png");
            if (File.Exists(iconPath)) {
                try { iconBmp = new Bitmap(iconPath); } catch { iconBmp = null; }
            }
            if (iconBmp == null && pets.Count > 0) {
                Bitmap src = pets[0].GetIconSourceBitmap();
                iconBmp = new Bitmap(32, 32, PixelFormat.Format32bppArgb);
                using (Graphics g = Graphics.FromImage(iconBmp)) {
                    g.InterpolationMode = InterpolationMode.NearestNeighbor;
                    g.DrawImage(src, 0, 0, 32, 32);
                }
            }
            if (iconBmp != null) {
                using (iconBmp) {
                    trayIconHandle = iconBmp.GetHicon();
                    trayIcon.Icon = Icon.FromHandle(trayIconHandle);
                }
            } else {
                trayIcon.Icon = SystemIcons.Application;
            }
            string trayLabel = (profiles.Count > 1)
                ? string.Format("PixelBicho — {0} & {1}", profiles[0].Name, profiles[1].Name)
                : string.Format("PixelBicho — {0}", profiles[0].Name);
            if (trayLabel.Length > 63) {
                trayLabel = trayLabel.Substring(0, 60) + "...";
            }
            trayIcon.Text = trayLabel;
            trayIcon.ContextMenuStrip = SharedMenu;
            trayIcon.DoubleClick += delegate(object s, EventArgs e) { ToggleAllVisibility(); };
            trayIcon.Visible = true;
        }

        internal void RegisterUserInteraction() {
            for (int i = 0; i < pets.Count; i++) {
                pets[i].ResetBoredom();
            }
        }

        internal void OnBallThrown() {
            for (int i = 0; i < pets.Count; i++) {
                PetForm p = pets[i];
                if (p == null || !p.Visible) continue;
                if (p.State == "sleep" || p.State == "nap_together") continue;
                p.BallInterestCooldown = 0f;
                p.ChaseBallTimer = 8.0f + (float)(rng.NextDouble() * 4.0);
            }
        }

        internal void CancelDuoActivity(PetForm draggedPet) {
            duoTagSwapsLeft = 0;
            if (tumbleForm != null && tumbleForm.Active) {
                tumbleForm.HideTumble();
                for (int i = 0; i < pets.Count; i++) {
                    if (pets[i] != null && !pets[i].Visible && !allHidden) {
                        pets[i].Show();
                    }
                }
            }
            for (int i = 0; i < pets.Count; i++) {
                PetForm p = pets[i];
                if (p == null) continue;
                if (p.State == "meet_nap" || p.State == "nap_together" || p.State == "tag" || p.State == "tumble" || p.State == "tumble_hidden") {
                    p.ResetFromDuo(p != draggedPet || p.State != "grab");
                }
            }
        }

        private void ResizeAllPets(float scale) {
            currentScale = scale;
            for (int i = 0; i < pets.Count; i++) {
                pets[i].ApplyScale(scale);
            }
            if (tumbleForm != null && tumbleForm.HasSprites) {
                tumbleForm.RebuildScaleBuffers(scale);
            }
        }

        private void ToggleAllVisibility() {
            allHidden = !allHidden;
            if (allHidden && tumbleForm != null && tumbleForm.Active) {
                tumbleForm.HideTumble();
            }
            for (int i = 0; i < pets.Count; i++) {
                if (allHidden) pets[i].Hide();
                else { pets[i].Show(); pets[i].RenderFrame(true); }
            }
            if (allHidden) {
                ballForm.HideToy();
                preyForm.HideToy();
                toggleAllItem.Text = "Mostrar tudo";
            } else {
                toggleAllItem.Text = "Ocultar tudo";
            }
        }

        internal void StartDuoTag() {
            if (pets.Count < 2) return;
            RegisterUserInteraction();
            if (tumbleForm != null && tumbleForm.Active) {
                tumbleForm.HideTumble();
            }
            pets[0].Show();
            pets[1].Show();
            pets[0].CancelCustomActionSafe();
            pets[1].CancelCustomActionSafe();
            duoTagSwapsLeft = 3 + rng.Next(3); // 3 a 5 trocas por brincadeira
            bool firstChases = (rng.Next(2) == 0);
            pets[0].State = "tag";
            pets[0].StateTimer = 8.0f;
            pets[0].IsTagChaser = firstChases;
            pets[0].TagCooldownSec = 0.45f;
            pets[0].DuoNapReady = false;
            pets[1].State = "tag";
            pets[1].StateTimer = 8.0f;
            pets[1].IsTagChaser = !firstChases;
            pets[1].TagCooldownSec = 0.45f;
            pets[1].DuoNapReady = false;
            PetForm chaser = firstChases ? pets[0] : pets[1];
            chaser.SpawnFloatingParticle("PEGA!", Color.FromArgb(255, 249, 115, 22), 0.78f);
        }

        internal void TriggerDuoTumbleCatch(PetForm chaser, PetForm runner) {
            if (chaser == null || runner == null) return;
            if (tumbleForm != null && tumbleForm.HasSprites && !tumbleForm.Active) {
                float midX = (chaser.CenterX + runner.CenterX) * 0.5f;
                int rollDir = (chaser.CenterX <= runner.CenterX) ? 1 : -1;
                Rectangle wa = Screen.PrimaryScreen.WorkingArea;
                chaser.State = "tumble_hidden";
                chaser.StateTimer = 1.3f;
                chaser.Vx = 0f;
                chaser.Vy = 0f;
                runner.State = "tumble_hidden";
                runner.StateTimer = 1.3f;
                runner.Vx = 0f;
                runner.Vy = 0f;
                chaser.Hide();
                runner.Hide();
                tumbleForm.StartTumble(midX, wa.Bottom, rollDir, 1.20f, currentScale);
                return;
            }

            // Fallback suave quando sprites/extras/tumble*.png não existe
            chaser.State = "tumble";
            chaser.StateTimer = 0.52f;
            chaser.Vx = 0f;
            chaser.Vy = 0f;
            runner.State = "tumble";
            runner.StateTimer = 0.52f;
            runner.Vx = 0f;
            runner.Vy = 0f;
            chaser.SpawnFloatingParticle(rng.Next(2) == 0 ? "POW!" : "\u26A1", Color.FromArgb(255, 249, 115, 22), 0.78f);
            runner.SpawnFloatingParticle("\u2726", Color.FromArgb(255, 250, 204, 21), 0.74f);
        }

        private void CompleteDuoTumbleForm() {
            if (tumbleForm == null) return;
            float midX = tumbleForm.CenterX;
            tumbleForm.HideTumble();
            if (pets.Count < 2) return;
            Rectangle wa = Screen.PrimaryScreen.WorkingArea;
            float leftX = Math.Max(wa.Left + 8.0f, midX - pets[0].PetW * 0.85f);
            float rightX = Math.Min(wa.Right - pets[1].PetW - 8.0f, midX + pets[1].PetW * 0.15f);
            pets[0].X = leftX;
            pets[1].X = rightX;
            if (!pets[0].IsAquatic()) pets[0].Y = pets[0].GroundY;
            if (!pets[1].IsAquatic()) pets[1].Y = pets[1].GroundY;
            if (!allHidden) {
                pets[0].Show();
                pets[1].Show();
                pets[0].RenderFrame(true);
                pets[1].RenderFrame(true);
            }
            OnDuoTumbleComplete(pets[0], pets[1]);
        }

        internal void OnDuoTumbleComplete(PetForm a, PetForm b) {
            if (a == null) return;
            if (b == null || !b.Visible) {
                a.EnterHappyPose("happy1", 1.4f);
                a.Vx = 0f;
                a.Vy = 0f;
                return;
            }
            // Separa ambos com salto curto em direções ESTRITAMENTE OPOSTAS (nunca para o mesmo lado)
            int sepDirA = (a.CenterX <= b.CenterX) ? -1 : 1;
            int sepDirB = -sepDirA;
            a.SetFacingSmooth(sepDirA, true);
            b.SetFacingSmooth(sepDirB, true);
            a.Vx = sepDirA * 240.0f;
            b.Vx = sepDirB * 240.0f;
            if (!a.IsFlyer() && (a.SpeciesProfile == null || a.SpeciesProfile.CanJumpHigh)) a.Vy = -380.0f;
            if (!b.IsFlyer() && (b.SpeciesProfile == null || b.SpeciesProfile.CanJumpHigh)) b.Vy = -380.0f;

            a.IsTagChaser = !a.IsTagChaser;
            b.IsTagChaser = !b.IsTagChaser;
            duoTagSwapsLeft--;

            if (duoTagSwapsLeft <= 0) {
                FinishDuoTag();
                return;
            }

            a.TagCooldownSec = 1.05f;
            b.TagCooldownSec = 1.05f;
            a.State = "tag";
            a.StateTimer = 7.5f;
            b.State = "tag";
            b.StateTimer = 7.5f;
            PetForm nextChaser = a.IsTagChaser ? a : b;
            nextChaser.SpawnFloatingParticle("PEGA!", Color.FromArgb(255, 249, 115, 22), 0.78f);
        }

        internal void FinishDuoTag() {
            duoTagSwapsLeft = 0;
            if (pets.Count < 2) return;
            if (rng.Next(100) < 45) {
                StartDuoNap();
                return;
            }
            for (int i = 0; i < pets.Count; i++) {
                pets[i].EnterHappyPose("happy1", 1.8f);
                pets[i].Vx = 0f;
                pets[i].Vy = 0f;
                pets[i].TagCooldownSec = 0f;
                pets[i].SpawnFloatingParticle("\u2665", Color.FromArgb(255, 244, 63, 94), 0.95f);
            }
        }

        internal void StartDuoNap() {
            if (pets.Count < 2) return;
            RegisterUserInteraction();
            followMouse = false;
            if (followItem != null) followItem.Checked = false;
            pets[0].Show();
            pets[1].Show();
            pets[0].CancelCustomActionSafe();
            pets[1].CancelCustomActionSafe();

            Rectangle wa = Screen.PrimaryScreen.WorkingArea;
            float midX = (pets[0].CenterX + pets[1].CenterX) * 0.5f;
            float minMid = wa.Left + 180.0f;
            float maxMid = wa.Right - 180.0f;
            if (maxMid < minMid) {
                midX = wa.Left + (wa.Width * 0.5f);
            } else {
                if (midX < minMid) midX = minMid;
                if (midX > maxMid) midX = maxMid;
            }
            duoNapTargetX = midX;

            bool p0OnLeft = (pets[0].CenterX <= pets[1].CenterX);
            pets[0].DuoNapSide = p0OnLeft ? -1 : 1;
            pets[1].DuoNapSide = p0OnLeft ? 1 : -1;

            for (int i = 0; i < 2; i++) {
                pets[i].DuoNapReady = false;
                pets[i].Vx = 0f;
                pets[i].Vy = 0f;
                if (!pets[i].IsAquatic()) pets[i].Y = pets[i].GroundY;
                pets[i].State = "meet_nap";
                pets[i].StateTimer = 8.0f;
            }
        }

        internal void BeginDuoNapTogether() {
            if (pets.Count < 2) return;
            float napSec = 10.0f + (float)(rng.NextDouble() * 4.0);
            pets[0].Vx = 0f;
            pets[0].Vy = 0f;
            pets[1].Vx = 0f;
            pets[1].Vy = 0f;
            pets[0].SetFacingSmooth((pets[1].CenterX < pets[0].CenterX) ? -1 : 1, true);
            pets[1].SetFacingSmooth((pets[0].CenterX < pets[1].CenterX) ? -1 : 1, true);
            pets[0].EnterNapTogether(napSec);
            pets[1].EnterNapTogether(napSec);
        }

        internal void WakeBothFromNap() {
            for (int i = 0; i < pets.Count; i++) {
                pets[i].TriggerStretch(true);
            }
        }

        private bool AnyPetSleeping() {
            for (int i = 0; i < pets.Count; i++) {
                if (pets[i].State == "sleep" || pets[i].State == "nap_together" || pets[i].State == "meet_nap") return true;
            }
            return false;
        }

        private void OnTick() {
            tickCount++;
            double elapsed = frameWatch.Elapsed.TotalSeconds;
            frameWatch.Restart();
            float dt = (float)elapsed;
            if (dt < 0.001f) dt = 0.016f;
            if (dt > 0.05f) dt = 0.05f;

            // Eventos automáticos periódicos (pausados se algum pet estiver dormindo!)
            if (autoEvents && !allHidden && !preyForm.Visible && !AnyPetSleeping()) {
                autoEventTimer += dt;
                if (autoEventTimer >= 18.0f) {
                    autoEventTimer = 0f;
                    int ev = rng.Next(100);
                    if (pets.Count > 1 && ev < 28) {
                        StartDuoTag();
                    } else if (pets.Count > 1 && ev < 46) {
                        StartDuoNap();
                    } else if (ballForm.Visible && !ballForm.Dragging && ev < 68) {
                        OnBallThrown();
                    } else if (ev < 82 && IsAddonUnlocked(UNLOCK_AUTO_HUNT)) {
                        bool allowAutoMouse = IsAddonUnlocked(UNLOCK_MOUSE);
                        bool allowAutoButterfly = IsAddonUnlocked(UNLOCK_BUTTERFLY);
                        if (allowAutoMouse && allowAutoButterfly) {
                            preyForm.Spawn(rng.Next(2) == 0 ? "mouse" : "butterfly");
                        } else if (allowAutoMouse) {
                            preyForm.Spawn("mouse");
                        } else if (allowAutoButterfly) {
                            preyForm.Spawn("butterfly");
                        }
                    }
                }
            }

            ballForm.StepPhysics(dt);
            preyForm.StepPhysics(pets, dt);

            if (tumbleForm != null && tumbleForm.Active) {
                if (tumbleForm.StepTumble(Screen.PrimaryScreen.WorkingArea, dt)) {
                    CompleteDuoTumbleForm();
                }
            } else {
                for (int i = 0; i < pets.Count; i++) {
                    PetForm partner = (pets.Count > 1) ? pets[i == 0 ? 1 : 0] : null;
                    pets[i].StepSimulation(ballForm, preyForm, partner, followMouse, autoEvents, dt);
                }
            }

            // Reaplica KeepTopMost apenas a cada ~120 ticks (~2s) quando o menu não estiver aberto
            if (!contextMenuOpen && tickCount % 120 == 0) {
                for (int i = 0; i < pets.Count; i++) {
                    if (pets[i].Visible) NativeMethods.KeepTopMost(pets[i].Handle);
                }
                if (ballForm.Visible) NativeMethods.KeepTopMost(ballForm.Handle);
                if (preyForm.Visible) NativeMethods.KeepTopMost(preyForm.Handle);
                if (tumbleForm != null && tumbleForm.Visible) NativeMethods.KeepTopMost(tumbleForm.Handle);
            }
        }

        internal void Shutdown() {
            if (loopTimer != null) {
                loopTimer.Stop();
                loopTimer.Dispose();
                loopTimer = null;
            }
            if (trayIcon != null) {
                trayIcon.Visible = false;
                trayIcon.Dispose();
                trayIcon = null;
            }
            if (trayIconHandle != IntPtr.Zero) {
                NativeMethods.DestroyIcon(trayIconHandle);
                trayIconHandle = IntPtr.Zero;
            }
            if (ballForm != null) { ballForm.Close(); ballForm.Dispose(); }
            if (preyForm != null) { preyForm.Close(); preyForm.Dispose(); }
            if (tumbleForm != null) { tumbleForm.Close(); tumbleForm.Dispose(); }
            for (int i = 0; i < pets.Count; i++) {
                pets[i].Close();
                pets[i].Dispose();
            }
            GdiCache.DisposeAll();
            Application.Exit();
        }
    }

    public static class EntryPoint {
        public static void Run(string baseDir, string configPath) {
            try { NativeMethods.SetProcessDPIAware(); } catch { }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new PixelBichoController(baseDir, configPath));
        }
    }
}
'@

Add-Type -TypeDefinition $csharpCode -ReferencedAssemblies @("System.Windows.Forms", "System.Drawing", "System.Web.Extensions")
[PixelBichoEngine.EntryPoint]::Run($scriptDir, $configPath)
`;
  return toWindowsCrlf(ps1);
}

export function buildPythonSpriteCleanerScript(): string {
  return `#!/usr/bin/env python3
"""
PixelPet Studio — Worker de Recorte e Limpeza Anti-Halo para Fundos Escuros
Requisitos: pip install pillow numpy scipy
Remove fundo sólido via flood-fill, elimina halos claros ao redor do contorno escuro,
zera canais RGB (0,0,0,0) nos pixels transparentes e alinha cada sprite pela base.
"""
import argparse
import os
from collections import deque
import numpy as np
from PIL import Image
from scipy import ndimage


def flood_fill_background(rgba: np.ndarray, target_rgb=(0, 255, 0), tolerance=38) -> np.ndarray:
    h, w, _ = rgba.shape
    rgb = rgba[:, :, :3].astype(np.int16)
    dist = np.max(np.abs(rgb - np.array(target_rgb, dtype=np.int16)), axis=2)
    is_bg_color = dist <= tolerance

    visited = np.zeros((h, w), dtype=bool)
    q = deque()
    for x in range(w):
        if is_bg_color[0, x]:
            visited[0, x] = True
            q.append((0, x))
        if is_bg_color[h - 1, x]:
            visited[h - 1, x] = True
            q.append((h - 1, x))
    for y in range(h):
        if is_bg_color[y, 0]:
            visited[y, 0] = True
            q.append((y, 0))
        if is_bg_color[y, w - 1]:
            visited[y, w - 1] = True
            q.append((y, w - 1))

    while q:
        cy, cx = q.popleft()
        for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
            if 0 <= ny < h and 0 <= nx < w and not visited[ny, nx] and is_bg_color[ny, nx]:
                visited[ny, nx] = True
                q.append((ny, nx))

    interior_pockets = is_bg_color & (~visited)
    labeled, count = ndimage.label(interior_pockets)
    for idx in range(1, count + 1):
        pocket = labeled == idx
        if np.sum(pocket) >= 4:
            visited |= pocket

    cleaned = rgba.copy()
    cleaned[visited] = [0, 0, 0, 0]
    return cleaned


def remove_dark_wallpaper_halo(rgba: np.ndarray) -> np.ndarray:
    alpha = rgba[:, :, 3]
    transparent = alpha == 0
    border = ndimage.binary_dilation(transparent) & (~transparent)
    lum = (0.299 * rgba[:, :, 0] + 0.587 * rgba[:, :, 1] + 0.114 * rgba[:, :, 2])
    sat = np.max(rgba[:, :, :3], axis=2) - np.min(rgba[:, :, :3], axis=2)
    halo_mask = border & (lum > 165) & (sat < 35)
    rgba[halo_mask] = [0, 0, 0, 0]
    rgba[rgba[:, :, 3] == 0] = [0, 0, 0, 0]
    return rgba


def align_bottom_canvas(img: Image.Image, canvas_w=268, canvas_h=198) -> Image.Image:
    bbox = img.getbbox()
    if not bbox:
        return Image.new("RGBA", (canvas_w, canvas_h), (0, 0, 0, 0))
    cropped = img.crop(bbox)
    scale = min((canvas_w - 16) / cropped.width, (canvas_h - 16) / cropped.height)
    new_w = max(1, int(round(cropped.width * scale)))
    new_h = max(1, int(round(cropped.height * scale)))
    resized = cropped.resize((new_w, new_h), Image.Resampling.NEAREST)
    canvas = Image.new("RGBA", (canvas_w, canvas_h), (0, 0, 0, 0))
    x = (canvas_w - new_w) // 2
    y = canvas_h - new_h - 4
    canvas.paste(resized, (x, y), resized)
    return canvas


def process_sprite_file(input_path: str, output_path: str):
    img = Image.open(input_path).convert("RGBA")
    arr = np.array(img)
    arr = flood_fill_background(arr)
    arr = remove_dark_wallpaper_halo(arr)
    aligned = align_bottom_canvas(Image.fromarray(arr, "RGBA"))
    os.makedirs(os.path.dirname(output_path), exist_ok=True)
    aligned.save(output_path, "PNG")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Limpa e alinha sprites Pixel Art para Windows Desktop Pet.")
    parser.add_argument("--input", required=True, help="Pasta com PNGs brutos")
    parser.add_argument("--output", required=True, help="Pasta de destino dos PNGs limpos")
    args = parser.parse_args()
    for fname in sorted(os.listdir(args.input)):
        if fname.lower().endswith(".png"):
            process_sprite_file(os.path.join(args.input, fname), os.path.join(args.output, fname))
            print(f"OK: {fname}")
`;
}

export function buildLaunchersAndReadme(order: BackendOrderInput) {
  const resolvedPets = resolveBackendOrderPetsForDuo(order.packageType, order.pets);
  const mainPet = resolvedPets[0]?.name || 'PixelPet';
  const secondPet = order.packageType === 'duo' && resolvedPets[1] ? resolvedPets[1].name : null;
  const displayNames = secondPet ? `${mainPet} & ${secondPet}` : mainPet;
  const safeBatchDisplayNames = escapeBatchText(displayNames);
  const folderSlug = buildPetSlug(displayNames, 36);
  const orderNumber = order.orderNumber || 'ORDER';
  const safeOrderSlug = orderNumber.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'ORDER';
  const personality = normalizeWindowsPersonality(resolvedPets[0]?.personality || 'carinhoso');

  const openBat = toWindowsCrlf(`@echo off
start "" wscript.exe //nologo "%~dp0iniciar-silencioso.vbs"
exit /b
`);

  const silentVbs = toWindowsCrlf(`Set fso = CreateObject("Scripting.FileSystemObject")
Set WshShell = CreateObject("WScript.Shell")
scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
ps1Path = scriptDir & "\\PixelPetEngine.ps1"
cmd = "powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -STA -File """ & ps1Path & """"
WshShell.Run cmd, 0, False
`);

  const diagnosticoBat = toWindowsCrlf(`@echo off
chcp 65001 >nul
title PixelBicho Diagnostico - ${safeBatchDisplayNames}
echo Iniciando motor nativo Windows de ${safeBatchDisplayNames}...
powershell.exe -NoProfile -ExecutionPolicy Bypass -STA -File "%~dp0PixelPetEngine.ps1"
if errorlevel 1 (
    echo.
    echo [ERRO] O motor encontrou um problema acima. Tire um print desta tela se precisar de suporte.
    pause
) else (
    echo.
    echo Motor encerrado normalmente.
    pause
)
`);

  const readme = toWindowsCrlf(`============================================================
PixelBicho — Desktop Pet Interativo (${displayNames})
Pedido: ${orderNumber} | Perfil: ${personality}
============================================================

COMO INICIAR NO WINDOWS (10 / 11):
1. Extraia TODOS os arquivos deste ZIP para uma pasta fixa (ex.: Documentos\\PixelPet-${folderSlug}-${safeOrderSlug}).
2. Clique duas vezes em "Abrir-Pet.bat" (ou diretamente em "iniciar-silencioso.vbs").
   O pet abre sem janela preta, direto sobre a barra de tarefas!
3. Nenhuma instalação de Node.js, Electron, Python ou internet é necessária.
4. Caso algo não abra como esperado, execute "diagnostico.bat" para ver qualquer mensagem no terminal.

COMO INICIAR AUTOMATICAMENTE COM O WINDOWS:
1. Pressione Win + R no teclado.
2. Digite: shell:startup e pressione Enter.
3. Clique com o botão direito em "iniciar-silencioso.vbs", escolha "Criar atalho" e mova esse atalho para a pasta que abriu.

CONTROLES E ATALHOS:
- Clique simples no pet: Faz carinho (o perfil Brabo aceita 1 ou 2 carinhos e depois rosna/arranha!).
- Clique duplo no pet: Pulo ou pirueta acrobática (acorda os dois pets durante soneca em dupla).
- Arrastar e soltar: Segura o pet no colo e solta com gravidade até pousar sobre a barra de tarefas.
- Botão direito (no pet, na bolinha, na presa ou no ícone perto do relógio):
  * Ações rápidas (carinho, ação da personalidade, bater na tela, pulo)
  * Brinquedos (jogar bolinha interativa arrastável com física anti-quina)
  * Caçar (soltar ratinho de corda com Panic Bolt ou borboleta voando)
  * Comportamento (seguir mouse, andar, espreguiçar, cochilo, eventos automáticos)
  * Tamanho: Pequeno (P), Médio (M), Grande (G)
  ${secondPet ? '* Brincadeiras em dupla: Pega-pega!, Deitar juntos e ligar/desligar cada pet\n' : ''}  * Mostrar / Ocultar tudo e Fechar

CONTEÚDO DO PACOTE:
- Abrir-Pet.bat          -> Atalho rápido (inicia 100% silencioso sem terminal)
- iniciar-silencioso.vbs -> Inicializador invisível para Windows / shell:startup
- diagnostico.bat        -> Execução com terminal visível para diagnóstico
- PixelPetEngine.ps1     -> Motor nativo Windows 60 FPS (WinForms + C# 5.0 + transparência real)
- pet-config.json        -> Configuração personalizada de espécie, personalidade e velocidades
- sprites/pet1/*.png     -> Sprites PNG transparentes alinhados pela base
${secondPet ? '- sprites/pet2/*.png     -> Sprites do segundo pet (modo Dupla)\n' : ''}- sprites/toys/*.png     -> Sprites dos brinquedos
- icon.png               -> Ícone 64x64 para a bandeja do relógio
`);

  return { openBat, silentVbs, diagnosticoBat, readme };
}
