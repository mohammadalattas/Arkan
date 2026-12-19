import React, { useEffect, useState } from 'react';
import {
  X,
  Box,
  Upload,
  Trash2,
  ExternalLink,
  CheckCircle2,
  Sparkles,
  ShieldAlert,
  CloudUpload,
  Server,
} from 'lucide-react';
import { CHARACTERS, getMinionGlbId, GlbSlotId } from '../game/types';
import {
  GlbSlotMeta,
  removeCharacterGlb,
  syncCharacterGlbToServer,
  syncPendingGlbsToServer,
  uploadCharacterGlb,
} from '../game/glbLoader';

interface GlbModelsModalProps {
  isAdmin: boolean;
  glbMeta: Partial<Record<GlbSlotId, GlbSlotMeta>>;
  onModelsChanged: () => void;
  onNotify: (msg: string) => void;
  onClose: () => void;
}

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const GlbModelsModal: React.FC<GlbModelsModalProps> = ({
  isAdmin,
  glbMeta,
  onModelsChanged,
  onNotify,
  onClose,
}) => {
  const [busyId, setBusyId] = useState<GlbSlotId | null>(null);
  const [progressPct, setProgressPct] = useState<number>(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isAdmin) return;
    syncPendingGlbsToServer()
      .then((count) => {
        if (count > 0) {
          onModelsChanged();
          onNotify(`Published ${count} local 3D model${count > 1 ? 's' : ''} across the server for all players!`);
        }
      })
      .catch(() => {});
  }, [isAdmin, onModelsChanged, onNotify]);

  if (!isAdmin) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
        <div className="w-full max-w-md rounded-xl border border-red-500/35 bg-[#11151C] p-6 text-center shadow-2xl">
          <ShieldAlert className="mx-auto h-8 w-8 text-red-400" />
          <h2 className="mt-2 font-display text-xl font-bold text-white">
            Admin Access Required
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Only administrators can add or replace 3D character models.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="mt-4 rounded-lg bg-[#1A202C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#252D3D] cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    );
  }

  const allSlotIds: GlbSlotId[] = [
    ...CHARACTERS.map((c) => c.id),
    ...CHARACTERS.map((c) => getMinionGlbId(c.id)),
  ];
  const unsyncedIds = allSlotIds.filter((id) => {
    const m = glbMeta[id];
    return Boolean(m && !m.cloudSynced);
  });

  const handleFileChange = async (charId: GlbSlotId, file: File | null) => {
    if (!file) return;
    setError(null);
    setBusyId(charId);
    setProgressPct(0);
    try {
      const meta = await uploadCharacterGlb(charId, file, (pct) => setProgressPct(pct));
      onModelsChanged();
      if (meta.cloudSynced) {
        onNotify(
          meta.hasSkeleton
            ? `Saved original rigged 3D model (${meta.boneCount} bones) to shared server for all players!`
            : `Saved original 3D GLB model to shared server for all players!`,
        );
      } else {
        onNotify(
          `Loaded original 3D model locally for ${charId.replace(/_/g, ' ')} — tap Sync to Server when connected.`,
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save GLB model to server.');
    } finally {
      setBusyId(null);
      setProgressPct(0);
    }
  };

  const handleSyncSingle = async (charId: GlbSlotId) => {
    setError(null);
    setBusyId(charId);
    setProgressPct(0);
    try {
      await syncCharacterGlbToServer(charId, (pct) => setProgressPct(pct));
      onModelsChanged();
      onNotify(`Published ${charId.replace(/_/g, ' ')} 3D model across the server for all players!`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to sync model to server.');
    } finally {
      setBusyId(null);
      setProgressPct(0);
    }
  };

  const handleSyncAllLocal = async () => {
    setError(null);
    for (const id of unsyncedIds) {
      setBusyId(id);
      setProgressPct(0);
      try {
        await syncCharacterGlbToServer(id, (pct) => setProgressPct(pct));
        onModelsChanged();
      } catch (err) {
        setError(err instanceof Error ? err.message : `Failed to publish ${id} to server.`);
        setBusyId(null);
        setProgressPct(0);
        return;
      }
    }
    setBusyId(null);
    setProgressPct(0);
    onNotify('All 3D models saved & populated across the server for all players!');
  };

  const handleRemove = async (charId: GlbSlotId) => {
    setError(null);
    setBusyId(charId);
    try {
      await removeCharacterGlb(charId);
      onModelsChanged();
      onNotify('Removed custom 3D model from server.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove model.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-white/14 bg-[#11151C] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
              <Box className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-2xl font-bold tracking-wide text-white">
                Shared 3D Character Models (.GLB)
              </h2>
              <p className="text-xs text-slate-400">
                Upload once as Admin — saved directly on the game server and populated live to all players
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close 3D models modal"
            className="rounded-lg bg-[#1A202C] p-2 text-slate-300 hover:bg-[#252D3D] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-400/30 bg-amber-500/10 p-3.5 text-xs text-amber-100">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div>
              <strong className="text-white">Original .GLB Preservation · Permanent Until Admin Removes:</strong>{' '}
              Your uploaded <code>.glb</code> model (up to 25 MB) is kept exactly as downloaded with zero geometry, texture, orientation, or bone edits — synced across server, cloud backup, and player browsers permanently until an Admin clicks Remove.
            </div>
          </div>

          {unsyncedIds.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-400/35 bg-sky-500/10 p-3.5 text-xs text-sky-100">
              <div className="flex items-center gap-2">
                <Server className="h-4 w-4 shrink-0 text-sky-400" />
                <span>
                  <strong>{unsyncedIds.length}</strong> local 3D model{unsyncedIds.length > 1 ? 's' : ''} ready to publish across the server for all players.
                </span>
              </div>
              <button
                type="button"
                disabled={busyId !== null}
                onClick={handleSyncAllLocal}
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-60 cursor-pointer"
              >
                <CloudUpload className="h-3.5 w-3.5" />
                {busyId ? `Publishing ${progressPct}%…` : 'Publish All to Server'}
              </button>
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-red-500/35 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {CHARACTERS.map((char) => {
              const meta = glbMeta[char.id];
              const isBusy = busyId === char.id;
              return (
                <div
                  key={char.id}
                  className="flex gap-3.5 rounded-xl border border-white/12 bg-[#151A24] p-3.5"
                >
                  <img
                    src={char.portraitUrl}
                    alt={char.name}
                    referrerPolicy="no-referrer"
                    className="h-28 w-20 shrink-0 rounded-lg border border-white/15 object-cover object-top bg-[#0E1117]"
                  />

                  <div className="flex flex-1 flex-col justify-between min-w-0">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display text-lg font-bold text-white">
                          {char.name} · {char.origin}
                        </span>
                        {meta ? (
                          meta.cloudSynced ? (
                            <span className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                              <CheckCircle2 className="h-3 w-3" /> SERVER SYNCED
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-bold text-sky-300">
                              LOCAL ONLY
                            </span>
                          )
                        ) : (
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                            Built-In 3D
                          </span>
                        )}
                      </div>

                      {meta ? (
                        <div className="mt-1 text-[11px] text-slate-300 truncate">
                          {meta.fileName} ({formatMb(meta.sizeBytes)}) ·{' '}
                          {meta.hasSkeleton
                            ? `Original Rig (${meta.boneCount} bones)`
                            : 'Original 3D Model'}
                        </div>
                      ) : (
                        <div className="mt-1 text-[11px] text-slate-400">
                          Using built-in realistic portrait-mapped 3D rig
                        </div>
                      )}

                      <a
                        href={char.meshyShareUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-amber-400 hover:text-amber-300"
                      >
                        Open on Meshy.ai <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {meta && !meta.cloudSynced && (
                        <button
                          type="button"
                          disabled={busyId !== null}
                          onClick={() => handleSyncSingle(char.id)}
                          className="inline-flex items-center justify-center gap-1 rounded-lg bg-sky-500 px-2.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-60 cursor-pointer"
                        >
                          <CloudUpload className="h-3.5 w-3.5" />
                          {isBusy ? `${progressPct}%` : 'Sync Server'}
                        </button>
                      )}

                      <label className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer">
                        <Upload className="h-3.5 w-3.5" />
                        {isBusy
                          ? progressPct > 0
                            ? `Saving ${progressPct}%…`
                            : 'Uploading…'
                          : meta
                            ? 'Replace .GLB'
                            : 'Upload .GLB'}
                        <input
                          type="file"
                          accept=".glb,.gltf"
                          disabled={busyId !== null}
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0] ?? null;
                            e.target.value = '';
                            handleFileChange(char.id, f);
                          }}
                        />
                      </label>

                      {meta && (
                        <button
                          type="button"
                          disabled={busyId !== null}
                          onClick={() => handleRemove(char.id)}
                          title="Remove from database and revert to built-in 3D fighter"
                          className="rounded-lg border border-red-500/35 bg-red-500/15 p-1.5 text-red-300 hover:bg-red-500/25 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Minion / Student Optional GLB Section for The Town */}
          <div className="pt-3 border-t border-white/10">
            <div className="mb-3">
              <h3 className="font-display text-lg font-bold tracking-wide text-emerald-300">
                The Town · Minion / Student 3D Models (.GLB)
              </h3>
              <p className="text-xs text-slate-400">
                Optional dedicated .GLB models for each race&apos;s Dojo minions (Attackers &amp; Defenders).
                If left empty, minions stay with no GLB (built-in procedural body wearing the Master&apos;s pants color).
              </p>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {CHARACTERS.map((char) => {
                const slotId = getMinionGlbId(char.id);
                const meta = glbMeta[slotId];
                const isBusy = busyId === slotId;
                return (
                  <div
                    key={slotId}
                    className="flex gap-3.5 rounded-xl border border-emerald-500/20 bg-[#131A22] p-3.5"
                  >
                    <div className="flex flex-1 flex-col justify-between min-w-0">
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-display text-base font-bold text-white">
                            {char.name} Minion · {char.origin}
                          </span>
                          {meta ? (
                            meta.cloudSynced ? (
                              <span className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                                <CheckCircle2 className="h-3 w-3" /> SERVER SYNCED
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-bold text-sky-300">
                                LOCAL ONLY
                              </span>
                            )
                          ) : (
                            <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                              No GLB
                            </span>
                          )}
                        </div>
                        {meta ? (
                          <div className="mt-1 text-[11px] text-slate-300 truncate">
                            {meta.fileName} ({formatMb(meta.sizeBytes)}) ·{' '}
                            {meta.hasSkeleton
                              ? `Original Rig (${meta.boneCount} bones)`
                              : 'Original 3D Model'}
                          </div>
                        ) : (
                          <div className="mt-1 text-[11px] text-slate-400">
                            No minion GLB uploaded — stays procedural (does not copy Master GLB)
                          </div>
                        )}
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        {meta && !meta.cloudSynced && (
                          <button
                            type="button"
                            disabled={busyId !== null}
                            onClick={() => handleSyncSingle(slotId)}
                            className="inline-flex items-center justify-center gap-1 rounded-lg bg-sky-500 px-2.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-60 cursor-pointer"
                          >
                            <CloudUpload className="h-3.5 w-3.5" />
                            {isBusy ? `${progressPct}%` : 'Sync Server'}
                          </button>
                        )}
                        <label className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 cursor-pointer">
                          <Upload className="h-3.5 w-3.5" />
                          {isBusy
                            ? progressPct > 0
                              ? `Saving ${progressPct}%…`
                              : 'Uploading…'
                            : meta
                              ? 'Replace Minion .GLB'
                              : 'Upload Minion .GLB'}
                          <input
                            type="file"
                            accept=".glb,.gltf"
                            disabled={busyId !== null}
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0] ?? null;
                              e.target.value = '';
                              handleFileChange(slotId, f);
                            }}
                          />
                        </label>
                        {meta && (
                          <button
                            type="button"
                            disabled={busyId !== null}
                            onClick={() => handleRemove(slotId)}
                            title="Remove minion GLB and revert to no GLB"
                            className="rounded-lg border border-red-500/35 bg-red-500/15 p-1.5 text-red-300 hover:bg-red-500/25 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

