import React, { useEffect, useState } from 'react';
import {
  X,
  Flag,
  ShieldCheck,
  Trash2,
  CheckCircle2,
  RefreshCw,
  ExternalLink,
  AlertTriangle,
  CreditCard,
  Snowflake,
  Unlock,
} from 'lucide-react';
import {
  ContentReport,
  getCountryOption,
  isPlayerAccountFrozen,
  PlayerProfile,
  ReportReason,
  ReportTargetType,
  timestampToMillis,
} from '../game/types';
import {
  adminConfirmSubscriptionPaid,
  adminResolveReport,
  adminSetAccountFreeze,
  fetchAdminReports,
  fetchBillingAccounts,
  isSafeHttpsUrl,
  submitContentReport,
} from '../services/firestoreService';

export interface ReportDraft {
  targetType: ReportTargetType;
  targetId: string;
  targetOwnerName: string;
  previewUrl: string;
}

export const ReportModal: React.FC<{
  draft: ReportDraft;
  currentProfile: PlayerProfile | null;
  onSignIn: () => void;
  onReported: () => void;
  onNotify: (msg: string) => void;
  onClose: () => void;
}> = ({ draft, currentProfile, onSignIn, onReported, onNotify, onClose }) => {
  const [reason, setReason] = useState<ReportReason>('nudity');
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const labelMap: Record<ReportTargetType, string> = {
    ad: 'Sponsored Arena Ad Sign',
    flag: 'Custom Player Flag Picture',
    song: 'Custom Entrance Audio Song',
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentProfile) {
      onSignIn();
      return;
    }
    setSubmitting(true);
    try {
      await submitContentReport({
        targetType: draft.targetType,
        targetId: draft.targetId,
        targetOwnerName: draft.targetOwnerName,
        previewUrl: draft.previewUrl,
        reason,
        details,
        reporterUid: currentProfile.uid,
        reporterName: currentProfile.displayName,
      });
      onNotify(
        'Report submitted! Content has been hidden pending Admin inspection for nudity or bad language.',
      );
      onReported();
      onClose();
    } catch {
      onNotify('Could not submit report. Please make sure you are signed in with Google.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
      <div className="w-full max-w-md overflow-hidden rounded-xl border border-red-500/30 bg-[#11151C] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Flag className="h-5 w-5 text-red-400" />
            <div>
              <h2 className="font-display text-xl font-bold tracking-wide text-white">
                Report {labelMap[draft.targetType]}
              </h2>
              <p className="text-[11px] text-slate-400">Owner: {draft.targetOwnerName}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close report dialog"
            className="rounded-lg bg-[#1A202C] p-1.5 text-slate-300 hover:bg-[#252D3D] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {!currentProfile ? (
            <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 p-4 text-center">
              <p className="text-xs text-slate-200">
                Sign in with Google to submit a moderation report.
              </p>
              <button
                type="button"
                onClick={onSignIn}
                className="mt-3 rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
              >
                Sign in with Google
              </button>
            </div>
          ) : (
            <>
              <div className="rounded-lg border border-red-500/25 bg-red-500/10 p-3 text-xs text-red-200">
                Reported items are immediately hidden from arenas while the Admin verifies whether to permanently remove or restore them.
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  Violation Category
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'nudity' as const, label: 'Nudity' },
                    { id: 'bad_language' as const, label: 'Bad Language' },
                    { id: 'other' as const, label: 'Other Policy' },
                  ].map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => setReason(r.id)}
                      className={`rounded-lg border px-2.5 py-2 text-xs font-semibold cursor-pointer ${
                        reason === r.id
                          ? 'border-red-400 bg-red-500/25 text-white'
                          : 'border-white/10 bg-[#161B25] text-slate-300 hover:border-white/25'
                      }`}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  Additional Details for Admin (Optional)
                </label>
                <textarea
                  rows={3}
                  maxLength={300}
                  value={details}
                  onChange={(e) => setDetails(e.target.value)}
                  placeholder="Describe why this ad, flag, or audio violates community guidelines…"
                  className="w-full rounded-lg border border-white/12 bg-[#0E1117] px-3 py-2 text-xs text-white focus:border-red-400 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-white/12 bg-[#1A202C] px-4 py-2 text-xs font-medium text-slate-300 hover:bg-[#252D3D] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-500 disabled:opacity-50 cursor-pointer"
                >
                  {submitting ? 'Submitting…' : 'Submit Report'}
                </button>
              </div>
            </>
          )}
        </form>
      </div>
    </div>
  );
};

function formatDate(ts: unknown): string {
  const ms = timestampToMillis(ts);
  if (ms === null) return '—';
  return new Date(ms).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export const AdminModerationModal: React.FC<{
  onModerationChanged: () => void;
  onNotify: (msg: string) => void;
  onClose: () => void;
}> = ({ onModerationChanged, onNotify, onClose }) => {
  const [tab, setTab] = useState<'reports' | 'subscriptions'>('reports');
  const [reports, setReports] = useState<ContentReport[]>([]);
  const [billingAccounts, setBillingAccounts] = useState<PlayerProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [repList, billList] = await Promise.all([
        fetchAdminReports(),
        fetchBillingAccounts(),
      ]);
      setReports(repList);
      setBillingAccounts(billList);
    } catch {
      onNotify('Failed to load admin moderation & subscription data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleDecision = async (report: ContentReport, decision: 'kept' | 'removed') => {
    setBusyId(report.id);
    try {
      await adminResolveReport(report, decision);
      onNotify(
        decision === 'kept'
          ? 'Approved & restored to active display.'
          : 'Permanently removed from arenas.',
      );
      await loadAll();
      onModerationChanged();
    } catch {
      onNotify('Could not apply admin decision.');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmSubPaid = async (player: PlayerProfile) => {
    setBusyId(player.uid);
    try {
      await adminConfirmSubscriptionPaid(player.uid);
      onNotify(`Confirmed 20% subscription for ${player.displayName}. Account is now clear & active.`);
      await loadAll();
      onModerationChanged();
    } catch {
      onNotify('Could not confirm subscription payment.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleFreeze = async (player: PlayerProfile, freeze: boolean) => {
    setBusyId(player.uid);
    try {
      await adminSetAccountFreeze(player.uid, freeze);
      onNotify(
        freeze
          ? `${player.displayName}'s account has been FROZEN until monthly 20% fee is paid.`
          : `${player.displayName}'s account has been unfrozen.`,
      );
      await loadAll();
      onModerationChanged();
    } catch {
      onNotify('Could not update account freeze state.');
    } finally {
      setBusyId(null);
    }
  };

  const openReports = reports.filter((r) => r.status === 'open');
  const closedReports = reports.filter((r) => r.status !== 'open');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-amber-400/35 bg-[#11151C] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-2xl font-bold tracking-wide text-white">
                Admin Moderation &amp; 20% Subscription Desk
              </h2>
              <p className="text-xs text-slate-400">
                Inspect reported ads/flags/songs and verify monthly 20% player subscriptions or freeze overdue accounts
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
              aria-label="Close admin panel"
              className="rounded-lg bg-[#1A202C] p-2 text-slate-300 hover:bg-[#252D3D] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Admin Tabs */}
        <div className="flex items-center gap-2 border-b border-white/10 bg-[#0E1117] px-5 py-2.5">
          <button
            type="button"
            onClick={() => setTab('reports')}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold cursor-pointer ${
              tab === 'reports'
                ? 'bg-amber-500 text-slate-950'
                : 'bg-[#171C26] text-slate-300 hover:text-white'
            }`}
          >
            Content Moderation ({openReports.length} Open)
          </button>
          <button
            type="button"
            onClick={() => setTab('subscriptions')}
            className={`flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold cursor-pointer ${
              tab === 'subscriptions'
                ? 'bg-amber-500 text-slate-950'
                : 'bg-[#171C26] text-slate-300 hover:text-white'
            }`}
          >
            <CreditCard className="h-3.5 w-3.5" />
            20% Monthly Subscriptions ({billingAccounts.length})
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-6 overflow-y-auto p-5">
          {loading ? (
            <div className="py-12 text-center text-xs text-slate-400">Loading admin desk…</div>
          ) : tab === 'reports' ? (
            <>
              <div>
                <h3 className="mb-2.5 flex items-center gap-2 text-xs font-semibold tracking-wide text-red-400">
                  <AlertTriangle className="h-4 w-4" />
                  Open Reports Requiring Review ({openReports.length})
                </h3>
                {openReports.length === 0 ? (
                  <div className="rounded-lg border border-white/10 bg-[#151A24] p-5 text-center text-xs text-slate-400">
                    All clear! No pending moderation reports.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {openReports.map((rep) => (
                      <div
                        key={rep.id}
                        className="flex flex-col gap-3 rounded-xl border border-red-500/30 bg-[#161B25] p-4 sm:flex-row sm:items-center"
                      >
                        {rep.targetType !== 'song' && isSafeHttpsUrl(rep.previewUrl) ? (
                          <img
                            src={rep.previewUrl}
                            alt="Reported content preview"
                            referrerPolicy="no-referrer"
                            className="h-20 w-32 shrink-0 rounded-lg border border-white/12 object-cover bg-[#0E1117]"
                          />
                        ) : (
                          <div className="flex h-20 w-32 shrink-0 flex-col items-center justify-center rounded-lg border border-white/12 bg-[#0E1117] px-2 text-center text-[11px] text-slate-400">
                            <span className="uppercase font-bold text-amber-400">
                              {rep.targetType}
                            </span>
                            {isSafeHttpsUrl(rep.previewUrl) && (
                              <a
                                href={rep.previewUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="mt-1 inline-flex items-center gap-1 text-sky-400 underline"
                              >
                                Inspect <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </div>
                        )}

                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded bg-red-500/20 px-2 py-0.5 text-[10px] font-bold uppercase text-red-300">
                              {rep.targetType} · {rep.reason.replace('_', ' ')}
                            </span>
                            <span className="text-xs font-semibold text-white">
                              Owner: {rep.targetOwnerName}
                            </span>
                            <span className="text-[11px] text-slate-400">
                              Reported by {rep.reporterName}
                            </span>
                          </div>
                          {rep.details && (
                            <p className="mt-1.5 text-xs text-slate-300">{rep.details}</p>
                          )}
                          {isSafeHttpsUrl(rep.previewUrl) && (
                            <div className="mt-1 truncate text-[11px] text-slate-500">
                              URL: {rep.previewUrl}
                            </div>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          <button
                            type="button"
                            disabled={busyId === rep.id}
                            onClick={() => handleDecision(rep, 'kept')}
                            className="flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 cursor-pointer"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Keep
                          </button>
                          <button
                            type="button"
                            disabled={busyId === rep.id}
                            onClick={() => handleDecision(rep, 'removed')}
                            className="flex items-center gap-1 rounded-lg bg-red-600 px-3 py-2 text-xs font-bold text-white hover:bg-red-500 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Remove
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {closedReports.length > 0 && (
                <div>
                  <h3 className="mb-2 text-xs font-semibold tracking-wide text-slate-400">
                    Resolved History ({closedReports.length})
                  </h3>
                  <div className="divide-y divide-white/8 rounded-lg border border-white/10 bg-[#141821]">
                    {closedReports.slice(0, 15).map((rep) => (
                      <div
                        key={rep.id}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                      >
                        <div className="truncate text-slate-300">
                          <span className="uppercase text-slate-400">[{rep.targetType}]</span>{' '}
                          <strong className="text-white">{rep.targetOwnerName}</strong> —{' '}
                          {rep.reason.replace('_', ' ')}
                        </div>
                        <span
                          className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                            rep.status === 'kept'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-red-500/20 text-red-300'
                          }`}
                        >
                          {rep.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div>
              <h3 className="mb-2.5 text-xs font-semibold tracking-wide text-amber-400">
                Player Monthly 20% Subscription Balances &amp; Account Freezes ({billingAccounts.length})
              </h3>
              {billingAccounts.length === 0 ? (
                <div className="rounded-lg border border-white/10 bg-[#151A24] p-6 text-center text-xs text-slate-400">
                  No fighters currently owe a 20% monthly platform subscription fee.
                </div>
              ) : (
                <div className="space-y-3">
                  {billingAccounts.map((p) => {
                    const country = getCountryOption(p.countryCode);
                    const frozen = isPlayerAccountFrozen(p);
                    return (
                      <div
                        key={p.uid}
                        className={`flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center ${
                          frozen
                            ? 'border-red-500/45 bg-red-500/10'
                            : p.subscriptionStatus === 'payment_sent'
                              ? 'border-purple-400/45 bg-purple-500/10'
                              : 'border-white/12 bg-[#161B25]'
                        }`}
                      >
                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-base">{country.flag}</span>
                            <span className="font-display text-lg font-bold text-white">
                              {p.displayName}
                            </span>
                            <span className="font-mono-nums text-sm font-bold text-amber-400">
                              ${p.subscriptionDueUsd.toFixed(2)} Due
                            </span>
                            <span
                              className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                                frozen
                                  ? 'bg-red-500/25 text-red-300'
                                  : p.subscriptionStatus === 'payment_sent'
                                    ? 'bg-purple-500/25 text-purple-300'
                                    : 'bg-amber-500/20 text-amber-300'
                              }`}
                            >
                              {frozen ? 'FROZEN' : p.subscriptionStatus.replace('_', ' ')}
                            </span>
                          </div>
                          <div className="mt-1 text-xs text-slate-300">
                            Monthly deadline: {formatDate(p.subscriptionDueAt)}
                            {p.subscriptionPaymentNote && (
                              <span className="ml-2 text-purple-300">
                                · Note: &ldquo;{p.subscriptionPaymentNote}&rdquo;
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex shrink-0 flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={busyId === p.uid}
                            onClick={() => handleConfirmSubPaid(p)}
                            className="flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 cursor-pointer"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Confirm Paid &amp; Clear
                          </button>
                          {frozen ? (
                            <button
                              type="button"
                              disabled={busyId === p.uid}
                              onClick={() => handleToggleFreeze(p, false)}
                              className="flex items-center gap-1 rounded-lg border border-sky-400/40 bg-sky-500/15 px-3 py-2 text-xs font-semibold text-sky-300 hover:bg-sky-500/25 cursor-pointer"
                            >
                              <Unlock className="h-3.5 w-3.5" />
                              Unfreeze
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busyId === p.uid}
                              onClick={() => handleToggleFreeze(p, true)}
                              className="flex items-center gap-1 rounded-lg border border-red-500/40 bg-red-500/15 px-3 py-2 text-xs font-semibold text-red-300 hover:bg-red-500/25 cursor-pointer"
                            >
                              <Snowflake className="h-3.5 w-3.5" />
                              Freeze Account
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
