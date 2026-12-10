import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { QrCode } from 'lucide-react';

interface QrCodeImageProps {
  value: string;
  size?: number;
  alt?: string;
  className?: string;
}

export function QrCodeImage({
  value,
  size = 152,
  alt = 'QR Code do seu PixelPet',
  className = '',
}: QrCodeImageProps) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const cleanValue = String(value || '').trim();
    if (!cleanValue) {
      setDataUrl(null);
      return;
    }

    void QRCode.toDataURL(cleanValue, {
      width: size * 2,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#2A211C',
        light: '#FFFDF9',
      },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl(null);
      });

    return () => {
      active = false;
    };
  }, [value, size]);

  if (!dataUrl) {
    return (
      <div
        style={{ width: size, height: size }}
        className={`rounded-xl bg-[#FAF5EB] border border-[#E6D6BE] flex items-center justify-center text-[#98A2B3] ${className}`}
      >
        <QrCode className="w-8 h-8" />
      </div>
    );
  }

  return (
    <img
      src={dataUrl}
      width={size}
      height={size}
      alt={alt}
      className={`rounded-xl border border-[#E6D6BE] bg-[#FFFDF9] p-1.5 shadow-2xs ${className}`}
    />
  );
}
