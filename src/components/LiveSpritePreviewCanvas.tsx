import React, { useEffect, useRef, useState } from 'react';
import { Moon, RefreshCw, Sparkles, Sun } from 'lucide-react';
import { RealSpriteCutout } from './RealSpriteCutout';
import type { ApprovedPetPreview, PackageType } from '../types';

export type PreviewBackdropMode = 'dark' | 'light';

interface LiveSpritePreviewCanvasProps {
  packageType: PackageType;
  pet1Preview: ApprovedPetPreview | null;
  pet2Preview: ApprovedPetPreview | null;
  isLoadingPet1: boolean;
  isLoadingPet2: boolean;
  hasPhotoPet1: boolean;
  hasPhotoPet2: boolean;
  pet1Name: string;
  pet2Name: string;
  caption: string;
  usedFreePreviews: number;
  maxFreePreviews: number;
  errorMessage?: string | null;
  canManualRefresh?: boolean;
  onManualRefresh?: () => void;
  showWatermark?: boolean;
}

const CANVAS_WIDTH = 340;
const CANVAS_HEIGHT = 176;

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Falha ao desenhar prévia do sprite.'));
    img.src = src;
  });
}

function drawDiagonalWatermark(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  mode: PreviewBackdropMode
): void {
  ctx.save();
  ctx.translate(width / 2, height / 2);
  ctx.rotate((-24 * Math.PI) / 180);
  ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle =
    mode === 'dark' ? 'rgba(255, 250, 240, 0.14)' : 'rgba(42, 33, 28, 0.13)';

  const stepX = 148;
  const stepY = 46;
  for (let y = -height; y <= height; y += stepY) {
    for (let x = -width; x <= width; x += stepX) {
      ctx.fillText('PRÉVIA PIXELPET', x + (Math.abs(y) % 2 === 0 ? 0 : 34), y);
    }
  }
  ctx.restore();
}

function drawPendingDuoSlot(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  centerY: number,
  mode: PreviewBackdropMode,
  label: string
): void {
  ctx.save();
  const boxW = 110;
  const boxH = 104;
  const bx = Math.round(centerX - boxW / 2);
  const by = Math.round(centerY - boxH / 2);
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle =
    mode === 'dark' ? 'rgba(255, 255, 255, 0.22)' : 'rgba(99, 86, 77, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(bx, by, boxW, boxH);
  ctx.setLineDash([]);
  ctx.font = '600 10px ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle =
    mode === 'dark' ? 'rgba(255, 255, 255, 0.65)' : 'rgba(99, 86, 77, 0.85)';
  ctx.fillText(label, centerX, centerY);
  ctx.restore();
}

export function LiveSpritePreviewCanvas({
  packageType,
  pet1Preview,
  pet2Preview,
  isLoadingPet1,
  isLoadingPet2,
  hasPhotoPet1,
  hasPhotoPet2,
  pet1Name,
  pet2Name,
  caption,
  usedFreePreviews,
  maxFreePreviews,
  errorMessage,
  canManualRefresh = false,
  onManualRefresh,
  showWatermark = true,
}: LiveSpritePreviewCanvasProps) {
  const [backdropMode, setBackdropMode] = useState<PreviewBackdropMode>('dark');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const isLoadingAny = isLoadingPet1 || (packageType === 'duo' && isLoadingPet2);
  const hasRealPreview = Boolean(pet1Preview || (packageType === 'duo' && pet2Preview));
  const shouldShowCanvas = hasRealPreview || isLoadingAny || hasPhotoPet1 || (packageType === 'duo' && hasPhotoPet2);
  const remainingFree = Math.max(0, maxFreePreviews - usedFreePreviews);

  useEffect(() => {
    if (!shouldShowCanvas) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let cancelled = false;

    const renderFrame = async () => {
      const imgs: Array<{ slot: 1 | 2; img: HTMLImageElement }> = [];
      try {
        if (pet1Preview?.spriteDataUrl) {
          imgs.push({ slot: 1, img: await loadImageElement(pet1Preview.spriteDataUrl) });
        }
        if (packageType === 'duo' && pet2Preview?.spriteDataUrl) {
          imgs.push({ slot: 2, img: await loadImageElement(pet2Preview.spriteDataUrl) });
        }
      } catch {
        // Fallback silently if image fails to decode
      }
      if (cancelled) return;

      ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      ctx.imageSmoothingEnabled = false;

      // Subtle floor guide line so users see exact taskbar bottom alignment
      const baselineY = CANVAS_HEIGHT - 14;
      ctx.fillStyle =
        backdropMode === 'dark' ? 'rgba(255, 255, 255, 0.08)' : 'rgba(42, 33, 28, 0.09)';
      ctx.fillRect(24, baselineY, CANVAS_WIDTH - 48, 1);

      const drawSpriteAt = (img: HTMLImageElement, centerX: number, maxW: number, maxH: number) => {
        const aspect = img.width / Math.max(1, img.height);
        let drawH = maxH;
        let drawW = Math.round(drawH * aspect);
        if (drawW > maxW) {
          drawW = maxW;
          drawH = Math.round(drawW / Math.max(0.01, aspect));
        }
        const dx = Math.round(centerX - drawW / 2);
        const dy = Math.round(baselineY - drawH);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(img, dx, dy, drawW, drawH);
      };

      if (packageType === 'duo') {
        const img1 = imgs.find((i) => i.slot === 1)?.img;
        const img2 = imgs.find((i) => i.slot === 2)?.img;

        if (img1) {
          drawSpriteAt(img1, CANVAS_WIDTH * 0.28, 148, 134);
        } else if (!isLoadingPet1) {
          drawPendingDuoSlot(ctx, CANVAS_WIDTH * 0.28, CANVAS_HEIGHT * 0.48, backdropMode, pet1Name || 'Pet 1');
        }

        if (img2) {
          drawSpriteAt(img2, CANVAS_WIDTH * 0.72, 148, 134);
        } else if (!isLoadingPet2) {
          drawPendingDuoSlot(ctx, CANVAS_WIDTH * 0.72, CANVAS_HEIGHT * 0.48, backdropMode, pet2Name || 'Pet 2');
        }
      } else {
        const img1 = imgs.find((i) => i.slot === 1)?.img;
        if (img1) {
          drawSpriteAt(img1, CANVAS_WIDTH * 0.5, 210, 146);
        }
      }

      if (showWatermark && imgs.length > 0) {
        drawDiagonalWatermark(ctx, CANVAS_WIDTH, CANVAS_HEIGHT, backdropMode);
      }
    };

    void renderFrame();

    return () => {
      cancelled = true;
    };
  }, [
    shouldShowCanvas,
    backdropMode,
    packageType,
    pet1Preview,
    pet2Preview,
    isLoadingPet1,
    isLoadingPet2,
    pet1Name,
    pet2Name,
    showWatermark,
  ]);

  const isDark = backdropMode === 'dark';

  return (
    <div>
      {/* Clean Card Header Row (never truncates) */}
      <div className="flex items-center justify-between gap-2 mb-3">
        <p className="text-xs font-medium text-[#63564D]">
          Estilo final dos sprites
        </p>
        {hasRealPreview && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0] shrink-0">
            Prévia real
          </span>
        )}
      </div>

      {/* Preview Stage with discreet corner Dark/Light toggle */}
      <div
        data-testid="live-preview-stage"
        data-backdrop={backdropMode}
        onContextMenu={(e) => e.preventDefault()}
        className={`relative rounded-xl px-4 pt-9 pb-4 flex flex-col items-center justify-center min-h-[216px] overflow-hidden border transition-colors select-none ${
          isDark
            ? 'bg-[#10131A] border-[#252A36]'
            : 'bg-[#FAF6EE] border-[#DFD2BE]'
        }`}
      >
        <button
          type="button"
          onClick={() => setBackdropMode((prev) => (prev === 'dark' ? 'light' : 'dark'))}
          aria-pressed={!isDark}
          aria-label={
            isDark
              ? 'Alternar para Fundo Claro para inspecionar recorte'
              : 'Alternar para Fundo Escuro'
          }
          className={`absolute top-2.5 right-2.5 z-20 inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-medium border transition-colors cursor-pointer ${
            isDark
              ? 'bg-white/10 border-white/15 text-white/85 hover:bg-white/18'
              : 'bg-white/90 border-[#DFD2BE] text-[#4B3F37] hover:border-[#E06D4D] hover:text-[#2A211C]'
          }`}
        >
          {isDark ? (
            <>
              <Sun className="w-3 h-3 text-[#FBBF24]" />
              Fundo Claro
            </>
          ) : (
            <>
              <Moon className="w-3 h-3 text-[#4B5563]" />
              Fundo Escuro
            </>
          )}
        </button>

        {!shouldShowCanvas ? (
          <>
            <div className="flex items-end gap-5 py-2">
              <RealSpriteCutout
                side="right"
                height={98}
                alt="Referência de estilo final do Pet 1"
              />
              {packageType === 'duo' && (
                <RealSpriteCutout
                  side="left"
                  height={98}
                  alt="Referência de estilo final do Pet 2"
                />
              )}
            </div>
            <p
              className={`mt-2 text-[11px] text-center max-w-[240px] ${
                isDark ? 'text-white/55' : 'text-[#63564D]'
              }`}
            >
              Envie a foto do seu pet para gerar uma prévia 16-bit real aqui
            </p>
          </>
        ) : (
          <div className="relative w-full flex items-center justify-center">
            <canvas
              ref={canvasRef}
              width={CANVAS_WIDTH}
              height={CANVAS_HEIGHT}
              data-testid="live-sprite-preview-canvas"
              data-has-preview={hasRealPreview ? 'true' : 'false'}
              data-watermark={showWatermark && hasRealPreview ? 'true' : 'false'}
              aria-label={`Prévia em pixel art 16-bit de ${caption}`}
              onContextMenu={(e) => e.preventDefault()}
              draggable={false}
              style={{ imageRendering: 'pixelated' }}
              className="pixel-art w-full max-w-[340px] h-auto block select-none pointer-events-auto"
            />
          </div>
        )}

        {/* Cozy Animated Loading Overlay */}
        {isLoadingAny && (
          <div
            role="status"
            aria-live="polite"
            data-testid="live-preview-loading"
            className={`absolute inset-0 z-10 flex flex-col items-center justify-center gap-2.5 px-4 text-center backdrop-blur-[2px] transition-opacity ${
              isDark ? 'bg-[#10131A]/84 text-[#FAF5EB]' : 'bg-[#FAF6EE]/88 text-[#2A211C]'
            }`}
          >
            <div className="relative flex items-center justify-center">
              <span className="w-10 h-10 rounded-xl bg-[#E06D4D]/20 border border-[#E06D4D]/45 flex items-center justify-center animate-pulse">
                <Sparkles className="w-5 h-5 text-[#E06D4D]" />
              </span>
            </div>
            <p className="text-xs font-semibold leading-snug max-w-[272px]">
              Desenhando seu pet em pixel art 16-bit... ✨
            </p>
            <div className="flex items-center gap-1.5" aria-hidden="true">
              <span className="w-1.5 h-1.5 rounded-full bg-[#E06D4D] animate-bounce" />
              <span
                className="w-1.5 h-1.5 rounded-full bg-[#E06D4D] animate-bounce"
                style={{ animationDelay: '150ms' }}
              />
              <span
                className="w-1.5 h-1.5 rounded-full bg-[#E06D4D] animate-bounce"
                style={{ animationDelay: '300ms' }}
              />
            </div>
          </div>
        )}

        {/* Dynamic Pet Name • Personality Caption */}
        <p
          data-testid="live-preview-caption"
          className={`mt-2 text-xs font-mono text-center ${
            isDark ? 'text-white/80' : 'text-[#2A211C]/85'
          }`}
        >
          {caption}
        </p>
      </div>

      {/* Status, Free Preview Quota & Optional Manual Refresh */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="text-[#63564D]">
          {usedFreePreviews}/{maxFreePreviews} prévias grátis usadas
        </span>

        {canManualRefresh && onManualRefresh && remainingFree > 0 && !isLoadingAny && (
          <button
            type="button"
            onClick={onManualRefresh}
            className="inline-flex items-center gap-1 font-medium text-[#C85A3A] hover:text-[#9E3F24] cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
            Atualizar prévia
          </button>
        )}
      </div>

      {hasRealPreview && (
        <p className="mt-1.5 text-[11px] text-[#047857] leading-snug">
          Prévia salva como âncora visual: após o pagamento, todas as poses seguirão exatamente este visual.
        </p>
      )}

      {!isLoadingAny && remainingFree === 0 && (
        <p className="mt-1 text-[11px] text-[#7A6A5F] leading-snug">
          Limite de {maxFreePreviews} prévias grátis atingido. Finalize o pedido para gerar o pacote completo em alta definição.
        </p>
      )}

      {errorMessage && (
        <p
          role="alert"
          className="mt-2 text-[11px] text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded-lg px-2.5 py-1.5 leading-snug"
        >
          {errorMessage}
        </p>
      )}
    </div>
  );
}
