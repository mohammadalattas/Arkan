import React, { useState } from 'react';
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
  Database,
  RotateCw,
  Wand2,
} from 'lucide-react';
import { CHARACTERS, CharacterId } from '../game/types';
import {
  clearAllCharacterGlbs,
  flipCharacterGlbOrientation,
  GlbSlotMeta,
  removeCharacterGlb,
  reRigCharacterGlb,
  syncCharacterGlbToCloud,
  uploadCharacterGlb,
} from '../game/glbLoader';

interface GlbModelsModalProps {
  isAdmin: boolean;
  glbMeta: Partial<Record<CharacterId, GlbSlotMeta>>;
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
  const [busyId, setBusyId] = useState<CharacterId | null>(null);
  const [progressPct, setProgressPct] = useState<number>(0);
  const [error, setError] = useState<string | null>(null);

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

  const hasAnyModels = Object.keys(glbMeta).length > 0;
  const unsyncedIds = CHARACTERS.map((c) => c.id).filter((id) => {
    const m = glbMeta[id];
    return Boolean(m && !m.cloudSynced);
  });

  const handleFileChange = async (charId: CharacterId, file: File | null) => {
    if (!file) return;
    setError(null);
    setBusyId(charId);
    setProgressPct(0);
    try {
      const meta = await uploadCharacterGlb(charId, file, (pct) => setProgressPct(pct));
      onModelsChanged();
      onNotify(
        meta.autoRigged
          ? `Saved 3D model (${meta.boneCount} auto-rigged bones) for ${charId.replace('_', ' ')}!`
          : meta.hasSkeleton
            ? `Saved rigged 3D model (${meta.boneCount} bones) for ${charId.replace('_', ' ')}!`
            : `Saved 3D GLB model for ${charId.replace('_', ' ')}!`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save GLB model.');
    } finally {
      setBusyId(null);
      setProgressPct(0);
    }
  };

  const handleSyncSingle = async (charId: CharacterId) => {
    setError(null);
    setBusyId(charId);
    setProgressPct(0);
    try {
      await syncCharacterGlbToCloud(charId, (pct) => setProgressPct(pct));
      onModelsChanged();
      onNotify(`Synced ${charId.replace('_', ' ')} 3D model to shared database!`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to sync model to database.');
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
        await syncCharacterGlbToCloud(id, (pct) => setProgressPct(pct));
        onModelsChanged();
      } catch (err) {
        setError(err instanceof Error ? err.message : `Failed to sync ${id} to database.`);
        break;
      }
    }
    setBusyId(null);
    setProgressPct(0);
    onNotify('Local 3D models synced to the shared database!');
  };

  const handleRemove = async (charId: CharacterId) => {
    setError(null);
    setBusyId(charId);
    try {
      await removeCharacterGlb(charId);
      onModelsChanged();
      onNotify('Removed custom 3D model and reverted fighter to clean default.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove model.');
    } finally {
      setBusyId(null);
    }
  };

  const handleResetAll = async () => {
    if (!window.confirm('Remove all previous custom 3D models and reset all fighters to clean default builds?')) {
      return;
    }
    setError(null);
    setBusyId('asian');
    try {
      await clearAllCharacterGlbs();
      onModelsChanged();
      onNotify('All previous 3D models removed cleanly. Ready for fresh upload!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to clear models.');
    } finally {
      setBusyId(null);
    }
  };

  const handleFlip180 = (charId: CharacterId) => {
    flipCharacterGlbOrientation(charId);
    onModelsChanged();
    onNotify(`Flipped ${charId.replace('_', ' ')} orientation 180°!`);
  };

  const handleReRig = async (charId: CharacterId) => {
    setError(null);
    setBusyId(charId);
    try {
      const meta = await reRigCharacterGlb(charId);
      onModelsChanged();
      onNotify(`Re-rigged ${charId.replace('_', ' ')} cleanly with 17-bone skeleton and bounded skinning!`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to re-rig model.');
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
                Upload original .GLB models — auto-rigged cleanly, facing forward, with flawless skinning
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {hasAnyModels && (
              <button
                type="button"
                onClick={handleResetAll}
                disabled={busyId !== null}
                title="Remove all previous builds and start fresh"
                className="inline-flex items-center gap-1 rounded-lg border border-red-500/35 bg-red-500/15 px-2.5 py-1.5 text-xs font-semibold text-red-300 hover:bg-red-500/25 disabled:opacity-50 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Reset All Models
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close 3D models modal"
              className="rounded-lg bg-[#1A202C] p-2 text-slate-300 hover:bg-[#252D3D] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-400/30 bg-amber-500/10 p-3.5 text-xs text-amber-100">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div>
              <strong className="text-white">Clean Auto-Rigging Engine:</strong>{' '}
              Upload original <code>.glb</code> models (up to 25 MB). Models are auto-rigged cleanly from their original stand: African &amp; Asian characters with hands down, Western &amp; Middle Eastern with hands up (guard up). Forward facing (+Z) is enforced, and chest pecs, chin, and thighs are protected from skin pulling.
            </div>
          </div>

          {unsyncedIds.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-400/35 bg-sky-500/10 p-3.5 text-xs text-sky-100">
              <div className="flex items-center gap-2">
                <Database className="h-4 w-4 shrink-0 text-sky-400" />
                <span>
                  <strong>{unsyncedIds.length}</strong> 3D model{unsyncedIds.length > 1 ? 's' : ''} saved locally.
                </span>
              </div>
              <button
                type="button"
                disabled={busyId !== null}
                onClick={handleSyncAllLocal}
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-60 cursor-pointer"
              >
                <CloudUpload className="h-3.5 w-3.5" />
                {busyId ? `Syncing ${progressPct}%…` : 'Sync to Cloud DB'}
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
                              <CheckCircle2 className="h-3 w-3" /> IN DATABASE
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-bold text-sky-300">
                              ACTIVE LOCALLY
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
                          {meta.autoRigged
                            ? `Auto-Rigged (${meta.boneCount} bones)`
                            : meta.hasSkeleton
                              ? `Rigged (${meta.boneCount} bones)`
                              : 'Static 3D Sculpt'}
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
                          {isBusy ? `${progressPct}%` : 'Sync DB'}
                        </button>
                      )}

                      <label className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer">
                        <Upload className="h-3.5 w-3.5" />
                        {isBusy
                          ? progressPct > 0
                            ? `Rigging ${progressPct}%…`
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
                          onClick={() => handleReRig(char.id)}
                          title="Re-rig model with clean anatomical 17-bone skeleton and bounded skinning"
                          className="rounded-lg border border-amber-400/30 bg-amber-500/15 p-1.5 text-amber-300 hover:bg-amber-500/25 cursor-pointer"
                        >
                          <Wand2 className="h-3.5 w-3.5" />
                        </button>
                      )}

                      {meta && (
                        <button
                          type="button"
                          disabled={busyId !== null}
                          onClick={() => handleFlip180(char.id)}
                          title="Flip orientation 180°"
                          className="rounded-lg border border-white/15 bg-[#1A202C] p-1.5 text-slate-200 hover:bg-[#252D3D] cursor-pointer"
                        >
                          <RotateCw className="h-3.5 w-3.5" />
                        </button>
                      )}

                      {meta && (
                        <button
                          type="button"
                          disabled={busyId !== null}
                          onClick={() => handleRemove(char.id)}
                          title="Remove custom 3D model and revert to built-in 3D fighter"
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
  );
};

