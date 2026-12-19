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
  UserPlus,
  Users,
  Wallet,
  Save,
  Lock,
  Ban,
  Clock,
  Gift,
  Search,
  UserCheck,
} from 'lucide-react';
import { ADMIN_EMAIL } from '../firebase';
import {
  AdminEmailEntry,
  AdminUserAccount,
  buildPayPalCheckoutUrl,
  ContentReport,
  DEFAULT_PAYPAL_SETTINGS,
  formatUsd,
  getCountryOption,
  getPlayerFreezeRemainingLabel,
  isPlayerAccountBlocked,
  isPlayerAccountFrozen,
  isPlayerAdminFrozen,
  isPlayerUnpaidFrozen,
  PayPalCurrency,
  PayPalMode,
  PayPalSettings,
  PlayerProfile,
  ReportReason,
  ReportTargetType,
  roundUsdCents,
  timestampToMillis,
} from '../game/types';
import { formatPaymentLinkDisplay } from '../game/mediaUrl';
import { SafeMediaImage } from './SafeMediaImage';
import {
  addAdminByEmail,
  adminConfirmSubscriptionPaid,
  adminForgivePlatformFee,
  adminResolveReport,
  adminSetAccountFreeze,
  adminSetAccountModeration,
  fetchAdminAllUsers,
  fetchAdminEmails,
  fetchAdminReports,
  fetchBillingAccounts,
  fetchPayPalSettings,
  isSafeHttpsUrl,
  removeAdminByEmail,
  savePayPalSettings,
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
  currentUserEmail: string;
  currentUserUid: string;
  onModerationChanged: () => void;
  onNotify: (msg: string) => void;
  onClose: () => void;
}> = ({ currentUserEmail, currentUserUid, onModerationChanged, onNotify, onClose }) => {
  const [tab, setTab] = useState<'users' | 'reports' | 'subscriptions' | 'paypal' | 'admins'>('users');
  const [allUsers, setAllUsers] = useState<AdminUserAccount[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [userFilter, setUserFilter] = useState<'all' | 'active' | 'frozen' | 'blocked' | 'fee_due'>('all');
  const [freezeHoursByUid, setFreezeHoursByUid] = useState<Record<string, number>>({});
  const [noteByUid, setNoteByUid] = useState<Record<string, string>>({});
  const [reports, setReports] = useState<ContentReport[]>([]);
  const [billingAccounts, setBillingAccounts] = useState<PlayerProfile[]>([]);
  const [adminEmails, setAdminEmails] = useState<AdminEmailEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  // PayPal Setup state
  const [ppEnabled, setPpEnabled] = useState(false);
  const [ppMode, setPpMode] = useState<PayPalMode>('live');
  const [ppMerchantEmail, setPpMerchantEmail] = useState('');
  const [ppHandle, setPpHandle] = useState('');
  const [ppClientId, setPpClientId] = useState('');
  const [ppCurrency, setPpCurrency] = useState<PayPalCurrency>('USD');
  const [ppInstructions, setPpInstructions] = useState(DEFAULT_PAYPAL_SETTINGS.instructions);
  const [ppError, setPpError] = useState<string | null>(null);
  const [ppSavedAt, setPpSavedAt] = useState<unknown>(null);

  // Add Admin by Email state
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminNote, setNewAdminNote] = useState('');
  const [adminFormError, setAdminFormError] = useState<string | null>(null);

  const applyPayPalState = (s: PayPalSettings) => {
    setPpEnabled(s.enabled);
    setPpMode(s.mode);
    setPpMerchantEmail(s.merchantEmail);
    setPpHandle(s.paypalMeHandle);
    setPpClientId(s.clientId);
    setPpCurrency(s.currency);
    setPpInstructions(s.instructions);
    setPpSavedAt(s.updatedAt ?? null);
  };

  const loadAll = async () => {
    setLoading(true);
    try {
      const [usersList, repList, billList, adminsList, paypalCfg] = await Promise.all([
        fetchAdminAllUsers(),
        fetchAdminReports(),
        fetchBillingAccounts(),
        fetchAdminEmails(),
        fetchPayPalSettings(),
      ]);
      setAllUsers(usersList);
      setReports(repList);
      setBillingAccounts(billList);
      setAdminEmails(adminsList);
      applyPayPalState(paypalCfg);
    } catch {
      onNotify('Failed to load admin control desk data.');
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
      onNotify(
        `Confirmed 20% subscription for ${player.displayName}. Account is now clear & active.`,
      );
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
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update account freeze state.');
    } finally {
      setBusyId(null);
    }
  };

  const handleUserModeration = async (
    acct: AdminUserAccount,
    status: 'active' | 'frozen' | 'blocked',
  ) => {
    const p = acct.profile;
    const hours = freezeHoursByUid[p.uid] ?? 24;
    const note = noteByUid[p.uid] ?? '';
    setBusyId(p.uid);
    try {
      await adminSetAccountModeration({
        uid: p.uid,
        status,
        durationHours: status === 'frozen' ? (hours > 0 ? hours : null) : null,
        note: status === 'active' ? '' : note,
        fallbackName: p.displayName,
      });
      if (status === 'blocked') {
        onNotify(`${p.displayName}${acct.email ? ` (${acct.email})` : ''} has been BLOCKED.`);
      } else if (status === 'frozen') {
        const label =
          hours <= 0
            ? 'until unfrozen'
            : hours >= 24
              ? `for ${Math.round(hours / 24)} day${hours >= 48 ? 's' : ''}`
              : `for ${hours} hour${hours > 1 ? 's' : ''}`;
        onNotify(`${p.displayName} has been FROZEN ${label}.`);
      } else {
        onNotify(`${p.displayName}${acct.email ? ` (${acct.email})` : ''} is now UNBLOCKED & ACTIVE.`);
      }
      await loadAll();
      onModerationChanged();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update account moderation.');
    } finally {
      setBusyId(null);
    }
  };

  const handleForgiveFee = async (player: PlayerProfile, emailLabel?: string) => {
    setBusyId(player.uid);
    try {
      await adminForgivePlatformFee(player.uid, noteByUid[player.uid] ?? '');
      onNotify(
        `Forgiven 20% platform fee for ${player.displayName}${emailLabel ? ` (${emailLabel})` : ''} — balance is now $0.00.`,
      );
      await loadAll();
      onModerationChanged();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not forgive 20% platform fee.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSavePayPal = async (e: React.FormEvent) => {
    e.preventDefault();
    setPpError(null);
    setBusyId('paypal_save');
    try {
      const saved = await savePayPalSettings({
        enabled: ppEnabled,
        mode: ppMode,
        merchantEmail: ppMerchantEmail,
        paypalMeHandle: ppHandle,
        clientId: ppClientId,
        currency: ppCurrency,
        instructions: ppInstructions,
        updatedByEmail: currentUserEmail || ADMIN_EMAIL,
      });
      applyPayPalState(saved);
      onNotify(
        saved.enabled
          ? `PayPal checkout enabled (${saved.mode.toUpperCase()} · ${saved.currency}). Fighters can now pay 20% monthly bills via PayPal!`
          : 'PayPal settings saved (checkout disabled).',
      );
    } catch (err) {
      setPpError(err instanceof Error ? err.message : 'Could not save PayPal settings.');
    } finally {
      setBusyId(null);
    }
  };

  const handleAddAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminFormError(null);
    setBusyId('admin_add');
    try {
      const created = await addAdminByEmail({
        email: newAdminEmail,
        note: newAdminNote,
        actorEmail: currentUserEmail || ADMIN_EMAIL,
        actorUid: currentUserUid,
      });
      setNewAdminEmail('');
      setNewAdminNote('');
      onNotify(`Added ${created.email} as Admin! They will get full Admin access on Google sign-in.`);
      await loadAll();
    } catch (err) {
      setAdminFormError(err instanceof Error ? err.message : 'Could not add admin email.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRemoveAdmin = async (email: string) => {
    setBusyId(`rm_${email}`);
    try {
      await removeAdminByEmail(email);
      onNotify(`Removed ${email} from Admin team.`);
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not remove admin email.');
    } finally {
      setBusyId(null);
    }
  };

  const openReports = reports.filter((r) => r.status === 'open');
  const closedReports = reports.filter((r) => r.status !== 'open');

  const previewPayPalUrl = buildPayPalCheckoutUrl(
    {
      enabled: true,
      mode: ppMode,
      merchantEmail: ppMerchantEmail,
      paypalMeHandle: ppHandle,
      clientId: ppClientId,
      currency: ppCurrency,
      instructions: ppInstructions,
      updatedByEmail: currentUserEmail,
    },
    10,
    'Test Fighter',
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-amber-400/35 bg-[#11151C] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-white/10 px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate font-display text-xl font-bold tracking-wide text-white sm:text-2xl">
                Admin Control Center
              </h2>
              <p className="truncate text-[11px] text-slate-400 sm:text-xs">
                Moderation, 20% Billing, PayPal Setup &amp; Admin Team Access
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={loadAll}
              className="flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#181D27] px-2.5 py-2 text-xs font-medium text-slate-200 hover:bg-[#222938] cursor-pointer sm:px-3"
            >
              <RefreshCw className="h-3.5 w-3.5 text-amber-400" />
              <span className="hidden sm:inline">Refresh</span>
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

        {/* Admin Tabs — single scrollable row so mobile never wraps or overlaps */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar border-b border-white/10 bg-[#0E1117] px-4 py-2.5 sm:px-5">
          <button
            type="button"
            onClick={() => setTab('users')}
            className={`flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
              tab === 'users'
                ? 'bg-amber-500 text-slate-950'
                : 'bg-[#171C26] text-slate-300 hover:text-white'
            }`}
          >
            <UserCheck className="h-3.5 w-3.5" />
            Users &amp; Accounts ({allUsers.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('reports')}
            className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
              tab === 'reports'
                ? 'bg-amber-500 text-slate-950'
                : 'bg-[#171C26] text-slate-300 hover:text-white'
            }`}
          >
            Moderation ({openReports.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('subscriptions')}
            className={`flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
              tab === 'subscriptions'
                ? 'bg-amber-500 text-slate-950'
                : 'bg-[#171C26] text-slate-300 hover:text-white'
            }`}
          >
            <CreditCard className="h-3.5 w-3.5" />
            20% Billing ({billingAccounts.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('paypal')}
            className={`flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
              tab === 'paypal'
                ? 'bg-[#0070BA] text-white'
                : 'bg-[#171C26] text-sky-300 hover:text-white'
            }`}
          >
            <Wallet className="h-3.5 w-3.5" />
            PayPal Setup {ppEnabled ? '· ON' : ''}
          </button>
          <button
            type="button"
            onClick={() => setTab('admins')}
            className={`flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
              tab === 'admins'
                ? 'bg-amber-500 text-slate-950'
                : 'bg-[#171C26] text-slate-300 hover:text-white'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            Admins ({adminEmails.length + 1})
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-6 overflow-y-auto p-4 sm:p-5">
          {loading ? (
            <div className="py-12 text-center text-xs text-slate-400">Loading admin desk…</div>
          ) : tab === 'users' ? (
            /* TAB 1: USERS & ACCOUNTS CONTROL */
            <div className="space-y-4">
              {(() => {
                const blockedCount = allUsers.filter((u) => isPlayerAccountBlocked(u.profile)).length;
                const frozenCount = allUsers.filter(
                  (u) => !isPlayerAccountBlocked(u.profile) && isPlayerAccountFrozen(u.profile),
                ).length;
                const feeUsersCount = allUsers.filter((u) => u.profile.subscriptionDueUsd > 0).length;
                return (
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <div className="rounded-lg border border-white/10 bg-[#151A24] px-3 py-2">
                      <div className="text-[11px] text-slate-400">Registered Users</div>
                      <div className="font-mono-nums text-lg font-bold text-white">{allUsers.length}</div>
                    </div>
                    <div className="rounded-lg border border-white/10 bg-[#151A24] px-3 py-2">
                      <div className="text-[11px] text-slate-400">Blocked</div>
                      <div className="font-mono-nums text-lg font-bold text-red-400">{blockedCount}</div>
                    </div>
                    <div className="rounded-lg border border-white/10 bg-[#151A24] px-3 py-2">
                      <div className="text-[11px] text-slate-400">Frozen</div>
                      <div className="font-mono-nums text-lg font-bold text-sky-300">{frozenCount}</div>
                    </div>
                    <div className="rounded-lg border border-white/10 bg-[#151A24] px-3 py-2">
                      <div className="text-[11px] text-slate-400">20% Fee Due</div>
                      <div className="font-mono-nums text-lg font-bold text-amber-400">{feeUsersCount}</div>
                    </div>
                  </div>
                );
              })()}

              {/* Search & Status Filters */}
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Search fighter name, Google email (e.g. amrelyon@gmail.com), or UID…"
                    className="w-full rounded-lg border border-white/12 bg-[#0E1117] pl-9 pr-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'active', label: 'Active' },
                      { id: 'frozen', label: 'Frozen' },
                      { id: 'blocked', label: 'Blocked' },
                      { id: 'fee_due', label: 'Fee Due' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setUserFilter(f.id)}
                      className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer ${
                        userFilter === f.id
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-[#171C26] text-slate-300 hover:text-white'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {(() => {
                const q = userSearch.trim().toLowerCase();
                const filtered = allUsers.filter((acct) => {
                  const p = acct.profile;
                  const blocked = isPlayerAccountBlocked(p);
                  const frozen = !blocked && isPlayerAccountFrozen(p);
                  if (userFilter === 'active' && (blocked || frozen)) return false;
                  if (userFilter === 'frozen' && !frozen) return false;
                  if (userFilter === 'blocked' && !blocked) return false;
                  if (userFilter === 'fee_due' && p.subscriptionDueUsd <= 0) return false;
                  if (!q) return true;
                  return (
                    p.displayName.toLowerCase().includes(q) ||
                    acct.email.toLowerCase().includes(q) ||
                    p.uid.toLowerCase().includes(q)
                  );
                });

                if (filtered.length === 0) {
                  return (
                    <div className="rounded-lg border border-white/10 bg-[#151A24] p-6 text-center text-xs text-slate-400">
                      No matching user accounts found.
                    </div>
                  );
                }

                return (
                  <div className="space-y-3">
                    {filtered.map((acct) => {
                      const p = acct.profile;
                      const country = getCountryOption(p.countryCode);
                      const blocked = isPlayerAccountBlocked(p);
                      const adminFrozen = isPlayerAdminFrozen(p);
                      const unpaidFrozen = isPlayerUnpaidFrozen(p);
                      const frozenAny = blocked || adminFrozen || unpaidFrozen;
                      const freezeRem = adminFrozen ? getPlayerFreezeRemainingLabel(p) : null;
                      const payInfo = formatPaymentLinkDisplay(p.paymentLink || '');
                      const selectedHours = freezeHoursByUid[p.uid] ?? 24;
                      const noteVal = noteByUid[p.uid] ?? '';
                      const isSelfOwner =
                        acct.email.toLowerCase() === ADMIN_EMAIL.toLowerCase() ||
                        p.uid === currentUserUid;

                      return (
                        <div
                          key={p.uid}
                          className={`rounded-xl border p-4 space-y-3 ${
                            blocked
                              ? 'border-red-500/55 bg-red-950/25'
                              : adminFrozen || unpaidFrozen
                                ? 'border-sky-400/45 bg-sky-950/20'
                                : 'border-white/12 bg-[#161B25]'
                          }`}
                        >
                          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-base">{country.flag}</span>
                                <span className="font-display text-lg font-bold text-white">
                                  {p.displayName}
                                </span>
                                {acct.email && (
                                  <span className="rounded bg-white/10 px-2 py-0.5 text-[11px] font-medium text-sky-200">
                                    {acct.email}
                                  </span>
                                )}
                                <span className="rounded bg-white/6 px-1.5 py-0.5 font-mono-nums text-[10px] text-slate-400">
                                  {p.uid.slice(0, 10)}…
                                </span>
                              </div>

                              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                                {blocked ? (
                                  <span className="rounded bg-red-600/30 px-2 py-0.5 font-bold uppercase text-red-200">
                                    BLOCKED BY ADMIN
                                  </span>
                                ) : adminFrozen ? (
                                  <span className="rounded bg-sky-500/25 px-2 py-0.5 font-bold uppercase text-sky-200">
                                    FROZEN · {freezeRem || 'TIMED'}
                                  </span>
                                ) : unpaidFrozen ? (
                                  <span className="rounded bg-red-500/25 px-2 py-0.5 font-bold uppercase text-red-300">
                                    FROZEN (OVERDUE 20% FEE)
                                  </span>
                                ) : (
                                  <span className="rounded bg-emerald-500/20 px-2 py-0.5 font-bold uppercase text-emerald-300">
                                    ACTIVE
                                  </span>
                                )}

                                <span className="font-mono-nums text-slate-300">
                                  {p.points} pts · {p.wins}W-{p.losses}L
                                </span>

                                <span
                                  className={`font-mono-nums font-semibold ${
                                    p.subscriptionDueUsd > 0 ? 'text-amber-300' : 'text-slate-400'
                                  }`}
                                >
                                  20% Fee: ${formatUsd(p.subscriptionDueUsd)} (
                                  {p.subscriptionStatus.replace('_', ' ')})
                                </span>

                                {payInfo.label && (
                                  <span className="text-sky-300">· PayPal: {payInfo.label}</span>
                                )}
                              </div>

                              {p.accountNote && (
                                <div className="text-[11px] text-amber-200/90">
                                  Admin note: &ldquo;{p.accountNote}&rdquo;
                                </div>
                              )}
                              {p.subscriptionPaymentNote && (
                                <div className="text-[11px] text-purple-300">
                                  Payment ref: &ldquo;{p.subscriptionPaymentNote}&rdquo;
                                </div>
                              )}
                            </div>

                            {/* Quick Fee & Unblock Actions */}
                            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                              {frozenAny && (
                                <button
                                  type="button"
                                  disabled={busyId === p.uid}
                                  onClick={() => handleUserModeration(acct, 'active')}
                                  className="flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 cursor-pointer"
                                >
                                  <Unlock className="h-3.5 w-3.5" />
                                  Unblock / Unfreeze
                                </button>
                              )}

                              {(p.subscriptionDueUsd > 0 || p.subscriptionStatus !== 'clear') && (
                                <>
                                  <button
                                    type="button"
                                    disabled={busyId === p.uid}
                                    onClick={() => handleForgiveFee(p, acct.email)}
                                    className="flex items-center gap-1 rounded-lg border border-emerald-400/50 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50 cursor-pointer"
                                  >
                                    <Gift className="h-3.5 w-3.5" />
                                    Forgive 20% Fee
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busyId === p.uid}
                                    onClick={() => handleConfirmSubPaid(p)}
                                    className="flex items-center gap-1 rounded-lg border border-sky-400/40 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/25 disabled:opacity-50 cursor-pointer"
                                  >
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                    Confirm Paid
                                  </button>
                                </>
                              )}
                            </div>
                          </div>

                          {/* Timed Freeze & Block Controls */}
                          {!isSelfOwner && (
                            <div className="flex flex-col gap-2 border-t border-white/8 pt-2.5 sm:flex-row sm:items-center">
                              <input
                                type="text"
                                maxLength={160}
                                value={noteVal}
                                onChange={(e) =>
                                  setNoteByUid((prev) => ({ ...prev, [p.uid]: e.target.value }))
                                }
                                placeholder="Reason / note (optional)…"
                                className="flex-1 rounded-lg border border-white/10 bg-[#0E1117] px-2.5 py-1.5 text-xs text-white focus:border-amber-400 focus:outline-none"
                              />
                              <div className="flex flex-wrap items-center gap-1.5">
                                <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-[#0E1117] px-2 py-1">
                                  <Clock className="h-3.5 w-3.5 text-sky-400" />
                                  <select
                                    value={selectedHours}
                                    onChange={(e) =>
                                      setFreezeHoursByUid((prev) => ({
                                        ...prev,
                                        [p.uid]: Number(e.target.value),
                                      }))
                                    }
                                    className="bg-transparent text-xs text-white focus:outline-none cursor-pointer"
                                  >
                                    <option value={1} className="bg-[#11151C]">1 Hour</option>
                                    <option value={6} className="bg-[#11151C]">6 Hours</option>
                                    <option value={24} className="bg-[#11151C]">24 Hours</option>
                                    <option value={72} className="bg-[#11151C]">3 Days</option>
                                    <option value={168} className="bg-[#11151C]">7 Days</option>
                                    <option value={720} className="bg-[#11151C]">30 Days</option>
                                    <option value={0} className="bg-[#11151C]">Until Unfrozen</option>
                                  </select>
                                </div>
                                <button
                                  type="button"
                                  disabled={busyId === p.uid}
                                  onClick={() => handleUserModeration(acct, 'frozen')}
                                  className="flex items-center gap-1 rounded-lg border border-sky-400/45 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/25 disabled:opacity-50 cursor-pointer"
                                >
                                  <Snowflake className="h-3.5 w-3.5" />
                                  Freeze
                                </button>
                                {!blocked && (
                                  <button
                                    type="button"
                                    disabled={busyId === p.uid}
                                    onClick={() => handleUserModeration(acct, 'blocked')}
                                    className="flex items-center gap-1 rounded-lg border border-red-500/45 bg-red-500/15 px-3 py-1.5 text-xs font-semibold text-red-300 hover:bg-red-500/25 disabled:opacity-50 cursor-pointer"
                                  >
                                    <Ban className="h-3.5 w-3.5" />
                                    Block
                                  </button>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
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
                          <SafeMediaImage
                            src={rep.previewUrl}
                            alt="Reported content preview"
                            className="h-20 w-32 shrink-0 rounded-lg border border-white/12 object-contain bg-[#0E1117]"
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
          ) : tab === 'subscriptions' ? (
            <div>
              {billingAccounts.length > 0 && (() => {
                const totalDueCents = billingAccounts.reduce(
                  (acc, p) => acc + roundUsdCents(p.subscriptionDueUsd || 0),
                  0,
                );
                const pendingVerifyCount = billingAccounts.filter(
                  (p) => p.subscriptionStatus === 'payment_sent',
                ).length;
                const frozenCount = billingAccounts.filter((p) => isPlayerAccountFrozen(p)).length;
                return (
                  <div className="mb-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    <div className="rounded-lg border border-white/10 bg-[#151A24] px-3.5 py-2.5">
                      <div className="text-[11px] text-slate-400">Total 20% Fees Receivable</div>
                      <div className="font-mono-nums text-lg font-bold text-amber-400">
                        ${(totalDueCents / 100).toFixed(2)}
                      </div>
                    </div>
                    <div className="rounded-lg border border-white/10 bg-[#151A24] px-3.5 py-2.5">
                      <div className="text-[11px] text-slate-400">Payments Awaiting Verify</div>
                      <div className="font-mono-nums text-lg font-bold text-purple-300">
                        {pendingVerifyCount}
                      </div>
                    </div>
                    <div className="rounded-lg border border-white/10 bg-[#151A24] px-3.5 py-2.5">
                      <div className="text-[11px] text-slate-400">Frozen / Overdue Accounts</div>
                      <div className="font-mono-nums text-lg font-bold text-red-400">
                        {frozenCount}
                      </div>
                    </div>
                  </div>
                );
              })()}
              <h3 className="mb-2.5 text-xs font-semibold tracking-wide text-amber-400">
                Player Monthly 20% Subscription Balances &amp; Account Freezes ({billingAccounts.length})
              </h3>
              {billingAccounts.length === 0 ? (
                <div className="rounded-lg border border-white/10 bg-[#151A24] p-6 text-center text-xs text-slate-400">
                  No fighters currently owe a 20% monthly platform subscription fee.
                </div>
              ) : (
                <div className="space-y-3">
                  {[...billingAccounts]
                    .sort((a, b) => {
                      const rank = (p: PlayerProfile) =>
                        p.subscriptionStatus === 'payment_sent'
                          ? 0
                          : isPlayerAccountFrozen(p)
                            ? 1
                            : 2;
                      const diff = rank(a) - rank(b);
                      return diff !== 0 ? diff : b.subscriptionDueUsd - a.subscriptionDueUsd;
                    })
                    .map((p) => {
                      const country = getCountryOption(p.countryCode);
                      const frozen = isPlayerAccountFrozen(p);
                      const payInfo = formatPaymentLinkDisplay(p.paymentLink || '');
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
                              <span className="rounded bg-white/8 px-1.5 py-0.5 font-mono-nums text-[10px] text-slate-300">
                                ID: {p.uid.slice(0, 8)}
                              </span>
                              <span className="font-mono-nums text-sm font-bold text-amber-400">
                                ${formatUsd(p.subscriptionDueUsd)} Due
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
                              {payInfo.label && (
                                <span className="ml-2 text-sky-300">
                                  · {payInfo.label}
                                </span>
                              )}
                              {p.subscriptionPaymentNote && (
                                <span className="ml-2 text-purple-300">
                                  · Ref/Note: &ldquo;{p.subscriptionPaymentNote}&rdquo;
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
                          <button
                            type="button"
                            disabled={busyId === p.uid}
                            onClick={() => handleForgiveFee(p)}
                            className="flex items-center gap-1 rounded-lg border border-emerald-400/50 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 cursor-pointer"
                          >
                            <Gift className="h-3.5 w-3.5" />
                            Forgive Fee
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
                              disabled={busyId === p.uid || p.subscriptionDueUsd <= 0}
                              onClick={() => handleToggleFreeze(p, true)}
                              className="flex items-center gap-1 rounded-lg border border-red-500/40 bg-red-500/15 px-3 py-2 text-xs font-semibold text-red-300 hover:bg-red-500/25 disabled:opacity-45 cursor-pointer"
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
          ) : tab === 'paypal' ? (
            /* TAB 3: PAYPAL SETUP */
            <form onSubmit={handleSavePayPal} className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-400/30 bg-[#0070BA]/10 p-4">
                <div>
                  <div className="flex items-center gap-2">
                    <Wallet className="h-4 w-4 text-sky-300" />
                    <h3 className="font-display text-lg font-bold text-white">
                      PayPal Platform Billing Configuration
                    </h3>
                    <span
                      className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                        ppEnabled
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-slate-700 text-slate-300'
                      }`}
                    >
                      {ppEnabled ? `Active · ${ppMode}` : 'Disabled'}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-300">
                    Connect your PayPal Business email or PayPal.me link so fighters can pay their
                    20% monthly ad subscription directly from the Billing tab.
                  </p>
                </div>

                <label className="flex items-center gap-2 rounded-lg border border-white/15 bg-[#0E1117] px-3 py-2 text-xs font-semibold text-white cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ppEnabled}
                    onChange={(e) => setPpEnabled(e.target.checked)}
                    className="h-4 w-4 accent-[#0070BA]"
                  />
                  Enable PayPal Checkout
                </label>
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    PayPal.me Handle (Fastest 1-Click Link)
                  </label>
                  <div className="flex items-center rounded-lg border border-white/12 bg-[#0E1117] focus-within:border-sky-400">
                    <span className="pl-3 text-xs text-slate-400 select-none">paypal.me/</span>
                    <input
                      type="text"
                      maxLength={60}
                      value={ppHandle}
                      onChange={(e) => setPpHandle(e.target.value)}
                      placeholder="yourhandle"
                      className="w-full bg-transparent px-1.5 py-2 text-xs text-white focus:outline-none"
                    />
                  </div>
                  <p className="mt-1 text-[11px] text-slate-400">
                    Auto-fills the exact 20% fee amount (e.g. paypal.me/yourhandle/20.00USD).
                  </p>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    PayPal Business / Receiving Email
                  </label>
                  <input
                    type="email"
                    maxLength={160}
                    value={ppMerchantEmail}
                    onChange={(e) => setPpMerchantEmail(e.target.value)}
                    placeholder="payments@yourdomain.com"
                    className="w-full rounded-lg border border-white/12 bg-[#0E1117] px-3 py-2 text-xs text-white focus:border-sky-400 focus:outline-none"
                  />
                  <p className="mt-1 text-[11px] text-slate-400">
                    Used for standard PayPal checkout when no PayPal.me handle is set.
                  </p>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Environment Mode
                  </label>
                  <select
                    value={ppMode}
                    onChange={(e) => setPpMode(e.target.value as PayPalMode)}
                    className="w-full rounded-lg border border-white/12 bg-[#0E1117] px-3 py-2 text-xs text-white focus:border-sky-400 focus:outline-none"
                  >
                    <option value="live">Live (Production Payments)</option>
                    <option value="sandbox">Sandbox (PayPal Developer Test Mode)</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Billing Currency
                  </label>
                  <select
                    value={ppCurrency}
                    onChange={(e) => setPpCurrency(e.target.value as PayPalCurrency)}
                    className="w-full rounded-lg border border-white/12 bg-[#0E1117] px-3 py-2 text-xs text-white focus:border-sky-400 focus:outline-none"
                  >
                    <option value="USD">USD ($)</option>
                    <option value="EUR">EUR (€)</option>
                    <option value="GBP">GBP (£)</option>
                    <option value="CAD">CAD ($)</option>
                    <option value="AUD">AUD ($)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  PayPal REST Public Client ID (Optional — from developer.paypal.com)
                </label>
                <input
                  type="text"
                  maxLength={160}
                  value={ppClientId}
                  onChange={(e) => setPpClientId(e.target.value)}
                  placeholder="A... (Public Client ID ONLY — never paste your Client Secret)"
                  className="w-full rounded-lg border border-white/12 bg-[#0E1117] px-3 py-2 font-mono-nums text-xs text-white focus:border-sky-400 focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-amber-300/90">
                  Security note: Only store your public PayPal Client ID, PayPal.me handle, or
                  receiving email here. Keep your PayPal Client Secret strictly private on a backend
                  server.
                </p>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  Checkout Instructions Shown to Fighters
                </label>
                <textarea
                  rows={2}
                  maxLength={240}
                  value={ppInstructions}
                  onChange={(e) => setPpInstructions(e.target.value)}
                  className="w-full rounded-lg border border-white/12 bg-[#0E1117] px-3 py-2 text-xs text-white focus:border-sky-400 focus:outline-none"
                />
              </div>

              {/* Quick Setup Guide */}
              <div className="rounded-lg border border-white/10 bg-[#141821] p-3.5 text-[11px] text-slate-300 space-y-1">
                <div className="font-semibold text-white">Quick PayPal Setup Steps:</div>
                <div>
                  1. Create or sign in to a PayPal Business account and activate your{' '}
                  <strong className="text-sky-300">PayPal.me</strong> link (or use your Business
                  email above).
                </div>
                <div>
                  2. Optional: Copy your public <strong className="text-sky-300">Client ID</strong>{' '}
                  from PayPal Developer Dashboard → Apps &amp; Credentials.
                </div>
                <div>
                  3. Toggle <strong>Enable PayPal Checkout</strong> ON and save. Fighters with a
                  20% balance immediately see a <strong>Pay with PayPal</strong> button and paste
                  their PayPal Transaction ID for you to confirm in the 20% Billing tab.
                </div>
              </div>

              {ppError && (
                <div className="rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                  {ppError}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-white/10 pt-3">
                <div className="flex items-center gap-3 text-[11px] text-slate-400">
                  {previewPayPalUrl ? (
                    <a
                      href={previewPayPalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-sky-400 hover:text-sky-300 underline"
                    >
                      Test $10.00 {ppCurrency} Checkout Link <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : (
                    <span>Enter a PayPal.me handle or Business email to test checkout link</span>
                  )}
                  {Boolean(ppSavedAt) && <span>· Last saved {formatDate(ppSavedAt)}</span>}
                </div>

                <button
                  type="submit"
                  disabled={busyId === 'paypal_save'}
                  className="flex items-center gap-1.5 rounded-lg bg-[#0070BA] px-4 py-2 text-xs font-bold text-white hover:bg-[#005EA6] disabled:opacity-50 cursor-pointer"
                >
                  <Save className="h-3.5 w-3.5" />
                  {busyId === 'paypal_save' ? 'Saving…' : 'Save PayPal Setup'}
                </button>
              </div>
            </form>
          ) : (
            /* TAB 4: ADD / MANAGE ADMINS BY EMAIL */
            <div className="space-y-5">
              <form
                onSubmit={handleAddAdmin}
                className="space-y-3 rounded-xl border border-amber-400/25 bg-[#151A24] p-4"
              >
                <div className="flex items-center gap-2 text-xs font-semibold text-amber-400">
                  <UserPlus className="h-4 w-4" />
                  Add Another Admin by Google Email
                </div>
                <p className="text-xs text-slate-400">
                  Added emails automatically unlock the full Admin Control Center (Moderation, 20%
                  Billing, PayPal Setup, and Admin Management) when they sign in with Google.
                </p>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <input
                    type="email"
                    required
                    maxLength={160}
                    value={newAdminEmail}
                    onChange={(e) => setNewAdminEmail(e.target.value)}
                    placeholder="newadmin@gmail.com"
                    className="sm:col-span-1 rounded-lg border border-white/12 bg-[#0E1117] px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                  />
                  <input
                    type="text"
                    maxLength={100}
                    value={newAdminNote}
                    onChange={(e) => setNewAdminNote(e.target.value)}
                    placeholder="Role / note (optional, e.g. Billing Mod)"
                    className="sm:col-span-1 rounded-lg border border-white/12 bg-[#0E1117] px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={busyId === 'admin_add'}
                    className="flex items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50 cursor-pointer"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    {busyId === 'admin_add' ? 'Adding…' : 'Add Admin'}
                  </button>
                </div>

                {adminFormError && (
                  <div className="rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                    {adminFormError}
                  </div>
                )}
              </form>

              <div>
                <h3 className="mb-2.5 text-xs font-semibold tracking-wide text-slate-300">
                  Authorized Admins ({adminEmails.length + 1})
                </h3>
                <div className="divide-y divide-white/10 rounded-xl border border-white/12 bg-[#141821]">
                  {/* Root Owner Admin (Protected) */}
                  <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-white">{ADMIN_EMAIL}</span>
                        <span className="inline-flex items-center gap-1 rounded bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-300">
                          <Lock className="h-2.5 w-2.5" />
                          Primary Owner
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        Root platform owner — permanently protected from removal
                      </div>
                    </div>
                  </div>

                  {/* Additional Admins Added by Email */}
                  {adminEmails.length === 0 ? (
                    <div className="px-4 py-4 text-xs text-slate-400">
                      No additional admins added yet. Use the form above to grant admin access by
                      email.
                    </div>
                  ) : (
                    adminEmails.map((entry) => (
                      <div
                        key={entry.email}
                        className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-semibold text-white">{entry.email}</span>
                            {entry.note && (
                              <span className="rounded bg-white/10 px-2 py-0.5 text-[10px] text-slate-300">
                                {entry.note}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-400">
                            Added by {entry.addedByEmail}
                            {Boolean(entry.createdAt) ? ` · ${formatDate(entry.createdAt)}` : ''}
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={busyId === `rm_${entry.email}`}
                          onClick={() => handleRemoveAdmin(entry.email)}
                          className="flex items-center gap-1 rounded-lg border border-red-500/40 bg-red-500/15 px-3 py-1.5 text-xs font-semibold text-red-300 hover:bg-red-500/25 disabled:opacity-50 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Remove
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
