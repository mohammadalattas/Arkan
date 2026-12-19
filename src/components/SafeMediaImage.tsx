import React, { useEffect, useState } from 'react';
import { ImageOff } from 'lucide-react';
import {
  getImageProxyUrl,
  isImgurUrl,
  isSafeHttpsMediaUrl,
  normalizeFlexibleHttpsUrl,
} from '../game/mediaUrl';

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
  const raw = (src || '').trim();
  const isLocal = raw.startsWith('/') || raw.startsWith('./');
  const normalized = isLocal ? raw : normalizeFlexibleHttpsUrl(raw);
  const isHttps = !isLocal && isSafeHttpsMediaUrl(normalized);
  const isValid = isHttps || isLocal;

  const [mode, setMode] = useState<'direct' | 'proxy' | 'failed'>(
    isValid ? 'direct' : 'failed',
  );

  useEffect(() => {
    setMode(isValid ? 'direct' : 'failed');
  }, [normalized, isValid]);

  if (!isValid || mode === 'failed') {
    if (fallback) return <>{fallback}</>;
    const imgurFailed = isImgurUrl(raw);
    return (
      <div
        className={`flex flex-col items-center justify-center gap-1 bg-[#0E1117] px-2 text-center text-slate-400 ${className}`}
        aria-label={alt}
      >
        <ImageOff className="h-4 w-4 opacity-70" />
        {imgurFailed && (
          <span className="text-[10px] leading-tight text-amber-300/90">
            Imgur blocked or non-direct link
          </span>
        )}
      </div>
    );
  }

  const proxyUrl = isHttps ? getImageProxyUrl(normalized) : null;
  const activeSrc = mode === 'proxy' && proxyUrl ? proxyUrl : normalized;

  return (
    <img
      src={activeSrc}
      alt={alt}
      decoding="async"
      referrerPolicy="no-referrer"
      className={className}
      onLoad={(e) => {
        const el = e.currentTarget;
        if ((el.naturalWidth || 0) === 0 && (el.naturalHeight || 0) === 0) {
          if (mode === 'direct' && proxyUrl) {
            setMode('proxy');
          } else {
            setMode('failed');
          }
        }
      }}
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
