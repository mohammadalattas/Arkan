import crypto from 'crypto';
import express from 'express';
import dns from 'dns/promises';
import fs from 'fs';
import http from 'http';
import net from 'net';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';

type CharacterId = 'asian' | 'african' | 'western' | 'middle_eastern';
type MinionGlbId =
  | 'minion_asian'
  | 'minion_african'
  | 'minion_western'
  | 'minion_middle_eastern';
type GlbSlotId = CharacterId | MinionGlbId;
type FightStyleId = 1 | 2 | 3 | 4;
type ArenaId = 'street' | 'ring' | 'mall' | 'beach' | 'town';
type MatchModeId = '1v1' | '2v2' | 'ffa';

const VALID_CHARACTERS: CharacterId[] = ['asian', 'african', 'western', 'middle_eastern'];
const VALID_GLB_SLOTS: GlbSlotId[] = [
  'asian',
  'african',
  'western',
  'middle_eastern',
  'minion_asian',
  'minion_african',
  'minion_western',
  'minion_middle_eastern',
];
const VALID_ARENAS: ArenaId[] = ['street', 'ring', 'mall', 'beach', 'town'];
const VALID_MODES: MatchModeId[] = ['1v1', '2v2', 'ffa'];

interface SeatData {
  seatIndex: number;
  clientId: string | null;
  uid: string;
  displayName: string;
  countryCode: string;
  countryName: string;
  flagImageUrl: string;
  entranceSongUrl: string;
  entranceSongTitle: string;
  team: number;
  characterId: CharacterId | null;
  styleId: FightStyleId | null;
  isAI: boolean;
}

interface Room {
  roomId: string;
  roomName: string;
  hostClientId: string;
  hostName: string;
  arena: ArenaId;
  mode: MatchModeId;
  status: 'waiting' | 'countdown' | 'playing' | 'finished';
  maxPlayers: number;
  countdownEndsAt: number | null;
  countdownTimer: NodeJS.Timeout | null;
  seats: SeatData[];
  spectators: Set<string>;
  liveStates: Map<number, Record<string, unknown>>;
  createdAt: number;
}

interface ClientConn {
  clientId: string;
  ws: WebSocket;
  roomId: string | null;
  isSpectator: boolean;
  isAlive: boolean;
}

const allowedOrigins = new Set(
  (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean),
);

function isOriginAllowed(origin: string | undefined): boolean {
  if (allowedOrigins.size === 0) return true;
  if (!origin) return true;
  const normalized = origin.trim().replace(/\/+$/, '');
  return allowedOrigins.has(normalized);
}

function sanitizeStr(input: unknown, maxLen: number, fallback = ''): string {
  if (typeof input !== 'string') return fallback;
  return input.trim().slice(0, maxLen) || fallback;
}

function normalizePublicMediaUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\s+/g, '%20');
  if (!trimmed || !trimmed.toLowerCase().startsWith('https://')) return trimmed;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return trimmed;
  }
  if (parsed.protocol !== 'https:') return '';
  const host = parsed.hostname.toLowerCase();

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

  if (host === 'drive.google.com') {
    const fileMatch = parsed.pathname.match(/^\/file\/d\/([a-zA-Z0-9_-]+)/);
    const idParam = parsed.searchParams.get('id');
    const fileId = fileMatch?.[1] || idParam;
    if (fileId && (fileMatch || parsed.pathname === '/open' || parsed.pathname === '/uc')) {
      return `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`;
    }
  }

  if (host === 'github.com') {
    const blobMatch = parsed.pathname.match(/^\/([^/]+)\/([^/]+)\/blob\/(.+)$/);
    if (blobMatch) {
      const [, owner, repo, rest] = blobMatch;
      return `https://raw.githubusercontent.com/${owner}/${repo}/${rest}`;
    }
  }

  if (host === 'giphy.com' || host === 'www.giphy.com') {
    const gifMatch = parsed.pathname.match(/^\/(?:gifs|clips|embed)\/(?:[^/]*-)?([a-zA-Z0-9]+)\/?$/);
    if (gifMatch?.[1]) {
      return `https://media.giphy.com/media/${encodeURIComponent(gifMatch[1])}/giphy.gif`;
    }
  }

  if (host === 'i.imgur.com') {
    const gifvMatch = parsed.pathname.match(/^\/([a-zA-Z0-9]{5,12})\.gifv$/i);
    if (gifvMatch?.[1]) {
      return `https://i.imgur.com/${encodeURIComponent(gifvMatch[1])}.gif`;
    }
  }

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

function sanitizeHttpsUrl(input: unknown): string {
  if (typeof input !== 'string') return '';
  const normalized = normalizePublicMediaUrl(input).slice(0, 500);
  if (normalized.startsWith('https://')) return normalized;
  return '';
}

function isDisallowedIpAddress(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();
  if (!normalized) return true;
  if (normalized.startsWith('::ffff:')) {
    return isDisallowedIpAddress(normalized.slice(7));
  }
  const version = net.isIP(normalized);
  if (version === 4) {
    const parts = normalized.split('.').map((n) => Number(n));
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true;
    return false;
  }
  if (version === 6) {
    if (normalized === '::' || normalized === '::1') return true;
    if (normalized.startsWith('fe80:') || normalized.startsWith('fc') || normalized.startsWith('fd')) {
      return true;
    }
    if (normalized.startsWith('ff')) return true;
    return false;
  }
  return true;
}

async function validatePublicMediaTarget(rawUrl: string): Promise<URL | null> {
  const normalized = normalizePublicMediaUrl(rawUrl);
  if (!normalized || normalized.length > 700) return null;
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return null;
  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    return null;
  }
  if (net.isIP(host)) {
    return isDisallowedIpAddress(host) ? null : parsed;
  }
  try {
    const records = await dns.lookup(host, { all: true, verbatim: true });
    if (!records.length || records.some((r) => isDisallowedIpAddress(r.address))) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function detectImageMimeFromBuffer(buf: Buffer): string | null {
  if (buf.byteLength >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    // Check for APNG animation control chunk (acTL) within first 64KB
    const scanLen = Math.min(buf.byteLength, 65536);
    if (buf.subarray(0, scanLen).includes(Buffer.from('acTL', 'ascii'))) {
      return 'image/apng';
    }
    return 'image/png';
  }
  if (buf.byteLength >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  if (buf.byteLength >= 6 && (buf.subarray(0, 6).toString('ascii') === 'GIF87a' || buf.subarray(0, 6).toString('ascii') === 'GIF89a')) {
    return 'image/gif';
  }
  if (
    buf.byteLength >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  if (buf.byteLength >= 2 && buf[0] === 0x42 && buf[1] === 0x4d) {
    return 'image/bmp';
  }
  if (buf.byteLength >= 4 && buf[0] === 0x00 && buf[1] === 0x00 && buf[2] === 0x01 && buf[3] === 0x00) {
    return 'image/x-icon';
  }
  if (buf.byteLength >= 4 && buf[0] === 0x00 && buf[1] === 0x00 && buf[2] === 0x02 && buf[3] === 0x00) {
    return 'image/x-icon';
  }
  if (
    buf.byteLength >= 4 &&
    ((buf[0] === 0x49 && buf[1] === 0x49 && buf[2] === 0x2a && buf[3] === 0x00) ||
      (buf[0] === 0x4d && buf[1] === 0x4d && buf[2] === 0x00 && buf[3] === 0x2a))
  ) {
    return 'image/tiff';
  }
  if (buf.byteLength >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buf.subarray(8, 12).toString('ascii').toLowerCase();
    if (brand === 'avif' || brand === 'avis') return 'image/avif';
    if (brand === 'heic' || brand === 'heix' || brand === 'hevc' || brand === 'hevx' || brand === 'mif1' || brand === 'msf1') {
      return 'image/heic';
    }
  }
  const headText = buf.subarray(0, Math.min(buf.byteLength, 2048)).toString('utf8').trimStart();
  if (/^(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*(?:<!DOCTYPE\s+svg[^>]*>\s*)?<svg[\s>]/i.test(headText)) {
    return 'image/svg+xml';
  }
  return null;
}

function canonicalizeDeclaredImageMime(declared: string): string | null {
  switch (declared) {
    case 'image/png':
    case 'image/x-png':
      return 'image/png';
    case 'image/apng':
      return 'image/apng';
    case 'image/jpeg':
    case 'image/jpg':
    case 'image/pjpeg':
      return 'image/jpeg';
    case 'image/gif':
      return 'image/gif';
    case 'image/webp':
      return 'image/webp';
    case 'image/avif':
      return 'image/avif';
    case 'image/bmp':
    case 'image/x-ms-bmp':
    case 'image/x-bmp':
      return 'image/bmp';
    case 'image/svg+xml':
    case 'image/svg':
      return 'image/svg+xml';
    case 'image/x-icon':
    case 'image/vnd.microsoft.icon':
    case 'image/ico':
      return 'image/x-icon';
    case 'image/heic':
    case 'image/heif':
      return declared;
    case 'image/tiff':
      return 'image/tiff';
    default:
      return null;
  }
}

async function readResponseBytesBounded(response: Response, maxBytes: number): Promise<Buffer | null> {
  if (!response.body) {
    const ab = await response.arrayBuffer();
    return ab.byteLength > maxBytes ? null : Buffer.from(ab);
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } catch {
    await reader.cancel().catch(() => {});
    throw new Error('Stream read error');
  }
  return Buffer.concat(chunks, total);
}

function detectAudioMimeFromBuffer(buf: Buffer, urlPath: string): string | null {
  if (buf.byteLength >= 3 && buf.subarray(0, 3).toString('ascii') === 'ID3') {
    return 'audio/mpeg';
  }
  if (buf.byteLength >= 2 && buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) {
    const layerBits = (buf[1] >> 1) & 0x03;
    if (layerBits === 0) return 'audio/aac';
    return 'audio/mpeg';
  }
  if (buf.byteLength >= 4 && buf.subarray(0, 4).toString('ascii') === 'OggS') {
    return 'audio/ogg';
  }
  if (
    buf.byteLength >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WAVE'
  ) {
    return 'audio/wav';
  }
  if (buf.byteLength >= 4 && buf.subarray(0, 4).toString('ascii') === 'fLaC') {
    return 'audio/flac';
  }
  if (buf.byteLength >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    return 'audio/mp4';
  }
  if (buf.byteLength >= 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
    return 'audio/webm';
  }
  const lower = urlPath.toLowerCase();
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.ogg') || lower.endsWith('.oga')) return 'audio/ogg';
  if (lower.endsWith('.opus')) return 'audio/opus';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.m4a') || lower.endsWith('.mp4')) return 'audio/mp4';
  if (lower.endsWith('.aac')) return 'audio/aac';
  if (lower.endsWith('.flac')) return 'audio/flac';
  if (lower.endsWith('.webm') || lower.endsWith('.weba')) return 'audio/webm';
  return null;
}

async function fetchValidatedUpstream(
  initialTarget: URL,
  headers: Record<string, string>,
  timeoutMs: number,
): Promise<{ response: Response; finalUrl: URL } | { errorStatus: number; errorMessage: string }> {
  let currentTarget = initialTarget;
  for (let hop = 0; hop < 5; hop += 1) {
    const resp = await fetch(currentTarget.toString(), {
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
      headers,
    });
    if (resp.status >= 300 && resp.status < 400) {
      const location = resp.headers.get('location');
      await resp.body?.cancel().catch(() => {});
      if (!location) {
        return { errorStatus: 400, errorMessage: 'Invalid redirect' };
      }
      const redirected = new URL(location, currentTarget).toString();
      const checked = await validatePublicMediaTarget(redirected);
      if (!checked) {
        return { errorStatus: 403, errorMessage: 'Blocked redirect target' };
      }
      currentTarget = checked;
      continue;
    }
    return { response: resp, finalUrl: currentTarget };
  }
  return { errorStatus: 502, errorMessage: 'Too many redirects' };
}

function getTeamForSeat(mode: MatchModeId, seatIndex: number): number {
  if (mode === '2v2') return seatIndex < 2 ? 0 : 1;
  return seatIndex;
}

function getMaxPlayersForMode(mode: MatchModeId): number {
  return mode === '1v1' ? 2 : 4;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ADMIN_EMAIL = 'mohammad.attas@gmail.com';
const MAX_GLB_BYTES = 25 * 1024 * 1024;
const GLB_STORAGE_DIR = path.resolve(__dirname, 'data', 'glb');

function loadFirebaseServerConfig(): { projectId: string; databaseId: string } {
  let projectId = process.env.FIREBASE_PROJECT_ID || 'atomic-discovery-0sjh2';
  let databaseId = process.env.FIREBASE_DATABASE_ID || '(default)';
  try {
    const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
        projectId?: unknown;
        firestoreDatabaseId?: unknown;
      };
      if (typeof parsed.projectId === 'string' && parsed.projectId) {
        projectId = parsed.projectId;
      }
      if (typeof parsed.firestoreDatabaseId === 'string' && parsed.firestoreDatabaseId) {
        databaseId = parsed.firestoreDatabaseId;
      }
    }
  } catch {
    // Use env/default config
  }
  return { projectId, databaseId };
}

const { projectId: FIREBASE_PROJECT_ID, databaseId: FIREBASE_DATABASE_ID } = loadFirebaseServerConfig();

interface ServerGlbMeta {
  characterId: GlbSlotId;
  fileName: string;
  sizeBytes: number;
  version: number;
  hasSkeleton: boolean;
  boneCount: number;
  updatedByUid: string;
  updatedByName: string;
  updatedAt: number;
}

const serverGlbModels = new Map<GlbSlotId, ServerGlbMeta>();
const deletedGlbModels = new Map<GlbSlotId, number>();
const DELETED_GLB_INDEX_PATH = path.resolve(GLB_STORAGE_DIR, 'deleted.json');

function saveDeletedGlbIndex(): void {
  try {
    fs.mkdirSync(GLB_STORAGE_DIR, { recursive: true });
    const obj: Partial<Record<GlbSlotId, number>> = {};
    deletedGlbModels.forEach((ts, charId) => {
      obj[charId] = ts;
    });
    fs.writeFileSync(DELETED_GLB_INDEX_PATH, JSON.stringify(obj, null, 2), 'utf8');
  } catch {
    // Non-blocking
  }
}

function getServerDeletedGlbList(): Array<{ characterId: GlbSlotId; deletedAt: number }> {
  return Array.from(deletedGlbModels.entries()).map(([characterId, deletedAt]) => ({
    characterId,
    deletedAt,
  }));
}

function resolveSafeGlbPaths(characterId: string): {
  characterId: GlbSlotId;
  glbPath: string;
  metaPath: string;
} | null {
  if (!VALID_GLB_SLOTS.includes(characterId as GlbSlotId)) {
    return null;
  }
  const safeId = characterId as GlbSlotId;
  const glbPath = path.resolve(GLB_STORAGE_DIR, `${safeId}.glb`);
  const metaPath = path.resolve(GLB_STORAGE_DIR, `${safeId}.meta.json`);
  const prefix = GLB_STORAGE_DIR + path.sep;
  if (!glbPath.startsWith(prefix) || !metaPath.startsWith(prefix)) {
    return null;
  }
  return { characterId: safeId, glbPath, metaPath };
}

function loadServerGlbIndex(): void {
  try {
    fs.mkdirSync(GLB_STORAGE_DIR, { recursive: true });
    if (fs.existsSync(DELETED_GLB_INDEX_PATH)) {
      try {
        const parsedDel = JSON.parse(fs.readFileSync(DELETED_GLB_INDEX_PATH, 'utf8')) as Record<
          string,
          unknown
        >;
        for (const charId of VALID_GLB_SLOTS) {
          const ts = Number(parsedDel?.[charId]);
          if (Number.isFinite(ts) && ts > 0) {
            deletedGlbModels.set(charId, ts);
          }
        }
      } catch {
        // Ignore corrupt delete log
      }
    }
    for (const charId of VALID_GLB_SLOTS) {
      const paths = resolveSafeGlbPaths(charId);
      if (!paths || !fs.existsSync(paths.glbPath)) continue;
      const stat = fs.statSync(paths.glbPath);
      if (!stat.isFile() || stat.size < 12 || stat.size > MAX_GLB_BYTES) continue;

      let meta: ServerGlbMeta = {
        characterId: charId,
        fileName: `${charId}.glb`,
        sizeBytes: stat.size,
        version: Math.round(stat.mtimeMs) || Date.now(),
        hasSkeleton: true,
        boneCount: 0,
        updatedByUid: '',
        updatedByName: 'Admin',
        updatedAt: Math.round(stat.mtimeMs) || Date.now(),
      };
      if (fs.existsSync(paths.metaPath)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(paths.metaPath, 'utf8')) as Partial<ServerGlbMeta>;
          meta = {
            characterId: charId,
            fileName: sanitizeStr(parsed.fileName, 140, `${charId}.glb`),
            sizeBytes: stat.size,
            version: Number(parsed.version) || meta.version,
            hasSkeleton: Boolean(parsed.hasSkeleton),
            boneCount: Math.max(0, Math.min(2000, Number(parsed.boneCount) || 0)),
            updatedByUid: sanitizeStr(parsed.updatedByUid, 128, ''),
            updatedByName: sanitizeStr(parsed.updatedByName, 60, 'Admin'),
            updatedAt: Number(parsed.updatedAt) || meta.updatedAt,
          };
        } catch {
          // Use stat fallback
        }
      }
      deletedGlbModels.delete(charId);
      serverGlbModels.set(charId, meta);
    }
  } catch (err) {
    console.warn('Could not initialize GLB storage directory:', err);
  }
}

function getServerGlbList(): Array<ServerGlbMeta & { url: string }> {
  return Array.from(serverGlbModels.values()).map((m) => ({
    ...m,
    url: `/api/glb/${m.characterId}?v=${m.version}`,
  }));
}

function isValidGlbOrGltfBuffer(buf: Buffer, fileName: string): boolean {
  if (buf.byteLength < 12 || buf.byteLength > MAX_GLB_BYTES) return false;
  // Binary glTF (.glb) starts with magic 0x46546C67 ('glTF')
  if (buf.readUInt32LE(0) === 0x46546c67) {
    return true;
  }
  if (fileName.toLowerCase().endsWith('.gltf')) {
    try {
      const parsed = JSON.parse(buf.toString('utf8')) as { asset?: unknown };
      return Boolean(parsed && typeof parsed === 'object' && parsed.asset);
    } catch {
      return false;
    }
  }
  return false;
}

// --- Firebase ID Token Verification (RS256 via Google Public X.509 Certs, Zero IAM Required) ---
let firebaseCertsCache: Record<string, string> = {};
let firebaseCertsExpiresAt = 0;
const verifiedAdminCache = new Map<string, number>();

async function getFirebasePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && now < firebaseCertsExpiresAt && Object.keys(firebaseCertsCache).length > 0) {
    return firebaseCertsCache;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
    { signal: AbortSignal.timeout(7000) },
  );
  if (!resp.ok) {
    throw new Error('Failed to fetch Firebase token verification certificates');
  }
  const cc = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cc.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) : 3600;
  firebaseCertsCache = (await resp.json()) as Record<string, string>;
  firebaseCertsExpiresAt = Date.now() + maxAgeSec * 1000;
  return firebaseCertsCache;
}

function decodeBase64UrlJson<T>(b64url: string): T | null {
  try {
    const json = Buffer.from(b64url, 'base64url').toString('utf8');
    return JSON.parse(json) as T;
  } catch {
    return null;
  }
}

async function verifyFirebaseIdToken(
  token: string,
): Promise<{ uid: string; email: string; name: string } | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerB64);
  const payload = decodeBase64UrlJson<{
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    auth_time?: number;
    email?: string;
    email_verified?: boolean;
    name?: string;
  }>(payloadB64);

  if (!header || !payload || header.alg !== 'RS256' || typeof header.kid !== 'string') {
    return null;
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (
    payload.aud !== FIREBASE_PROJECT_ID ||
    payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}` ||
    typeof payload.sub !== 'string' ||
    !payload.sub ||
    payload.sub.length > 128 ||
    typeof payload.exp !== 'number' ||
    payload.exp <= nowSec ||
    typeof payload.iat !== 'number' ||
    payload.iat > nowSec + 60 ||
    typeof payload.auth_time !== 'number' ||
    payload.auth_time > nowSec + 60 ||
    payload.email_verified !== true ||
    typeof payload.email !== 'string' ||
    !payload.email
  ) {
    return null;
  }

  let certs = await getFirebasePublicCerts(false);
  let certPem = certs[header.kid];
  if (!certPem) {
    certs = await getFirebasePublicCerts(true);
    certPem = certs[header.kid];
  }
  if (!certPem) return null;

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const validSig = verifier.verify(certPem, Buffer.from(sigB64, 'base64url'));
  if (!validSig) return null;

  return {
    uid: payload.sub,
    email: payload.email.trim().toLowerCase(),
    name: sanitizeStr(payload.name, 60, payload.email),
  };
}

async function isVerifiedServerAdmin(
  authUser: { uid: string; email: string },
  rawIdToken: string,
): Promise<boolean> {
  if (authUser.email === ADMIN_EMAIL) return true;
  const cachedUntil = verifiedAdminCache.get(authUser.email);
  if (cachedUntil && Date.now() < cachedUntil) return true;

  const checkDoc = async (docPath: string): Promise<boolean> => {
    try {
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(FIREBASE_PROJECT_ID)}/databases/${encodeURIComponent(FIREBASE_DATABASE_ID)}/documents/${docPath}`;
      const resp = await fetch(url, {
        headers: { Authorization: `Bearer ${rawIdToken}` },
        signal: AbortSignal.timeout(5000),
      });
      return resp.ok;
    } catch {
      return false;
    }
  };

  const ok =
    (await checkDoc(`adminEmails/${encodeURIComponent(authUser.email)}`)) ||
    (await checkDoc(`admins/${encodeURIComponent(authUser.uid)}`));
  if (ok) {
    verifiedAdminCache.set(authUser.email, Date.now() + 5 * 60 * 1000);
  }
  return ok;
}

const clients = new Map<string, ClientConn>();
const rooms = new Map<string, Room>();
let nextId = 1;

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${(nextId++).toString(36)}`;
}

function sendJson(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function serializeRoomSummary(room: Room) {
  return {
    roomId: room.roomId,
    roomName: room.roomName,
    hostName: room.hostName,
    arena: room.arena,
    mode: room.mode,
    status: room.status,
    seatedCount: room.seats.filter((s) => s.clientId !== null || s.isAI).length,
    maxPlayers: room.maxPlayers,
    spectatorCount: room.spectators.size,
  };
}

function serializeRoomState(room: Room) {
  return {
    ...serializeRoomSummary(room),
    hostClientId: room.hostClientId,
    countdownEndsAt: room.countdownEndsAt,
    seats: room.seats,
  };
}

function broadcastRoomList(): void {
  const list = Array.from(rooms.values())
    .filter((r) => r.status !== 'finished')
    .sort((a, b) => b.createdAt - a.createdAt)
    .map(serializeRoomSummary);

  const msg = JSON.stringify({ type: 'rooms:list', rooms: list });
  for (const client of clients.values()) {
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(msg);
    }
  }
}

function broadcastGlbUpdated(): void {
  const msg = JSON.stringify({
    type: 'glb:updated',
    models: getServerGlbList(),
    deletedModels: getServerDeletedGlbList(),
  });
  for (const client of clients.values()) {
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(msg);
    }
  }
}

function broadcastToRoom(room: Room, payload: unknown, excludeClientId?: string): void {
  const raw = JSON.stringify(payload);
  for (const seat of room.seats) {
    if (seat.clientId && seat.clientId !== excludeClientId) {
      const c = clients.get(seat.clientId);
      if (c && c.ws.readyState === WebSocket.OPEN) {
        c.ws.send(raw);
      }
    }
  }
  for (const specId of room.spectators) {
    if (specId !== excludeClientId) {
      const c = clients.get(specId);
      if (c && c.ws.readyState === WebSocket.OPEN) {
        c.ws.send(raw);
      }
    }
  }
}

function cancelCountdown(room: Room): void {
  if (room.countdownTimer) {
    clearTimeout(room.countdownTimer);
    room.countdownTimer = null;
  }
  room.countdownEndsAt = null;
  if (room.status === 'countdown') {
    room.status = 'waiting';
  }
}

function checkAutoLaunch(room: Room): void {
  if (room.status !== 'waiting' && room.status !== 'countdown') return;

  const allFilled = room.seats.every((s) => s.clientId !== null || s.isAI);
  const allSelected = room.seats.every((s) => s.characterId !== null && s.styleId !== null);

  if (allFilled && allSelected) {
    if (room.status !== 'countdown') {
      room.status = 'countdown';
      room.countdownEndsAt = Date.now() + 3000;
      broadcastToRoom(room, { type: 'room:state', room: serializeRoomState(room) });
      broadcastRoomList();

      room.countdownTimer = setTimeout(() => {
        room.countdownTimer = null;
        if (room.status !== 'countdown') return;
        const stillReady = room.seats.every(
          (s) => (s.clientId !== null || s.isAI) && s.characterId !== null && s.styleId !== null,
        );
        if (!stillReady) {
          room.status = 'waiting';
          room.countdownEndsAt = null;
          broadcastToRoom(room, { type: 'room:state', room: serializeRoomState(room) });
          broadcastRoomList();
          return;
        }
        room.status = 'playing';
        room.countdownEndsAt = null;
        room.liveStates.clear();
        broadcastToRoom(room, { type: 'match:start', room: serializeRoomState(room) });
        broadcastRoomList();
      }, 3000);
    }
  } else if (room.status === 'countdown') {
    cancelCountdown(room);
  }
}

function leaveCurrentRoom(client: ClientConn): void {
  if (!client.roomId) return;
  const room = rooms.get(client.roomId);
  client.roomId = null;
  client.isSpectator = false;
  if (!room) return;

  room.spectators.delete(client.clientId);
  const seat = room.seats.find((s) => s.clientId === client.clientId);
  if (seat) {
    seat.clientId = null;
    if (room.status === 'playing') {
      seat.isAI = true;
      if (!seat.displayName.endsWith(' (AI)')) {
        seat.displayName = `${seat.displayName || 'Fighter'} (AI)`;
      }
    } else {
      seat.uid = '';
      seat.displayName = '';
      seat.countryCode = 'US';
      seat.countryName = 'United States';
      seat.flagImageUrl = '';
      seat.entranceSongUrl = '';
      seat.entranceSongTitle = '';
      seat.characterId = null;
      seat.styleId = null;
      seat.isAI = false;
      cancelCountdown(room);
    }
  }

  const remainingHumans = room.seats.filter((s) => s.clientId !== null);
  if (remainingHumans.length === 0) {
    cancelCountdown(room);
    broadcastToRoom(room, {
      type: 'room:closed',
      finished: room.status === 'finished',
      reason:
        room.status === 'finished' ? 'Match finished.' : 'All fighters left the arena.',
    });
    for (const specId of room.spectators) {
      const sc = clients.get(specId);
      if (sc) {
        sc.roomId = null;
        sc.isSpectator = false;
      }
    }
    rooms.delete(room.roomId);
  } else {
    if (room.hostClientId === client.clientId) {
      const nextHost = remainingHumans[0];
      room.hostClientId = nextHost.clientId!;
      room.hostName = nextHost.displayName;
    }
    broadcastToRoom(room, { type: 'room:state', room: serializeRoomState(room) });
  }
  broadcastRoomList();
}

async function startServer() {
  loadServerGlbIndex();
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (req, res) => {
    const origin = req.headers.origin;
    if (origin && isOriginAllowed(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    res.json({
      ok: true,
      service: 'arkan-pvp-ws',
      rooms: rooms.size,
      clients: clients.size,
      glbModels: serverGlbModels.size,
      uptimeSec: Math.round(process.uptime()),
    });
  });

  // --- Shared Cross-Server 3D Character Models (.GLB) API (Free · Zero Firestore Quota) ---
  const applyGlbCors = (
    req: express.Request,
    res: express.Response,
    allowCredentialsOrAuth: boolean,
  ): boolean => {
    const origin = req.headers.origin;
    if (origin && !isOriginAllowed(origin)) {
      res.status(403).json({ error: 'Origin not allowed' });
      return false;
    }
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    } else if (!allowCredentialsOrAuth && allowedOrigins.size === 0) {
      res.setHeader('Access-Control-Allow-Origin', '*');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Authorization, Content-Type, X-Glb-Filename, X-Glb-Skeleton, X-Glb-Bones, X-Glb-Version',
    );
    return true;
  };

  app.options(['/api/glb', '/api/glb/:characterId'], (req, res) => {
    if (!applyGlbCors(req, res, true)) return;
    res.status(204).end();
  });

  app.get('/api/glb', (req, res) => {
    if (!applyGlbCors(req, res, false)) return;
    res.setHeader('Cache-Control', 'no-store');
    res.json({ models: getServerGlbList(), deletedModels: getServerDeletedGlbList() });
  });

  app.get('/api/glb/:characterId', (req, res) => {
    if (!applyGlbCors(req, res, false)) return;
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    const paths = resolveSafeGlbPaths(req.params.characterId);
    if (!paths) {
      res.status(400).end('Invalid character slot');
      return;
    }
    const meta = serverGlbModels.get(paths.characterId);
    if (!meta || !fs.existsSync(paths.glbPath)) {
      res.status(404).end('Model not found');
      return;
    }
    const isGltf = meta.fileName.toLowerCase().endsWith('.gltf');
    const contentType = isGltf ? 'model/gltf+json' : 'model/gltf-binary';
    res.setHeader('ETag', `"v${meta.version}-${meta.sizeBytes}"`);
    const reqVersion = typeof req.query.v === 'string' ? req.query.v : '';
    res.setHeader(
      'Cache-Control',
      reqVersion === String(meta.version) ? 'public, max-age=31536000, immutable' : 'no-cache',
    );
    res.sendFile(paths.glbPath, { headers: { 'Content-Type': contentType } });
  });

  app.post(
    '/api/glb/:characterId',
    express.raw({ type: 'application/octet-stream', limit: '26mb' }),
    async (req, res) => {
      if (!applyGlbCors(req, res, true)) return;
      const paths = resolveSafeGlbPaths(req.params.characterId);
      if (!paths) {
        res.status(400).json({ error: 'Invalid character slot' });
        return;
      }

      const authHeader = req.headers.authorization || '';
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!token) {
        res.status(401).json({ error: 'Admin sign-in token required' });
        return;
      }

      try {
        const authUser = await verifyFirebaseIdToken(token);
        if (!authUser) {
          res.status(401).json({ error: 'Invalid or expired Google session token' });
          return;
        }
        const adminOk = await isVerifiedServerAdmin(authUser, token);
        if (!adminOk) {
          res.status(403).json({ error: 'Admin permission required to update shared 3D models' });
          return;
        }

        const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        let rawHeaderName = `${paths.characterId}.glb`;
        if (typeof req.headers['x-glb-filename'] === 'string') {
          try {
            rawHeaderName = decodeURIComponent(req.headers['x-glb-filename']);
          } catch {
            rawHeaderName = req.headers['x-glb-filename'];
          }
        }
        const fileName = sanitizeStr(path.basename(rawHeaderName), 140, `${paths.characterId}.glb`);

        if (!isValidGlbOrGltfBuffer(buf, fileName)) {
          res.status(400).json({ error: 'Invalid .glb/.gltf model file or size exceeds 25 MB' });
          return;
        }

        const hasSkeleton = req.headers['x-glb-skeleton'] === 'true';
        const boneCount = Math.max(0, Math.min(500, Number(req.headers['x-glb-bones']) || 0));
        const requestedVersion = Number(req.headers['x-glb-version']);
        const version =
          Number.isFinite(requestedVersion) && requestedVersion > 0
            ? Math.round(requestedVersion)
            : Date.now();

        fs.mkdirSync(GLB_STORAGE_DIR, { recursive: true });
        const glbTmp = `${paths.glbPath}.tmp`;
        const metaTmp = `${paths.metaPath}.tmp`;
        const meta: ServerGlbMeta = {
          characterId: paths.characterId,
          fileName,
          sizeBytes: buf.byteLength,
          version,
          hasSkeleton,
          boneCount,
          updatedByUid: authUser.uid,
          updatedByName: authUser.name,
          updatedAt: Date.now(),
        };

        await fs.promises.writeFile(glbTmp, buf);
        await fs.promises.rename(glbTmp, paths.glbPath);
        await fs.promises.writeFile(metaTmp, JSON.stringify(meta, null, 2), 'utf8');
        await fs.promises.rename(metaTmp, paths.metaPath);

        deletedGlbModels.delete(paths.characterId);
        saveDeletedGlbIndex();
        serverGlbModels.set(paths.characterId, meta);
        broadcastGlbUpdated();
        res.json({ ok: true, model: { ...meta, url: `/api/glb/${paths.characterId}?v=${meta.version}` } });
      } catch (err) {
        console.error('Failed to store uploaded GLB on server:', err);
        res.status(500).json({ error: 'Failed to save 3D model on server' });
      }
    },
  );

  app.delete('/api/glb/:characterId', async (req, res) => {
    if (!applyGlbCors(req, res, true)) return;
    const paths = resolveSafeGlbPaths(req.params.characterId);
    if (!paths) {
      res.status(400).json({ error: 'Invalid character slot' });
      return;
    }

    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      res.status(401).json({ error: 'Admin sign-in token required' });
      return;
    }

    try {
      const authUser = await verifyFirebaseIdToken(token);
      if (!authUser) {
        res.status(401).json({ error: 'Invalid or expired Google session token' });
        return;
      }
      const adminOk = await isVerifiedServerAdmin(authUser, token);
      if (!adminOk) {
        res.status(403).json({ error: 'Admin permission required' });
        return;
      }

      serverGlbModels.delete(paths.characterId);
      deletedGlbModels.set(paths.characterId, Date.now());
      saveDeletedGlbIndex();
      await fs.promises.rm(paths.glbPath, { force: true });
      await fs.promises.rm(paths.metaPath, { force: true });
      broadcastGlbUpdated();
      res.json({ ok: true });
    } catch (err) {
      console.error('Failed to delete server GLB:', err);
      res.status(500).json({ error: 'Failed to remove 3D model from server' });
    }
  });

  app.get('/api/image-proxy', async (req, res) => {
    const origin = req.headers.origin;
    if (origin && !isOriginAllowed(origin)) {
      res.status(403).end('Origin not allowed');
      return;
    }
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    } else if (allowedOrigins.size === 0) {
      res.setHeader('Access-Control-Allow-Origin', '*');
    }
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'; style-src 'unsafe-inline'");

    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    const target = await validatePublicMediaTarget(rawUrl);
    if (!target) {
      res.status(400).end('Invalid image URL');
      return;
    }

    const MAX_BYTES = 20 * 1024 * 1024;
    const reqHeaders = {
      Accept:
        'image/gif,image/webp,image/apng,image/avif,image/png,image/jpeg,image/svg+xml,image/*;q=0.8,*/*;q=0.5',
      'User-Agent': 'Mozilla/5.0 (compatible; ArkanArenaMedia/1.0)',
    };

    const tryFetchImage = async (
      urlTarget: URL,
    ): Promise<
      { buf: Buffer; mime: string } | { errorStatus: number; errorMessage: string; isHtml?: boolean }
    > => {
      const result = await fetchValidatedUpstream(urlTarget, reqHeaders, 12000);
      if ('errorStatus' in result) {
        return result;
      }
      const upstream = result.response;
      if (!upstream.ok) {
        await upstream.body?.cancel().catch(() => {});
        return { errorStatus: 502, errorMessage: 'Failed to fetch upstream image' };
      }

      const declaredType = (upstream.headers.get('content-type') || '')
        .split(';')[0]
        .trim()
        .toLowerCase();
      const canonicalDeclared = canonicalizeDeclaredImageMime(declaredType);
      const isSniffable =
        !declaredType ||
        declaredType === 'application/octet-stream' ||
        declaredType === 'binary/octet-stream' ||
        declaredType === 'text/plain' ||
        declaredType === 'text/xml' ||
        declaredType === 'application/xml';

      if (!canonicalDeclared && !isSniffable) {
        await upstream.body?.cancel().catch(() => {});
        return {
          errorStatus: 415,
          errorMessage: 'Unsupported image content type',
          isHtml: declaredType === 'text/html',
        };
      }

      const contentLen = Number(upstream.headers.get('content-length') || '0');
      if (contentLen > MAX_BYTES) {
        await upstream.body?.cancel().catch(() => {});
        return { errorStatus: 413, errorMessage: 'Image too large' };
      }

      const buf = await readResponseBytesBounded(upstream, MAX_BYTES);
      if (!buf || buf.byteLength === 0) {
        return { errorStatus: 413, errorMessage: 'Invalid image payload size' };
      }

      const sniffed = detectImageMimeFromBuffer(buf);
      if (sniffed) {
        return { buf, mime: sniffed };
      }
      // Reject HTML/script bodies even if upstream mislabeled them with an image Content-Type
      const headLower = buf.subarray(0, Math.min(buf.byteLength, 256)).toString('utf8').trimStart().toLowerCase();
      if (
        headLower.startsWith('<!doctype html') ||
        headLower.startsWith('<html') ||
        headLower.startsWith('<script')
      ) {
        return { errorStatus: 415, errorMessage: 'Upstream returned HTML instead of an image', isHtml: true };
      }
      if (canonicalDeclared) {
        return { buf, mime: canonicalDeclared };
      }
      return { errorStatus: 415, errorMessage: 'Payload is not a supported image format' };
    };

    try {
      let outcome = await tryFetchImage(target);

      // Google Drive /uc?export=download sometimes serves an HTML interstitial; fall back to validated thumbnail endpoint
      if (
        'errorStatus' in outcome &&
        outcome.isHtml &&
        target.hostname.toLowerCase() === 'drive.google.com' &&
        target.searchParams.get('id')
      ) {
        const fileId = target.searchParams.get('id') || '';
        const fallbackUrl = `https://drive.google.com/thumbnail?id=${encodeURIComponent(fileId)}&sz=w1600`;
        const fallbackTarget = await validatePublicMediaTarget(fallbackUrl);
        if (fallbackTarget) {
          outcome = await tryFetchImage(fallbackTarget);
        }
      }

      if ('errorStatus' in outcome) {
        res.status(outcome.errorStatus).end(outcome.errorMessage);
        return;
      }

      res.setHeader('Content-Type', outcome.mime);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.status(200).send(outcome.buf);
    } catch {
      res.status(504).end('Image fetch error');
    }
  });

  app.get('/api/audio-proxy', async (req, res) => {
    const origin = req.headers.origin;
    if (origin && !isOriginAllowed(origin)) {
      res.status(403).end('Origin not allowed');
      return;
    }
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    } else if (allowedOrigins.size === 0) {
      res.setHeader('Access-Control-Allow-Origin', '*');
    }
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");

    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    const target = await validatePublicMediaTarget(rawUrl);
    if (!target) {
      res.status(400).end('Invalid audio URL');
      return;
    }

    const MAX_AUDIO_BYTES = 16 * 1024 * 1024;
    const reqHeaders: Record<string, string> = {
      Accept: 'audio/mpeg,audio/ogg,audio/wav,audio/mp4,audio/aac,audio/flac,audio/webm,audio/*;q=0.9,*/*;q=0.5',
      'User-Agent': 'Mozilla/5.0 (compatible; ArkanArenaMedia/1.0)',
    };
    const rawRange = typeof req.headers.range === 'string' ? req.headers.range.trim() : '';
    if (/^bytes=\d+-\d*$/.test(rawRange)) {
      reqHeaders.Range = rawRange;
    }

    try {
      const result = await fetchValidatedUpstream(target, reqHeaders, 12000);
      if ('errorStatus' in result) {
        res.status(result.errorStatus).end(result.errorMessage);
        return;
      }

      const upstream = result.response;
      if (!upstream.ok && upstream.status !== 206) {
        await upstream.body?.cancel().catch(() => {});
        res.status(502).end('Failed to fetch upstream audio');
        return;
      }

      const declaredType = (upstream.headers.get('content-type') || '')
        .split(';')[0]
        .trim()
        .toLowerCase();
      const isAllowedDeclared =
        /^audio\/(mpeg|mp3|ogg|opus|wav|x-wav|wave|vnd\.wave|mp4|m4a|x-m4a|aac|aacp|flac|x-flac|webm|3gpp|basic)$/.test(
          declaredType,
        ) ||
        declaredType === 'application/ogg' ||
        declaredType === 'application/x-ogg' ||
        declaredType === 'video/mp4' ||
        declaredType === 'video/webm';
      const isGenericBinary =
        !declaredType ||
        declaredType === 'application/octet-stream' ||
        declaredType === 'binary/octet-stream';

      if (!isAllowedDeclared && !isGenericBinary) {
        await upstream.body?.cancel().catch(() => {});
        res.status(415).end('Unsupported audio content type');
        return;
      }

      const contentLen = Number(upstream.headers.get('content-length') || '0');
      if (contentLen > MAX_AUDIO_BYTES) {
        await upstream.body?.cancel().catch(() => {});
        res.status(413).end('Audio file too large');
        return;
      }

      const buf = Buffer.from(await upstream.arrayBuffer());
      if (buf.byteLength === 0 || buf.byteLength > MAX_AUDIO_BYTES) {
        res.status(413).end('Invalid audio payload size');
        return;
      }

      const resolvedType = isAllowedDeclared
        ? declaredType
        : detectAudioMimeFromBuffer(buf, result.finalUrl.pathname);
      if (!resolvedType) {
        res.status(415).end('Payload is not a supported audio format');
        return;
      }

      res.setHeader('Content-Type', resolvedType);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      const acceptRanges = upstream.headers.get('accept-ranges');
      if (acceptRanges) {
        res.setHeader('Accept-Ranges', acceptRanges);
      } else {
        res.setHeader('Accept-Ranges', 'bytes');
      }
      const contentRange = upstream.headers.get('content-range');
      if (upstream.status === 206 && contentRange) {
        res.setHeader('Content-Range', contentRange);
        res.status(206).send(buf);
        return;
      }
      res.status(200).send(buf);
    } catch {
      res.status(504).end('Audio fetch error');
    }
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 64 * 1024,
    perMessageDeflate: false,
    verifyClient: (info, done) => {
      if (!isOriginAllowed(info.origin)) {
        done(false, 403, 'Origin not allowed');
        return;
      }
      done(true);
    },
  });

  // Broadcast consolidated PvP snapshots at 30 Hz for active rooms (omitting each human's own seat)
  const snapshotInterval = setInterval(() => {
    const now = Date.now();
    for (const room of rooms.values()) {
      if (room.status !== 'playing' || room.liveStates.size === 0) continue;
      const allFighters = Array.from(room.liveStates.values());
      for (const seat of room.seats) {
        if (!seat.clientId) continue;
        const c = clients.get(seat.clientId);
        if (!c || c.ws.readyState !== WebSocket.OPEN) continue;
        const remoteFighters = allFighters.filter((f) => Number(f.seatIndex) !== seat.seatIndex);
        if (remoteFighters.length > 0) {
          c.ws.send(JSON.stringify({ type: 'pvp:snapshot', fighters: remoteFighters, serverTime: now }));
        }
      }
      if (room.spectators.size > 0) {
        const specPayload = JSON.stringify({ type: 'pvp:snapshot', fighters: allFighters, serverTime: now });
        for (const specId of room.spectators) {
          const c = clients.get(specId);
          if (c && c.ws.readyState === WebSocket.OPEN) {
            c.ws.send(specPayload);
          }
        }
      }
    }
  }, 33);

  // 25s heartbeat keeps WebSockets alive across Render/Railway/Cloud Run proxies and clears dead clients
  const heartbeatInterval = setInterval(() => {
    for (const client of clients.values()) {
      if (!client.isAlive) {
        client.ws.terminate();
        continue;
      }
      client.isAlive = false;
      if (client.ws.readyState === WebSocket.OPEN) {
        client.ws.ping();
      }
    }
  }, 25000);

  wss.on('connection', (ws, req) => {
    (req.socket as { setNoDelay?: (noDelay?: boolean) => void } | undefined)?.setNoDelay?.(true);
    const clientId = makeId('cli');
    const client: ClientConn = {
      clientId,
      ws,
      roomId: null,
      isSpectator: false,
      isAlive: true,
    };
    clients.set(clientId, client);

    ws.on('pong', () => {
      client.isAlive = true;
    });

    sendJson(ws, {
      type: 'welcome',
      clientId,
      rooms: Array.from(rooms.values())
        .filter((r) => r.status !== 'finished')
        .map(serializeRoomSummary),
      glbModels: getServerGlbList(),
      deletedGlbModels: getServerDeletedGlbList(),
    });

    ws.on('message', (rawBuf) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawBuf.toString());
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;

      switch (msg.type) {
        case 'rooms:get': {
          sendJson(ws, {
            type: 'rooms:list',
            rooms: Array.from(rooms.values())
              .filter((r) => r.status !== 'finished')
              .sort((a, b) => b.createdAt - a.createdAt)
              .map(serializeRoomSummary),
          });
          break;
        }

        case 'room:create': {
          leaveCurrentRoom(client);
          const mode: MatchModeId = VALID_MODES.includes(msg.mode as MatchModeId)
            ? (msg.mode as MatchModeId)
            : '1v1';
          const arena: ArenaId = VALID_ARENAS.includes(msg.arena as ArenaId)
            ? (msg.arena as ArenaId)
            : 'ring';
          const maxPlayers = getMaxPlayersForMode(mode);
          const profile = (msg.profile ?? {}) as Record<string, unknown>;
          const displayName = sanitizeStr(profile.displayName, 36, 'Challenger');
          const roomName = sanitizeStr(msg.roomName, 40, `${displayName}'s Arena`);

          const seats: SeatData[] = Array.from({ length: maxPlayers }, (_, idx) => ({
            seatIndex: idx,
            clientId: null,
            uid: '',
            displayName: '',
            countryCode: 'US',
            countryName: 'United States',
            flagImageUrl: '',
            entranceSongUrl: '',
            entranceSongTitle: '',
            team: getTeamForSeat(mode, idx),
            characterId: null,
            styleId: null,
            isAI: false,
          }));

          seats[0] = {
            seatIndex: 0,
            clientId: client.clientId,
            uid: sanitizeStr(profile.uid, 80, client.clientId),
            displayName,
            countryCode: sanitizeStr(profile.countryCode, 2, 'US').toUpperCase(),
            countryName: sanitizeStr(profile.countryName, 40, 'United States'),
            flagImageUrl: sanitizeHttpsUrl(profile.flagImageUrl),
            entranceSongUrl: sanitizeHttpsUrl(profile.entranceSongUrl),
            entranceSongTitle: sanitizeStr(profile.entranceSongTitle, 60, 'Arkan Arena Walkout'),
            team: getTeamForSeat(mode, 0),
            characterId: null,
            styleId: null,
            isAI: false,
          };

          const roomId = makeId('rm');
          const room: Room = {
            roomId,
            roomName,
            hostClientId: client.clientId,
            hostName: displayName,
            arena,
            mode,
            status: 'waiting',
            maxPlayers,
            countdownEndsAt: null,
            countdownTimer: null,
            seats,
            spectators: new Set(),
            liveStates: new Map(),
            createdAt: Date.now(),
          };
          rooms.set(roomId, room);
          client.roomId = roomId;
          client.isSpectator = false;

          sendJson(ws, { type: 'room:joined', seatIndex: 0, isSpectator: false, room: serializeRoomState(room) });
          broadcastRoomList();
          break;
        }

        case 'room:join': {
          const roomId = sanitizeStr(msg.roomId, 64);
          const room = rooms.get(roomId);
          if (!room) {
            sendJson(ws, { type: 'error', message: 'Room not found.' });
            return;
          }
          if (room.status !== 'waiting' && room.status !== 'countdown') {
            sendJson(ws, { type: 'error', message: 'Match already underway — join as Spectator instead!' });
            return;
          }
          const openSeat = room.seats.find((s) => s.clientId === null && !s.isAI);
          if (!openSeat) {
            sendJson(ws, { type: 'error', message: 'Room is full — you can watch as Spectator.' });
            return;
          }
          leaveCurrentRoom(client);
          const profile = (msg.profile ?? {}) as Record<string, unknown>;
          openSeat.clientId = client.clientId;
          openSeat.uid = sanitizeStr(profile.uid, 80, client.clientId);
          openSeat.displayName = sanitizeStr(profile.displayName, 36, 'Challenger');
          openSeat.countryCode = sanitizeStr(profile.countryCode, 2, 'US').toUpperCase();
          openSeat.countryName = sanitizeStr(profile.countryName, 40, 'United States');
          openSeat.flagImageUrl = sanitizeHttpsUrl(profile.flagImageUrl);
          openSeat.entranceSongUrl = sanitizeHttpsUrl(profile.entranceSongUrl);
          openSeat.entranceSongTitle = sanitizeStr(profile.entranceSongTitle, 60, 'Arkan Arena Walkout');
          openSeat.characterId = null;
          openSeat.styleId = null;
          openSeat.isAI = false;

          client.roomId = room.roomId;
          client.isSpectator = false;

          sendJson(ws, {
            type: 'room:joined',
            seatIndex: openSeat.seatIndex,
            isSpectator: false,
            room: serializeRoomState(room),
          });
          broadcastToRoom(room, { type: 'room:state', room: serializeRoomState(room) }, client.clientId);
          broadcastRoomList();
          break;
        }

        case 'room:spectate': {
          const roomId = sanitizeStr(msg.roomId, 64);
          const room = rooms.get(roomId);
          if (!room) {
            sendJson(ws, { type: 'error', message: 'Match room no longer exists.' });
            return;
          }
          leaveCurrentRoom(client);
          room.spectators.add(client.clientId);
          client.roomId = room.roomId;
          client.isSpectator = true;

          sendJson(ws, {
            type: 'room:joined',
            seatIndex: -1,
            isSpectator: true,
            room: serializeRoomState(room),
          });
          if (room.status === 'playing') {
            sendJson(ws, { type: 'match:start', room: serializeRoomState(room) });
          }
          broadcastToRoom(room, { type: 'room:state', room: serializeRoomState(room) }, client.clientId);
          broadcastRoomList();
          break;
        }

        case 'seat:select': {
          if (!client.roomId || client.isSpectator) return;
          const room = rooms.get(client.roomId);
          if (!room || (room.status !== 'waiting' && room.status !== 'countdown')) return;
          const seat = room.seats.find((s) => s.clientId === client.clientId);
          if (!seat) return;

          if (msg.characterId !== undefined) {
            const charId = msg.characterId as CharacterId | null;
            if (charId === null) {
              seat.characterId = null;
              cancelCountdown(room);
            } else if (VALID_CHARACTERS.includes(charId)) {
              const taken = room.seats.some(
                (s) => s.seatIndex !== seat.seatIndex && s.characterId === charId,
              );
              if (taken) {
                sendJson(ws, {
                  type: 'error',
                  message: 'Character already chosen by another fighter! Pick from the remaining characters.',
                });
                return;
              }
              seat.characterId = charId;
            }
          }

          if (msg.styleId !== undefined) {
            const styleVal = Number(msg.styleId);
            if ([1, 2, 3, 4].includes(styleVal)) {
              seat.styleId = styleVal as FightStyleId;
            }
          }

          checkAutoLaunch(room);
          broadcastToRoom(room, { type: 'room:state', room: serializeRoomState(room) });
          broadcastRoomList();
          break;
        }

        case 'room:fill_ai': {
          if (!client.roomId) return;
          const room = rooms.get(client.roomId);
          if (!room || room.hostClientId !== client.clientId || room.status !== 'waiting') return;

          const usedChars = new Set<CharacterId>(
            room.seats.map((s) => s.characterId).filter((c): c is CharacterId => c !== null),
          );
          const aiNames: Record<CharacterId, { name: string; cc: string; cn: string; style: FightStyleId }> = {
            asian: { name: 'Kenji (AI)', cc: 'JP', cn: 'Japan', style: 2 },
            african: { name: 'Kofi (AI)', cc: 'GH', cn: 'Ghana', style: 3 },
            western: { name: 'Viktor (AI)', cc: 'DE', cn: 'Germany', style: 4 },
            middle_eastern: { name: 'Tariq (AI)', cc: 'SA', cn: 'Saudi Arabia', style: 1 },
          };

          for (const seat of room.seats) {
            if (seat.clientId === null && !seat.isAI) {
              const nextChar = VALID_CHARACTERS.find((c) => !usedChars.has(c)) ?? 'asian';
              usedChars.add(nextChar);
              const meta = aiNames[nextChar];
              seat.isAI = true;
              seat.uid = `ai_${seat.seatIndex}`;
              seat.displayName = meta.name;
              seat.countryCode = meta.cc;
              seat.countryName = meta.cn;
              seat.characterId = nextChar;
              seat.styleId = meta.style;
            }
          }

          checkAutoLaunch(room);
          broadcastToRoom(room, { type: 'room:state', room: serializeRoomState(room) });
          broadcastRoomList();
          break;
        }

        case 'room:leave': {
          leaveCurrentRoom(client);
          break;
        }

        case 'pvp:state': {
          if (!client.roomId || client.isSpectator) return;
          const room = rooms.get(client.roomId);
          if (!room || room.status !== 'playing') return;
          const state = msg.state as Record<string, unknown> | undefined;
          if (!state || typeof state.seatIndex !== 'number') return;

          // Verify caller owns this seat or is host reporting AI seat
          const targetSeat = room.seats[state.seatIndex];
          if (!targetSeat) return;
          const isOwnSeat = targetSeat.clientId === client.clientId;
          const isHostForAI = targetSeat.isAI && room.hostClientId === client.clientId;
          if (!isOwnSeat && !isHostForAI) return;

          room.liveStates.set(state.seatIndex, state);
          if (msg.immediate === true) {
            broadcastToRoom(
              room,
              { type: 'pvp:snapshot', fighters: [state], serverTime: Date.now() },
              client.clientId,
            );
          }
          break;
        }

        case 'pvp:event': {
          if (!client.roomId || client.isSpectator) return;
          const room = rooms.get(client.roomId);
          if (!room || room.status !== 'playing') return;
          const event = msg.event as Record<string, unknown> | undefined;
          if (!event || typeof event.type !== 'string') return;
          broadcastToRoom(room, { type: 'pvp:event', event }, client.clientId);
          break;
        }

        case 'pvp:finish': {
          if (!client.roomId || client.isSpectator) return;
          const room = rooms.get(client.roomId);
          if (!room || room.status !== 'playing') return;
          const isSeatedFighter = room.seats.some((s) => s.clientId === client.clientId);
          if (!isSeatedFighter) return;
          room.status = 'finished';
          broadcastToRoom(room, {
            type: 'match:ended',
            winnerText: sanitizeStr(msg.winnerText, 80, 'Match Finished'),
            winnerReason: sanitizeStr(msg.winnerReason, 120, ''),
          });
          broadcastRoomList();
          break;
        }
      }
    });

    ws.on('close', () => {
      leaveCurrentRoom(client);
      clients.delete(clientId);
    });
  });

  // Serve built dist/ bundle when available to avoid 40+ unbundled dev requests triggering proxy 429 limits.
  // Set VITE_DEV_MIDDLEWARE=true to force unbundled Vite middleware in local dev.
  const wsOnly = process.env.WS_ONLY === 'true';
  const forceViteMiddleware = process.env.VITE_DEV_MIDDLEWARE === 'true';
  const distPath = path.resolve(__dirname, 'dist');
  const indexHtml = path.join(distPath, 'index.html');
  const hasDistBuild = !wsOnly && fs.existsSync(indexHtml);

  if (hasDistBuild && !forceViteMiddleware) {
    let cachedHtmlMtimeMs = -1;
    let cachedServedHtml = '';
    const getServedIndexHtml = (): string => {
      const stat = fs.statSync(indexHtml);
      if (cachedServedHtml && stat.mtimeMs === cachedHtmlMtimeMs) {
        return cachedServedHtml;
      }
      let html = fs.readFileSync(indexHtml, 'utf8');
      // Normalize relative build URLs to root-relative for Express SPA serving
      html = html
        .replace(/(href|src|content)="\.\/(assets\/|favicon|apple-touch-icon)/g, '$1="/$2')
        .replace(
          /<script(\s+type="module")\s+crossorigin(\s+src="\/assets\/[^"]+")/g,
          '<script$1$2',
        );
      // Inline the compiled stylesheet so styles cannot drop out to unstyled HTML on proxy 429s
      const assetsDir = path.resolve(distPath, 'assets');
      html = html.replace(
        /<link\s+rel="stylesheet"(?:\s+crossorigin)?\s+href="\/assets\/([^"]+\.css)"\s*\/?>/g,
        (fullMatch, cssFileName: string) => {
          const resolvedCss = path.resolve(assetsDir, cssFileName);
          if (!resolvedCss.startsWith(assetsDir + path.sep) || !fs.existsSync(resolvedCss)) {
            return fullMatch.replace(/\s+crossorigin/, '');
          }
          try {
            const cssContent = fs.readFileSync(resolvedCss, 'utf8');
            if (
              cssContent.length > 0 &&
              cssContent.length <= 512 * 1024 &&
              !/<\/style/i.test(cssContent) &&
              !/<\/head/i.test(cssContent)
            ) {
              return `<style>${cssContent}</style>`;
            }
          } catch {
            // Fall back to external stylesheet link
          }
          return fullMatch.replace(/\s+crossorigin/, '');
        },
      );
      cachedHtmlMtimeMs = stat.mtimeMs;
      cachedServedHtml = html;
      return cachedServedHtml;
    };

    app.use(
      '/assets',
      express.static(path.join(distPath, 'assets'), {
        maxAge: '7d',
        etag: true,
        setHeaders: (res, filePath) => {
          // Content-hashed JS/CSS bundles are safe to cache long-term
          if (/-[A-Za-z0-9_-]{8}\.(js|css|wasm)$/.test(path.basename(filePath))) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      }),
    );
    app.use('/assets', (_req, res) => {
      res.status(404).end('Asset not found');
    });
    app.use(express.static(distPath, { index: false, maxAge: '1h', etag: true }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path === '/ws') {
        next();
        return;
      }
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      try {
        res.send(getServedIndexHtml());
      } catch {
        res.sendFile(indexHtml);
      }
    });
  } else if (process.env.NODE_ENV !== 'production' && !wsOnly) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.get('/', (_req, res) => {
      res.json({
        ok: true,
        service: 'arkan-pvp-ws',
        wsPath: '/ws',
        healthPath: '/api/health',
      });
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Arkan Multiplayer Server running on http://0.0.0.0:${PORT} (ws: /ws)`);
  });

  const shutdown = () => {
    clearInterval(snapshotInterval);
    clearInterval(heartbeatInterval);
    for (const c of clients.values()) {
      c.ws.close(1001, 'Server restarting');
    }
    wss.close(() => {
      server.close(() => process.exit(0));
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection:', reason);
});

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
