import type { BackendOrderInput, PersonalityId } from './types.js';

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
    personality: PersonalityId;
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

function getBehaviorParams(personality: PersonalityId) {
  switch (personality) {
    case 'brabo':
      return {
        speeds: { walk: 2.3, run: 5.4, sprint: 6.5 },
        probabilities: {
          sleep: 0.14,
          play: 0.25,
          zoomies: 0.12,
          grumpyOnHover: 0.72,
          affectionHearts: 0.35,
        },
      };
    case 'eletrico':
      return {
        speeds: { walk: 3.1, run: 7.4, sprint: 11.2 },
        probabilities: {
          sleep: 0.08,
          play: 0.52,
          zoomies: 0.65,
          grumpyOnHover: 0.05,
          affectionHearts: 0.62,
        },
      };
    case 'dorminhoco':
      return {
        speeds: { walk: 1.5, run: 3.4, sprint: 4.5 },
        probabilities: {
          sleep: 0.62,
          play: 0.16,
          zoomies: 0.04,
          grumpyOnHover: 0.05,
          affectionHearts: 0.55,
        },
      };
    case 'carinhoso':
      return {
        speeds: { walk: 2.2, run: 5.0, sprint: 6.4 },
        probabilities: {
          sleep: 0.2,
          play: 0.38,
          zoomies: 0.15,
          grumpyOnHover: 0.02,
          affectionHearts: 0.88,
        },
      };
    default:
      return {
        speeds: { walk: 2.4, run: 5.5, sprint: 7.2 },
        probabilities: {
          sleep: 0.24,
          play: 0.35,
          zoomies: 0.22,
          grumpyOnHover: 0.15,
          affectionHearts: 0.65,
        },
      };
  }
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
    version: '8.0-HD',
    orderNumber: order.orderNumber || 'ORDER',
    packageType: order.packageType === 'duo' ? 'duo' : 'individual',
    duoMode: order.packageType === 'duo' && order.pets.length > 1,
    fps: 50,
    canvasSize: { width: frameW, height: frameH },
    pets: order.pets.map((pet) => ({
      name: pet.name || 'PixelPet',
      animalType: pet.customAnimalLabel?.trim() || pet.animalType,
      personality: pet.personality || 'carinhoso',
      accessories: Array.isArray(pet.accessories) ? pet.accessories : [],
      customDescription: pet.customDescription || '',
      ...getBehaviorParams(pet.personality || 'carinhoso'),
    })),
    activeToys: expandedToys,
    spriteFolders: {
      base: 'sprites/pet1',
      ...(order.packageType === 'duo' ? { secondary: 'sprites/pet2' } : {}),
      toys: 'sprites/toys',
    },
  };
}

export function buildWindowsEnginePs1(): string {
  return `<#
  PixelPet Studio — Motor Windows Nativo (.NET Framework + UpdateLayeredWindow)
  Roda nativamente no Windows 10/11 sem Node.js, Electron ou internet.
  Lê automaticamente o arquivo pet-config.json e os sprites PNG transparentes.
#>
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Web.Extensions

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$configPath = Join-Path $scriptDir "pet-config.json"
if (-not (Test-Path $configPath)) {
    [System.Windows.Forms.MessageBox]::Show("Arquivo pet-config.json não encontrado.", "PixelPet Studio")
    exit 1
}

$csharpCode = @"
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Web.Script.Serialization;
using System.Windows.Forms;

public class LayeredPetForm : Form {
    [DllImport("user32.dll", ExactSpelling = true, SetLastError = true)]
    private static extern bool UpdateLayeredWindow(IntPtr hwnd, IntPtr hdcDst, ref Point pptDst, ref Size psize, IntPtr hdcSrc, ref Point pptSrc, int crKey, ref BLENDFUNCTION pblend, int dwFlags);
    [DllImport("gdi32.dll", ExactSpelling = true, SetLastError = true)]
    private static extern IntPtr CreateCompatibleDC(IntPtr hDC);
    [DllImport("user32.dll", ExactSpelling = true, SetLastError = true)]
    private static extern IntPtr GetDC(IntPtr hWnd);
    [DllImport("user32.dll", ExactSpelling = true, SetLastError = true)]
    private static extern int ReleaseDC(IntPtr hWnd, IntPtr hDC);
    [DllImport("gdi32.dll", ExactSpelling = true, SetLastError = true)]
    private static extern bool DeleteDC(IntPtr hdc);
    [DllImport("gdi32.dll", ExactSpelling = true, SetLastError = true)]
    private static extern IntPtr SelectObject(IntPtr hDC, IntPtr hObject);
    [DllImport("gdi32.dll", ExactSpelling = true, SetLastError = true)]
    private static extern bool DeleteObject(IntPtr hObject);

    [StructLayout(LayoutKind.Sequential, Pack = 1)]
    private struct BLENDFUNCTION {
        public byte BlendOp;
        public byte BlendFlags;
        public byte SourceConstantAlpha;
        public byte AlphaFormat;
    }

    private const int WS_EX_LAYERED = 0x80000;
    private const int WS_EX_TOOLWINDOW = 0x80;
    private const int WS_EX_TOPMOST = 0x8;
    private const int ULW_ALPHA = 2;

    protected override CreateParams CreateParams {
        get {
            CreateParams cp = base.CreateParams;
            cp.ExStyle |= WS_EX_LAYERED | WS_EX_TOOLWINDOW | WS_EX_TOPMOST;
            return cp;
        }
    }

    private Dictionary<string, Bitmap> sprites = new Dictionary<string, Bitmap>();
    private Timer loopTimer;
    private NotifyIcon trayIcon;
    private Random rng = new Random();

    private string petName;
    private string personality;
    private float x, y, vx, vy;
    private bool facingLeft = false;
    private bool dragging = false;
    private bool followMouse = false;
    private Point dragOffset;
    private string state = "walk";
    private int frameTick = 0;
    private int stateTicks = 0;
    private int groundY;
    private float walkSpeed = 2.4f;
    private float runSpeed = 5.5f;

    public LayeredPetForm(string baseDir, string configFile) {
        this.FormBorderStyle = FormBorderStyle.None;
        this.ShowInTaskbar = false;
        this.TopMost = true;
        this.Size = new Size(128, 96);

        var serializer = new JavaScriptSerializer();
        var cfg = serializer.Deserialize<Dictionary<string, object>>(File.ReadAllText(configFile));
        if (cfg.ContainsKey("canvasSize")) {
            var cs = (Dictionary<string, object>)cfg["canvasSize"];
            this.Size = new Size(Convert.ToInt32(cs["width"]), Convert.ToInt32(cs["height"]));
        } else {
            this.Size = new Size(220, 180);
        }
        var petsList = (System.Collections.ArrayList)cfg["pets"];
        var firstPet = (Dictionary<string, object>)petsList[0];
        petName = firstPet["name"].ToString();
        personality = firstPet["personality"].ToString();
        var speeds = (Dictionary<string, object>)firstPet["speeds"];
        walkSpeed = Convert.ToSingle(speeds["walk"]);
        runSpeed = Convert.ToSingle(speeds["run"]);

        string spriteDir = Path.Combine(baseDir, "sprites", "pet1");
        foreach (string file in Directory.GetFiles(spriteDir, "*.png")) {
            string key = Path.GetFileNameWithoutExtension(file);
            sprites[key] = new Bitmap(file);
        }

        Rectangle wa = Screen.PrimaryScreen.WorkingArea;
        groundY = wa.Bottom - this.Height;
        x = wa.Width / 2f;
        y = groundY;
        vx = walkSpeed;

        ContextMenuStrip menu = new ContextMenuStrip();
        menu.Items.Add(petName + " (" + personality + ")").Enabled = false;
        menu.Items.Add(new ToolStripSeparator());
        var followItem = new ToolStripMenuItem("Seguir mouse");
        followItem.CheckOnClick = true;
        followItem.Click += (s, e) => { followMouse = followItem.Checked; };
        menu.Items.Add(followItem);
        menu.Items.Add("Fazer carinho", null, (s, e) => { state = "happy"; stateTicks = 55; });
        menu.Items.Add("Bater na tela", null, (s, e) => { state = "screen_tap"; stateTicks = 75; });
        menu.Items.Add("Pular / Brincar", null, (s, e) => { vy = -11f; state = "jump"; stateTicks = 35; });
        menu.Items.Add("Tirar soneca", null, (s, e) => { state = "sleep"; stateTicks = 180; });
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Sair", null, (s, e) => { trayIcon.Visible = false; Application.Exit(); });
        this.ContextMenuStrip = menu;

        trayIcon = new NotifyIcon();
        string iconPng = Path.Combine(baseDir, "icon.png");
        if (File.Exists(iconPng)) {
            using (Bitmap bmp = new Bitmap(iconPng)) {
                trayIcon.Icon = Icon.FromHandle(bmp.GetHicon());
            }
        } else {
            trayIcon.Icon = SystemIcons.Application;
        }
        trayIcon.Text = "PixelPet Studio — " + petName;
        trayIcon.ContextMenuStrip = menu;
        trayIcon.Visible = true;

        this.MouseDown += (s, e) => {
            if (e.Button == MouseButtons.Left) {
                dragging = true;
                state = "grab";
                dragOffset = new Point(e.X, e.Y);
            }
        };
        this.MouseMove += (s, e) => {
            if (dragging) {
                Point cur = Cursor.Position;
                x = cur.X - dragOffset.X;
                y = cur.Y - dragOffset.Y;
            }
        };
        this.MouseUp += (s, e) => {
            if (dragging) {
                dragging = false;
                if (y < groundY - 4) { state = "fall"; vy = 1f; }
                else if (personality == "brabo") { state = "hiss"; stateTicks = 45; }
                else { state = "happy"; stateTicks = 45; }
            }
        };
        this.MouseDoubleClick += (s, e) => {
            vy = -12f;
            state = (personality == "eletrico") ? "flip" : "jump";
            stateTicks = 38;
        };

        loopTimer = new Timer();
        loopTimer.Interval = 20; // ~50 FPS
        loopTimer.Tick += OnTick;
        loopTimer.Start();
    }

    private void OnTick(object sender, EventArgs e) {
        frameTick++;
        Rectangle wa = Screen.PrimaryScreen.WorkingArea;
        groundY = wa.Bottom - this.Height;

        if (!dragging) {
            if (y < groundY || vy < 0) {
                vy += 0.65f;
                y += vy;
                if (y >= groundY) {
                    y = groundY;
                    vy = 0;
                    state = "walk";
                }
            } else if (followMouse) {
                float dx = Cursor.Position.X - (x + this.Width / 2f);
                if (Math.Abs(dx) > 18) {
                    facingLeft = dx < 0;
                    float spd = Math.Abs(dx) > 160 ? runSpeed : walkSpeed;
                    x += Math.Sign(dx) * spd;
                    state = Math.Abs(dx) > 160 ? "run" : "walk";
                } else {
                    state = (personality == "brabo") ? "hiss" : "happy";
                }
            } else {
                if (stateTicks > 0) {
                    stateTicks--;
                    if (state == "walk") x += facingLeft ? -walkSpeed : walkSpeed;
                    if (state == "run" || state == "sprint") x += facingLeft ? -runSpeed : runSpeed;
                } else {
                    int roll = rng.Next(100);
                    if (roll < 42) { state = "walk"; stateTicks = rng.Next(70, 170); facingLeft = rng.Next(2) == 0; }
                    else if (roll < 64) { state = "idle"; stateTicks = rng.Next(45, 110); }
                    else if (roll < 82) { state = (personality == "eletrico") ? "sprint" : "run"; stateTicks = rng.Next(45, 95); }
                    else { state = "sleep"; stateTicks = rng.Next(110, 220); }
                }
            }

            if (x < wa.Left) { x = wa.Left; facingLeft = false; }
            if (x > wa.Right - this.Width) { x = wa.Right - this.Width; facingLeft = true; }
        }

        string key = ResolveSpriteKey();
        Bitmap bmp = sprites.ContainsKey(key) ? sprites[key] : sprites["idle1"];
        RenderBitmap(bmp);
    }

    private string ResolveSpriteKey() {
        int f8 = (frameTick / 4) % 8 + 1;
        int f3 = (frameTick / 8) % 3 + 1;
        int f2 = (frameTick / 12) % 2 + 1;
        if (state == "walk") return "walk" + f8;
        if (state == "run") return "run" + f8;
        if (state == "sprint") return sprites.ContainsKey("sprint") ? "sprint" : "run" + f8;
        if (state == "sleep") return "sleep" + f2;
        if (state == "happy") return "happy" + f3;
        if (state == "fall") return "fall" + f2;
        if (state == "grab") return "grab";
        if (state == "jump") return "jump";
        if (state == "flip") return sprites.ContainsKey("flip") ? "flip" : "jump";
        if (state == "hiss") return sprites.ContainsKey("hiss") ? "hiss" : "idle1";
        if (state == "screen_tap") return sprites.ContainsKey("screen_tap" + f2) ? "screen_tap" + f2 : "happy1";
        return "idle" + f3;
    }

    private void RenderBitmap(Bitmap source) {
        using (Bitmap frame = new Bitmap(source.Width, source.Height, PixelFormat.Format32bppArgb)) {
            using (Graphics g = Graphics.FromImage(frame)) {
                g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.NearestNeighbor;
                if (facingLeft) {
                    g.TranslateTransform(frame.Width, 0);
                    g.ScaleTransform(-1, 1);
                }
                g.DrawImage(source, 0, 0, frame.Width, frame.Height);
            }
            IntPtr screenDc = GetDC(IntPtr.Zero);
            IntPtr memDc = CreateCompatibleDC(screenDc);
            IntPtr hBitmap = frame.GetHbitmap(Color.FromArgb(0));
            IntPtr oldBitmap = SelectObject(memDc, hBitmap);
            try {
                Size size = new Size(frame.Width, frame.Height);
                Point pointSource = new Point(0, 0);
                Point topPos = new Point((int)x, (int)y);
                BLENDFUNCTION blend = new BLENDFUNCTION { BlendOp = 0, BlendFlags = 0, SourceConstantAlpha = 255, AlphaFormat = 1 };
                UpdateLayeredWindow(this.Handle, screenDc, ref topPos, ref size, memDc, ref pointSource, 0, ref blend, ULW_ALPHA);
            } finally {
                ReleaseDC(IntPtr.Zero, screenDc);
                SelectObject(memDc, oldBitmap);
                DeleteObject(hBitmap);
                DeleteDC(memDc);
            }
        }
    }
}
"@

Add-Type -TypeDefinition $csharpCode -ReferencedAssemblies @("System.Windows.Forms", "System.Drawing", "System.Web.Extensions")
[System.Windows.Forms.Application]::EnableVisualStyles()
[System.Windows.Forms.Application]::Run((New-Object LayeredPetForm($scriptDir, $configPath)))
`;
}

export function buildPythonSpriteCleanerScript(): string {
  return `#!/usr/bin/env python3
"""
PixelPet Studio — Worker de Recorte e Limpeza Anti-Halo para Fundos Escuros
Requisitos: pip install pillow numpy scipy
Remove fundo cinza uniforme (RGB ~213,213,213) via flood-fill, elimina halos claros
ao redor do contorno escuro, zera canais RGB (0,0,0,0) nos pixels transparentes e
alinha cada sprite pela base em canvas padronizado (268x198) usando NEAREST.
"""
import argparse
import os
from collections import deque
import numpy as np
from PIL import Image
from scipy import ndimage


def flood_fill_background(rgba: np.ndarray, target_rgb=(213, 213, 213), tolerance=28) -> np.ndarray:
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
  const mainPet = order.pets[0]?.name || 'PixelPet';
  const orderNumber = order.orderNumber || 'ORDER';
  const openBat = `@echo off
title PixelPet Studio - ${mainPet}
powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0PixelPetEngine.ps1"
`;

  const silentVbs = `Set WshShell = CreateObject("WScript.Shell")
WshShell.Run "powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName) & "\\PixelPetEngine.ps1""", 0, False
`;

  const readme = `============================================================
PixelPet Studio — Desktop Pet Interativo (${mainPet})
Pedido: ${orderNumber}
============================================================

COMO INICIAR NO WINDOWS (10 / 11):
1. Extraia todos os arquivos deste ZIP para uma pasta (ex.: Documentos\\PixelPet-${mainPet}).
2. Clique duas vezes em "iniciar-silencioso.vbs" (abre direto na barra de tarefas sem janela preta)
   ou em "Abrir-Pet.bat".
3. Nenhuma instalação de Node.js, Electron ou internet é necessária!

CONTROLES:
- Clique simples no pet: Faz carinho (corações ♥)
- Clique duplo: Salto ou pirueta acrobática
- Arrastar e soltar: Pega no colo e solta com gravidade até a barra de tarefas
- Botão direito no pet ou no ícone ao lado do relógio: Menu completo (Seguir mouse, Carinho, Soneca, Sair)

CONTEÚDO DO PACOTE:
- pet-config.json         -> Configuração personalizada do seu pet e personalidade
- PixelPetEngine.ps1      -> Motor C#/.NET nativo com transparência real por pixel
- sprites/pet1/*.png      -> Folha completa de sprites limpos com transparência RGBA(0,0,0,0)
- sprites/toys/*.png      -> Sprites dos brinquedos ativos
- icon.png                -> Ícone 64x64 para a bandeja do Windows
- worker/process_sprites.py -> Script Python de limpeza anti-halo para fundos escuros
`;

  return { openBat, silentVbs, readme };
}
