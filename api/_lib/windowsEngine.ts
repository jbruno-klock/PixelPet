import type { BackendOrderInput, PersonalityId } from './types.js';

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
    personality: WindowsPersonalityProfile;
    rawPersonality: PersonalityId;
    accessories: string[];
    customDescription: string;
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
        speeds: { walk: 3.3, run: 7.8, sprint: 11.8 },
        probabilities: {
          sleep: 0.08,
          play: 0.56,
          zoomies: 0.72,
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

export function toWindowsCrlf(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n/g, '\r\n');
}

export function encodeUtf8BomCrlf(text: string): Buffer {
  return Buffer.from('\uFEFF' + toWindowsCrlf(text), 'utf8');
}

export function buildPetRuntimeConfig(order: BackendOrderInput): WindowsPetRuntimeConfig {
  const toys = Array.isArray(order.toys) ? order.toys : [];
  const expandedToys = toys.includes('pacote_completo')
    ? ['bolinha', 'ratinho', 'borboleta']
    : Array.from(new Set(['bolinha', ...toys]));

  const hasHdSprites =
    Array.isArray(order.generatedSprites?.pet1) && order.generatedSprites.pet1.length > 0;
  const frameW = hasHdSprites ? order.generatedSprites!.pet1![0].width || 220 : 128;
  const frameH = hasHdSprites ? order.generatedSprites!.pet1![0].height || 180 : 96;

  return {
    version: '9.0-HD-Native',
    orderNumber: order.orderNumber || 'ORDER',
    packageType: order.packageType === 'duo' ? 'duo' : 'individual',
    duoMode: order.packageType === 'duo' && order.pets.length > 1,
    fps: 50,
    canvasSize: { width: frameW, height: frameH },
    pets: order.pets.map((pet) => {
      const rawPersonality = pet.personality || 'carinhoso';
      const normalizedPersonality = normalizeWindowsPersonality(rawPersonality);
      return {
        name: pet.name || 'PixelPet',
        animalType: pet.customAnimalLabel?.trim() || pet.animalType,
        speciesKey: pet.animalType || 'gato',
        personality: normalizedPersonality,
        rawPersonality,
        accessories: Array.isArray(pet.accessories) ? pet.accessories : [],
        customDescription: pet.customDescription || '',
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

/**
 * Generates the complete native Windows PowerShell 5.1 + C# 5.0 desktop pet engine.
 * STRICT C# 5.0 COMPLIANCE:
 * - Zero "?." or "?[" operators
 * - Zero string interpolation $"..."
 * - Zero "out var", "nameof()", "??=", pattern matching, or "=>" expression bodies/lambdas
 * - Uses explicit null checks, string.Format(...), { return ...; }, and anonymous delegate(...) blocks
 */
export function buildWindowsEnginePs1(): string {
  const ps1 = `<#
  PixelBicho / PixelPet Studio — Motor Windows Nativo v9.0 (.NET Framework + C# 5.0)
  Compatível com Windows PowerShell 5.1 nativo (sem Node.js, Electron ou Python).
  Renderização por pixel com UpdateLayeredWindow + Format32bppPArgb + SetProcessDPIAware().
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
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace PixelBichoEngine {

    internal static class NativeMethods {
        public static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);
        public const uint SWP_NOSIZE = 0x0001;
        public const uint SWP_NOMOVE = 0x0002;
        public const uint SWP_NOACTIVATE = 0x0010;
        public const int WS_EX_LAYERED = 0x80000;
        public const int WS_EX_TOOLWINDOW = 0x80;
        public const int WS_EX_TOPMOST = 0x8;
        public const int ULW_ALPHA = 2;

        [StructLayout(LayoutKind.Sequential, Pack = 1)]
        public struct BLENDFUNCTION {
            public byte BlendOp;
            public byte BlendFlags;
            public byte SourceConstantAlpha;
            public byte AlphaFormat;
        }

        [DllImport("user32.dll")]
        public static extern bool SetProcessDPIAware();

        [DllImport("user32.dll", ExactSpelling = true, SetLastError = true)]
        public static extern bool UpdateLayeredWindow(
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
        public static extern bool SetWindowPos(
            IntPtr hWnd,
            IntPtr hWndInsertAfter,
            int X,
            int Y,
            int cx,
            int cy,
            uint uFlags
        );

        [DllImport("gdi32.dll", ExactSpelling = true, SetLastError = true)]
        public static extern IntPtr CreateCompatibleDC(IntPtr hDC);

        [DllImport("user32.dll", ExactSpelling = true, SetLastError = true)]
        public static extern IntPtr GetDC(IntPtr hWnd);

        [DllImport("user32.dll", ExactSpelling = true, SetLastError = true)]
        public static extern int ReleaseDC(IntPtr hWnd, IntPtr hDC);

        [DllImport("gdi32.dll", ExactSpelling = true, SetLastError = true)]
        public static extern bool DeleteDC(IntPtr hdc);

        [DllImport("gdi32.dll", ExactSpelling = true, SetLastError = true)]
        public static extern IntPtr SelectObject(IntPtr hDC, IntPtr hObject);

        [DllImport("gdi32.dll", ExactSpelling = true, SetLastError = true)]
        public static extern bool DeleteObject(IntPtr hObject);

        [DllImport("user32.dll", CharSet = CharSet.Auto)]
        public static extern bool DestroyIcon(IntPtr handle);

        public static void ApplyLayeredBitmap(IntPtr hwnd, Bitmap bitmap, int left, int top) {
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

        public static void KeepTopMost(IntPtr hwnd) {
            if (hwnd == IntPtr.Zero) return;
            SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
        }
    }

    internal class PetProfileConfig {
        public string Name;
        public string Species;
        public string Personality; // carinhoso, brabo, eletrico, preguicoso
        public float WalkSpeed;
        public float RunSpeed;
        public float SprintSpeed;
        public float SleepProb;
        public float ZoomiesProb;
        public float GrumpyProb;
        public float AffectionProb;
        public string SpriteFolder;

        public PetProfileConfig() {
            Name = "PixelPet";
            Species = "gato";
            Personality = "carinhoso";
            WalkSpeed = 2.3f;
            RunSpeed = 5.4f;
            SprintSpeed = 7.4f;
            SleepProb = 0.22f;
            ZoomiesProb = 0.16f;
            GrumpyProb = 0.05f;
            AffectionProb = 0.75f;
            SpriteFolder = "sprites/pet1";
        }
    }

    internal class ParticleItem {
        public string Kind; // dust, text
        public string Text;
        public float X;
        public float Y;
        public float Vx;
        public float Vy;
        public float Size;
        public int Life;
        public int MaxLife;
        public Color Color;
    }

    internal class ScratchOverlay {
        public int Life;
        public int MaxLife;
        public int OffsetX;
        public int OffsetY;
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
            map["run1"] = new string[] { "walk1", "sprint", "idle1" };
            map["run2"] = new string[] { "run1", "walk2", "idle1" };
            map["run3"] = new string[] { "run1", "walk3", "idle1" };
            map["run4"] = new string[] { "run2", "walk4", "idle1" };
            map["sprint"] = new string[] { "run1", "run3", "walk1", "idle1" };
            map["crouch"] = new string[] { "stalk", "stretch1", "idle1" };
            map["stalk"] = new string[] { "crouch", "walk1", "idle1" };
            map["jump"] = new string[] { "spin_jump", "fall1", "happy2", "idle1" };
            map["spin_jump"] = new string[] { "flip", "jump", "happy2", "idle1" };
            map["flip"] = new string[] { "spin_jump", "jump", "fall1", "idle1" };
            map["grab"] = new string[] { "fall1", "jump", "idle1" };
            map["fall1"] = new string[] { "fall2", "grab", "jump", "idle1" };
            map["fall2"] = new string[] { "fall1", "grab", "jump", "idle1" };
            map["sleep1"] = new string[] { "sleep2", "crouch", "idle2", "idle1" };
            map["sleep2"] = new string[] { "sleep1", "crouch", "idle2", "idle1" };
            map["stretch1"] = new string[] { "stretch2", "crouch", "idle1" };
            map["stretch2"] = new string[] { "stretch1", "happy2", "idle1" };
            map["happy1"] = new string[] { "happy2", "happy3", "sit_front", "idle1" };
            map["happy2"] = new string[] { "happy1", "happy3", "jump", "idle1" };
            map["happy3"] = new string[] { "happy1", "happy2", "idle1" };
            map["hiss"] = new string[] { "scratch_prep", "stretch2", "crouch", "idle1" };
            map["bite"] = new string[] { "hiss", "scratch", "jump", "idle1" };
            map["scratch_prep"] = new string[] { "scratch", "hiss", "happy2", "idle1" };
            map["scratch"] = new string[] { "scratch_prep", "bite", "hiss", "happy2", "idle1" };
            map["screen_tap1"] = new string[] { "screen_tap2", "sit_front", "happy1", "idle1" };
            map["screen_tap2"] = new string[] { "screen_tap1", "sit_front", "happy2", "idle1" };
            map["groom"] = new string[] { "happy3", "sit_front", "idle2", "idle1" };
            map["curious"] = new string[] { "sit_front", "idle3", "idle1" };
            return map;
        }

        public static Dictionary<string, Bitmap> LoadFolder(string folderPath) {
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

        public static Bitmap Resolve(Dictionary<string, Bitmap> bank, string desiredKey) {
            if (bank == null || bank.Count == 0) {
                return CreateFallbackPetBitmap();
            }
            Bitmap found = null;
            if (!string.IsNullOrEmpty(desiredKey) && bank.TryGetValue(desiredKey, out found)) {
                return found;
            }
            string[] chain = null;
            if (!string.IsNullOrEmpty(desiredKey) && FallbackMap.TryGetValue(desiredKey, out chain)) {
                for (int i = 0; i < chain.Length; i++) {
                    if (bank.TryGetValue(chain[i], out found)) {
                        return found;
                    }
                }
            }
            if (bank.TryGetValue("idle1", out found)) return found;
            foreach (KeyValuePair<string, Bitmap> kv in bank) {
                return kv.Value;
            }
            return CreateFallbackPetBitmap();
        }

        public static Bitmap CreateFallbackPetBitmap() {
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
        public static Bitmap CreateBallBitmap(string speciesKey, float angleDeg, int size) {
            Bitmap bmp = new Bitmap(size, size, PixelFormat.Format32bppPArgb);
            using (Graphics g = Graphics.FromImage(bmp)) {
                g.Clear(Color.Transparent);
                g.InterpolationMode = InterpolationMode.NearestNeighbor;
                g.PixelOffsetMode = PixelOffsetMode.Half;
                g.SmoothingMode = SmoothingMode.None;
                g.TranslateTransform(size / 2.0f, size / 2.0f);
                g.RotateTransform(angleDeg);
                g.TranslateTransform(-size / 2.0f, -size / 2.0f);

                bool isDog = string.Equals(speciesKey, "cachorro", StringComparison.OrdinalIgnoreCase);
                Color mainColor = isDog ? Color.FromArgb(255, 198, 232, 42) : Color.FromArgb(255, 226, 74, 118);
                Color shadeColor = isDog ? Color.FromArgb(255, 148, 186, 24) : Color.FromArgb(255, 168, 36, 78);
                Color stripeColor = isDog ? Color.FromArgb(255, 250, 252, 244) : Color.FromArgb(255, 252, 174, 198);
                Color dark = Color.FromArgb(255, 28, 24, 24);

                int pad = 4;
                int d = size - pad * 2;
                using (SolidBrush bDark = new SolidBrush(dark))
                using (SolidBrush bMain = new SolidBrush(mainColor))
                using (SolidBrush bShade = new SolidBrush(shadeColor))
                using (Pen pStripe = new Pen(stripeColor, 3.0f)) {
                    g.FillEllipse(bDark, pad - 2, pad - 2, d + 4, d + 4);
                    g.FillEllipse(bMain, pad, pad, d, d);
                    g.FillPie(bShade, pad, pad, d, d, 30, 140);
                    if (isDog) {
                        g.DrawArc(pStripe, pad - 6, pad + 4, d - 6, d - 8, -60, 120);
                        g.DrawArc(pStripe, pad + 12, pad + 4, d - 6, d - 8, 120, 120);
                    } else {
                        g.DrawLine(pStripe, pad + 5, pad + 8, pad + d - 6, pad + d - 10);
                        g.DrawLine(pStripe, pad + 8, pad + d - 8, pad + d - 5, pad + 10);
                        g.DrawLine(pStripe, pad + 4, size / 2, pad + d - 4, size / 2 - 4);
                    }
                }
            }
            return bmp;
        }

        public static Bitmap CreateGroundPreyBitmap(bool facingLeft, int frame, int w, int h) {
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
                    // Rabo de corda
                    g.FillRectangle(pink, 4, 22 + bob, 14, 4);
                    g.FillRectangle(pink, 2, 18 + bob, 6, 4);
                    // Chavinha dourada de corda girando
                    g.FillRectangle(dark, 22, 6 + bob, 10, 10);
                    g.FillRectangle(key, 24, 8 + bob, 6, 6);
                    // Corpo do ratinho
                    g.FillRectangle(dark, 14, 14 + bob, 32, 20);
                    g.FillRectangle(body, 16, 16 + bob, 28, 16);
                    g.FillRectangle(light, 20, 18 + bob, 16, 6);
                    // Orelha redonda
                    g.FillRectangle(dark, 32, 8 + bob, 10, 10);
                    g.FillRectangle(pink, 34, 10 + bob, 6, 6);
                    // Focinho e olho
                    g.FillRectangle(pink, 46, 22 + bob, 4, 4);
                    g.FillRectangle(dark, 40, 20 + bob, 4, 4);
                    // Rodinhas/patas
                    int legShift = (frame % 2 == 0) ? 0 : 3;
                    g.FillRectangle(dark, 18 + legShift, 34, 6, 4);
                    g.FillRectangle(dark, 34 - legShift, 34, 6, 4);
                }
            }
            return bmp;
        }

        public static Bitmap CreateButterflyBitmap(bool facingLeft, int frame, int w, int h) {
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
                    // Asas traseiras e dianteiras
                    g.FillRectangle(dark, 8, 8 + wingLift, 18, 16 - (wingLift / 2));
                    g.FillRectangle(wingTop, 10, 10 + wingLift, 14, 12 - (wingLift / 2));
                    g.FillRectangle(spot, 14, 12 + wingLift, 4, 4);

                    g.FillRectangle(dark, 24, 6 + wingLift, 20, 18 - (wingLift / 2));
                    g.FillRectangle(wingBot, 26, 8 + wingLift, 16, 14 - (wingLift / 2));
                    g.FillRectangle(spot, 32, 12 + wingLift, 4, 4);

                    // Corpinho e antenas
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
        private string speciesKey;
        public float X;
        public float Y;
        public float Vx;
        public float Vy;
        public float Angle;
        public bool Dragging;
        private Point dragOffset;
        private Point lastMouse;
        private Bitmap[] loadedSprites;
        private int ballSize = 44;

        protected override CreateParams CreateParams {
            get {
                CreateParams cp = base.CreateParams;
                cp.ExStyle |= NativeMethods.WS_EX_LAYERED | NativeMethods.WS_EX_TOOLWINDOW | NativeMethods.WS_EX_TOPMOST;
                return cp;
            }
        }

        public BallForm(PixelBichoController ctrl, string species, string toysFolder) {
            controller = ctrl;
            speciesKey = species;
            this.FormBorderStyle = FormBorderStyle.None;
            this.ShowInTaskbar = false;
            this.TopMost = true;
            this.Size = new Size(ballSize, ballSize);
            this.ContextMenuStrip = ctrl.SharedMenu;

            loadedSprites = LoadToyBallSprites(toysFolder);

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
                    Vx = (cur.X - lastMouse.X) * 0.72f;
                    Vy = (cur.Y - lastMouse.Y) * 0.72f;
                    lastMouse = cur;
                    X = cur.X - dragOffset.X;
                    Y = cur.Y - dragOffset.Y;
                }
            };
            this.MouseUp += delegate(object s, MouseEventArgs e) {
                if (Dragging) {
                    Dragging = false;
                    if (Vx > 22f) Vx = 22f;
                    if (Vx < -22f) Vx = -22f;
                    if (Vy > 18f) Vy = 18f;
                    if (Vy < -20f) Vy = -20f;
                    controller.RegisterUserInteraction();
                }
            };
        }

        private Bitmap[] LoadToyBallSprites(string toysFolder) {
            List<Bitmap> list = new List<Bitmap>();
            if (!string.IsNullOrEmpty(toysFolder) && Directory.Exists(toysFolder)) {
                for (int i = 1; i <= 4; i++) {
                    string p = Path.Combine(toysFolder, string.Format("ball{0}.png", i));
                    if (File.Exists(p)) {
                        try {
                            using (Bitmap raw = new Bitmap(p)) {
                                Bitmap pargb = new Bitmap(ballSize, ballSize, PixelFormat.Format32bppPArgb);
                                using (Graphics g = Graphics.FromImage(pargb)) {
                                    g.Clear(Color.Transparent);
                                    g.InterpolationMode = InterpolationMode.NearestNeighbor;
                                    g.PixelOffsetMode = PixelOffsetMode.Half;
                                    g.DrawImage(raw, 0, 0, ballSize, ballSize);
                                }
                                list.Add(pargb);
                            }
                        } catch { }
                    }
                }
            }
            return list.ToArray();
        }

        public void Toss(float startX, float startY, float vx, float vy) {
            X = startX;
            Y = startY;
            Vx = vx;
            Vy = vy;
            if (!this.Visible) {
                this.Show();
            }
            Render();
        }

        public void KickByPet(float petCenterX, bool isGrumpy) {
            Rectangle wa = Screen.PrimaryScreen.WorkingArea;
            float ballCenterX = X + (ballSize / 2.0f);
            float screenCenterX = wa.Left + (wa.Width / 2.0f);
            float basePower = isGrumpy ? 15.5f : 11.2f;
            float kickDir = (ballCenterX >= petCenterX) ? 1.0f : -1.0f;

            // Anti-travamento nos cantos: se estiver a < 90px das bordas, força impulso para o centro da tela
            if (ballCenterX < wa.Left + 90) {
                kickDir = 1.0f;
                basePower = Math.Max(basePower, 13.0f);
            } else if (ballCenterX > wa.Right - 90) {
                kickDir = -1.0f;
                basePower = Math.Max(basePower, 13.0f);
            } else if (Math.Abs(ballCenterX - screenCenterX) > (wa.Width * 0.42f)) {
                kickDir = (screenCenterX > ballCenterX) ? 1.0f : -1.0f;
            }

            Vx = kickDir * basePower;
            Vy = isGrumpy ? -13.5f : -10.5f;
        }

        public void StepPhysics() {
            if (!this.Visible) return;
            Rectangle wa = Screen.PrimaryScreen.WorkingArea;
            float floorY = wa.Bottom - ballSize;

            if (!Dragging) {
                Vy += 0.62f;
                X += Vx;
                Y += Vy;

                if (Y >= floorY) {
                    Y = floorY;
                    if (Math.Abs(Vy) > 2.4f) {
                        Vy = -Vy * 0.68f;
                    } else {
                        Vy = 0;
                    }
                    Vx *= 0.965f;
                    if (Math.Abs(Vx) < 0.08f) Vx = 0;
                }

                if (X < wa.Left) {
                    X = wa.Left;
                    Vx = Math.Abs(Vx) * 0.82f;
                    if (Vx < 2.2f) Vx = 2.2f;
                }
                if (X > wa.Right - ballSize) {
                    X = wa.Right - ballSize;
                    Vx = -Math.Abs(Vx) * 0.82f;
                    if (Vx > -2.2f) Vx = -2.2f;
                }
                if (Y < wa.Top) {
                    Y = wa.Top;
                    Vy = Math.Abs(Vy) * 0.7f;
                }

                Angle = (Angle + Vx * 4.5f) % 360.0f;
            }

            Render();
        }

        public void Render() {
            if (!this.Visible || !this.IsHandleCreated) return;
            using (Bitmap frame = ToyArtFactory.CreateBallBitmap(speciesKey, Angle, ballSize)) {
                NativeMethods.ApplyLayeredBitmap(this.Handle, frame, (int)X, (int)Y);
            }
        }

        protected override void Dispose(bool disposing) {
            if (disposing && loadedSprites != null) {
                for (int i = 0; i < loadedSprites.Length; i++) {
                    if (loadedSprites[i] != null) loadedSprites[i].Dispose();
                }
            }
            base.Dispose(disposing);
        }
    }

    internal class PreyForm : Form {
        private PixelBichoController controller;
        public string PreyKind; // "mouse" ou "butterfly"
        public float X;
        public float Y;
        public float Vx;
        public float Vy;
        public bool FacingLeft;
        private float wavePhase;
        private float butterflyBaseY;
        private int animTick;
        private int panicCooldown;
        private int preyW = 54;
        private int preyH = 40;
        private Random rng = new Random(Guid.NewGuid().GetHashCode());

        protected override CreateParams CreateParams {
            get {
                CreateParams cp = base.CreateParams;
                cp.ExStyle |= NativeMethods.WS_EX_LAYERED | NativeMethods.WS_EX_TOOLWINDOW | NativeMethods.WS_EX_TOPMOST;
                return cp;
            }
        }

        public PreyForm(PixelBichoController ctrl) {
            controller = ctrl;
            PreyKind = "mouse";
            this.FormBorderStyle = FormBorderStyle.None;
            this.ShowInTaskbar = false;
            this.TopMost = true;
            this.Size = new Size(preyW, preyH);
            this.ContextMenuStrip = ctrl.SharedMenu;

            this.MouseClick += delegate(object s, MouseEventArgs e) {
                if (e.Button == MouseButtons.Left) {
                    controller.RegisterUserInteraction();
                    TriggerPanicBolt(true);
                }
            };
        }

        public void Spawn(string kind) {
            Rectangle wa = Screen.PrimaryScreen.WorkingArea;
            PreyKind = (string.Equals(kind, "butterfly", StringComparison.OrdinalIgnoreCase)) ? "butterfly" : "mouse";
            X = wa.Left + (wa.Width * 0.25f) + (float)(rng.NextDouble() * wa.Width * 0.5f);
            if (PreyKind == "butterfly") {
                butterflyBaseY = wa.Bottom - 165;
                Y = butterflyBaseY;
                Vx = (rng.Next(2) == 0) ? 2.6f : -2.6f;
                Vy = 0;
            } else {
                Y = wa.Bottom - preyH;
                Vx = (rng.Next(2) == 0) ? 3.2f : -3.2f;
                Vy = 0;
            }
            FacingLeft = (Vx < 0);
            panicCooldown = 0;
            if (!this.Visible) this.Show();
            Render();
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
            Vx = dir * 9.8f;
            Vy = -7.6f;
            FacingLeft = (Vx < 0);
            panicCooldown = 36;
        }

        public void StepPhysics(List<PetForm> pets) {
            if (!this.Visible) return;
            animTick++;
            if (panicCooldown > 0) panicCooldown--;

            Rectangle wa = Screen.PrimaryScreen.WorkingArea;

            if (PreyKind == "butterfly") {
                wavePhase += 0.08f;
                X += Vx;
                Y = butterflyBaseY + (float)Math.Sin(wavePhase) * 34.0f;
                if (X < wa.Left + 80) {
                    X = wa.Left + 80;
                    Vx = Math.Abs(Vx);
                } else if (X > wa.Right - preyW - 80) {
                    X = wa.Right - preyW - 80;
                    Vx = -Math.Abs(Vx);
                }
                if (rng.Next(140) == 0) {
                    butterflyBaseY = wa.Bottom - 125 - rng.Next(85);
                }
                FacingLeft = (Vx < 0);
            } else {
                float floorY = wa.Bottom - preyH;

                // Encontra o pet mais próximo
                float nearestDist = 99999f;
                float nearestPetX = X;
                for (int i = 0; i < pets.Count; i++) {
                    PetForm pf = pets[i];
                    if (pf == null || !pf.Visible) continue;
                    float dx = (pf.X + pf.Width / 2.0f) - (X + preyW / 2.0f);
                    float dist = Math.Abs(dx);
                    if (dist < nearestDist) {
                        nearestDist = dist;
                        nearestPetX = pf.X + pf.Width / 2.0f;
                    }
                }

                // Panic Bolt anti-travamento perto das bordas (< 120px) com cooldown anti-vibração
                bool nearLeftEdge = (X < wa.Left + 120);
                bool nearRightEdge = (X > wa.Right - preyW - 120);

                if (panicCooldown == 0 && (nearLeftEdge || nearRightEdge) && nearestDist < 240) {
                    TriggerPanicBolt(true);
                } else if (panicCooldown == 0 && nearestDist < 180) {
                    float awayDir = (X + preyW / 2.0f >= nearestPetX) ? 1.0f : -1.0f;
                    if (nearLeftEdge) awayDir = 1.0f;
                    if (nearRightEdge) awayDir = -1.0f;
                    Vx = awayDir * 7.4f;
                    FacingLeft = (Vx < 0);
                    panicCooldown = 16;
                } else {
                    // Desacelera suavemente para trote normal
                    if (Math.Abs(Vx) > 3.2f) {
                        Vx *= 0.96f;
                    } else if (Math.Abs(Vx) < 1.5f) {
                        Vx = (FacingLeft ? -2.4f : 2.4f);
                    }
                }

                Vy += 0.65f;
                X += Vx;
                Y += Vy;

                if (Y >= floorY) {
                    Y = floorY;
                    Vy = 0;
                }

                if (X < wa.Left + 10) {
                    X = wa.Left + 10;
                    Vx = Math.Abs(Vx);
                    if (Vx < 4.5f) Vx = 4.5f;
                    FacingLeft = false;
                    panicCooldown = Math.Max(panicCooldown, 24);
                } else if (X > wa.Right - preyW - 10) {
                    X = wa.Right - preyW - 10;
                    Vx = -Math.Abs(Vx);
                    if (Vx > -4.5f) Vx = -4.5f;
                    FacingLeft = true;
                    panicCooldown = Math.Max(panicCooldown, 24);
                }
            }

            Render();
        }

        public void Render() {
            if (!this.Visible || !this.IsHandleCreated) return;
            int frame = (animTick / 4) % 2;
            Bitmap frameBmp = (PreyKind == "butterfly")
                ? ToyArtFactory.CreateButterflyBitmap(FacingLeft, frame, preyW, preyH)
                : ToyArtFactory.CreateGroundPreyBitmap(FacingLeft, frame, preyW, preyH);
            using (frameBmp) {
                NativeMethods.ApplyLayeredBitmap(this.Handle, frameBmp, (int)X, (int)Y);
            }
        }
    }

    internal class PetForm : Form {
        private PixelBichoController controller;
        public PetProfileConfig Profile;
        private Dictionary<string, Bitmap> sprites;
        private Random rng;

        public float X;
        public float Y;
        public float Vx;
        public float Vy;
        public bool FacingLeft;
        public bool Dragging;
        private Point dragOffset;
        private Point dragStartCursor;
        private bool dragMoved;

        public string State;
        public int StateTicks;
        public int FrameTick;
        private float stepDistAccum;
        private int walkCycleIdx;
        private int runCycleIdx;

        private int irritationMeter;
        private int hoverTicks;
        private int recentPetsCount;
        private int petCooldownTicks;
        private int boredomTicks;
        private int tapBubbleCooldown;
        private float scaleFactor = 1.0f;
        private int baseCanvasW;
        private int baseCanvasH;
        private const int OverlayMarginTop = 44;
        private const int OverlayMarginSide = 26;

        // Duo state
        public bool IsTagChaser;
        public int TagCooldown;

        private List<ParticleItem> particles = new List<ParticleItem>();
        private List<ScratchOverlay> scratches = new List<ScratchOverlay>();

        protected override CreateParams CreateParams {
            get {
                CreateParams cp = base.CreateParams;
                cp.ExStyle |= NativeMethods.WS_EX_LAYERED | NativeMethods.WS_EX_TOOLWINDOW | NativeMethods.WS_EX_TOPMOST;
                return cp;
            }
        }

        public PetForm(PixelBichoController ctrl, PetProfileConfig profile, string baseDir, int canvasW, int canvasH, int seedOffset) {
            controller = ctrl;
            Profile = profile;
            baseCanvasW = canvasW;
            baseCanvasH = canvasH;
            rng = new Random(Guid.NewGuid().GetHashCode() + seedOffset * 97);

            string fullFolder = Path.Combine(baseDir, profile.SpriteFolder.Replace('/', Path.DirectorySeparatorChar));
            sprites = SpriteBankHelper.LoadFolder(fullFolder);

            this.FormBorderStyle = FormBorderStyle.None;
            this.ShowInTaskbar = false;
            this.TopMost = true;
            this.ContextMenuStrip = ctrl.SharedMenu;

            ApplyScale(1.0f, true);

            Rectangle wa = Screen.PrimaryScreen.WorkingArea;
            X = wa.Left + (wa.Width / 2.0f) - (this.Width / 2.0f) + (seedOffset * 130);
            if (X < wa.Left) X = wa.Left + 20;
            if (X > wa.Right - this.Width) X = wa.Right - this.Width - 20;
            Y = wa.Bottom - this.Height;

            State = "walk";
            StateTicks = 90;
            FacingLeft = (seedOffset % 2 == 1);

            this.MouseDown += delegate(object s, MouseEventArgs e) {
                if (e.Button == MouseButtons.Left) {
                    Dragging = true;
                    dragMoved = false;
                    dragOffset = new Point(e.X, e.Y);
                    dragStartCursor = Cursor.Position;
                    controller.RegisterUserInteraction();
                }
            };
            this.MouseMove += delegate(object s, MouseEventArgs e) {
                if (Dragging) {
                    Point cur = Cursor.Position;
                    if (Math.Abs(cur.X - dragStartCursor.X) > 6 || Math.Abs(cur.Y - dragStartCursor.Y) > 6) {
                        dragMoved = true;
                        State = "grab";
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
                    Rectangle area = Screen.PrimaryScreen.WorkingArea;
                    int floorY = area.Bottom - this.Height;
                    if (dragMoved) {
                        if (Y < floorY - 6) {
                            State = "fall";
                            Vy = 1.5f;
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

        public Bitmap GetIconSourceBitmap() {
            return SpriteBankHelper.Resolve(sprites, "happy1");
        }

        public float CenterX {
            get { return X + (this.Width / 2.0f); }
        }

        public float GroundY {
            get { return Screen.PrimaryScreen.WorkingArea.Bottom - this.Height; }
        }

        public void ApplyScale(float nextScale, bool initial) {
            Rectangle wa = Screen.PrimaryScreen.WorkingArea;
            float prevBottom = Y + this.Height;
            float prevCenterX = X + (this.Width / 2.0f);
            scaleFactor = nextScale;
            int spriteW = (int)Math.Round(baseCanvasW * scaleFactor);
            int spriteH = (int)Math.Round(baseCanvasH * scaleFactor);
            this.Size = new Size(spriteW + OverlayMarginSide * 2, spriteH + OverlayMarginTop);
            if (!initial) {
                X = prevCenterX - (this.Width / 2.0f);
                if (X < wa.Left) X = wa.Left;
                if (X > wa.Right - this.Width) X = wa.Right - this.Width;
                Y = wa.Bottom - this.Height;
                if (prevBottom < wa.Bottom - 20) {
                    Y = Math.Min(wa.Bottom - this.Height, prevBottom - this.Height);
                }
            }
        }

        public void ResetBoredom() {
            boredomTicks = 0;
            if (State == "screen_tap") {
                State = "happy";
                StateTicks = 40;
            }
        }

        public void SpawnDustPuff() {
            ParticleItem p = new ParticleItem();
            p.Kind = "dust";
            p.X = (this.Width / 2.0f) + (FacingLeft ? 28.0f : -28.0f) + (float)(rng.Next(-8, 9));
            p.Y = this.Height - 10.0f + (float)(rng.Next(-4, 3));
            p.Vx = FacingLeft ? 1.1f : -1.1f;
            p.Vy = -0.35f - (float)(rng.NextDouble() * 0.4);
            p.Size = 6.0f + (float)rng.Next(5);
            p.Life = 18;
            p.MaxLife = 18;
            p.Color = Color.FromArgb(200, 224, 220, 214);
            particles.Add(p);
        }

        public void SpawnFloatingParticle(string text, Color color, int life) {
            ParticleItem p = new ParticleItem();
            p.Kind = "text";
            p.Text = text;
            p.X = (this.Width / 2.0f) + (float)rng.Next(-28, 29);
            p.Y = OverlayMarginTop + 10.0f + (float)rng.Next(-6, 8);
            p.Vx = (float)(rng.NextDouble() * 0.8 - 0.4);
            p.Vy = -0.85f;
            p.Size = 11.0f;
            p.Life = life;
            p.MaxLife = life;
            p.Color = color;
            particles.Add(p);
        }

        private void SpawnScratchMark() {
            ScratchOverlay sc = new ScratchOverlay();
            sc.Life = 28;
            sc.MaxLife = 28;
            sc.OffsetX = (this.Width / 2) + rng.Next(-22, 22);
            sc.OffsetY = OverlayMarginTop + 34 + rng.Next(-10, 18);
            scratches.Add(sc);
        }

        private void OnLandedFromDrop() {
            Y = GroundY;
            Vy = 0;
            SpawnDustPuff();
            SpawnDustPuff();
            if (Profile.Personality == "brabo" && rng.Next(100) < 60) {
                State = "hiss";
                StateTicks = 46;
                SpawnFloatingParticle("GRRR!", Color.FromArgb(255, 239, 68, 68), 38);
            } else {
                State = "idle";
                StateTicks = 30;
            }
        }

        public void HandleSinglePetClick() {
            controller.RegisterUserInteraction();
            if (State == "nap_together") {
                controller.PetBothDuringNap();
                return;
            }
            if (State == "sleep") {
                if (Profile.Personality == "preguicoso") {
                    SpawnFloatingParticle("YAWN...", Color.FromArgb(255, 148, 163, 184), 42);
                    State = "stretch";
                    StateTicks = 45;
                    return;
                }
            }

            if (Profile.Personality == "brabo") {
                recentPetsCount++;
                petCooldownTicks = 180;
                if (recentPetsCount <= 2 && irritationMeter < 65) {
                    State = "happy";
                    StateTicks = 42;
                    irritationMeter += 24;
                    SpawnFloatingParticle("\u2665", Color.FromArgb(255, 244, 63, 94), 36);
                } else {
                    TriggerGrumpyOutburst();
                }
                return;
            }

            State = "happy";
            StateTicks = (Profile.Personality == "carinhoso") ? 90 : 58;
            int hearts = (Profile.Personality == "carinhoso") ? 3 : 2;
            for (int i = 0; i < hearts; i++) {
                SpawnFloatingParticle("\u2665", Color.FromArgb(255, 244, 63, 94), 40 + i * 8);
            }
        }

        public void TriggerGrumpyOutburst() {
            int roll = rng.Next(3);
            irritationMeter = 0;
            recentPetsCount = 0;
            if (roll == 0) {
                State = "hiss";
                StateTicks = 52;
                SpawnFloatingParticle(rng.Next(2) == 0 ? "GRRR!" : "HISS!", Color.FromArgb(255, 239, 68, 68), 44);
            } else if (roll == 1) {
                State = "bite";
                StateTicks = 44;
                SpawnFloatingParticle("NHAC!", Color.FromArgb(255, 249, 115, 22), 42);
            } else {
                State = "scratch";
                StateTicks = 48;
                SpawnFloatingParticle("SLASH!", Color.FromArgb(255, 239, 68, 68), 44);
                SpawnScratchMark();
            }
        }

        public void HandleDoubleClick() {
            if (State == "nap_together") {
                controller.WakeBothFromNap();
                return;
            }
            if (Profile.Personality == "eletrico") {
                TriggerAcrobaticFlip();
            } else {
                TriggerJump();
            }
        }

        public void TriggerJump() {
            if (Y >= GroundY - 4) {
                Vy = (Profile.Personality == "eletrico") ? -13.5f : -11.2f;
                State = "jump";
                StateTicks = 36;
                SpawnDustPuff();
            }
        }

        public void TriggerAcrobaticFlip() {
            Vy = -14.0f;
            State = (rng.Next(2) == 0) ? "flip" : "spin_jump";
            StateTicks = 42;
            SpawnDustPuff();
            SpawnFloatingParticle("\u2726", Color.FromArgb(255, 250, 204, 21), 36);
            SpawnFloatingParticle("\u26A1", Color.FromArgb(255, 56, 189, 248), 36);
        }

        public void TriggerZoomies() {
            State = "zoomies";
            StateTicks = 150;
            FacingLeft = (rng.Next(2) == 0);
            SpawnFloatingParticle("ZOOM! \u26A1", Color.FromArgb(255, 250, 204, 21), 44);
        }

        public void TriggerScreenTap() {
            State = "screen_tap";
            StateTicks = 130;
            tapBubbleCooldown = 0;
        }

        public void TriggerPersonalitySpecial() {
            ResetBoredom();
            if (Profile.Personality == "brabo") {
                TriggerGrumpyOutburst();
            } else if (Profile.Personality == "eletrico") {
                if (rng.Next(2) == 0) TriggerZoomies();
                else TriggerAcrobaticFlip();
            } else if (Profile.Personality == "preguicoso") {
                State = "stretch";
                StateTicks = 80;
                SpawnFloatingParticle("YAWN...", Color.FromArgb(255, 148, 163, 184), 46);
            } else {
                State = "happy";
                StateTicks = 100;
                SpawnFloatingParticle("\u2665", Color.FromArgb(255, 244, 63, 94), 45);
                SpawnFloatingParticle("\u2665", Color.FromArgb(255, 251, 113, 133), 52);
                SpawnFloatingParticle("\u2665", Color.FromArgb(255, 244, 63, 94), 60);
            }
        }

        public void TriggerStretch() {
            ResetBoredom();
            State = "stretch";
            StateTicks = 85;
        }

        public void TriggerNap() {
            ResetBoredom();
            State = "sleep";
            StateTicks = 240;
            SpawnFloatingParticle("Zzz", Color.FromArgb(255, 148, 163, 184), 48);
        }

        public void TriggerWalk() {
            ResetBoredom();
            State = "walk";
            StateTicks = 130;
            FacingLeft = (rng.Next(2) == 0);
        }

        private void AdvanceDistanceSteps(float movedPx, bool isRunning) {
            float absMove = Math.Abs(movedPx);
            if (absMove < 0.05f) return;
            stepDistAccum += absMove;
            float threshold = (isRunning ? 22.0f : 17.0f) * scaleFactor;
            if (threshold < 10.0f) threshold = 10.0f;
            while (stepDistAccum >= threshold) {
                stepDistAccum -= threshold;
                if (isRunning) {
                    runCycleIdx = (runCycleIdx + 1) % 4;
                } else {
                    walkCycleIdx = (walkCycleIdx + 1) % 4;
                }
            }
        }

        public void StepSimulation(BallForm ball, PreyForm prey, PetForm partner, bool followMouse, bool autoEvents) {
            if (!this.Visible) return;
            FrameTick++;
            if (TagCooldown > 0) TagCooldown--;
            if (petCooldownTicks > 0) {
                petCooldownTicks--;
                if (petCooldownTicks == 0) recentPetsCount = 0;
            }

            UpdateParticles();

            Rectangle wa = Screen.PrimaryScreen.WorkingArea;
            float floorY = wa.Bottom - this.Height;

            if (Dragging && dragMoved) {
                Render();
                return;
            }

            // Medidor de irritação ao deixar cursor parado sobre pet brabo
            if (Profile.Personality == "brabo" && !Dragging) {
                Point cp = Cursor.Position;
                bool cursorOverPet = (cp.X >= X + 16 && cp.X <= X + this.Width - 16 && cp.Y >= Y + OverlayMarginTop && cp.Y <= Y + this.Height);
                if (cursorOverPet) {
                    hoverTicks++;
                    if (hoverTicks > 55 && State != "hiss" && State != "bite" && State != "scratch") {
                        hoverTicks = 0;
                        irritationMeter += 35;
                        if (irritationMeter >= 70) {
                            TriggerGrumpyOutburst();
                        } else {
                            State = "hiss";
                            StateTicks = 34;
                            SpawnFloatingParticle("GRRR!", Color.FromArgb(255, 239, 68, 68), 32);
                        }
                    }
                } else {
                    hoverTicks = 0;
                    if (irritationMeter > 0 && FrameTick % 20 == 0) irritationMeter--;
                }
            }

            // Gravidade e queda
            if (Y < floorY || Vy < 0) {
                Vy += 0.68f;
                Y += Vy;
                X += Vx;
                if (Y >= floorY) {
                    Y = floorY;
                    Vy = 0;
                    Vx = 0;
                    if (State == "fall" || State == "grab") {
                        OnLandedFromDrop();
                    } else if (State == "jump" || State == "flip" || State == "spin_jump") {
                        SpawnDustPuff();
                        State = "walk";
                        StateTicks = 70;
                    }
                }
            } else {
                // Medidor de tédio -> Bater / arranhar a tela
                int boredomLimit = 1150;
                if (Profile.Personality == "carinhoso") boredomLimit = 780;
                else if (Profile.Personality == "preguicoso") boredomLimit = 1650;
                else if (Profile.Personality == "eletrico") boredomLimit = 950;

                if (autoEvents && State != "sleep" && State != "nap_together" && State != "tag" && State != "tumble" && State != "screen_tap") {
                    boredomTicks++;
                    if (boredomTicks >= boredomLimit) {
                        boredomTicks = 0;
                        TriggerScreenTap();
                    }
                }

                // Prioridade de comportamento no chão
                if (State == "tumble") {
                    StateTicks--;
                    if (FrameTick % 6 == 0) SpawnDustPuff();
                    if (StateTicks <= 0) {
                        // Separa com pulinho e troca quem persegue no pega-pega!
                        Vy = -8.5f;
                        Vx = FacingLeft ? -4.5f : 4.5f;
                        IsTagChaser = !IsTagChaser;
                        TagCooldown = 45;
                        State = "tag";
                        StateTicks = 170;
                    }
                } else if (State == "tag" && partner != null && partner.Visible) {
                    StepDuoTag(partner, wa);
                } else if (State == "nap_together" && partner != null && partner.Visible) {
                    StepDuoNap(partner, wa);
                } else if (State == "screen_tap") {
                    StateTicks--;
                    if (tapBubbleCooldown <= 0) {
                        string[] shouts = new string[] { "TOC TOC!", "PAT PAT!", "EI!" };
                        SpawnFloatingParticle(shouts[rng.Next(shouts.Length)], Color.FromArgb(255, 59, 130, 246), 38);
                        if (Profile.Personality == "brabo") {
                            SpawnScratchMark();
                        }
                        tapBubbleCooldown = 42;
                    } else {
                        tapBubbleCooldown--;
                    }
                    if (StateTicks <= 0) {
                        State = "idle";
                        StateTicks = 50;
                    }
                } else if (State == "zoomies") {
                    StepZoomies(wa);
                } else if (prey != null && prey.Visible && State != "sleep" && State != "nap_together") {
                    StepChasePrey(prey);
                } else if (ball != null && ball.Visible && !ball.Dragging && State != "sleep" && State != "nap_together") {
                    StepChaseBall(ball);
                } else if (followMouse) {
                    StepFollowMouse();
                } else {
                    StepAutonomous(wa, autoEvents);
                }
            }

            if (X < wa.Left - OverlayMarginSide) {
                X = wa.Left - OverlayMarginSide;
                FacingLeft = false;
            }
            if (X > wa.Right - this.Width + OverlayMarginSide) {
                X = wa.Right - this.Width + OverlayMarginSide;
                FacingLeft = true;
            }

            Render();
        }

        private void StepZoomies(Rectangle wa) {
            StateTicks--;
            float dx = FacingLeft ? -Profile.SprintSpeed : Profile.SprintSpeed;
            X += dx;
            AdvanceDistanceSteps(dx, true);
            if (FrameTick % 4 == 0) SpawnDustPuff();
            if (FrameTick % 14 == 0) {
                SpawnFloatingParticle(rng.Next(2) == 0 ? "\u26A1" : "\u2726", Color.FromArgb(255, 250, 204, 21), 24);
            }
            if (X <= wa.Left) {
                FacingLeft = false;
                SpawnDustPuff();
            } else if (X >= wa.Right - this.Width) {
                FacingLeft = true;
                SpawnDustPuff();
            }
            if (StateTicks <= 0) {
                State = "happy";
                StateTicks = 45;
            }
        }

        private void StepChaseBall(BallForm ball) {
            float ballCenterX = ball.X + (ball.Width / 2.0f);
            float dx = ballCenterX - CenterX;
            if (Math.Abs(dx) > 36.0f) {
                FacingLeft = (dx < 0);
                bool run = Math.Abs(dx) > 120.0f;
                float spd = run ? Profile.RunSpeed : Profile.WalkSpeed;
                float move = (dx < 0 ? -spd : spd);
                X += move;
                State = run ? "run" : "walk";
                AdvanceDistanceSteps(move, run);
                if (run && FrameTick % 6 == 0) SpawnDustPuff();
            } else if (ball.Y >= Screen.PrimaryScreen.WorkingArea.Bottom - 120) {
                bool grumpyKick = (Profile.Personality == "brabo");
                ball.KickByPet(CenterX, grumpyKick);
                SpawnDustPuff();
                if (grumpyKick) {
                    State = "scratch";
                    StateTicks = 26;
                    SpawnFloatingParticle("POW!", Color.FromArgb(255, 239, 68, 68), 32);
                } else {
                    State = "happy";
                    StateTicks = 24;
                    SpawnFloatingParticle("BOOP!", Color.FromArgb(255, 37, 99, 235), 28);
                }
            }
        }

        private void StepChasePrey(PreyForm prey) {
            float preyCenterX = prey.X + (prey.Width / 2.0f);
            float dx = preyCenterX - CenterX;

            if (prey.PreyKind == "butterfly") {
                if (Math.Abs(dx) > 48.0f) {
                    FacingLeft = (dx < 0);
                    float move = (dx < 0 ? -Profile.RunSpeed * 0.8f : Profile.RunSpeed * 0.8f);
                    X += move;
                    State = "run";
                    AdvanceDistanceSteps(move, true);
                } else {
                    if (State != "crouch" && State != "jump" && State != "spin_jump") {
                        State = "crouch";
                        StateTicks = 18;
                    } else if (State == "crouch") {
                        StateTicks--;
                        if (StateTicks <= 0) {
                            Vy = -13.2f;
                            State = (Profile.Personality == "eletrico") ? "spin_jump" : "jump";
                            StateTicks = 32;
                            SpawnDustPuff();
                            SpawnFloatingParticle("\u2726", Color.FromArgb(255, 250, 204, 21), 24);
                        }
                    }
                }
            } else {
                // Caça presa de chão
                if (Profile.Personality == "eletrico" && Math.Abs(dx) > 130.0f && Math.Abs(dx) < 210.0f && State != "stalk" && rng.Next(45) == 0) {
                    State = "stalk";
                    StateTicks = 20;
                    FacingLeft = (dx < 0);
                    return;
                }
                if (State == "stalk" && StateTicks > 0) {
                    StateTicks--;
                    float sneak = (dx < 0 ? -1.4f : 1.4f);
                    X += sneak;
                    return;
                }
                if (Math.Abs(dx) > 42.0f) {
                    FacingLeft = (dx < 0);
                    float move = (dx < 0 ? -Profile.RunSpeed : Profile.RunSpeed);
                    X += move;
                    State = "run";
                    AdvanceDistanceSteps(move, true);
                    if (FrameTick % 5 == 0) SpawnDustPuff();
                } else {
                    Vy = -9.5f;
                    State = "jump";
                    StateTicks = 24;
                    SpawnFloatingParticle("PAW!", Color.FromArgb(255, 249, 115, 22), 26);
                }
            }
        }

        private void StepDuoTag(PetForm partner, Rectangle wa) {
            StateTicks--;
            float dx = partner.CenterX - CenterX;
            if (IsTagChaser) {
                FacingLeft = (dx < 0);
                float move = (dx < 0 ? -Profile.RunSpeed : Profile.RunSpeed);
                X += move;
                AdvanceDistanceSteps(move, true);
                if (FrameTick % 5 == 0) SpawnDustPuff();

                if (TagCooldown == 0 && Math.Abs(dx) < 58.0f && Math.Abs(Y - partner.Y) < 40.0f) {
                    // Embolada / rolada divertida!
                    State = "tumble";
                    StateTicks = 28;
                    partner.State = "tumble";
                    partner.StateTicks = 28;
                    SpawnDustPuff();
                    SpawnFloatingParticle(rng.Next(2) == 0 ? "POW!" : "NHAC!", Color.FromArgb(255, 249, 115, 22), 36);
                    partner.SpawnFloatingParticle("\u2726", Color.FromArgb(255, 250, 204, 21), 34);
                }
            } else {
                // Foge do perseguidor sem travar na quina
                float fleeDir = (dx >= 0) ? -1.0f : 1.0f;
                if (X < wa.Left + 110) fleeDir = 1.0f;
                if (X > wa.Right - this.Width - 110) fleeDir = -1.0f;
                FacingLeft = (fleeDir < 0);
                float move = fleeDir * (Profile.RunSpeed * 0.92f);
                X += move;
                AdvanceDistanceSteps(move, true);
                if (FrameTick % 6 == 0) SpawnDustPuff();
            }

            if (StateTicks <= 0) {
                State = "happy";
                StateTicks = 45;
            }
        }

        private void StepDuoNap(PetForm partner, Rectangle wa) {
            float targetX = (wa.Left + wa.Width / 2.0f) - (this.Width / 2.0f) + (IsTagChaser ? -52.0f : 52.0f);
            float dx = targetX - X;
            if (Math.Abs(dx) > 10.0f) {
                FacingLeft = (dx < 0);
                float move = (dx < 0 ? -Profile.WalkSpeed : Profile.WalkSpeed);
                X += move;
                AdvanceDistanceSteps(move, false);
            } else {
                FacingLeft = !IsTagChaser;
                if (FrameTick % 45 == 0) {
                    SpawnFloatingParticle(rng.Next(3) == 0 ? "\u2665" : "Zzz",
                        (rng.Next(3) == 0) ? Color.FromArgb(255, 244, 63, 94) : Color.FromArgb(255, 148, 163, 184), 48);
                }
            }
        }

        private void StepFollowMouse() {
            Point cp = Cursor.Position;
            float dx = cp.X - CenterX;
            if (Math.Abs(dx) > 26.0f) {
                FacingLeft = (dx < 0);
                bool run = Math.Abs(dx) > 180.0f;
                float spd = run ? Profile.RunSpeed : Profile.WalkSpeed;
                float move = (dx < 0 ? -spd : spd);
                X += move;
                State = run ? "run" : "walk";
                AdvanceDistanceSteps(move, run);
                if (run && FrameTick % 6 == 0) SpawnDustPuff();
            } else {
                State = (Profile.Personality == "brabo") ? "hiss" : "happy";
                if (FrameTick % 35 == 0 && Profile.Personality == "carinhoso") {
                    SpawnFloatingParticle("\u2665", Color.FromArgb(255, 244, 63, 94), 38);
                }
            }
        }

        private void StepAutonomous(Rectangle wa, bool autoEvents) {
            if (StateTicks > 0) {
                StateTicks--;
                if (State == "walk") {
                    float move = FacingLeft ? -Profile.WalkSpeed : Profile.WalkSpeed;
                    X += move;
                    AdvanceDistanceSteps(move, false);
                    if (X <= wa.Left + 8) FacingLeft = false;
                    if (X >= wa.Right - this.Width - 8) FacingLeft = true;
                } else if (State == "run" || State == "sprint") {
                    float spd = (State == "sprint") ? Profile.SprintSpeed : Profile.RunSpeed;
                    float move = FacingLeft ? -spd : spd;
                    X += move;
                    AdvanceDistanceSteps(move, true);
                    if (FrameTick % 5 == 0) SpawnDustPuff();
                    if (X <= wa.Left + 8) FacingLeft = false;
                    if (X >= wa.Right - this.Width - 8) FacingLeft = true;
                } else if (State == "sleep") {
                    if (FrameTick % 46 == 0) {
                        SpawnFloatingParticle("Zzz", Color.FromArgb(255, 148, 163, 184), 46);
                    }
                }
                return;
            }

            // Próximo estado ponderado pela personalidade
            int roll = rng.Next(100);
            if (Profile.Personality == "preguicoso") {
                if (roll < 42) { State = "sleep"; StateTicks = rng.Next(150, 290); }
                else if (roll < 64) { State = "stretch"; StateTicks = rng.Next(55, 95); }
                else if (roll < 86) { State = "walk"; StateTicks = rng.Next(70, 140); FacingLeft = (rng.Next(2) == 0); }
                else { State = "idle"; StateTicks = rng.Next(50, 100); }
            } else if (Profile.Personality == "eletrico") {
                if (autoEvents && roll < 20) { TriggerZoomies(); }
                else if (roll < 48) { State = "run"; StateTicks = rng.Next(60, 120); FacingLeft = (rng.Next(2) == 0); }
                else if (roll < 74) { State = "walk"; StateTicks = rng.Next(65, 130); FacingLeft = (rng.Next(2) == 0); }
                else if (roll < 88) { TriggerAcrobaticFlip(); }
                else { State = "idle"; StateTicks = rng.Next(35, 70); }
            } else if (Profile.Personality == "carinhoso") {
                if (roll < 36) { State = "walk"; StateTicks = rng.Next(75, 155); FacingLeft = (rng.Next(2) == 0); }
                else if (roll < 62) { State = "happy"; StateTicks = rng.Next(65, 110); SpawnFloatingParticle("\u2665", Color.FromArgb(255, 244, 63, 94), 44); }
                else if (roll < 82) { State = "idle"; StateTicks = rng.Next(50, 100); }
                else { State = "sleep"; StateTicks = rng.Next(100, 180); }
            } else {
                // brabo
                if (roll < 40) { State = "walk"; StateTicks = rng.Next(70, 150); FacingLeft = (rng.Next(2) == 0); }
                else if (roll < 62) { State = "idle"; StateTicks = rng.Next(50, 105); }
                else if (roll < 78) { State = "stretch"; StateTicks = rng.Next(50, 85); }
                else if (roll < 90) { State = "run"; StateTicks = rng.Next(50, 95); FacingLeft = (rng.Next(2) == 0); }
                else { State = "sleep"; StateTicks = rng.Next(95, 175); }
            }
        }

        private void UpdateParticles() {
            for (int i = particles.Count - 1; i >= 0; i--) {
                ParticleItem p = particles[i];
                p.X += p.Vx;
                p.Y += p.Vy;
                p.Life--;
                if (p.Life <= 0) particles.RemoveAt(i);
            }
            for (int i = scratches.Count - 1; i >= 0; i--) {
                scratches[i].Life--;
                if (scratches[i].Life <= 0) scratches.RemoveAt(i);
            }
        }

        private string ResolvePoseKey() {
            int f3 = (FrameTick / 9) % 3 + 1;
            int f2 = (FrameTick / 12) % 2 + 1;

            if (State == "walk") return string.Format("walk{0}", walkCycleIdx + 1);
            if (State == "run" || State == "tag") return string.Format("run{0}", runCycleIdx + 1);
            if (State == "sprint" || State == "zoomies") {
                return (FrameTick % 12 < 6) ? string.Format("run{0}", runCycleIdx + 1) : "sprint";
            }
            if (State == "tumble") return (FrameTick % 8 < 4) ? "flip" : "spin_jump";
            if (State == "sleep" || State == "nap_together") return string.Format("sleep{0}", f2);
            if (State == "stretch") return string.Format("stretch{0}", f2);
            if (State == "happy") return string.Format("happy{0}", f3);
            if (State == "fall") return string.Format("fall{0}", f2);
            if (State == "grab") return "grab";
            if (State == "crouch") return "crouch";
            if (State == "stalk") return "stalk";
            if (State == "jump") return "jump";
            if (State == "flip") return "flip";
            if (State == "spin_jump") return "spin_jump";
            if (State == "hiss") return "hiss";
            if (State == "bite") return "bite";
            if (State == "scratch") return (StateTicks > 30) ? "scratch_prep" : "scratch";
            if (State == "screen_tap") return string.Format("screen_tap{0}", f2);
            return string.Format("idle{0}", f3);
        }

        public void Render() {
            if (!this.Visible || !this.IsHandleCreated) return;
            string poseKey = ResolvePoseKey();
            Bitmap source = SpriteBankHelper.Resolve(sprites, poseKey);

            int spriteW = this.Width - OverlayMarginSide * 2;
            int spriteH = this.Height - OverlayMarginTop;

            using (Bitmap frame = new Bitmap(this.Width, this.Height, PixelFormat.Format32bppPArgb)) {
                using (Graphics g = Graphics.FromImage(frame)) {
                    g.Clear(Color.Transparent);
                    g.InterpolationMode = InterpolationMode.NearestNeighbor;
                    g.PixelOffsetMode = PixelOffsetMode.Half;

                    // Desenha o sprite do pet com espelhamento horizontal sem distorção
                    GraphicsState saved = g.Save();
                    if (FacingLeft) {
                        g.TranslateTransform(OverlayMarginSide + spriteW, OverlayMarginTop);
                        g.ScaleTransform(-1, 1);
                        g.DrawImage(source, 0, 0, spriteW, spriteH);
                    } else {
                        g.DrawImage(source, OverlayMarginSide, OverlayMarginTop, spriteW, spriteH);
                    }
                    g.Restore(saved);

                    // Risquinhos temporários de arranhão na tela (perfil brabo)
                    for (int i = 0; i < scratches.Count; i++) {
                        ScratchOverlay sc = scratches[i];
                        int alpha = Math.Max(0, Math.Min(230, (sc.Life * 230) / sc.MaxLife));
                        using (Pen clawPen = new Pen(Color.FromArgb(alpha, 255, 240, 240), 2.0f)) {
                            g.DrawLine(clawPen, sc.OffsetX - 10, sc.OffsetY - 12, sc.OffsetX + 8, sc.OffsetY + 12);
                            g.DrawLine(clawPen, sc.OffsetX - 2, sc.OffsetY - 14, sc.OffsetX + 16, sc.OffsetY + 10);
                            g.DrawLine(clawPen, sc.OffsetX + 6, sc.OffsetY - 12, sc.OffsetX + 24, sc.OffsetY + 12);
                        }
                    }

                    // Partículas (poeira nas patas, corações, Zzz, faíscas e balões de reação)
                    using (Font font = new Font("Segoe UI", 9.5f, FontStyle.Bold)) {
                        for (int i = 0; i < particles.Count; i++) {
                            ParticleItem p = particles[i];
                            int alpha = Math.Max(0, Math.Min(255, (p.Life * 255) / Math.Max(1, p.MaxLife)));
                            if (p.Kind == "dust") {
                                using (SolidBrush dustBrush = new SolidBrush(Color.FromArgb((alpha * 3) / 4, p.Color.R, p.Color.G, p.Color.B))) {
                                    g.FillEllipse(dustBrush, p.X, p.Y, p.Size, p.Size * 0.75f);
                                }
                            } else if (!string.IsNullOrEmpty(p.Text)) {
                                using (SolidBrush shadow = new SolidBrush(Color.FromArgb(alpha, 18, 18, 24)))
                                using (SolidBrush fg = new SolidBrush(Color.FromArgb(alpha, p.Color.R, p.Color.G, p.Color.B))) {
                                    g.DrawString(p.Text, font, shadow, p.X + 1, p.Y + 1);
                                    g.DrawString(p.Text, font, fg, p.X, p.Y);
                                }
                            }
                        }
                    }
                }

                NativeMethods.ApplyLayeredBitmap(this.Handle, frame, (int)X, (int)Y);
            }
        }

        protected override void Dispose(bool disposing) {
            if (disposing && sprites != null) {
                foreach (KeyValuePair<string, Bitmap> kv in sprites) {
                    if (kv.Value != null) kv.Value.Dispose();
                }
                sprites.Clear();
            }
            base.Dispose(disposing);
        }
    }

    public class PixelBichoController : ApplicationContext {
        private string baseDir;
        private List<PetForm> pets = new List<PetForm>();
        private BallForm ballForm;
        private PreyForm preyForm;
        private Timer loopTimer;
        private NotifyIcon trayIcon;
        private IntPtr trayIconHandle = IntPtr.Zero;
        public ContextMenuStrip SharedMenu;

        private bool followMouse = false;
        private bool autoEvents = true;
        private bool contextMenuOpen = false;
        private bool allHidden = false;
        private int tickCount = 0;
        private Random rng = new Random();

        private ToolStripMenuItem followItem;
        private ToolStripMenuItem autoEventsItem;
        private ToolStripMenuItem toggleBallItem;
        private ToolStripMenuItem toggleAllItem;

        public PixelBichoController(string dir, string configPath) {
            baseDir = dir;
            JavaScriptSerializer serializer = new JavaScriptSerializer();
            Dictionary<string, object> cfg = serializer.Deserialize<Dictionary<string, object>>(File.ReadAllText(configPath));

            int canvasW = 220;
            int canvasH = 180;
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
                pf.Render();
            }

            string toysDir = Path.Combine(baseDir, "sprites", "toys");
            string primarySpecies = (profiles.Count > 0) ? profiles[0].Species : "gato";
            ballForm = new BallForm(this, primarySpecies, toysDir);
            preyForm = new PreyForm(this);

            SetupTrayIcon(profiles);

            loopTimer = new Timer();
            loopTimer.Interval = 20; // ~50 FPS
            loopTimer.Tick += delegate(object s, EventArgs e) { OnTick(); };
            loopTimer.Start();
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
                        if (sp.ContainsKey("walk")) p.WalkSpeed = Convert.ToSingle(sp["walk"]);
                        if (sp.ContainsKey("run")) p.RunSpeed = Convert.ToSingle(sp["run"]);
                        if (sp.ContainsKey("sprint")) p.SprintSpeed = Convert.ToSingle(sp["sprint"]);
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

            string headerText = (profiles.Count > 1)
                ? string.Format("{0} & {1}", profiles[0].Name, profiles[1].Name)
                : string.Format("{0} ({1})", profiles[0].Name, profiles[0].Personality);

            ToolStripMenuItem header = new ToolStripMenuItem(headerText);
            header.Enabled = false;
            SharedMenu.Items.Add(header);
            SharedMenu.Items.Add(new ToolStripSeparator());

            // Ações rápidas
            SharedMenu.Items.Add("Fazer carinho", null, delegate(object s, EventArgs e) {
                RegisterUserInteraction();
                for (int i = 0; i < pets.Count; i++) pets[i].HandleSinglePetClick();
            });

            SharedMenu.Items.Add(GetSpecialActionLabel(profiles[0].Personality), null, delegate(object s, EventArgs e) {
                RegisterUserInteraction();
                for (int i = 0; i < pets.Count; i++) pets[i].TriggerPersonalitySpecial();
            });

            SharedMenu.Items.Add("Bater na tela", null, delegate(object s, EventArgs e) {
                for (int i = 0; i < pets.Count; i++) pets[i].TriggerScreenTap();
            });

            SharedMenu.Items.Add("Dar um pulo", null, delegate(object s, EventArgs e) {
                RegisterUserInteraction();
                for (int i = 0; i < pets.Count; i++) pets[i].TriggerJump();
            });

            SharedMenu.Items.Add(new ToolStripSeparator());

            // Brinquedos
            ToolStripMenuItem toysMenu = new ToolStripMenuItem("Brinquedos");
            toysMenu.DropDownItems.Add("Jogar bolinha", null, delegate(object s, EventArgs e) {
                RegisterUserInteraction();
                Rectangle wa = Screen.PrimaryScreen.WorkingArea;
                float vx = (rng.Next(2) == 0) ? 9.5f : -9.5f;
                ballForm.Toss(wa.Left + wa.Width / 2.0f, wa.Bottom - 260, vx, -6.5f);
            });
            toggleBallItem = new ToolStripMenuItem("Mostrar / Ocultar bolinha", null, delegate(object s, EventArgs e) {
                if (ballForm.Visible) {
                    ballForm.Hide();
                } else {
                    Rectangle wa = Screen.PrimaryScreen.WorkingArea;
                    ballForm.Toss(wa.Left + wa.Width / 2.0f, wa.Bottom - 220, 7.5f, -5.0f);
                }
            });
            toysMenu.DropDownItems.Add(toggleBallItem);
            SharedMenu.Items.Add(toysMenu);

            // Caçar
            ToolStripMenuItem huntMenu = new ToolStripMenuItem("Caçar");
            huntMenu.DropDownItems.Add("Soltar presa de chão (ratinho)", null, delegate(object s, EventArgs e) {
                RegisterUserInteraction();
                preyForm.Spawn("mouse");
            });
            huntMenu.DropDownItems.Add("Soltar borboleta", null, delegate(object s, EventArgs e) {
                RegisterUserInteraction();
                preyForm.Spawn("butterfly");
            });
            huntMenu.DropDownItems.Add("Recolher caça", null, delegate(object s, EventArgs e) {
                preyForm.Hide();
            });
            SharedMenu.Items.Add(huntMenu);

            // Brincadeiras em dupla (apenas se houver 2 pets)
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
                                pets[petIndex].Render();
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

            // Comportamento
            ToolStripMenuItem behaviorMenu = new ToolStripMenuItem("Comportamento");
            followItem = new ToolStripMenuItem("Seguir o mouse");
            followItem.CheckOnClick = true;
            followItem.Click += delegate(object s, EventArgs e) { followMouse = followItem.Checked; };
            behaviorMenu.DropDownItems.Add(followItem);
            behaviorMenu.DropDownItems.Add("Andar pela tela", null, delegate(object s, EventArgs e) {
                for (int i = 0; i < pets.Count; i++) pets[i].TriggerWalk();
            });
            behaviorMenu.DropDownItems.Add("Espreguiçar", null, delegate(object s, EventArgs e) {
                for (int i = 0; i < pets.Count; i++) pets[i].TriggerStretch();
            });
            behaviorMenu.DropDownItems.Add("Tirar cochilo", null, delegate(object s, EventArgs e) {
                for (int i = 0; i < pets.Count; i++) pets[i].TriggerNap();
            });
            autoEventsItem = new ToolStripMenuItem("Eventos automáticos");
            autoEventsItem.Checked = true;
            autoEventsItem.CheckOnClick = true;
            autoEventsItem.Click += delegate(object s, EventArgs e) { autoEvents = autoEventsItem.Checked; };
            behaviorMenu.DropDownItems.Add(autoEventsItem);
            SharedMenu.Items.Add(behaviorMenu);

            // Tamanho (P / M / G) mantendo alinhado no chão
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
            trayIcon.Text = (profiles.Count > 1)
                ? string.Format("PixelBicho — {0} & {1}", profiles[0].Name, profiles[1].Name)
                : string.Format("PixelBicho — {0}", profiles[0].Name);
            trayIcon.ContextMenuStrip = SharedMenu;
            trayIcon.DoubleClick += delegate(object s, EventArgs e) { ToggleAllVisibility(); };
            trayIcon.Visible = true;
        }

        public void RegisterUserInteraction() {
            for (int i = 0; i < pets.Count; i++) {
                pets[i].ResetBoredom();
            }
        }

        private void ResizeAllPets(float scale) {
            for (int i = 0; i < pets.Count; i++) {
                pets[i].ApplyScale(scale, false);
                pets[i].Render();
            }
        }

        private void ToggleAllVisibility() {
            allHidden = !allHidden;
            for (int i = 0; i < pets.Count; i++) {
                if (allHidden) pets[i].Hide();
                else { pets[i].Show(); pets[i].Render(); }
            }
            if (allHidden) {
                ballForm.Hide();
                preyForm.Hide();
                toggleAllItem.Text = "Mostrar tudo";
            } else {
                toggleAllItem.Text = "Ocultar tudo";
            }
        }

        public void StartDuoTag() {
            if (pets.Count < 2) return;
            RegisterUserInteraction();
            pets[0].Show();
            pets[1].Show();
            pets[0].State = "tag";
            pets[0].StateTicks = 260;
            pets[0].IsTagChaser = true;
            pets[1].State = "tag";
            pets[1].StateTicks = 260;
            pets[1].IsTagChaser = false;
            pets[0].SpawnFloatingParticle("PEGA!", Color.FromArgb(255, 249, 115, 22), 36);
        }

        public void StartDuoNap() {
            if (pets.Count < 2) return;
            RegisterUserInteraction();
            pets[0].Show();
            pets[1].Show();
            pets[0].State = "nap_together";
            pets[0].StateTicks = 400;
            pets[0].IsTagChaser = true;
            pets[1].State = "nap_together";
            pets[1].StateTicks = 400;
            pets[1].IsTagChaser = false;
        }

        public void PetBothDuringNap() {
            for (int i = 0; i < pets.Count; i++) {
                pets[i].SpawnFloatingParticle("\u2665", Color.FromArgb(255, 244, 63, 94), 44);
            }
        }

        public void WakeBothFromNap() {
            for (int i = 0; i < pets.Count; i++) {
                pets[i].TriggerStretch();
            }
        }

        private void OnTick() {
            tickCount++;

            // Eventos automáticos periódicos (caça espontânea ou interação em dupla)
            if (autoEvents && !allHidden && tickCount % 900 == 0 && !preyForm.Visible) {
                int ev = rng.Next(100);
                if (pets.Count > 1 && ev < 28) {
                    StartDuoTag();
                } else if (pets.Count > 1 && ev < 46) {
                    StartDuoNap();
                } else if (ev < 62) {
                    preyForm.Spawn(rng.Next(2) == 0 ? "mouse" : "butterfly");
                }
            }

            ballForm.StepPhysics();
            preyForm.StepPhysics(pets);

            for (int i = 0; i < pets.Count; i++) {
                PetForm partner = (pets.Count > 1) ? pets[i == 0 ? 1 : 0] : null;
                pets[i].StepSimulation(ballForm, preyForm, partner, followMouse, autoEvents);
            }

            // Mantém sempre sobre a barra de tarefas sem atrapalhar o menu de contexto
            if (!contextMenuOpen && tickCount % 25 == 0) {
                for (int i = 0; i < pets.Count; i++) {
                    if (pets[i].Visible) NativeMethods.KeepTopMost(pets[i].Handle);
                }
                if (ballForm.Visible) NativeMethods.KeepTopMost(ballForm.Handle);
                if (preyForm.Visible) NativeMethods.KeepTopMost(preyForm.Handle);
            }
        }

        public void Shutdown() {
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
            for (int i = 0; i < pets.Count; i++) {
                pets[i].Close();
                pets[i].Dispose();
            }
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


def align_bottom_canvas(img: Image.Image, canvas_w=220, canvas_h=180) -> Image.Image:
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
  const mainPet = order.pets[0]?.name || 'PixelPet';
  const secondPet = order.packageType === 'duo' && order.pets[1] ? order.pets[1].name : null;
  const displayNames = secondPet ? `${mainPet} & ${secondPet}` : mainPet;
  const orderNumber = order.orderNumber || 'ORDER';
  const personality = normalizeWindowsPersonality(order.pets[0]?.personality || 'carinhoso');

  const openBat = toWindowsCrlf(`@echo off
start "" wscript.exe "%~dp0iniciar-silencioso.vbs"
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
title PixelBicho Diagnostico - ${displayNames}
echo Iniciando motor nativo Windows de ${displayNames}...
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
1. Extraia TODOS os arquivos deste ZIP para uma pasta fixa (ex.: Documentos\\PixelBicho-${mainPet}).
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
- Abrir-Pet.bat          -> Atalho rápido (inicia sem janela preta)
- iniciar-silencioso.vbs -> Inicializador invisível para Windows / shell:startup
- diagnostico.bat        -> Execução com terminal visível para diagnóstico
- PixelPetEngine.ps1     -> Motor nativo Windows (WinForms + C# 5.0 + transparência real)
- pet-config.json        -> Configuração personalizada de espécie, personalidade e velocidades
- sprites/pet1/*.png     -> Sprites PNG transparentes alinhados pela base
${secondPet ? '- sprites/pet2/*.png     -> Sprites do segundo pet (modo Dupla)\n' : ''}- sprites/toys/*.png     -> Sprites dos brinquedos
- icon.png               -> Ícone 64x64 para a bandeja do relógio
`);

  return { openBat, silentVbs, diagnosticoBat, readme };
}
