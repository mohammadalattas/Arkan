/**
 * Normalizes public HTTPS image and audio links (including direct CDN URLs,
 * Dropbox, Google Drive, and GitHub raw/blob URLs) so both UI previews, 3D WebGL
 * textures, and HTML5 audio players load them reliably.
 */

export function normalizeMediaUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\s+/g, '%20');
  if (!trimmed) return '';
  if (!trimmed.toLowerCase().startsWith('https://')) return trimmed;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return trimmed;
  }

  if (parsed.protocol !== 'https:') return '';
  const host = parsed.hostname.toLowerCase();

  // Dropbox share URLs -> direct raw stream (?raw=1)
  if (host === 'www.dropbox.com' || host === 'dropbox.com') {
    if (
      parsed.pathname.startsWith('/s/') ||
      parsed.pathname.startsWith('/scl/') ||
      parsed.pathname.startsWith('/sh/')
    ) {
      parsed.searchParams.delete('dl');
      parsed.searchParams.set('raw', '1');
      return parsed.toString();
    }
  }

  // Google Drive file view / open URLs -> direct download stream
  if (host === 'drive.google.com') {
    const fileMatch = parsed.pathname.match(/^\/file\/d\/([a-zA-Z0-9_-]+)/);
    const idParam = parsed.searchParams.get('id');
    const fileId = fileMatch?.[1] || idParam;
    if (fileId && (fileMatch || parsed.pathname === '/open' || parsed.pathname === '/uc')) {
      return `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`;
    }
  }

  // GitHub file viewer -> raw.githubusercontent.com
  if (host === 'github.com') {
    const blobMatch = parsed.pathname.match(/^\/([^/]+)\/([^/]+)\/blob\/(.+)$/);
    if (blobMatch) {
      const [, owner, repo, rest] = blobMatch;
      return `https://raw.githubusercontent.com/${owner}/${repo}/${rest}`;
    }
  }

  return parsed.toString();
}

export function isSafeHttpsMediaUrl(rawUrl: string): boolean {
  const normalized = normalizeMediaUrl(rawUrl);
  if (!normalized || normalized.length < 8 || normalized.length > 500) return false;
  try {
    const parsed = new URL(normalized);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    return Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

export function getProxyBaseOrigin(): string | null {
  const configured = String(import.meta.env.VITE_WS_URL || '').trim();
  if (configured) {
    try {
      const normalized = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(configured)
        ? configured
        : `https://${configured}`;
      const u = new URL(normalized);
      if (u.protocol === 'wss:') u.protocol = 'https:';
      if (u.protocol === 'ws:') u.protocol = 'http:';
      return u.origin;
    } catch {
      // Ignore invalid override
    }
  }
  if (typeof window !== 'undefined' && !window.location.hostname.toLowerCase().endsWith('.github.io')) {
    return window.location.origin;
  }
  return null;
}

export function getImageProxyUrl(rawUrl: string): string | null {
  const normalized = normalizeMediaUrl(rawUrl);
  if (!isSafeHttpsMediaUrl(normalized)) return null;
  const origin = getProxyBaseOrigin();
  if (!origin) return null;
  return `${origin}/api/image-proxy?url=${encodeURIComponent(normalized)}`;
}

export function getAudioProxyUrl(rawUrl: string): string | null {
  const normalized = normalizeMediaUrl(rawUrl);
  if (!isSafeHttpsMediaUrl(normalized)) return null;
  const origin = getProxyBaseOrigin();
  if (!origin) return null;
  return `${origin}/api/audio-proxy?url=${encodeURIComponent(normalized)}`;
}
