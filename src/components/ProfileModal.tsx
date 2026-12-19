import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  User,
  Flag,
  Music,
  DollarSign,
  Save,
  Volume2,
  Square,
  ShieldAlert,
  Link2,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';
import {
  COUNTRIES,
  ENTRANCE_ANTHEM_PRESETS,
  getPlayerFreezeRemainingLabel,
  isPlayerAccountBlocked,
  isPlayerAccountFrozen,
  isPlayerAdminFrozen,
  PlayerProfile,
  roundUsd,
  timestampToMillis,
} from '../game/types';
import { EntranceAudioStatus, soundEngine } from '../game/audio';
import {
  formatPaymentLinkDisplay,
  normalizeFlexibleHttpsUrl,
  normalizePaymentAccountInput,
} from '../game/mediaUrl';
import {
  formatFriendlyFirestoreError,
  isSafeHttpsUrl,
  updatePlayerProfile,
} from '../services/firestoreService';
import { SafeMediaImage } from './SafeMediaImage';

function toEditablePaymentInput(rawUrl: string): string {
  const info = formatPaymentLinkDisplay(rawUrl || '');
  if (info.isPayPalEmail && info.paypalEmail) {
    return info.paypalEmail;
  }
  return rawUrl || '';
}

interface ProfileModalProps {
  profile: PlayerProfile;
  signedInEmail?: string | null;
  emailVerified?: boolean;
  syncError?: string | null;
  onRetryLoad?: () => Promise<void>;
  onProfileUpdated: (profile: PlayerProfile) => void;
  onNotify: (msg: string) => void;
  onClose: () => void;
}

export const ProfileModal: React.FC<ProfileModalProps> = ({
  profile,
  signedInEmail,
  emailVerified,
  syncError,
  onRetryLoad,
  onProfileUpdated,
  onNotify,
  onClose,
}) => {
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [countryCode, setCountryCode] = useState(profile.countryCode || 'US');
  const [adSlotPriceUsd, setAdSlotPriceUsd] = useState(String(profile.adSlotPriceUsd || 50));
  const [paymentLink, setPaymentLink] = useState(() =>
    toEditablePaymentInput(profile.paymentLink || ''),
  );
  const [flagImageUrl, setFlagImageUrl] = useState(profile.flagImageUrl || '');
  const [entranceSongUrl, setEntranceSongUrl] = useState(profile.entranceSongUrl || '');
  const [entranceSongTitle, setEntranceSongTitle] = useState(
    profile.entranceSongTitle || 'Arkan Arena Walkout',
  );
  const lastProfileKeyRef = useRef(
    [
      profile.uid,
      timestampToMillis(profile.updatedAt) ?? 0,
      profile.displayName,
      profile.countryCode || 'US',
      profile.adSlotPriceUsd || 50,
      profile.paymentLink || '',
      profile.flagImageUrl || '',
      profile.entranceSongUrl || '',
      profile.entranceSongTitle || 'Arkan Arena Walkout',
    ].join('|'),
  );

  useEffect(() => {
    const nextKey = [
      profile.uid,
      timestampToMillis(profile.updatedAt) ?? 0,
      profile.displayName,
      profile.countryCode || 'US',
      profile.adSlotPriceUsd || 50,
      profile.paymentLink || '',
      profile.flagImageUrl || '',
      profile.entranceSongUrl || '',
      profile.entranceSongTitle || 'Arkan Arena Walkout',
    ].join('|');
    if (nextKey === lastProfileKeyRef.current) return;
    lastProfileKeyRef.current = nextKey;
    setDisplayName(profile.displayName);
    setCountryCode(profile.countryCode || 'US');
    setAdSlotPriceUsd(String(profile.adSlotPriceUsd || 50));
    setPaymentLink(toEditablePaymentInput(profile.paymentLink || ''));
    setFlagImageUrl(profile.flagImageUrl || '');
    setEntranceSongUrl(profile.entranceSongUrl || '');
    setEntranceSongTitle(profile.entranceSongTitle || 'Arkan Arena Walkout');
  }, [profile]);

  const [saving, setSaving] = useState(false);
  const [retryingLoad, setRetryingLoad] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [previewStatusNote, setPreviewStatusNote] = useState<string | null>(null);
  const accountBlocked = isPlayerAccountBlocked(profile);
  const adminFrozen = isPlayerAdminFrozen(profile);
  const accountFrozen = isPlayerAccountFrozen(profile);
  const freezeRemaining = adminFrozen ? getPlayerFreezeRemainingLabel(profile) : null;

  const handleRetryCloudLoad = async () => {
    if (!onRetryLoad) return;
    setError(null);
    setRetryingLoad(true);
    try {
      await onRetryLoad();
    } finally {
      setRetryingLoad(false);
    }
  };

  const normalizedFlagPreview = normalizeFlexibleHttpsUrl(flagImageUrl);
  const normalizedSongPreview = normalizeFlexibleHttpsUrl(entranceSongUrl);
  const paymentLinkDisplay = formatPaymentLinkDisplay(paymentLink);

  const handlePreviewAudio = () => {
    if (previewPlaying) {
      soundEngine.stopEntranceMusic();
      setPreviewPlaying(false);
      setPreviewStatusNote(null);
      return;
    }
    setPreviewPlaying(true);
    setPreviewStatusNote('Loading audio…');
    soundEngine.playEntranceMusic(
      isSafeHttpsUrl(normalizedSongPreview) ? normalizedSongPreview : '',
      entranceSongTitle,
      7500,
      {
        onStatus: (status: EntranceAudioStatus) => {
          if (status === 'direct') {
            setPreviewStatusNote('Playing custom entrance audio link.');
          } else if (status === 'proxy') {
            setPreviewStatusNote('Playing custom audio cleanly via ARKAN media proxy.');
          } else if (status === 'synth') {
            setPreviewStatusNote(
              isSafeHttpsUrl(normalizedSongPreview)
                ? 'External link blocked or unsupported in browser — playing built-in championship anthem.'
                : 'Playing built-in championship anthem.',
            );
          } else if (status === 'ended') {
            setPreviewPlaying(false);
            setPreviewStatusNote(null);
          }
        },
      },
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!displayName.trim()) {
      setError('Fighter name cannot be empty.');
      return;
    }

    const normalizedPaymentLink = normalizePaymentAccountInput(paymentLink);
    if (paymentLink.trim() && !isSafeHttpsUrl(normalizedPaymentLink)) {
      setError('Enter a valid PayPal email, paypal.me/handle, or https:// payment link (under 500 chars).');
      return;
    }

    const normalizedFlagUrl = normalizeFlexibleHttpsUrl(flagImageUrl);
    if (flagImageUrl.trim() && !isSafeHttpsUrl(normalizedFlagUrl)) {
      setError('Custom flag picture URL must be a valid https:// link (under 500 chars).');
      return;
    }

    const normalizedSongUrl = normalizeFlexibleHttpsUrl(entranceSongUrl);
    if (entranceSongUrl.trim() && !isSafeHttpsUrl(normalizedSongUrl)) {
      setError('Custom entrance song URL must be a valid https:// link (under 500 chars).');
      return;
    }

    const numericPrice = roundUsd(Number(adSlotPriceUsd));
    if (!Number.isFinite(numericPrice) || numericPrice < 1 || numericPrice > 100000) {
      setError('Ad slot price must be between $1.00 and $100,000.00 USD.');
      return;
    }

    setSaving(true);
    try {
      const updated = await updatePlayerProfile(profile.uid, {
        displayName,
        countryCode,
        adSlotPriceUsd: numericPrice,
        paymentLink: normalizedPaymentLink,
        flagImageUrl: normalizedFlagUrl,
        entranceSongUrl: normalizedSongUrl,
        entranceSongTitle,
      });
      soundEngine.stopEntranceMusic();
      onProfileUpdated(updated);
      onNotify('Fighter profile, payment link, flag & entrance song saved!');
      onClose();
    } catch (err) {
      let friendly = 'Could not save profile changes. Please try again.';
      if (err instanceof Error) {
        let rawMsg = err.message;
        let emailVerified: boolean | null | undefined;
        try {
          const parsed = JSON.parse(err.message) as {
            error?: string;
            authInfo?: { emailVerified?: boolean | null };
          };
          if (parsed && typeof parsed.error === 'string') {
            rawMsg = parsed.error;
            emailVerified = parsed.authInfo?.emailVerified;
          }
        } catch {
          // Not JSON; keep err.message
        }
        if (rawMsg.toLowerCase().includes('permission')) {
          if (accountBlocked) {
            friendly = `Your account has been blocked by an Admin${profile.accountNote ? ` (${profile.accountNote})` : ''}. Profile edits are disabled.`;
          } else if (adminFrozen) {
            friendly = `Your account is frozen by an Admin${freezeRemaining ? ` (${freezeRemaining})` : ''}${profile.accountNote ? ` — ${profile.accountNote}` : ''}.`;
          } else if (accountFrozen && profile.subscriptionDueUsd > 0) {
            friendly = `Account frozen pending your $${profile.subscriptionDueUsd.toFixed(2)} monthly 20% fee. Settle it in Ads → Monthly 20% Billing first.`;
          } else if (emailVerified === false) {
            friendly =
              'Your Google account email is not marked as verified. Please verify your email in Google Account settings or sign in with a verified Google account.';
          } else {
            friendly = `Could not save profile changes (${rawMsg}). Please refresh or sign out and sign back in.`;
          }
        } else {
          friendly = formatFriendlyFirestoreError(err, 'Could not save profile changes. Please try again.');
        }
      }
      setError(friendly);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-white/14 bg-[#11151C] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
              <User className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-2xl font-bold tracking-wide text-white">
                Fighter Profile, Flag &amp; Entrance Song
              </h2>
              <p className="text-xs text-slate-400">
                Customize your country, sponsor ad price, 3D arena flag banner, and walkout/victory anthem
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              soundEngine.stopEntranceMusic();
              onClose();
            }}
            aria-label="Close profile"
            className="rounded-lg bg-[#1A202C] p-2 text-slate-300 hover:bg-[#252D3D] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSave} noValidate className="flex-1 space-y-4 overflow-y-auto p-5">
          {signedInEmail && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#0E1117] px-3 py-2 text-[11px] text-slate-300">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="truncate font-semibold text-white">{signedInEmail}</span>
                <span className="rounded bg-white/8 px-1.5 py-0.5 font-mono-nums text-[10px] text-slate-400">
                  ID: {profile.uid.slice(0, 10)}…
                </span>
                {emailVerified === false ? (
                  <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                    Email not verified
                  </span>
                ) : emailVerified === true ? (
                  <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                    Verified
                  </span>
                ) : null}
              </div>
              {onRetryLoad && (
                <button
                  type="button"
                  disabled={retryingLoad}
                  onClick={handleRetryCloudLoad}
                  className="inline-flex items-center gap-1 rounded bg-[#1A202C] px-2 py-1 text-[10px] font-semibold text-amber-300 hover:bg-[#252D3D] disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`h-3 w-3 ${retryingLoad ? 'animate-spin' : ''}`} />
                  {retryingLoad ? 'Syncing…' : 'Refresh'}
                </button>
              )}
            </div>
          )}

          {syncError && (
            <div className="flex flex-wrap items-start justify-between gap-2.5 rounded-xl border border-amber-500/45 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-100">
              <div className="flex items-start gap-2 min-w-0 flex-1">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                <div className="min-w-0">
                  <div className="font-semibold text-amber-300">Cloud Profile Sync Issue</div>
                  <p className="mt-0.5 text-[11px] text-amber-100/90 break-words">{syncError}</p>
                </div>
              </div>
              {onRetryLoad && (
                <button
                  type="button"
                  disabled={retryingLoad}
                  onClick={handleRetryCloudLoad}
                  className="shrink-0 rounded-lg bg-amber-500 px-3 py-1.5 text-[11px] font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50 cursor-pointer"
                >
                  {retryingLoad ? 'Retrying…' : 'Retry Cloud Load'}
                </button>
              )}
            </div>
          )}

          {accountFrozen && (
            <div className="flex items-start gap-2.5 rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <div>
                <div className="font-semibold text-red-300">
                  {accountBlocked
                    ? 'Account Blocked by Admin'
                    : adminFrozen
                      ? `Account Temporarily Frozen${freezeRemaining ? ` · ${freezeRemaining}` : ''}`
                      : 'Account Frozen — Monthly 20% Fee Due'}
                </div>
                <p className="mt-0.5 text-[11px] text-red-200/85">
                  {accountBlocked
                    ? `Profile updates are disabled until an Admin unblocks your account.${profile.accountNote ? ` Reason: "${profile.accountNote}"` : ''}`
                    : adminFrozen
                      ? `Profile updates are paused during this freeze.${profile.accountNote ? ` Reason: "${profile.accountNote}"` : ''}`
                      : 'Profile updates are paused until your 20% monthly platform subscription is paid in Sponsor Ads Control.'}
                </p>
              </div>
            </div>
          )}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Fighter Name
              </label>
              <input
                type="text"
                required
                maxLength={40}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full rounded-lg border border-white/12 bg-[#0E1117] px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Country (Shown on Champion Board)
              </label>
              <select
                value={countryCode}
                onChange={(e) => setCountryCode(e.target.value)}
                className="w-full rounded-lg border border-white/12 bg-[#0E1117] px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
              >
                {COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.flag} {c.name} ({c.code})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Ad Price & Payment Link */}
          <div className="rounded-xl border border-white/10 bg-[#151A24] p-4 space-y-3">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-400">
                <DollarSign className="h-4 w-4" />
                Your Sponsored Arena Ad Price &amp; Payment Link
              </div>
              <p className="mt-1 text-[11px] text-slate-400">
                Sponsors pay this exact price using your payment link below before you confirm and show their sign on 3D arena billboards.
              </p>
              <input
                type="number"
                min={1}
                max={100000}
                step="0.01"
                required
                value={adSlotPriceUsd}
                onChange={(e) => setAdSlotPriceUsd(e.target.value)}
                className="mt-2.5 w-40 rounded-lg border border-white/12 bg-[#0E1117] px-3 py-2 font-mono-nums text-sm font-bold text-emerald-400 focus:border-amber-400 focus:outline-none"
              />
            </div>

            <div className="border-t border-white/8 pt-3">
              <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-slate-200">
                <Link2 className="h-3.5 w-3.5 text-sky-400" />
                Your PayPal / Payment Account (PayPal Email, paypal.me/handle, or https:// link)
              </label>
              <input
                type="text"
                maxLength={500}
                value={paymentLink}
                onChange={(e) => setPaymentLink(e.target.value)}
                placeholder="name@paypal.com or paypal.me/yourname"
                className="w-full rounded-lg border border-white/12 bg-[#0E1117] px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-slate-400">
                You may use the same PayPal account across multiple fighter accounts — each account calculates and pays its own 20% platform fee independently.
              </p>
              {paymentLinkDisplay.href && (
                <a
                  href={paymentLinkDisplay.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-sky-400 hover:text-sky-300"
                >
                  Test Payment Account ({paymentLinkDisplay.label}) <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          </div>

          {/* Custom Flag Picture */}
          <div className="rounded-xl border border-white/10 bg-[#151A24] p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-amber-400">
                <Flag className="h-4 w-4" />
                Custom Flag Picture (Entrance &amp; Victory 3D Flagpole)
              </div>
              {profile.flagStatus !== 'active' && (
                <span className="inline-flex items-center gap-1 rounded bg-red-500/20 px-2 py-0.5 text-[10px] font-semibold text-red-300">
                  <ShieldAlert className="h-3 w-3" />
                  {profile.flagStatus === 'flagged' ? 'Under Admin Review' : 'Removed by Admin'}
                </span>
              )}
            </div>
            <p className="mt-1 text-[11px] text-slate-400">
              Paste any https:// image link (.png, .jpg, .webp, .svg, .gif, Giphy, Dropbox, Google Drive) for your personal or country flag banner. Must not contain nudity or bad language.
            </p>
            <input
              type="text"
              maxLength={500}
              value={flagImageUrl}
              onChange={(e) => setFlagImageUrl(e.target.value)}
              placeholder="https://example.com/my-flag.gif (optional)"
              className="mt-2.5 w-full rounded-lg border border-white/12 bg-[#0E1117] px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
            />
            {isSafeHttpsUrl(normalizedFlagPreview) && (
              <div className="mt-2.5 flex items-center gap-3">
                <SafeMediaImage
                  src={normalizedFlagPreview}
                  alt="Custom flag preview"
                  className="h-14 w-24 rounded-md border border-white/15 object-contain bg-[#0E1117]"
                />
                <span className="text-[11px] text-slate-400">
                  Displayed on your corner flagpole when you enter or win!
                </span>
              </div>
            )}
          </div>

          {/* Entrance Audio Song */}
          <div className="rounded-xl border border-white/10 bg-[#151A24] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-sky-400">
                <Music className="h-4 w-4" />
                Entrance &amp; Victory Audio Song
              </div>
              {profile.songStatus !== 'active' && (
                <span className="inline-flex items-center gap-1 rounded bg-red-500/20 px-2 py-0.5 text-[10px] font-semibold text-red-300">
                  <ShieldAlert className="h-3 w-3" />
                  {profile.songStatus === 'flagged' ? 'Under Admin Review' : 'Removed by Admin'}
                </span>
              )}
            </div>

            <div>
              <label className="mb-1 block text-[11px] text-slate-400">
                Built-In Martial Arts Walkout Anthem Preset
              </label>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {ENTRANCE_ANTHEM_PRESETS.map((preset) => {
                  const active = entranceSongTitle === preset.title && !entranceSongUrl.trim();
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setEntranceSongTitle(preset.title);
                        setEntranceSongUrl('');
                      }}
                      className={`rounded-lg border px-2.5 py-2 text-left text-xs cursor-pointer ${
                        active
                          ? 'border-sky-400 bg-sky-500/15 text-white'
                          : 'border-white/10 bg-[#0E1117] text-slate-300 hover:border-white/25'
                      }`}
                    >
                      <div className="font-semibold">{preset.title}</div>
                      <div className="text-[10px] text-slate-400">{preset.vibe}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">
                  Song Display Title
                </label>
                <input
                  type="text"
                  maxLength={60}
                  value={entranceSongTitle}
                  onChange={(e) => setEntranceSongTitle(e.target.value)}
                  className="w-full rounded-lg border border-white/12 bg-[#0E1117] px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">
                  Custom Audio File URL (https:// .mp3 / .ogg / .wav / .m4a / .aac / .flac / Dropbox / Drive)
                </label>
                <input
                  type="text"
                  maxLength={500}
                  value={entranceSongUrl}
                  onChange={(e) => setEntranceSongUrl(e.target.value)}
                  placeholder="https://example.com/walkout.mp3 (optional)"
                  className="w-full rounded-lg border border-white/12 bg-[#0E1117] px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handlePreviewAudio}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/35 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/25 cursor-pointer"
              >
                {previewPlaying ? (
                  <>
                    <Square className="h-3.5 w-3.5" /> Stop Preview
                  </>
                ) : (
                  <>
                    <Volume2 className="h-3.5 w-3.5" /> Test Entrance Audio
                  </>
                )}
              </button>
              {previewStatusNote && (
                <span className="text-[11px] text-slate-300">{previewStatusNote}</span>
              )}
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => {
                soundEngine.stopEntranceMusic();
                onClose();
              }}
              className="rounded-lg border border-white/12 bg-[#1A202C] px-4 py-2 text-xs font-medium text-slate-300 hover:bg-[#252D3D] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || accountFrozen}
              className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50 cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? 'Saving…' : 'Save Fighter Profile'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
