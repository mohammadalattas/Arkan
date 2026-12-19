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

  // Giphy page / embed links -> direct animated GIF URL
  if (host === 'giphy.com' || host === 'www.giphy.com') {
    const gifMatch = parsed.pathname.match(/^\/(?:gifs|clips|embed)\/(?:[^/]*-)?([a-zA-Z0-9]+)\/?$/);
    if (gifMatch?.[1]) {
      return `https://media.giphy.com/media/${encodeURIComponent(gifMatch[1])}/giphy.gif`;
    }
  }

  // Imgur .gifv video wrapper links -> direct animated .gif
  if (host === 'i.imgur.com') {
    const gifvMatch = parsed.pathname.match(/^\/([a-zA-Z0-9]{5,12})\.gifv$/i);
    if (gifvMatch?.[1]) {
      return `https://i.imgur.com/${encodeURIComponent(gifvMatch[1])}.gif`;
    }
  }

  // Imgur single-image page, extension-without-i-subdomain, and slug/gallery links -> direct i.imgur.com link
  if (host === 'imgur.com' || host === 'www.imgur.com' || host === 'm.imgur.com') {
    const directExtMatch = parsed.pathname.match(
      /^\/([a-zA-Z0-9]{5,12})\.(png|jpe?g|gif|gifv|webp|apng)$/i,
    );
    if (directExtMatch?.[1] && directExtMatch?.[2]) {
      const ext = directExtMatch[2].toLowerCase() === 'gifv' ? 'gif' : directExtMatch[2].toLowerCase();
      return `https://i.imgur.com/${encodeURIComponent(directExtMatch[1])}.${ext}`;
    }
    const singleMatch = parsed.pathname.match(/^\/([a-zA-Z0-9]{5,12})\/?$/);
    if (singleMatch?.[1]) {
      return `https://i.imgur.com/${encodeURIComponent(singleMatch[1])}.png`;
    }
    if (!/^\/a\//i.test(parsed.pathname)) {
      const galleryOrSlugMatch = parsed.pathname.match(
        /^\/(?:gallery|t\/[^/]+)\/(?:[a-zA-Z0-9_%-]+-)?([a-zA-Z0-9]{5,12})\/?$/,
      ) || parsed.pathname.match(/^\/[a-zA-Z0-9_%-]+-([a-zA-Z0-9]{5,12})\/?$/);
      if (galleryOrSlugMatch?.[1]) {
        return `https://i.imgur.com/${encodeURIComponent(galleryOrSlugMatch[1])}.png`;
      }
    }
  }

  return parsed.toString();
}

export function isImgurUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const u = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    const host = u.hostname.toLowerCase();
    return host === 'imgur.com' || host.endsWith('.imgur.com');
  } catch {
    return false;
  }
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

export function normalizeFlexibleHttpsUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  let candidate = trimmed;
  if (/^http:\/\//i.test(candidate)) {
    candidate = `https://${candidate.slice(7)}`;
  } else if (
    !/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(candidate) &&
    /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(\/|$)/.test(candidate)
  ) {
    candidate = `https://${candidate}`;
  }
  return normalizeMediaUrl(candidate);
}

const SIMPLE_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * Accepts a full https:// payment URL, paypal.me/handle, or PayPal account email
 * and converts it into a safe https:// link that multiple fighter accounts can share.
 */
export function normalizePaymentAccountInput(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return '';
  if (SIMPLE_EMAIL_PATTERN.test(trimmed)) {
    const email = trimmed.toLowerCase();
    return `https://www.paypal.com/cgi-bin/webscr?cmd=_xclick&business=${encodeURIComponent(email)}`;
  }
  if (/^paypal\.me\//i.test(trimmed) || /^www\.paypal\.me\//i.test(trimmed)) {
    return normalizeMediaUrl(`https://${trimmed}`);
  }
  return normalizeFlexibleHttpsUrl(trimmed);
}

export function formatPaymentLinkDisplay(
  rawUrl: string,
  opts?: { amountUsd?: number; itemName?: string },
): {
  href: string;
  label: string;
  isPayPalEmail: boolean;
  paypalEmail?: string;
} {
  const normalized = normalizePaymentAccountInput(rawUrl);
  if (!isSafeHttpsMediaUrl(normalized)) {
    return { href: '', label: '', isPayPalEmail: false };
  }
  try {
    const parsed = new URL(normalized);
    const host = parsed.hostname.toLowerCase();
    if (
      (host === 'www.paypal.com' || host === 'paypal.com') &&
      parsed.searchParams.get('cmd') === '_xclick' &&
      parsed.searchParams.get('business')
    ) {
      const email = parsed.searchParams.get('business') || '';
      if (opts?.amountUsd && Number.isFinite(opts.amountUsd) && opts.amountUsd > 0) {
        parsed.searchParams.set('amount', opts.amountUsd.toFixed(2));
        parsed.searchParams.set('currency_code', 'USD');
        parsed.searchParams.set('no_shipping', '1');
        if (opts.itemName) {
          parsed.searchParams.set('item_name', opts.itemName.slice(0, 80));
        }
      }
      return {
        href: parsed.toString(),
        label: `PayPal: ${email}`,
        isPayPalEmail: true,
        paypalEmail: email,
      };
    }

    if (host === 'paypal.me' || host === 'www.paypal.me') {
      const cleanPath = parsed.pathname.replace(/\/+$/, '');
      const segments = cleanPath.split('/').filter(Boolean);
      let href = parsed.toString();
      if (segments.length === 1 && opts?.amountUsd && Number.isFinite(opts.amountUsd) && opts.amountUsd > 0) {
        href = `https://www.paypal.me/${encodeURIComponent(segments[0])}/${opts.amountUsd.toFixed(2)}USD`;
      }
      return {
        href,
        label: `paypal.me/${segments.join('/')}`,
        isPayPalEmail: false,
      };
    }
  } catch {
    // Fallback to raw URL
  }
  return { href: normalized, label: normalized, isPayPalEmail: false };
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

