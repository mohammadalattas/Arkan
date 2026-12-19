import { GifReader } from 'omggif';
import {
  getImageProxyUrl,
  isImgurUrl,
  isSafeHttpsMediaUrl,
  normalizeFlexibleHttpsUrl,
} from './mediaUrl';

export interface CanvasMediaFrame {
  source: CanvasImageSource;
  width: number;
  height: number;
}

export interface AnimatedMediaHandle {
  tick: (dtSeconds: number) => void;
  dispose: () => void;
}

interface ImageDecoderFrameResult {
  image: CanvasImageSource & {
    displayWidth?: number;
    displayHeight?: number;
    codedWidth?: number;
    codedHeight?: number;
    duration?: number | null;
    close?: () => void;
  };
}

interface ImageDecoderLike {
  tracks: {
    ready: Promise<void>;
    selectedTrack: {
      frameCount: number;
    } | null;
  };
  decode: (opts: { frameIndex: number }) => Promise<ImageDecoderFrameResult>;
  close: () => void;
}

interface ImageDecoderConstructor {
  new (init: { data: BufferSource; type: string }): ImageDecoderLike;
  isTypeSupported?: (type: string) => Promise<boolean>;
}

const NOOP_HANDLE: AnimatedMediaHandle = {
  tick: () => {},
  dispose: () => {},
};

const MAX_CACHE_ENTRIES = 10;
const CACHE_TTL_MS = 10 * 60 * 1000;
const FAILED_CACHE_TTL_MS = 60 * 1000;
const MAX_FETCH_BYTES = 20 * 1024 * 1024;
const MAX_ANIM_DIMENSION = 1024;
const MAX_GIF_PIXELS = 4_000_000;

interface CachedMediaBytes {
  bytes: Uint8Array;
  mime: string;
  fetchedAt: number;
}

const mediaBytesCache = new Map<string, CachedMediaBytes>();
const failedUrlCache = new Map<string, number>();
const inflightFetches = new Map<string, Promise<CachedMediaBytes | null>>();

function isRecentlyFailed(url: string): boolean {
  const ts = failedUrlCache.get(url);
  if (!ts) return false;
  if (Date.now() - ts > FAILED_CACHE_TTL_MS) {
    failedUrlCache.delete(url);
    return false;
  }
  return true;
}

function markFailedUrl(url: string): void {
  if (failedUrlCache.size >= 40) {
    const oldest = failedUrlCache.keys().next().value;
    if (oldest) failedUrlCache.delete(oldest);
  }
  failedUrlCache.set(url, Date.now());
}

function getCachedBytes(url: string): CachedMediaBytes | null {
  const entry = mediaBytesCache.get(url);
  if (!entry) return null;
  if (Date.now() - entry.fetchedAt > CACHE_TTL_MS) {
    mediaBytesCache.delete(url);
    return null;
  }
  mediaBytesCache.delete(url);
  mediaBytesCache.set(url, entry);
  return entry;
}

function setCachedBytes(url: string, bytes: Uint8Array, mime: string): void {
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_FETCH_BYTES) return;
  if (mediaBytesCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = mediaBytesCache.keys().next().value;
    if (oldestKey) mediaBytesCache.delete(oldestKey);
  }
  mediaBytesCache.set(url, { bytes, mime, fetchedAt: Date.now() });
}

function hasAsciiAt(bytes: Uint8Array, offset: number, token: string): boolean {
  if (offset + token.length > bytes.byteLength) return false;
  for (let i = 0; i < token.length; i += 1) {
    if (bytes[offset + i] !== token.charCodeAt(i)) return false;
  }
  return true;
}

function findAscii(bytes: Uint8Array, token: string, maxScan: number): boolean {
  const limit = Math.min(bytes.byteLength, maxScan) - token.length;
  for (let i = 0; i <= limit; i += 1) {
    let ok = true;
    for (let j = 0; j < token.length; j += 1) {
      if (bytes[i + j] !== token.charCodeAt(j)) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }
  return false;
}

function detectAnimatedMime(bytes: Uint8Array): 'image/gif' | 'image/webp' | 'image/apng' | null {
  if (hasAsciiAt(bytes, 0, 'GIF87a') || hasAsciiAt(bytes, 0, 'GIF89a')) {
    return 'image/gif';
  }
  if (
    hasAsciiAt(bytes, 0, 'RIFF') &&
    hasAsciiAt(bytes, 8, 'WEBP') &&
    findAscii(bytes, 'ANIM', 4096)
  ) {
    return 'image/webp';
  }
  if (
    bytes.byteLength >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    findAscii(bytes, 'acTL', 65536)
  ) {
    return 'image/apng';
  }
  return null;
}

function isLocalStaticAsset(url: string): boolean {
  try {
    const u = new URL(url, window.location.origin);
    return (
      u.origin === window.location.origin &&
      /\.(png|jpe?g|bmp|ico|avif|heic|heif|svg)$/i.test(u.pathname)
    );
  } catch {
    return false;
  }
}

async function fetchUrlBytes(
  url: string,
  timeoutMs = 12000,
): Promise<{ bytes: Uint8Array; mime: string } | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      signal: controller.signal,
      referrerPolicy: 'no-referrer',
      credentials: 'omit',
    });
    if (!resp.ok) return null;
    const len = Number(resp.headers.get('content-length') || '0');
    if (len > MAX_FETCH_BYTES) return null;
    const mime = (resp.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const ab = await resp.arrayBuffer();
    if (ab.byteLength === 0 || ab.byteLength > MAX_FETCH_BYTES) return null;
    return { bytes: new Uint8Array(ab), mime };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

async function fetchMediaBytesWithFallback(
  normalizedUrl: string,
  skipProxy = false,
): Promise<CachedMediaBytes | null> {
  const cached = getCachedBytes(normalizedUrl);
  if (cached) return cached;
  if (isRecentlyFailed(normalizedUrl)) return null;

  const existing = inflightFetches.get(normalizedUrl);
  if (existing) return existing;

  const task = (async (): Promise<CachedMediaBytes | null> => {
    const isHttps = isSafeHttpsMediaUrl(normalizedUrl);
    const candidates: string[] = [normalizedUrl];
    if (isHttps && !skipProxy) {
      const proxyUrl = getImageProxyUrl(normalizedUrl);
      if (proxyUrl) candidates.push(proxyUrl);
    }

    for (const candidate of candidates) {
      const res = await fetchUrlBytes(candidate);
      if (res && res.bytes.byteLength > 0) {
        failedUrlCache.delete(normalizedUrl);
        const entry: CachedMediaBytes = {
          bytes: res.bytes,
          mime: res.mime,
          fetchedAt: Date.now(),
        };
        setCachedBytes(normalizedUrl, entry.bytes, entry.mime);
        return entry;
      }
    }
    if (!skipProxy) {
      markFailedUrl(normalizedUrl);
    }
    return null;
  })();

  inflightFetches.set(normalizedUrl, task);
  try {
    return await task;
  } finally {
    inflightFetches.delete(normalizedUrl);
  }
}

function loadStaticCanvasImageFromBlob(
  bytes: Uint8Array,
  mime: string,
  onLoad: (frame: CanvasMediaFrame) => void,
  isCancelled: () => boolean,
): Promise<boolean> {
  return new Promise((resolve) => {
    const safeMime = mime && mime.startsWith('image/') ? mime : 'image/png';
    const blobUrl = URL.createObjectURL(new Blob([bytes.slice().buffer], { type: safeMime }));
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(blobUrl);
      if (isCancelled()) {
        resolve(true);
        return;
      }
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      if (w > 0 && h > 0) {
        onLoad({ source: img, width: w, height: h });
        resolve(true);
      } else {
        resolve(false);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(blobUrl);
      resolve(false);
    };
    img.src = blobUrl;
  });
}

function loadStaticCanvasImage(
  normalizedUrl: string,
  onLoad: (frame: CanvasMediaFrame) => void,
  isCancelled: () => boolean,
): void {
  const isHttps = isSafeHttpsMediaUrl(normalizedUrl);
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.referrerPolicy = 'no-referrer';
  let triedProxy = false;

  img.onload = () => {
    if (isCancelled()) return;
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (w > 0 && h > 0) {
      failedUrlCache.delete(normalizedUrl);
      onLoad({ source: img, width: w, height: h });
    } else if (!triedProxy && isHttps) {
      triedProxy = true;
      const proxyUrl = getImageProxyUrl(normalizedUrl);
      if (proxyUrl) img.src = proxyUrl;
    } else {
      markFailedUrl(normalizedUrl);
    }
  };

  img.onerror = () => {
    if (isCancelled()) return;
    if (!triedProxy && isHttps) {
      triedProxy = true;
      const proxyUrl = getImageProxyUrl(normalizedUrl);
      if (proxyUrl) {
        img.src = proxyUrl;
        return;
      }
    }
    markFailedUrl(normalizedUrl);
  };

  img.src = normalizedUrl;
}

function startOmggifPlayback(
  bytes: Uint8Array,
  onFrame: (frame: CanvasMediaFrame) => void,
  isCancelled: () => boolean,
): AnimatedMediaHandle | null {
  let reader: GifReader;
  try {
    reader = new GifReader(bytes);
  } catch {
    return null;
  }
  const frameCount = reader.numFrames();
  const gifW = reader.width;
  const gifH = reader.height;
  if (frameCount <= 1 || gifW <= 0 || gifH <= 0 || gifW * gifH > MAX_GIF_PIXELS) {
    return null;
  }

  const compCanvas = document.createElement('canvas');
  compCanvas.width = gifW;
  compCanvas.height = gifH;
  const compCtx = compCanvas.getContext('2d');
  if (!compCtx) return null;

  const patchCanvas = document.createElement('canvas');
  patchCanvas.width = gifW;
  patchCanvas.height = gifH;
  const patchCtx = patchCanvas.getContext('2d');
  if (!patchCtx) return null;
  const patchData = patchCtx.createImageData(gifW, gifH);

  const needsScale = gifW > MAX_ANIM_DIMENSION || gifH > MAX_ANIM_DIMENSION;
  const scale = needsScale ? MAX_ANIM_DIMENSION / Math.max(gifW, gifH) : 1;
  const outW = Math.max(1, Math.round(gifW * scale));
  const outH = Math.max(1, Math.round(gifH * scale));
  const outCanvas = needsScale ? document.createElement('canvas') : compCanvas;
  if (needsScale) {
    outCanvas.width = outW;
    outCanvas.height = outH;
  }
  const outCtx = needsScale ? outCanvas.getContext('2d') : null;

  let currentFrame = 0;
  let elapsedMs = 0;
  let currentDelayMs = 100;
  let prevDisposal = 0;
  let prevRect: { x: number; y: number; w: number; h: number } | null = null;
  let prevSnapshot: ImageData | null = null;
  let disposed = false;

  const renderFrame = (index: number) => {
    if (disposed || isCancelled()) return;

    if (index === 0) {
      compCtx.clearRect(0, 0, gifW, gifH);
      prevDisposal = 0;
      prevRect = null;
      prevSnapshot = null;
    } else if (prevDisposal === 2 && prevRect) {
      compCtx.clearRect(prevRect.x, prevRect.y, prevRect.w, prevRect.h);
    } else if (prevDisposal === 3 && prevSnapshot) {
      compCtx.putImageData(prevSnapshot, 0, 0);
    }

    const info = reader.frameInfo(index);
    const saveSnapshot = info.disposal === 3 ? compCtx.getImageData(0, 0, gifW, gifH) : null;

    patchData.data.fill(0);
    try {
      reader.decodeAndBlitFrameRGBA(index, patchData.data);
    } catch {
      return;
    }
    patchCtx.putImageData(patchData, 0, 0);
    compCtx.drawImage(
      patchCanvas,
      info.x,
      info.y,
      info.width,
      info.height,
      info.x,
      info.y,
      info.width,
      info.height,
    );

    prevDisposal = info.disposal;
    prevRect = { x: info.x, y: info.y, w: info.width, h: info.height };
    prevSnapshot = saveSnapshot;

    const rawCs = info.delay || 0;
    currentDelayMs = rawCs <= 1 ? 100 : Math.max(20, rawCs * 10);

    if (needsScale && outCtx) {
      outCtx.clearRect(0, 0, outW, outH);
      outCtx.drawImage(compCanvas, 0, 0, outW, outH);
    }

    onFrame({ source: outCanvas, width: outW, height: outH });
  };

  try {
    renderFrame(0);
  } catch {
    return null;
  }

  return {
    tick: (dtSeconds: number) => {
      if (disposed || isCancelled()) return;
      elapsedMs += Math.min(250, Math.max(0, dtSeconds * 1000));
      if (elapsedMs < currentDelayMs) return;
      elapsedMs %= currentDelayMs;
      currentFrame = (currentFrame + 1) % frameCount;
      renderFrame(currentFrame);
    },
    dispose: () => {
      disposed = true;
      prevSnapshot = null;
    },
  };
}

async function startImageDecoderPlayback(
  bytes: Uint8Array,
  mime: string,
  onFrame: (frame: CanvasMediaFrame) => void,
  isCancelled: () => boolean,
): Promise<AnimatedMediaHandle | null> {
  const DecoderCtor = (globalThis as unknown as { ImageDecoder?: ImageDecoderConstructor })
    .ImageDecoder;
  if (!DecoderCtor) return null;

  const decoderMime = mime === 'image/apng' ? 'image/png' : mime;
  try {
    if (DecoderCtor.isTypeSupported) {
      const supported = await DecoderCtor.isTypeSupported(decoderMime);
      if (!supported) return null;
    }
  } catch {
    return null;
  }

  let decoder: ImageDecoderLike;
  try {
    decoder = new DecoderCtor({ data: bytes.slice().buffer, type: decoderMime });
    await decoder.tracks.ready;
  } catch {
    return null;
  }

  if (isCancelled()) {
    try {
      decoder.close();
    } catch {
      // Ignore close errors
    }
    return null;
  }

  const frameCount = decoder.tracks.selectedTrack?.frameCount || 0;
  if (frameCount <= 1) {
    try {
      decoder.close();
    } catch {
      // Ignore close errors
    }
    return null;
  }

  const canvas = document.createElement('canvas');
  let ctx: CanvasRenderingContext2D | null = null;
  let disposed = false;
  let decoding = false;
  let currentFrame = 0;
  let elapsedMs = 0;
  let currentDelayMs = 100;

  const decodeAndPaint = async (index: number) => {
    if (disposed || isCancelled() || decoding) return;
    decoding = true;
    try {
      const result = await decoder.decode({ frameIndex: index });
      const img = result.image;
      try {
        if (disposed || isCancelled()) return;
        const w = img.displayWidth || img.codedWidth || 0;
        const h = img.displayHeight || img.codedHeight || 0;
        if (w <= 0 || h <= 0) return;

        const needsScale = w > MAX_ANIM_DIMENSION || h > MAX_ANIM_DIMENSION;
        const scale = needsScale ? MAX_ANIM_DIMENSION / Math.max(w, h) : 1;
        const outW = Math.max(1, Math.round(w * scale));
        const outH = Math.max(1, Math.round(h * scale));
        if (canvas.width !== outW || canvas.height !== outH) {
          canvas.width = outW;
          canvas.height = outH;
          ctx = canvas.getContext('2d');
        }
        if (!ctx) return;

        ctx.clearRect(0, 0, outW, outH);
        ctx.drawImage(img, 0, 0, outW, outH);

        const rawUs = typeof img.duration === 'number' && img.duration > 0 ? img.duration : 100_000;
        currentDelayMs = Math.max(20, rawUs / 1000);
        onFrame({ source: canvas, width: outW, height: outH });
      } finally {
        img.close?.();
      }
    } catch {
      // Keep last valid frame
    } finally {
      decoding = false;
    }
  };

  await decodeAndPaint(0);

  return {
    tick: (dtSeconds: number) => {
      if (disposed || isCancelled() || decoding) return;
      elapsedMs += Math.min(250, Math.max(0, dtSeconds * 1000));
      if (elapsedMs < currentDelayMs) return;
      elapsedMs %= currentDelayMs;
      currentFrame = (currentFrame + 1) % frameCount;
      void decodeAndPaint(currentFrame);
    },
    dispose: () => {
      disposed = true;
      try {
        decoder.close();
      } catch {
        // Ignore close errors
      }
    },
  };
}

/**
 * Loads sponsor & player images (PNG, JPG, WebP, SVG, BMP, ICO, AVIF, HEIC,
 * animated GIF, animated WebP, APNG) with live 3D animation, caching, and safe fallbacks.
 */
export function loadCanvasMedia(
  rawUrl: string,
  onFrame: (frame: CanvasMediaFrame) => void,
): AnimatedMediaHandle {
  const normalized = normalizeFlexibleHttpsUrl(rawUrl || '');
  if (!normalized) return NOOP_HANDLE;
  const isHttps = isSafeHttpsMediaUrl(normalized);
  const isLocal = normalized.startsWith('/') || normalized.startsWith('./');
  if (!isHttps && !isLocal) return NOOP_HANDLE;

  let cancelled = false;
  let activeSubHandle: AnimatedMediaHandle | null = null;
  const isCancelled = () => cancelled;

  if (isLocalStaticAsset(normalized)) {
    loadStaticCanvasImage(normalized, onFrame, isCancelled);
    return {
      tick: () => {},
      dispose: () => {
        cancelled = true;
      },
    };
  }

  if (isRecentlyFailed(normalized)) {
    return NOOP_HANDLE;
  }

  void (async () => {
    const payload = await fetchMediaBytesWithFallback(normalized, isImgurUrl(normalized));
    if (cancelled) return;

    if (payload) {
      const animMime = detectAnimatedMime(payload.bytes);
      if (animMime === 'image/gif') {
        const gifHandle = startOmggifPlayback(payload.bytes, onFrame, isCancelled);
        if (gifHandle) {
          activeSubHandle = gifHandle;
          return;
        }
      } else if (animMime === 'image/webp' || animMime === 'image/apng') {
        const decoderHandle = await startImageDecoderPlayback(
          payload.bytes,
          animMime,
          onFrame,
          isCancelled,
        );
        if (cancelled) {
          decoderHandle?.dispose();
          return;
        }
        if (decoderHandle) {
          activeSubHandle = decoderHandle;
          return;
        }
      }

      const resolvedStaticMime =
        animMime === 'image/apng' ? 'image/png' : animMime || payload.mime || 'image/png';
      const loadedFromBlob = await loadStaticCanvasImageFromBlob(
        payload.bytes,
        resolvedStaticMime,
        onFrame,
        isCancelled,
      );
      if (loadedFromBlob || cancelled) return;
    }

    loadStaticCanvasImage(normalized, onFrame, isCancelled);
  })();

  return {
    tick: (dt) => activeSubHandle?.tick(dt),
    dispose: () => {
      cancelled = true;
      activeSubHandle?.dispose();
      activeSubHandle = null;
    },
  };
}
