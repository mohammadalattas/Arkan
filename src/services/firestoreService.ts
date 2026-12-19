import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { User } from 'firebase/auth';
import {
  ADMIN_EMAIL,
  auth,
  clearFirestoreReadQuotaExceeded,
  clearFirestoreWriteQuotaExceeded,
  db,
  handleFirestoreError,
  isFirestoreReadQuotaExceeded,
  isFirestoreWriteQuotaExceeded,
  isQuotaError,
  markFirestoreQuotaExceededFromError,
  OperationType,
  withTimeout,
} from '../firebase';
import {
  isSafeHttpsMediaUrl,
  normalizeFlexibleHttpsUrl,
  normalizePaymentAccountInput,
} from '../game/mediaUrl';
import {
  AccountModerationStatus,
  AD_DISPLAY_MS,
  AdminEmailEntry,
  AdminUserAccount,
  calculatePlatformFeeUsd,
  CharacterId,
  ContentReport,
  DEFAULT_PAYPAL_SETTINGS,
  getCountryOption,
  GlbSlotId,
  getPlayerFreezeRemainingLabel,
  isAdExpired,
  isPlayerAccountBlocked,
  isPlayerAccountFrozen,
  isPlayerAdminFrozen,
  isRecordedMatchExpired,
  PayPalCurrency,
  PayPalMode,
  PayPalSettings,
  PlayerProfile,
  REPLAY_RETENTION_MS,
  RecordedMatch,
  ReportReason,
  ReportTargetType,
  roundUsd,
  roundUsdCents,
  SponsoredAd,
  timestampToMillis,
} from '../game/types';

export function isSafeHttpsUrl(url: string): boolean {
  return isSafeHttpsMediaUrl(url);
}

export function sanitizeOptionalHttpsUrl(url: string): string {
  const normalized = normalizeFlexibleHttpsUrl(url || '');
  if (!normalized) return '';
  return isSafeHttpsMediaUrl(normalized) ? normalized : '';
}

export function sanitizePaymentAccountUrl(input: string): string {
  const normalized = normalizePaymentAccountInput(input || '');
  if (!normalized) return '';
  return isSafeHttpsMediaUrl(normalized) ? normalized : '';
}

function normalizeModerationStatus(val: unknown): PlayerProfile['flagStatus'] {
  return val === 'flagged' || val === 'removed' ? val : 'active';
}

function clampSafeInt(val: unknown, max: number): number {
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.min(max, Math.round(num));
}

function normalizeProfile(raw: Partial<PlayerProfile> & { uid: string }): PlayerProfile {
  const country = getCountryOption(typeof raw.countryCode === 'string' ? raw.countryCode : 'US');
  const rawPrice = Number(raw.adSlotPriceUsd);
  const adSlotPriceUsd = Number.isFinite(rawPrice)
    ? Math.min(100000, Math.max(1, roundUsd(rawPrice) || 50))
    : 50;
  const subDueRaw = roundUsd(Number(raw.subscriptionDueUsd ?? 0));
  const subscriptionDueUsd = Number.isFinite(subDueRaw)
    ? Math.min(1000000, Math.max(0, subDueRaw))
    : 0;
  const rawSubStatus = raw.subscriptionStatus;
  const subscriptionStatus: PlayerProfile['subscriptionStatus'] =
    subscriptionDueUsd <= 0
      ? 'clear'
      : rawSubStatus === 'due' || rawSubStatus === 'payment_sent' || rawSubStatus === 'frozen'
        ? rawSubStatus
        : 'due';

  const rawAccountStatus = raw.accountStatus;
  const accountStatus: AccountModerationStatus =
    rawAccountStatus === 'frozen' || rawAccountStatus === 'blocked' ? rawAccountStatus : 'active';
  const frozenUntil = accountStatus === 'frozen' ? (raw.frozenUntil ?? null) : null;
  const accountNote =
    typeof raw.accountNote === 'string' ? raw.accountNote.trim().slice(0, 160) : '';

  return {
    uid: raw.uid,
    displayName:
      (typeof raw.displayName === 'string' ? raw.displayName.trim().slice(0, 40) : '') ||
      'Arkan Fighter',
    countryCode: country.code,
    countryName: country.name,
    points: clampSafeInt(raw.points, 1000000),
    wins: clampSafeInt(raw.wins, 100000),
    losses: clampSafeInt(raw.losses, 100000),
    kos: clampSafeInt(raw.kos, 500000),
    limbsBroken: clampSafeInt(raw.limbsBroken, 500000),
    headshotsLanded: clampSafeInt(raw.headshotsLanded, 500000),
    adSlotPriceUsd,
    paymentLink: sanitizePaymentAccountUrl(typeof raw.paymentLink === 'string' ? raw.paymentLink : ''),
    flagImageUrl: sanitizeOptionalHttpsUrl(typeof raw.flagImageUrl === 'string' ? raw.flagImageUrl : ''),
    flagStatus: normalizeModerationStatus(raw.flagStatus),
    entranceSongUrl: sanitizeOptionalHttpsUrl(
      typeof raw.entranceSongUrl === 'string' ? raw.entranceSongUrl : '',
    ),
    entranceSongTitle:
      (typeof raw.entranceSongTitle === 'string' ? raw.entranceSongTitle.trim().slice(0, 60) : '') ||
      'Arkan Arena Walkout',
    songStatus: normalizeModerationStatus(raw.songStatus),
    subscriptionDueUsd,
    subscriptionDueAt: subscriptionDueUsd <= 0 ? null : (raw.subscriptionDueAt ?? null),
    subscriptionStatus,
    subscriptionPaymentNote:
      subscriptionDueUsd <= 0 || typeof raw.subscriptionPaymentNote !== 'string'
        ? ''
        : raw.subscriptionPaymentNote.slice(0, 120),
    accountStatus,
    frozenUntil,
    accountNote,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
  };
}

function normalizeAd(id: string, raw: Partial<SponsoredAd>): SponsoredAd {
  const priceUsd = roundUsd(Number(raw.priceUsd || 50)) || 50;
  return {
    id,
    sponsorId: raw.sponsorId || '',
    sponsorName: raw.sponsorName || 'Sponsor',
    targetPlayerId: raw.targetPlayerId || '',
    targetPlayerName: raw.targetPlayerName || 'Fighter',
    brandName: raw.brandName || 'Brand',
    tagline: raw.tagline || '',
    imageUrl: sanitizeOptionalHttpsUrl(typeof raw.imageUrl === 'string' ? raw.imageUrl : ''),
    linkUrl: sanitizeOptionalHttpsUrl(typeof raw.linkUrl === 'string' ? raw.linkUrl : ''),
    priceUsd,
    platformFeeUsd:
      typeof raw.platformFeeUsd === 'number' && Number.isFinite(raw.platformFeeUsd)
        ? roundUsd(raw.platformFeeUsd)
        : calculatePlatformFeeUsd(priceUsd),
    paymentNote: raw.paymentNote || '',
    status: raw.status || 'pending_player_approval',
    confirmedAt: raw.confirmedAt ?? null,
    expiresAt: raw.expiresAt ?? null,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
  };
}

const PROFILE_CACHE_PREFIX = 'arkan_profile_cache_v1_';
const ACTIVE_ADS_CACHE_KEY = 'arkan_active_ads_cache_v1';
const PRIV_SYNC_PREFIX = 'arkan_priv_synced_v1_';

export function getCachedPlayerProfile(uid: string): PlayerProfile | null {
  try {
    const raw = localStorage.getItem(`${PROFILE_CACHE_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PlayerProfile> & { uid?: string };
    if (!parsed || parsed.uid !== uid) return null;
    return normalizeProfile({ ...parsed, uid });
  } catch {
    return null;
  }
}

function saveCachedPlayerProfile(profile: PlayerProfile): void {
  try {
    localStorage.setItem(`${PROFILE_CACHE_PREFIX}${profile.uid}`, JSON.stringify(profile));
  } catch {
    // Ignore storage quota issues
  }
}

function buildFallbackProfileFromUser(user: User): PlayerProfile {
  const cached = getCachedPlayerProfile(user.uid);
  if (cached) return cached;
  const defaultName =
    (user.displayName || user.email?.split('@')[0] || 'Arkan Fighter').trim().slice(0, 40) ||
    'Arkan Fighter';
  return normalizeProfile({
    uid: user.uid,
    displayName: defaultName,
    countryCode: 'US',
    countryName: 'United States',
  });
}

function getCachedActiveAds(): SponsoredAd[] {
  try {
    const raw = localStorage.getItem(ACTIVE_ADS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SponsoredAd[];
    if (!Array.isArray(parsed)) return [];
    const nowMs = Date.now();
    return parsed.filter((ad) => ad && !isAdExpired(ad, nowMs));
  } catch {
    return [];
  }
}

function saveCachedActiveAds(ads: SponsoredAd[]): void {
  try {
    localStorage.setItem(ACTIVE_ADS_CACHE_KEY, JSON.stringify(ads));
  } catch {
    // Ignore storage quota issues
  }
}

const PLAYER_SCHEMA_KEYS = [
  'uid',
  'displayName',
  'countryCode',
  'countryName',
  'points',
  'wins',
  'losses',
  'kos',
  'limbsBroken',
  'headshotsLanded',
  'adSlotPriceUsd',
  'paymentLink',
  'flagImageUrl',
  'flagStatus',
  'entranceSongUrl',
  'entranceSongTitle',
  'songStatus',
  'subscriptionDueUsd',
  'subscriptionDueAt',
  'subscriptionStatus',
  'subscriptionPaymentNote',
  'accountStatus',
  'frozenUntil',
  'accountNote',
  'createdAt',
  'updatedAt',
] as const;

const PLAYER_SCHEMA_KEY_SET = new Set<string>(PLAYER_SCHEMA_KEYS);

function toFirestoreTimestamp(val: unknown): Timestamp | null {
  if (val instanceof Timestamp) return val;
  if (typeof val === 'object' && val !== null) {
    const obj = val as {
      seconds?: unknown;
      nanoseconds?: unknown;
      _seconds?: unknown;
      _nanoseconds?: unknown;
    };
    const sec =
      typeof obj.seconds === 'number'
        ? obj.seconds
        : typeof obj._seconds === 'number'
          ? obj._seconds
          : null;
    const nano =
      typeof obj.nanoseconds === 'number'
        ? obj.nanoseconds
        : typeof obj._nanoseconds === 'number'
          ? obj._nanoseconds
          : 0;
    if (sec !== null && Number.isFinite(sec) && Number.isFinite(nano)) {
      return new Timestamp(sec, nano);
    }
  }
  return null;
}

function isCleanPlayerFirestoreDoc(raw: Record<string, unknown>, uid: string): boolean {
  const keys = Object.keys(raw);
  for (const reqKey of PLAYER_SCHEMA_KEYS) {
    if (!(reqKey in raw)) return false;
  }
  for (const key of keys) {
    if (!PLAYER_SCHEMA_KEY_SET.has(key)) return false;
  }
  if (raw.uid !== uid) return false;
  if (typeof raw.displayName !== 'string' || raw.displayName.length < 1 || raw.displayName.length > 40) {
    return false;
  }
  if (typeof raw.countryCode !== 'string' || !/^[A-Z]{2}$/.test(raw.countryCode)) {
    return false;
  }
  if (typeof raw.countryName !== 'string' || raw.countryName.length < 2 || raw.countryName.length > 48) {
    return false;
  }
  const numBounds: Array<[string, number, number]> = [
    ['points', 0, 1000000],
    ['wins', 0, 100000],
    ['losses', 0, 100000],
    ['kos', 0, 500000],
    ['limbsBroken', 0, 500000],
    ['headshotsLanded', 0, 500000],
    ['adSlotPriceUsd', 1, 100000],
    ['subscriptionDueUsd', 0, 1000000],
  ];
  for (const [k, min, max] of numBounds) {
    const v = raw[k];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) return false;
  }
  for (const urlKey of ['paymentLink', 'flagImageUrl', 'entranceSongUrl']) {
    const u = raw[urlKey];
    if (typeof u !== 'string') return false;
    if (u !== '' && !isSafeHttpsUrl(u)) return false;
  }
  if (typeof raw.entranceSongTitle !== 'string' || raw.entranceSongTitle.length > 60) return false;
  if (raw.flagStatus !== 'active' && raw.flagStatus !== 'flagged' && raw.flagStatus !== 'removed') {
    return false;
  }
  if (raw.songStatus !== 'active' && raw.songStatus !== 'flagged' && raw.songStatus !== 'removed') {
    return false;
  }
  if (
    raw.subscriptionStatus !== 'clear' &&
    raw.subscriptionStatus !== 'due' &&
    raw.subscriptionStatus !== 'payment_sent' &&
    raw.subscriptionStatus !== 'frozen'
  ) {
    return false;
  }
  if (raw.subscriptionDueAt !== null && !(raw.subscriptionDueAt instanceof Timestamp)) return false;
  if (typeof raw.subscriptionPaymentNote !== 'string' || raw.subscriptionPaymentNote.length > 120) {
    return false;
  }
  if (
    raw.subscriptionDueUsd === 0 &&
    (raw.subscriptionStatus !== 'clear' ||
      raw.subscriptionDueAt !== null ||
      raw.subscriptionPaymentNote !== '')
  ) {
    return false;
  }
  if (typeof raw.subscriptionDueUsd === 'number' && raw.subscriptionDueUsd > 0 && raw.subscriptionStatus === 'clear') {
    return false;
  }
  if (
    raw.accountStatus !== 'active' &&
    raw.accountStatus !== 'frozen' &&
    raw.accountStatus !== 'blocked'
  ) {
    return false;
  }
  if (raw.frozenUntil !== null && !(raw.frozenUntil instanceof Timestamp)) return false;
  if (typeof raw.accountNote !== 'string' || raw.accountNote.length > 160) return false;
  if (!(raw.createdAt instanceof Timestamp) || !(raw.updatedAt instanceof Timestamp)) return false;
  return true;
}

function pickValidRawStat(val: unknown, max: number): number {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0 && val <= max ? val : 0;
}

interface AdminWriteOverrides {
  subscriptionDueUsd?: number;
  subscriptionDueAt?: Timestamp | null;
  subscriptionStatus?: PlayerProfile['subscriptionStatus'];
  subscriptionPaymentNote?: string;
  accountStatus?: AccountModerationStatus;
  frozenUntil?: Timestamp | null;
  accountNote?: string;
}

function buildSanitizedPlayerWriteDoc(
  raw: Record<string, unknown>,
  uid: string,
  overrides?: {
    displayName: string;
    countryCode: string;
    countryName: string;
    adSlotPriceUsd: number;
    paymentLink: string;
    flagImageUrl: string;
    entranceSongUrl: string;
    entranceSongTitle: string;
  },
  adminOverrides?: AdminWriteOverrides,
): PlayerProfile {
  const base = normalizeProfile({ ...(raw as Partial<PlayerProfile>), uid });
  const existingCreatedAt = toFirestoreTimestamp(raw.createdAt);
  const createdAt = existingCreatedAt ?? serverTimestamp();
  const subscriptionDueUsd =
    adminOverrides && typeof adminOverrides.subscriptionDueUsd === 'number'
      ? Math.min(1000000, Math.max(0, roundUsd(adminOverrides.subscriptionDueUsd)))
      : typeof raw.subscriptionDueUsd === 'number' &&
          Number.isFinite(raw.subscriptionDueUsd) &&
          raw.subscriptionDueUsd >= 0 &&
          raw.subscriptionDueUsd <= 1000000
        ? raw.subscriptionDueUsd
        : 0;
  const subscriptionDueAt =
    subscriptionDueUsd === 0
      ? null
      : adminOverrides && 'subscriptionDueAt' in adminOverrides
        ? (adminOverrides.subscriptionDueAt ?? null)
        : toFirestoreTimestamp(raw.subscriptionDueAt);
  const subscriptionStatus: PlayerProfile['subscriptionStatus'] =
    subscriptionDueUsd === 0
      ? 'clear'
      : adminOverrides?.subscriptionStatus ??
        (raw.subscriptionStatus === 'due' ||
        raw.subscriptionStatus === 'payment_sent' ||
        raw.subscriptionStatus === 'frozen'
          ? raw.subscriptionStatus
          : 'due');
  const subscriptionPaymentNote =
    subscriptionDueUsd === 0
      ? ''
      : adminOverrides && typeof adminOverrides.subscriptionPaymentNote === 'string'
        ? adminOverrides.subscriptionPaymentNote.slice(0, 120)
        : typeof raw.subscriptionPaymentNote === 'string' && raw.subscriptionPaymentNote.length <= 120
          ? raw.subscriptionPaymentNote
          : '';

  const rawAccStatus =
    adminOverrides?.accountStatus ??
    (raw.accountStatus === 'frozen' || raw.accountStatus === 'blocked'
      ? raw.accountStatus
      : 'active');
  const rawFrozenUntil =
    adminOverrides && 'frozenUntil' in adminOverrides
      ? (adminOverrides.frozenUntil ?? null)
      : toFirestoreTimestamp(raw.frozenUntil);
  const timedFreezeExpired =
    !adminOverrides?.accountStatus &&
    rawAccStatus === 'frozen' &&
    rawFrozenUntil !== null &&
    rawFrozenUntil.toMillis() <= Date.now() - 60_000;
  const accountStatus: AccountModerationStatus = timedFreezeExpired ? 'active' : rawAccStatus;
  const frozenUntil = accountStatus === 'frozen' ? rawFrozenUntil : null;
  const accountNote = timedFreezeExpired
    ? ''
    : adminOverrides && typeof adminOverrides.accountNote === 'string'
      ? adminOverrides.accountNote.trim().slice(0, 160)
      : typeof raw.accountNote === 'string'
        ? raw.accountNote.slice(0, 160)
        : '';

  return {
    uid,
    displayName: overrides ? overrides.displayName : base.displayName,
    countryCode: overrides ? overrides.countryCode : base.countryCode,
    countryName: overrides ? overrides.countryName : base.countryName,
    points: pickValidRawStat(raw.points, 1000000),
    wins: pickValidRawStat(raw.wins, 100000),
    losses: pickValidRawStat(raw.losses, 100000),
    kos: pickValidRawStat(raw.kos, 500000),
    limbsBroken: pickValidRawStat(raw.limbsBroken, 500000),
    headshotsLanded: pickValidRawStat(raw.headshotsLanded, 500000),
    adSlotPriceUsd: overrides ? overrides.adSlotPriceUsd : base.adSlotPriceUsd,
    paymentLink: overrides ? overrides.paymentLink : base.paymentLink,
    flagImageUrl: overrides ? overrides.flagImageUrl : base.flagImageUrl,
    flagStatus: base.flagStatus,
    entranceSongUrl: overrides ? overrides.entranceSongUrl : base.entranceSongUrl,
    entranceSongTitle: overrides ? overrides.entranceSongTitle : base.entranceSongTitle,
    songStatus: base.songStatus,
    subscriptionDueUsd,
    subscriptionDueAt,
    subscriptionStatus,
    subscriptionPaymentNote,
    accountStatus,
    frozenUntil,
    accountNote,
    createdAt,
    updatedAt: serverTimestamp(),
  };
}

function isPermissionError(err: unknown): boolean {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '').toLowerCase()
      : '';
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err ?? '').toLowerCase();
  return (
    code === 'permission-denied' ||
    code === 'unauthenticated' ||
    msg.includes('permission') ||
    msg.includes('insufficient') ||
    msg.includes('unauthenticated')
  );
}

export function formatFriendlyFirestoreError(
  err: unknown,
  fallback = 'Could not sync profile with database.',
): string {
  if (!err) return fallback;
  const rawMessage = err instanceof Error ? err.message : String(err);
  let extractedError = rawMessage;
  let emailVerified: boolean | null | undefined;
  try {
    const parsed = JSON.parse(rawMessage) as {
      error?: string;
      authInfo?: { emailVerified?: boolean | null };
    };
    if (parsed && typeof parsed.error === 'string') {
      extractedError = parsed.error;
      emailVerified = parsed.authInfo?.emailVerified;
    }
  } catch {
    // Plain error string
  }

  const lower = extractedError.toLowerCase();
  if (isQuotaError(extractedError)) {
    return 'Database daily free-tier limit reached (resets midnight Pacific). Using cached profile for now.';
  }
  if (emailVerified === false) {
    return 'Your Google account email is not marked as verified. Verify it in Google Account settings or sign in with a verified Google account.';
  }
  if (lower.includes('timed out') || lower.includes('timeout') || lower.includes('deadline')) {
    return 'The database took too long to respond. Check your connection and tap Retry Cloud Load.';
  }
  if (lower.includes('offline') || lower.includes('unavailable') || lower.includes('network')) {
    return 'Could not reach the database right now (network/offline). Tap Retry Cloud Load in a moment.';
  }
  if (lower.includes('permission') || lower.includes('insufficient')) {
    return `Database permission check failed (${extractedError}). Tap Retry Cloud Load, or ask an Admin to check your account status.`;
  }
  return extractedError || fallback;
}

export async function ensurePlayerProfile(user: User): Promise<PlayerProfile> {
  const publicRef = doc(db, 'players', user.uid);
  const privateRef = doc(db, 'playersPrivate', user.uid);

  if (!user.emailVerified) {
    await withTimeout(user.reload(), 5000, 'Account reload').catch(() => {});
  }
  const verified = Boolean(
    auth.currentUser?.uid === user.uid ? auth.currentUser.emailVerified : user.emailVerified,
  );
  const currentEmail = (user.email || 'user@arkan.local').trim().slice(0, 160);
  const currentPhotoUrl = sanitizeOptionalHttpsUrl(user.photoURL || '');

  const syncPrivateDoc = async () => {
    if (!verified || isFirestoreWriteQuotaExceeded()) return;
    const privKey = `${PRIV_SYNC_PREFIX}${user.uid}`;
    const privSignature = `${currentEmail}|${currentPhotoUrl}`;
    let lastPrivSignature = '';
    try {
      lastPrivSignature = localStorage.getItem(privKey) || '';
    } catch {
      lastPrivSignature = '';
    }
    if (lastPrivSignature === privSignature) return;

    const privSnap = await withTimeout(getDocFromServer(privateRef), 7000, 'Private profile read')
      .catch(() => withTimeout(getDoc(privateRef), 5000, 'Private profile cache read'))
      .catch((err) => {
        if (isQuotaError(err)) markFirestoreQuotaExceededFromError(err);
        return null;
      });
    if (!privSnap) return;

    const existingPriv = privSnap.exists()
      ? (privSnap.data() as Record<string, unknown>)
      : null;
    const existingCreatedAt = existingPriv ? toFirestoreTimestamp(existingPriv.createdAt) : null;
    const needsPrivWrite =
      !existingPriv ||
      existingPriv.email !== currentEmail ||
      existingPriv.photoURL !== currentPhotoUrl ||
      !existingCreatedAt;

    if (needsPrivWrite && !isFirestoreWriteQuotaExceeded()) {
      await withTimeout(
        setDoc(privateRef, {
          uid: user.uid,
          email: currentEmail,
          photoURL: currentPhotoUrl,
          createdAt: existingCreatedAt ?? serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
        9000,
        'Private profile write',
      )
        .then(() => {
          clearFirestoreWriteQuotaExceeded();
          try {
            localStorage.setItem(privKey, privSignature);
          } catch {
            // Ignore storage issues
          }
        })
        .catch((err) => {
          if (isQuotaError(err)) markFirestoreQuotaExceededFromError(err);
        });
    } else {
      try {
        localStorage.setItem(privKey, privSignature);
      } catch {
        // Ignore storage issues
      }
    }
  };

  try {
    const snap = await withTimeout(getDocFromServer(publicRef), 8000, 'Profile load').catch(
      async (readErr) => {
        if (isQuotaError(readErr)) throw readErr;
        if (isPermissionError(readErr)) {
          await withTimeout(user.reload(), 5000, 'Account reload').catch(() => {});
          await withTimeout(user.getIdToken(true), 6000, 'Token refresh').catch(() => {});
          const retryRead = await withTimeout(
            getDocFromServer(publicRef),
            8000,
            'Profile reload',
          ).catch(() => null);
          if (retryRead) return retryRead;
        }
        return await withTimeout(getDoc(publicRef), 6000, 'Profile cache load');
      },
    );
    clearFirestoreReadQuotaExceeded();

    if (snap.exists()) {
      const rawData = snap.data() as Record<string, unknown>;
      const profile = normalizeProfile({ ...(rawData as Partial<PlayerProfile>), uid: user.uid });

      // Auto-clear expired timed admin freeze locally & in Firestore (5s clock-skew buffer)
      const freezeUntilMs = timestampToMillis(profile.frozenUntil);
      const freezeExpired =
        profile.accountStatus === 'frozen' &&
        freezeUntilMs !== null &&
        freezeUntilMs <= Date.now() - 5000;
      if (freezeExpired) {
        profile.accountStatus = 'active';
        profile.frozenUntil = null;
        profile.accountNote = '';
      }

      // Only write back on profile load when freezing an overdue unpaid subscription (> $0)
      const dueMs = timestampToMillis(profile.subscriptionDueAt);
      const shouldFreezeUnpaid =
        profile.subscriptionStatus === 'due' &&
        profile.subscriptionDueUsd > 0 &&
        dueMs !== null &&
        dueMs < Date.now();
      if (shouldFreezeUnpaid) {
        profile.subscriptionStatus = 'frozen';
      }

      // Save cache and return profile immediately so sign-in NEVER stalls on background writes
      saveCachedPlayerProfile(profile);

      // Run schema migration, freeze updates, and private PII sync asynchronously in background
      void (async () => {
        if (
          !isCleanPlayerFirestoreDoc(rawData, user.uid) &&
          verified &&
          !isPlayerAccountFrozen(profile) &&
          !isFirestoreWriteQuotaExceeded()
        ) {
          const sanitized = buildSanitizedPlayerWriteDoc(rawData, user.uid);
          try {
            await withTimeout(setDoc(publicRef, sanitized), 9000, 'Profile migration');
            clearFirestoreWriteQuotaExceeded();
          } catch (migrateErr) {
            if (isPermissionError(migrateErr)) {
              await withTimeout(user.getIdToken(true), 6000, 'Token refresh').catch(() => {});
              await withTimeout(setDoc(publicRef, sanitized), 9000, 'Profile migration retry')
                .then(() => clearFirestoreWriteQuotaExceeded())
                .catch((err) => {
                  console.warn('Background profile migration skipped:', err);
                });
            } else if (isQuotaError(migrateErr)) {
              markFirestoreQuotaExceededFromError(migrateErr);
            } else {
              console.warn('Background profile migration skipped:', migrateErr);
            }
          }
        } else if (freezeExpired && verified && !isFirestoreWriteQuotaExceeded()) {
          await withTimeout(
            updateDoc(publicRef, {
              accountStatus: 'active',
              frozenUntil: null,
              accountNote: '',
              updatedAt: serverTimestamp(),
            }),
            9000,
            'Freeze expiry update',
          ).catch(() => {});
        }

        if (shouldFreezeUnpaid && verified && !isFirestoreWriteQuotaExceeded()) {
          await withTimeout(
            updateDoc(publicRef, {
              subscriptionStatus: 'frozen',
              updatedAt: serverTimestamp(),
            }),
            9000,
            'Unpaid freeze update',
          )
            .then(() => clearFirestoreWriteQuotaExceeded())
            .catch((err) => {
              if (isQuotaError(err)) markFirestoreQuotaExceededFromError(err);
            });
        }

        await syncPrivateDoc().catch(() => {});
      })();

      return profile;
    }

    if (!verified) {
      return buildFallbackProfileFromUser(user);
    }

    const defaultName =
      (user.displayName || user.email?.split('@')[0] || 'Arkan Fighter').trim().slice(0, 40) ||
      'Arkan Fighter';
    const newProfile: PlayerProfile = {
      uid: user.uid,
      displayName: defaultName,
      countryCode: 'US',
      countryName: 'United States',
      points: 0,
      wins: 0,
      losses: 0,
      kos: 0,
      limbsBroken: 0,
      headshotsLanded: 0,
      adSlotPriceUsd: 50,
      paymentLink: '',
      flagImageUrl: '',
      flagStatus: 'active',
      entranceSongUrl: '',
      entranceSongTitle: 'Arkan Arena Walkout',
      songStatus: 'active',
      subscriptionDueUsd: 0,
      subscriptionDueAt: null,
      subscriptionStatus: 'clear',
      subscriptionPaymentNote: '',
      accountStatus: 'active',
      frozenUntil: null,
      accountNote: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await withTimeout(setDoc(publicRef, newProfile), 10000, 'Profile creation');
    } catch (createErr) {
      if (isPermissionError(createErr)) {
        // Brief pause + token refresh handles auth/Firestore token propagation lag right after login
        await new Promise((r) => setTimeout(r, 400));
        await withTimeout(user.reload(), 5000, 'Account reload').catch(() => {});
        await withTimeout(user.getIdToken(true), 6000, 'Token refresh').catch(() => {});
        const retrySnap = await withTimeout(
          getDocFromServer(publicRef),
          7000,
          'Profile retry read',
        ).catch(() => null);
        if (retrySnap?.exists()) {
          const existing = normalizeProfile({
            ...(retrySnap.data() as Partial<PlayerProfile>),
            uid: user.uid,
          });
          saveCachedPlayerProfile(existing);
          void syncPrivateDoc().catch(() => {});
          return existing;
        }
        await withTimeout(setDoc(publicRef, newProfile), 10000, 'Profile creation retry');
      } else {
        throw createErr;
      }
    }

    clearFirestoreWriteQuotaExceeded();
    const privSignature = `${currentEmail}|${currentPhotoUrl}`;
    void withTimeout(
      setDoc(privateRef, {
        uid: user.uid,
        email: currentEmail,
        photoURL: currentPhotoUrl,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
      9000,
      'Private profile write',
    )
      .then(() => {
        try {
          localStorage.setItem(`${PRIV_SYNC_PREFIX}${user.uid}`, privSignature);
        } catch {
          // Ignore storage issues
        }
      })
      .catch((err) => {
        if (isQuotaError(err)) markFirestoreQuotaExceededFromError(err);
      });

    const normalized = normalizeProfile({ ...newProfile, createdAt: undefined, updatedAt: undefined });
    saveCachedPlayerProfile(normalized);
    return normalized;
  } catch (err) {
    if (isQuotaError(err)) {
      markFirestoreQuotaExceededFromError(err);
      return buildFallbackProfileFromUser(user);
    }
    handleFirestoreError(err, OperationType.WRITE, `players/${user.uid}`);
  }
}

export async function ensurePlayerProfileSafe(user: User): Promise<{
  profile: PlayerProfile;
  syncError: string | null;
}> {
  try {
    const profile = await ensurePlayerProfile(user);
    return { profile, syncError: null };
  } catch (err) {
    return {
      profile: buildFallbackProfileFromUser(user),
      syncError: formatFriendlyFirestoreError(err, 'Could not load cloud profile. You can retry sync below.'),
    };
  }
}

export async function updatePlayerProfile(
  uid: string,
  updates: {
    displayName: string;
    countryCode: string;
    adSlotPriceUsd: number;
    paymentLink: string;
    flagImageUrl: string;
    entranceSongUrl: string;
    entranceSongTitle: string;
  },
): Promise<PlayerProfile> {
  let currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in with Google before saving your fighter profile.');
  }
  if (currentUser.uid !== uid) {
    throw new Error('Signed-in account mismatch. Please refresh and sign in again.');
  }
  if (!currentUser.emailVerified) {
    await withTimeout(currentUser.reload(), 5000, 'Account reload').catch(() => {});
    currentUser = auth.currentUser;
    if (currentUser?.emailVerified) {
      await withTimeout(currentUser.getIdToken(true), 6000, 'Token refresh').catch(() => {});
    }
  }
  if (!currentUser || !currentUser.emailVerified) {
    throw new Error(
      `Your Google account email (${currentUser?.email || 'current account'}) is not verified yet. Verify your email in Google Account settings or sign in with a verified Google account.`,
    );
  }

  const ref = doc(db, 'players', uid);
  const country = getCountryOption(updates.countryCode);
  const safePaymentLink = sanitizePaymentAccountUrl(updates.paymentLink);
  const safeFlag = sanitizeOptionalHttpsUrl(updates.flagImageUrl);
  const safeSong = sanitizeOptionalHttpsUrl(updates.entranceSongUrl);
  const rawPrice = Number(updates.adSlotPriceUsd);
  const safePrice = Number.isFinite(rawPrice)
    ? Math.min(100000, Math.max(1, roundUsd(rawPrice) || 50))
    : 50;
  const safeName = updates.displayName.trim().slice(0, 40) || 'Arkan Fighter';
  const safeTitle = updates.entranceSongTitle.trim().slice(0, 60) || 'Arkan Arena Walkout';

  const buildLocalUpdated = (baseProfile?: PlayerProfile): PlayerProfile => {
    const base = baseProfile ?? getCachedPlayerProfile(uid) ?? normalizeProfile({ uid });
    const next = normalizeProfile({
      ...base,
      uid,
      displayName: safeName,
      countryCode: country.code,
      countryName: country.name,
      adSlotPriceUsd: safePrice,
      paymentLink: safePaymentLink,
      flagImageUrl: safeFlag,
      entranceSongUrl: safeSong,
      entranceSongTitle: safeTitle,
      updatedAt: Date.now(),
    });
    saveCachedPlayerProfile(next);
    return next;
  };

  const fetchAuthoritativePlayerSnap = async () => {
    try {
      return await withTimeout(getDocFromServer(ref), 8000, 'Profile load');
    } catch (readErr) {
      if (isPermissionError(readErr)) {
        await withTimeout(currentUser!.getIdToken(true), 6000, 'Token refresh').catch(() => {});
        return await withTimeout(getDocFromServer(ref), 8000, 'Profile reload');
      }
      if (isQuotaError(readErr)) {
        throw readErr;
      }
      return await withTimeout(getDoc(ref), 6000, 'Profile cache load');
    }
  };

  let stage = 'auth_check';
  let lastRawForDiag: Record<string, unknown> | undefined;
  let lastDocExists: boolean | null = null;
  let lastIsAdmin = false;

  const buildDiagnosticSummary = (): string => {
    const keys = lastRawForDiag ? Object.keys(lastRawForDiag) : [];
    const missingKeys = lastRawForDiag
      ? PLAYER_SCHEMA_KEYS.filter((k) => !(k in lastRawForDiag!))
      : [];
    const extraKeys = lastRawForDiag
      ? keys.filter((k) => !PLAYER_SCHEMA_KEY_SET.has(k))
      : [];
    const createdAtKind = !lastRawForDiag
      ? 'none'
      : lastRawForDiag.createdAt instanceof Timestamp
        ? 'timestamp'
        : typeof lastRawForDiag.createdAt;
    const subDue = lastRawForDiag ? String(lastRawForDiag.subscriptionDueUsd ?? 'missing') : 'n/a';
    const subStatus = lastRawForDiag ? String(lastRawForDiag.subscriptionStatus ?? 'missing') : 'n/a';
    const accStatus = lastRawForDiag ? String(lastRawForDiag.accountStatus ?? 'missing') : 'n/a';
    const flagStatus = lastRawForDiag ? String(lastRawForDiag.flagStatus ?? 'missing') : 'n/a';
    const songStatus = lastRawForDiag ? String(lastRawForDiag.songStatus ?? 'missing') : 'n/a';
    const payOk = safePaymentLink === '' || (/^https:\/\//.test(safePaymentLink) && safePaymentLink.length >= 8 && safePaymentLink.length <= 500);
    const flagOk = safeFlag === '' || (/^https:\/\//.test(safeFlag) && safeFlag.length >= 8 && safeFlag.length <= 500);
    const songOk = safeSong === '' || (/^https:\/\//.test(safeSong) && safeSong.length >= 8 && safeSong.length <= 500);
    const ccOk = /^[A-Z]{2}$/.test(country.code) && country.name.length >= 2 && country.name.length <= 48;
    const parts = [
      `stage=${stage}`,
      `docExists=${lastDocExists === null ? 'unknown' : String(lastDocExists)}`,
      `admin=${lastIsAdmin ? 'yes' : 'no'}`,
      `emailVerified=${String(Boolean(currentUser?.emailVerified))}`,
      `price=${safePrice}`,
      `payLen=${safePaymentLink.length}(${payOk ? 'ok' : 'bad'})`,
      `flagLen=${safeFlag.length}(${flagOk ? 'ok' : 'bad'})`,
      `songLen=${safeSong.length}(${songOk ? 'ok' : 'bad'})`,
      `cc=${country.code}(${ccOk ? 'ok' : 'bad'})`,
      `nameLen=${safeName.length}`,
      `titleLen=${safeTitle.length}`,
    ];
    if (lastRawForDiag) {
      parts.push(
        `createdAt=${createdAtKind}`,
        `acc=${accStatus}`,
        `sub=${subStatus}(${subDue})`,
        `flagSt=${flagStatus}`,
        `songSt=${songStatus}`,
      );
      if (missingKeys.length > 0) parts.push(`missing=[${missingKeys.join(',')}]`);
      if (extraKeys.length > 0) parts.push(`extra=[${extraKeys.join(',')}]`);
    }
    return parts.join(' ');
  };

  try {
    stage = 'read';
    lastIsAdmin = currentUser.email?.trim().toLowerCase() === ADMIN_EMAIL.toLowerCase();
    let existingSnap;
    try {
      existingSnap = await fetchAuthoritativePlayerSnap();
      clearFirestoreReadQuotaExceeded();
    } catch (err) {
      if (isQuotaError(err)) {
        markFirestoreQuotaExceededFromError(err);
      }
      throw err;
    }

    lastDocExists = existingSnap.exists();
    if (existingSnap.exists()) {
      lastRawForDiag = existingSnap.data() as Record<string, unknown>;
    }

    const createNewProfileDoc = async (): Promise<PlayerProfile> => {
      stage = 'create';
      const createdProfile: PlayerProfile = {
        uid,
        displayName: safeName,
        countryCode: country.code,
        countryName: country.name,
        points: 0,
        wins: 0,
        losses: 0,
        kos: 0,
        limbsBroken: 0,
        headshotsLanded: 0,
        adSlotPriceUsd: safePrice,
        paymentLink: safePaymentLink,
        flagImageUrl: safeFlag,
        flagStatus: 'active',
        entranceSongUrl: safeSong,
        entranceSongTitle: safeTitle,
        songStatus: 'active',
        subscriptionDueUsd: 0,
        subscriptionDueAt: null,
        subscriptionStatus: 'clear',
        subscriptionPaymentNote: '',
        accountStatus: 'active',
        frozenUntil: null,
        accountNote: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await withTimeout(setDoc(ref, createdProfile), 10000, 'Profile save');
      clearFirestoreWriteQuotaExceeded();
      const normalized = normalizeProfile({
        ...createdProfile,
        createdAt: undefined,
        updatedAt: Date.now(),
      });
      saveCachedPlayerProfile(normalized);
      return normalized;
    };

    const profileOverrides = {
      displayName: safeName,
      countryCode: country.code,
      countryName: country.name,
      adSlotPriceUsd: safePrice,
      paymentLink: safePaymentLink,
      flagImageUrl: safeFlag,
      entranceSongUrl: safeSong,
      entranceSongTitle: safeTitle,
    };

    const formatFrozenErrorMessage = (p: PlayerProfile): string => {
      if (isPlayerAccountBlocked(p)) {
        return `Your account has been blocked by an Admin${p.accountNote ? ` (${p.accountNote})` : ''}. Profile edits are disabled.`;
      }
      if (isPlayerAdminFrozen(p)) {
        const rem = getPlayerFreezeRemainingLabel(p);
        return `Your account is temporarily frozen by an Admin${rem ? ` (${rem})` : ''}${p.accountNote ? ` — ${p.accountNote}` : ''}.`;
      }
      return `Your account is frozen pending your 20% monthly subscription balance ($${p.subscriptionDueUsd.toFixed(2)}). Settle it in Sponsor Ads Control before saving profile edits.`;
    };

    const writeWithServerMigration = async (fallbackRaw?: Record<string, unknown>) => {
      stage = 'migrate_read';
      let latestRaw = fallbackRaw;
      try {
        const freshSnap = await withTimeout(getDocFromServer(ref), 8000, 'Profile refresh');
        lastDocExists = freshSnap.exists();
        if (!freshSnap.exists()) {
          await createNewProfileDoc();
          return;
        }
        latestRaw = freshSnap.data() as Record<string, unknown>;
        lastRawForDiag = latestRaw;
      } catch (readErr) {
        if (isPermissionError(readErr)) {
          await withTimeout(currentUser!.getIdToken(true), 6000, 'Token refresh').catch(() => {});
          const retriedSnap = await withTimeout(
            getDocFromServer(ref),
            8000,
            'Profile refresh retry',
          ).catch(() => null);
          if (retriedSnap) {
            lastDocExists = retriedSnap.exists();
            if (!retriedSnap.exists()) {
              await createNewProfileDoc();
              return;
            }
            latestRaw = retriedSnap.data() as Record<string, unknown>;
            lastRawForDiag = latestRaw;
          }
        }
      }
      if (!latestRaw) {
        await createNewProfileDoc();
        return;
      }
      lastRawForDiag = latestRaw;
      stage = 'migrate_set';
      const migratedDoc = buildSanitizedPlayerWriteDoc(latestRaw, uid, profileOverrides);
      try {
        await withTimeout(setDoc(ref, migratedDoc), 10000, 'Profile save');
      } catch (migErr) {
        if (isPermissionError(migErr)) {
          stage = 'migrate_retry';
          const fallbackAccountStatus: AccountModerationStatus =
            latestRaw.accountStatus === 'frozen' || latestRaw.accountStatus === 'blocked'
              ? latestRaw.accountStatus
              : 'active';
          const safeDoc = buildSanitizedPlayerWriteDoc(latestRaw, uid, profileOverrides, {
            accountStatus: fallbackAccountStatus,
            frozenUntil:
              fallbackAccountStatus === 'frozen'
                ? toFirestoreTimestamp(latestRaw.frozenUntil)
                : null,
            accountNote:
              typeof latestRaw.accountNote === 'string'
                ? latestRaw.accountNote.slice(0, 160)
                : '',
          });
          await withTimeout(setDoc(ref, safeDoc), 10000, 'Profile save retry');
        } else {
          throw migErr;
        }
      }
    };

    if (!existingSnap.exists()) {
      try {
        return await createNewProfileDoc();
      } catch (createErr) {
        if (isPermissionError(createErr)) {
          await withTimeout(currentUser.getIdToken(true), 6000, 'Token refresh').catch(() => {});
          const serverRetrySnap = await withTimeout(
            getDocFromServer(ref),
            8000,
            'Profile retry read',
          ).catch(() => null);
          if (serverRetrySnap?.exists()) {
            const serverRaw = serverRetrySnap.data() as Record<string, unknown>;
            lastDocExists = true;
            lastRawForDiag = serverRaw;
            const serverCur = normalizeProfile({ ...(serverRaw as Partial<PlayerProfile>), uid });
            if (isPlayerAccountFrozen(serverCur)) {
              throw new Error(formatFrozenErrorMessage(serverCur));
            }
            await writeWithServerMigration(serverRaw);
            clearFirestoreWriteQuotaExceeded();
            return buildLocalUpdated(serverCur);
          }
          return await createNewProfileDoc();
        }
        throw createErr;
      }
    }

    const raw = existingSnap.data() as Record<string, unknown>;
    lastRawForDiag = raw;
    const curProfile = normalizeProfile({ ...(raw as Partial<PlayerProfile>), uid });
    if (isPlayerAccountFrozen(curProfile)) {
      throw new Error(formatFrozenErrorMessage(curProfile));
    }

    const hasExpiredFreeze =
      curProfile.accountStatus === 'frozen' && !isPlayerAdminFrozen(curProfile);

    if (hasExpiredFreeze) {
      await writeWithServerMigration(raw);
    } else {
      stage = 'update';
      try {
        await withTimeout(
          updateDoc(ref, {
            ...profileOverrides,
            updatedAt: serverTimestamp(),
          }),
          10000,
          'Profile save',
        );
      } catch (updateErr) {
        if (isPermissionError(updateErr)) {
          await withTimeout(currentUser.getIdToken(true), 6000, 'Token refresh').catch(() => {});
          await writeWithServerMigration(raw);
        } else {
          throw updateErr;
        }
      }
    }

    clearFirestoreWriteQuotaExceeded();
    return buildLocalUpdated(curProfile);
  } catch (err) {
    if (isQuotaError(err)) {
      markFirestoreQuotaExceededFromError(err);
    }
    const diag = buildDiagnosticSummary();
    console.error('Profile save diagnostic:', diag);
    if (isPermissionError(err)) {
      const msg = err instanceof Error ? err.message : String(err);
      handleFirestoreError(
        new Error(`${msg} [${diag}]`),
        OperationType.UPDATE,
        `players/${uid}`,
      );
    }
    handleFirestoreError(err, OperationType.UPDATE, `players/${uid}`);
  }
}

export async function recordPlayerMatchStats(
  uid: string,
  delta: {
    won: boolean;
    kos: number;
    limbsBroken: number;
    headshotsLanded: number;
    isPvp: boolean;
  },
): Promise<PlayerProfile | null> {
  if (isFirestoreWriteQuotaExceeded() || isFirestoreReadQuotaExceeded()) {
    return getCachedPlayerProfile(uid);
  }
  const currentUser = auth.currentUser;
  if (!currentUser || currentUser.uid !== uid || !currentUser.emailVerified) {
    return getCachedPlayerProfile(uid);
  }

  const ref = doc(db, 'players', uid);
  try {
    const snap = await getDocFromServer(ref).catch(() => getDoc(ref));
    clearFirestoreReadQuotaExceeded();
    if (!snap.exists()) return null;

    const rawData = snap.data() as Record<string, unknown>;
    const cur = normalizeProfile({ ...(rawData as Partial<PlayerProfile>), uid });
    if (isPlayerAccountFrozen(cur)) return cur;

    const computeUpdatedStats = (base: PlayerProfile) => {
      const addWins = delta.won ? 1 : 0;
      const addLosses = delta.won ? 0 : 1;
      const addKos = Math.min(5, Math.max(0, Math.round(delta.kos)));
      const addLimbs = Math.min(5, Math.max(0, Math.round(delta.limbsBroken)));
      const addHeadshots = Math.min(20, Math.max(0, Math.round(delta.headshotsLanded)));
      const ptsEarned = Math.min(
        500,
        (delta.won ? (delta.isPvp ? 120 : 60) : 15) +
          addKos * 25 +
          addLimbs * 40 +
          addHeadshots * 5,
      );
      return {
        points: Math.min(1000000, (base.points || 0) + ptsEarned),
        wins: Math.min(100000, (base.wins || 0) + addWins),
        losses: Math.min(100000, (base.losses || 0) + addLosses),
        kos: Math.min(500000, (base.kos || 0) + addKos),
        limbsBroken: Math.min(500000, (base.limbsBroken || 0) + addLimbs),
        headshotsLanded: Math.min(500000, (base.headshotsLanded || 0) + addHeadshots),
      };
    };

    const statsUpdate = computeUpdatedStats(cur);
    const nextProfile: PlayerProfile = normalizeProfile({ ...cur, ...statsUpdate });

    const writeMigratedStats = async (serverRaw: Record<string, unknown>) => {
      const baseCur = normalizeProfile({ ...(serverRaw as Partial<PlayerProfile>), uid });
      const freshStats = computeUpdatedStats(baseCur);
      const migratedDoc: PlayerProfile = {
        ...buildSanitizedPlayerWriteDoc(serverRaw, uid),
        ...freshStats,
        updatedAt: serverTimestamp(),
      };
      await setDoc(ref, migratedDoc);
      return normalizeProfile({ ...baseCur, ...freshStats });
    };

    let savedProfile = nextProfile;
    if (!isCleanPlayerFirestoreDoc(rawData, uid)) {
      savedProfile = await writeMigratedStats(rawData);
    } else {
      try {
        await updateDoc(ref, {
          ...statsUpdate,
          updatedAt: serverTimestamp(),
        });
      } catch (updateErr) {
        if (isPermissionError(updateErr)) {
          await currentUser.getIdToken(true).catch(() => {});
          const freshSnap = await getDocFromServer(ref).catch(() => null);
          if (freshSnap?.exists()) {
            savedProfile = await writeMigratedStats(freshSnap.data() as Record<string, unknown>);
          }
        } else {
          throw updateErr;
        }
      }
    }

    clearFirestoreWriteQuotaExceeded();
    saveCachedPlayerProfile(savedProfile);
    return savedProfile;
  } catch (err) {
    if (isQuotaError(err)) {
      markFirestoreQuotaExceededFromError(err);
      return getCachedPlayerProfile(uid);
    }
    handleFirestoreError(err, OperationType.UPDATE, `players/${uid}`);
  }
}

export async function fetchChampionRankings(): Promise<PlayerProfile[]> {
  if (isFirestoreReadQuotaExceeded()) {
    return [];
  }
  try {
    const q = query(collection(db, 'players'), orderBy('points', 'desc'), limit(50));
    const snap = await withTimeout(getDocs(q), 10000, 'Rankings load');
    clearFirestoreReadQuotaExceeded();
    return snap.docs.map((d) => normalizeProfile(d.data() as PlayerProfile));
  } catch (err) {
    if (isQuotaError(err)) {
      markFirestoreQuotaExceededFromError(err);
      return [];
    }
    handleFirestoreError(err, OperationType.LIST, 'players');
  }
}

// --- Sponsored Arena Ads (1-Month Display + 20% Monthly Platform Subscription) ---

export async function fetchActiveAds(): Promise<SponsoredAd[]> {
  if (isFirestoreReadQuotaExceeded()) {
    return getCachedActiveAds();
  }
  try {
    const [adsSnap, feeFrozenSnap, moderatedSnap] = await withTimeout(
      Promise.all([
        getDocs(query(collection(db, 'sponsoredAds'), where('status', '==', 'active'), limit(35))),
        getDocs(query(collection(db, 'players'), where('subscriptionStatus', '==', 'frozen'), limit(50))),
        getDocs(
          query(collection(db, 'players'), where('accountStatus', 'in', ['frozen', 'blocked']), limit(50)),
        ),
      ]),
      10000,
      'Active ads load',
    );
    clearFirestoreReadQuotaExceeded();

    const frozenUids = new Set<string>();
    for (const d of [...feeFrozenSnap.docs, ...moderatedSnap.docs]) {
      const p = normalizeProfile(d.data() as PlayerProfile);
      if (isPlayerAccountFrozen(p)) {
        frozenUids.add(p.uid);
      }
    }

    const nowMs = Date.now();
    const active = adsSnap.docs
      .map((d) => normalizeAd(d.id, d.data() as Partial<SponsoredAd>))
      .filter((ad) => !isAdExpired(ad, nowMs) && !frozenUids.has(ad.targetPlayerId));
    saveCachedActiveAds(active);
    return active;
  } catch (err) {
    if (isQuotaError(err)) {
      markFirestoreQuotaExceededFromError(err);
      return getCachedActiveAds();
    }
    handleFirestoreError(err, OperationType.LIST, 'sponsoredAds');
  }
}

export async function fetchUserAds(
  uid: string,
): Promise<{ incoming: SponsoredAd[]; outgoing: SponsoredAd[] }> {
  if (isFirestoreReadQuotaExceeded()) {
    return { incoming: [], outgoing: [] };
  }
  try {
    const [inSnap, outSnap] = await Promise.all([
      getDocs(
        query(collection(db, 'sponsoredAds'), where('targetPlayerId', '==', uid), limit(50)),
      ),
      getDocs(query(collection(db, 'sponsoredAds'), where('sponsorId', '==', uid), limit(50))),
    ]);
    clearFirestoreReadQuotaExceeded();
    return {
      incoming: inSnap.docs.map((d) => normalizeAd(d.id, d.data() as Partial<SponsoredAd>)),
      outgoing: outSnap.docs.map((d) => normalizeAd(d.id, d.data() as Partial<SponsoredAd>)),
    };
  } catch (err) {
    if (isQuotaError(err)) {
      markFirestoreQuotaExceededFromError(err);
      return { incoming: [], outgoing: [] };
    }
    handleFirestoreError(err, OperationType.LIST, 'sponsoredAds');
  }
}

export async function createAdProposal(params: {
  sponsorId: string;
  sponsorName: string;
  targetPlayer: PlayerProfile;
  brandName: string;
  tagline: string;
  imageUrl: string;
  linkUrl: string;
}): Promise<string> {
  const safeImageUrl = sanitizeOptionalHttpsUrl(params.imageUrl);
  const safeLinkUrl = sanitizeOptionalHttpsUrl(params.linkUrl);
  if (!safeImageUrl) {
    throw new Error('Ad picture URL must be a valid https:// link (under 500 chars).');
  }
  if (!safeLinkUrl) {
    throw new Error('Ad destination link must be a valid https:// URL.');
  }

  let authoritativeTarget = params.targetPlayer;
  try {
    const freshSnap = await getDoc(doc(db, 'players', params.targetPlayer.uid));
    if (freshSnap.exists()) {
      authoritativeTarget = normalizeProfile(freshSnap.data() as PlayerProfile);
    }
  } catch {
    // Fallback to passed target profile if read fails
  }

  if (isPlayerAccountFrozen(authoritativeTarget)) {
    throw new Error('This fighter account is currently frozen pending monthly subscription payment.');
  }
  const priceUsd = Math.min(100000, Math.max(1, roundUsd(authoritativeTarget.adSlotPriceUsd || 50)));
  const platformFeeUsd = calculatePlatformFeeUsd(priceUsd);

  try {
    const ref = await addDoc(collection(db, 'sponsoredAds'), {
      sponsorId: params.sponsorId,
      sponsorName: params.sponsorName.trim().slice(0, 48) || 'Sponsor',
      targetPlayerId: authoritativeTarget.uid,
      targetPlayerName: authoritativeTarget.displayName.trim().slice(0, 48) || 'Fighter',
      brandName: params.brandName.trim().slice(0, 40) || 'Brand',
      tagline: params.tagline.trim().slice(0, 80),
      imageUrl: safeImageUrl,
      linkUrl: safeLinkUrl,
      priceUsd,
      platformFeeUsd,
      paymentNote: '',
      status: 'pending_player_approval',
      confirmedAt: null,
      expiresAt: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'sponsoredAds');
  }
}

export async function playerRespondToAd(ad: SponsoredAd, agree: boolean): Promise<void> {
  const fee = calculatePlatformFeeUsd(ad.priceUsd);
  try {
    await updateDoc(doc(db, 'sponsoredAds', ad.id), {
      status: agree ? 'awaiting_payment' : 'declined',
      platformFeeUsd: fee,
      confirmedAt: null,
      expiresAt: null,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `sponsoredAds/${ad.id}`);
  }
}

export async function sponsorMarkAdPaid(ad: SponsoredAd, paymentNote: string): Promise<void> {
  const fee = calculatePlatformFeeUsd(ad.priceUsd);
  try {
    await updateDoc(doc(db, 'sponsoredAds', ad.id), {
      status: 'payment_sent',
      paymentNote: paymentNote.trim().slice(0, 120) || 'Payment sent to fighter account',
      platformFeeUsd: fee,
      confirmedAt: null,
      expiresAt: null,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `sponsoredAds/${ad.id}`);
  }
}

/**
 * Step 4: Target fighter confirms sponsor payment received:
 *  - Ad goes LIVE for exactly 1 month (30 days from confirmation)
 *  - Platform automatically adds 20% of the confirmed ad price to the player's monthly subscription due
 */
export async function playerConfirmAdPayment(
  ad: SponsoredAd,
  playerUid: string,
): Promise<PlayerProfile> {
  const adRef = doc(db, 'sponsoredAds', ad.id);
  const playerRef = doc(db, 'players', playerUid);

  try {
    const nextProfile = await runTransaction(db, async (tx) => {
      const [adSnap, playerSnap] = await Promise.all([tx.get(adRef), tx.get(playerRef)]);
      if (!adSnap.exists()) {
        throw new Error('Sponsored ad deal could not be found.');
      }
      if (!playerSnap.exists()) {
        throw new Error('Fighter profile could not be found.');
      }

      const latestAd = normalizeAd(adSnap.id, adSnap.data() as Partial<SponsoredAd>);
      if (latestAd.targetPlayerId !== playerUid) {
        throw new Error('Only the target fighter can confirm this sponsorship.');
      }
      if (latestAd.status !== 'payment_sent') {
        throw new Error('This sponsorship was already confirmed or is not awaiting confirmation.');
      }

      const cur = normalizeProfile(playerSnap.data() as PlayerProfile);
      if (isPlayerAccountFrozen(cur)) {
        throw new Error('Account is frozen until monthly 20% subscription balance is paid.');
      }

      const feeUsd = calculatePlatformFeeUsd(latestAd.priceUsd);
      const nextDueCents = roundUsdCents(cur.subscriptionDueUsd || 0) + roundUsdCents(feeUsd);
      const nextDueUsd = nextDueCents / 100;

      const nowMs = Date.now();
      const expiresAt = Timestamp.fromMillis(nowMs + AD_DISPLAY_MS);
      const existingDueMs = timestampToMillis(cur.subscriptionDueAt);
      const nextDueAt =
        existingDueMs !== null && existingDueMs > nowMs + 5 * 60 * 1000
          ? Timestamp.fromMillis(existingDueMs)
          : Timestamp.fromMillis(nowMs + AD_DISPLAY_MS);

      tx.update(adRef, {
        status: 'active',
        platformFeeUsd: feeUsd,
        confirmedAt: serverTimestamp(),
        expiresAt,
        updatedAt: serverTimestamp(),
      });

      tx.update(playerRef, {
        subscriptionDueUsd: nextDueUsd,
        subscriptionDueAt: nextDueAt,
        subscriptionStatus: 'due',
        updatedAt: serverTimestamp(),
      });

      return normalizeProfile({
        ...cur,
        subscriptionDueUsd: nextDueUsd,
        subscriptionDueAt: nextDueAt,
        subscriptionStatus: 'due',
      });
    });

    clearFirestoreWriteQuotaExceeded();
    saveCachedPlayerProfile(nextProfile);
    return nextProfile;
  } catch (err) {
    if (isQuotaError(err)) {
      markFirestoreQuotaExceededFromError(err);
    }
    handleFirestoreError(err, OperationType.UPDATE, `sponsoredAds/${ad.id}`);
  }
}

export async function submitMonthlySubscriptionPayment(
  uid: string,
  paymentNote: string,
): Promise<PlayerProfile> {
  const currentUser = auth.currentUser;
  if (!currentUser || currentUser.uid !== uid || !currentUser.emailVerified) {
    throw new Error('Sign in with a verified Google account to submit your 20% platform fee payment.');
  }

  const ref = doc(db, 'players', uid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      throw new Error('Fighter profile not found.');
    }
    const cur = normalizeProfile(snap.data() as PlayerProfile);
    if (cur.subscriptionDueUsd <= 0) {
      throw new Error('You have $0.00 due — no 20% platform fee payment is needed.');
    }
    const note = paymentNote.trim().slice(0, 120) || 'Monthly 20% platform subscription paid';
    await updateDoc(ref, {
      subscriptionStatus: 'payment_sent',
      subscriptionPaymentNote: note,
      updatedAt: serverTimestamp(),
    });
    clearFirestoreWriteQuotaExceeded();
    const updated = normalizeProfile({
      ...cur,
      subscriptionStatus: 'payment_sent',
      subscriptionPaymentNote: note,
    });
    saveCachedPlayerProfile(updated);
    return updated;
  } catch (err) {
    if (err instanceof Error && (err.message.includes('$0.00 due') || err.message.includes('not found'))) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `players/${uid}`);
  }
}

async function adminWritePlayerProfileOverrides(
  uid: string,
  adminOverrides: AdminWriteOverrides,
  fallbackDisplayName?: string,
): Promise<void> {
  const ref = doc(db, 'players', uid);
  const snap = await withTimeout(getDocFromServer(ref), 8000, 'Player load').catch(() =>
    withTimeout(getDoc(ref), 6000, 'Player cache load'),
  );
  const raw: Record<string, unknown> = snap.exists()
    ? (snap.data() as Record<string, unknown>)
    : {
        uid,
        displayName: fallbackDisplayName || 'Arkan Fighter',
      };
  const payload = buildSanitizedPlayerWriteDoc(raw, uid, undefined, adminOverrides);
  await withTimeout(setDoc(ref, payload), 10000, 'Admin account update');
  clearFirestoreWriteQuotaExceeded();
}

export async function adminConfirmSubscriptionPaid(uid: string): Promise<void> {
  try {
    await adminWritePlayerProfileOverrides(uid, {
      subscriptionDueUsd: 0,
      subscriptionDueAt: null,
      subscriptionStatus: 'clear',
      subscriptionPaymentNote: '',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `players/${uid}`);
  }
}

export async function adminForgivePlatformFee(uid: string, note = ''): Promise<void> {
  try {
    const ref = doc(db, 'players', uid);
    const snap = await getDocFromServer(ref).catch(() => getDoc(ref));
    const raw = snap.exists() ? (snap.data() as Record<string, unknown>) : {};
    const cur = normalizeProfile({ ...(raw as Partial<PlayerProfile>), uid });
    const cleanNote = note.trim().slice(0, 160) || '20% platform fee forgiven by Admin';
    await adminWritePlayerProfileOverrides(uid, {
      subscriptionDueUsd: 0,
      subscriptionDueAt: null,
      subscriptionStatus: 'clear',
      subscriptionPaymentNote: '',
      ...(cur.accountStatus === 'frozen'
        ? { accountStatus: 'active', frozenUntil: null, accountNote: cleanNote }
        : cur.accountStatus !== 'blocked'
          ? { accountNote: cleanNote }
          : {}),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `players/${uid}`);
  }
}

export async function adminSetAccountFreeze(uid: string, frozen: boolean): Promise<void> {
  const ref = doc(db, 'players', uid);
  try {
    const snap = await getDocFromServer(ref).catch(() => getDoc(ref));
    if (!snap.exists()) return;
    const raw = snap.data() as Record<string, unknown>;
    const cur = normalizeProfile({ ...(raw as Partial<PlayerProfile>), uid });
    if (frozen && cur.subscriptionDueUsd <= 0) {
      throw new Error('This fighter owes $0.00 in 20% platform fees. Use Freeze for Time or Block in Users & Accounts instead.');
    }
    const existingDueMs = timestampToMillis(cur.subscriptionDueAt);
    const graceDueAt =
      !frozen && cur.subscriptionDueUsd > 0 && (existingDueMs === null || existingDueMs <= Date.now())
        ? Timestamp.fromMillis(Date.now() + 7 * 24 * 60 * 60 * 1000)
        : toFirestoreTimestamp(cur.subscriptionDueAt);

    await adminWritePlayerProfileOverrides(uid, {
      subscriptionStatus: frozen ? 'frozen' : cur.subscriptionDueUsd > 0 ? 'due' : 'clear',
      subscriptionDueAt: graceDueAt,
    });
  } catch (err) {
    if (err instanceof Error && err.message.includes('$0.00')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `players/${uid}`);
  }
}

export async function adminSetAccountModeration(params: {
  uid: string;
  status: AccountModerationStatus;
  durationHours?: number | null;
  note?: string;
  fallbackName?: string;
}): Promise<void> {
  const { uid, status, durationHours, note = '', fallbackName } = params;
  const ref = doc(db, 'players', uid);
  try {
    const snap = await getDocFromServer(ref).catch(() => getDoc(ref));
    const raw = snap.exists() ? (snap.data() as Record<string, unknown>) : {};
    const cur = normalizeProfile({ ...(raw as Partial<PlayerProfile>), uid });

    let frozenUntil: Timestamp | null = null;
    if (status === 'frozen' && typeof durationHours === 'number' && durationHours > 0) {
      const clampedHours = Math.min(24 * 365, Math.max(0.25, durationHours));
      frozenUntil = Timestamp.fromMillis(Date.now() + Math.round(clampedHours * 3600 * 1000));
    }

    const overrides: AdminWriteOverrides = {
      accountStatus: status,
      frozenUntil: status === 'frozen' ? frozenUntil : null,
      accountNote: note.trim().slice(0, 160),
    };

    // Unblocking / unfreezing should immediately restore playable status even if fee freeze was active
    if (status === 'active' && cur.subscriptionStatus === 'frozen') {
      overrides.subscriptionStatus = cur.subscriptionDueUsd > 0 ? 'due' : 'clear';
      if (cur.subscriptionDueUsd > 0) {
        const dueMs = timestampToMillis(cur.subscriptionDueAt);
        if (dueMs === null || dueMs <= Date.now()) {
          overrides.subscriptionDueAt = Timestamp.fromMillis(Date.now() + 7 * 24 * 60 * 60 * 1000);
        }
      }
    }

    await adminWritePlayerProfileOverrides(uid, overrides, fallbackName);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `players/${uid}`);
  }
}

export async function fetchAdminAllUsers(): Promise<AdminUserAccount[]> {
  if (isFirestoreReadQuotaExceeded()) {
    return [];
  }
  try {
    const [playersSnap, privateSnap] = await withTimeout(
      Promise.all([
        getDocs(query(collection(db, 'players'), limit(100))),
        getDocs(query(collection(db, 'playersPrivate'), limit(100))).catch(() => null),
      ]),
      10000,
      'Admin users load',
    );
    clearFirestoreReadQuotaExceeded();

    const privateMap = new Map<string, { email: string; photoURL: string }>();
    if (privateSnap) {
      for (const d of privateSnap.docs) {
        const data = d.data() as { uid?: string; email?: string; photoURL?: string };
        const uid = data.uid || d.id;
        privateMap.set(uid, {
          email: typeof data.email === 'string' ? data.email : '',
          photoURL: typeof data.photoURL === 'string' ? data.photoURL : '',
        });
      }
    }

    const merged = new Map<string, AdminUserAccount>();
    for (const d of playersSnap.docs) {
      const raw = d.data() as Partial<PlayerProfile>;
      const uid = raw.uid || d.id;
      const profile = normalizeProfile({ ...raw, uid });
      const pii = privateMap.get(uid);
      merged.set(uid, {
        profile,
        email: pii?.email || '',
        photoURL: pii?.photoURL || '',
      });
    }

    // Also surface any user whose private account exists even if players/{uid} was never created
    for (const [uid, pii] of privateMap.entries()) {
      if (!merged.has(uid)) {
        const defaultName = (pii.email.split('@')[0] || 'Arkan Fighter').slice(0, 40) || 'Arkan Fighter';
        merged.set(uid, {
          profile: normalizeProfile({ uid, displayName: defaultName }),
          email: pii.email,
          photoURL: pii.photoURL,
        });
      }
    }

    const list = Array.from(merged.values());
    list.sort((a, b) => {
      const rank = (u: AdminUserAccount) =>
        isPlayerAccountBlocked(u.profile)
          ? 0
          : isPlayerAccountFrozen(u.profile)
            ? 1
            : u.profile.subscriptionStatus === 'payment_sent'
              ? 2
              : u.profile.subscriptionDueUsd > 0
                ? 3
                : 4;
      const rDiff = rank(a) - rank(b);
      if (rDiff !== 0) return rDiff;
      return b.profile.points - a.profile.points;
    });
    return list;
  } catch (err) {
    if (isQuotaError(err)) {
      markFirestoreQuotaExceededFromError(err);
      return [];
    }
    handleFirestoreError(err, OperationType.LIST, 'players');
  }
}

export async function fetchBillingAccounts(): Promise<PlayerProfile[]> {
  if (isFirestoreReadQuotaExceeded()) {
    return [];
  }
  try {
    const q = query(collection(db, 'players'), limit(100));
    const snap = await withTimeout(getDocs(q), 10000, 'Billing accounts load');
    clearFirestoreReadQuotaExceeded();
    return snap.docs
      .map((d) => normalizeProfile(d.data() as PlayerProfile))
      .filter((p) => p.subscriptionDueUsd > 0 || p.subscriptionStatus !== 'clear');
  } catch (err) {
    if (isQuotaError(err)) {
      markFirestoreQuotaExceededFromError(err);
      return [];
    }
    handleFirestoreError(err, OperationType.LIST, 'players');
  }
}

// --- Recorded Spectator Matches (1-Day / 24-Hour Auto-Expiry & Cleanup) ---

const REPLAY_CLEANUP_LAST_RUN_KEY = 'arkan_replay_cleanup_last_ms_v1';
const REPLAY_CLEANUP_THROTTLE_MS = 30 * 60 * 1000;
const MAX_REPLAY_KEYFRAMES = 45;

function compactReplayFrames(frames: RecordedMatch['replayFrames']): RecordedMatch['replayFrames'] {
  if (frames.length === 0) return [{ t: 0, f: [] }];
  const step = Math.max(1, Math.ceil(frames.length / MAX_REPLAY_KEYFRAMES));
  const sampled: RecordedMatch['replayFrames'] = [];
  for (let i = 0; i < frames.length; i += step) {
    const fr = frames[i];
    sampled.push({
      t: Math.round(fr.t * 100) / 100,
      f: fr.f.map((pose) => ({
        ...pose,
        x: Math.round(pose.x * 100) / 100,
        y: Math.round(pose.y * 100) / 100,
        z: Math.round(pose.z * 100) / 100,
        yaw: Math.round(pose.yaw * 100) / 100,
      })),
    });
  }
  const last = frames[frames.length - 1];
  if (sampled.length < MAX_REPLAY_KEYFRAMES && sampled[sampled.length - 1]?.t !== Math.round(last.t * 100) / 100) {
    sampled.push({
      t: Math.round(last.t * 100) / 100,
      f: last.f.map((pose) => ({
        ...pose,
        x: Math.round(pose.x * 100) / 100,
        y: Math.round(pose.y * 100) / 100,
        z: Math.round(pose.z * 100) / 100,
        yaw: Math.round(pose.yaw * 100) / 100,
      })),
    });
  }
  return sampled;
}

function shouldRunReplayCleanup(): boolean {
  try {
    const raw = localStorage.getItem(REPLAY_CLEANUP_LAST_RUN_KEY);
    if (!raw) return true;
    const lastMs = Number(raw);
    return !Number.isFinite(lastMs) || Date.now() - lastMs >= REPLAY_CLEANUP_THROTTLE_MS;
  } catch {
    return true;
  }
}

function markReplayCleanupRan(): void {
  try {
    localStorage.setItem(REPLAY_CLEANUP_LAST_RUN_KEY, String(Date.now()));
  } catch {
    // Ignore storage issues
  }
}

async function deleteExpiredReplayIds(matchIds: string[]): Promise<number> {
  if (matchIds.length === 0 || isFirestoreWriteQuotaExceeded()) return 0;
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return 0;

  let deleted = 0;
  for (const id of matchIds.slice(0, 3)) {
    if (isFirestoreWriteQuotaExceeded()) break;
    try {
      await deleteDoc(doc(db, 'recordedMatches', id));
      clearFirestoreWriteQuotaExceeded();
      deleted += 1;
    } catch (err) {
      if (isQuotaError(err)) {
        markFirestoreQuotaExceededFromError(err);
        break;
      }
      // Silently skip if already deleted or permission denied by server clock
    }
  }
  return deleted;
}

export async function deleteExpiredRecordedMatches(): Promise<number> {
  if (isFirestoreWriteQuotaExceeded() || isFirestoreReadQuotaExceeded()) return 0;
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return 0;
  if (!shouldRunReplayCleanup()) return 0;

  markReplayCleanupRan();

  try {
    const cutoffMs = Date.now() - (REPLAY_RETENTION_MS - 60 * 60 * 1000);
    const q = query(
      collection(db, 'recordedMatches'),
      where('createdAt', '<=', Timestamp.fromMillis(cutoffMs)),
      limit(6),
    );
    const snap = await getDocs(q);
    clearFirestoreReadQuotaExceeded();

    const nowMs = Date.now();
    const expiredIds = snap.docs
      .filter((d) => isRecordedMatchExpired(d.data() as Omit<RecordedMatch, 'id'>, nowMs))
      .map((d) => d.id);

    return await deleteExpiredReplayIds(expiredIds);
  } catch (err) {
    if (isQuotaError(err)) {
      markFirestoreQuotaExceededFromError(err);
      return 0;
    }
    return 0;
  }
}

export async function saveRecordedMatch(
  match: Omit<RecordedMatch, 'id' | 'createdAt' | 'expiresAt'>,
): Promise<string> {
  if (isFirestoreWriteQuotaExceeded() || match.durationSec < 6) {
    return '';
  }
  try {
    const compactedFrames = compactReplayFrames(match.replayFrames);
    const expiresAt = Timestamp.fromMillis(Date.now() + REPLAY_RETENTION_MS);
    const ref = await addDoc(collection(db, 'recordedMatches'), {
      createdByUid: match.createdByUid,
      arena: match.arena,
      mode: match.mode,
      isPvp: match.isPvp,
      winnerName: match.winnerName.trim().slice(0, 48) || 'Champion',
      winnerCountry: match.winnerCountry.slice(0, 2).toUpperCase() || 'US',
      winnerCharacter: match.winnerCharacter,
      winnerFlagUrl: sanitizeOptionalHttpsUrl(match.winnerFlagUrl),
      durationSec: Math.min(3600, Math.max(0, Math.round(match.durationSec))),
      participants: match.participants.slice(0, 4),
      replayFrames: compactedFrames,
      expiresAt,
      createdAt: serverTimestamp(),
    });
    clearFirestoreWriteQuotaExceeded();
    return ref.id;
  } catch (err) {
    if (isQuotaError(err)) {
      markFirestoreQuotaExceededFromError(err);
      return '';
    }
    handleFirestoreError(err, OperationType.CREATE, 'recordedMatches');
  }
}

export async function fetchRecordedMatches(): Promise<RecordedMatch[]> {
  if (isFirestoreReadQuotaExceeded()) {
    return [];
  }
  try {
    const q = query(collection(db, 'recordedMatches'), orderBy('createdAt', 'desc'), limit(40));
    const snap = await getDocs(q);
    clearFirestoreReadQuotaExceeded();

    const nowMs = Date.now();
    const active: RecordedMatch[] = [];
    const expiredIds: string[] = [];

    for (const d of snap.docs) {
      const data = d.data() as Omit<RecordedMatch, 'id'>;
      const item: RecordedMatch = { id: d.id, ...data };
      if (isRecordedMatchExpired(item, nowMs)) {
        expiredIds.push(d.id);
      } else {
        active.push(item);
      }
    }

    if (auth.currentUser?.emailVerified && !isFirestoreWriteQuotaExceeded()) {
      if (expiredIds.length > 0) {
        void deleteExpiredReplayIds(expiredIds);
      }
      void deleteExpiredRecordedMatches();
    }

    return active.slice(0, 30);
  } catch (err) {
    if (isQuotaError(err)) {
      markFirestoreQuotaExceededFromError(err);
      return [];
    }
    handleFirestoreError(err, OperationType.LIST, 'recordedMatches');
  }
}

// --- Reporting & Admin Content Moderation (No Nudity / Bad Language) ---

export async function submitContentReport(params: {
  targetType: ReportTargetType;
  targetId: string;
  targetOwnerName: string;
  previewUrl: string;
  reason: ReportReason;
  details: string;
  reporterUid: string;
  reporterName: string;
}): Promise<void> {
  try {
    await addDoc(collection(db, 'reports'), {
      targetType: params.targetType,
      targetId: params.targetId,
      targetOwnerName: params.targetOwnerName.trim().slice(0, 60) || 'Fighter',
      previewUrl: sanitizeOptionalHttpsUrl(params.previewUrl),
      reason: params.reason,
      details: params.details.trim().slice(0, 300),
      reporterUid: params.reporterUid,
      reporterName: params.reporterName.trim().slice(0, 48) || 'User',
      status: 'open',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // Immediately quarantine reported ad or flag/song pending Admin inspection
    if (params.targetType === 'ad') {
      await updateDoc(doc(db, 'sponsoredAds', params.targetId), {
        status: 'reported',
        updatedAt: serverTimestamp(),
      });
    } else if (params.targetType === 'flag') {
      await updateDoc(doc(db, 'players', params.targetId), {
        flagStatus: 'flagged',
        updatedAt: serverTimestamp(),
      });
    } else if (params.targetType === 'song') {
      await updateDoc(doc(db, 'players', params.targetId), {
        songStatus: 'flagged',
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'reports');
  }
}

export async function fetchAdminReports(): Promise<ContentReport[]> {
  if (isFirestoreReadQuotaExceeded()) {
    return [];
  }
  try {
    const q = query(collection(db, 'reports'), orderBy('createdAt', 'desc'), limit(60));
    const snap = await getDocs(q);
    clearFirestoreReadQuotaExceeded();
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ContentReport, 'id'>) }));
  } catch (err) {
    if (isQuotaError(err)) {
      markFirestoreQuotaExceededFromError(err);
      return [];
    }
    handleFirestoreError(err, OperationType.LIST, 'reports');
  }
}

export async function adminResolveReport(
  report: ContentReport,
  decision: 'kept' | 'removed',
): Promise<void> {
  try {
    await updateDoc(doc(db, 'reports', report.id), {
      status: decision,
      updatedAt: serverTimestamp(),
    });

    if (report.targetType === 'ad') {
      await updateDoc(doc(db, 'sponsoredAds', report.targetId), {
        status: decision === 'kept' ? 'active' : 'removed',
        updatedAt: serverTimestamp(),
      });
    } else if (report.targetType === 'flag') {
      await updateDoc(doc(db, 'players', report.targetId), {
        flagStatus: decision === 'kept' ? 'active' : 'removed',
        updatedAt: serverTimestamp(),
      });
    } else if (report.targetType === 'song') {
      await updateDoc(doc(db, 'players', report.targetId), {
        songStatus: decision === 'kept' ? 'active' : 'removed',
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `reports/${report.id}`);
  }
}

// --- Dynamic Admin Team Management (By Verified Email) ---

const ADMIN_EMAIL_PATTERN = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;

export function normalizeAdminEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidAdminEmailAddress(email: string): boolean {
  const normalized = normalizeAdminEmail(email);
  return normalized.length >= 5 && normalized.length <= 160 && ADMIN_EMAIL_PATTERN.test(normalized);
}

export async function checkUserIsAdmin(user: User | null): Promise<boolean> {
  if (!user || !user.emailVerified || !user.email) return false;
  const normalized = normalizeAdminEmail(user.email);
  if (normalized === ADMIN_EMAIL.toLowerCase()) return true;
  if (isFirestoreReadQuotaExceeded()) return false;

  try {
    const emailSnap = await withTimeout(
      getDoc(doc(db, 'adminEmails', normalized)),
      6000,
      'Admin email check',
    );
    clearFirestoreReadQuotaExceeded();
    if (emailSnap.exists()) return true;
  } catch (err) {
    if (isQuotaError(err)) {
      markFirestoreQuotaExceededFromError(err);
      return false;
    }
  }

  try {
    const uidSnap = await withTimeout(getDoc(doc(db, 'admins', user.uid)), 6000, 'Admin UID check');
    clearFirestoreReadQuotaExceeded();
    return uidSnap.exists();
  } catch (err) {
    if (isQuotaError(err)) {
      markFirestoreQuotaExceededFromError(err);
    }
    return false;
  }
}

export async function fetchAdminEmails(): Promise<AdminEmailEntry[]> {
  if (isFirestoreReadQuotaExceeded()) {
    return [];
  }
  try {
    const q = query(collection(db, 'adminEmails'), orderBy('createdAt', 'desc'), limit(100));
    const snap = await getDocs(q);
    clearFirestoreReadQuotaExceeded();
    return snap.docs.map((d) => {
      const raw = d.data() as Partial<AdminEmailEntry>;
      return {
        email: raw.email || d.id,
        addedByEmail: raw.addedByEmail || ADMIN_EMAIL,
        addedByUid: raw.addedByUid || '',
        note: raw.note || '',
        createdAt: raw.createdAt,
      };
    });
  } catch (err) {
    if (isQuotaError(err)) {
      markFirestoreQuotaExceededFromError(err);
      return [];
    }
    handleFirestoreError(err, OperationType.LIST, 'adminEmails');
  }
}

export async function addAdminByEmail(params: {
  email: string;
  note: string;
  actorEmail: string;
  actorUid: string;
}): Promise<AdminEmailEntry> {
  const normalized = normalizeAdminEmail(params.email);
  if (!isValidAdminEmailAddress(normalized)) {
    throw new Error('Enter a valid email address (e.g., teammate@gmail.com).');
  }
  if (normalized === ADMIN_EMAIL.toLowerCase()) {
    throw new Error('This email is already the primary owner admin.');
  }

  const safeNote = params.note.trim().slice(0, 100);
  const safeActorEmail = normalizeAdminEmail(params.actorEmail || ADMIN_EMAIL).slice(0, 160);
  const payload = {
    email: normalized,
    addedByEmail: safeActorEmail,
    addedByUid: params.actorUid,
    note: safeNote,
    createdAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'adminEmails', normalized), payload);
    return {
      email: normalized,
      addedByEmail: safeActorEmail,
      addedByUid: params.actorUid,
      note: safeNote,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `adminEmails/${normalized}`);
  }
}

export async function removeAdminByEmail(email: string): Promise<void> {
  const normalized = normalizeAdminEmail(email);
  if (normalized === ADMIN_EMAIL.toLowerCase()) {
    throw new Error('The primary owner admin cannot be removed.');
  }
  try {
    await deleteDoc(doc(db, 'adminEmails', normalized));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `adminEmails/${normalized}`);
  }
}

// --- Admin-Managed PayPal Platform Billing Settings ---

const VALID_PAYPAL_CURRENCIES: PayPalCurrency[] = ['USD', 'EUR', 'GBP', 'CAD', 'AUD'];
const VALID_PAYPAL_MODES: PayPalMode[] = ['sandbox', 'live'];

export async function fetchPayPalSettings(): Promise<PayPalSettings> {
  if (isFirestoreReadQuotaExceeded()) {
    return { ...DEFAULT_PAYPAL_SETTINGS };
  }
  try {
    const snap = await getDoc(doc(db, 'platformSettings', 'paypal'));
    clearFirestoreReadQuotaExceeded();
    if (!snap.exists()) {
      return { ...DEFAULT_PAYPAL_SETTINGS };
    }
    const raw = snap.data() as Partial<PayPalSettings>;
    return {
      enabled: Boolean(raw.enabled),
      mode: VALID_PAYPAL_MODES.includes(raw.mode as PayPalMode) ? (raw.mode as PayPalMode) : 'live',
      merchantEmail: typeof raw.merchantEmail === 'string' ? raw.merchantEmail : '',
      paypalMeHandle: typeof raw.paypalMeHandle === 'string' ? raw.paypalMeHandle : '',
      clientId: typeof raw.clientId === 'string' ? raw.clientId : '',
      currency: VALID_PAYPAL_CURRENCIES.includes(raw.currency as PayPalCurrency)
        ? (raw.currency as PayPalCurrency)
        : 'USD',
      instructions:
        typeof raw.instructions === 'string'
          ? raw.instructions
          : DEFAULT_PAYPAL_SETTINGS.instructions,
      updatedByEmail: typeof raw.updatedByEmail === 'string' ? raw.updatedByEmail : '',
      updatedAt: raw.updatedAt,
    };
  } catch (err) {
    if (isQuotaError(err)) {
      markFirestoreQuotaExceededFromError(err);
    }
    return { ...DEFAULT_PAYPAL_SETTINGS };
  }
}

export async function savePayPalSettings(params: {
  enabled: boolean;
  mode: PayPalMode;
  merchantEmail: string;
  paypalMeHandle: string;
  clientId: string;
  currency: PayPalCurrency;
  instructions: string;
  updatedByEmail: string;
}): Promise<PayPalSettings> {
  const merchantEmail = params.merchantEmail.trim().toLowerCase().slice(0, 160);
  const paypalMeHandle = params.paypalMeHandle
    .trim()
    .replace(/^https?:\/\/(www\.)?paypal\.me\//i, '')
    .replace(/^@/, '')
    .replace(/\/.*$/, '')
    .slice(0, 60);
  const clientId = params.clientId.trim().slice(0, 160);
  const instructions = params.instructions.trim().slice(0, 240);
  const mode: PayPalMode = VALID_PAYPAL_MODES.includes(params.mode) ? params.mode : 'live';
  const currency: PayPalCurrency = VALID_PAYPAL_CURRENCIES.includes(params.currency)
    ? params.currency
    : 'USD';

  if (merchantEmail && !isValidAdminEmailAddress(merchantEmail)) {
    throw new Error('Enter a valid PayPal receiving email address.');
  }
  if (paypalMeHandle && !/^[a-zA-Z0-9._-]+$/.test(paypalMeHandle)) {
    throw new Error('PayPal.me handle can only contain letters, numbers, dots, underscores, or hyphens.');
  }
  if (clientId && !/^[a-zA-Z0-9_-]+$/.test(clientId)) {
    throw new Error('PayPal Client ID contains invalid characters.');
  }
  if (params.enabled && !merchantEmail && !paypalMeHandle) {
    throw new Error('Enter either a PayPal.me handle or a PayPal Business email before enabling PayPal.');
  }

  const updatedByEmail = normalizeAdminEmail(params.updatedByEmail || ADMIN_EMAIL).slice(0, 160);

  try {
    await setDoc(doc(db, 'platformSettings', 'paypal'), {
      enabled: Boolean(params.enabled),
      mode,
      merchantEmail,
      paypalMeHandle,
      clientId,
      currency,
      instructions,
      updatedByEmail,
      updatedAt: serverTimestamp(),
    });
    return {
      enabled: Boolean(params.enabled),
      mode,
      merchantEmail,
      paypalMeHandle,
      clientId,
      currency,
      instructions,
      updatedByEmail,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'platformSettings/paypal');
  }
}

// --- Shared Admin-Uploaded 3D Character Models (.GLB) in Firestore ---

export const GLB_CHUNK_BYTES = 524288; // 512 KiB binary -> ~699 KB base64 (< 1 MiB doc limit)
export const MAX_GLB_CLOUD_BYTES = 25 * 1024 * 1024; // 25 MB max (<= 50 chunks)

export interface CloudCharacterModelMeta {
  characterId: GlbSlotId;
  fileName: string;
  sizeBytes: number;
  chunkCount: number;
  version: number;
  hasSkeleton: boolean;
  boneCount: number;
  updatedByUid: string;
  updatedByName: string;
  updatedAtMs?: number;
}

function uint8ToBase64(bytes: Uint8Array): string {
  const sliceLen = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += sliceLen) {
    const sub = bytes.subarray(i, Math.min(i + sliceLen, bytes.length));
    parts.push(String.fromCharCode(...sub));
  }
  return btoa(parts.join(''));
}

function base64ToUint8(b64: string): Uint8Array {
  const bin = atob(b64);
  const len = bin.length;
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export async function fetchCloudCharacterModelsMeta(): Promise<CloudCharacterModelMeta[]> {
  if (isFirestoreReadQuotaExceeded()) {
    return [];
  }
  try {
    const q = query(collection(db, 'characterModels'), limit(20));
    const snap = await getDocs(q);
    clearFirestoreReadQuotaExceeded();
    return snap.docs.map((d) => {
      const raw = d.data() as Partial<CloudCharacterModelMeta> & { updatedAt?: unknown };
      return {
        characterId: (raw.characterId || d.id) as GlbSlotId,
        fileName: raw.fileName || `${d.id}.glb`,
        sizeBytes: Number(raw.sizeBytes || 0),
        chunkCount: Number(raw.chunkCount || 0),
        version: Number(raw.version || 0),
        hasSkeleton: Boolean(raw.hasSkeleton),
        boneCount: Number(raw.boneCount || 0),
        updatedByUid: raw.updatedByUid || '',
        updatedByName: raw.updatedByName || 'Admin',
        updatedAtMs: timestampToMillis(raw.updatedAt) ?? undefined,
      };
    });
  } catch (err) {
    if (isQuotaError(err)) {
      markFirestoreQuotaExceededFromError(err);
      return [];
    }
    handleFirestoreError(err, OperationType.LIST, 'characterModels');
  }
}

export async function fetchCloudCharacterModelBuffer(
  meta: CloudCharacterModelMeta,
): Promise<ArrayBuffer> {
  if (isFirestoreReadQuotaExceeded()) {
    throw new Error('Firestore daily read quota reached; using local 3D model cache.');
  }
  const path = `characterModels/${meta.characterId}/chunks`;
  try {
    const q = query(
      collection(db, 'characterModels', meta.characterId, 'chunks'),
      where('version', '==', meta.version),
      limit(60),
    );
    const snap = await getDocs(q);
    clearFirestoreReadQuotaExceeded();
    const chunks = snap.docs
      .map((d) => d.data() as { index: number; data: string; version: number })
      .sort((a, b) => a.index - b.index);

    if (chunks.length < meta.chunkCount) {
      throw new Error(
        `Incomplete 3D model chunks for ${meta.characterId}: expected ${meta.chunkCount}, got ${chunks.length}.`,
      );
    }

    const decodedChunks = chunks.slice(0, meta.chunkCount).map((c) => base64ToUint8(c.data));
    const totalBytes = decodedChunks.reduce((sum, arr) => sum + arr.byteLength, 0);
    const combined = new Uint8Array(totalBytes);
    let offset = 0;
    for (const arr of decodedChunks) {
      combined.set(arr, offset);
      offset += arr.byteLength;
    }
    return combined.buffer;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveCloudCharacterModel(params: {
  characterId: GlbSlotId;
  fileName: string;
  buffer: ArrayBuffer;
  hasSkeleton: boolean;
  boneCount: number;
  updatedByUid: string;
  updatedByName: string;
  onProgress?: (pct: number) => void;
}): Promise<CloudCharacterModelMeta> {
  const { characterId, buffer, hasSkeleton, boneCount, updatedByUid, onProgress } = params;
  if (isFirestoreWriteQuotaExceeded()) {
    throw new Error('Firestore daily write quota exceeded. Saved locally in browser cache until quota resets.');
  }
  if (buffer.byteLength <= 0 || buffer.byteLength > MAX_GLB_CLOUD_BYTES) {
    throw new Error('GLB file must be under 25 MB to store in the shared database.');
  }

  const safeFileName = (params.fileName.trim() || `${characterId}.glb`).slice(0, 140);
  const safeUpdaterName = (params.updatedByName.trim() || 'Admin').slice(0, 60);
  const safeBoneCount = Math.max(0, Math.min(2000, Math.round(boneCount || 0)));
  const bytes = new Uint8Array(buffer);
  const chunkCount = Math.ceil(bytes.byteLength / GLB_CHUNK_BYTES);
  const version = Date.now();

  let oldChunkCount = 0;
  try {
    const existingMetaSnap = await getDoc(doc(db, 'characterModels', characterId));
    if (existingMetaSnap.exists()) {
      oldChunkCount = Number((existingMetaSnap.data() as { chunkCount?: number }).chunkCount || 0);
    }
  } catch {
    // Non-blocking lookup
  }

  // Upload chunks in batches of 3 so large GLBs upload fast without hitting memory limits
  const batchConcurrency = 3;
  let completed = 0;
  onProgress?.(5);

  for (let start = 0; start < chunkCount; start += batchConcurrency) {
    if (isFirestoreWriteQuotaExceeded()) {
      throw new Error('Firestore daily write quota exceeded. Saved locally in browser cache until quota resets.');
    }
    const end = Math.min(chunkCount, start + batchConcurrency);
    const promises: Promise<void>[] = [];
    for (let idx = start; idx < end; idx++) {
      const byteStart = idx * GLB_CHUNK_BYTES;
      const byteEnd = Math.min(bytes.byteLength, byteStart + GLB_CHUNK_BYTES);
      const b64 = uint8ToBase64(bytes.subarray(byteStart, byteEnd));
      const chunkPath = `characterModels/${characterId}/chunks/${idx}`;
      promises.push(
        setDoc(doc(db, 'characterModels', characterId, 'chunks', String(idx)), {
          index: idx,
          version,
          data: b64,
          updatedByUid,
          updatedAt: serverTimestamp(),
        })
          .then(() => {
            completed += 1;
            onProgress?.(Math.min(94, Math.round((completed / (chunkCount + 1)) * 100)));
          })
          .catch((err) => handleFirestoreError(err, OperationType.WRITE, chunkPath)),
      );
    }
    await Promise.all(promises);
  }

  // Commit metadata last so players never read half-uploaded chunks
  const metaPath = `characterModels/${characterId}`;
  try {
    await setDoc(doc(db, 'characterModels', characterId), {
      characterId,
      fileName: safeFileName,
      sizeBytes: bytes.byteLength,
      chunkCount,
      version,
      hasSkeleton,
      boneCount: safeBoneCount,
      updatedByUid,
      updatedByName: safeUpdaterName,
      updatedAt: serverTimestamp(),
    });
    clearFirestoreWriteQuotaExceeded();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, metaPath);
  }

  // Best-effort cleanup of any trailing chunks if the previous model had more chunks
  for (let staleIdx = chunkCount; staleIdx < oldChunkCount; staleIdx++) {
    if (isFirestoreWriteQuotaExceeded()) break;
    deleteDoc(doc(db, 'characterModels', characterId, 'chunks', String(staleIdx))).catch((err) => {
      if (isQuotaError(err)) markFirestoreQuotaExceededFromError(err);
    });
  }

  onProgress?.(100);
  return {
    characterId,
    fileName: safeFileName,
    sizeBytes: bytes.byteLength,
    chunkCount,
    version,
    hasSkeleton,
    boneCount: safeBoneCount,
    updatedByUid,
    updatedByName: safeUpdaterName,
  };
}

export async function deleteCloudCharacterModel(characterId: GlbSlotId): Promise<void> {
  const path = `characterModels/${characterId}`;
  try {
    const chunksSnap = await getDocs(
      query(collection(db, 'characterModels', characterId, 'chunks'), limit(60)),
    );
    await Promise.all(chunksSnap.docs.map((d) => deleteDoc(d.ref).catch(() => {})));
    await deleteDoc(doc(db, 'characterModels', characterId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

