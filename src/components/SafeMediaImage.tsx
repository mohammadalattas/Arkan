import React, { useEffect, useState } from 'react';
import { ImageOff } from 'lucide-react';
import { getImageProxyUrl, isSafeHttpsMediaUrl, normalizeMediaUrl } from '../game/mediaUrl';

interface SafeMediaImageProps {
  src: string;
  alt: string;
  className?: string;
  fallback?: React.ReactNode;
}

export const SafeMediaImage: React.FC<SafeMediaImageProps> = ({
  src,
  alt,
  className = '',
  fallback,
}) => {
  const normalized = normalizeMediaUrl(src || '');
  const isHttps = isSafeHttpsMediaUrl(normalized);
  const isLocal = normalized.startsWith('/') || normalized.startsWith('./');
  const isValid = isHttps || isLocal;

  const [mode, setMode] = useState<'direct' | 'proxy' | 'failed'>(
    isValid ? 'direct' : 'failed',
  );

  useEffect(() => {
    setMode(isValid ? 'direct' : 'failed');
  }, [normalized, isValid]);

  if (!isValid || mode === 'failed') {
    if (fallback) return <>{fallback}</>;
    return (
      <div
        className={`flex items-center justify-center bg-[#0E1117] text-slate-500 ${className}`}
        aria-label={alt}
      >
        <ImageOff className="h-4 w-4 opacity-60" />
      </div>
    );
  }

  const proxyUrl = isHttps ? getImageProxyUrl(normalized) : null;
  const activeSrc = mode === 'proxy' && proxyUrl ? proxyUrl : normalized;

  return (
    <img
      src={activeSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      className={className}
      onError={() => {
        if (mode === 'direct' && proxyUrl) {
          setMode('proxy');
        } else {
          setMode('failed');
        }
      }}
    />
  );
};
