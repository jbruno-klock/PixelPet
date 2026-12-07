import { useEffect, useState } from 'react';

export type RealSpriteSide = 'left' | 'right';

interface ExtractedSprites {
  left: string;
  right: string;
}

const REFERENCE_SPRITE_URL = '/assets/aistudio/image_880000e9.png';

// Exact verified bounding boxes from image_880000e9.png (263x127, taskbar starts at y=123)
const CROP_BOXES: Record<RealSpriteSide, { x: number; y: number; w: number; h: number }> = {
  left: { x: 28, y: 39, w: 60, h: 84 },
  right: { x: 187, y: 39, w: 60, h: 84 },
};

let cachedPromise: Promise<ExtractedSprites> | null = null;

function floodFillRemoveOuterBlack(imageData: ImageData): ImageData {
  const { width, height, data } = imageData;
  const visited = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;

  const isBg = (idx: number) => {
    const p = idx * 4;
    return data[p] <= 20 && data[p + 1] <= 20 && data[p + 2] <= 20;
  };

  const enqueue = (x: number, y: number) => {
    const idx = y * width + x;
    if (!visited[idx] && isBg(idx)) {
      visited[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < width; x++) {
    enqueue(x, 0);
    enqueue(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    enqueue(0, y);
    enqueue(width - 1, y);
  }

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % width;
    const y = (idx - x) / width;

    const p = idx * 4;
    data[p] = 0;
    data[p + 1] = 0;
    data[p + 2] = 0;
    data[p + 3] = 0;

    if (x > 0) enqueue(x - 1, y);
    if (x < width - 1) enqueue(x + 1, y);
    if (y > 0) enqueue(x, y - 1);
    if (y < height - 1) enqueue(x, y + 1);
  }

  // Strip isolated 1px outer dark compression spurs so light backgrounds stay razor-clean
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      const p = idx * 4;
      if (data[p + 3] === 0) continue;
      const maxChan = Math.max(data[p], data[p + 1], data[p + 2]);
      if (maxChan <= 34) {
        let transparentNeighbors = 0;
        if (data[(idx - 1) * 4 + 3] === 0) transparentNeighbors++;
        if (data[(idx + 1) * 4 + 3] === 0) transparentNeighbors++;
        if (data[(idx - width) * 4 + 3] === 0) transparentNeighbors++;
        if (data[(idx + width) * 4 + 3] === 0) transparentNeighbors++;
        if (transparentNeighbors >= 3) {
          data[p] = 0;
          data[p + 1] = 0;
          data[p + 2] = 0;
          data[p + 3] = 0;
        }
      }
    }
  }

  return imageData;
}

function loadExtractedSprites(): Promise<ExtractedSprites> {
  if (cachedPromise) return cachedPromise;

  cachedPromise = new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const extract = (box: { x: number; y: number; w: number; h: number }): string => {
        const canvas = document.createElement('canvas');
        canvas.width = box.w;
        canvas.height = box.h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return REFERENCE_SPRITE_URL;
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(img, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
        const imgData = ctx.getImageData(0, 0, box.w, box.h);
        const cleaned = floodFillRemoveOuterBlack(imgData);
        ctx.putImageData(cleaned, 0, 0);
        return canvas.toDataURL('image/png');
      };

      resolve({
        left: extract(CROP_BOXES.left),
        right: extract(CROP_BOXES.right),
      });
    };
    img.onerror = () => reject(new Error('Falha ao carregar imagem de referência dos sprites.'));
    img.src = REFERENCE_SPRITE_URL;
  });

  return cachedPromise;
}

interface RealSpriteCutoutProps {
  side: RealSpriteSide;
  height?: number;
  facingLeft?: boolean;
  alt: string;
  className?: string;
}

export function RealSpriteCutout({
  side,
  height = 84,
  facingLeft = false,
  alt,
  className = '',
}: RealSpriteCutoutProps) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    void loadExtractedSprites()
      .then((res) => {
        if (mounted) setSrc(res[side]);
      })
      .catch(() => {
        if (mounted) setSrc(null);
      });
    return () => {
      mounted = false;
    };
  }, [side]);

  const width = Math.round((height * 60) / 84);

  if (!src) {
    return (
      <div
        style={{ width, height }}
        aria-label={alt}
        className={`inline-block shrink-0 ${className}`}
      />
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      width={width}
      height={height}
      draggable={false}
      style={{
        width,
        height,
        transform: facingLeft ? 'scaleX(-1)' : undefined,
      }}
      className={`pixel-art select-none block shrink-0 ${className}`}
    />
  );
}
