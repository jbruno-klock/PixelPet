import { useEffect, useRef } from 'react';
import {
  buildPetSpriteFrame,
  buildToySpriteFrame,
  type SpritePoseName,
  type ToySpriteName,
} from '../lib/pixelRenderer';
import type { AnimalTypeId, PetPalette } from '../types';

interface PixelSpriteCanvasProps {
  animalType?: AnimalTypeId;
  palette?: PetPalette;
  pose?: SpritePoseName;
  toy?: ToySpriteName;
  accessories?: string[];
  facingLeft?: boolean;
  scale?: number;
  className?: string;
  label?: string;
}

export function PixelSpriteCanvas({
  animalType = 'gato',
  palette,
  pose = 'idle1',
  toy,
  accessories = [],
  facingLeft = false,
  scale = 3,
  className = '',
  label,
}: PixelSpriteCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const frame = toy
      ? buildToySpriteFrame(toy)
      : buildPetSpriteFrame(
          animalType,
          palette || {
            primary: '#E08A3C',
            secondary: '#B55B1E',
            accent: '#F7C98B',
            belly: '#FFF6EA',
            outline: '#1E1B18',
            eyes: '#2E7D32',
            nose: '#E88B97',
            collar: '#DC2626',
            pattern: 'tabby',
          },
          pose,
          accessories
        );

    const w = frame.gridWidth * scale;
    const h = frame.gridHeight * scale;
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;

    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = false;
    ctx.save();
    if (facingLeft) {
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
    }
    for (const px of frame.pixels) {
      ctx.fillStyle = px.color;
      ctx.fillRect(px.x * scale, px.y * scale, scale, scale);
    }
    ctx.restore();
  }, [animalType, palette, pose, toy, accessories, facingLeft, scale]);

  const width = (toy ? 16 : 32) * scale;
  const height = (toy ? 16 : 24) * scale;

  return (
    <canvas
      ref={canvasRef}
      width={width}
      height={height}
      aria-label={label || (toy ? `Brinquedo ${toy}` : `Pixel pet ${animalType}`)}
      className={`pixel-art block ${className}`}
    />
  );
}
