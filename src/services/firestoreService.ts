import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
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
} from '../firebase';
import { isSafeHttpsMediaUrl, normalizeMediaUrl } from '../game/mediaUrl';
import {
  AD_DISPLAY_MS,
  AdminEmailEntry,
  calculatePlatformFeeUsd,
  CharacterId,
  ContentReport,
  DEFAULT_PAYPAL_SETTINGS,
  getCountryOption,
  isAdExpired,
  isPlayerAccountFrozen,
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
  const normalized = normalizeMediaUrl(url || '');
  if (!normalized) return '';
  return isSafeHttpsMediaUrl(normalized) ? normalized : '';
}

function normalizeProfile(raw: Partial<PlayerProfile> & { uid: string }): PlayerProfile {
  return {
    uid: raw.uid,
    displayName: raw.displayName || 'Arkan Fighter',
    countryCode: raw.countryCode || 'US',
    countryName: raw.countryName || 'United States',
    points: raw.points ?? 0,
    wins: raw.wins ?? 0,
    losses: raw.losses ?? 0,
    kos: raw.kos ?? 0,
    limbsBroken: raw.limbsBroken ?? 0,
    headshotsLanded: raw.headshotsLanded ?? 0,
    adSlotPriceUsd: roundUsd(raw.adSlotPriceUsd ?? 50) || 50,
    paymentLink: raw.paymentLink || '',
    flagImageUrl: raw.flagImageUrl || '',
    flagStatus: raw.flagStatus || 'active',
    entranceSongUrl: raw.entranceSongUrl || '',
    entranceSongTitle: raw.entranceSongTitle || 'Arkan Arena Walkout',
    songStatus: raw.songStatus || 'active',
    subscriptionDueUsd: roundUsd(raw.subscriptionDueUsd ?? 0),
    subscriptionDueAt: raw.subscriptionDueAt ?? null,
    subscriptionStatus: raw.subscriptionStatus || 'clear',
    subscriptionPaymentNote: raw.subscriptionPaymentNote || '',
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
    imageUrl: raw.imageUrl || '',
    linkUrl: raw.linkUrl || '',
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

function getCachedPlayerProfile(uid: string): PlayerProfile | null {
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

function buildMissingLegacyPlayerPatch(
  raw: Record<string, unknown>,
): Record<string, unknown> | null {
  const patch: Record<string, unknown> = {};
  if (!('displayName' in raw) || typeof raw.displayName !== 'string' || !raw.displayName.trim()) {
    patch.displayName = 'Arkan Fighter';
  }
  if (!('countryCode' in raw) || typeof raw.countryCode !== 'string' || !/^[A-Z]{2}$/.test(raw.countryCode)) {
    patch.countryCode = 'US';
  }
  if (!('countryName' in raw) || typeof raw.countryName !== 'string' || raw.countryName.trim().length < 2) {
    patch.countryName = 'United States';
  }
  if (!('points' in raw) || typeof raw.points !== 'number') patch.points = 0;
  if (!('wins' in raw) || typeof raw.wins !== 'number') patch.wins = 0;
  if (!('losses' in raw) || typeof raw.losses !== 'number') patch.losses = 0;
  if (!('kos' in raw) || typeof raw.kos !== 'number') patch.kos = 0;
  if (!('limbsBroken' in raw) || typeof raw.limbsBroken !== 'number') patch.limbsBroken = 0;
  if (!('headshotsLanded' in raw) || typeof raw.headshotsLanded !== 'number') patch.headshotsLanded = 0;
  if (!('adSlotPriceUsd' in raw) || typeof raw.adSlotPriceUsd !== 'number') patch.adSlotPriceUsd = 50;
  if (!('paymentLink' in raw) || typeof raw.paymentLink !== 'string') patch.paymentLink = '';
  if (!('flagImageUrl' in raw) || typeof raw.flagImageUrl !== 'string') patch.flagImageUrl = '';
  if (!('flagStatus' in raw)) patch.flagStatus = 'active';
  if (!('entranceSongUrl' in raw) || typeof raw.entranceSongUrl !== 'string') patch.entranceSongUrl = '';
  if (!('entranceSongTitle' in raw) || typeof raw.entranceSongTitle !== 'string') {
    patch.entranceSongTitle = 'Arkan Arena Walkout';
  }
  if (!('songStatus' in raw)) patch.songStatus = 'active';
  if (!('subscriptionDueUsd' in raw) || typeof raw.subscriptionDueUsd !== 'number') {
    patch.subscriptionDueUsd = 0;
  }
  if (!('subscriptionDueAt' in raw)) patch.subscriptionDueAt = null;
  if (!('subscriptionStatus' in raw)) patch.subscriptionStatus = 'clear';
  if (!('subscriptionPaymentNote' in raw) || typeof raw.subscriptionPaymentNote !== 'string') {
    patch.subscriptionPaymentNote = '';
  }
  if (!('createdAt' in raw) || raw.createdAt == null) patch.createdAt = serverTimestamp();

  if (Object.keys(patch).length === 0) return null;
  patch.updatedAt = serverTimestamp();
  return patch;
}

export async function ensurePlayerProfile(user: User): Promise<PlayerProfile> {
  if (isFirestoreReadQuotaExceeded()) {
    return buildFallbackProfileFromUser(user);
  }

  const publicRef = doc(db, 'players', user.uid);
  const privateRef = doc(db, 'playersPrivate', user.uid);

  try {
    const snap = await getDoc(publicRef);
    clearFirestoreReadQuotaExceeded();

    if (snap.exists()) {
      const rawData = snap.data() as Partial<PlayerProfile> & { uid: string };
      const profile = normalizeProfile(rawData);

      // One-time backfill of any missing schema fields on legacy player docs
      const legacyPatch = buildMissingLegacyPlayerPatch(rawData as unknown as Record<string, unknown>);
      if (legacyPatch && !isFirestoreWriteQuotaExceeded() && user.emailVerified) {
        await updateDoc(publicRef, legacyPatch)
          .then(() => clearFirestoreWriteQuotaExceeded())
          .catch((err) => {
            if (isQuotaError(err)) markFirestoreQuotaExceededFromError(err);
          });
      }

      // Only write back on profile load when freezing an overdue unpaid subscription
      const dueMs = timestampToMillis(profile.subscriptionDueAt);
      const shouldFreeze =
        profile.subscriptionStatus === 'due' &&
        profile.subscriptionDueUsd > 0 &&
        dueMs !== null &&
        dueMs < Date.now();

      if (shouldFreeze) {
        profile.subscriptionStatus = 'frozen';
        if (!isFirestoreWriteQuotaExceeded() && user.emailVerified) {
          await updateDoc(publicRef, {
            subscriptionStatus: 'frozen',
            updatedAt: serverTimestamp(),
          })
            .then(() => clearFirestoreWriteQuotaExceeded())
            .catch((err) => {
              if (isQuotaError(err)) markFirestoreQuotaExceededFromError(err);
            });
        }
      }

      // Sync private doc at most once per browser (persisted in localStorage) unless missing
      const privKey = `${PRIV_SYNC_PREFIX}${user.uid}`;
      let privAlreadySynced = false;
      try {
        privAlreadySynced = localStorage.getItem(privKey) === '1';
      } catch {
        privAlreadySynced = false;
      }

      if (!privAlreadySynced && !isFirestoreWriteQuotaExceeded() && user.emailVerified) {
        const privSnap = await getDoc(privateRef).catch((err) => {
          if (isQuotaError(err)) markFirestoreQuotaExceededFromError(err);
          return null;
        });
        if (privSnap && !privSnap.exists() && !isFirestoreWriteQuotaExceeded()) {
          await setDoc(privateRef, {
            uid: user.uid,
            email: (user.email || 'user@arkan.local').slice(0, 160),
            photoURL: sanitizeOptionalHttpsUrl(user.photoURL || ''),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
            .then(() => clearFirestoreWriteQuotaExceeded())
            .catch((err) => {
              if (isQuotaError(err)) markFirestoreQuotaExceededFromError(err);
            });
        }
        if (privSnap) {
          try {
            localStorage.setItem(privKey, '1');
          } catch {
            // Ignore storage issues
          }
        }
      }

      saveCachedPlayerProfile(profile);
      return profile;
    }

    if (isFirestoreWriteQuotaExceeded()) {
      return buildFallbackProfileFromUser(user);
    }

    const defaultName =
      (user.displayName || 'Arkan Fighter').trim().slice(0, 40) || 'Arkan Fighter';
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
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(publicRef, newProfile);
    clearFirestoreWriteQuotaExceeded();
    await setDoc(privateRef, {
      uid: user.uid,
      email: (user.email || 'user@arkan.local').slice(0, 160),
      photoURL: sanitizeOptionalHttpsUrl(user.photoURL || ''),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }).catch((err) => {
      if (isQuotaError(err)) markFirestoreQuotaExceededFromError(err);
    });

    try {
      localStorage.setItem(`${PRIV_SYNC_PREFIX}${user.uid}`, '1');
    } catch {
      // Ignore storage issues
    }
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
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in with Google before saving your fighter profile.');
  }
  if (currentUser.uid !== uid) {
    throw new Error('Signed-in account mismatch. Please refresh and sign in again.');
  }
  if (!currentUser.emailVerified) {
    throw new Error(
      'Your Google account email must be verified before saving cloud profile changes.',
    );
  }

  const ref = doc(db, 'players', uid);
  const country = getCountryOption(updates.countryCode);
  const safePaymentLink = sanitizeOptionalHttpsUrl(updates.paymentLink);
  const safeFlag = sanitizeOptionalHttpsUrl(updates.flagImageUrl);
  const safeSong = sanitizeOptionalHttpsUrl(updates.entranceSongUrl);
  const rawPrice = Number(updates.adSlotPriceUsd);
  const safePrice = Number.isFinite(rawPrice)
    ? Math.min(100000, Math.max(1, roundUsd(rawPrice)))
    : 50;
  const safeName = updates.displayName.trim().slice(0, 40) || 'Arkan Fighter';
  const safeTitle = updates.entranceSongTitle.trim().slice(0, 60) || 'Arkan Arena Walkout';

  const buildLocalUpdated = (): PlayerProfile => {
    const base = getCachedPlayerProfile(uid) ?? normalizeProfile({ uid });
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
    });
    saveCachedPlayerProfile(next);
    return next;
  };

  if (isFirestoreWriteQuotaExceeded()) {
    return buildLocalUpdated();
  }

  try {
    const existingSnap = await getDoc(ref).catch((err) => {
      if (isQuotaError(err)) {
        markFirestoreQuotaExceededFromError(err);
        return null;
      }
      return null;
    });

    if (existingSnap && !existingSnap.exists()) {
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
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(ref, createdProfile);
      clearFirestoreWriteQuotaExceeded();
      const normalized = normalizeProfile({
        ...createdProfile,
        createdAt: undefined,
        updatedAt: undefined,
      });
      saveCachedPlayerProfile(normalized);
      return normalized;
    }

    if (existingSnap?.exists()) {
      const raw = existingSnap.data() as Record<string, unknown>;
      const curProfile = normalizeProfile({ ...(raw as Partial<PlayerProfile>), uid });
      if (isPlayerAccountFrozen(curProfile)) {
        throw new Error(
          'Your account is frozen pending your 20% monthly subscription payment. Settle it in Sponsor Ads Control before saving profile edits.',
        );
      }
      const legacyPatch = buildMissingLegacyPlayerPatch(raw);
      if (legacyPatch) {
        await updateDoc(ref, legacyPatch);
      }
    }

    await updateDoc(ref, {
      displayName: safeName,
      countryCode: country.code,
      countryName: country.name,
      adSlotPriceUsd: safePrice,
      paymentLink: safePaymentLink,
      flagImageUrl: safeFlag,
      entranceSongUrl: safeSong,
      entranceSongTitle: safeTitle,
      updatedAt: serverTimestamp(),
    });
    clearFirestoreWriteQuotaExceeded();
    const updated = await getDoc(ref).catch(() => null);
    if (updated?.exists()) {
      const normalized = normalizeProfile(updated.data() as PlayerProfile);
      saveCachedPlayerProfile(normalized);
      return normalized;
    }
    return buildLocalUpdated();
  } catch (err) {
    if (isQuotaError(err)) {
      markFirestoreQuotaExceededFromError(err);
      return buildLocalUpdated();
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
  const ref = doc(db, 'players', uid);
  try {
    const snap = await getDoc(ref);
    clearFirestoreReadQuotaExceeded();
    if (!snap.exists()) return null;
    const cur = normalizeProfile(snap.data() as PlayerProfile);
    if (isPlayerAccountFrozen(cur)) return cur;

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

    const nextProfile: PlayerProfile = {
      ...cur,
      points: Math.min(1000000, (cur.points || 0) + ptsEarned),
      wins: Math.min(100000, (cur.wins || 0) + addWins),
      losses: Math.min(100000, (cur.losses || 0) + addLosses),
      kos: Math.min(500000, (cur.kos || 0) + addKos),
      limbsBroken: Math.min(500000, (cur.limbsBroken || 0) + addLimbs),
      headshotsLanded: Math.min(500000, (cur.headshotsLanded || 0) + addHeadshots),
    };

    await updateDoc(ref, {
      points: nextProfile.points,
      wins: nextProfile.wins,
      losses: nextProfile.losses,
      kos: nextProfile.kos,
      limbsBroken: nextProfile.limbsBroken,
      headshotsLanded: nextProfile.headshotsLanded,
      updatedAt: serverTimestamp(),
    });
    clearFirestoreWriteQuotaExceeded();
    saveCachedPlayerProfile(nextProfile);
    return nextProfile;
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
    const snap = await getDocs(q);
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
    const [adsSnap, frozenPlayersSnap] = await Promise.all([
      getDocs(query(collection(db, 'sponsoredAds'), where('status', '==', 'active'), limit(35))),
      getDocs(query(collection(db, 'players'), where('subscriptionStatus', '==', 'frozen'), limit(50))),
    ]);
    clearFirestoreReadQuotaExceeded();

    const frozenUids = new Set<string>();
    for (const d of frozenPlayersSnap.docs) {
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
  const ref = doc(db, 'players', uid);
  try {
    await updateDoc(ref, {
      subscriptionStatus: 'payment_sent',
      subscriptionPaymentNote:
        paymentNote.trim().slice(0, 120) || 'Monthly 20% platform subscription paid',
      updatedAt: serverTimestamp(),
    });
    const refreshed = await getDoc(ref);
    return normalizeProfile(refreshed.data() as PlayerProfile);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `players/${uid}`);
  }
}

export async function adminConfirmSubscriptionPaid(uid: string): Promise<void> {
  const ref = doc(db, 'players', uid);
  try {
    await updateDoc(ref, {
      subscriptionDueUsd: 0,
      subscriptionDueAt: null,
      subscriptionStatus: 'clear',
      subscriptionPaymentNote: '',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `players/${uid}`);
  }
}

export async function adminSetAccountFreeze(uid: string, frozen: boolean): Promise<void> {
  const ref = doc(db, 'players', uid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const cur = normalizeProfile(snap.data() as PlayerProfile);
    await updateDoc(ref, {
      subscriptionStatus: frozen ? 'frozen' : cur.subscriptionDueUsd > 0 ? 'due' : 'clear',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `players/${uid}`);
  }
}

export async function fetchBillingAccounts(): Promise<PlayerProfile[]> {
  if (isFirestoreReadQuotaExceeded()) {
    return [];
  }
  try {
    const q = query(collection(db, 'players'), limit(100));
    const snap = await getDocs(q);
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
    const emailSnap = await getDoc(doc(db, 'adminEmails', normalized));
    clearFirestoreReadQuotaExceeded();
    if (emailSnap.exists()) return true;
  } catch (err) {
    if (isQuotaError(err)) {
      markFirestoreQuotaExceededFromError(err);
      return false;
    }
  }

  try {
    const uidSnap = await getDoc(doc(db, 'admins', user.uid));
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
  characterId: CharacterId;
  fileName: string;
  sizeBytes: number;
  chunkCount: number;
  version: number;
  hasSkeleton: boolean;
  boneCount: number;
  updatedByUid: string;
  updatedByName: string;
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
    const q = query(collection(db, 'characterModels'), limit(10));
    const snap = await getDocs(q);
    clearFirestoreReadQuotaExceeded();
    return snap.docs.map((d) => {
      const raw = d.data() as Partial<CloudCharacterModelMeta>;
      return {
        characterId: (raw.characterId || d.id) as CharacterId,
        fileName: raw.fileName || `${d.id}.glb`,
        sizeBytes: Number(raw.sizeBytes || 0),
        chunkCount: Number(raw.chunkCount || 0),
        version: Number(raw.version || 0),
        hasSkeleton: Boolean(raw.hasSkeleton),
        boneCount: Number(raw.boneCount || 0),
        updatedByUid: raw.updatedByUid || '',
        updatedByName: raw.updatedByName || 'Admin',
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
  characterId: CharacterId;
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
      boneCount,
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
    boneCount,
    updatedByUid,
    updatedByName: safeUpdaterName,
  };
}

export async function deleteCloudCharacterModel(characterId: CharacterId): Promise<void> {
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

