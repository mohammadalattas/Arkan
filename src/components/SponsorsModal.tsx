import React, { useEffect, useState } from 'react';
import {
  X,
  Megaphone,
  ExternalLink,
  Flag,
  CheckCircle2,
  XCircle,
  DollarSign,
  Send,
  RefreshCw,
  CalendarClock,
  ShieldAlert,
  CreditCard,
  Wallet,
} from 'lucide-react';
import {
  buildPayPalCheckoutUrl,
  calculateFighterNetUsd,
  calculatePlatformFeeUsd,
  DEFAULT_PAYPAL_SETTINGS,
  formatUsd,
  getAdRemainingDays,
  isAdExpired,
  isPlayerAccountFrozen,
  PayPalSettings,
  PlayerProfile,
  roundUsdCents,
  SponsoredAd,
  timestampToMillis,
} from '../game/types';
import { formatPaymentLinkDisplay, normalizeFlexibleHttpsUrl } from '../game/mediaUrl';
import { SafeMediaImage } from './SafeMediaImage';
import {
  createAdProposal,
  fetchActiveAds,
  fetchChampionRankings,
  fetchPayPalSettings,
  fetchUserAds,
  isSafeHttpsUrl,
  playerConfirmAdPayment,
  playerRespondToAd,
  sponsorMarkAdPaid,
  submitMonthlySubscriptionPayment,
} from '../services/firestoreService';

interface SponsorsModalProps {
  currentProfile: PlayerProfile | null;
  initialTargetPlayer?: PlayerProfile | null;
  initialTab?: 'live' | 'create' | 'deals' | 'billing';
  onSignIn: () => void;
  onProfileUpdated: (profile: PlayerProfile) => void;
  onAdsChanged: () => void;
  onReportAd: (ad: SponsoredAd) => void;
  onNotify: (msg: string) => void;
  onClose: () => void;
}

const STATUS_BADGE: Record<SponsoredAd['status'], { label: string; cls: string }> = {
  pending_player_approval: {
    label: '1. Waiting Fighter Agreement',
    cls: 'bg-amber-500/20 text-amber-300',
  },
  awaiting_payment: {
    label: '2. Fighter Agreed — Ready to Pay',
    cls: 'bg-sky-500/20 text-sky-300',
  },
  payment_sent: {
    label: '3. Paid — Waiting Fighter Confirm',
    cls: 'bg-purple-500/20 text-purple-300',
  },
  active: {
    label: 'LIVE ON 3D ARENA SIGNS',
    cls: 'bg-emerald-500/20 text-emerald-300',
  },
  declined: {
    label: 'Declined',
    cls: 'bg-slate-700 text-slate-300',
  },
  reported: {
    label: 'Reported — Pending Admin Review',
    cls: 'bg-red-500/20 text-red-300',
  },
  removed: {
    label: 'Removed by Admin',
    cls: 'bg-red-900/50 text-red-300',
  },
};

function formatDateShort(ts: unknown): string {
  const ms = timestampToMillis(ts);
  if (ms === null) return '—';
  return new Date(ms).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export const SponsorsModal: React.FC<SponsorsModalProps> = ({
  currentProfile,
  initialTargetPlayer,
  initialTab,
  onSignIn,
  onProfileUpdated,
  onAdsChanged,
  onReportAd,
  onNotify,
  onClose,
}) => {
  const [tab, setTab] = useState<'live' | 'create' | 'deals' | 'billing'>(
    initialTab ?? (initialTargetPlayer ? 'create' : 'live'),
  );
  const [liveAds, setLiveAds] = useState<SponsoredAd[]>([]);
  const [incoming, setIncoming] = useState<SponsoredAd[]>([]);
  const [outgoing, setOutgoing] = useState<SponsoredAd[]>([]);
  const [players, setPlayers] = useState<PlayerProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Proposal form state
  const [targetUid, setTargetUid] = useState<string>(initialTargetPlayer?.uid ?? '');
  const [brandName, setBrandName] = useState('');
  const [tagline, setTagline] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [paymentNotes, setPaymentNotes] = useState<Record<string, string>>({});
  const [subPayNote, setSubPayNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [paypalSettings, setPaypalSettings] = useState<PayPalSettings>(DEFAULT_PAYPAL_SETTINGS);

  const isFrozen = isPlayerAccountFrozen(currentProfile);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [active, ranked] = await Promise.all([
        fetchActiveAds(),
        fetchChampionRankings(),
      ]);
      setLiveAds(active);
      setPlayers(ranked);
      if (!targetUid && ranked.length > 0) {
        const firstOther = ranked.find((p) => p.uid !== currentProfile?.uid) ?? ranked[0];
        setTargetUid(firstOther.uid);
      }
      if (currentProfile) {
        const [mine, ppCfg] = await Promise.all([
          fetchUserAds(currentProfile.uid),
          fetchPayPalSettings(),
        ]);
        setIncoming(mine.incoming);
        setOutgoing(mine.outgoing);
        setPaypalSettings(ppCfg);
      }
    } catch {
      onNotify('Could not load sponsor billboard data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    currentProfile?.uid,
    currentProfile?.adSlotPriceUsd,
    currentProfile?.paymentLink,
    currentProfile?.entranceSongTitle,
  ]);

  const rawTarget =
    players.find((p) => p.uid === targetUid) ?? initialTargetPlayer ?? null;
  const selectedTarget =
    rawTarget && currentProfile && rawTarget.uid === currentProfile.uid
      ? currentProfile
      : rawTarget;

  const handleSubmitProposal = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!currentProfile) {
      onSignIn();
      return;
    }
    if (!selectedTarget) {
      setFormError('Select a fighter to sponsor.');
      return;
    }
    if (isPlayerAccountFrozen(selectedTarget)) {
      setFormError('This fighter account is frozen until their monthly 20% subscription is paid.');
      return;
    }
    if (!brandName.trim()) {
      setFormError('Enter your brand or sponsor name.');
      return;
    }
    const normalizedImageUrl = normalizeFlexibleHttpsUrl(imageUrl);
    const normalizedLinkUrl = normalizeFlexibleHttpsUrl(linkUrl);
    if (!isSafeHttpsUrl(normalizedImageUrl)) {
      setFormError('Ad picture URL must be a valid https:// image link (under 500 chars).');
      return;
    }
    if (!isSafeHttpsUrl(normalizedLinkUrl)) {
      setFormError('Destination link must be a valid https:// URL.');
      return;
    }

    setBusyId('create');
    try {
      await createAdProposal({
        sponsorId: currentProfile.uid,
        sponsorName: currentProfile.displayName,
        targetPlayer: selectedTarget,
        brandName,
        tagline,
        imageUrl: normalizedImageUrl,
        linkUrl: normalizedLinkUrl,
      });
      setBrandName('');
      setTagline('');
      setImageUrl('');
      setLinkUrl('');
      onNotify(`Ad proposal sent to ${selectedTarget.displayName}! Waiting for their agreement.`);
      await loadAll();
      setTab('deals');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to send ad proposal.');
    } finally {
      setBusyId(null);
    }
  };

  const extractReadableError = (err: unknown, fallback: string): string => {
    if (!(err instanceof Error)) return fallback;
    let msg = err.message;
    try {
      const parsed = JSON.parse(err.message) as { error?: string };
      if (parsed && typeof parsed.error === 'string') {
        msg = parsed.error;
      }
    } catch {
      // Keep original message
    }
    return msg || fallback;
  };

  const handlePlayerRespond = async (ad: SponsoredAd, agree: boolean) => {
    if (isFrozen) {
      onNotify('Your account is frozen. Pay your 20% monthly subscription first.');
      setTab('billing');
      return;
    }
    setBusyId(ad.id);
    try {
      await playerRespondToAd(ad, agree);
      onNotify(
        agree
          ? 'You agreed to the ad! Waiting for sponsor payment.'
          : 'Ad proposal declined.',
      );
      await loadAll();
    } catch (err) {
      onNotify(extractReadableError(err, 'Failed to update ad status.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleSponsorPaid = async (ad: SponsoredAd) => {
    setBusyId(ad.id);
    try {
      await sponsorMarkAdPaid(ad, paymentNotes[ad.id] || '');
      onNotify('Marked as Paid! Waiting for the fighter to confirm receipt.');
      await loadAll();
    } catch (err) {
      onNotify(extractReadableError(err, 'Failed to mark payment.'));
    } finally {
      setBusyId(null);
    }
  };

  const handlePlayerConfirm = async (ad: SponsoredAd) => {
    if (!currentProfile) return;
    if (isFrozen) {
      onNotify('Your account is frozen. Pay your 20% monthly subscription to confirm ads.');
      setTab('billing');
      return;
    }
    setBusyId(ad.id);
    try {
      const updatedProfile = await playerConfirmAdPayment(ad, currentProfile.uid);
      onProfileUpdated(updatedProfile);
      const fee = calculatePlatformFeeUsd(ad.priceUsd);
      onNotify(
        `Confirmed! Ad is LIVE for 30 days. 20% platform subscription fee ($${fee.toFixed(2)}) added to your monthly bill.`,
      );
      await loadAll();
      onAdsChanged();
    } catch (err) {
      onNotify(extractReadableError(err, 'Failed to confirm payment.'));
    } finally {
      setBusyId(null);
    }
  };

  const handlePayMonthlySubscription = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentProfile) return;
    if ((currentProfile.subscriptionDueUsd || 0) <= 0) {
      onNotify('Your balance is $0.00 — no 20% fee payment is required.');
      return;
    }
    setBusyId('sub_pay');
    try {
      const updated = await submitMonthlySubscriptionPayment(currentProfile.uid, subPayNote);
      onProfileUpdated(updated);
      setSubPayNote('');
      onNotify('Monthly 20% subscription payment submitted! Admin confirmation will clear your balance & unfreeze your account.');
    } catch (err) {
      onNotify(extractReadableError(err, 'Could not submit monthly subscription payment.'));
    } finally {
      setBusyId(null);
    }
  };

  const confirmedIncoming = incoming.filter(
    (ad) => ad.status === 'active' || ad.confirmedAt !== null,
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-white/14 bg-[#11151C] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
              <Megaphone className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-2xl font-bold tracking-wide text-white">
                Arena Sponsor Billboards &amp; 20% Monthly Billing
              </h2>
              <p className="text-xs text-slate-400">
                Each confirmed ad displays for 1 month (30 days) · 20% of confirmed ad prices is billed monthly or account freezes
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadAll}
              className="flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#181D27] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-[#222938] cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5 text-amber-400" />
              Refresh
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close sponsor billboards"
              className="rounded-lg bg-[#1A202C] p-2 text-slate-300 hover:bg-[#252D3D] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 border-b border-white/10 bg-[#0E1117] px-5 py-2.5">
          {[
            { id: 'live' as const, label: `Live 30-Day Signs (${liveAds.length})` },
            { id: 'create' as const, label: 'Sponsor a Fighter' },
            {
              id: 'deals' as const,
              label: `My Ad Deals (${incoming.length + outgoing.length})`,
            },
            {
              id: 'billing' as const,
              label: `Monthly 20% Billing${
                currentProfile && currentProfile.subscriptionDueUsd > 0
                  ? ` ($${currentProfile.subscriptionDueUsd.toFixed(2)})`
                  : ''
              }`,
            },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                tab === t.id
                  ? t.id === 'billing' && isFrozen
                    ? 'bg-red-600 text-white'
                    : 'bg-amber-500 text-slate-950'
                  : t.id === 'billing' && isFrozen
                    ? 'bg-red-500/20 text-red-300 border border-red-500/40'
                    : 'bg-[#171C26] text-slate-300 hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5">
          {/* TAB 1: LIVE ARENA BILLBOARDS */}
          {tab === 'live' && (
            <div>
              {loading ? (
                <div className="py-12 text-center text-xs text-slate-400">
                  Loading live 3D arena billboards…
                </div>
              ) : liveAds.length === 0 ? (
                <div className="rounded-xl border border-white/10 bg-[#151A24] p-8 text-center">
                  <Megaphone className="mx-auto h-8 w-8 text-slate-500" />
                  <h3 className="mt-2 font-display text-lg font-bold text-white">
                    No Active Sponsored Billboards Yet
                  </h3>
                  <p className="mt-1 text-xs text-slate-400">
                    Confirmed ads display across all 3D arenas for 30 days (1 month) from confirmation.
                  </p>
                  <button
                    type="button"
                    onClick={() => setTab('create')}
                    className="mt-4 rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
                  >
                    Create First Ad Proposal
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                  {liveAds.map((ad) => {
                    const daysLeft = getAdRemainingDays(ad);
                    return (
                      <div
                        key={ad.id}
                        className="flex flex-col overflow-hidden rounded-xl border border-white/12 bg-[#151A24]"
                      >
                        <div className="aspect-[16/9] w-full bg-[#5e6a7c] overflow-hidden relative">
                          <SafeMediaImage
                            src={ad.imageUrl}
                            alt={ad.brandName}
                            className="h-full w-full object-contain bg-[#5e6a7c] p-1"
                          />
                          {daysLeft !== null && (
                            <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded bg-black/80 px-2 py-0.5 font-mono-nums text-[10px] font-semibold text-amber-300">
                              <CalendarClock className="h-3 w-3" />
                              {daysLeft}d left
                            </span>
                          )}
                        </div>
                        <div className="flex flex-1 flex-col justify-between p-3.5">
                          <div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-display text-lg font-bold text-white truncate">
                                {ad.brandName}
                              </span>
                              <span className="font-mono-nums text-xs font-bold text-emerald-400">
                                ${formatUsd(ad.priceUsd)}
                              </span>
                            </div>
                            {ad.tagline && (
                              <p className="mt-0.5 text-xs text-slate-300">{ad.tagline}</p>
                            )}
                            <p className="mt-1.5 text-[11px] text-slate-400">
                              Sponsoring{' '}
                              <span className="text-amber-300">{ad.targetPlayerName}</span>
                              {ad.expiresAt ? ` · Ends ${formatDateShort(ad.expiresAt)}` : ''}
                            </p>
                          </div>

                          <div className="mt-3 flex items-center justify-between gap-2 border-t border-white/8 pt-3">
                            {isSafeHttpsUrl(ad.linkUrl) ? (
                              <a
                                href={ad.linkUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-400 hover:text-amber-300"
                              >
                                Visit Link <ExternalLink className="h-3.5 w-3.5" />
                              </a>
                            ) : (
                              <span className="text-[11px] text-slate-500">No external link</span>
                            )}
                            <button
                              type="button"
                              onClick={() => onReportAd(ad)}
                              className="inline-flex items-center gap-1 rounded border border-red-500/35 bg-red-500/12 px-2.5 py-1 text-[11px] font-medium text-red-300 hover:bg-red-500/22 cursor-pointer"
                            >
                              <Flag className="h-3 w-3" />
                              Report Ad
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: CREATE AD PROPOSAL */}
          {tab === 'create' && (
            <div className="mx-auto max-w-2xl">
              {!currentProfile ? (
                <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-6 text-center">
                  <p className="text-xs text-slate-200">
                    Sign in with Google to send a sponsored billboard proposal to a fighter.
                  </p>
                  <button
                    type="button"
                    onClick={onSignIn}
                    className="mt-3 rounded-lg bg-amber-500 px-5 py-2.5 text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
                  >
                    Sign in with Google
                  </button>
                </div>
              ) : (
                <form
                  noValidate
                  onSubmit={handleSubmitProposal}
                  className="space-y-4 rounded-xl border border-white/12 bg-[#151A24] p-5"
                >
                  <div className="rounded-lg border border-amber-400/25 bg-[#0E1117] p-3 text-xs text-slate-300">
                    <strong className="text-amber-400">Terms:</strong> Each confirmed ad runs on
                    3D arena billboards for <strong>1 month (30 days)</strong>. No nudity or bad
                    language allowed. The platform bills the sponsored fighter <strong>20%</strong>{' '}
                    of confirmed ad revenue monthly.
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-300">
                      Select Sponsored Fighter (Price Set by Fighter)
                    </label>
                    <select
                      value={targetUid}
                      onChange={(e) => setTargetUid(e.target.value)}
                      className="w-full rounded-lg border border-white/12 bg-[#0E1117] px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                    >
                      {players.map((p) => (
                        <option key={p.uid} value={p.uid}>
                          {p.displayName} ({p.countryName}) — ${formatUsd(p.adSlotPriceUsd)} USD
                          {isPlayerAccountFrozen(p) ? ' [FROZEN]' : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  {selectedTarget && (
                    <div className="space-y-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-slate-200">
                          1-Month Ad Price for{' '}
                          <strong className="text-white">{selectedTarget.displayName}</strong>:
                        </span>
                        <div className="flex flex-wrap items-center gap-2.5 font-mono-nums">
                          <span className="text-base font-bold text-emerald-400">
                            ${formatUsd(selectedTarget.adSlotPriceUsd)} USD
                          </span>
                          <span className="text-[11px] text-slate-300">
                            (Fighter 80%: ${calculateFighterNetUsd(selectedTarget.adSlotPriceUsd).toFixed(2)} · 20% fee: $
                            {calculatePlatformFeeUsd(selectedTarget.adSlotPriceUsd).toFixed(2)})
                          </span>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-emerald-500/20 pt-2 text-[11px]">
                        <span className="text-slate-300">Fighter Payment Account:</span>
                        {(() => {
                          const targetPay = formatPaymentLinkDisplay(selectedTarget.paymentLink, {
                            amountUsd: selectedTarget.adSlotPriceUsd,
                            itemName: `Ad Slot - ${selectedTarget.displayName} (${selectedTarget.uid.slice(0, 8)})`,
                          });
                          return targetPay.href ? (
                            <a
                              href={targetPay.href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-semibold text-sky-300 hover:text-sky-200 underline break-all"
                            >
                              {targetPay.label}
                              <ExternalLink className="h-3 w-3 shrink-0" />
                            </a>
                          ) : (
                            <span className="text-amber-300">
                              Fighter hasn&apos;t added a PayPal / payment account in Profile yet
                            </span>
                          );
                        })()}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-300">
                        Brand / Sign Title
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={40}
                        value={brandName}
                        onChange={(e) => setBrandName(e.target.value)}
                        placeholder="Arkan Fight Gear"
                        className="w-full rounded-lg border border-white/12 bg-[#0E1117] px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-300">
                        Short Tagline (Optional)
                      </label>
                      <input
                        type="text"
                        maxLength={80}
                        value={tagline}
                        onChange={(e) => setTagline(e.target.value)}
                        placeholder="Official Championship Gloves"
                        className="w-full rounded-lg border border-white/12 bg-[#0E1117] px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-300">
                      Ad Banner Picture / GIF URL (https://)
                    </label>
                    <input
                      type="text"
                      maxLength={500}
                      value={imageUrl}
                      onChange={(e) => setImageUrl(e.target.value)}
                      placeholder="https://example.com/banner.gif (.png, .jpg, .webp, .svg, .gif, Giphy, Drive, Dropbox)"
                      className="w-full rounded-lg border border-white/12 bg-[#0E1117] px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-300">
                      Destination Website Link (https://)
                    </label>
                    <input
                      type="text"
                      maxLength={500}
                      value={linkUrl}
                      onChange={(e) => setLinkUrl(e.target.value)}
                      placeholder="https://example.com"
                      className="w-full rounded-lg border border-white/12 bg-[#0E1117] px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                    />
                  </div>

                  {(() => {
                    const previewUrl = normalizeFlexibleHttpsUrl(imageUrl);
                    const isImgur = /(^|\.)imgur\.com$/i.test(
                      (() => {
                        try {
                          return new URL(previewUrl).hostname;
                        } catch {
                          return '';
                        }
                      })(),
                    );
                    return isSafeHttpsUrl(previewUrl) ? (
                      <div className="overflow-hidden rounded-lg border border-white/12 bg-[#0E1117]">
                        <div className="px-3 py-1.5 text-[11px] text-slate-400">Banner Preview</div>
                        <SafeMediaImage
                          src={previewUrl}
                          alt="Ad banner preview"
                          className="h-36 w-full object-contain bg-[#5e6a7c] p-1"
                        />
                        {isImgur && (
                          <div className="border-t border-white/10 px-3 py-1.5 text-[11px] text-amber-200/90">
                            Tip: Imgur blocks some regions and non-direct album links (/a/...). If this preview does not show, use a direct .png, .gif, or .webp link from Postimages, Cloudinary, Dropbox, Drive, or GitHub.
                          </div>
                        )}
                      </div>
                    ) : null;
                  })()}

                  {formError && (
                    <div className="rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                      {formError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={busyId === 'create'}
                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-amber-500 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50 cursor-pointer"
                  >
                    <Send className="h-4 w-4" />
                    Step 1: Send Picture &amp; Link to Fighter for Agreement
                  </button>
                </form>
              )}
            </div>
          )}

          {/* TAB 3: MY AD DEALS */}
          {tab === 'deals' && (
            <div className="space-y-6">
              {!currentProfile ? (
                <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-6 text-center">
                  <p className="text-xs text-slate-200">
                    Sign in with Google to manage incoming fighter sponsorships and outgoing ad proposals.
                  </p>
                  <button
                    type="button"
                    onClick={onSignIn}
                    className="mt-3 rounded-lg bg-amber-500 px-5 py-2.5 text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
                  >
                    Sign in with Google
                  </button>
                </div>
              ) : (
                <>
                  {/* Incoming Deals */}
                  <div>
                    <h3 className="mb-2.5 text-xs font-semibold tracking-wide text-amber-400">
                      Incoming Sponsorship Requests for Your Account ({incoming.length})
                    </h3>
                    {incoming.length === 0 ? (
                      <div className="rounded-lg border border-white/10 bg-[#151A24] p-4 text-xs text-slate-400">
                        No sponsors have sent requests to your fighter slot yet. Set your ad slot price in Profile!
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {incoming.map((ad) => {
                          const expired = isAdExpired(ad);
                          const badge = expired
                            ? { label: 'Expired (1-Month Window Ended)', cls: 'bg-slate-700 text-slate-300' }
                            : STATUS_BADGE[ad.status];
                          const daysLeft = getAdRemainingDays(ad);
                          const fee = calculatePlatformFeeUsd(ad.priceUsd);
                          return (
                            <div
                              key={ad.id}
                              className="flex flex-col gap-3 rounded-xl border border-white/12 bg-[#151A24] p-4 sm:flex-row sm:items-center"
                            >
                              <SafeMediaImage
                                src={ad.imageUrl}
                                alt={ad.brandName}
                                className="h-20 w-36 shrink-0 rounded-lg border border-white/15 object-contain bg-[#5e6a7c] p-1"
                              />
                              <div className="flex-1 min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-display text-lg font-bold text-white">
                                    {ad.brandName}
                                  </span>
                                  <span className="font-mono-nums text-xs font-bold text-emerald-400">
                                    ${formatUsd(ad.priceUsd)} USD
                                  </span>
                                  <span className="font-mono-nums text-[11px] text-amber-300">
                                    (Net ${calculateFighterNetUsd(ad.priceUsd).toFixed(2)} · 20% fee: ${fee.toFixed(2)})
                                  </span>
                                  <span className={`rounded px-2 py-0.5 text-[10px] font-semibold ${badge.cls}`}>
                                    {badge.label}
                                  </span>
                                </div>
                                <div className="mt-0.5 text-xs text-slate-300">
                                  From Sponsor: <strong>{ad.sponsorName}</strong> · Link:{' '}
                                  <a
                                    href={ad.linkUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-amber-400 underline"
                                  >
                                    {ad.linkUrl}
                                  </a>
                                </div>
                                {Boolean(ad.expiresAt) && !expired && (
                                  <div className="mt-1 text-[11px] text-emerald-300">
                                    Active 1-month window: expires {formatDateShort(ad.expiresAt)}
                                    {daysLeft !== null ? ` (${daysLeft} days left)` : ''}
                                  </div>
                                )}
                                {ad.paymentNote && (
                                  <div className="mt-1 text-[11px] text-purple-300">
                                    Payment note: {ad.paymentNote}
                                  </div>
                                )}
                                <div className="mt-1 text-[11px] text-slate-400">
                                  Your Payment Account:{' '}
                                  {(() => {
                                    const myPay = formatPaymentLinkDisplay(currentProfile.paymentLink);
                                    return myPay.href ? (
                                      <a
                                        href={myPay.href}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-sky-400 underline break-all"
                                      >
                                        {myPay.label}
                                      </a>
                                    ) : (
                                      <span className="text-amber-300">
                                        Not set — add your PayPal email or payment link in Profile
                                      </span>
                                    );
                                  })()}
                                </div>
                              </div>

                              <div className="flex shrink-0 items-center gap-2">
                                {ad.status === 'pending_player_approval' && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={busyId === ad.id}
                                      onClick={() => handlePlayerRespond(ad, true)}
                                      className="flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 cursor-pointer"
                                    >
                                      <CheckCircle2 className="h-3.5 w-3.5" />
                                      Agree
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busyId === ad.id}
                                      onClick={() => handlePlayerRespond(ad, false)}
                                      className="flex items-center gap-1 rounded-lg border border-red-500/40 bg-red-500/15 px-3 py-2 text-xs font-semibold text-red-300 hover:bg-red-500/25 cursor-pointer"
                                    >
                                      <XCircle className="h-3.5 w-3.5" />
                                      Decline
                                    </button>
                                  </>
                                )}
                                {ad.status === 'payment_sent' && (
                                  <button
                                    type="button"
                                    disabled={busyId === ad.id}
                                    onClick={() => handlePlayerConfirm(ad)}
                                    className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
                                  >
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                    Confirm (1 Month · +${fee.toFixed(2)} Fee)
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Outgoing Deals */}
                  <div>
                    <h3 className="mb-2.5 text-xs font-semibold tracking-wide text-amber-400">
                      Outgoing Sponsorship Proposals You Sent ({outgoing.length})
                    </h3>
                    {outgoing.length === 0 ? (
                      <div className="rounded-lg border border-white/10 bg-[#151A24] p-4 text-xs text-slate-400">
                        You haven&apos;t sponsored any fighter billboards yet.
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {outgoing.map((ad) => {
                          const expired = isAdExpired(ad);
                          const badge = expired
                            ? { label: 'Expired (1-Month Window Ended)', cls: 'bg-slate-700 text-slate-300' }
                            : STATUS_BADGE[ad.status];
                          const targetFighter = players.find((p) => p.uid === ad.targetPlayerId);
                          const fighterPayDisplay = formatPaymentLinkDisplay(
                            targetFighter?.paymentLink || '',
                            {
                              amountUsd: ad.priceUsd,
                              itemName: `${ad.brandName} - ${ad.targetPlayerName} (${ad.targetPlayerId.slice(0, 8)})`,
                            },
                          );
                          return (
                            <div
                              key={ad.id}
                              className="flex flex-col gap-3 rounded-xl border border-white/12 bg-[#151A24] p-4 sm:flex-row sm:items-center"
                            >
                              <SafeMediaImage
                                src={ad.imageUrl}
                                alt={ad.brandName}
                                className="h-20 w-36 shrink-0 rounded-lg border border-white/15 object-contain bg-[#5e6a7c] p-1"
                              />
                              <div className="flex-1 min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-display text-lg font-bold text-white">
                                    {ad.brandName}
                                  </span>
                                  <span className="font-mono-nums text-xs font-bold text-emerald-400">
                                    ${formatUsd(ad.priceUsd)} USD
                                  </span>
                                  <span className={`rounded px-2 py-0.5 text-[10px] font-semibold ${badge.cls}`}>
                                    {badge.label}
                                  </span>
                                </div>
                                <div className="mt-0.5 text-xs text-slate-300">
                                  Target Fighter: <strong>{ad.targetPlayerName}</strong>
                                  {ad.expiresAt && !expired
                                    ? ` · Displays until ${formatDateShort(ad.expiresAt)}`
                                    : ''}
                                </div>

                                {fighterPayDisplay.href ? (
                                  <div className="mt-1 text-[11px] text-slate-300">
                                    Fighter Payment Account:{' '}
                                    <a
                                      href={fighterPayDisplay.href}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 font-semibold text-sky-400 underline break-all"
                                    >
                                      {fighterPayDisplay.label}
                                      <ExternalLink className="h-3 w-3 shrink-0" />
                                    </a>
                                  </div>
                                ) : (
                                  <div className="mt-1 text-[11px] text-amber-300/90">
                                    No payment account set on fighter&apos;s profile yet.
                                  </div>
                                )}

                                {ad.status === 'awaiting_payment' && (
                                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                                    {fighterPayDisplay.href && (
                                      <a
                                        href={fighterPayDisplay.href}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                                      >
                                        <ExternalLink className="h-3.5 w-3.5" />
                                        Pay Fighter (${formatUsd(ad.priceUsd)})
                                      </a>
                                    )}
                                    <input
                                      type="text"
                                      maxLength={100}
                                      value={paymentNotes[ad.id] || ''}
                                      onChange={(e) =>
                                        setPaymentNotes((prev) => ({
                                          ...prev,
                                          [ad.id]: e.target.value,
                                        }))
                                      }
                                      placeholder="Optional receipt / transaction note"
                                      className="flex-1 min-w-[200px] rounded-lg border border-white/12 bg-[#0E1117] px-3 py-1.5 text-xs text-white focus:border-amber-400 focus:outline-none"
                                    />
                                    <button
                                      type="button"
                                      disabled={busyId === ad.id}
                                      onClick={() => handleSponsorPaid(ad)}
                                      className="flex items-center gap-1.5 rounded-lg bg-sky-500 px-3.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-sky-400 cursor-pointer"
                                    >
                                      <DollarSign className="h-3.5 w-3.5" />
                                      Paid (${formatUsd(ad.priceUsd)})
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 4: MONTHLY 20% PLATFORM SUBSCRIPTION BILLING & UNFREEZE */}
          {tab === 'billing' && (
            <div className="mx-auto max-w-3xl space-y-5">
              {!currentProfile ? (
                <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-6 text-center">
                  <p className="text-xs text-slate-200">
                    Sign in with Google to view your monthly 20% platform subscription statement.
                  </p>
                  <button
                    type="button"
                    onClick={onSignIn}
                    className="mt-3 rounded-lg bg-amber-500 px-5 py-2.5 text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
                  >
                    Sign in with Google
                  </button>
                </div>
              ) : (
                <>
                  {/* Status Banner */}
                  <div
                    className={`rounded-xl border p-5 ${
                      isFrozen
                        ? 'border-red-500 bg-red-500/15'
                        : currentProfile.subscriptionStatus === 'payment_sent'
                          ? 'border-purple-400/50 bg-purple-500/12'
                          : currentProfile.subscriptionDueUsd > 0
                            ? 'border-amber-400/50 bg-amber-500/12'
                            : 'border-emerald-500/35 bg-emerald-500/10'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-2">
                          {isFrozen ? (
                            <ShieldAlert className="h-5 w-5 text-red-400" />
                          ) : (
                            <CreditCard className="h-5 w-5 text-amber-400" />
                          )}
                          <h3 className="font-display text-2xl font-bold text-white">
                            {isFrozen
                              ? 'ACCOUNT FROZEN — MONTHLY 20% SUBSCRIPTION OVERDUE'
                              : currentProfile.subscriptionStatus === 'payment_sent'
                                ? 'Subscription Payment Sent — Pending Admin Verification'
                                : currentProfile.subscriptionDueUsd > 0
                                  ? 'Monthly 20% Platform Subscription Due'
                                  : 'Account Active & Clear'}
                          </h3>
                        </div>
                        <p className="mt-1 text-xs text-slate-300">
                          {isFrozen
                            ? 'Matches, PvP rooms, ad confirmations, and active billboards are paused until your 20% monthly platform fee is paid and verified.'
                            : 'ARKAN calculates 20% of confirmed ad revenue separately for each fighter account. Even if multiple accounts share a PayPal address, each account owes and settles its own 20% fee.'}
                        </p>
                        <div className="mt-1.5 text-[11px] font-mono-nums text-slate-400">
                          Account: <strong className="text-slate-200">{currentProfile.displayName}</strong> · ID:{' '}
                          <span className="text-amber-300">{currentProfile.uid.slice(0, 8)}</span>
                        </div>
                      </div>

                      <div className="rounded-lg border border-white/12 bg-[#0E1117] px-4 py-3 text-right">
                        <div className="text-[11px] text-slate-400">20% Monthly Fee Due</div>
                        <div className="font-mono-nums text-2xl font-extrabold text-amber-400">
                          ${currentProfile.subscriptionDueUsd.toFixed(2)}
                        </div>
                        {Boolean(currentProfile.subscriptionDueAt) && (
                          <div className="text-[11px] text-slate-400">
                            Due by {formatDateShort(currentProfile.subscriptionDueAt)}
                          </div>
                        )}
                      </div>
                    </div>

                    {currentProfile.subscriptionDueUsd > 0 &&
                      (currentProfile.subscriptionStatus === 'due' ||
                        currentProfile.subscriptionStatus === 'frozen') && (() => {
                        const paypalCheckoutUrl = buildPayPalCheckoutUrl(
                          paypalSettings,
                          currentProfile.subscriptionDueUsd,
                          currentProfile.displayName,
                          currentProfile.uid,
                        );
                        return (
                          <div className="mt-4 space-y-3 border-t border-white/10 pt-4">
                            {paypalCheckoutUrl && (
                              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-sky-400/35 bg-[#0070BA]/15 p-3.5">
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-white">
                                    <Wallet className="h-4 w-4 text-sky-300" />
                                    Step 1: Pay via PayPal ({paypalSettings.currency})
                                    {paypalSettings.mode === 'sandbox' && (
                                      <span className="rounded bg-amber-500/25 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-300">
                                        Sandbox Test
                                      </span>
                                    )}
                                  </div>
                                  {paypalSettings.instructions && (
                                    <p className="mt-1 text-[11px] text-slate-300">
                                      {paypalSettings.instructions}
                                    </p>
                                  )}
                                </div>
                                <a
                                  href={paypalCheckoutUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#0070BA] px-4 py-2 text-xs font-bold text-white hover:bg-[#005EA6]"
                                >
                                  <Wallet className="h-3.5 w-3.5" />
                                  Pay ${currentProfile.subscriptionDueUsd.toFixed(2)} with PayPal
                                  <ExternalLink className="h-3.5 w-3.5" />
                                </a>
                              </div>
                            )}

                            <form
                              onSubmit={handlePayMonthlySubscription}
                              className="flex flex-wrap items-center gap-2.5"
                            >
                              <input
                                type="text"
                                maxLength={120}
                                value={subPayNote}
                                onChange={(e) => setSubPayNote(e.target.value)}
                                placeholder={
                                  paypalCheckoutUrl
                                    ? 'Step 2: Paste your PayPal Transaction ID / receipt note'
                                    : 'Payment transfer reference / receipt note'
                                }
                                className="flex-1 min-w-[220px] rounded-lg border border-white/15 bg-[#0E1117] px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                              />
                              <button
                                type="submit"
                                disabled={busyId === 'sub_pay'}
                                className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50 cursor-pointer"
                              >
                                <DollarSign className="h-4 w-4" />
                                {paypalCheckoutUrl
                                  ? 'Confirm PayPal Sent'
                                  : `Pay Monthly Subscription ($${currentProfile.subscriptionDueUsd.toFixed(2)})`}
                              </button>
                            </form>
                          </div>
                        );
                      })()}

                    {currentProfile.subscriptionStatus === 'payment_sent' && (
                      <div className="mt-3 rounded-lg border border-purple-400/30 bg-[#0E1117] px-3.5 py-2 text-xs text-purple-200">
                        Submitted note: <strong>{currentProfile.subscriptionPaymentNote}</strong> —
                        Waiting for Admin confirmation to clear your balance and unfreeze your account.
                      </div>
                    )}
                  </div>

                  {/* Confirmed Ads Breakdown */}
                  <div>
                    <h4 className="mb-2 text-xs font-semibold tracking-wide text-amber-400">
                      Confirmed Ads &amp; 20% Subscription Calculation ({confirmedIncoming.length})
                    </h4>
                    {confirmedIncoming.length === 0 ? (
                      <div className="rounded-lg border border-white/10 bg-[#151A24] p-4 text-xs text-slate-400">
                        You have no confirmed sponsored ads yet. Once you confirm a sponsor&apos;s payment, the ad displays for 1 month and 20% of its price is added here.
                      </div>
                    ) : (
                      <div className="overflow-x-auto rounded-lg border border-white/10">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-white/10 bg-[#171C26] text-slate-400">
                            <tr>
                              <th className="px-3 py-2">Brand</th>
                              <th className="px-3 py-2 text-right">Confirmed Price</th>
                              <th className="px-3 py-2 text-right">Fighter 80%</th>
                              <th className="px-3 py-2 text-right">20% Platform Fee</th>
                              <th className="px-3 py-2">Confirmed</th>
                              <th className="px-3 py-2">1-Month Expiry</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-white/8 bg-[#12161F]">
                            {confirmedIncoming.map((ad) => {
                              const expired = isAdExpired(ad);
                              const feeUsd = calculatePlatformFeeUsd(ad.priceUsd);
                              const netUsd = calculateFighterNetUsd(ad.priceUsd);
                              return (
                                <tr key={ad.id}>
                                  <td className="px-3 py-2 font-semibold text-white">
                                    {ad.brandName}
                                  </td>
                                  <td className="px-3 py-2 text-right font-mono-nums text-emerald-400">
                                    ${formatUsd(ad.priceUsd)}
                                  </td>
                                  <td className="px-3 py-2 text-right font-mono-nums text-slate-200">
                                    ${netUsd.toFixed(2)}
                                  </td>
                                  <td className="px-3 py-2 text-right font-mono-nums font-bold text-amber-300">
                                    ${feeUsd.toFixed(2)}
                                  </td>
                                  <td className="px-3 py-2 text-slate-300">
                                    {formatDateShort(ad.confirmedAt)}
                                  </td>
                                  <td className="px-3 py-2">
                                    <span className={expired ? 'text-slate-500' : 'text-emerald-300'}>
                                      {formatDateShort(ad.expiresAt)}
                                      {expired ? ' (Expired)' : ''}
                                    </span>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                          {(() => {
                            const grossCents = confirmedIncoming.reduce(
                              (sum, ad) => sum + roundUsdCents(ad.priceUsd),
                              0,
                            );
                            const feeCents = confirmedIncoming.reduce(
                              (sum, ad) => sum + roundUsdCents(calculatePlatformFeeUsd(ad.priceUsd)),
                              0,
                            );
                            const netCents = Math.max(0, grossCents - feeCents);
                            return (
                              <tfoot className="border-t border-white/15 bg-[#171C26] text-xs font-bold">
                                <tr>
                                  <td className="px-3 py-2.5 text-slate-300">
                                    All Confirmed Total ({confirmedIncoming.length})
                                  </td>
                                  <td className="px-3 py-2.5 text-right font-mono-nums text-emerald-400">
                                    ${(grossCents / 100).toFixed(2)}
                                  </td>
                                  <td className="px-3 py-2.5 text-right font-mono-nums text-white">
                                    ${(netCents / 100).toFixed(2)}
                                  </td>
                                  <td className="px-3 py-2.5 text-right font-mono-nums text-amber-400">
                                    ${(feeCents / 100).toFixed(2)}
                                  </td>
                                  <td colSpan={2} className="px-3 py-2.5 text-right font-normal text-slate-400">
                                    Unpaid balance due: <strong className="text-amber-300 font-mono-nums">${formatUsd(currentProfile.subscriptionDueUsd)}</strong>
                                  </td>
                                </tr>
                              </tfoot>
                            );
                          })()}
                        </table>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
